import { describe, it, expect } from "vitest";
import request from "supertest";
import { createApp, pruneRateLimitBuckets, isOriginAllowed } from "../backend/src/app";
import { MemoryStore } from "../backend/src/store";
import { buildHeaders } from "../frontend/src/api";
import { createWorkerHandler } from "../worker/src/index";

const U = "33333333-3333-4333-8333-333333333333";
const as = (r: request.Test) => r.set("x-anon-id", U);

describe("review fixes", () => {
  it("DELETE /api/vocab/:word matches case-insensitively (uppercase)", async () => {
    const app = createApp(new MemoryStore());
    await as(request(app).post("/api/vocab")).send({ word: "Habit", meaningAr: "عادة", level: "B1" });
    const before = (await as(request(app).get("/api/state"))).body.state;
    expect(before.vocab.map((w: any) => w.word)).toEqual(["habit"]);
    const del = await as(request(app).delete("/api/vocab/HABIT"));
    expect(del.status).toBe(200);
    expect(del.body.vocab).toHaveLength(0);
  });

  it("worker DELETE vocab is case-insensitive too + security headers present", async () => {
    const kv = new Map<string, string>();
    const handle = createWorkerHandler({
      kv: { get: async k => kv.get(k) ?? null, put: async (k, v) => { kv.set(k, v); } },
    });
    const headers = { "x-anon-id": U, "content-type": "application/json" };
    await handle(new Request("http://x/api/vocab", {
      method: "POST", headers, body: JSON.stringify({ word: "routine", meaningAr: "روتين" }),
    }));
    const del = await handle(new Request("http://x/api/vocab/ROUTINE", { method: "DELETE", headers }));
    expect(((await del.json()) as any).vocab).toHaveLength(0);
    expect(del.headers.get("x-content-type-options")).toBe("nosniff");
    expect(del.headers.get("referrer-policy")).toBe("no-referrer");
    expect(del.headers.get("access-control-allow-origin")).toBeNull();
  });

  it("api buildHeaders merges caller headers but protects Content-Type and x-anon-id", () => {
    const h = buildHeaders(
      { "Content-Type": "text/plain", "x-anon-id": "spoofed", "x-extra": "kept" },
      "real-id",
    );
    expect(h.get("content-type")).toBe("application/json");
    expect(h.get("x-anon-id")).toBe("real-id");
    expect(h.get("x-extra")).toBe("kept");
    const h2 = buildHeaders(new Headers({ authorization: "Bearer t" }), "real-id");
    expect(h2.get("authorization")).toBe("Bearer t");
    expect(h2.get("x-anon-id")).toBe("real-id");
  });

  it("pruneRateLimitBuckets evicts expired keys and trims stale hits", () => {
    const now = 1_000_000;
    const buckets = new Map<string, number[]>([
      ["expired", [now - 120_000, now - 90_000]],
      ["mixed", [now - 90_000, now - 1_000]],
      ["fresh", [now - 500]],
    ]);
    const removed = pruneRateLimitBuckets(buckets, 60_000, now);
    expect(removed).toBe(1);
    expect(buckets.has("expired")).toBe(false);
    expect(buckets.get("mixed")).toEqual([now - 1_000]);
    expect(buckets.get("fresh")).toEqual([now - 500]);
  });

  it("CORS allowlist: env origins + localhost in dev only", () => {
    const prod = { NODE_ENV: "production", ALLOWED_ORIGINS: "https://read-to-speak.example.workers.dev" } as NodeJS.ProcessEnv;
    expect(isOriginAllowed("https://read-to-speak.example.workers.dev", prod)).toBe(true);
    expect(isOriginAllowed("https://evil.example", prod)).toBe(false);
    expect(isOriginAllowed("http://localhost:5173", prod)).toBe(false);
    expect(isOriginAllowed("http://localhost:5173", { NODE_ENV: "development" } as NodeJS.ProcessEnv)).toBe(true);
    expect(isOriginAllowed(undefined, prod)).toBe(true);
  });

  it("backend sets security headers", async () => {
    const app = createApp(new MemoryStore());
    const r = await request(app).get("/api/health");
    expect(r.headers["x-content-type-options"]).toBe("nosniff");
    expect(r.headers["referrer-policy"]).toBe("no-referrer");
  });
});
