import { describe, it, expect } from "vitest";
import { PlacementSession, scheduleReview, correctAnswer, validateText, validateEnglishAnswer, apiErrorMessage, shouldRetry, scoreLesson, speechTransition, bandEstimate, streak } from "../shared/logic";

describe("placement", () => {
  it("all-wrong finishes with A2 result, never dead-ends", () => {
    const s = new PlacementSession(); let q;
    while ((q = s.next())) s.answer(q, (q.answer + 1) % q.options.length);
    expect(s.asked).toBe(12); expect(s.result().level).toBe("A2");
  });
  it("all-correct finishes with C1 result", () => {
    const s = new PlacementSession(); let q;
    while ((q = s.next())) s.answer(q, q.answer);
    expect(s.asked).toBe(12); expect(s.result().level).toBe("C1");
  });
});
describe("spaced repetition", () => {
  it("forgotten word returns tomorrow, known word stretches", () => {
    const now = new Date("2026-12-22T00:00:00Z");
    expect(scheduleReview(10, 2.5, 0, now).intervalDays).toBe(1);
    expect(scheduleReview(10, 2.5, 2, now).intervalDays).toBe(25);
  });
});
describe("correction + validation", () => {
  it("fixes common errors and checks target words", () => {
    const r = correctAnswer("yesterday I go to school and he don't like it", ["school", "habit"]);
    expect(r.corrected).toContain("went"); expect(r.corrected).toContain("doesn't");
    expect(r.targetUsed).toContain("school"); expect(r.targetMissed).toContain("habit");
  });
  it("rejects empty/whitespace, caps long text, accepts mixed Arabic-English + emoji", () => {
    expect(validateText("   ").ok).toBe(false);
    expect(validateText("").ok).toBe(false);
    expect(validateText("x".repeat(5000), 2000).ok).toBe(false);
    expect(validateText("أنا أحب English 😀!").ok).toBe(true);
  });
  it("band estimate is capped for very short answers", () => {
    expect(bandEstimate("I like it.", 60)).toBeLessThanOrEqual(5.5);
  });
});
describe("speech state machine", () => {
  it("prevents overlapping play and invalid pause", () => {
    expect(speechTransition("playing", "PLAY")).toBe("playing");
    expect(speechTransition("idle", "PAUSE")).toBe("idle");
    expect(speechTransition("playing", "PAUSE")).toBe("paused");
    expect(speechTransition("paused", "RESUME")).toBe("playing");
    expect(speechTransition("playing", "STOP")).toBe("idle");
    expect(speechTransition("playing", "END")).toBe("completed");
  });
});
describe("streak", () => {
  it("counts consecutive days", () => {
    const today = new Date(); const k = (d: Date) => d.toISOString().slice(0, 10);
    const y = new Date(today); y.setDate(y.getDate() - 1);
    expect(streak({ [k(today)]: 1, [k(y)]: 2 }, today)).toBe(2);
  });
});

describe("honest errors + English validation + scoring (review fixes)", () => {
  it("maps errors honestly and never retries fatal 4xx", () => {
    expect(apiErrorMessage(0)).toContain("مفيش اتصال");
    expect(apiErrorMessage(429)).toContain("استنى");
    expect(apiErrorMessage(503)).toContain("السيرفر");
    expect(shouldRetry(400)).toBe(false);
    expect(shouldRetry(403)).toBe(false);
    expect(shouldRetry(429)).toBe(false);
    expect(shouldRetry(500)).toBe(true);
    expect(shouldRetry(0)).toBe(true);
  });
  it("rejects emoji-only / Arabic-only / too-short, accepts mixed with enough English", () => {
    expect(validateEnglishAnswer("😀😀").ok).toBe(false);
    expect(validateEnglishAnswer("أنا أحب التعلم").ok).toBe(false);
    expect(validateEnglishAnswer("yes").ok).toBe(false);
    expect(validateEnglishAnswer("I practise English every day لأنها مهمة").ok).toBe(true);
    expect(validateEnglishAnswer("x ".repeat(3000), 2000).ok).toBe(false);
  });
  it("scoreLesson weights comprehension 40% and speaking 60%", () => {
    expect(scoreLesson(2, 2, [10, 10, 10])).toEqual({ mcqScore: 100, speakingScore: 100, score: 100 });
    expect(scoreLesson(0, 2, [5, 5, 5]).score).toBe(30);
  });
});
