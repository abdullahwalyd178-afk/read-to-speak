/**
 * Online dictionary lookup (server-side proxy logic, shared by Worker + backend).
 * Provider: Free Dictionary API (dictionaryapi.dev, no key) for phonetics,
 * parts of speech, definitions, examples, synonyms/antonyms and audio.
 * Arabic meaning: local bank first (caller), then MyMemory en->ar, then the
 * Google Translate gtx endpoint as fallback. MyMemory's anonymous quota is
 * small and was observed exhausted, hence the fallback chain. Coverage is
 * whatever the provider has — not a complete English dictionary.
 */
export interface OnlineMeaning {
  partOfSpeech: string;
  definitions: { definition: string; example?: string; synonyms: string[]; antonyms: string[] }[];
  synonyms: string[]; antonyms: string[];
}
export interface OnlineEntry {
  word: string; phonetic?: string; audio?: string;
  meanings: OnlineMeaning[]; meaningAr?: string; source: "online";
  provider?: "wiktionary" | "dictionaryapi";
}
export type FetchFn = (url: string, init?: any) => Promise<any>;

/** Upstream lookups must never hang a request: every provider call is bounded.
 *  A slow or dead provider degrades to the honest "unavailable" path instead. */
export const LOOKUP_TIMEOUT_MS = 4000;

export function withLookupTimeout(fetchFn: FetchFn, ms = LOOKUP_TIMEOUT_MS): FetchFn {
  return async (url: string, init?: any) => {
    const signal = typeof AbortSignal !== "undefined" && typeof (AbortSignal as any).timeout === "function"
      ? (AbortSignal as any).timeout(ms)
      : undefined;
    const race = new Promise((_, reject) => setTimeout(() => reject(new Error("timeout")), ms));
    return Promise.race([fetchFn(url, { ...(init ?? {}), ...(signal ? { signal } : {}) }), race]);
  };
}

export function parseDictionaryApi(data: any): OnlineEntry | null {
  const first = Array.isArray(data) ? data[0] : null;
  if (!first?.word) return null;
  const phonetics = first.phonetics ?? [];
  return {
    word: String(first.word).toLowerCase(),
    phonetic: first.phonetic ?? phonetics.find((p: any) => p.text)?.text,
    audio: phonetics.find((p: any) => p.audio)?.audio || undefined,
    meanings: (first.meanings ?? []).map((m: any) => ({
      partOfSpeech: m.partOfSpeech ?? "",
      definitions: (m.definitions ?? []).slice(0, 4).map((d: any) => ({
        definition: d.definition ?? "", example: d.example || undefined,
        synonyms: d.synonyms ?? [], antonyms: d.antonyms ?? [],
      })),
      synonyms: m.synonyms ?? [], antonyms: m.antonyms ?? [],
    })),
    source: "online",
  };
}

/** Wiktionary refuses requests with no User-Agent at all (403), and a Workers
 *  fetch sends none by default — that is exactly how the first deploy of the
 *  provider swap still came back empty. Identify ourselves and ask for JSON. */
export const PROVIDER_HEADERS = {
  "user-agent": "read-to-speak/1.0 (word lookup; +https://read-to-speak.majlis-chat-sgo7.workers.dev)",
  accept: "application/json",
};

const QUOTA_RE = /MYMEMORY WARNING|QUOTA|LIMIT/i;

export async function translateText(text: string, from: string, to: string, fetchFn: FetchFn): Promise<string | null> {
  // MyMemory first (documented free API), quota-aware.
  try {
    const r = await fetchFn(`https://api.mymemory.translated.net/get?q=${encodeURIComponent(text)}&langpair=${from}%7C${to}`, { headers: PROVIDER_HEADERS });
    if (r.ok) {
      const d = await r.json();
      const t = d?.responseData?.translatedText as string | undefined;
      if (t && !QUOTA_RE.test(t)) return t;
    }
  } catch { /* fall through */ }
  // Google Translate gtx fallback (unofficial, no key).
  try {
    const r = await fetchFn(`https://translate.googleapis.com/translate_a/single?client=gtx&sl=${from}&tl=${to}&dt=t&q=${encodeURIComponent(text)}`, { headers: PROVIDER_HEADERS });
    if (r.ok) {
      const d = await r.json();
      const t = Array.isArray(d?.[0]) ? d[0].map((seg: any) => seg?.[0] ?? "").join("") : "";
      if (t) return t;
    }
  } catch { /* give up honestly */ }
  return null;
}

export type OnlineResult =
  | { ok: true; entry: OnlineEntry }
  | { ok: false; reason: "not_found" | "unavailable" };

/** Wiktionary definitions carry inline HTML links; the UI wants plain text. */
function stripHtml(s: string): string {
  return String(s ?? "")
    .replace(/<[^>]*>/g, "")
    .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ").trim();
}

/** Wiktionary REST: { en: [ { partOfSpeech, definitions: [ { definition, examples } ] } ] } */
export function parseWiktionary(data: any, word: string): OnlineEntry | null {
  const groups = Array.isArray(data?.en)
    ? data.en
    : (Object.values(data ?? {}).find(Array.isArray) as any[]) ?? [];
  const meanings: OnlineMeaning[] = [];
  for (const g of groups.slice(0, 3)) {
    const defs = (Array.isArray(g?.definitions) ? g.definitions : []).slice(0, 4).map((d: any) => ({
      definition: stripHtml(d?.definition),
      example: stripHtml(d?.parsedExamples?.[0]?.example ?? d?.examples?.[0] ?? "") || undefined,
      synonyms: [], antonyms: [],
    })).filter((d: any) => d.definition);
    if (defs.length) meanings.push({ partOfSpeech: String(g?.partOfSpeech ?? ""), definitions: defs, synonyms: [], antonyms: [] });
  }
  if (!meanings.length) return null;
  return { word: word.toLowerCase(), meanings, source: "online", provider: "wiktionary" };
}

