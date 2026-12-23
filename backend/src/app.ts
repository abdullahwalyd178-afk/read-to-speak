import express, { type Request, type Response, type NextFunction } from "express";
import cors from "cors";
import { BOOKS, LESSONS, DICTIONARY } from "../../shared/content.js";
import { GRAMMAR_DRILLS, PHRASALS, IDIOMS, ACADEMIC, IELTS, WRITING_TASKS } from "../../shared/practice.js";
import {
  validateText, validateEnglishAnswer, correctAnswer, bandEstimate,
  scheduleReview, scoreLesson, ACHIEVEMENTS, streak,
} from "../../shared/logic.js";
import type { StateRepository } from "./store.js";
import { resolveDictionaryQuery, type FetchFn } from "../../shared/dictapi.js";
import { DICT_ENTRIES } from "../../shared/dictionary.js";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const err = (res: Response, status: number, message: string, code?: string, retryAfter?: number) =>
  res.status(status).json({ error: { status, code: code ?? defaultCode(status), message, ...(retryAfter ? { retryAfter } : {}) } });
const defaultCode = (status: number) =>
  status === 400 || status === 422 ? "VALIDATION" : status === 404 ? "NOT_FOUND"
  : status === 429 ? "RATE_LIMITED" : status >= 500 ? "SERVER_ERROR" : "ERROR";

/** Structured error logging — route/status/code only, never user text. */
const logError = (req: Request, status: number, code: string) =>
  console.error(JSON.stringify({ ts: new Date().toISOString(), route: req.path, method: req.method, status, code }));

export interface AppOptions { rateLimit?: { max: number; windowMs: number }; fetchFn?: FetchFn }

/** Evict rate-limit buckets whose hits have all expired (prevents unbounded growth). */
export function pruneRateLimitBuckets(buckets: Map<string, number[]>, windowMs: number, now = Date.now()): number {
  let removed = 0;
  for (const [key, hits] of buckets) {
    const fresh = hits.filter(t => now - t < windowMs);
    if (!fresh.length) { buckets.delete(key); removed++; }
    else if (fresh.length !== hits.length) buckets.set(key, fresh);
  }
  return removed;
}

/** CORS allowlist from ALLOWED_ORIGINS (comma-separated); localhost only outside production. */
export function isOriginAllowed(origin: string | undefined, env: NodeJS.ProcessEnv = process.env): boolean {
  if (!origin) return true; // same-origin / non-browser clients
  const allowed = (env.ALLOWED_ORIGINS ?? "").split(",").map(o => o.trim()).filter(Boolean);
  if (allowed.includes(origin)) return true;
  if (env.NODE_ENV !== "production" && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) return true;
  return false;
}

/* Aggregated dictionary (every vocab bank) with the 52-word map as fallback. */
const TRANSLATE_MAP = new Map(DICT_ENTRIES.map((e) => [e.word.toLowerCase(), e.meaningAr]));
const translateLookup = (w: string) => TRANSLATE_MAP.get(w);

