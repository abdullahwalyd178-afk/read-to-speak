/**
 * قاموس لغة — offline dictionary aggregated from every vocab bank in the app
 * (lessons, academic, phrasals, idioms, situations, dialogues, word-cam,
 * built-in dictionary) plus an authored core list. No external API.
 */
import { LESSONS, DICTIONARY } from "./content.js";
import { ACADEMIC, PHRASALS, IDIOMS } from "./practice.js";
import { SITUATIONS, DIALOGUES, CAM_OBJECTS } from "./mini.js";

export interface DictEntry {
  word: string; meaningAr: string; example: string;
  level?: string; source: string;
}

/** Authored core words beyond the lesson banks: [word, meaningAr, level]. */
const CORE: [string, string, string][] = [
  ["ability", "قدرة", "B1"], ["achieve", "يحقق", "B2"], ["advice", "نصيحة", "A2"], ["agree", "يوافق", "A2"],
  ["allow", "يسمح", "B1"], ["almost", "تقريبًا", "A2"], ["already", "بالفعل/خلاص", "A2"], ["although", "رغم إن", "B1"],
  ["amount", "كمية", "B1"], ["answer", "إجابة/يرد", "A2"], ["arrive", "يوصل", "A2"], ["ask", "يسأل/يطلب", "A2"],
  ["attention", "انتباه", "B1"], ["avoid", "يتجنب", "B1"], ["become", "يصبح", "A2"], ["begin", "يبدأ", "A2"],
  ["believe", "يصدق/يؤمن", "A2"], ["benefit", "فايدة", "B2"], ["borrow", "يستلف", "B1"], ["bring", "يجيب", "A2"],
  ["build", "يبني", "A2"], ["careful", "حذر/خد بالك", "A2"], ["carry", "يشيل/يحمل", "A2"], ["cause", "سبب/يسبب", "B1"],
  ["certain", "متأكد/معين", "B1"], ["chance", "فرصة/احتمال", "B1"], ["cheap", "رخيص", "A2"], ["comfortable", "مريح", "B1"],
  ["common", "شائع/مشترك", "B1"], ["complete", "يكمل/كامل", "B1"], ["consider", "يعتبر/يفكر في", "B2"], ["continue", "يكمل/يستمر", "B1"],
  ["correct", "صح/يصحح", "A2"], ["cost", "تكلفة/يكلف", "A2"], ["country", "بلد/دولة", "A2"], ["create", "ينشئ/يخلق", "B1"],
  ["dangerous", "خطير", "B1"], ["decide", "يقرر", "B1"], ["describe", "يوصف", "B1"], ["different", "مختلف", "A2"],
  ["difficult", "صعب", "A2"], ["discover", "يكتشف", "B1"], ["discuss", "يناقش", "B1"], ["during", "أثناء", "A2"],
  ["early", "بدري", "A2"], ["easy", "سهل", "A2"], ["education", "تعليم", "B1"], ["enough", "كفاية", "A2"],
  ["environment", "بيئة", "B1"], ["especially", "خصوصًا", "B1"], ["example", "مثال", "A2"], ["excited", "متحمس", "A2"],
  ["expensive", "غالي", "A2"], ["explain", "يشرح", "B1"], ["famous", "مشهور", "A2"], ["finally", "أخيرًا", "A2"],
  ["follow", "يتبع/يتابع", "A2"], ["forget", "ينسى", "A2"], ["friendly", "ودود", "A2"], ["government", "حكومة", "B1"],
  ["happen", "يحصل/يحدث", "A2"], ["healthy", "صحي", "A2"], ["history", "تاريخ", "A2"], ["however", "لكن/مع ذلك", "B1"],
  ["important", "مهم", "A2"], ["include", "يشمل", "B1"], ["increase", "يزيد", "B1"], ["information", "معلومات", "A2"],
  ["instead", "بدل كده", "B1"], ["interest", "اهتمام", "B1"], ["invite", "يعزم/يدعو", "A2"], ["knowledge", "معرفة", "B1"],
  ["language", "لغة", "A2"], ["later", "بعدين", "A2"], ["leave", "يسيب/يغادر", "A2"], ["listen", "يسمع/يستمع", "A2"],
  ["machine", "ماكينة/آلة", "A2"], ["manage", "يدير/يقدر", "B1"], ["matter", "موضوع/يهم", "B1"], ["maybe", "يمكن", "A2"],
  ["mean", "يعني/يقصد", "A2"], ["measure", "يقيس/مقياس", "B2"], ["memory", "ذاكرة", "B1"], ["mention", "يذكر", "B1"],
  ["message", "رسالة", "A2"], ["mistake", "غلطة", "A2"], ["modern", "حديث/عصري", "A2"], ["money", "فلوس", "A2"],
  ["morning", "صباح", "A2"], ["necessary", "ضروري", "B1"], ["notice", "يلاحظ", "B1"], ["offer", "يعرض/عرض", "B1"],
  ["often", "غالبًا/كتير", "A2"], ["opinion", "رأي", "B1"], ["opportunity", "فرصة", "B2"], ["particular", "معين/بالذات", "B2"],
  ["perhaps", "يمكن/ربما", "B1"], ["popular", "مشهور/محبوب", "A2"], ["possible", "ممكن", "A2"], ["practice", "تدريب/يتدرب", "A2"],
  ["prefer", "يفضل", "B1"], ["prepare", "يجهز/يستعد", "B1"], ["present", "حاضر/هدية/يقدم", "B1"], ["pretty", "جميلة/إلى حد ما", "A2"],
  ["probably", "غالبًا/أكيد تقريبًا", "B1"], ["problem", "مشكلة", "A2"], ["produce", "ينتج", "B1"], ["promise", "يوعد/وعد", "B1"],
  ["protect", "يحمي", "B1"], ["provide", "يوفر/يقدم", "B2"], ["public", "عام/جمهور", "B1"], ["purpose", "هدف/غرض", "B2"],
  ["quality", "جودة", "B1"], ["question", "سؤال", "A2"], ["quickly", "بسرعة", "A2"], ["quiet", "هادي", "A2"],
  ["reach", "يوصل لـ", "B1"], ["ready", "جاهز", "A2"], ["realize", "يدرك/يستوعب", "B2"], ["really", "فعلًا/بجد", "A2"],
  ["reason", "سبب", "B1"], ["receive", "يستلم", "B1"], ["recently", "مؤخرًا", "B1"], ["reduce", "يقلل", "B2"],
  ["remember", "يفتكر", "A2"], ["repeat", "يكرر", "A2"], ["require", "يتطلب/يحتاج", "B2"], ["result", "نتيجة", "B1"],
  ["return", "يرجع", "A2"], ["safe", "آمن", "A2"], ["science", "علم/علوم", "A2"], ["search", "يبحث/بحث", "B1"],
  ["seem", "يبدو", "B1"], ["several", "عدة/كام", "B1"], ["similar", "مشابه", "B1"], ["simple", "بسيط", "A2"],
  ["since", "منذ/بما إن", "B1"], ["skill", "مهارة", "B1"], ["society", "مجتمع", "B2"], ["sometimes", "أحيانًا", "A2"],
  ["soon", "قريبًا", "A2"], ["special", "مميز/خاص", "A2"], ["spend", "يصرف/يقضي وقت", "A2"], ["start", "يبدأ", "A2"],
  ["strong", "قوي", "A2"], ["student", "طالب", "A2"], ["study", "يذاكر/دراسة", "A2"], ["success", "نجاح", "B1"],
  ["suggest", "يقترح", "B1"], ["support", "يدعم/دعم", "B1"], ["suppose", "يفترض", "B2"], ["sure", "متأكد", "A2"],
  ["surprise", "مفاجأة", "A2"], ["system", "نظام", "B1"], ["teach", "يدرّس/يعلم", "A2"], ["technology", "تكنولوجيا", "B1"],
  ["together", "مع بعض", "A2"], ["travel", "يسافر/سفر", "A2"], ["trouble", "مشكلة/متاعب", "B1"], ["true", "صحيح/حقيقي", "A2"],
  ["try", "يحاول/يجرب", "A2"], ["understand", "يفهم", "A2"], ["useful", "مفيد", "A2"], ["usually", "عادةً", "A2"],
  ["various", "متنوع/مختلف", "B2"], ["visit", "يزور/زيارة", "A2"], ["wait", "يستنى", "A2"], ["want", "عايز", "A2"],
  ["weather", "جو/طقس", "A2"], ["welcome", "أهلًا بيك/يرحب", "A2"], ["whole", "كامل/كله", "B1"], ["wonder", "يتساءل/عجب", "B1"],
  ["worry", "يقلق", "A2"], ["write", "يكتب", "A2"], ["young", "صغير في السن/شاب", "A2"],
];

