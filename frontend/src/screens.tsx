import { useEffect, useMemo, useRef, useState } from "react";
import { LESSONS } from "../../shared/content";
import { GRAMMAR_DRILLS, PHRASALS, IDIOMS, ACADEMIC, MINIMAL_PAIRS, WORD_STRESS, IELTS, WRITING_TASKS } from "../../shared/practice";
import { validateText, validateEnglishAnswer, streak } from "../../shared/logic";
import { api } from "./api";
import { useRecognition } from "./speech";

export function Practice({ state, refresh, speech, notify }: any) {
  const [drill, setDrill] = useState(0); const [picked, setPicked] = useState<number | null>(null);
  const [ieltsPart, setIeltsPart] = useState<1|2|3>(1); const [ieltsText, setIeltsText] = useState("");
  const [ieltsResult, setIeltsResult] = useState<any>(null); const [timer, setTimer] = useState(0);
  const [writing, setWriting] = useState(0); const [writingText, setWritingText] = useState(""); const [writingFb, setWritingFb] = useState<any>(null);
  const [dict, setDict] = useState(""); const [dictFb, setDictFb] = useState("");
  const [dictIdx, setDictIdx] = useState(12);
  const sentence = LESSONS[dictIdx % LESSONS.length].passage.split(". ")[0] + ".";
  const nextSentence = () => { // random other lesson's first sentence
    let n = dictIdx; while (n === dictIdx) n = Math.floor(Math.random() * LESSONS.length);
    setDictIdx(n); setDict(""); setDictFb("");
  };
  const [ieltsQ, setIeltsQ] = useState(0);
  const ieltsQuestions = IELTS[`part${ieltsPart}` as const];
  const timerStartedAt = useRef<number | null>(null);
  const timerTotal = useRef(0);
  const startTimer = () => {
    timerTotal.current = ieltsPart === 2 ? 120 : 60;
    timerStartedAt.current = Date.now();
    setTimer(timerTotal.current);
  };
  /** Actual seconds spent answering (timer elapsed), else the part's nominal duration. */
  const elapsedSeconds = () => timerStartedAt.current
    ? Math.max(1, Math.min(timerTotal.current, Math.round((Date.now() - timerStartedAt.current) / 1000)))
    : (ieltsPart === 2 ? 120 : 60);
  const ieltsRec = useRecognition(
    t => setIeltsText(prev => (prev ? `${prev} ${t}` : t)),
    msg => notify(msg), 0, { continuous: true },
  );
  const d = GRAMMAR_DRILLS[drill % GRAMMAR_DRILLS.length];
  useEffect(() => { if (!timer) return; const t = setInterval(() => setTimer(s => Math.max(0, s - 1)), 1000); return () => clearInterval(t); }, [timer > 0]);
  return <main><h2>🏋️ مركز التدريب</h2>
    <section className="card"><h3>✏️ تدريب قواعد ({drill + 1}/32)</h3>
      <p dir="ltr" className="en">{d.question}</p>
      <div className="options">{d.options.map((o, i) =>
        <button key={i} dir="ltr" className={picked === i ? (i === d.answer ? "right" : "wrong") : ""}
          onClick={() => setPicked(i)}>{o}</button>)}</div>
      {picked !== null && <p aria-live="polite">{picked === d.answer ? "✅ صح!" : "❌ غلط"} — {d.explainAr}</p>}
      <button onClick={() => { setDrill(drill + 1); setPicked(null); }}>السؤال الجاي ←</button></section>
    <section className="card"><h3>🎧 إملاء استماع</h3>
      <div className="controls"><button onClick={() => speech.play(sentence)}>▶ اسمع الجملة</button>
      <button onClick={nextSentence}>🔀 جملة أخرى</button></div>
      <textarea dir="ltr" aria-label="اكتب اللي سمعته" value={dict} onChange={e => setDict(e.target.value)} rows={2} placeholder="Type what you hear…" />
      <button className="primary" onClick={() => {
        const a = sentence.toLowerCase().replace(/[^a-z ]/g, "").split(/\s+/);
        const b = dict.toLowerCase().replace(/[^a-z ]/g, "").split(/\s+/);
        const ok = a.filter((w, i) => b[i] === w).length;
        setDictFb(`الدقة ${Math.round(ok / a.length * 100)}% — الجملة: ${sentence}`);
      }}>صحّح</button>
      {dictFb && <p aria-live="polite">{dictFb}</p>}</section>
    <section className="card"><h3>🔗 عبارات وتركيبات</h3><div className="grid">
      {[...PHRASALS, ...IDIOMS].map(p => <div key={p.id} className="vocab-card static">
        <b dir="ltr">{p.phrase}</b><span>{p.meaningAr}</span><small dir="ltr">{p.example}</small>
        <button aria-label={`نطق ${p.phrase}`} onClick={() => speech.play(p.phrase)}>🔊</button></div>)}
    </div></section>
    <section className="card"><h3>🎓 مفردات أكاديمية</h3><div className="grid">
      {ACADEMIC.map(a => <div key={a.id} className="vocab-card static"><b dir="ltr">{a.word}</b><span>{a.meaningAr}</span>
        <button onClick={async () => { try { await api.saveWord({ word: a.word, meaningAr: a.meaningAr, example: a.example, level: "C1" }); notify(`اتحفظت ${a.word}`); refresh(); } catch (e: any) { notify(e?.message ?? "الكلمة ما اتحفظتش، حاول تاني"); } }}>💾</button></div>)}
    </div></section>
    <section className="card"><h3>🗣️ نطق: أصوات متشابهة ونبر كلمات</h3>
      {MINIMAL_PAIRS.map(m => <p key={m.id}><button dir="ltr" onClick={() => speech.play(m.a)}>🔊 {m.a}</button>
        <button dir="ltr" onClick={() => speech.play(m.b)}>🔊 {m.b}</button> {m.noteAr}</p>)}
      {WORD_STRESS.map(s => <p key={s.id} dir="ltr">{s.a} → {s.b}</p>)}</section>
    <section className="card"><h3>🎤 محاكاة IELTS Speaking</h3>
      <div className="controls">{([1,2,3] as const).map(p =>
        <button key={p} aria-pressed={ieltsPart === p} className={ieltsPart === p ? "active" : ""} onClick={() => { setIeltsPart(p); setIeltsQ(0); setIeltsResult(null); timerStartedAt.current = null; setTimer(0); }}>Part {p}</button>)}
        <button onClick={startTimer}>⏱ مؤقّت {timer ? `(${timer}ث)` : ""}</button></div>
      <p dir="ltr" className="en">{ieltsQuestions[ieltsQ % ieltsQuestions.length]}</p>
      <div className="controls">
        <button onClick={() => { setIeltsQ(q => (q - 1 + ieltsQuestions.length) % ieltsQuestions.length); setIeltsResult(null); }}>← السؤال اللي قبله</button>
        <span>سؤال {(ieltsQ % ieltsQuestions.length) + 1} من {ieltsQuestions.length}</span>
        <button onClick={() => { setIeltsQ(q => (q + 1) % ieltsQuestions.length); setIeltsResult(null); }}>السؤال الجاي →</button>
        {ieltsRec.supported && (ieltsRec.listening
          ? <button onClick={ieltsRec.stop}>⏹ وقّف التسجيل</button>
          : <button onClick={() => ieltsRec.start(0, { continuous: true })}>🎙 سجّل إجابتك</button>)}
      </div>
      <textarea dir="auto" aria-label="إجابة IELTS" value={ieltsText} onChange={e => { setIeltsText(e.target.value); setIeltsResult(null); }} rows={4} placeholder="اتكلم أو اكتب إجابتك…" />
      <button className="primary" onClick={async () => {
        const v = validateEnglishAnswer(ieltsText, 5000); if (!v.ok) return notify(v.error!);
        try { setIeltsResult(await api.ielts({ text: v.value, seconds: elapsedSeconds() })); refresh(); }
        catch (e: any) { notify(e?.message ?? "تقدير الباند ما كملش، حاول تاني"); }
      }}>تقدير الباند التدريبي</button>
      {ieltsResult && <p aria-live="polite">باند تقديري للتدريب فقط (مش تقييم IELTS رسمي): <b>{ieltsResult.bandEstimate}</b></p>}
    </section>
    <section className="card"><h3>📝 مهام كتابة</h3>
      <p dir="ltr" className="en">{WRITING_TASKS[writing].prompt}</p>
      <p>البنية: {WRITING_TASKS[writing].structure.join(" ← ")} · حد أدنى {WRITING_TASKS[writing].minWords} كلمة</p>
      <textarea dir="auto" aria-label="نص الكتابة" value={writingText} onChange={e => { setWritingText(e.target.value); setWritingFb(null); }} rows={5} />
      <div className="controls">
        <button className="primary" onClick={async () => {
          const v = validateEnglishAnswer(writingText, 5000); if (!v.ok) return notify(v.error!);
          try {
            const d2 = await api.evaluate({ text: v.value, kind: "writing", refId: WRITING_TASKS[writing].id });
            setWritingFb(d2.result); refresh();
          } catch (e: any) { notify(e?.message ?? "تصحيح الكتابة ما كملش، حاول تاني"); }
        }}>صحّح كتابتي</button>
        <button onClick={() => { setWriting((writing + 1) % WRITING_TASKS.length); setWritingFb(null); }}>مهمة تانية</button></div>
      {writingFb && <div aria-live="polite"><p>النتيجة {writingFb.score}/10</p>
        <p dir="ltr" className="en">{writingFb.corrected}</p>
        {writingFb.notesAr.map((n: string, i: number) => <p key={i}>💡 {n}</p>)}</div>}
    </section>
    <section className="card"><h3>📓 دفتر الأخطاء</h3>
      {!state.errors.length && <p>لسه مفيش أخطاء مسجلة — أخطاءك في الكلام والكتابة هتتجمع هنا تلقائيًا.</p>}
      {state.errors.slice(-10).reverse().map((e: any, i: number) =>
        <p key={i}><s dir="ltr">{e.text}</s> ← <b dir="ltr">{e.correction}</b><br /><small>{e.noteAr}</small></p>)}
    </section>
  </main>;
}