export function createApp(store: StateRepository, opts: AppOptions = {}) {
  const app = express();
  app.use(cors({ origin: (origin, cb) => cb(null, isOriginAllowed(origin)) }));
  app.use((_req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "no-referrer");
    next();
  });
  app.use(express.json({ limit: "256kb" }));
  const today = () => new Date().toISOString().slice(0, 10);
  const touch = (s: any, xp = 0) => { s.activity[today()] = (s.activity[today()] ?? 0) + 1; s.xp += xp; };

  /* C2: per-user identity — stable anonymous device ID, validated server-side. */
  const requireUser = (req: Request, res: Response): string | null => {
    const id = String(req.header("x-anon-id") ?? "");
    if (!UUID_RE.test(id)) {
      logError(req, 400, "INVALID_ANON_ID");
      err(res, 400, "معرّف الجهاز غير صالح، حدّث الصفحة وحاول تاني.", "INVALID_ANON_ID");
      return null;
    }
    return id;
  };

  /* C1: simple in-memory rate limiter for the expensive local endpoints. */
  const rl = opts.rateLimit ?? { max: 120, windowMs: 60_000 };
  const buckets = new Map<string, number[]>();
  // Periodic eviction so expired keys don't leak memory forever.
  const pruneTimer = setInterval(() => pruneRateLimitBuckets(buckets, rl.windowMs), rl.windowMs);
  pruneTimer.unref?.();
  const rateLimit = (req: Request, res: Response, next: NextFunction) => {
    const key = `${req.header("x-anon-id") ?? req.ip}:${req.path}`;
    const now = Date.now();
    const hits = (buckets.get(key) ?? []).filter(t => now - t < rl.windowMs);
    if (hits.length >= rl.max) {
      const retryAfter = Math.max(1, Math.ceil((rl.windowMs - (now - hits[0])) / 1000));
      logError(req, 429, "RATE_LIMITED");
      return err(res, 429, "طلبات كتير في وقت قصير. استنى شوية وحاول تاني.", "RATE_LIMITED", retryAfter);
    }
    hits.push(now); buckets.set(key, hits); next();
  };

  app.get("/api/health", (_req, res) => res.json({ ok: true, service: "fluency-path-api" }));
  app.get("/api/books", (_req, res) => res.json({ books: BOOKS }));
  app.get("/api/lessons", (req, res) => {
    const level = req.query.level as string | undefined;
    res.json({ lessons: LESSONS.filter(l => !level || l.level === level) });
  });
  app.get("/api/lessons/:id", (req, res) => {
    const lesson = LESSONS.find(l => l.id === req.params.id);
    if (!lesson) return err(res, 404, "الدرس غير موجود");
    res.json({ lesson });
  });
  app.get("/api/practice", (_req, res) => res.json({ grammar: GRAMMAR_DRILLS, phrasals: PHRASALS, idioms: IDIOMS, academic: ACADEMIC, ielts: IELTS, writing: WRITING_TASKS }));

  app.get("/api/state", (req, res) => {
    const uid = requireUser(req, res); if (!uid) return;
    const s = store.load(uid);
    res.json({ state: s, streak: streak(s.activity), achievements: ACHIEVEMENTS.map(a => ({ id: a.id, titleAr: a.titleAr, unlocked: a.test(s) })) });
  });

  /* C1: translate/evaluate/chat are local rule-based — always available,
     honest "not in dictionary" degradation instead of a dead feature. */
  const dictCache = new Map<string, string>();
  app.get("/api/dictionary", rateLimit, async (req, res) => {
    const uid = requireUser(req, res); if (!uid) return;
    const q = String(req.query.q ?? "").trim();
    if (!q || q.length > 60) return err(res, 400, "اكتب كلمة للبحث في القاموس.");
    const fetchFn = opts.fetchFn ?? ((u: string, init?: any) => fetch(u, init));
    const out = await resolveDictionaryQuery(q, fetchFn, {
      get: async k => dictCache.get(k) ?? null,
      put: async (k, v) => { dictCache.set(k, v); },
    });
    if ("error" in out)
      return err(res, out.error === "not_found" ? 404 : 502,
        out.error === "not_found" ? "الكلمة مش موجودة في القاموس الأونلاين." : "القاموس الأونلاين مش متاح دلوقتي، جرّب تاني.",
        out.error === "not_found" ? "DICT_NOT_FOUND" : "DICT_UNAVAILABLE");
    res.json({ entry: out.entry, cached: out.cached, provider: out.entry.provider ?? "online" });
  });
  app.post("/api/translate", rateLimit, async (req, res) => {
    try {
    const v = validateText(req.body?.word, 60);
    if (!v.ok) return err(res, 400, v.error!);
    const word = v.value.toLowerCase().replace(/[^a-z'-]/g, "");
    if (!word) return err(res, 400, "اكتب كلمة إنجليزية عشان أجيب معناها.");
    const local = translateLookup(word) ?? (Object.hasOwn(DICTIONARY, word) ? DICTIONARY[word] : undefined);
    if (local) return res.json({ word, found: true, meaningAr: local });
    const fetchFn = opts.fetchFn ?? ((u: string, init?: any) => fetch(u, init));
    const online = await resolveDictionaryQuery(word, fetchFn, {
      get: async k => dictCache.get(k) ?? null,
      put: async (k, v) => { dictCache.set(k, v); },
    });
    if (!("error" in online) && online.entry.meaningAr)
      return res.json({ word, found: true, meaningAr: online.entry.meaningAr, provider: online.entry.provider ?? "online" });
    if (!("error" in online)) {
      const def = online.entry.meanings?.[0]?.definitions?.[0]?.definition ?? "";
      return res.json({
        word, found: true, meaningArMissing: true, definitionEn: def,
        provider: online.entry.provider ?? "online",
        meaningAr: def ? `الكلمة موجودة، والتعريف بالإنجليزي: ${def}` : "الكلمة موجودة، بس مفيش معنى عربي جاهز ليها.",
      });
    }
    /* A provider outage is not a missing word: say which one happened. */
    if ("error" in online && online.error === "unavailable")
      return res.json({
        word, found: false, lookupFailed: true,
        meaningAr: "القاموس الأونلاين مش متاح دلوقتي — الكلمة نفسها مش غلط، جرّب تاني بعد شوية.",
      });
    res.json({ word, found: false, meaningAr: "مش موجودة في القاموس المدمج — احفظها واسأل عنها في درسك." });
    } catch {
      /* A rejected upstream promise must still answer, never hang the request. */
      if (!res.headersSent) res.json({ word: "", found: false, meaningAr: "مش موجودة في القاموس المدمج — احفظها واسأل عنها في درسك." });
    }
  });

  app.post("/api/vocab", (req, res) => {
    const uid = requireUser(req, res); if (!uid) return;
    const v = validateText(req.body?.word, 60);
    if (!v.ok) return err(res, 400, v.error!);
    const s = store.load(uid);
    if (!s.vocab.some(w => w.word === v.value.toLowerCase())) {
      const sched = scheduleReview(1, 2.5, 1);
      s.vocab.push({ word: v.value.toLowerCase(), meaningAr: String(req.body?.meaningAr ?? "").slice(0, 200), example: String(req.body?.example ?? "").slice(0, 300), level: ["A2","B1","B2","C1"].includes(req.body?.level) ? req.body.level : "B1", ...sched, reviews: 0 });
      touch(s, 2);
    }
    store.save(uid, s); res.status(201).json({ vocab: s.vocab, state: s });
  });
  app.delete("/api/vocab/:word", (req, res) => {
    const uid = requireUser(req, res); if (!uid) return;
    const s = store.load(uid); s.vocab = s.vocab.filter(w => w.word !== req.params.word.toLowerCase());
    store.save(uid, s); res.json({ vocab: s.vocab });
  });
  app.post("/api/vocab/review", (req, res) => {
    const uid = requireUser(req, res); if (!uid) return;
    const grade = Number(req.body?.grade);
    if (![0, 1, 2].includes(grade)) return err(res, 400, "grade لازم يكون 0 أو 1 أو 2");
    const s = store.load(uid);
    const w = s.vocab.find(x => x.word === String(req.body?.word ?? "").toLowerCase());
    if (!w) return err(res, 404, "الكلمة غير موجودة");
    Object.assign(w, scheduleReview(w.intervalDays, w.ease, grade as 0 | 1 | 2));
    w.reviews++; touch(s, 3); store.save(uid, s);
    res.json({ word: w });
  });

  /* C4: completion + XP require real answers, scored server-side.
     A client-supplied score is ignored entirely. */
  app.post("/api/lessons/:id/complete", rateLimit, (req, res) => {
    const uid = requireUser(req, res); if (!uid) return;
    const lesson = LESSONS.find(l => l.id === req.params.id);
    if (!lesson) return err(res, 404, "الدرس غير موجود");
    const mcqAnswers = req.body?.mcqAnswers;
    const speakingAnswers = req.body?.speakingAnswers;
    const mcqOk = Array.isArray(mcqAnswers) && mcqAnswers.length === lesson.mcqs.length
      && mcqAnswers.every((a: any, i: number) => Number.isInteger(a) && a >= 0 && a < lesson.mcqs[i].options.length);
    if (!mcqOk) {
      logError(req, 422, "INCOMPLETE_LESSON");
      return err(res, 422, "جاوب كل أسئلة الفهم الأول عشان الدرس يتحسب.", "INCOMPLETE_LESSON");
    }
    if (!Array.isArray(speakingAnswers) || speakingAnswers.length !== lesson.speaking.length) {
      logError(req, 422, "INCOMPLETE_LESSON");
      return err(res, 422, "اكتب إجابة لكل سؤال كلام عشان الدرس يتحسب.", "INCOMPLETE_LESSON");
    }
    const speaking: ReturnType<typeof correctAnswer>[] = [];
    for (let i = 0; i < lesson.speaking.length; i++) {
      const v = validateEnglishAnswer(speakingAnswers[i], 2000);
      if (!v.ok) return err(res, 422, `سؤال الكلام ${i + 1}: ${v.error}`, "INCOMPLETE_LESSON");
      speaking.push(correctAnswer(v.value, lesson.speaking[i].targetWords));
    }
    const mcqCorrect = lesson.mcqs.filter((m, i) => mcqAnswers[i] === m.answer).length;
    const { mcqScore, speakingScore, score } = scoreLesson(mcqCorrect, lesson.mcqs.length, speaking.map(r => r.score));
    const s = store.load(uid);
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
    touch(s, xpEarned); store.save(uid, s);
    res.json({ completed: s.completed, xp: s.xp, xpEarned, score, mcqScore, speakingScore, speaking });
  });

  app.post("/api/evaluate", rateLimit, (req, res) => {
    const uid = requireUser(req, res); if (!uid) return;
    const v = validateEnglishAnswer(req.body?.text, 3000);
    if (!v.ok) return err(res, 400, v.error!);
    const targets: string[] = Array.isArray(req.body?.targetWords) ? req.body.targetWords.slice(0, 10).map(String) : [];
    const result = correctAnswer(v.value, targets);
    const s = store.load(uid);
    s.attempts.push({ kind: String(req.body?.kind ?? "speaking").slice(0, 30), refId: String(req.body?.refId ?? "").slice(0, 60), score: result.score, detail: result.corrected, text: v.value.slice(0, 500), at: new Date().toISOString() });
    if (result.notesAr.length && result.corrected !== v.value)
      s.errors.push({ text: v.value.slice(0, 500), correction: result.corrected, noteAr: result.notesAr[0], at: new Date().toISOString() });
    touch(s, 10); store.save(uid, s);
    res.json({ result });
  });

  app.post("/api/ielts/evaluate", rateLimit, (req, res) => {
    const v = validateEnglishAnswer(req.body?.text, 5000);
    if (!v.ok) return err(res, 400, v.error!);
    const seconds = Math.max(1, Math.min(600, Number(req.body?.seconds) || 60));
    const correction = correctAnswer(v.value);
    res.json({ bandEstimate: bandEstimate(v.value, seconds), isEstimate: true, correction });
  });

  app.post("/api/settings", (req, res) => {
    const uid = requireUser(req, res); if (!uid) return;
    const s = store.load(uid);
    const b = req.body ?? {};
    if (b.dailyGoal !== undefined) s.settings.dailyGoal = Math.max(1, Math.min(20, Number(b.dailyGoal) || 3));
    if (b.audioRate !== undefined) s.settings.audioRate = Math.max(0.5, Math.min(1.5, Number(b.audioRate) || 1));
    if (b.showArabic !== undefined) s.settings.showArabic = Boolean(b.showArabic);
    if (b.dark !== undefined) s.settings.dark = Boolean(b.dark);
    if (["A2", "B1", "B2", "C1"].includes(b.startLevel)) s.settings.startLevel = b.startLevel;
    store.save(uid, s); res.json({ settings: s.settings });
  });

  /* H3: partner is grounded in the lesson the client says it is in —
     unknown lesson is an honest 404, never a silent fallback lesson. */
  app.post("/api/chat", rateLimit, (req, res) => {
    const uid = requireUser(req, res); if (!uid) return;
    const v = validateEnglishAnswer(req.body?.text, 1000);
    if (!v.ok) return err(res, 400, v.error!);
    const lesson = LESSONS.find(l => l.id === req.body?.lessonId);
    if (!lesson) return err(res, 404, "الدرس اللي بتتكلم عنه مش موجود — افتح درس الأول.");
    const correction = correctAnswer(v.value, lesson.vocab.slice(0, 3).map(w => w.word));
    const used = correction.targetUsed[0];
    const reply = used
      ? `Great use of “${used}”! In “${lesson.title}” we also practised “${lesson.vocab[1]?.word ?? lesson.vocab[0].word}”. ${lesson.speaking[1].prompt}`
      : `Good try. In “${lesson.title}”, try using “${lesson.vocab[0].word}” (${lesson.vocab[0].meaningAr}). ${lesson.speaking[0].prompt}`;
    const s = store.load(uid);
    s.chat.push({ lessonId: lesson.id, role: "user", text: v.value, at: new Date().toISOString() });
    s.chat.push({ lessonId: lesson.id, role: "partner", text: reply, at: new Date().toISOString() });
    touch(s, 5); store.save(uid, s);
    res.json({ reply, correctionAr: correction.notesAr[0], lessonId: lesson.id, lessonTitle: lesson.title });
  });

  app.use("/api", (req, res) => { logError(req, 404, "NOT_FOUND"); err(res, 404, "المسار غير موجود"); });
  app.use((e: Error, req: Request, res: Response, _next: NextFunction) => {
    logError(req, 500, "SERVER_ERROR");
    err(res, 500, "خطأ من السيرفر مش منك. حاول تاني بعد شوية.");
  });
  return app;
}