function buildEntries(): DictEntry[] {
  const byWord = new Map<string, DictEntry>();
  const add = (e: DictEntry) => {
    const key = e.word.toLowerCase();
    const prev = byWord.get(key);
    // Prefer entries carrying an example/level over bare ones.
    if (!prev || (!prev.example && e.example) || (!prev.level && e.level)) byWord.set(key, { ...e, word: key });
  };
  for (const l of LESSONS)
    for (const v of l.vocab) add({ word: v.word, meaningAr: v.meaningAr, example: v.example, level: l.level, source: `درس ${l.title}` });
  for (const a of ACADEMIC) add({ word: a.word, meaningAr: a.meaningAr, example: a.example, level: "C1", source: "مفردات أكاديمية" });
  for (const p of PHRASALS) add({ word: p.phrase, meaningAr: p.meaningAr, example: p.example, source: "عبارات وتركيبات" });
  for (const i of IDIOMS) add({ word: i.phrase, meaningAr: i.meaningAr, example: i.example, source: "تعبيرات اصطلاحية" });
  for (const s of SITUATIONS)
    for (const v of s.vocab) add({ word: v.word, meaningAr: v.meaningAr, example: v.example, source: `موقف: ${s.titleAr}` });
  for (const d of DIALOGUES)
    for (const i of d.idioms) add({ word: i.phrase, meaningAr: i.meaningAr, example: "", level: d.level, source: `حوار: ${d.titleAr}` });
  for (const o of CAM_OBJECTS) add({ word: o.word, meaningAr: o.meaningAr, example: o.example, level: "A2", source: "كاميرا الكلمات" });
  for (const [word, meaningAr] of Object.entries(DICTIONARY))
    add({ word, meaningAr, example: "", source: "قاموس أساسي" });
  for (const [word, meaningAr, level] of CORE)
    add({ word, meaningAr, example: "", level, source: "قاموس أساسي" });
  return [...byWord.values()].sort((a, b) => a.word.localeCompare(b.word));
}

