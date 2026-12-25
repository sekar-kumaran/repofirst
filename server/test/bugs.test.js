import assert from "node:assert/strict";
import { after, test } from "node:test";
import Bug from "../src/models/Bug.js";
import app from "../src/app.js";
import { createToken } from "../src/middleware/authenticate.js";
import { validateBugInput } from "../src/validators/bugValidation.js";

process.env.JWT_SECRET = "test-secret-with-more-than-thirty-two-characters";

const userId = "507f1f77bcf86cd799439011";
const otherUserId = "507f1f77bcf86cd799439012";
const devId = "507f1f77bcf86cd799439013";
const otherBugId = "507f1f77bcf86cd799439022";
const server = app.listen(0);
const baseUrl = `http://127.0.0.1:${server.address().port}`;
const token = createToken({ id: userId, email: "owner@example.com", role: "reporter" });
const devToken = createToken({ id: devId, email: "dev@example.com", role: "developer" });

after(() => server.close());

const validBug = {
  title: "Button count is wrong",
  description: "The counter changes by two.",
  targetPath: "/counter",
  expectedResult: "Count is 1",
  steps: ["Open counter", "Click increment"],
};

function authHeaders(bearer = token) {
  return { Authorization: `Bearer ${bearer}`, "Content-Type": "application/json" };
}

test("bug validator accepts required fields, structuredSteps, severity/tags, and rejects remote or traversal paths", () => {
  assert.deepEqual(validateBugInput(validBug), []);
  assert.deepEqual(
    validateBugInput({
      title: "Mug count bug",
      description: "Adds 2 instead of 1.",
      targetPath: "/",
      expectedResult: "Count is 1",
      severity: "high",
      tags: ["cart", "quantity"],
      structuredSteps: [
        { action: "goto", value: "/" },
        { action: "click", selector: '[data-testid="add-mug"]' },
        { action: "expectText", selector: '[data-testid="cart-count"]', expected: "1" },
      ],
    }),
    [],
  );
  assert.ok(validateBugInput({ ...validBug, targetPath: "https://example.com" }).length);
  assert.ok(validateBugInput({ ...validBug, targetPath: "/../private" }).length);
  assert.ok(validateBugInput({ ...validBug, steps: [] }).length);
  assert.ok(validateBugInput({ ...validBug, severity: "urgent" }).length);
});

test("bug validator rejects spoofed ownership, run history, and runner-only statuses", () => {
  assert.ok(validateBugInput({ ...validBug, createdBy: userId }).some((error) => error.includes("createdBy")));
  assert.ok(validateBugInput({ ...validBug, runs: [] }).some((error) => error.includes("runs")));
  assert.ok(validateBugInput({ ...validBug, status: "Reproduced" }).some((error) => error.includes("browser run")));
  assert.ok(validateBugInput({ ...validBug, status: "Verified fixed" }).some((error) => error.includes("browser run")));
  assert.ok(validateBugInput({}, { partial: true }).some((error) => error.includes("At least one field")));
});

test("bug creation sets owner from the token, defaults status to New, and derives legacy steps from structuredSteps", async () => {
  const originalCreate = Bug.create;
  let created;
  Bug.create = async (input) => {
    created = input;
    return { ...input, _id: otherBugId };
  };
  try {
    const response = await fetch(`${baseUrl}/api/bugs`, {
      method: "POST",
      headers: authHeaders(),
      body: JSON.stringify({
        title: "Mug count bug",
        description: "Adds two units",
        targetPath: "/",
        expectedResult: "Count is 1",
        triageNotes: "should be stripped for reporter",
        structuredSteps: [
          { action: "goto", value: "/" },
          { action: "expectText", selector: '[data-testid="cart-count"]', expected: "1" },
        ],
      }),
    });
    assert.equal(response.status, 201);
    assert.equal(created.createdBy, userId);
    assert.equal(created.status, "New");
    assert.equal(created.triageNotes, undefined);
    assert.deepEqual(created.runs, undefined);
    assert.equal(created.steps.length, 2);
  } finally {
    Bug.create = originalCreate;
  }
});

test("bug list returns paginated { items, total, page, limit, totalPages, countsByStatus } and scopes reporter queries", async () => {
  const originalFind = Bug.find;
  const originalCount = Bug.countDocuments;
  const originalAggregate = Bug.aggregate;
  let listFilter;
  let detailFilter;

  Bug.find = (filter) => {
    listFilter = filter;
    return {
      sort() { return this; },
      skip() { return this; },
      limit() { return this; },
      async lean() { return [{ _id: otherBugId, title: "Sample" }]; },
    };
  };
  Bug.countDocuments = async () => 1;
  Bug.aggregate = async () => [{ _id: "New", count: 1 }];

  const originalFindOne = Bug.findOne;
  Bug.findOne = (filter) => {
    detailFilter = filter;
    return { async lean() { return null; } };
  };

  try {
    const listResponse = await fetch(`${baseUrl}/api/bugs?page=1&limit=10`, { headers: authHeaders() });
    assert.equal(listResponse.status, 200);
    const listBody = await listResponse.json();
    assert.equal(String(listFilter.createdBy), userId);
    assert.equal(listBody.items.length, 1);
    assert.equal(listBody.total, 1);
    assert.equal(listBody.page, 1);
    assert.equal(listBody.limit, 10);
    assert.equal(listBody.totalPages, 1);
    assert.equal(listBody.countsByStatus.New, 1);
    assert.equal(listBody.countsByStatus.Reproduced, 0);

    const detailResponse = await fetch(`${baseUrl}/api/bugs/${otherBugId}`, { headers: authHeaders() });
    assert.equal(detailResponse.status, 404);
    assert.equal(String(detailFilter.createdBy), userId);
  } finally {
    Bug.find = originalFind;
    Bug.countDocuments = originalCount;
    Bug.aggregate = originalAggregate;
    Bug.findOne = originalFindOne;
  }
});

