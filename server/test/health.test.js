import assert from "node:assert/strict";
import { after, test } from "node:test";
import app from "../src/app.js";

const server = app.listen(0);
const baseUrl = `http://127.0.0.1:${server.address().port}`;

after(() => {
  server.close();
});

test("GET /api/health reports API availability with helmet security headers", async () => {
  const response = await fetch(`${baseUrl}/api/health`);

  assert.equal(response.status, 200);
  assert.equal(response.headers.get("x-content-type-options"), "nosniff");
  assert.deepEqual(await response.json(), { status: "ok" });
});

test("GET /api/health/ready returns 503 when MongoDB is disconnected", async () => {
  const response = await fetch(`${baseUrl}/api/health/ready`);

  assert.equal(response.status, 503);
  const body = await response.json();
  assert.equal(body.status, "not_ready");
});

test("GET /api/metrics returns Prometheus text metrics", async () => {
  const response = await fetch(`${baseUrl}/api/metrics`);

  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type") || "", /text\/plain/i);
  const text = await response.text();
  assert.match(text, /# HELP/);
});

test("unknown routes return a JSON 404", async () => {
  const response = await fetch(`${baseUrl}/api/missing`);

  assert.equal(response.status, 404);
  assert.deepEqual(await response.json(), {
    error: "Route not found: GET /api/missing",
  });
});

test("malformed JSON payload returns a safe 400 error", async () => {
  const response = await fetch(`${baseUrl}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{invalid json",
  });

  assert.equal(response.status, 400);
  const body = await response.json();
  assert.ok(typeof body.error === "string");
});
