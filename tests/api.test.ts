import { describe, it, expect } from "vitest";
import request from "supertest";
import { createApp } from "../backend/src/app";
import { MemoryStore } from "../backend/src/store";
import { LESSONS } from "../shared/content";

const U1 = "11111111-1111-4111-8111-111111111111";
const U2 = "22222222-2222-4222-8222-222222222222";
const as = (r: request.Test, uid = U1) => r.set("x-anon-id", uid);
const app = createApp(new MemoryStore());
const lesson = LESSONS[0];
const goodSpeaking = lesson.speaking.map(s =>
  `I think ${s.targetWords[0] ?? "this"} is important in my daily life and I practise it every day.`);

describe("API", () => {
  it("health + lessons catalogue (48 lessons, 12 books)", async () => {
    expect((await request(app).get("/api/health")).body.ok).toBe(true);
    expect((await request(app).get("/api/lessons")).body.lessons).toHaveLength(48);
    expect((await request(app).get("/api/books")).body.books).toHaveLength(12);
  });

  it("C2: state requires a valid anon id", async () => {
    expect((await request(app).get("/api/state")).status).toBe(400);
    const bad = await request(app).get("/api/state").set("x-anon-id", "not-a-uuid");
    expect(bad.status).toBe(400);
    expect(bad.body.error.code).toBe("INVALID_ANON_ID");
  });

  it("C2: two anon ids have separate progress and vocab", async () => {
    await as(request(app).post("/api/vocab"), U1).send({ word: "habit", meaningAr: "عادة", level: "B1" });
    const done = await as(request(app).post(`/api/lessons/${lesson.id}/complete`), U1)
      .send({ mcqAnswers: lesson.mcqs.map(m => m.answer), speakingAnswers: goodSpeaking });
    expect(done.status).toBe(200);
    const s1 = (await as(request(app).get("/api/state"), U1)).body.state;
    const s2 = (await as(request(app).get("/api/state"), U2)).body.state;
    expect(s1.vocab).toHaveLength(1);
    expect(Object.keys(s1.completed)).toHaveLength(1);
    expect(s1.xp).toBeGreaterThan(0);
    expect(s2.vocab).toHaveLength(0);
    expect(Object.keys(s2.completed)).toHaveLength(0);
    expect(s2.xp).toBe(0);
  });

  it("vocab save/review/delete with validation", async () => {
    expect((await as(request(app).post("/api/vocab"), U2).send({ word: "  " })).status).toBe(400);
    const saved = await as(request(app).post("/api/vocab"), U2).send({ word: "routine", meaningAr: "روتين", level: "B1" });
    expect(saved.status).toBe(201); expect(saved.body.vocab).toHaveLength(1);
    const reviewed = await as(request(app).post("/api/vocab/review"), U2).send({ word: "routine", grade: 2 });
    expect(reviewed.body.word.intervalDays).toBeGreaterThan(1);
    expect((await as(request(app).post("/api/vocab/review"), U2).send({ word: "routine", grade: 9 })).status).toBe(400);
    expect((await as(request(app).delete("/api/vocab/routine"), U2)).body.vocab).toHaveLength(0);
  });

  it("C4: completion without answers is rejected, no XP, client score ignored", async () => {
    const before = (await as(request(app).get("/api/state"), U2)).body.state;
    const skip = await as(request(app).post(`/api/lessons/${lesson.id}/complete`), U2).send({ score: 100 });
    expect(skip.status).toBe(422);
    expect(skip.body.error.code).toBe("INCOMPLETE_LESSON");
    const partial = await as(request(app).post(`/api/lessons/${lesson.id}/complete`), U2)
      .send({ mcqAnswers: lesson.mcqs.map(m => m.answer), speakingAnswers: ["", "", ""] });
    expect(partial.status).toBe(422);
    const after = (await as(request(app).get("/api/state"), U2)).body.state;
    expect(after.xp).toBe(before.xp);
    expect(after.completed[lesson.id]).toBeUndefined();
  });

  it("C4: real answers produce a real server-computed score", async () => {
    const wrongMcq = lesson.mcqs.map(m => (m.answer + 1) % m.options.length);
    const r = await as(request(app).post(`/api/lessons/${lesson.id}/complete`), U2)
      .send({ score: 100, mcqAnswers: wrongMcq, speakingAnswers: goodSpeaking });
    expect(r.status).toBe(200);
    expect(r.body.mcqScore).toBe(0);
    expect(r.body.score).toBeLessThan(100);
    expect(r.body.xpEarned).toBeGreaterThan(0);
    expect((await as(request(app).post("/api/lessons/nope/complete"), U2)
      .send({ mcqAnswers: [], speakingAnswers: [] })).status).toBe(404);
  });

  it("H7: emoji-only and Arabic-only speaking answers are rejected helpfully", async () => {
    const emoji = await as(request(app).post("/api/evaluate")).send({ text: "😀😀😀" });
    expect(emoji.status).toBe(400);
    expect(emoji.body.error.message).toContain("بالإنجليزي");
    const arabic = await as(request(app).post("/api/evaluate")).send({ text: "أنا بحب أتعلم كل يوم" });
    expect(arabic.status).toBe(400);
    const mixed = await as(request(app).post("/api/evaluate")).send({ text: "I practise English every day because it is useful for my future" });
    expect(mixed.status).toBe(200);
  });

  it("evaluate + chat grounded in lesson + unified 404", async () => {
    const ev = await as(request(app).post("/api/evaluate")).send({ text: "I is happy today because I learn new words", targetWords: ["happy"] });
    expect(ev.body.result.corrected).toContain("I am");
    const chat = await as(request(app).post("/api/chat")).send({ text: "I like my routine and I wake up early", lessonId: lesson.id });
    expect(chat.body.reply).toContain(lesson.title);
    const badLesson = await as(request(app).post("/api/chat")).send({ text: "I like my routine and I wake up early", lessonId: "nope" });
    expect(badLesson.status).toBe(404);
    const nf = await request(app).get("/api/unknown");
    expect(nf.status).toBe(404); expect(nf.body.error.status).toBe(404); expect(nf.body.error.code).toBe("NOT_FOUND");
  });

  it("C1: translate works locally and degrades honestly", async () => {
    const known = await request(app).post("/api/translate").send({ word: lesson.vocab[0].word });
    expect(known.status).toBe(200);
    const unknown = await request(app).post("/api/translate").send({ word: "zzqqxx" });
    expect(unknown.body.found).toBe(false);
    expect(unknown.body.meaningAr).toContain("القاموس");
  });

  it("C1: translate also resolves words that only exist in the aggregated dictionary", async () => {
    // "corner" and "borrow" come from the situations bank and the core list,
    // not from the 52-word built-in map; tapping them in a lesson used to fail.
    for (const word of ["corner", "borrow"]) {
      const r = await request(app).post("/api/translate").send({ word });
      expect(r.status).toBe(200);
      expect(r.body.found).toBe(true);
      expect(r.body.meaningAr).toBeTruthy();
      expect(r.body.meaningAr).not.toContain("مش موجودة");
    }
    // The fallback message still appears for a word nothing knows.
    const nope = await request(app).post("/api/translate").send({ word: "zzqqxx" });
    expect(nope.body.found).toBe(false);
  });

  it("C1: prototype keys are not dictionary words", async () => {
    // Offline on purpose: the online dictionary answers real English words like
    // "constructor", so a networked app would make this test depend on the internet
    // rather than on the prototype guard it is meant to check.
    const offline = async () => {
      throw new Error("offline");
    };
    const local = createApp(new MemoryStore(), { fetchFn: offline as any });
    for (const word of ["constructor", "toString", "hasOwnProperty", "valueOf", "__proto__"]) {
      const r = await request(local).post("/api/translate").send({ word });
      expect(r.status).toBe(200);
      expect(r.body.found).toBe(false);
      // Offline here means the provider is unreachable, and an outage must be
      // reported as an outage — never as "this word does not exist".
      expect(r.body.lookupFailed).toBe(true);
      expect(r.body.meaningAr).toContain("مش متاح");
    }
  });

  it("C1: rate limiter returns 429 with retryAfter", async () => {
    const limited = createApp(new MemoryStore(), { rateLimit: { max: 2, windowMs: 60_000 } });
    const send = () => as(request(limited).post("/api/chat"))
      .send({ text: "I practise English every day at home", lessonId: lesson.id });
    expect((await send()).status).toBe(200);
    expect((await send()).status).toBe(200);
    const third = await send();
    expect(third.status).toBe(429);
    expect(third.body.error.code).toBe("RATE_LIMITED");
    expect(third.body.error.retryAfter).toBeGreaterThan(0);
  });
});
