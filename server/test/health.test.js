import assert from "node:assert/strict";
import { after, test } from "node:test";
import mongoose from "mongoose";
import request from "supertest";
import { createApp } from "../src/app.js";

const app = createApp();

after(async () => {
  await mongoose.disconnect();
});

test("health endpoint reports application and database connectivity", async () => {
  const response = await request(app).get("/api/v1/health");

  assert.equal(response.status, 200);
  assert.equal(response.body.success, true);
  assert.equal(response.body.data.application, "ok");
  assert.equal(typeof response.body.data.database.connected, "boolean");
  assert.equal(typeof response.body.data.database.status, "string");
  assert.equal(typeof response.body.data.timestamp, "string");
});

test("unknown routes return the common API error shape", async () => {
  const response = await request(app).get("/api/v1/does-not-exist");

  assert.equal(response.status, 404);
  assert.deepEqual(response.body, {
    success: false,
    message: "Route not found: GET /api/v1/does-not-exist",
  });
});
