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

const QUOTA_RE = /MYMEMORY WARNING|QUOTA|LIMIT/i;

export async function translateText(text: string, from: string, to: string, fetchFn: FetchFn): Promise<string | null> {
  // MyMemory first (documented free API), quota-aware.
  try {
    const r = await fetchFn(`https://api.mymemory.translated.net/get?q=${encodeURIComponent(text)}&langpair=${from}%7C${to}`);
    if (r.ok) {
      const d = await r.json();
      const t = d?.responseData?.translatedText as string | undefined;
      if (t && !QUOTA_RE.test(t)) return t;
    }
  } catch { /* fall through */ }
  // Google Translate gtx fallback (unofficial, no key).
  try {
    const r = await fetchFn(`https://translate.googleapis.com/translate_a/single?client=gtx&sl=${from}&tl=${to}&dt=t&q=${encodeURIComponent(text)}`);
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

export async function lookupOnline(word: string, fetchFn: FetchFn, localMeaningAr?: string): Promise<OnlineResult> {
  let res: any;
  try {
    res = await fetchFn(`https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(word)}`);
  } catch { return { ok: false, reason: "unavailable" }; }
  if (res.status === 404) return { ok: false, reason: "not_found" };
  if (!res.ok) return { ok: false, reason: "unavailable" };
  let entry: OnlineEntry | null = null;
  try { entry = parseDictionaryApi(await res.json()); } catch { /* malformed */ }
  if (!entry) return { ok: false, reason: "unavailable" };
  entry.meaningAr = localMeaningAr ?? (await translateText(entry.word, "en", "ar", fetchFn)) ?? undefined;
  return { ok: true, entry };
}

import { searchDictionary } from "./dictionary.js";

export interface DictCache { get(key: string): Promise<string | null>; put(key: string, value: string): Promise<void> }

/** Full query resolution: Arabic -> translate to EN -> online lookup;
 *  English -> online lookup with local meaning preferred. Cached 30 days. */
export async function resolveDictionaryQuery(
  query: string, fetchFn: FetchFn, cache?: DictCache, timeoutMs = LOOKUP_TIMEOUT_MS,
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
  const cacheKey = `dict:${word}`;
  if (cache) {
    try {
      const hit = await cache.get(cacheKey);
      if (hit) {
        const parsed = JSON.parse(hit);
        if (Date.now() - parsed.at < 30 * 24 * 3600 * 1000) return { entry: parsed.entry, cached: true };
      }
    } catch { /* cache is best-effort */ }
  }
  const localMeaning = searchDictionary(word).results.find(r => r.word === word)?.meaningAr;
  const result = await lookupOnline(word, bounded, localMeaning);
  if (!result.ok)
    return { error: result.reason, suggestions: searchDictionary(word).suggestions.map(s => s.word) };
  if (cache) { try { await cache.put(cacheKey, JSON.stringify({ at: Date.now(), entry: result.entry })); } catch { /* ignore */ } }
  return { entry: result.entry, cached: false };
}