export function Stats({ state, ach }: any) {
  const days = useMemo(() => Array.from({ length: 14 }, (_, i) => {
    const d = new Date(); d.setDate(d.getDate() - (13 - i));
    const k = d.toISOString().slice(0, 10);
    return { k, v: state.activity[k] ?? 0 };
  }), [state]);
  const max = Math.max(1, ...days.map(d => d.v));
  const speaking = state.attempts.filter((a: any) => a.kind === "speaking");
  const avg = speaking.length ? (speaking.reduce((s: number, a: any) => s + a.score, 0) / speaking.length).toFixed(1) : "—";
  return <main><h2>📊 إحصائياتك</h2>
    <section className="card"><h3>نشاط آخر 14 يوم</h3>
      <div className="chart" role="img" aria-label="رسم نشاط آخر 14 يوم">
        {days.map(d => <div key={d.k} className="bar" title={`${d.k}: ${d.v}`}
          style={{ height: `${Math.max(4, d.v / max * 100)}%` }} />)}</div>
      <p>XP: {state.xp} · سلسلة: {streak(state.activity)} يوم · متوسط الكلام: {avg}/10 · كلمات: {state.vocab.length}</p></section>
    <section className="card"><h3>🏆 الإنجازات</h3><div className="grid">
      {ach.map((a: any) => <div key={a.id} className={`vocab-card static ${a.unlocked ? "" : "locked"}`}>
        {a.unlocked ? "🏆" : "🔒"} {a.titleAr}</div>)}</div></section>
    <section className="card"><h3>🗂️ سجل محاولاتك</h3>
      {!state.attempts.length && <p>لسه مفيش محاولات — قيّم إجابة كلام أو كتابة وهتظهر هنا بنصها وتصحيحها.</p>}
      {state.attempts.slice(-10).reverse().map((a: any, i: number) =>
        <div key={i} className="attempt"><p><b>{a.kind === "writing" ? "كتابة" : "كلام"}</b> · {a.score}/10 · {new Date(a.at).toLocaleDateString("ar-EG")}</p>
        {a.text && <p dir="auto">كتبت: {a.text}</p>}
        <p dir="ltr" className="en">التصحيح: {a.detail}</p></div>)}
    </section>
    <section className="card"><h3>تقدم المستويات</h3>
      {["A2","B1","B2","C1"].map(l => { const ls = LESSONS.filter(x => x.level === l);
        const d = ls.filter(x => state.completed[x.id]).length;
        return <p key={l}>{l}: {d}/{ls.length} <progress value={d} max={ls.length} aria-label={`تقدم ${l}`} /></p>; })}
    </section></main>;
}

