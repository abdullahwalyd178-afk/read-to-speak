export type Level = "A2" | "B1" | "B2" | "C1";
export interface VocabWord { word: string; meaningAr: string; example: string }
export interface Mcq { question: string; options: string[]; answer: number }
export interface Lesson {
  id: string; book: number; level: Level; title: string; topic: string;
  passage: string; vocab: VocabWord[]; grammarTitle: string; grammarAr: string; grammarExample: string;
  mcqs: Mcq[]; speaking: { prompt: string; targetWords: string[] }[]; authored: boolean;
}
export interface Book { n: number; level: Level; title: string; titleAr: string }
export interface SavedWord { word: string; meaningAr: string; example: string; level: Level; dueAt: string; intervalDays: number; ease: number; reviews: number }
export interface Settings { dailyGoal: number; audioRate: number; showArabic: boolean; dark: boolean; startLevel: Level }
export interface UserState {
  completed: Record<string, { score: number; at: string; mcqScore?: number; speakingScore?: number; attempts?: number }>;
  vocab: SavedWord[]; xp: number; activity: Record<string, number>;
  settings: Settings; errors: { text: string; correction: string; noteAr: string; at: string }[];
  chat: { lessonId: string; role: "user" | "partner"; text: string; at: string }[];
  attempts: { kind: string; refId: string; score: number; detail: string; text?: string; at: string }[];
}
export const defaultState = (): UserState => ({
  completed: {}, vocab: [], xp: 0, activity: {}, errors: [], chat: [], attempts: [],
  settings: { dailyGoal: 3, audioRate: 1, showArabic: true, dark: false, startLevel: "B1" },
});
