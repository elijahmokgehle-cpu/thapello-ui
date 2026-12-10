import assert from "node:assert/strict";
import test from "node:test";
import { getAiUsageLimits, reserveAiUsage } from "./aiUsageLimiter.js";

class TransactionalMemoryDb {
  documents = new Map();
  queue = Promise.resolve();

  collection(name) {
    return {
      doc: (id) => ({ key: `${name}/${id}` }),
    };
  }

  runTransaction(callback) {
    const operation = this.queue.then(async () => {
      const writes = [];
      const transaction = {
        get: async (reference) => {
          const value = this.documents.get(reference.key);
          return { exists: Boolean(value), data: () => value };
        },
        set: (reference, value) => writes.push([reference.key, value]),
      };
      const result = await callback(transaction);
      for (const [key, value] of writes) this.documents.set(key, value);
      return result;
    });
    this.queue = operation.catch(() => {});
    return operation;
  }
}

test("reserves shared persistent per-user usage and enforces concurrent request limits", async () => {
  const db = new TransactionalMemoryDb();
  const now = 1_800_000_000_000;
  const requests = Array.from({ length: 12 }, () => reserveAiUsage({
    db,
    uid: "user-a",
    provider: "gemini",
    now,
    limits: { perMinute: 4, perDay: 20 },
  }));
  const results = await Promise.all(requests);
  assert.equal(results.filter((result) => result.allowed).length, 4);
  assert.equal(results.filter((result) => !result.allowed).length, 8);
  assert.ok(results.filter((result) => !result.allowed).every((result) => result.retryAfterSeconds === 60));
  assert.equal([...db.documents.values()][0].timestamps.length, 4);
  assert.equal(JSON.stringify([...db.documents.values()]).includes("user-a"), false);
});

test("isolates users and provider quotas while retaining a rolling daily window", async () => {
  const db = new TransactionalMemoryDb();
  const now = 1_800_000_000_000;
  const limits = { perMinute: 5, perDay: 2 };
  assert.deepEqual(await reserveAiUsage({ db, uid: "user-a", provider: "tavily", now: now - 1000, limits }), { allowed: true });
  assert.deepEqual(await reserveAiUsage({ db, uid: "user-a", provider: "tavily", now, limits }), { allowed: true });
  const limited = await reserveAiUsage({ db, uid: "user-a", provider: "tavily", now, limits });
  assert.equal(limited.allowed, false);
  assert.equal(limited.retryAfterSeconds, 86399);
  assert.deepEqual(await reserveAiUsage({ db, uid: "user-a", provider: "gemini", now, limits }), { allowed: true });
  assert.deepEqual(await reserveAiUsage({ db, uid: "user-b", provider: "tavily", now, limits }), { allowed: true });
});

test("uses configurable bounded defaults for Gemini and Tavily", () => {
  assert.deepEqual(getAiUsageLimits("gemini", {
    AI_GEMINI_PER_MINUTE_LIMIT: "7",
    AI_GEMINI_PER_DAY_LIMIT: "70",
  }), { perMinute: 7, perDay: 70 });
  assert.deepEqual(getAiUsageLimits("tavily", {
    AI_TAVILY_PER_MINUTE_LIMIT: "0",
    AI_TAVILY_PER_DAY_LIMIT: "invalid",
  }), { perMinute: 10, perDay: 100 });
  assert.deepEqual(getAiUsageLimits("gemini", {
    AI_GEMINI_PER_MINUTE_LIMIT: "999999",
    AI_GEMINI_PER_DAY_LIMIT: "-1",
  }), { perMinute: 1000, perDay: 300 });
});
