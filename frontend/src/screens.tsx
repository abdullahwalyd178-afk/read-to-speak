import { useEffect, useMemo, useRef, useState } from "react";
import { LESSONS } from "../../shared/content";
import { GRAMMAR_DRILLS, PHRASALS, IDIOMS, ACADEMIC, MINIMAL_PAIRS, WORD_STRESS, IELTS, WRITING_TASKS } from "../../shared/practice";
import { validateText, validateEnglishAnswer, streak } from "../../shared/logic";
import { SITUATIONS, generateSituation, DIALOGUES, lookupIdiom, CAM_OBJECTS, lookupObject } from "../../shared/mini";
import { searchDictionary, DICT_ENTRIES } from "../../shared/dictionary";
import { api } from "./api";
import { useRecognition } from "./speech";

export function Practice({ state, refresh, speech, notify, applySavedState }: any) {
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
    <Dictionary speech={speech} notify={notify} applySavedState={applySavedState} />
    <TinyLesson speech={speech} notify={notify} applySavedState={applySavedState} refresh={refresh} />
    <SlangHang speech={speech} notify={notify} refresh={refresh} />
    <WordCam speech={speech} notify={notify} applySavedState={applySavedState} />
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
        <button onClick={async () => { try { const d = await api.saveWord({ word: a.word, meaningAr: a.meaningAr, example: a.example, level: "C1" }); applySavedState?.(d, a.word); notify(`اتحفظت ${a.word} ✅`, "success"); } catch (e: any) { notify(e?.message ?? "الكلمة ما اتحفظتش، حاول تاني"); } }}>💾</button></div>)}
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

/* Tiny Lesson: situation-based mini-lesson from local authored banks. */
function TinyLesson({ speech, notify, applySavedState, refresh }: any) {
  const [query, setQuery] = useState("");
  const [sit, setSit] = useState<any>(null);
  const [answer, setAnswer] = useState("");
  const [fb, setFb] = useState<any>(null);
  const start = (q: string) => { setSit(generateSituation(q)); setAnswer(""); setFb(null); };
  const save = async (v: any) => {
    try { const d = await api.saveWord({ ...v, level: "B1" }); applySavedState?.(d, v.word); notify(`اتحفظت ${v.word} ✅`, "success"); }
    catch (e: any) { notify(e?.message ?? "الكلمة ما اتحفظتش، حاول تاني"); }
  };
  return <section className="card"><h3>⚡ درس صغير — مواقف حقيقية</h3>
    <p>اختار موقف أو اكتب موقفك، وهنجهزلك كلمات وعبارات وتدريب كلام عليه.</p>
    <div className="controls">
      {SITUATIONS.map(x => <button key={x.id} onClick={() => start(x.id)}>{x.titleAr}</button>)}
    </div>
    <div className="controls">
      <input dir="auto" aria-label="اكتب موقفك" value={query} maxLength={120}
        onChange={e => setQuery(e.target.value)} placeholder="مثال: عند الحلاق، في السوق…" />
      <button className="primary" onClick={() => query.trim() && start(query)}>اعمل درس صغير</button>
    </div>
    {sit && <div>
      <h4>{sit.titleAr} · <span dir="ltr">{sit.titleEn}</span></h4>
      <div className="grid">{sit.vocab.map((v: any) =>
        <div key={v.word} className="vocab-card static"><b dir="ltr">{v.word}</b><span>{v.meaningAr}</span>
          <small dir="ltr">{v.example}</small>
          <div className="controls"><button aria-label={`نطق ${v.word}`} onClick={() => speech.play(v.word)}>🔊</button>
          <button onClick={() => save(v)}>💾 احفظها</button></div></div>)}</div>
      <h4>عبارات جاهزة</h4>
      {sit.phrases.map((ph: any, i: number) =>
        <p key={i}><span dir="ltr" className="en">{ph.en}</span> — {ph.ar}
          <button aria-label="نطق العبارة" onClick={() => speech.play(ph.en)}>🔊</button></p>)}
      <p>💡 {sit.grammarAr}</p>
      <h4>🎤 دورك تتكلم</h4>
      <p dir="ltr" className="en">{sit.prompt}</p>
      <p>كلمات مستهدفة: {sit.targetWords.map((w: string) => <code key={w} dir="ltr">{w}</code>)}</p>
      <textarea dir="auto" aria-label="إجابة الموقف" value={answer} maxLength={2000} rows={3}
        onChange={e => { setAnswer(e.target.value); setFb(null); }} placeholder="اكتب أو اتكلم بالإنجليزي…" />
      <button className="primary" onClick={async () => {
        const v = validateEnglishAnswer(answer); if (!v.ok) return notify(v.error!);
        try { const d = await api.evaluate({ text: v.value, targetWords: sit.targetWords, kind: "speaking", refId: `tiny-${sit.id}` });
          setFb(d.result); refresh(); notify("خلصت الدرس الصغير 🎉", "success"); }
        catch (e: any) { notify(e?.message ?? "التقييم ما كملش، حاول تاني"); }
      }}>قيّم إجابتي</button>
      {fb && <div className="feedback" aria-live="polite"><p>النتيجة: <b>{fb.score}/10</b></p>
        <p dir="ltr" className="en">{fb.corrected}</p>
        {fb.notesAr.map((n: string, i: number) => <p key={i}>💡 {n}</p>)}</div>}
    </div>}
  </section>;
}

