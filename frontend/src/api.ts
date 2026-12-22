import { apiErrorMessage, shouldRetry } from "../../shared/logic";

/** C2: stable anonymous device ID, generated once and kept in localStorage. */
export function anonId(): string {
  const KEY = "fluency-anon-id";
  let id = localStorage.getItem(KEY);
  if (!id) {
    id = crypto.randomUUID?.() ?? "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, c => {
      const r = (Math.random() * 16) | 0;
      return (c === "x" ? r : (r & 0x3) | 0x8).toString(16);
    });
    try { localStorage.setItem(KEY, id); } catch { /* private mode / quota: id lives for this session */ }
  }
  return id;
}

/** C3: typed API error with honest Arabic message mapped by status/code. */
export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public retryAfter?: number) {
    super(message);
  }
}

/** Merge caller headers WITHOUT letting them override Content-Type / x-anon-id. */
export function buildHeaders(initHeaders?: HeadersInit, id: string = anonId()): Headers {
  const headers = new Headers(initHeaders);
  headers.set("Content-Type", "application/json");
  headers.set("x-anon-id", id);
  return headers;
}

async function call<T>(path: string, init?: RequestInit, attempt = 0): Promise<T> {
  let r: Response;
  try {
    r = await fetch(path, { ...init, headers: buildHeaders(init?.headers) });
  } catch {
    // Network loss (status 0): retry GETs once, never blind-retry writes.
    if (attempt === 0 && (!init?.method || init.method === "GET") && shouldRetry(0))
      return call<T>(path, init, 1);
    throw new ApiError(0, "NETWORK", apiErrorMessage(0));
  }
  const data = await r.json().catch(() => ({}));
  if (!r.ok) {
    const status = r.status;
    const code = data?.error?.code ?? "";
    // Server validation messages are specific and helpful; generic ones get mapped.
    const serverMsg = data?.error?.message as string | undefined;
    const message = (status === 400 || status === 422) && serverMsg ? serverMsg : apiErrorMessage(status, code);
    // No retry on fatal 4xx (incl. 429 — user waits retryAfter instead).
    if (attempt === 0 && shouldRetry(status) && (!init?.method || init.method === "GET"))
      return call<T>(path, init, 1);
    throw new ApiError(status, code, message, data?.error?.retryAfter);
  }
  return data as T;
}

export const api = {
  state: () => call<any>("/api/state"),
  saveWord: (b: any) => call<any>("/api/vocab", { method: "POST", body: JSON.stringify(b) }),
  deleteWord: (w: string) => call<any>(`/api/vocab/${encodeURIComponent(w)}`, { method: "DELETE" }),
  review: (word: string, grade: number) => call<any>("/api/vocab/review", { method: "POST", body: JSON.stringify({ word, grade }) }),
  /** C4: answers go to the server; the score is computed there, never client-side. */
  complete: (id: string, mcqAnswers: number[], speakingAnswers: string[]) =>
    call<any>(`/api/lessons/${id}/complete`, { method: "POST", body: JSON.stringify({ mcqAnswers, speakingAnswers }) }),
  evaluate: (b: any) => call<any>("/api/evaluate", { method: "POST", body: JSON.stringify(b) }),
  ielts: (b: any) => call<any>("/api/ielts/evaluate", { method: "POST", body: JSON.stringify(b) }),
  settings: (b: any) => call<any>("/api/settings", { method: "POST", body: JSON.stringify(b) }),
  chat: (b: any) => call<any>("/api/chat", { method: "POST", body: JSON.stringify(b) }),
  translate: (word: string) => call<any>("/api/translate", { method: "POST", body: JSON.stringify({ word }) }),
  dictionary: (q: string) => call<any>(`/api/dictionary?q=${encodeURIComponent(q)}`),
};

/**
 * KV is eventually consistent: a state refetch right after saving a word can
 * return the pre-save snapshot and would wipe the just-saved word from the UI.
 * Words saved this session (tracked by the caller) are merged back in until a
 * server snapshot confirms them. Deleted words are removed from the tracked
 * set by the caller, so they are never resurrected.
 */
export function mergeSavedVocab<T extends { word: string }>(serverVocab: T[], localVocab: T[], savedThisSession: ReadonlySet<string>): T[] {
  const serverWords = new Set(serverVocab.map(w => w.word));
  const pending = localVocab.filter(w => savedThisSession.has(w.word) && !serverWords.has(w.word));
  return pending.length ? [...serverVocab, ...pending] : serverVocab;
}
