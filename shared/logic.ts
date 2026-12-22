import type { Level } from "./types.js";

/* ---------- validation ---------- */
export interface Validation { ok: boolean; value: string; error?: string }
export function validateText(input: unknown, max = 2000): Validation {
  if (typeof input !== "string") return { ok: false, value: "", error: "النص مطلوب" };
  const value = input.replace(/\s+/g, " ").trim();
  if (!value) return { ok: false, value, error: "اكتب إجابة أولًا" };
  if (value.length > max) return { ok: false, value: value.slice(0, max), error: `النص أطول من ${max} حرف` };
  return { ok: true, value };
}
export const stripEmoji = (s: string) => s.replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, "").trim();

/* ---------- spaced repetition (SM-2 lite) ---------- */
export function scheduleReview(intervalDays: number, ease: number, grade: 0 | 1 | 2, now = new Date()) {
  let nextInterval: number; let nextEase = ease;
  if (grade === 0) { nextInterval = 1; nextEase = Math.max(1.3, ease - 0.2); }
  else if (grade === 1) { nextInterval = Math.max(1, Math.round(intervalDays * 1.2)); }
  else { nextInterval = intervalDays <= 1 ? 3 : Math.round(intervalDays * ease); nextEase = Math.min(2.8, ease + 0.1); }
  const due = new Date(now.getTime() + nextInterval * 86400000);
  return { intervalDays: nextInterval, ease: Number(nextEase.toFixed(2)), dueAt: due.toISOString() };
}

/* ---------- placement test ---------- */
export const LEVELS: Level[] = ["A2", "B1", "B2", "C1"];
export interface PlacementQ { level: Level; question: string; options: string[]; answer: number }
export const PLACEMENT_POOL: PlacementQ[] = [
  ...(["She ___ to school every day.|go,goes,going,went|1","I have lived here ___ 2020.|for,since,from,at|1","The book is ___ the table.|on,in,at,by|0","They ___ football yesterday.|play,plays,played,playing|2","Can you ___ me the way?|tell,say,speak,talk|0","He is taller ___ his brother.|then,than,that,to|1"] as const).map(s=>mk("A2",s)),
  ...(["If it rains, we ___ at home.|will stay,would stay,stayed,stay yesterday|0","The report ___ by the team last week.|wrote,was written,writes,writing|1","I am looking forward ___ you.|to see,to seeing,see,seen|1","She suggested ___ earlier.|to leave,leaving,leave,left|1","By the time we arrived, the film ___.|started,has started,had started,starts|2","He denied ___ the money.|to take,taking,take,took|1"] as const).map(s=>mk("B1",s)),
  ...(["Hardly ___ the door when the phone rang.|I had closed,had I closed,I close,close I|1","The proposal, ___ was approved, needs funding.|that,which,what,who|1","She speaks as if she ___ everything.|knows,knew,know,known|1","Were it not for your help, I ___.|would fail,would have failed,will fail,fail|1","The data suggest a ___ decline in costs.|steady,steadily,steadiness,steadied|0","He is believed ___ abroad.|to live,living,live,lived|0"] as const).map(s=>mk("B2",s)),
  ...(["The committee's decision was met with ___ scepticism.|widespread,wide,widely,widen|0","___ the evidence, the claim remains unproven.|Despite of,Notwithstanding,Although,Whereas|1","His argument rests on a ___ assumption.|dubious,dubiously,dubiousness,dubiety|0","The policy proved ___ to small firms.|detrimental,detriment,detrimentally,detriments|0","Scarcely had she spoken ___ the room fell silent.|than,when,then,that|1","The findings ___ earlier research.|corroborate,corroborates,corroboration,corroborated by|0"] as const).map(s=>mk("C1",s)),
];
function mk(level: Level, s: string): PlacementQ {
  const [question, opts, ans] = s.split("|");
  return { level, question, options: opts.split(","), answer: Number(ans) };
}
export class PlacementSession {
  idx = 1; // start at B1
  used = new Set<number>(); asked = 0; correctByLevel: Record<string, number> = {};
  constructor(public total = 12) {}
  next(): PlacementQ | null {
    if (this.asked >= this.total) return null;
    for (let d = 0; d < LEVELS.length; d++) {
      for (const cand of [this.idx + d, this.idx - d]) {
        if (cand < 0 || cand >= LEVELS.length) continue;
        const found = PLACEMENT_POOL.findIndex((q, i) => q.level === LEVELS[cand] && !this.used.has(i));
        if (found >= 0) { this.used.add(found); return PLACEMENT_POOL[found]; }
      }
    }
    return null; // pool exhausted -> finish with result
  }
  answer(q: PlacementQ, choice: number) {
    this.asked++;
    const ok = choice === q.answer;
    if (ok) this.correctByLevel[q.level] = (this.correctByLevel[q.level] ?? 0) + 1;
    this.idx = Math.min(LEVELS.length - 1, Math.max(0, this.idx + (ok ? 1 : -1)));
    return ok;
  }
  result(): { level: Level; book: number } {
    const level = LEVELS[this.idx];
    return { level, book: this.idx * 3 + 1 };
  }
}

