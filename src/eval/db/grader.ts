import { DatabaseSync, type StatementSync } from "node:sqlite";
import type { TextJob } from "../../core/types.ts";
import { CheckFail, type DbApi, type DbCheckKind, type DbTask, type Row } from "./types.ts";

// ---------- prompt ----------

export const DB_SYSTEM = "You design SQLite databases. Reply with SQL only: no explanation and no code fence.";

function operationList(task: DbTask): string {
  return task.operations
    .map((o) => {
      const params = o.params.map((p) => `:${p}`).join(", ");
      const ret = o.returns ? (o.returns.join(",") === "id" ? " Returns id." : ` Returns columns: ${o.returns.join(", ")}.`) : "";
      return `- ${o.name}(${params}): ${o.does}${ret}`;
    })
    .join("\n");
}

export function dbPrompt(task: DbTask): string {
  const intro =
    task.kind === "migration"
      ? `This SQLite database already exists and has data in it:\n\n${task.base!.schema}\n\nChange it as follows:\n${task.request}\n\n` +
        `Write, in this order:\n1. The migration: SQL that changes the existing database without losing any data.\n`
      : `Design a SQLite database for this:\n${task.request}\n\nWrite, in this order:\n1. The schema: every table, index and trigger it needs.\n`;
  return (
    intro +
    `2. One statement for each operation below, each starting on its own line with "-- name: <operation>", using the parameters as :name placeholders.\n\n` +
    `Rules:\n` +
    `- SQLite, with foreign keys turned on (PRAGMA foreign_keys = ON is already set).\n` +
    `- Each operation is exactly one SQL statement.\n` +
    `- An operation that creates a row ends with RETURNING id.\n` +
    `- A query returns exactly the listed column names.\n` +
    `- The database itself must refuse bad data (with constraints or triggers): the caller does no checking.\n` +
    `- Times are text in the form YYYY-MM-DD HH:MM.\n\n` +
    `Operations:\n${operationList(task)}`
  );
}

/** The SQL from a reply: the contents of code fences if there are any, otherwise the whole reply. */
export function extractSql(reply: string): string {
  const fenced = [...reply.matchAll(/```(?:sql|sqlite)?\s*\n([\s\S]*?)```/gi)].map((m) => m[1]!.trim());
  return stripFences(fenced.length ? fenced.join("\n\n") : reply);
}

/** Drops lines that are only a code fence, e.g. an opening ```sql the model never closed. */
export const stripFences = (sql: string) => sql.replace(/^[ \t]*```[\w-]*[ \t]*$/gm, "").trim();

// ---------- parsing and running ----------

export interface ParsedSql {
  /** Everything before the first "-- name:" line: the schema, or the migration. */
  setup: string;
  ops: Map<string, string>;
}

export function parseSql(sql: string): ParsedSql {
  const parts = sql.split(/^[ \t]*--\s*name:\s*([A-Za-z_]\w*)[^\n]*$/m);
  const ops = new Map<string, string>();
  for (let i = 1; i < parts.length; i += 2) ops.set(parts[i]!.toLowerCase(), parts[i + 1]!.trim());
  return { setup: parts[0]!.trim(), ops };
}

/** A fresh in-memory database with foreign keys on, the task's existing data (migrations), then the model's setup SQL. */
function freshDb(task: DbTask, setup: string): DatabaseSync {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON;");
  if (task.base) db.exec(`${task.base.schema}\n${task.base.seed}`);
  db.exec(setup);
  return db;
}

const isQuery = (sql: string) => /^\s*(?:--[^\n]*\n\s*)*(select|with|values)\b/i.test(sql) || /\breturning\b/i.test(sql);

class OpError extends Error {
  readonly op: string;
  constructor(op: string, message: string) {
    super(message);
    this.op = op;
  }
}

function makeApi(db: DatabaseSync, ops: Map<string, string>): DbApi {
  const cache = new Map<string, StatementSync>();
  const prepare = (op: string) => {
    const sql = ops.get(op);
    if (sql === undefined) throw new OpError(op, `the operation ${op} is missing`);
    if (!cache.has(op)) {
      try {
        cache.set(op, db.prepare(sql));
      } catch (e) {
        throw new OpError(op, `${op} is not valid SQL: ${(e as Error).message}`);
      }
    }
    return { stmt: cache.get(op)!, sql };
  };
  const exec = (op: string, params: Record<string, unknown> = {}): Row[] => {
    const { stmt, sql } = prepare(op);
    // Bind only the parameters the statement uses: SQLite refuses unknown names.
    const bound = Object.fromEntries(Object.entries(params).filter(([k]) => new RegExp(`[:@$]${k}\\b`).test(sql)));
    if (isQuery(sql)) return stmt.all(bound as never) as Row[];
    const r = stmt.run(bound as never);
    return [{ id: Number(r.lastInsertRowid), changes: Number(r.changes) }];
  };
  const isRefusal = (e: unknown) => !(e instanceof OpError) && !(e instanceof CheckFail);
  const api: DbApi = {
    call(op, params = {}) {
      try {
        const rows = exec(op, params);
        return isQuery(ops.get(op)!) ? rows : [];
      } catch (e) {
        if (isRefusal(e)) throw new OpError(op, `${op} failed: ${(e as Error).message}`);
        throw e;
      }
    },
    id(op, params = {}) {
      let rows: Row[];
      try {
        rows = exec(op, params);
      } catch (e) {
        if (isRefusal(e)) throw new OpError(op, `${op} failed: ${(e as Error).message}`);
        throw e;
      }
      const v = rows[0] && Object.entries(rows[0]).find(([k]) => k.toLowerCase() === "id")?.[1];
      if (v === undefined || v === null) throw new OpError(op, `${op} did not return the new row's id`);
      return Number(v);
    },
    rejects(op, params, what) {
      try {
        exec(op, params);
      } catch (e) {
        if (isRefusal(e)) return; // The database refused it: what we wanted.
        throw e;
      }
      throw new CheckFail(`the database to refuse ${what}`, "it was accepted");
    },
    tryCall(op, params = {}) {
      try {
        return exec(op, params);
      } catch (e) {
        if (isRefusal(e)) return null;
        throw e;
      }
    },
  };
  return api;
}

