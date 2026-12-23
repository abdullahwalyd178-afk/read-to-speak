import { describe, it, expect } from "vitest";
import { searchDictionary, DICT_ENTRIES } from "../shared/dictionary";
import { createWorkerHandler, createAiTranslate, AI_DAILY_LIMIT, type KVLike } from "../worker/src/index";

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

import { resolveDictionaryQuery, parseDictionaryApi, parseWiktionary } from "../shared/dictapi";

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
    expect(map.has("dict:v2:serendipity")).toBe(true);
  });

  /* The provider the app shipped with (dictionaryapi.dev) now answers with a
     Cloudflare challenge, so lookups silently failed for every word outside the
     embedded bank. Wiktionary is the primary provider now, and an outage must
     never be reported to the user as "this word does not exist". */
  const WIKT_OK = {
    en: [{
      partOfSpeech: "Adjective",
      language: "English",
      definitions: [{
        definition: 'Lasting for a <a rel="mw:WikiLink" href="/wiki/short">short</a> period of time.',
        parsedExamples: [{ example: "An ephemeral pleasure." }],
      }],
    }],
  };

  it("parses Wiktionary definitions and strips inline HTML", () => {
    const e = parseWiktionary(WIKT_OK, "Ephemeral")!;
    expect(e.word).toBe("ephemeral");
    expect(e.provider).toBe("wiktionary");
    expect(e.meanings[0].partOfSpeech).toBe("Adjective");
    expect(e.meanings[0].definitions[0].definition).toBe("Lasting for a short period of time.");
    expect(e.meanings[0].definitions[0].definition).not.toContain("<a");
    expect(e.meanings[0].definitions[0].example).toBe("An ephemeral pleasure.");
  });

  it("identifies itself on every provider call, because Wiktionary 403s a bare request", async () => {
    const seen: any[] = [];
    const fetchFn = async (url: string, init?: any) => {
      seen.push({ url, ua: init?.headers?.["user-agent"] });
      if (url.includes("wiktionary")) return jsonRes(WIKT_OK);
      return jsonRes({ responseData: { translatedText: "عابر" } });
    };
    const out: any = await resolveDictionaryQuery("ephemeral", fetchFn);
    expect(out.entry.provider).toBe("wiktionary");
    const first = seen.find(s => s.url.includes("wiktionary"));
    expect(first.ua).toBeTruthy();
    expect(String(first.ua)).toContain("read-to-speak");
  });

  it("falls back to dictionaryapi.dev when Wiktionary is blocked", async () => {
    const fetchFn = async (url: string) => {
      if (url.includes("wiktionary")) return { ok: false, status: 403, json: async () => ({}) };
      if (url.includes("dictionaryapi")) return jsonRes(DICT_OK);
      return jsonRes({ responseData: { translatedText: "صدفة سعيدة" } });
    };
    const out: any = await resolveDictionaryQuery("serendipity", fetchFn);
    expect(out.entry.provider).toBe("dictionaryapi");
    expect(out.entry.meaningAr).toBe("صدفة سعيدة");
  });

  it("reports an outage as an outage, not as a missing word", async () => {
    const blocked = async () => ({ ok: false, status: 403, json: async () => ({}) });
    const out: any = await resolveDictionaryQuery("ephemeral", blocked);
    expect(out.error).toBe("unavailable");

    const kv: KVLike = { get: async () => null, put: async () => {} };
    const handle = createWorkerHandler({ kv, fetchFn: blocked as any });
    const headers = { "x-anon-id": "88888888-8888-4888-8888-888888888888" };
    const r = await handle(new Request("https://x/api/translate", {
      method: "POST", headers, body: JSON.stringify({ word: "ephemeral" }),
    }));
    const body: any = await r.json();
    expect(body.found).toBe(false);
    expect(body.lookupFailed).toBe(true);
    expect(body.meaningAr).toContain("مش متاح");
    expect(body.meaningAr).not.toContain("مش موجودة في القاموس المدمج");
  });

  it("never serves or stores a cached entry that has no Arabic meaning", async () => {
    const store = new Map<string, string>();
    const cache = { get: async (k: string) => store.get(k) ?? null, put: async (k: string, v: string) => { store.set(k, v); } };
    // An entry cached by the old code: definition, no Arabic.
    store.set("dict:v2:ephemeral", JSON.stringify({ at: Date.now(), entry: { word: "ephemeral", meanings: [{ partOfSpeech: "Adjective", definitions: [{ definition: "short-lived", synonyms: [], antonyms: [] }], synonyms: [], antonyms: [] }], source: "online" } }));
    const fetchFn = async (url: string) => {
      if (url.includes("wiktionary")) return jsonRes(WIKT_OK);
      return jsonRes({ responseData: { translatedText: "عابر" } });
    };
    const out: any = await resolveDictionaryQuery("ephemeral", fetchFn, cache);
    expect(out.entry.meaningAr).toBe("عابر");
    expect(JSON.parse(store.get("dict:v2:ephemeral")!).entry.meaningAr).toBe("عابر");

    // A lookup that still ends without Arabic must not be written to the cache.
    const store2 = new Map<string, string>();
    const cache2 = { get: async (k: string) => store2.get(k) ?? null, put: async (k: string, v: string) => { store2.set(k, v); } };
    const noArabic = async (url: string) => {
      if (url.includes("wiktionary")) return jsonRes(WIKT_OK);
      return { ok: false, status: 503, json: async () => ({}) };
    };
    await resolveDictionaryQuery("ephemeral", noArabic, cache2);
    expect(store2.has("dict:v2:ephemeral")).toBe(false);
  });

  it("counts AI lookups per day and stops at the guard instead of burning the allowance", async () => {
    const map = new Map<string, string>();
    const kv: KVLike = { get: async k => map.get(k) ?? null, put: async (k, v) => { map.set(k, v); } };
    let calls = 0;
    const ai = { run: async () => { calls++; return { response: "مؤقت" }; } };
    const day = () => new Date("2026-12-23T10:00:00Z");

    const translate = createAiTranslate(ai, kv, 2, day);
    expect(await translate("ephemeral", "en", "ar")).toBe("مؤقت");
    expect(await translate("quixotic", "en", "ar")).toBe("مؤقت");
    // Third lookup the same day is past the guard: no model call, no Arabic.
    expect(await translate("ubiquitous", "en", "ar")).toBeNull();
    expect(calls).toBe(2);
    expect(map.get("ai:count:2026-12-23")).toBe("2");

    // A new day starts a fresh budget.
    const nextDay = createAiTranslate(ai, kv, 2, () => new Date("2026-12-24T00:05:00Z"));
    expect(await nextDay("ameliorate", "en", "ar")).toBe("مؤقت");
    expect(calls).toBe(3);
    expect(AI_DAILY_LIMIT).toBeGreaterThan(100);
  });

  it("uses the Workers AI translate function first and returns a real Arabic meaning", async () => {
    const fetchFn = async (url: string) => {
      if (url.includes("wiktionary")) return jsonRes(WIKT_OK);
      throw new Error("the HTTP translation providers must not be called when AI answers");
    };
    const kv: KVLike = { get: async () => null, put: async () => {} };
    const handle = createWorkerHandler({
      kv, fetchFn: fetchFn as any,
      translateFn: async (text: string) => (text === "ephemeral" ? "مؤقت" : null),
    });
    const headers = { "x-anon-id": "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb" };
    const r = await handle(new Request("https://x/api/translate", {
      method: "POST", headers, body: JSON.stringify({ word: "ephemeral" }),
    }));
    const body: any = await r.json();
    expect(body.found).toBe(true);
    expect(body.meaningAr).toBe("مؤقت");
    expect(body.meaningArMissing).toBeUndefined();
  });

  it("falls back to the HTTP providers when the AI translation returns nothing usable", async () => {
    const fetchFn = async (url: string) => {
      if (url.includes("wiktionary")) return jsonRes(WIKT_OK);
      if (url.includes("mymemory")) return jsonRes({ responseData: { translatedText: "عابر" } });
      throw new Error(url);
    };
    const kv: KVLike = { get: async () => null, put: async () => {} };
    const handle = createWorkerHandler({
      kv, fetchFn: fetchFn as any,
      translateFn: async () => null,
    });
    const headers = { "x-anon-id": "cccccccc-cccc-4ccc-8ccc-cccccccccccc" };
    const r = await handle(new Request("https://x/api/translate", {
      method: "POST", headers, body: JSON.stringify({ word: "ephemeral" }),
    }));
    const body: any = await r.json();
    expect(body.found).toBe(true);
    expect(body.meaningAr).toBe("عابر");
  });

  it("returns the English definition, not a fake not-found, when the Arabic leg fails", async () => {
    const fetchFn = async (url: string) => {
      if (url.includes("wiktionary")) return jsonRes(WIKT_OK);
      // Both Arabic translation providers are down.
      return { ok: false, status: 503, json: async () => ({}) };
    };
    const kv: KVLike = { get: async () => null, put: async () => {} };
    const handle = createWorkerHandler({ kv, fetchFn: fetchFn as any });
    const headers = { "x-anon-id": "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" };
    const r = await handle(new Request("https://x/api/translate", {
      method: "POST", headers, body: JSON.stringify({ word: "ephemeral" }),
    }));
    const body: any = await r.json();
    expect(body.found).toBe(true);
    expect(body.meaningArMissing).toBe(true);
    expect(body.definitionEn).toContain("short period of time");
    expect(body.meaningAr).toContain("التعريف بالإنجليزي");
    expect(body.meaningAr).not.toContain("مش موجودة في القاموس المدمج");
  });

  it("a provider that timed out or was refused can never turn into not_found", async () => {
    // Wiktionary 404s, dictionaryapi is refused (403): the word is unknown, not missing.
    const mixed = async (url: string) => {
      if (url.includes("wiktionary")) return jsonRes({}, 404);
      return { ok: false, status: 403, json: async () => ({}) };
    };
    const out: any = await resolveDictionaryQuery("quixotic", mixed);
    expect(out.error).toBe("unavailable");

    // A timeout on one provider and a 404 on the other is still an outage.
    const timedOut = async (url: string) => {
      if (url.includes("wiktionary")) throw new Error("timeout");
      return jsonRes({}, 404);
    };
    const out2: any = await resolveDictionaryQuery("quixotic", timedOut);
    expect(out2.error).toBe("unavailable");

    // Only every provider answering a clean 404 means the word is missing.
    const both404 = async () => jsonRes({}, 404);
    const out3: any = await resolveDictionaryQuery("zzzzqq", both404);
    expect(out3.error).toBe("not_found");
  });

  it("keeps the honest not-found message when every provider says 404", async () => {
    const kv: KVLike = { get: async () => null, put: async () => {} };
    const handle = createWorkerHandler({ kv, fetchFn: (async () => jsonRes({}, 404)) as any });
    const headers = { "x-anon-id": "99999999-9999-4999-8999-999999999999" };
    const r = await handle(new Request("https://x/api/translate", {
      method: "POST", headers, body: JSON.stringify({ word: "zzzzqq" }),
    }));
    const body: any = await r.json();
    expect(body.found).toBe(false);
    expect(body.lookupFailed).toBeUndefined();
    expect(body.meaningAr).toContain("مش موجودة في القاموس المدمج");
  });
});
