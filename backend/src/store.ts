import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { defaultState, type UserState } from "../../shared/types.js";

/**
 * Repository abstraction: swap JsonStore for SQLite/Postgres without touching routes.
 * State is scoped per userId (stable anonymous device ID) — visitors never
 * share progress/vocab (review fix C2).
 */
export interface StateRepository {
  load(userId: string): UserState;
  save(userId: string, s: UserState): void;
}

type DbShape = { users: Record<string, UserState> };

export class JsonStore implements StateRepository {
  private cache: DbShape | null = null;
  constructor(private file = process.env.DATA_FILE ?? "data/state.json") {}
  private readAll(): DbShape {
    if (this.cache) return this.cache;
    try {
      if (existsSync(this.file)) {
        const raw = JSON.parse(readFileSync(this.file, "utf8"));
        if (raw && typeof raw === "object" && raw.users) return (this.cache = raw as DbShape);
        // Legacy single-state file: park it under "legacy" instead of leaking
        // it to every new visitor.
        if (raw && typeof raw === "object" && "completed" in raw)
          return (this.cache = { users: { legacy: { ...defaultState(), ...raw } } });
      }
    } catch { /* corrupted file -> start clean rather than crash */ }
    return (this.cache = { users: {} });
  }
  load(userId: string): UserState {
    const s = this.readAll().users[userId];
    return s ? { ...defaultState(), ...structuredClone(s) } : defaultState();
  }
  save(userId: string, s: UserState) {
    const db: DbShape = structuredClone(this.readAll());
    db.users[userId] = structuredClone(s);
    mkdirSync(dirname(this.file), { recursive: true });
    // Atomic write: temp file in the same directory + rename, so a crash
    // mid-write can never leave a truncated state.json behind.
    const tmp = `${this.file}.tmp-${process.pid}-${Date.now()}`;
    writeFileSync(tmp, JSON.stringify(db, null, 2));
    renameSync(tmp, this.file);
    this.cache = db; // cache stays in sync with disk after a successful write
  }
}

export class MemoryStore implements StateRepository {
  private users = new Map<string, UserState>();
  load(userId: string) {
    const s = this.users.get(userId);
    return s ? structuredClone(s) : defaultState();
  }
  save(userId: string, s: UserState) { this.users.set(userId, structuredClone(s)); }
}
