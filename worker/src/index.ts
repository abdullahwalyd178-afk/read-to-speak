/**
 * Cloudflare Workers entry — same REST API as backend/src/app.ts (Express),
 * reimplemented with fetch-style handlers (no Express/Node APIs) so the app
 * can run on the free workers.dev subdomain. Shared logic/content is reused
 * verbatim from ../../shared.
 *
 * Persistence: Cloudflare KV (binding STATE_KV), one key per anonymous user
 * id (`user:<uuid>`). Without a KV binding (local tests / first boot) it
 * falls back to an in-memory Map — data then lives only in this isolate.
 *
 * Static frontend: served by the Workers Static Assets binding (ASSETS);
 * wrangler.toml sets run_worker_first for /api/* and SPA fallback for the rest.
 */
import { BOOKS, LESSONS, DICTIONARY } from "../../shared/content.js";
import { DICT_ENTRIES } from "../../shared/dictionary.js";
import { GRAMMAR_DRILLS, PHRASALS, IDIOMS, ACADEMIC, IELTS, WRITING_TASKS } from "../../shared/practice.js";
import {
  validateText, validateEnglishAnswer, correctAnswer, bandEstimate,
  scheduleReview, scoreLesson, ACHIEVEMENTS, streak,
} from "../../shared/logic.js";
import { defaultState, type UserState } from "../../shared/types.js";

import { resolveDictionaryQuery, type FetchFn } from "../../shared/dictapi.js";

/* One lookup table for word meanings: the aggregated dictionary (every vocab
 * bank in the app) wins, the 52-word built-in map stays as the fallback. */
const TRANSLATE_MAP = new Map(DICT_ENTRIES.map((e) => [e.word.toLowerCase(), e.meaningAr]));

/* Minimal structural types — avoids a @cloudflare/workers-types dependency. */
export interface KVLike {
  get(key: string): Promise<string | null>;
  put(key: string, value: string): Promise<void>;
}
export interface WorkerEnv {
  STATE_KV?: KVLike;
  /** Workers AI binding: the only Arabic translation path that answers
   *  Cloudflare's own egress (every free HTTP endpoint measured 403/429/timeout). */
  AI?: { run(model: string, input: any): Promise<any> };
  ASSETS?: { fetch(request: Request): Promise<Response> };
  /** Comma-separated CORS allowlist (parity with backend ALLOWED_ORIGINS). */
  ALLOWED_ORIGINS?: string;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_BODY_BYTES = 256 * 1024;

const defaultCode = (status: number) =>
  status === 400 || status === 422 ? "VALIDATION" : status === 404 ? "NOT_FOUND"
  : status === 429 ? "RATE_LIMITED" : status >= 500 ? "SERVER_ERROR" : "ERROR";

const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "x-content-type-options": "nosniff",
      "referrer-policy": "no-referrer",
    },
  });

/** CORS: only origins in ALLOWED_ORIGINS get an allow-origin header.
 *  Same-origin requests (the normal workers.dev deployment) need none. */
export function allowedOrigin(origin: string | null, env: WorkerEnv = {}): string | null {
  if (!origin) return null;
  const allowed = (env.ALLOWED_ORIGINS ?? "").split(",").map(o => o.trim()).filter(Boolean);
  return allowed.includes(origin) ? origin : null;
}

/** Evict expired rate-limit buckets (parity with backend pruneRateLimitBuckets). */
export function pruneRateLimitBuckets(buckets: Map<string, number[]>, windowMs: number, now = Date.now()): number {
  let removed = 0;
  for (const [key, hits] of buckets) {
    const fresh = hits.filter(t => now - t < windowMs);
    if (!fresh.length) { buckets.delete(key); removed++; }
    else if (fresh.length !== hits.length) buckets.set(key, fresh);
  }
  return removed;
}

const err = (status: number, message: string, code?: string, retryAfter?: number): Response =>
  json({ error: { status, code: code ?? defaultCode(status), message, ...(retryAfter ? { retryAfter } : {}) } }, status);

/** Structured error logging — route/status/code only, never user text. */
const logError = (path: string, method: string, status: number, code: string) =>
  console.error(JSON.stringify({ ts: new Date().toISOString(), route: path, method, status, code }));

