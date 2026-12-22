import { describe, it, expect } from "vitest";
import { SITUATIONS, generateSituation, DIALOGUES, lookupIdiom, lookupObject } from "../shared/mini";
import { createWorkerHandler, type KVLike } from "../worker/src/index";

describe("Tiny Lesson situation generation", () => {
  it("matches authored banks by Arabic and English keywords", () => {
    expect(generateSituation("عايز أطلب أكل في مطعم").id).toBe("food");
    expect(generateSituation("job interview tomorrow").id).toBe("interview");
    expect(generateSituation("doctor").id).toBe("doctor");
  });
  it("typed custom situation still yields a full mini-lesson", () => {
    const s = generateSituation("at the barber");
    expect(s.id).toBe("custom");
    expect(s.vocab.length).toBeGreaterThanOrEqual(5);
    expect(s.phrases.length).toBeGreaterThanOrEqual(4);
    expect(s.prompt).toContain("barber");
    expect(s.targetWords.length).toBeGreaterThan(0);
  });
  it("every authored situation is complete", () => {
    for (const s of SITUATIONS) {
      expect(s.vocab.length).toBeGreaterThanOrEqual(5);
      expect(s.phrases.length).toBeGreaterThanOrEqual(4);
      expect(s.grammarAr.length).toBeGreaterThan(10);
      expect(s.targetWords.length).toBeGreaterThan(0);
    }
  });
});

describe("Slang Hang dialogue idioms", () => {
  it("every idiom actually appears in its dialogue lines", () => {
    for (const d of DIALOGUES) {
      const text = d.lines.map(l => l.text).join(" ").toLowerCase();
      for (const i of d.idioms) expect(text).toContain(i.phrase.toLowerCase());
    }
  });
  it("idiom lookup is case-insensitive and honest on misses", () => {
    expect(lookupIdiom(DIALOGUES[0], "My Treat")?.meaningAr).toContain("هدفع");
    expect(lookupIdiom(DIALOGUES[0], "not an idiom")).toBeNull();
  });
});

describe("Word Cam lookup + save", () => {
  it("finds common objects, rejects unknown ones without faking", () => {
    expect(lookupObject("chair")?.meaningAr).toBe("كرسي");
    expect(lookupObject("  LAPTOP ")?.word).toBe("laptop");
    expect(lookupObject("spaceship")).toBeNull();
    expect(lookupObject("")).toBeNull();
  });
  it("a word-cam word saves through the API into state", async () => {
    const map = new Map<string, string>();
    const kv: KVLike = { get: async k => map.get(k) ?? null, put: async (k, v) => { map.set(k, v); } };
    const handle = createWorkerHandler({ kv });
    const headers = { "x-anon-id": "55555555-5555-4555-8555-555555555555", "content-type": "application/json" };
    const obj = lookupObject("mirror")!;
    const res = await handle(new Request("https://x/api/vocab", {
      method: "POST", headers,
      body: JSON.stringify({ word: obj.word, meaningAr: obj.meaningAr, example: obj.example, level: "A2" }),
    }));
    expect(res.status).toBe(201);
    const d = await res.json();
    expect(d.state.vocab.map((w: any) => w.word)).toContain("mirror");
  });
});
