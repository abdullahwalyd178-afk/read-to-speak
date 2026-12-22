import { describe, it, expect } from "vitest";
import { createWorkerHandler, type KVLike } from "../worker/src/index";
import { mergeSavedVocab } from "../frontend/src/api";
import { LESSONS } from "../shared/content";

const U = "44444444-4444-4444-8444-444444444444";
const headers = { "x-anon-id": U, "content-type": "application/json" };
const req = (path: string, init: RequestInit = {}) =>
  new Request(`https://read-to-speak.example.workers.dev${path}`, { ...init, headers });

/** KV whose reads lag writes once — simulates eventual-consistency stale read. */
class LaggingKV implements KVLike {
  map = new Map<string, string>();
  private stale = new Map<string, string | null>();
  async get(key: string) {
    if (this.stale.has(key)) { const v = this.stale.get(key)!; this.stale.delete(key); return v; }
    return this.map.get(key) ?? null;
  }
  async put(key: string, value: string) {
    this.stale.set(key, this.map.get(key) ?? null); // next read sees old value
    this.map.set(key, value);
  }
}

describe("save word from lesson (live-site bug)", () => {
  it("save response carries authoritative state with the word + stats count", async () => {
    const kv = new LaggingKV();
    const handle = createWorkerHandler({ kv });
    const word = LESSONS[0].vocab.find(v => v.word === "routine") ?? LESSONS[0].vocab[0];
    const res = await handle(req("/api/vocab", {
      method: "POST",
      body: JSON.stringify({ ...word, level: LESSONS[0].level }),
    }));
    expect(res.status).toBe(201);
    const d = await res.json();
    // Frontend applies this state immediately: كلماتي + stats both read vocab.length
    expect(d.vocab.map((w: any) => w.word)).toContain(word.word);
    expect(d.state.vocab.map((w: any) => w.word)).toContain(word.word);
    expect(d.state.vocab.length).toBe(1);

    // Immediate refetch may be stale (KV lag) — merge must keep the word visible.
    const stale = await (await handle(req("/api/state"))).json();
    const merged = mergeSavedVocab(stale.state.vocab, d.state.vocab, new Set([word.word]));
    expect(merged.map(w => w.word)).toContain(word.word);

    // After consistency catches up (reload), the word persists from the server.
    const fresh = await (await handle(req("/api/state"))).json();
    expect(fresh.state.vocab.map((w: any) => w.word)).toContain(word.word);
    expect(fresh.state.vocab.length).toBe(1);
  });

  it("mergeSavedVocab never resurrects untracked (deleted) words", () => {
    const local = [{ word: "routine" }, { word: "habit" }];
    expect(mergeSavedVocab([], local, new Set(["routine"])).map(w => w.word)).toEqual(["routine"]);
    expect(mergeSavedVocab([], local, new Set()).length).toBe(0);
    const server = [{ word: "routine" }];
    expect(mergeSavedVocab(server, local, new Set(["routine"]))).toEqual(server);
  });
});