/* In-memory fallback store (tests / no KV bound). Per-isolate, non-durable. */
class MemoryKV implements KVLike {
  private map = new Map<string, string>();
  async get(key: string) { return this.map.get(key) ?? null; }
  async put(key: string, value: string) { this.map.set(key, value); }
}
const fallbackKV = new MemoryKV();

export interface WorkerOptions {
  kv?: KVLike;
  rateLimit?: { max: number; windowMs: number };
  fetchFn?: FetchFn;
  /** Arabic translation backed by Workers AI, injected for tests. */
  translateFn?: (text: string, from: string, to: string) => Promise<string | null>;
}

/** Arabic translation through Workers AI. Measured from inside the Worker:
 *  every free HTTP translation endpoint answers 403/429 or times out from
 *  Cloudflare's egress, while this binding answers in 200-700ms with a clean
 *  Arabic word. The 8B model mistranslated several of the same test words, so
 *  the 70B one is used.
 *
 *  The daily counter is a guard, not accounting: Workers AI allows 10,000
 *  neurons a day (~2,500 of these lookups), and a burst must degrade to the
 *  English definition rather than quietly eat the allowance. */
export const AI_MODEL = "@cf/meta/llama-3.3-70b-instruct-fp8-fast";
export const AI_DAILY_LIMIT = 800;

export function createAiTranslate(
  ai: NonNullable<WorkerEnv["AI"]>,
  kv: KVLike,
  limit = AI_DAILY_LIMIT,
  now: () => Date = () => new Date(),
): (text: string, from: string, to: string) => Promise<string | null> {
  return async (text, from, to) => {
    if (from !== "en" || to !== "ar") return null;
    const key = `ai:count:${now().toISOString().slice(0, 10)}`;
    let used = 0;
    try { used = Number((await kv.get(key)) ?? 0) || 0; } catch { /* counter is best-effort */ }
    if (used >= limit) return null;
    try { await kv.put(key, String(used + 1)); } catch { /* keep going: the lookup matters more than the count */ }
    const out = await ai.run(AI_MODEL, {
      messages: [
        { role: "system", content: "You are a dictionary. Translate the English word to Arabic. Reply with only the Arabic translation, no explanation, no transliteration." },
        { role: "user", content: text },
      ],
      max_tokens: 40,
      temperature: 0,
    });
    const arabic = String(out?.response ?? "").trim();
    return arabic && /[\u0600-\u06FF]/.test(arabic) ? arabic : null;
  };
}