// ---------- grading ----------

export type DbOutcomeKind = "setup" | "operation" | "design" | DbCheckKind;

export interface DbOutcome {
  name: string;
  kind: DbOutcomeKind;
  pass: boolean;
  expected?: string;
  found?: string;
  /** The check could not run because an operation it needs is missing or not valid SQL. */
  blocked?: boolean;
}

export interface DbGrade {
  pass: boolean;
  outcomes: DbOutcome[];
}

const setupLabel = (task: DbTask) => (task.kind === "migration" ? "The migration runs on the existing database" : "The schema runs");

/** Every check the grader runs for a task, in order, with its kind. */
export function checkNames(task: DbTask): { name: string; kind: DbOutcomeKind }[] {
  return [
    { name: setupLabel(task), kind: "setup" },
    ...task.operations.map((o) => ({ name: `Has the operation ${o.name}`, kind: "operation" as const })),
    { name: "Every table has a primary key", kind: "design" },
    ...task.checks.map((c) => ({ name: c.name, kind: c.kind })),
  ];
}

const errText = (e: unknown) => String((e as Error)?.message ?? e).replace(/\s+/g, " ").slice(0, 300);

/**
 * Grades an answer by behaviour: the setup SQL must run, every operation must exist and be valid SQL,
 * every table needs a primary key, and each hidden check runs in its own fresh database.
 */
export function gradeDb(task: DbTask, answer: string): DbGrade {
  const outcomes: DbOutcome[] = [];
  const sql = stripFences(answer);
  const { setup, ops } = parseSql(sql);
  const runsLabel = setupLabel(task);

  let db: DatabaseSync;
  try {
    if (!sql.trim()) throw new Error("the answer is empty");
    db = freshDb(task, setup);
  } catch (e) {
    outcomes.push({ name: runsLabel, kind: "setup", pass: false, expected: "SQL that SQLite accepts", found: errText(e) });
    return { pass: false, outcomes };
  }
  outcomes.push({ name: runsLabel, kind: "setup", pass: true });

  for (const o of task.operations) {
    const name = `Has the operation ${o.name}`;
    const text = ops.get(o.name);
    if (text === undefined) {
      outcomes.push({ name, kind: "operation", pass: false, expected: `a statement after "-- name: ${o.name}"`, found: "none" });
      continue;
    }
    try {
      db.prepare(text);
      outcomes.push({ name, kind: "operation", pass: true });
    } catch (e) {
      outcomes.push({ name, kind: "operation", pass: false, expected: "valid SQL", found: errText(e) });
    }
  }

  const tables = (db.prepare("SELECT name FROM sqlite_schema WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all() as { name: string }[]).map((t) => t.name);
  const noKey = tables.filter((t) => !(db.prepare(`PRAGMA table_info("${t.replace(/"/g, '""')}")`).all() as { pk: number }[]).some((c) => c.pk > 0));
  outcomes.push(
    noKey.length
      ? { name: "Every table has a primary key", kind: "design", pass: false, expected: "a primary key on every table", found: `none on ${noKey.join(", ")}` }
      : { name: "Every table has a primary key", kind: "design", pass: true },
  );
  db.close();

  for (const check of task.checks) {
    let fresh: DatabaseSync | null = null;
    try {
      fresh = freshDb(task, setup);
      check.run(makeApi(fresh, ops));
      outcomes.push({ name: check.name, kind: check.kind, pass: true });
    } catch (e) {
      if (e instanceof CheckFail) outcomes.push({ name: check.name, kind: check.kind, pass: false, expected: e.expected, found: e.found });
      else {
        const blocked = e instanceof OpError && /is missing|is not valid SQL/.test(e.message);
        outcomes.push({ name: check.name, kind: check.kind, pass: false, expected: "the operations to work", found: errText(e), ...(blocked ? { blocked } : {}) });
      }
    } finally {
      fresh?.close();
    }
  }
  return { pass: outcomes.every((o) => o.pass), outcomes };
}

/**
 * What a cascade may check in production, where no hidden tests exist: the SQL runs and every
 * requested operation is there and valid. It does not run the hidden checks.
 */
export function gateDb(task: DbTask, sql: string): boolean {
  const g = gradeDb({ ...task, checks: [] }, sql);
  return g.outcomes.filter((o) => o.kind === "setup" || o.kind === "operation").every((o) => o.pass);
}

export function dbJob(task: DbTask): TextJob {
  return {
    system: DB_SYSTEM,
    prompt: dbPrompt(task),
    maxTokens: 8000,
    extract: extractSql,
    gate: (sql) => gateDb(task, sql),
  };
}