interface OnlineProvider {
  name: "wiktionary" | "dictionaryapi";
  url: (word: string) => string;
  parse: (data: any, word: string) => OnlineEntry | null;
}

/** Providers are tried in order. A blocked, throttled or malformed provider is
 *  skipped, not fatal: the next one still answers. Only when every provider
 *  fails do we report "unavailable", and a clean 404 from any provider means
 *  the word really is missing. */
export const ONLINE_PROVIDERS: OnlineProvider[] = [
  {
    name: "wiktionary",
    url: (w) => `https://en.wiktionary.org/api/rest_v1/page/definition/${encodeURIComponent(w)}`,
    parse: parseWiktionary,
  },
  {
    name: "dictionaryapi",
    url: (w) => `https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(w)}`,
    parse: (data, w) => {
      const e = parseDictionaryApi(data);
      return e ? { ...e, word: e.word || w.toLowerCase(), provider: "dictionaryapi" } : null;
    },
  },
];

async function fetchEntry(word: string, fetchFn: FetchFn): Promise<OnlineResult> {
  let sawNotFound = false;
  let sawSkipped = false;
  for (const provider of ONLINE_PROVIDERS) {
    let res: any;
    try { res = await fetchFn(provider.url(word), { headers: PROVIDER_HEADERS }); }
    catch { sawSkipped = true; continue; }
    if (res?.status === 404) { sawNotFound = true; continue; }
    if (!res?.ok) { sawSkipped = true; continue; }
    let entry: OnlineEntry | null = null;
    try { entry = provider.parse(await res.json(), word); } catch { /* malformed payload */ }
    if (entry) return { ok: true, entry };
    sawSkipped = true;
  }
  /* A provider that timed out, was refused or returned garbage proves nothing
     about the word. Only a clean 404 from every provider means "not found";
     anything else is an outage, because calling a real word missing is worse
     than admitting the lookup failed. */
  if (sawSkipped) return { ok: false, reason: "unavailable" };
  return { ok: false, reason: sawNotFound ? "not_found" : "unavailable" };
}

export type TranslateFn = (text: string, from: string, to: string) => Promise<string | null>;

export async function lookupOnline(
  word: string, fetchFn: FetchFn, localMeaningAr?: string, translateFn?: TranslateFn,
): Promise<OnlineResult> {
  const found = await fetchEntry(word, fetchFn);
  if (!found.ok) return found;
  const entry = found.entry;
  let meaningAr = localMeaningAr;
  if (!meaningAr && translateFn) {
    try { meaningAr = (await translateFn(entry.word, "en", "ar")) ?? undefined; } catch { /* fall through to HTTP providers */ }
  }
  if (!meaningAr) meaningAr = (await translateText(entry.word, "en", "ar", fetchFn)) ?? undefined;
  entry.meaningAr = meaningAr;
  return { ok: true, entry };
}

import { searchDictionary } from "./dictionary.js";

export interface DictCache { get(key: string): Promise<string | null>; put(key: string, value: string): Promise<void> }

/** Full query resolution: Arabic -> translate to EN -> online lookup;
 *  English -> online lookup with local meaning preferred. Cached 30 days. */
export async function resolveDictionaryQuery(
  query: string, fetchFn: FetchFn, cache?: DictCache, timeoutMs = LOOKUP_TIMEOUT_MS,
  translateFn?: TranslateFn,
): Promise<{ entry: OnlineEntry; cached: boolean } | { error: "not_found" | "unavailable"; suggestions: string[] }> {
  const bounded = withLookupTimeout(fetchFn, timeoutMs);
  const q = query.trim().toLowerCase();
  const isAr = /[\u0600-\u06FF]/.test(q);
  let word = q;
  if (isAr) {
    const local = searchDictionary(q).results[0];
    if (local) word = local.word;
    else {
      const translated = await translateText(q, "ar", "en", bounded);
      if (!translated) return { error: "unavailable", suggestions: searchDictionary(q).suggestions.map(s => s.word) };
      word = translated.trim().toLowerCase().replace(/[^a-z' -]/g, "");
    }
  }
  /* v2: entries cached before the Arabic fix carry no meaningAr, and serving
     them would keep the English-definition fallback alive for 30 days. */
  const cacheKey = `dict:v2:${word}`;
  if (cache) {
    try {
      const hit = await cache.get(cacheKey);
      if (hit) {
        const parsed = JSON.parse(hit);
        /* A cached entry without its Arabic meaning is stale degradation, not an
           answer: fall through and look the word up again. */
        if (parsed?.entry?.meaningAr && Date.now() - parsed.at < 30 * 24 * 3600 * 1000)
          return { entry: parsed.entry, cached: true };
      }
    } catch { /* cache is best-effort */ }
  }
  const localMeaning = searchDictionary(word).results.find(r => r.word === word)?.meaningAr;
  const result = await lookupOnline(word, bounded, localMeaning, translateFn);
  if (!result.ok)
    return { error: result.reason, suggestions: searchDictionary(word).suggestions.map(s => s.word) };
  /* Only cache a complete answer. A definition without its Arabic meaning is
     a degraded result, and caching it would freeze the degradation. */
  if (cache && result.entry.meaningAr) {
    try { await cache.put(cacheKey, JSON.stringify({ at: Date.now(), entry: result.entry })); } catch { /* ignore */ }
  }
  return { entry: result.entry, cached: false };
}
