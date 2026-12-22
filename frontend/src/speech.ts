import { useEffect, useRef, useState } from "react";
import { speechTransition, type SpeechStatus } from "../../shared/logic";

/**
 * Single-session TTS controller: state machine, no overlapping speech,
 * cleanup on unmount. Word highlighting uses boundary events when the
 * browser fires them, otherwise an approximate timer (labelled in UI).
 * Seek/restart re-speak from a word offset (TTS has no audio file to scrub).
 */
export function useSpeech(rate = 1) {
  const [status, setStatus] = useState<SpeechStatus>("idle");
  const [wordIndex, setWordIndex] = useState(-1); // char index in current text
  const [progress, setProgress] = useState(0); // 0..1 approximate
  const [noEnglishVoice, setNoEnglishVoice] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  const boundarySeen = useRef(false);
  const current = useRef<{ text: string; words: { w: string; s: number }[] }>({ text: "", words: [] });
  const rateRef = useRef(rate); rateRef.current = rate;

  const dispatch = (e: Parameters<typeof speechTransition>[1]) =>
    setStatus(s => speechTransition(s, e));

  useEffect(() => () => { window.speechSynthesis?.cancel(); window.clearInterval(timer.current); }, []);

  const englishVoice = () => {
    const voices = window.speechSynthesis?.getVoices() ?? [];
    const en = voices.filter(v => v.lang.toLowerCase().startsWith("en"));
    setNoEnglishVoice(voices.length > 0 && en.length === 0);
    return en[0];
  };

  const speakFrom = (text: string, startWord = 0) => {
    if (!("speechSynthesis" in window)) { dispatch("ERROR"); return; }
    window.speechSynthesis.cancel(); // guarantee single session
    window.clearInterval(timer.current);
    const words: { w: string; s: number }[] = [];
    let pos = 0;
    for (const w of text.split(/\s+/)) { words.push({ w, s: pos }); pos += w.length + 1; }
    current.current = { text, words };
    const offset = words[startWord]?.s ?? 0;
    const u = new SpeechSynthesisUtterance(text.slice(offset));
    u.lang = /[\u0600-\u06FF]/.test(text) && startWord === 0 && text.trim().split(/\s+/).length < 4 ? "ar-EG" : "en-US";
    u.rate = rateRef.current; // H6: word TTS synced to the speed setting
    const voice = englishVoice(); if (voice && u.lang === "en-US") u.voice = voice;
    boundarySeen.current = false;
    u.onboundary = ev => {
      if (ev.name === "word") { boundarySeen.current = true; setWordIndex(offset + ev.charIndex); }
    };
    u.onend = () => { dispatch("END"); setWordIndex(-1); setProgress(1); window.clearInterval(timer.current); };
    u.onerror = () => { dispatch("ERROR"); window.clearInterval(timer.current); };
    dispatch("PLAY");
    setWordIndex(offset);
    // Approximate highlighting fallback (~2.6 words/sec at rate 1).
    let i = startWord;
    timer.current = window.setInterval(() => {
      if (boundarySeen.current) return;
      i = Math.min(words.length - 1, i + 1);
      setWordIndex(words[i]?.s ?? -1);
      setProgress(words.length ? (i + 1) / words.length : 0);
    }, Math.max(120, 385 / rateRef.current));
    setProgress(words.length ? startWord / words.length : 0);
    window.speechSynthesis.speak(u);
  };

  const play = (text: string) => speakFrom(text, 0);
  const restart = () => { if (current.current.text) speakFrom(current.current.text, 0); };
  /** Seek to a fraction of the current text (approximate, word-level). */
  const seek = (fraction: number) => {
    const { text, words } = current.current;
    if (!text || !words.length) return;
    speakFrom(text, Math.min(words.length - 1, Math.max(0, Math.floor(fraction * words.length))));
  };
  const pause = () => { window.speechSynthesis?.pause(); dispatch("PAUSE"); };
  const resume = () => { window.speechSynthesis?.resume(); dispatch("RESUME"); };
  const stop = () => {
    window.speechSynthesis?.cancel(); dispatch("STOP");
    setWordIndex(-1); setProgress(0); window.clearInterval(timer.current);
  };
  return { status, wordIndex, progress, noEnglishVoice, play, restart, seek, pause, resume, stop };
}

export function useRecognition(onText: (t: string) => void, onError?: (msg: string) => void) {
  const [listening, setListening] = useState(false);
  const supported = typeof window !== "undefined" && ("SpeechRecognition" in window || "webkitSpeechRecognition" in window);
  const start = () => {
    if (!supported) { onError?.("المتصفح ده مش بيدعم التسجيل الصوتي — اكتب إجابتك."); return; }
    const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    const rec = new SR(); rec.lang = "en-US"; rec.interimResults = false;
    rec.onresult = (e: any) => onText(e.results[0][0].transcript);
    rec.onend = () => setListening(false);
    rec.onerror = (e: any) => {
      setListening(false);
      onError?.(e?.error === "not-allowed"
        ? "المتصفح منع استخدام المايك. اسمح بالمايك من إعدادات المتصفح، أو اكتب إجابتك."
        : "التسجيل ما كملش — جرّب تاني أو اكتب إجابتك.");
    };
    setListening(true); rec.start();
  };
  return { listening, supported, start };
}
