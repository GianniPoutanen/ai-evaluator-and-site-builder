import type { Difficulty } from "../../core/types.ts";

/** A named statement the model must write, called by the hidden checks. */
export interface DbOperation {
  name: string;
  params: string[];
  /** Columns a query returns, in order. "id" for an insert (RETURNING id). Omitted for updates and deletes. */
  returns?: string[];
  does: string;
}

/**
 * result: the operations give the right answer.
 * rejects: the database refuses bad data by itself (constraints or triggers).
 * keeps: a migration keeps the data that was already there.
 */
export type DbCheckKind = "result" | "rejects" | "keeps";

export type Row = Record<string, unknown>;

/** What a check can do to the model's database: only call the named operations. */
export interface DbApi {
  /** Runs an operation and returns its rows (empty for an update or delete). */
  call(op: string, params?: Record<string, unknown>): Row[];
  /** Runs an insert and returns the new row's id. */
  id(op: string, params?: Record<string, unknown>): number;
  /** Runs an operation that must fail. Throws a check failure when it succeeds. */
  rejects(op: string, params: Record<string, unknown>, what: string): void;
  /** Runs an operation that may fail (either answer is acceptable). */
  tryCall(op: string, params?: Record<string, unknown>): Row[] | null;
}

export interface DbCheck {
  /** Plain-language name, shown on the dashboard. */
  name: string;
  kind: DbCheckKind;
  run(db: DbApi): void;
}

export interface DbTask {
  id: string;
  level: Difficulty;
  /** schema: design from scratch. migration: change an existing database that has data in it. */
  kind: "schema" | "migration";
  title: string;
  request: string;
  operations: DbOperation[];
  /** Migration tasks: the database as it is today. */
  base?: { schema: string; seed: string };
  checks: DbCheck[];
}

/** A failed expectation inside a check, with what was expected and what the database gave. */
export class CheckFail extends Error {
  readonly expected: string;
  readonly found: string;
  constructor(expected: string, found: string) {
    super(`Expected ${expected}, got ${found}`);
    this.expected = expected;
    this.found = found;
  }
}
