import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import mongoose from "mongoose";
import app from "../src/app.js";
import Bug from "../src/models/Bug.js";
import { createToken } from "../src/middleware/authenticate.js";

process.env.JWT_SECRET = "test-secret-with-more-than-thirty-two-characters";

const ownerId = "507f1f77bcf86cd799439011";
const otherUserId = "507f1f77bcf86cd799439012";
const devId = "507f1f77bcf86cd799439013";
const bugId = "507f1f77bcf86cd799439022";
const runId = "507f1f77bcf86cd799439033";

const server = app.listen(0);
const baseUrl = `http://127.0.0.1:${server.address().port}`;

const ownerToken = createToken({ id: ownerId, email: "owner@example.com", role: "reporter" });
const otherToken = createToken({ id: otherUserId, email: "other@example.com", role: "reporter" });
const devToken = createToken({ id: devId, email: "dev@example.com", role: "developer" });

after(() => server.close());

function headersFor(token) {
  return { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
}

test("run endpoints require authentication", async () => {
  const triggerRes = await fetch(`${baseUrl}/api/bugs/${bugId}/runs`, { method: "POST" });
  assert.equal(triggerRes.status, 401);

  const listRes = await fetch(`${baseUrl}/api/bugs/${bugId}/runs`);
  assert.equal(listRes.status, 401);

  const shotRes = await fetch(`${baseUrl}/api/bugs/${bugId}/runs/${runId}/screenshot`);
  assert.equal(shotRes.status, 401);
});

test("run endpoints validate ObjectIds and reject malformed bug/run IDs with 400", async () => {
  const badTrigger = await fetch(`${baseUrl}/api/bugs/not-an-id/runs`, {
    method: "POST",
    headers: headersFor(ownerToken),
  });
  assert.equal(badTrigger.status, 400);

  const badShot = await fetch(`${baseUrl}/api/bugs/${bugId}/runs/not-a-run-id/screenshot`, {
    headers: headersFor(ownerToken),
  });
  assert.equal(badShot.status, 400);
});

test("POST /api/bugs/:bugId/runs rejects invalid structured steps with 400", async () => {
  const originalFindOne = Bug.findOne;
  Bug.findOne = () => ({
    async lean() {
      return {
        _id: bugId,
        createdBy: ownerId,
        status: "New",
        structuredSteps: [{ action: "eval", value: "alert(1)" }],
      };
    },
  });
  try {
    const res = await fetch(`${baseUrl}/api/bugs/${bugId}/runs`, {
      method: "POST",
      headers: headersFor(ownerToken),
    });
    assert.equal(res.status, 400);
    const body = await res.json();
    assert.match(body.error, /structured steps/i);
  } finally {
    Bug.findOne = originalFindOne;
  }
});

test("GET /api/bugs/:bugId/runs enforces RBAC (owner scoped vs developer cross-reporter) and sorts newest first", async () => {
  const originalFindOne = Bug.findOne;
  const capturedFilters = [];
  const sampleRuns = [
    { _id: "r1", outcome: "needs_info", ranAt: "2026-01-01T10:00:00.000Z" },
    { _id: "r2", outcome: "reproduced", ranAt: "2026-01-02T10:00:00.000Z" },
  ];

  Bug.findOne = (filter) => {
    capturedFilters.push(filter);
    return {
      select() {
        return this;
      },
      async lean() {
        if (filter.createdBy && String(filter.createdBy) !== ownerId) {
          return null;
        }
        return { _id: bugId, createdBy: ownerId, runs: sampleRuns };
      },
    };
  };

  try {
    const ownerRes = await fetch(`${baseUrl}/api/bugs/${bugId}/runs`, {
      headers: headersFor(ownerToken),
    });
    assert.equal(ownerRes.status, 200);
    const ownerRuns = await ownerRes.json();
    assert.deepEqual(
      ownerRuns.map((r) => r._id),
      ["r2", "r1"],
    );
    assert.equal(String(capturedFilters[0].createdBy), ownerId);

    const otherRes = await fetch(`${baseUrl}/api/bugs/${bugId}/runs`, {
      headers: headersFor(otherToken),
    });
    assert.equal(otherRes.status, 404);
    assert.equal(String(capturedFilters[1].createdBy), otherUserId);

    const devRes = await fetch(`${baseUrl}/api/bugs/${bugId}/runs`, {
      headers: headersFor(devToken),
    });
    assert.equal(devRes.status, 200);
    assert.equal(capturedFilters[2].createdBy, undefined);
  } finally {
    Bug.findOne = originalFindOne;
  }
});

test("GET screenshot blocks path traversal references, returns 404 for missing/unauthorized, and streams valid PNG with nosniff", async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "reprofirst-shots-"));
  const originalScreenshotDir = process.env.SCREENSHOT_DIR;
  const originalFindOne = Bug.findOne;
  const validFilename = "run-12345678-1234-4234-8234-123456789abc.png";
  const pngBytes = Buffer.from("89504e470d0a1a0a0000000d49484452", "hex");

  process.env.SCREENSHOT_DIR = tmpDir;
  await fs.writeFile(path.join(tmpDir, validFilename), pngBytes);

  let mockScreenshotFile = validFilename;
  Bug.findOne = (filter) => ({
    select() {
      return this;
    },
    async lean() {
      if (filter.createdBy && String(filter.createdBy) !== ownerId) {
        return null;
      }
      return {
        _id: bugId,
        createdBy: ownerId,
        runs: [{ _id: new mongoose.Types.ObjectId(runId), screenshotFile: mockScreenshotFile }],
      };
    },
  });

  try {
    // Unauthorized reporter -> 404
    const unauthRes = await fetch(`${baseUrl}/api/bugs/${bugId}/runs/${runId}/screenshot`, {
      headers: headersFor(otherToken),
    });
    assert.equal(unauthRes.status, 404);

    // Path traversal attempts -> 400
    for (const malicious of ["../secret.png", "..\\secret.png", "/etc/passwd", "run-not-a-uuid.png"]) {
      mockScreenshotFile = malicious;
      const traversalRes = await fetch(`${baseUrl}/api/bugs/${bugId}/runs/${runId}/screenshot`, {
        headers: headersFor(ownerToken),
      });
      assert.equal(traversalRes.status, 400, `expected 400 for ${malicious}`);
    }

    // Missing file on disk -> 404
    mockScreenshotFile = "run-aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.png";
    const missingRes = await fetch(`${baseUrl}/api/bugs/${bugId}/runs/${runId}/screenshot`, {
      headers: headersFor(ownerToken),
    });
    assert.equal(missingRes.status, 404);

    // Valid screenshot -> 200 image/png + nosniff
    mockScreenshotFile = validFilename;
    const okRes = await fetch(`${baseUrl}/api/bugs/${bugId}/runs/${runId}/screenshot`, {
      headers: headersFor(ownerToken),
    });
    assert.equal(okRes.status, 200);
    assert.equal(okRes.headers.get("content-type"), "image/png");
    assert.equal(okRes.headers.get("x-content-type-options"), "nosniff");
    const bodyBytes = Buffer.from(await okRes.arrayBuffer());
    assert.deepEqual(bodyBytes, pngBytes);
  } finally {
    Bug.findOne = originalFindOne;
    if (originalScreenshotDir === undefined) {
      delete process.env.SCREENSHOT_DIR;
    } else {
      process.env.SCREENSHOT_DIR = originalScreenshotDir;
    }
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});
