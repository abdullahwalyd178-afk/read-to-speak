import { describe, it, expect } from "vitest";
import { createWorkerHandler, type KVLike } from "../worker/src/index";
import { LESSONS } from "../shared/content";

class FakeKV implements KVLike {
  map = new Map<string, string>();
  async get(key: string) { return this.map.get(key) ?? null; }
  async put(key: string, value: string) { this.map.set(key, value); }
}

const USER_A = "11111111-1111-4111-8111-111111111111";
const USER_B = "22222222-2222-4222-8222-222222222222";
const lesson = LESSONS[0];

function req(path: string, init: { method?: string; uid?: string; body?: unknown } = {}) {
  return new Request(`https://read-to-speak.example.workers.dev${path}`, {
    method: init.method ?? "GET",
    headers: {
      "content-type": "application/json",
      ...(init.uid ? { "x-anon-id": init.uid } : {}),
    },
    body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
  });
}

describe("Cloudflare Worker handler", () => {
  it("translate falls back to the online dictionary when no local bank has the word", async () => {
    const okFetch = async (u: string) => {
      if (u.includes("dictionaryapi.dev"))
        return new Response(JSON.stringify([{
          word: "escalator", phonetic: "/ˈeskəleɪtə/",
          meanings: [{ partOfSpeech: "noun", definitions: [{ definition: "A moving staircase." }] }],
        }]), { status: 200, headers: { "content-type": "application/json" } });
      // Translation endpoint: the Arabic gloss for the online entry.
      return new Response(JSON.stringify({ responseData: { translatedText: "سلم متحرك" } }),
        { status: 200, headers: { "content-type": "application/json" } });
    };
    const handle = createWorkerHandler({ kv: new FakeKV() as any, fetchFn: okFetch as any });
    const r = await handle(req("/api/translate", { method: "POST", body: { word: "escalator" } }));
    const body = await r.json() as any;
    expect(r.status).toBe(200);
    expect(body.found).toBe(true);
    expect(body.meaningAr).toBeTruthy();
  });

  it("translate stays honest when the online dictionary is unavailable", async () => {
    const badFetch = async () => { throw new Error("offline"); };
    const handle = createWorkerHandler({ kv: new FakeKV() as any, fetchFn: badFetch as any });
    const r = await handle(req("/api/translate", { method: "POST", body: { word: "escalator" } }));
    const body = await r.json() as any;
    expect(body.found).toBe(false);
    expect(body.lookupFailed).toBe(true);
    expect(body.meaningAr).toContain("مش متاح");
  });

  it("health + catalogue + honest 404", async () => {
    const handle = createWorkerHandler({ kv: new FakeKV() });
    const health = await handle(req("/api/health"));
    expect(health.status).toBe(200);
    expect((await health.json()).ok).toBe(true);
    const books = await handle(req("/api/books"));
    expect((await books.json()).books.length).toBe(12);
    const nf = await handle(req("/api/unknown"));
    expect(nf.status).toBe(404);
    expect((await nf.json()).error.code).toBe("NOT_FOUND");
  });

  it("C2: two anon ids are fully isolated in KV", async () => {
    const kv = new FakeKV();
    const handle = createWorkerHandler({ kv });
    const save = await handle(req("/api/vocab", {
      method: "POST", uid: USER_A,
      body: { word: lesson.vocab[0].word, meaningAr: lesson.vocab[0].meaningAr },
    }));
    expect(save.status).toBe(201);
    const stateA = await (await handle(req("/api/state", { uid: USER_A }))).json();
    const stateB = await (await handle(req("/api/state", { uid: USER_B }))).json();
    expect(stateA.state.vocab).toHaveLength(1);
    expect(stateA.state.xp).toBeGreaterThan(0);
    expect(stateB.state.vocab).toHaveLength(0);
    expect(stateB.state.xp).toBe(0);
    expect([...kv.map.keys()]).toEqual([`user:${USER_A}`]);
    const noId = await handle(req("/api/state"));
    expect(noId.status).toBe(400);
    expect((await noId.json()).error.code).toBe("INVALID_ANON_ID");
  });

  it("C4: skip-completion is rejected 422, real answers score server-side", async () => {
    const handle = createWorkerHandler({ kv: new FakeKV() });
    const skip = await handle(req(`/api/lessons/${lesson.id}/complete`, {
      method: "POST", uid: USER_A, body: { score: 100 },
    }));
    expect(skip.status).toBe(422);
    expect((await skip.json()).error.code).toBe("INCOMPLETE_LESSON");
    const done = await handle(req(`/api/lessons/${lesson.id}/complete`, {
      method: "POST", uid: USER_A,
      body: {
        mcqAnswers: lesson.mcqs.map(m => m.answer),
        speakingAnswers: lesson.speaking.map(s => `I practise ${s.targetWords[0] ?? "English"} every day at home and it helps me a lot.`),
      },
    }));
    expect(done.status).toBe(200);
    const body = await done.json();
    expect(body.score).toBeGreaterThan(0);
    expect(body.xpEarned).toBeGreaterThan(0);
  });

  it("H7: emoji-only answer rejected with helpful Arabic message", async () => {
    const handle = createWorkerHandler({ kv: new FakeKV() });
    const res = await handle(req("/api/evaluate", {
      method: "POST", uid: USER_A, body: { text: "😀😀😀" },
    }));
    expect(res.status).toBe(400);
    expect((await res.json()).error.message).toMatch(/[\u0600-\u06FF]/);
  });

  it("rate limiter returns 429 with retryAfter", async () => {
    const handle = createWorkerHandler({ kv: new FakeKV(), rateLimit: { max: 2, windowMs: 60_000 } });
    const send = () => handle(req("/api/chat", {
      method: "POST", uid: USER_A,
      body: { text: "I practise English every day at home", lessonId: lesson.id },
    }));
    expect((await send()).status).toBe(200);
    expect((await send()).status).toBe(200);
    const third = await send();
    expect(third.status).toBe(429);
    expect((await third.json()).error.retryAfter).toBeGreaterThan(0);
  });

  it("non-API paths delegate to the ASSETS binding", async () => {
    const handle = createWorkerHandler({ kv: new FakeKV() });
    const res = await handle(req("/some/spa/route"), {
      ASSETS: { fetch: async () => new Response("<html>spa</html>", { status: 200 }) },
    });
    expect(res.status).toBe(200);
    expect(await res.text()).toContain("spa");
  });
});