/* ---------- rule-based correction ---------- */
export interface Correction { corrected: string; notesAr: string[]; score: number; targetUsed: string[]; targetMissed: string[] }
const RULES: [RegExp, string, string][] = [
  [/\bI is\b/gi, "I am", "مع I نستخدم am"],
  [/\b(he|she|it) don't\b/gi, "$1 doesn't", "مع he/she/it نستخدم doesn't"],
  [/\b(he|she|it) have\b/gi, "$1 has", "مع he/she/it نستخدم has"],
  [/\bmore better\b/gi, "better", "better لوحدها كفاية من غير more"],
  [/\byesterday I go\b/gi, "yesterday I went", "مع yesterday الفعل في الماضي"],
  [/\bI am agree\b/gi, "I agree", "agree فعل مش صفة، من غير am"],
  [/\bdiscuss about\b/gi, "discuss", "discuss بييجي بعدها المفعول مباشرة"],
  [/\bpeoples\b/gi, "people", "people جمع أصلًا"],
  [/\binformations\b/gi, "information", "information لا تُجمع"],
  [/\bI didn't went\b/gi, "I didn't go", "بعد didn't الفعل في المصدر"],
];
export function correctAnswer(raw: string, targetWords: string[] = []): Correction {
  const text = stripEmoji(raw).replace(/\s+/g, " ").trim();
  let corrected = text; const notes: string[] = [];
  for (const [re, rep, note] of RULES) if (re.test(corrected)) { corrected = corrected.replace(re, rep); notes.push(note); }
  if (corrected && !/[.!?]$/.test(corrected)) corrected += ".";
  if (corrected) corrected = corrected[0].toUpperCase() + corrected.slice(1);
  const lower = text.toLowerCase();
  const targetUsed = targetWords.filter(w => lower.includes(w.toLowerCase()));
  const targetMissed = targetWords.filter(w => !lower.includes(w.toLowerCase()));
  const words = text.split(/\s+/).filter(Boolean).length;
  let score = 10 - notes.length * 1.5 - targetMissed.length;
  if (words < 5) score -= 2; if (words >= 15) score += 0.5;
  score = Math.max(1, Math.min(10, Math.round(score * 2) / 2));
  if (!notes.length) notes.push("جملة سليمة، أحسنت! جرّب تضيف تفاصيل أكتر.");
  return { corrected, notesAr: notes, score, targetUsed, targetMissed };
}
export function bandEstimate(text: string, seconds: number): number {
  const words = text.split(/\s+/).filter(Boolean).length;
  const wpm = seconds > 0 ? words / (seconds / 60) : 0;
  let band = 4.5 + Math.min(2, words / 60) + (wpm > 90 ? 0.5 : 0);
  if (words < 30) band = Math.min(band, 5.5);
  return Math.round(Math.min(8, band) * 2) / 2;
}

/* ---------- speech state machine ---------- */
export type SpeechStatus = "idle" | "playing" | "paused" | "completed" | "error";
export type SpeechEvent = "PLAY" | "PAUSE" | "RESUME" | "STOP" | "END" | "ERROR";
export function speechTransition(s: SpeechStatus, e: SpeechEvent): SpeechStatus {
  switch (e) {
    case "PLAY": return s === "playing" ? s : "playing";
    case "PAUSE": return s === "playing" ? "paused" : s;
    case "RESUME": return s === "paused" ? "playing" : s;
    case "STOP": return "idle";
    case "END": return s === "playing" || s === "paused" ? "completed" : s;
    case "ERROR": return "error";
  }
}

/* ---------- streak / achievements ---------- */
export function streak(activity: Record<string, number>, today = new Date()): number {
  let n = 0; const d = new Date(today);
  const key = (x: Date) => x.toISOString().slice(0, 10);
  if (!activity[key(d)]) d.setDate(d.getDate() - 1);
  while (activity[key(d)]) { n++; d.setDate(d.getDate() - 1); }
  return n;
}
export const ACHIEVEMENTS = [
  { id: "first-lesson", titleAr: "أول درس", test: (s: any) => Object.keys(s.completed).length >= 1 },
  { id: "five-lessons", titleAr: "٥ دروس", test: (s: any) => Object.keys(s.completed).length >= 5 },
  { id: "words-20", titleAr: "٢٠ كلمة محفوظة", test: (s: any) => s.vocab.length >= 20 },
  { id: "xp-500", titleAr: "٥٠٠ نقطة", test: (s: any) => s.xp >= 500 },
  { id: "streak-3", titleAr: "سلسلة ٣ أيام", test: (s: any) => streak(s.activity) >= 3 },
  { id: "speaker", titleAr: "متحدث نشيط", test: (s: any) => s.attempts.filter((a: any) => a.kind === "speaking").length >= 10 },
];

/* ---------- honest API errors (C3) ---------- */
export function apiErrorMessage(status: number, code?: string): string {
  if (code === "FEATURE_UNAVAILABLE") return "الميزة دي مش متاحة في النسخة دي، جرّب البديل المكتوب.";
  if (code === "INCOMPLETE_LESSON") return "لسه ما كملتش الدرس: جاوب أسئلة الفهم واكتب إجابات الكلام الأول.";
  if (code === "INVALID_ANON_ID") return "معرّف الجهاز غير صالح، حدّث الصفحة وحاول تاني.";
  if (status === 0) return "مفيش اتصال بالسيرفر. إجابتك محفوظة كمسودة، اتأكد إن الباك إند شغال وحاول تاني.";
  if (status === 429) return "طلبات كتير في وقت قصير. استنى شوية وحاول تاني.";
  if (status === 400 || status === 422) return "الإدخال محتاج تعديل — راجع الرسالة وحاول تاني.";
  if (status === 404) return "الحاجة اللي بتدور عليها مش موجودة.";
  if (status >= 500) return "خطأ من السيرفر مش منك. حاول تاني بعد شوية.";
  return "حصل خطأ غير متوقع، حاول تاني.";
}
/** Never retry fatal 4xx; retry only network loss / 5xx. */
export const shouldRetry = (status: number) => status === 0 || status >= 500;

/* ---------- English answer validation (H7) ---------- */
export function validateEnglishAnswer(input: unknown, max = 3000): Validation {
  const v = validateText(input, max);
  if (!v.ok) return v;
  const noEmoji = stripEmoji(v.value);
  const englishWords = noEmoji.match(/[A-Za-z]+(?:'[A-Za-z]+)?/g) ?? [];
  const arabic = (noEmoji.match(/[\u0600-\u06FF]/g) ?? []).length;
  if (englishWords.length === 0)
    return { ok: false, value: v.value, error: "اكتب إجابتك بالإنجليزي — الإيموجي أو العربي لوحده مش هيتقيّم. جرّب جملة بسيطة زي: I think it is useful." };
  if (englishWords.length < 3)
    return { ok: false, value: v.value, error: "إجابتك قصيرة قوي. اكتب جملة إنجليزية كاملة من ٣ كلمات على الأقل." };
  if (arabic > 0 && englishWords.length < 5)
    return { ok: false, value: v.value, error: "خلّي أغلب الإجابة بالإنجليزي عشان تتقيّم صح، وكلمة عربي واحدة للمساعدة ماشي." };
  return { ok: true, value: v.value };
}

/* ---------- lesson scoring, server-side source of truth (C4) ---------- */
export function scoreLesson(mcqCorrect: number, mcqTotal: number, speakingScores: number[]) {
  const mcqScore = mcqTotal ? Math.round((mcqCorrect / mcqTotal) * 100) : 0;
  const speakingScore = speakingScores.length
    ? Math.round((speakingScores.reduce((a, b) => a + b, 0) / speakingScores.length) * 10) : 0;
  const score = Math.round(mcqScore * 0.4 + speakingScore * 0.6);
  return { mcqScore, speakingScore, score };
}