export function createWorkerHandler(opts: WorkerOptions = {}) {
  const rl = opts.rateLimit ?? { max: 120, windowMs: 60_000 };
  /* Rate limiting is in-memory per isolate (Workers may run many isolates,
     and counters reset when an isolate is recycled) — same limitation the
     Express version documents for a single process. */
  const buckets = new Map<string, number[]>();
  let lastPrune = 0;
  const today = () => new Date().toISOString().slice(0, 10);
  const touch = (s: UserState, xp = 0) => { s.activity[today()] = (s.activity[today()] ?? 0) + 1; s.xp += xp; };

  const handle = async function (request: Request, env: WorkerEnv = {}): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname;
    const method = request.method.toUpperCase();
    const kv: KVLike = opts.kv ?? env.STATE_KV ?? fallbackKV;

    if (!path.startsWith("/api/") && path !== "/api") {
      // Static frontend (Workers Static Assets, SPA fallback in wrangler.toml).
      if (env.ASSETS) return env.ASSETS.fetch(request);
      return err(404, "المسار غير موجود");
    }
    if (method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers: {
          "access-control-allow-methods": "GET,POST,DELETE,OPTIONS",
          "access-control-allow-headers": "content-type,x-anon-id",
        },
      });
    }

    const load = async (uid: string): Promise<UserState> => {
      try {
        const raw = await kv.get(`user:${uid}`);
        if (raw) return { ...defaultState(), ...JSON.parse(raw) };
      } catch { /* corrupted value -> start clean rather than crash */ }
      return defaultState();
    };
    const save = (uid: string, s: UserState) => kv.put(`user:${uid}`, JSON.stringify(s));

    /* C2: per-user identity — stable anonymous device ID, validated server-side. */
    const requireUser = (): string | Response => {
      const id = request.headers.get("x-anon-id") ?? "";
      if (!UUID_RE.test(id)) {
        logError(path, method, 400, "INVALID_ANON_ID");
        return err(400, "معرّف الجهاز غير صالح، حدّث الصفحة وحاول تاني.", "INVALID_ANON_ID");
      }
      return id;
    };

    const rateLimited = (): Response | null => {
      const key = `${request.headers.get("x-anon-id") ?? "anon"}:${path}`;
      const now = Date.now();
      if (now - lastPrune >= rl.windowMs) { lastPrune = now; pruneRateLimitBuckets(buckets, rl.windowMs, now); }
      const hits = (buckets.get(key) ?? []).filter(t => now - t < rl.windowMs);
      if (hits.length >= rl.max) {
        const retryAfter = Math.max(1, Math.ceil((rl.windowMs - (now - hits[0])) / 1000));
        logError(path, method, 429, "RATE_LIMITED");
        return err(429, "طلبات كتير في وقت قصير. استنى شوية وحاول تاني.", "RATE_LIMITED", retryAfter);
      }
      hits.push(now); buckets.set(key, hits);
      return null;
    };

    let body: any = {};
    if (method === "POST" || method === "PUT" || method === "PATCH") {
      const text = await request.text();
      if (text.length > MAX_BODY_BYTES) return err(413, "النص المبعوت كبير زيادة عن اللزوم.");
      if (text.trim()) {
        try { body = JSON.parse(text); }
        catch { return err(400, "البيانات المبعوتة مش سليمة."); }
      }
    }

    try {
      if (method === "GET" && path === "/api/health")
        return json({ ok: true, service: "fluency-path-api" });
      if (method === "GET" && path === "/api/books") return json({ books: BOOKS });
      if (method === "GET" && path === "/api/lessons") {
        const level = url.searchParams.get("level");
        return json({ lessons: LESSONS.filter(l => !level || l.level === level) });
      }
      const lessonMatch = path.match(/^\/api\/lessons\/([^/]+)$/);
      if (method === "GET" && lessonMatch) {
        const lesson = LESSONS.find(l => l.id === decodeURIComponent(lessonMatch[1]));
        if (!lesson) return err(404, "الدرس غير موجود");
        return json({ lesson });
      }
      if (method === "GET" && path === "/api/practice")
        return json({ grammar: GRAMMAR_DRILLS, phrasals: PHRASALS, idioms: IDIOMS, academic: ACADEMIC, ielts: IELTS, writing: WRITING_TASKS });

      if (method === "GET" && path === "/api/state") {
        const uid = requireUser(); if (uid instanceof Response) return uid;
        const s = await load(uid);
        return json({ state: s, streak: streak(s.activity), achievements: ACHIEVEMENTS.map(a => ({ id: a.id, titleAr: a.titleAr, unlocked: a.test(s) })) });
      }

      /* Online dictionary proxy: dictionaryapi.dev + translation fallback,
         cached in KV; local banks stay as frontend offline fallback. */
      if (method === "GET" && path === "/api/dictionary") {
        const limited = rateLimited(); if (limited) return limited;
        const uid = requireUser(); if (uid instanceof Response) return uid;
        const q = (url.searchParams.get("q") ?? "").trim();
        if (!q || q.length > 60) return err(400, "اكتب كلمة للبحث في القاموس.");
        const fetchFn = opts.fetchFn ?? ((u: string, init?: any) => fetch(u, init));
        const translateFn = opts.translateFn ?? (env.AI ? createAiTranslate(env.AI, kv) : undefined);
        const out = await resolveDictionaryQuery(q, fetchFn, kv, undefined, translateFn);
        if ("error" in out)
          return err(out.error === "not_found" ? 404 : 502,
            out.error === "not_found" ? "الكلمة مش موجودة في القاموس الأونلاين." : "القاموس الأونلاين مش متاح دلوقتي، جرّب تاني.",
            out.error === "not_found" ? "DICT_NOT_FOUND" : "DICT_UNAVAILABLE");
        return json({ entry: out.entry, cached: out.cached, provider: out.entry.provider ?? "online" });
      }

      /* C1: translate/evaluate/chat are local rule-based — always available. */
      if (method === "POST" && path === "/api/translate") {
        const limited = rateLimited(); if (limited) return limited;
        const v = validateText(body?.word, 60);
        if (!v.ok) return err(400, v.error!);
        const word = v.value.toLowerCase().replace(/[^a-z'-]/g, "");
        if (!word) return err(400, "اكتب كلمة إنجليزية عشان أجيب معناها.");
        const local = TRANSLATE_MAP.get(word) ?? (Object.hasOwn(DICTIONARY, word) ? DICTIONARY[word] : undefined);
        if (local) return json({ word, found: true, meaningAr: local });
        /* Not in any local bank: ask the same online dictionary the dictionary
           screen uses, and keep the honest message when that fails too. */
        const fetchFn = opts.fetchFn ?? ((u: string, init?: any) => fetch(u, init));
        const translateFn = opts.translateFn ?? (env.AI ? createAiTranslate(env.AI, kv) : undefined);
        const online = await resolveDictionaryQuery(word, fetchFn, kv, undefined, translateFn);
        if (!("error" in online) && online.entry.meaningAr)
          return json({ word, found: true, meaningAr: online.entry.meaningAr, provider: online.entry.provider ?? "online" });
        /* Two different failures, two different messages: a provider outage is
           not the same thing as the word being missing, and telling a user a
           real word does not exist is the worse of the two lies. */
        if (!("error" in online)) {
          /* The word was found but no Arabic meaning came back. Saying it is
             "not in the dictionary" would be false, so hand over the English
             definition and say plainly what is missing. */
          const def = online.entry.meanings?.[0]?.definitions?.[0]?.definition ?? "";
          return json({
            word, found: true, meaningArMissing: true, definitionEn: def,
            provider: online.entry.provider ?? "online",
            meaningAr: def ? `الكلمة موجودة، والتعريف بالإنجليزي: ${def}` : "الكلمة موجودة، بس مفيش معنى عربي جاهز ليها.",
          });
        }
        if ("error" in online && online.error === "unavailable")
          return json({
            word, found: false, lookupFailed: true,
            meaningAr: "القاموس الأونلاين مش متاح دلوقتي — الكلمة نفسها مش غلط، جرّب تاني بعد شوية.",
          });
        return json({ word, found: false, meaningAr: "مش موجودة في القاموس المدمج — احفظها واسأل عنها في درسك." });
      }

      if (method === "POST" && path === "/api/vocab") {
        const uid = requireUser(); if (uid instanceof Response) return uid;
        const v = validateText(body?.word, 60);
        if (!v.ok) return err(400, v.error!);
        const s = await load(uid);
        if (!s.vocab.some(w => w.word === v.value.toLowerCase())) {
          const sched = scheduleReview(1, 2.5, 1);
          s.vocab.push({ word: v.value.toLowerCase(), meaningAr: String(body?.meaningAr ?? "").slice(0, 200), example: String(body?.example ?? "").slice(0, 300), level: ["A2", "B1", "B2", "C1"].includes(body?.level) ? body.level : "B1", ...sched, reviews: 0 });
          touch(s, 2);
        }
        await save(uid, s);
        return json({ vocab: s.vocab, state: s }, 201);
      }
      const vocabMatch = path.match(/^\/api\/vocab\/([^/]+)$/);
      if (method === "DELETE" && vocabMatch) {
        const uid = requireUser(); if (uid instanceof Response) return uid;
        const s = await load(uid);
        s.vocab = s.vocab.filter(w => w.word !== decodeURIComponent(vocabMatch[1]).toLowerCase());
        await save(uid, s);
        return json({ vocab: s.vocab });
      }
      if (method === "POST" && path === "/api/vocab/review") {
        const uid = requireUser(); if (uid instanceof Response) return uid;
        const grade = Number(body?.grade);
        if (![0, 1, 2].includes(grade)) return err(400, "grade لازم يكون 0 أو 1 أو 2");
        const s = await load(uid);
        const w = s.vocab.find(x => x.word === String(body?.word ?? "").toLowerCase());
        if (!w) return err(404, "الكلمة غير موجودة");
        Object.assign(w, scheduleReview(w.intervalDays, w.ease, grade as 0 | 1 | 2));
        w.reviews++; touch(s, 3); await save(uid, s);
        return json({ word: w });
      }

      /* C4: completion + XP require real answers, scored server-side. */
      const completeMatch = path.match(/^\/api\/lessons\/([^/]+)\/complete$/);
      if (method === "POST" && completeMatch) {
        const limited = rateLimited(); if (limited) return limited;
        const uid = requireUser(); if (uid instanceof Response) return uid;
        const lesson = LESSONS.find(l => l.id === decodeURIComponent(completeMatch[1]));
        if (!lesson) return err(404, "الدرس غير موجود");
        const mcqAnswers = body?.mcqAnswers;
        const speakingAnswers = body?.speakingAnswers;
        const mcqOk = Array.isArray(mcqAnswers) && mcqAnswers.length === lesson.mcqs.length
          && mcqAnswers.every((a: any, i: number) => Number.isInteger(a) && a >= 0 && a < lesson.mcqs[i].options.length);
        if (!mcqOk) {
          logError(path, method, 422, "INCOMPLETE_LESSON");
          return err(422, "جاوب كل أسئلة الفهم الأول عشان الدرس يتحسب.", "INCOMPLETE_LESSON");
        }
        if (!Array.isArray(speakingAnswers) || speakingAnswers.length !== lesson.speaking.length) {
          logError(path, method, 422, "INCOMPLETE_LESSON");
          return err(422, "اكتب إجابة لكل سؤال كلام عشان الدرس يتحسب.", "INCOMPLETE_LESSON");
        }
        const speaking: ReturnType<typeof correctAnswer>[] = [];
        for (let i = 0; i < lesson.speaking.length; i++) {
          const v = validateEnglishAnswer(speakingAnswers[i], 2000);
          if (!v.ok) return err(422, `سؤال الكلام ${i + 1}: ${v.error}`, "INCOMPLETE_LESSON");
          speaking.push(correctAnswer(v.value, lesson.speaking[i].targetWords));
        }
        const mcqCorrect = lesson.mcqs.filter((m, i) => mcqAnswers[i] === m.answer).length;
        const { mcqScore, speakingScore, score } = scoreLesson(mcqCorrect, lesson.mcqs.length, speaking.map(r => r.score));
        const s = await load(uid);
        const prev = s.completed[lesson.id];
        const first = !prev;
        const xpEarned = first ? Math.round(10 + score * 0.4) : (score > (prev?.score ?? 0) ? 10 : 2);
        s.completed[lesson.id] = {
          score: Math.max(score, prev?.score ?? 0), mcqScore, speakingScore,
          attempts: (prev?.attempts ?? 0) + 1, at: new Date().toISOString(),
        };
        speaking.forEach((r, i) => {
          s.attempts.push({ kind: "speaking", refId: lesson.id, score: r.score, detail: r.corrected, text: String(speakingAnswers[i]).slice(0, 500), at: new Date().toISOString() });
          if (r.notesAr.length && r.corrected !== String(speakingAnswers[i]).trim())
            s.errors.push({ text: String(speakingAnswers[i]).slice(0, 500), correction: r.corrected, noteAr: r.notesAr[0], at: new Date().toISOString() });
        });
        touch(s, xpEarned); await save(uid, s);
        return json({ completed: s.completed, xp: s.xp, xpEarned, score, mcqScore, speakingScore, speaking });
      }

      if (method === "POST" && path === "/api/evaluate") {
        const limited = rateLimited(); if (limited) return limited;
        const uid = requireUser(); if (uid instanceof Response) return uid;
        const v = validateEnglishAnswer(body?.text, 3000);
        if (!v.ok) return err(400, v.error!);
        const targets: string[] = Array.isArray(body?.targetWords) ? body.targetWords.slice(0, 10).map(String) : [];
        const result = correctAnswer(v.value, targets);
        const s = await load(uid);
        s.attempts.push({ kind: String(body?.kind ?? "speaking").slice(0, 30), refId: String(body?.refId ?? "").slice(0, 60), score: result.score, detail: result.corrected, text: v.value.slice(0, 500), at: new Date().toISOString() });
        if (result.notesAr.length && result.corrected !== v.value)
          s.errors.push({ text: v.value.slice(0, 500), correction: result.corrected, noteAr: result.notesAr[0], at: new Date().toISOString() });
        touch(s, 10); await save(uid, s);
        return json({ result });
      }

      if (method === "POST" && path === "/api/ielts/evaluate") {
        const limited = rateLimited(); if (limited) return limited;
        const v = validateEnglishAnswer(body?.text, 5000);
        if (!v.ok) return err(400, v.error!);
        const seconds = Math.max(1, Math.min(600, Number(body?.seconds) || 60));
        const correction = correctAnswer(v.value);
        return json({ bandEstimate: bandEstimate(v.value, seconds), isEstimate: true, correction });
      }

      if (method === "POST" && path === "/api/settings") {
        const uid = requireUser(); if (uid instanceof Response) return uid;
        const s = await load(uid);
        const b = body ?? {};
        if (b.dailyGoal !== undefined) s.settings.dailyGoal = Math.max(1, Math.min(20, Number(b.dailyGoal) || 3));
        if (b.audioRate !== undefined) s.settings.audioRate = Math.max(0.5, Math.min(1.5, Number(b.audioRate) || 1));
        if (b.showArabic !== undefined) s.settings.showArabic = Boolean(b.showArabic);
        if (b.dark !== undefined) s.settings.dark = Boolean(b.dark);
        if (["A2", "B1", "B2", "C1"].includes(b.startLevel)) s.settings.startLevel = b.startLevel;
        await save(uid, s);
        return json({ settings: s.settings });
      }

      /* H3: partner grounded in the client's current lesson; honest 404. */
      if (method === "POST" && path === "/api/chat") {
        const limited = rateLimited(); if (limited) return limited;
        const uid = requireUser(); if (uid instanceof Response) return uid;
        const v = validateEnglishAnswer(body?.text, 1000);
        if (!v.ok) return err(400, v.error!);
        const lesson = LESSONS.find(l => l.id === body?.lessonId);
        if (!lesson) return err(404, "الدرس اللي بتتكلم عنه مش موجود — افتح درس الأول.");
        const correction = correctAnswer(v.value, lesson.vocab.slice(0, 3).map(w => w.word));
        const used = correction.targetUsed[0];
        const reply = used
          ? `Great use of “${used}”! In “${lesson.title}” we also practised “${lesson.vocab[1]?.word ?? lesson.vocab[0].word}”. ${lesson.speaking[1].prompt}`
          : `Good try. In “${lesson.title}”, try using “${lesson.vocab[0].word}” (${lesson.vocab[0].meaningAr}). ${lesson.speaking[0].prompt}`;
        const s = await load(uid);
        s.chat.push({ lessonId: lesson.id, role: "user", text: v.value, at: new Date().toISOString() });
        s.chat.push({ lessonId: lesson.id, role: "partner", text: reply, at: new Date().toISOString() });
        touch(s, 5); await save(uid, s);
        return json({ reply, correctionAr: correction.notesAr[0], lessonId: lesson.id, lessonTitle: lesson.title });
      }

      logError(path, method, 404, "NOT_FOUND");
      return err(404, "المسار غير موجود");
    } catch {
      logError(path, method, 500, "SERVER_ERROR");
      return err(500, "خطأ من السيرفر مش منك. حاول تاني بعد شوية.");
    }
  };

  return async function (request: Request, env: WorkerEnv = {}): Promise<Response> {
    const res = await handle(request, env);
    const headers = new Headers(res.headers);
    headers.set("x-content-type-options", "nosniff");
    headers.set("referrer-policy", "no-referrer");
    const origin = allowedOrigin(request.headers.get("origin"), env);
    if (origin) headers.set("access-control-allow-origin", origin);
    else headers.delete("access-control-allow-origin");
    return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
  };
}

const handler = createWorkerHandler();

export default {
  fetch(request: Request, env: WorkerEnv): Promise<Response> {
    return handler(request, env);
  },
};