test("GET /api/bugs/stats returns countsByStatus and countsBySeverity", async () => {
  const originalCount = Bug.countDocuments;
  const originalAggregate = Bug.aggregate;
  let call = 0;

  Bug.countDocuments = async () => 3;
  Bug.aggregate = async () => {
    call += 1;
    if (call === 1) return [{ _id: "New", count: 2 }, { _id: "Reproduced", count: 1 }];
    return [{ _id: "critical", count: 1 }, { _id: "high", count: 2 }];
  };

  try {
    const res = await fetch(`${baseUrl}/api/bugs/stats`, { headers: authHeaders() });
    assert.equal(res.status, 200);
    const stats = await res.json();
    assert.equal(stats.total, 3);
    assert.equal(stats.countsByStatus.New, 2);
    assert.equal(stats.countsByStatus.Reproduced, 1);
    assert.equal(stats.countsBySeverity.critical, 1);
    assert.equal(stats.countsBySeverity.high, 2);
  } finally {
    Bug.countDocuments = originalCount;
    Bug.aggregate = originalAggregate;
  }
});

test("RBAC: developer sees cross-reporter bugs, can update triageNotes, cannot delete other users' bugs; reporter cannot update triageNotes", async () => {
  const originalFind = Bug.find;
  const originalCount = Bug.countDocuments;
  const originalAggregate = Bug.aggregate;
  const originalFindOne = Bug.findOne;
  const originalUpdate = Bug.findOneAndUpdate;
  let devListFilter;
  let updateFilter;

  Bug.find = (filter) => {
    devListFilter = filter;
    return {
      sort() { return this; },
      skip() { return this; },
      limit() { return this; },
      async lean() { return []; },
    };
  };
  Bug.countDocuments = async () => 0;
  Bug.aggregate = async () => [];
  Bug.findOne = () => ({
    select() { return this; },
    async lean() { return { _id: otherBugId, createdBy: otherUserId }; },
  });
  Bug.findOneAndUpdate = async (filter, update) => {
    updateFilter = filter;
    return { _id: otherBugId, ...update.$set };
  };

  try {
    const devListRes = await fetch(`${baseUrl}/api/bugs`, { headers: authHeaders(devToken) });
    assert.equal(devListRes.status, 200);
    assert.equal(devListFilter.createdBy, undefined);

    const reporterNotesRes = await fetch(`${baseUrl}/api/bugs/${otherBugId}`, {
      method: "PATCH",
      headers: authHeaders(token),
      body: JSON.stringify({ triageNotes: "not allowed" }),
    });
    assert.equal(reporterNotesRes.status, 403);

    const devNotesRes = await fetch(`${baseUrl}/api/bugs/${otherBugId}`, {
      method: "PATCH",
      headers: authHeaders(devToken),
      body: JSON.stringify({ triageNotes: "Investigating root cause" }),
    });
    assert.equal(devNotesRes.status, 200);
    assert.equal(updateFilter.createdBy, undefined);

    const devDeleteRes = await fetch(`${baseUrl}/api/bugs/${otherBugId}`, {
      method: "DELETE",
      headers: authHeaders(devToken),
    });
    assert.equal(devDeleteRes.status, 403);
  } finally {
    Bug.find = originalFind;
    Bug.countDocuments = originalCount;
    Bug.aggregate = originalAggregate;
    Bug.findOne = originalFindOne;
    Bug.findOneAndUpdate = originalUpdate;
  }
});

test("bug update and delete queries scope mutations to the authenticated owner", async () => {
  const originalUpdate = Bug.findOneAndUpdate;
  const originalDelete = Bug.findOneAndDelete;
  let updateFilter;
  let deleteFilter;
  Bug.findOneAndUpdate = async (filter) => { updateFilter = filter; return null; };
  Bug.findOneAndDelete = async (filter) => { deleteFilter = filter; return null; };
  try {
    const updateResponse = await fetch(`${baseUrl}/api/bugs/${otherBugId}`, {
      method: "PATCH",
      headers: authHeaders(),
      body: JSON.stringify({ status: "Needs info" }),
    });
    assert.equal(updateResponse.status, 404);
    assert.equal(String(updateFilter.createdBy), userId);

    const deleteResponse = await fetch(`${baseUrl}/api/bugs/${otherBugId}`, {
      method: "DELETE",
      headers: authHeaders(),
    });
    assert.equal(deleteResponse.status, 404);
    assert.equal(String(deleteFilter.createdBy), userId);
  } finally {
    Bug.findOneAndUpdate = originalUpdate;
    Bug.findOneAndDelete = originalDelete;
  }
});

test("bug CRUD endpoints require a valid authenticated session", async () => {
  const response = await fetch(`${baseUrl}/api/bugs`);
  assert.equal(response.status, 401);
});
