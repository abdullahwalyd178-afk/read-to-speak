import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { BOOKS, LESSONS, DICTIONARY } from "../../shared/content";
import { WEEKLY_CHALLENGE } from "../../shared/practice";
import { PlacementSession, validateEnglishAnswer, streak } from "../../shared/logic";
import { defaultState, type Lesson, type UserState } from "../../shared/types";
import { api, mergeSavedVocab } from "./api";
import { useSpeech, useRecognition } from "./speech";
// Code splitting by screen: practice/stats/settings load on demand.
const Practice = lazy(() => import("./screens").then(m => ({ default: m.Practice })));
const Stats = lazy(() => import("./screens").then(m => ({ default: m.Stats })));
const Settings = lazy(() => import("./screens").then(m => ({ default: m.Settings })));

type Tab = "home" | "path" | "vocab" | "practice" | "stats" | "settings";
const Ring = ({ pct, label }: { pct: number; label: string }) => (
  <div className="ring" role="img" aria-label={`${label} ${Math.round(pct)}%`}
    style={{ background: `conic-gradient(var(--accent) ${pct * 3.6}deg, var(--track) 0)` }}>
    <span>{Math.round(pct)}%</span></div>
);

export default function App() {
  const [tab, setTab] = useState<Tab>("home");
  const [state, setState] = useState<UserState>(defaultState());
  const [ach, setAch] = useState<any[]>([]);
  const [lesson, setLesson] = useState<Lesson | null>(null);
  const [msg, setMsg] = useState<{ text: string; kind: "success" | "error" } | null>(null);
  // Words saved this session: KV reads can lag the write, so a refetch must
  // not wipe them from the UI before the server snapshot catches up.
  const savedWords = useRef<Set<string>>(new Set());
  const notify = (text: string, kind: "success" | "error" = "error") => setMsg({ text, kind });
  const applySavedState = (d: any, word?: string) => {
    if (word) savedWords.current.add(word.toLowerCase());
    if (d?.state) setState(prev => ({ ...d.state, vocab: mergeSavedVocab(d.state.vocab, prev.vocab, savedWords.current) }));
    else if (d?.vocab) setState(prev => ({ ...prev, vocab: mergeSavedVocab(d.vocab, prev.vocab, savedWords.current) }));
  };
  const [loading, setLoading] = useState(true);
  const [lessonDirty, setLessonDirty] = useState(false);
  const speech = useSpeech(state.settings.audioRate);

  const refresh = async () => {
    try { const d = await api.state();
      setState(prev => ({ ...d.state, vocab: mergeSavedVocab(d.state.vocab, prev.vocab, savedWords.current) }));
      setAch(d.achievements); }
    catch (e: any) { notify(e?.message ?? "مش قادر أوصل للسيرفر — شغّل الباك إند وحاول تاني"); }
    setLoading(false);
  };
  useEffect(() => { refresh(); }, []);
  useEffect(() => { document.documentElement.dataset.theme = state.settings.dark ? "dark" : "light"; }, [state.settings.dark]);

  const done = Object.keys(state.completed).length;
  const due = state.vocab.filter(w => new Date(w.dueAt) <= new Date());
  const todayCount = state.activity[new Date().toISOString().slice(0, 10)] ?? 0;

  return (
    <div className="app">
      <header>
        <h1>🛤️ طريق الطلاقة <span dir="ltr">Fluency Path</span></h1>
        <div className="chips" aria-label="نقاط وسلسلة أيام">
          <span className="chip">⭐ {state.xp} XP</span>
          <span className="chip">🔥 {streak(state.activity)} يوم</span>
          <span className="chip">📚 {done}/48 درس</span>
        </div>
      </header>
      <div role="status" aria-live="polite" className="sr-status">{msg?.text ?? ""}</div>
      {msg && <p className={`banner ${msg.kind}`} role="alert">{msg.text}
        {msg.kind === "error" && <button onClick={() => { setMsg(null); refresh(); }}>إعادة المحاولة</button>}
        <button aria-label="إغلاق التنبيه" onClick={() => setMsg(null)}>✕</button></p>}
      {loading ? <p className="card">جارٍ التحميل…</p> : lesson
        ? <LessonView lesson={lesson} state={state} speech={speech} setDirty={setLessonDirty} back={() => { speech.stop(); setLesson(null); setLessonDirty(false); refresh(); }} notify={notify} applySavedState={applySavedState} />
        : <>
          {tab === "home" && <Home state={state} done={done} due={due.length} todayCount={todayCount}
            open={setLesson} go={setTab} refresh={refresh} notify={notify} applySavedState={applySavedState} />}
          {tab === "path" && <Path state={state} open={setLesson} />}
          {tab === "vocab" && <Vocab state={state} refresh={refresh} speech={speech} notify={notify} applySavedState={applySavedState} />}
          <Suspense fallback={<p className="card">جارٍ التحميل…</p>}>
          {tab === "practice" && <Practice state={state} refresh={refresh} speech={speech} notify={notify} applySavedState={applySavedState} />}
          {tab === "stats" && <Stats state={state} ach={ach} />}
          {tab === "settings" && <Settings state={state} refresh={refresh} notify={notify} applySavedState={applySavedState} />}
          </Suspense>
        </>}
      <nav aria-label="التنقل الرئيسي">
        {([["home","🏠 الرئيسية"],["path","🗺️ المسار"],["vocab","🃏 كلماتي"],["practice","🏋️ تدريب"],["stats","📊 إحصائيات"],["settings","⚙️ إعدادات"]] as [Tab,string][]).map(([t,l]) =>
          <button key={t} aria-current={tab===t} className={tab===t?"active":""} onClick={() => {
            if (lesson && lessonDirty && !window.confirm("عندك إجابات لسه ما اتحفظتش في الدرس (مسودة محفوظة على جهازك). تخرج؟")) return;
            speech.stop(); setLesson(null); setLessonDirty(false); setTab(t); if (t === "vocab" || t === "stats") refresh();
          }}>{l}</button>)}
      </nav>
    </div>
  );
}