export function Settings({ state, refresh, notify }: any) {
  const s = state.settings;
  const set = async (b: any) => { try { await api.settings(b); refresh(); } catch (e: any) { notify?.(e?.message ?? "الإعداد ما اتحفظش، حاول تاني"); } };
  return <main><h2>⚙️ الإعدادات</h2><section className="card form">
    <label>الهدف اليومي (أنشطة)
      <input type="number" min={1} max={20} value={s.dailyGoal}
        onChange={e => set({ dailyGoal: Number(e.target.value) })} /></label>
    <label>سرعة الصوت: {s.audioRate}x
      <input type="range" min={0.5} max={1.5} step={0.1} value={s.audioRate}
        onChange={e => set({ audioRate: Number(e.target.value) })} /></label>
    <label><input type="checkbox" checked={s.showArabic}
      onChange={e => set({ showArabic: e.target.checked })} /> إظهار المعاني العربية</label>
    <label><input type="checkbox" checked={s.dark}
      onChange={e => set({ dark: e.target.checked })} /> الوضع الليلي</label>
    <label>مستوى البداية
      <select value={s.startLevel} onChange={e => set({ startLevel: e.target.value })}>
        {["A2","B1","B2","C1"].map(l => <option key={l}>{l}</option>)}</select></label>
    <p><small>ملحوظة: التذكيرات اليومية مش متاحة من موقع ويب من غير إشعارات متصفح مفعّلة.</small></p>
  </section></main>;
}