/* Slang Hang: authored dialogues, tap an underlined idiom for its meaning. */
function SlangHang({ speech, notify, refresh }: any) {
  const [idx, setIdx] = useState(0);
  const [picked, setPicked] = useState<any>(null);
  const [answer, setAnswer] = useState("");
  const [fb, setFb] = useState<any>(null);
  const dlg = DIALOGUES[idx % DIALOGUES.length];
  const renderLine = (text: string) => {
    const parts: any[] = []; let rest = text; let key = 0;
    while (rest) {
      const hit = dlg.idioms
        .map(i => ({ i, at: rest.toLowerCase().indexOf(i.phrase.toLowerCase()) }))
        .filter(x => x.at >= 0).sort((a, b) => a.at - b.at)[0];
      if (!hit) { parts.push(<span key={key++}>{rest}</span>); break; }
      if (hit.at > 0) parts.push(<span key={key++}>{rest.slice(0, hit.at)}</span>);
      const phrase = rest.slice(hit.at, hit.at + hit.i.phrase.length);
      parts.push(<button key={key++} className="idiom" onClick={() => setPicked(lookupIdiom(dlg, hit.i.phrase))}>{phrase}</button>);
      rest = rest.slice(hit.at + hit.i.phrase.length);
    }
    return parts;
  };
  return <section className="card"><h3>💬 حكي دارج — حوارات حقيقية</h3>
    <div className="controls">
      {DIALOGUES.map((d, i) => <button key={d.id} aria-pressed={i === idx} className={i === idx ? "active" : ""}
        onClick={() => { setIdx(i); setPicked(null); setFb(null); setAnswer(""); }}>{d.titleAr} ({d.level})</button>)}
    </div>
    {dlg.lines.map((l, i) =>
      <p key={i} dir="ltr" className="en"><b>{l.speaker}:</b> {renderLine(l.text)}
        <button aria-label="نطق السطر" onClick={() => speech.play(l.text)}>🔊</button></p>)}
    <p><small>دوس على أي عبارة تحتها خط عشان تعرف معناها بالعربي.</small></p>
    {picked && <p className="feedback" aria-live="polite"><b dir="ltr">{picked.phrase}</b> — {picked.meaningAr}</p>}
    <p>❓ <span dir="ltr" className="en">{dlg.question}</span></p>
    <p dir="ltr" className="en">{dlg.prompt}</p>
    <textarea dir="auto" aria-label="إجابة الحوار" value={answer} maxLength={2000} rows={3}
      onChange={e => { setAnswer(e.target.value); setFb(null); }} placeholder="رد بالإنجليزي…" />
    <button className="primary" onClick={async () => {
      const v = validateEnglishAnswer(answer); if (!v.ok) return notify(v.error!);
      try { const d = await api.evaluate({ text: v.value, targetWords: dlg.targetWords, kind: "speaking", refId: dlg.id });
        setFb(d.result); refresh(); }
      catch (e: any) { notify(e?.message ?? "التقييم ما كملش، حاول تاني"); }
    }}>قيّم ردي</button>
    {fb && <div className="feedback" aria-live="polite"><p>النتيجة: <b>{fb.score}/10</b></p>
      <p dir="ltr" className="en">{fb.corrected}</p></div>}
  </section>;
}