export const DICT_ENTRIES: DictEntry[] = buildEntries();

const isArabic = (s: string) => /[\u0600-\u06FF]/.test(s);

export interface DictResult { results: DictEntry[]; suggestions: DictEntry[] }

/** Search by English word/phrase or Arabic meaning. Exact > prefix > contains;
 *  when nothing matches, suggestions are the closest entries (shared prefix
 *  or small edit distance) so the UI can offer honest alternatives. */
export function searchDictionary(query: string, limit = 20): DictResult {
  const q = query.trim().toLowerCase();
  if (!q) return { results: [], suggestions: [] };
  const ar = isArabic(q);
  const scored: { e: DictEntry; score: number }[] = [];
  for (const e of DICT_ENTRIES) {
    const hay = ar ? e.meaningAr : e.word;
    let score = -1;
    if (hay === q) score = 0;
    else if (hay.startsWith(q)) score = 1;
    else if (hay.includes(q)) score = 2;
    if (score >= 0) scored.push({ e, score });
  }
  scored.sort((a, b) => a.score - b.score || a.e.word.length - b.e.word.length || a.e.word.localeCompare(b.e.word));
  const results = scored.slice(0, limit).map(x => x.e);
  if (results.length) return { results, suggestions: [] };
  // Not found: close matches by longest shared prefix, then edit distance.
  const dist = (a: string, b: string) => {
    const dp = Array.from({ length: a.length + 1 }, (_, i) => i);
    for (let j = 1; j <= b.length; j++) {
      let prev = dp[0]; dp[0] = j;
      for (let i = 1; i <= a.length; i++) {
        const cur = dp[i];
        dp[i] = Math.min(dp[i] + 1, dp[i - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
        prev = cur;
      }
    }
    return dp[a.length];
  };
  const suggestions = DICT_ENTRIES
    .map(e => ({ e, d: dist(q, ar ? e.meaningAr : e.word) }))
    .filter(x => x.d <= Math.max(2, Math.floor(q.length / 2)))
    .sort((a, b) => a.d - b.d || a.e.word.localeCompare(b.e.word))
    .slice(0, 6).map(x => x.e);
  return { results: [], suggestions };
}
