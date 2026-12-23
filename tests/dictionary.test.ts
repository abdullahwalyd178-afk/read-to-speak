import { describe, it, expect } from "vitest";
import { searchDictionary, DICT_ENTRIES } from "../shared/dictionary";
import { createWorkerHandler, type KVLike } from "../worker/src/index";

describe("قاموس لغة dictionary", () => {
  it("aggregates all banks into a broad offline dictionary", () => {
    expect(DICT_ENTRIES.length).toBeGreaterThan(300);
    const sources = new Set(DICT_ENTRIES.map(e => e.source.split(":")[0]));
    expect(sources.size).toBeGreaterThanOrEqual(5);
  });
  it("has no duplicate headwords, so a translate lookup can never pick the wrong meaning", () => {
    const words = DICT_ENTRIES.map(e => e.word.toLowerCase());
    const dupes = words.filter((w, i) => words.indexOf(w) !== i);
    expect(dupes).toEqual([]);
    // The one wording difference between banks ("significant") must still be a single entry.
    const significant = DICT_ENTRIES.filter(e => e.word === "significant");
    expect(significant.length).toBe(1);
  });

  it("English search: exact first, then prefix matches", () => {
    const { results } = searchDictionary("routine");
    expect(results[0].word).toBe("routine");
    expect(results[0].meaningAr).toContain("روتين");
    const pref = searchDictionary("jour");
    expect(pref.results.map(r => r.word)).toContain("journey");
  });
  it("Arabic meaning search finds the English word", () => {
    const { results } = searchDictionary("رحلة");
    expect(results.map(r => r.word)).toContain("journey");
    const cam = searchDictionary("كرسي");
    expect(cam.results.map(r => r.word)).toContain("chair");
  });
  it("phrasal verbs and idioms are searchable", () => {
    expect(searchDictionary("look forward").results[0]?.word).toBe("look forward to");
    expect(searchDictionary("piece of cake").results[0]?.meaningAr).toContain("سهل");
  });
  it("not-found returns honest empty + close suggestions", () => {
    const miss = searchDictionary("journy"); // typo of journey
    expect(miss.results).toHaveLength(0);
    expect(miss.suggestions.map(s => s.word)).toContain("journey");
    const none = searchDictionary("zzzzqqqq");
    expect(none.results).toHaveLength(0);
  });
  it("save-from-dictionary persists into state with SRS fields", async () => {
    const map = new Map<string, string>();
    const kv: KVLike = { get: async k => map.get(k) ?? null, put: async (k, v) => { map.set(k, v); } };
    const handle = createWorkerHandler({ kv });
    const headers = { "x-anon-id": "66666666-6666-4666-8666-666666666666", "content-type": "application/json" };
    const entry = searchDictionary("achieve").results[0];
    const res = await handle(new Request("https://x/api/vocab", {
      method: "POST", headers,
      body: JSON.stringify({ word: entry.word, meaningAr: entry.meaningAr, example: entry.example, level: entry.level ?? "B1" }),
    }));
    expect(res.status).toBe(201);
    const d = await res.json();
    const saved = d.state.vocab.find((w: any) => w.word === "achieve");
    expect(saved).toBeTruthy();
    expect(saved.dueAt).toBeTruthy();
    expect(saved.reviews).toBe(0);
  });
});

import { resolveDictionaryQuery, parseDictionaryApi } from "../shared/dictapi";

const DICT_OK = [{
  word: "serendipity", phonetic: "/ˌserənˈdɪpəti/",
  phonetics: [{ text: "/ˌserənˈdɪpəti/", audio: "https://example.com/s.mp3" }],
  meanings: [{ partOfSpeech: "noun", synonyms: ["chance"], antonyms: [],
    definitions: [{ definition: "Finding something good by accident.", example: "It was pure serendipity.", synonyms: ["luck"], antonyms: [] }] }],
}];
const jsonRes = (body: any, status = 200) => ({ ok: status < 300, status, json: async () => body });