/* Word Cam: photo preview + honest manual object lookup (no fake vision). */
function WordCam({ speech, notify, applySavedState }: any) {
  const [photo, setPhoto] = useState<string>("");
  const [name, setName] = useState("");
  const [found, setFound] = useState<any>(null);
  const [missed, setMissed] = useState(false);
  const look = (n: string) => { const o = lookupObject(n); setFound(o); setMissed(!o && Boolean(n.trim())); };
  return <section className="card"><h3>📷 كاميرا الكلمات</h3>
    <p>صوّر أو ارفع صورة، وبعدين اختار الحاجة اللي شايفها أو اكتب اسمها بالإنجليزي وهنعلمك الكلمة.</p>
    <p><small>ملحوظة صريحة: التعرف التلقائي على الحاجات في الصورة محتاج نموذج رؤية (vision model) مش متوصل هنا، فمش هنمثل إنه شغال — الاختيار يدوي منك.</small></p>
    <input type="file" accept="image/*" capture="environment" aria-label="صوّر أو ارفع صورة"
      onChange={e => { const f = e.target.files?.[0]; if (f) setPhoto(URL.createObjectURL(f)); }} />
    {photo && <img src={photo} alt="الصورة اللي رفعتها" style={{ maxWidth: "100%", borderRadius: 14, marginTop: 8 }} />}
    <div className="controls">
      {CAM_OBJECTS.map(o => <button key={o.word} dir="ltr" onClick={() => { setName(o.word); look(o.word); }}>{o.word}</button>)}
    </div>
    <div className="controls">
      <input dir="ltr" aria-label="اسم الحاجة بالإنجليزي" value={name} maxLength={40}
        onChange={e => setName(e.target.value)} placeholder="Type the object name…" />
      <button className="primary" onClick={() => look(name)}>هات الكلمة</button>
    </div>
    {missed && <p role="alert">الحاجة دي مش في بنك الكلمات المحلي لسه — جرّب اسم تاني أو اختار من اللي فوق.</p>}
    {found && <div className="feedback" aria-live="polite">
      <p><b dir="ltr">{found.word}</b> — {found.meaningAr}</p>
      <p dir="ltr" className="en">{found.example}</p>
      <div className="controls">
        <button aria-label={`نطق ${found.word}`} onClick={() => speech.play(found.word)}>🔊 نطق</button>
        <button className="primary" onClick={async () => {
          try { const d = await api.saveWord({ word: found.word, meaningAr: found.meaningAr, example: found.example, level: "A2" });
            applySavedState?.(d, found.word); notify(`اتحفظت ${found.word} ✅ هتلاقيها في «كلماتي»`, "success"); }
          catch (e: any) { notify(e?.message ?? "الكلمة ما اتحفظتش، حاول تاني"); }
        }}>💾 احفظها للمراجعة</button>
      </div></div>}
  </section>;
}

/* قاموس لغة: online dictionary via our Worker proxy (dictionaryapi.dev +
   translation fallback), local banks as labeled offline fallback. */