function Home({ state, done, due, todayCount, open, go, refresh, notify }: any) {
  const next = LESSONS.find(l => !state.completed[l.id]) ?? LESSONS[0];
  const [placement, setPlacement] = useState<PlacementSession | null>(null);
  const [q, setQ] = useState<any>(null); const [result, setResult] = useState<any>(null);
  const startPlacement = () => { const s = new PlacementSession(); setPlacement(s); setResult(null); setQ(s.next()); };
  const answer = async (i: number) => {
    if (!placement || !q) return;
    placement.answer(q, i);
    const nq = placement.next();
    if (!nq) { const r = placement.result(); setResult(r); setQ(null);
      try { await api.settings({ startLevel: r.level }); refresh(); } catch (e: any) { notify(e?.message ?? "ما اتحفظش المستوى، حاول تاني"); } }
    else setQ(nq);
  };
  return <main>
    <section className="card hero">
      <Ring pct={done / 48 * 100} label="تقدم المسار" />
      <div><h2>خطة النهاردة</h2>
        <p>هدفك: {state.settings.dailyGoal} أنشطة — عملت {todayCount} لحد دلوقتي. كلمات مستحقة للمراجعة: {due}.</p>
        <p>{WEEKLY_CHALLENGE.titleAr}</p>
        <button className="primary" onClick={() => open(next)}>▶ الدرس الجاي: <span dir="ltr">{next.title}</span> ({next.level})</button>
        <button onClick={() => go("vocab")}>مراجعة الكلمات ({due})</button>
      </div>
    </section>
    <section className="card">
      <h2>🎯 اختبار تحديد المستوى</h2>
      {!q && !result && <button className="primary" onClick={startPlacement}>ابدأ الاختبار (12 سؤال)</button>}
      {q && <div><p>سؤال {placement!.asked + 1} من 12 — مستوى {q.level}</p>
        <p dir="ltr" className="en">{q.question}</p>
        <div className="options">{q.options.map((o: string, i: number) =>
          <button key={i} dir="ltr" onClick={() => answer(i)}>{o}</button>)}</div></div>}
      {result && <p>مستواك المقترح: <b>{result.level}</b> — ابدأ من كتاب {result.book}. <button onClick={startPlacement}>إعادة الاختبار</button></p>}
    </section>
  </main>;
}