describe("online dictionary timeout", () => {
  it("a hanging provider degrades to unavailable instead of hanging the request", async () => {
    const hang: any = () => new Promise(() => { /* never settles */ });
    const started = Date.now();
    const out = await resolveDictionaryQuery("escalator", hang, undefined, 30);
    expect("error" in out).toBe(true);
    expect((out as any).error).toBe("unavailable");
    expect(Date.now() - started).toBeLessThan(1000);
  });
});

describe("online dictionary (mocked providers)", () => {
  it("parses dictionaryapi.dev payload", () => {
    const e = parseDictionaryApi(DICT_OK)!;
    expect(e.phonetic).toContain("serən");
    expect(e.audio).toContain(".mp3");
    expect(e.meanings[0].definitions[0].example).toContain("serendipity");
  });
  it("EN lookup + Arabic translation, then cache hit skips network", async () => {
    let calls = 0;
    const fetchFn = async (url: string) => {
      calls++;
      if (url.includes("dictionaryapi")) return jsonRes(DICT_OK);
      if (url.includes("mymemory")) return jsonRes({ responseData: { translatedText: "صدفة سعيدة" } });
      throw new Error("unexpected " + url);
    };
    const store = new Map<string, string>();
    const cache = { get: async (k: string) => store.get(k) ?? null, put: async (k: string, v: string) => { store.set(k, v); } };
    const first: any = await resolveDictionaryQuery("serendipity", fetchFn, cache);
    expect(first.entry.meaningAr).toBe("صدفة سعيدة");
    expect(first.cached).toBe(false);
    const callsAfterFirst = calls;
    const second: any = await resolveDictionaryQuery("serendipity", fetchFn, cache);
    expect(second.cached).toBe(true);
    expect(calls).toBe(callsAfterFirst);
  });
  it("Arabic query resolves through local bank to EN entry", async () => {
    const fetchFn = async (url: string) => {
      if (url.includes("dictionaryapi")) return jsonRes([{ ...DICT_OK[0], word: "journey" }]);
      return jsonRes({ responseData: { translatedText: "رحلة" } });
    };
    const out: any = await resolveDictionaryQuery("رحلة", fetchFn);
    expect(out.entry.word).toBe("journey");
  });
  it("not-found and provider-down are distinct honest errors", async () => {
    const nf: any = await resolveDictionaryQuery("zzzzqq", async () => jsonRes({}, 404));
    expect(nf.error).toBe("not_found");
    const down: any = await resolveDictionaryQuery("journey", async () => { throw new Error("net"); });
    expect(down.error).toBe("unavailable");
  });
  it("MyMemory quota warning falls back to gtx translation", async () => {
    const fetchFn = async (url: string) => {
      if (url.includes("dictionaryapi")) return jsonRes(DICT_OK);
      if (url.includes("mymemory")) return jsonRes({ responseData: { translatedText: "MYMEMORY WARNING: YOU USED ALL AVAILABLE FREE TRANSLATIONS" } });
      if (url.includes("googleapis")) return jsonRes([[["صدفة", "serendipity"]]]);
      throw new Error(url);
    };
    const out: any = await resolveDictionaryQuery("serendipity", fetchFn);
    expect(out.entry.meaningAr).toBe("صدفة");
  });
  it("worker route proxies + caches in KV", async () => {
    const map = new Map<string, string>();
    const kv: KVLike = { get: async k => map.get(k) ?? null, put: async (k, v) => { map.set(k, v); } };
    let dictCalls = 0;
    const handle = createWorkerHandler({ kv, fetchFn: async (url: string) => {
      if (url.includes("dictionaryapi")) { dictCalls++; return jsonRes(DICT_OK); }
      return jsonRes({ responseData: { translatedText: "صدفة سعيدة" } });
    }});
    const headers = { "x-anon-id": "77777777-7777-4777-8777-777777777777" };
    const r1 = await handle(new Request("https://x/api/dictionary?q=serendipity", { headers }));
    expect(r1.status).toBe(200);
    expect((await r1.json()).entry.meaningAr).toBe("صدفة سعيدة");
    const r2 = await handle(new Request("https://x/api/dictionary?q=serendipity", { headers }));
    expect((await r2.json()).cached).toBe(true);
    expect(dictCalls).toBe(1);
    expect(map.has("dict:serendipity")).toBe(true);
  });
});