function Dictionary({ speech, notify, applySavedState }: any) {
  const [q, setQ] = useState("");
  const [online, setOnline] = useState<any>(null);
  const [local, setLocal] = useState<any>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [recent, setRecent] = useState<string[]>(() => {
    try { return JSON.parse(localStorage.getItem("dict-recent") ?? "[]"); } catch { return []; }
  });
  const search = async (term: string) => {
    const t = term.trim(); if (!t) return;
    setQ(t); setOnline(null); setError(""); setLoading(true);
    setLocal(searchDictionary(t));
    const next = [t, ...recent.filter(r => r !== t)].slice(0, 8);
    setRecent(next);
    try { localStorage.setItem("dict-recent", JSON.stringify(next)); } catch { /* private mode */ }
    try {
      const d = await api.dictionary(t);
      setOnline(d.entry);
    } catch (e: any) {
      setError(e?.code === "DICT_NOT_FOUND"
        ? "الكلمة مش موجودة في القاموس الأونلاين — شوف النتائج المحلية أو الاقتراحات تحت."
        : "القاموس الأونلاين مش متاح دلوقتي (نت أو خدمة) — دي النتائج المحلية الاحتياطية.");
    }
    setLoading(false);
  };
  const save = async (word: string, meaningAr: string, example: string, level?: string) => {
    try { const d = await api.saveWord({ word, meaningAr: meaningAr || word, example, level: level ?? "B1" });
      applySavedState?.(d, word); notify(`اتحفظت ${word} ✅ هتلاقيها في «كلماتي»`, "success"); }
    catch (err: any) { notify(err?.message ?? "الكلمة ما اتحفظتش، حاول تاني"); }
  };
  const localRow = (e: any) =>
    <div key={e.word} className="vocab-card static">
      <b dir="ltr">{e.word}</b><span>{e.meaningAr}</span>
      {e.example && <small dir="ltr">{e.example}</small>}
      <small>{e.level ? `${e.level} · ` : ""}{e.source} · محلي</small>
      <div className="controls">
        <button aria-label={`نطق ${e.word}`} onClick={() => speech.play(e.word)}>🔊</button>
        <button onClick={() => save(e.word, e.meaningAr, e.example, e.level)}>💾 احفظها</button>
      </div></div>;
  return <section className="card"><h3>📖 قاموس لغة</h3>
    <p>ابحث بكلمة إنجليزية أو بمعنى عربي. البحث الأساسي أونلاين (قاموس إنجليزي كامل نسبيًا عبر dictionaryapi.dev + ترجمة عربي)، ولو النت وقع عندك {DICT_ENTRIES.length} كلمة محلية احتياطية.</p>
    <div className="controls">
      <input dir="auto" aria-label="ابحث في القاموس" value={q} maxLength={60}
        onChange={e => setQ(e.target.value)} onKeyDown={e => e.key === "Enter" && search(q)}
        placeholder="مثال: journey أو رحلة…" />
      <button className="primary" onClick={() => search(q)} disabled={loading}>{loading ? "جارٍ البحث…" : "ابحث"}</button>
    </div>
    {recent.length > 0 && <div className="controls"><small>بحثت قبل كده:</small>
      {recent.map(r => <button key={r} onClick={() => search(r)}>{r}</button>)}</div>}
    {error && <p role="alert" className="banner error">{error}
      <button onClick={() => search(q)}>إعادة المحاولة</button></p>}
    {online && <div className="feedback" aria-live="polite">
      <p><b dir="ltr">{online.word}</b>{online.phonetic && <> · <span dir="ltr">{online.phonetic}</span></>}
        {online.meaningAr && <> — {online.meaningAr}</>} <small>(أونلاين)</small></p>
      {online.meanings.map((m: any, i: number) => <div key={i}>
        <p><i dir="ltr">{m.partOfSpeech}</i></p>
        {m.definitions.map((d: any, j: number) => <div key={j}>
          <p dir="ltr" className="en">{d.definition}</p>
          {d.example && <p dir="ltr" className="en"><small>“{d.example}”</small></p>}
          {(d.synonyms?.length > 0 || m.synonyms?.length > 0) &&
            <p dir="ltr"><small>Synonyms: {[...(m.synonyms ?? []), ...(d.synonyms ?? [])].slice(0, 6).join(", ")}</small></p>}
          {(d.antonyms?.length > 0 || m.antonyms?.length > 0) &&
            <p dir="ltr"><small>Antonyms: {[...(m.antonyms ?? []), ...(d.antonyms ?? [])].slice(0, 6).join(", ")}</small></p>}
        </div>)}
      </div>)}
      <div className="controls">
        {online.audio
          ? <button aria-label={`نطق ${online.word}`} onClick={() => new Audio(online.audio).play()}>🔊 نطق أصلي</button>
          : <button aria-label={`نطق ${online.word}`} onClick={() => speech.play(online.word)}>🔊 نطق</button>}
        <button className="primary" onClick={() => save(online.word, online.meaningAr ?? "",
          online.meanings[0]?.definitions[0]?.example ?? online.meanings[0]?.definitions[0]?.definition ?? "")}>💾 احفظها للمراجعة</button>
      </div></div>}
    {local && local.results.length > 0 && <>
      <h4>نتائج محلية</h4>
      <div className="grid">{local.results.map(localRow)}</div></>}
    {local && local.results.length === 0 && !online && !loading && <div aria-live="polite">
      <p>مفيش نتيجة محلية كمان للكلمة دي.</p>
      {local.suggestions.length > 0 && <>
        <p>قصدك واحدة من دول؟</p>
        <div className="grid">{local.suggestions.map(localRow)}</div></>}
    </div>}
  </section>;
}
