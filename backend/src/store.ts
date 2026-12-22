import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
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
  constructor(private file = process.env.DATA_FILE ?? "data/state.json") {}
  private readAll(): DbShape {
    try {
      if (existsSync(this.file)) {
        const raw = JSON.parse(readFileSync(this.file, "utf8"));
        if (raw && typeof raw === "object" && raw.users) return raw as DbShape;
        // Legacy single-state file: park it under "legacy" instead of leaking
        // it to every new visitor.
        if (raw && typeof raw === "object" && "completed" in raw)
          return { users: { legacy: { ...defaultState(), ...raw } } };
      }
    } catch { /* corrupted file -> start clean rather than crash */ }
    return { users: {} };
  }
  load(userId: string): UserState {
    const s = this.readAll().users[userId];
    return s ? { ...defaultState(), ...structuredClone(s) } : defaultState();
  }
  save(userId: string, s: UserState) {
    const db = this.readAll();
    db.users[userId] = s;
    mkdirSync(dirname(this.file), { recursive: true });
    writeFileSync(this.file, JSON.stringify(db, null, 2));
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