function Path({ state, open }: any) {
  return <main><h2>🗺️ مسار التعلم — 12 كتاب من A2 لـC1</h2>
    {BOOKS.map(b => { const ls = LESSONS.filter(l => l.book === b.n);
      const d = ls.filter(l => state.completed[l.id]).length;
      return <section key={b.n} className="card book">
        <div className="book-head"><Ring pct={d / ls.length * 100} label={`كتاب ${b.n}`} />
          <div><h3>كتاب {b.n} — {b.titleAr}</h3><p dir="ltr">{b.title} · {b.level} · {d}/{ls.length} دروس</p></div></div>
        <div className="path-nodes">{ls.map((l, i) =>
          <button key={l.id} className={`node ${state.completed[l.id] ? "done" : ""}`}
            style={{ transform: `translateY(${i % 2 ? 10 : -4}px)` }}
            aria-label={`درس ${l.title}`} onClick={() => open(l)}>
            {state.completed[l.id] ? "✓" : i + 1}<small dir="ltr">{l.title}</small></button>)}
        </div></section>; })}
  </main>;
}

function LessonView({ lesson, state, speech, back, notify, setDirty, applySavedState }: any) {
  const draftKey = `draft:${lesson.id}`;
  const savedDraft = (() => { try { const d = JSON.parse(localStorage.getItem(draftKey) ?? "null");
    // Only a draft with actual answers counts — an empty autosaved shell must
    // not trigger the "resumed draft" banner on first open.
    const nonEmpty = d && (Object.keys(d.mcq ?? {}).length > 0 || (d.answers ?? []).some((a: string) => a?.trim()));
    return nonEmpty ? d : null; } catch { return null; } })();
  const [word, setWord] = useState<any>(null);
  const [mcq, setMcq] = useState<Record<number, number>>(savedDraft?.mcq ?? {});
  const [answers, setAnswers] = useState<string[]>(savedDraft?.answers ?? ["", "", ""]);
  const [feedback, setFeedback] = useState<any[]>([]);
  const [micError, setMicError] = useState("");
  const [result, setResult] = useState<any>(null);
  const [finishing, setFinishing] = useState(false);
  const [chatText, setChatText] = useState("");
  const [chatLog, setChatLog] = useState<any[]>(state.chat.filter((c: any) => c.lessonId === lesson.id));
  const [kbWord, setKbWord] = useState("");
  const [activeSpeakingIndex, setActiveSpeakingIndex] = useState(0);
  const rec = useRecognition(
    (t, i) => setAnswers(a => { const n = [...a]; n[i] = t; return n; }),
    msg => setMicError(msg),
    activeSpeakingIndex,
  );
  const words = lesson.passage.split(/\s+/);
  let charPos = 0; const spans = words.map((w: string) => { const s = charPos; charPos += w.length + 1; return { w, s }; });
  const dirty = !result && (Object.keys(mcq).length > 0 || answers.some(a => a.trim()));

  /* H1: draft autosave (debounced) + resume; cleared on completion. */
  useEffect(() => {
    if (result) return;
    const t = setTimeout(() => {
      try {
        if (Object.keys(mcq).length === 0 && !answers.some(a => a.trim())) localStorage.removeItem(draftKey);
        else localStorage.setItem(draftKey, JSON.stringify({ mcq, answers }));
      } catch { /* QuotaExceededError / private mode: draft just won't persist */ }
    }, 400);
    return () => clearTimeout(t);
  }, [mcq, answers, result, draftKey]);
  /* H2: dirty flag for nav guard + beforeunload while answers exist. */
  useEffect(() => { setDirty?.(dirty); }, [dirty, setDirty]);
  useEffect(() => {
    if (!dirty) return;
    const guard = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener("beforeunload", guard);
    return () => window.removeEventListener("beforeunload", guard);
  }, [dirty]);
  /* H4: modal Escape + scroll lock. */
  useEffect(() => {
    if (!word) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setWord(null); };
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.removeEventListener("keydown", onKey); document.body.style.overflow = prev; };
  }, [word]);

  const confirmBack = () => {
    if (dirty && !window.confirm("عندك إجابات لسه ما اتسلمتش (مسودة محفوظة على جهازك وهترجع لها). تخرج من الدرس؟")) return;
    back();
  };
  const tapWord = async (raw: string) => {
    const clean = raw.toLowerCase().replace(/[^a-z'-]/g, "");
    if (!clean) return;
    const local = lesson.vocab.find((v: any) => v.word === clean);
    if (local) return setWord(local);
    try { const d = await api.translate(clean); setWord({ word: clean, meaningAr: d.meaningAr, example: "" }); }
    catch (e: any) { setWord({ word: clean, meaningAr: DICTIONARY[clean] ?? e?.message ?? "مش موجودة في القاموس", example: "" }); }
  };
  const save = async () => {
    try { const d = await api.saveWord({ ...word, level: lesson.level });
      // Use the authoritative state from the save response immediately —
      // a refetch can hit a stale KV read and hide the word again.
      applySavedState?.(d, word.word);
      notify(`اتحفظت كلمة ${word.word} للمراجعة ✅ هتلاقيها في «كلماتي»`, "success"); }
    catch (e: any) { notify(e?.message ?? "ما اتحفظتش، حاول تاني"); }
  };
  const evaluate = async (i: number) => {
    setFeedback(f => { const n = [...f]; n[i] = null; return n; }); // clear stale feedback (H4)
    setMicError("");
    const v = validateEnglishAnswer(answers[i]);
    if (!v.ok) return notify(v.error!);
    try {
      const d = await api.evaluate({ text: v.value, targetWords: lesson.speaking[i].targetWords, kind: "speaking", refId: lesson.id });
      setFeedback(f => { const n = [...f]; n[i] = d.result; return n; });
    } catch (e: any) { notify(e?.message ?? "التقييم ما كملش، حاول تاني"); }
  };
  /* C4: finish sends raw answers; server computes the real score + XP. */
  const finish = async () => {
    const mcqAnswers = lesson.mcqs.map((_: any, i: number) => mcq[i]);
    if (mcqAnswers.some((a: any) => a === undefined)) return notify("جاوب كل أسئلة الفهم الأول.");
    for (let i = 0; i < answers.length; i++) {
      const v = validateEnglishAnswer(answers[i]);
      if (!v.ok) return notify(`سؤال الكلام ${i + 1}: ${v.error}`);
    }
    setFinishing(true);
    try {
      const d = await api.complete(lesson.id, mcqAnswers, answers);
      localStorage.removeItem(draftKey); // H1: draft cleared on completion
      setResult(d); setFeedback(d.speaking);
      notify(`خلصت الدرس 🎉 نتيجتك الحقيقية ${d.score}% (+${d.xpEarned} XP)`, "success");
    } catch (e: any) { notify(e?.message ?? "إنهاء الدرس ما كملش، إجاباتك محفوظة كمسودة"); }
    setFinishing(false);
  };
  const sendChat = async () => {
    const v = validateEnglishAnswer(chatText, 1000); if (!v.ok) return notify(v.error!);
    try {
      // H3: partner grounded in the current lesson from session state.
      const d = await api.chat({ text: v.value, lessonId: lesson.id, lessonTitle: lesson.title, vocab: lesson.vocab.map((w: any) => w.word) });
      setChatLog(l => [...l, { role: "user", text: v.value }, { role: "partner", text: d.reply }]);
      setChatText("");
    } catch (e: any) { notify(e?.message ?? "الشريك ما ردش، حاول تاني"); }
  };
  return <main className="lesson">
    <button onClick={confirmBack}>← رجوع للمسار</button>
    <h2 dir="ltr">{lesson.title} <small>({lesson.level} · Book {lesson.book})</small></h2>
    {savedDraft && !result && <p className="banner">↩ رجعنا لمسودتك المحفوظة في الدرس ده.</p>}
    <section className="card"><h3>📖 القراءة والاستماع — دوس على أي كلمة لمعناها</h3>
      {/* H5: spans + event delegation (not 59 tab stops); keyboard path below. */}
      <p dir="ltr" className="passage en" onClick={e => {
        const el = (e.target as HTMLElement).closest<HTMLElement>("[data-w]");
        if (el?.dataset.w) tapWord(el.dataset.w);
      }}>{spans.map(({ w, s }: any, i: number) =>
        <span key={i} data-w={w} tabIndex={-1}
          className={`w ${speech.wordIndex >= s && speech.wordIndex < s + w.length ? "speaking" : ""}`}>{w} </span>)}</p>
      <div className="controls">
        <label>معنى كلمة بالكيبورد:
          <select aria-label="اختر كلمة لمعناها" value={kbWord} onChange={e => setKbWord(e.target.value)}>
            <option value="">اختر كلمة…</option>
            {(Array.from(new Set(words.map((w: string) => w.toLowerCase().replace(/[^a-z'-]/g, "")).filter(Boolean))) as string[]).map(w =>
              <option key={w} value={w}>{w}</option>)}
          </select></label>
        <button onClick={() => kbWord && tapWord(kbWord)} disabled={!kbWord}>هات المعنى</button>
      </div>
      <div className="controls" role="group" aria-label="التحكم في الصوت">
        <button aria-label="تشغيل" onClick={() => speech.play(lesson.passage)}>▶ تشغيل</button>
        <button aria-label="إيقاف مؤقت" onClick={speech.pause} disabled={speech.status !== "playing"}>⏸ إيقاف مؤقت</button>
        <button aria-label="استكمال" onClick={speech.resume} disabled={speech.status !== "paused"}>⏵ استكمال</button>
        <button aria-label="إعادة من الأول" onClick={speech.restart}>↺ من الأول</button>
        <button aria-label="إيقاف" onClick={speech.stop}>⏹ إيقاف</button>
        <span aria-live="polite">الحالة: {speech.status}</span>
      </div>
      <label>تقدّم الاستماع (تقريبي)
        <input type="range" min={0} max={100} value={Math.round(speech.progress * 100)}
          aria-label="التنقل في صوت الدرس"
          onChange={e => speech.seek(Number(e.target.value) / 100)} /></label>
      {speech.noEnglishVoice && <p role="alert">⚠️ المتصفح ده ما فيهوش صوت إنجليزي، النطق ممكن يطلع غلط. جرّب كروم أو اقرأ بنفسك.</p>}
      {word && <div className="word-sheet" role="dialog" aria-modal="true" aria-label={`معنى ${word.word}`}>
        <b dir="ltr">{word.word}</b> — {state.settings.showArabic ? word.meaningAr : "•••"}
        {word.example && <p dir="ltr" className="en">{word.example}</p>}
        <div className="controls">
          <button className="primary" onClick={save}>💾 احفظها للمراجعة</button>
          <button aria-label={`نطق ${word.word}`} onClick={() => speech.play(word.word)}>🔊 نطق</button>
          <button onClick={() => setWord(null)}>إغلاق (Esc)</button>
        </div></div>}
    </section>
    <section className="card"><h3>📚 كلمات الدرس</h3>
      <div className="grid">{lesson.vocab.map((v: any) =>
        <button key={v.word} className="vocab-card" onClick={() => setWord(v)}>
          <b dir="ltr">{v.word}</b><span>{state.settings.showArabic ? v.meaningAr : "•••"}</span></button>)}</div>
    </section>
    <section className="card"><h3>✏️ قاعدة: <span dir="ltr">{lesson.grammarTitle}</span></h3>
      <p>{lesson.grammarAr}</p><p dir="ltr" className="en">{lesson.grammarExample}</p></section>
    <section className="card"><h3>❓ أسئلة فهم</h3>
      {lesson.mcqs.map((m: any, i: number) => <div key={i}><p dir="ltr" className="en">{m.question}</p>
        <div className="options">{m.options.map((o: string, j: number) =>
          <button key={j} dir="ltr" aria-pressed={mcq[i] === j}
            className={mcq[i] === j ? (j === m.answer ? "right" : "wrong") : ""}
            onClick={() => setMcq({ ...mcq, [i]: j })}>{o}</button>)}</div></div>)}
    </section>
    <section className="card"><h3>🎤 اتكلم بنفس الكلمات</h3>
      {micError && <p role="alert" className="banner">{micError}</p>}
      {lesson.speaking.map((s: any, i: number) => <div key={i} className="speak">
        <p dir="ltr" className="en">{s.prompt}</p>
        <p>كلمات مستهدفة: {s.targetWords.map((w: string) => <code key={w} dir="ltr">{w}</code>)}</p>
        <textarea dir="auto" aria-label={`إجابة السؤال ${i + 1}`} value={answers[i]} maxLength={2000}
          onChange={e => { setAnswers(a => { const n = [...a]; n[i] = e.target.value; return n; });
            setFeedback(f => { const n = [...f]; n[i] = null; return n; }); setMicError(""); }}
          placeholder="اكتب أو سجّل إجابتك بالإنجليزي…" rows={3} />
        <div className="controls">
          {rec.supported && (rec.listening && rec.recordingIndex === i
            ? <button onClick={rec.stop} aria-label="إيقاف التسجيل">⏹ وقّف التسجيل</button>
            : <button onClick={() => { setActiveSpeakingIndex(i); rec.start(i); }} aria-label={`تسجيل صوتي للسؤال ${i + 1}`}>🎙 سجّل</button>)}
          <button className="primary" onClick={() => evaluate(i)}>قيّم إجابتي</button>
        </div>
        {feedback[i] && <div className="feedback" aria-live="polite">
          <p>النتيجة: <b>{feedback[i].score}/10</b></p>
          <p dir="ltr" className="en">{feedback[i].corrected}</p>
          {feedback[i].notesAr.map((n: string, j: number) => <p key={j}>💡 {n}</p>)}
          {feedback[i].targetMissed.length > 0 && <p>كلمات لسه ما استخدمتهاش: {feedback[i].targetMissed.join(", ")}</p>}
        </div>}
      </div>)}
      {!result
        ? <button className="primary big" onClick={finish} disabled={finishing}>{finishing ? "جارٍ الحساب على السيرفر…" : "✅ إنهاء الدرس وحساب النتيجة"}</button>
        : <div className="feedback" aria-live="polite">
            <p>🎉 نتيجتك الحقيقية: <b>{result.score}%</b> — فهم {result.mcqScore}% · كلام {result.speakingScore}% · +{result.xpEarned} XP</p>
            <button className="primary big" onClick={back}>رجوع للمسار</button>
          </div>}
    </section>
    <section className="card"><h3>🤖 شريك المحادثة (مرتبط بدرسّك: <span dir="ltr">{lesson.title}</span>)</h3>
      <div className="chat">{chatLog.map((c: any, i: number) =>
        <p key={i} className={c.role} dir="auto"><b>{c.role === "user" ? "إنت" : "الشريك"}:</b> {c.text}</p>)}</div>
      <div className="controls"><input dir="auto" aria-label="رسالة للشريك" value={chatText} maxLength={1000}
        onChange={e => setChatText(e.target.value)} onKeyDown={e => e.key === "Enter" && sendChat()} placeholder="اكتب بالإنجليزي…" />
        <button className="primary" onClick={sendChat}>ابعت</button></div>
    </section>
  </main>;
}

function Vocab({ state, refresh, speech, notify, onDeleted }: any) {
  const [q, setQ] = useState(""); const [level, setLevel] = useState("all");
  const [flipped, setFlipped] = useState<string | null>(null);
  const list = state.vocab.filter((w: any) =>
    (level === "all" || w.level === level) && (w.word.includes(q.toLowerCase()) || w.meaningAr.includes(q)));
  const due = list.filter((w: any) => new Date(w.dueAt) <= new Date());
  return <main><h2>🃏 كلماتي ({state.vocab.length}) — مستحقة للمراجعة: {due.length}</h2>
    <div className="controls">
      <input aria-label="بحث في الكلمات" placeholder="ابحث…" value={q} onChange={e => setQ(e.target.value)} />
      <select aria-label="فلترة بالمستوى" value={level} onChange={e => setLevel(e.target.value)}>
        <option value="all">كل المستويات</option>{["A2","B1","B2","C1"].map(l => <option key={l}>{l}</option>)}
      </select></div>
    {!list.length && <p className="card">لسه مفيش كلمات هنا — احفظ كلمات من الدروس وهتظهر للمراجعة المتباعدة.</p>}
    <div className="grid">{list.map((w: any) =>
      <div key={w.word} className={`flash ${flipped === w.word ? "flipped" : ""}`}>
        <button className="flash-face" aria-label={`بطاقة ${w.word}`} onClick={() => setFlipped(flipped === w.word ? null : w.word)}>
          {flipped === w.word ? <span>{w.meaningAr}<small dir="ltr">{w.example}</small></span> : <b dir="ltr">{w.word}</b>}
        </button>
        <div className="controls">
          <button aria-label={`نطق ${w.word}`} onClick={() => speech.play(w.word)}>🔊</button>
          {[["نسيت",0],["صعبة",1],["عرفتها",2]].map(([l,g]: any) =>
            <button key={g} onClick={async () => { try { await api.review(w.word, g); refresh(); } catch (e: any) { notify(e?.message ?? "المراجعة ما اتحفظتش، حاول تاني"); } }}>{l}</button>)}
          <button aria-label={`حذف ${w.word}`} onClick={async () => { try { await api.deleteWord(w.word); onDeleted?.(w.word); refresh(); } catch (e: any) { notify(e?.message ?? "الحذف ما كملش، حاول تاني"); } }}>🗑</button>
        </div>
        <small>المراجعة الجاية: {new Date(w.dueAt).toLocaleDateString("ar-EG")}</small>
      </div>)}</div>
  </main>;
}

