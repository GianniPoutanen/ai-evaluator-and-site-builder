import { readFile } from "node:fs/promises";
import { gradeDb } from "../eval/db/grader.ts";
import { DB_TASKS } from "../eval/db/tasks.ts";

/**
 * Grades the reference answers in fixtures/db/. Every one must pass: a task whose correct answer
 * fails is a bug in the test, not in the models. Run after changing a database task or the grader.
 */
let bad = 0;
for (const t of DB_TASKS) {
  const sql = await readFile(new URL(`../../fixtures/db/${t.id}.sql`, import.meta.url), "utf8").catch(() => null);
  if (sql === null) {
    console.log(`MISSING  ${t.id}: no reference answer in fixtures/db/${t.id}.sql`);
    bad++;
    continue;
  }
  const g = gradeDb(t, sql);
  const failed = g.outcomes.filter((o) => !o.pass);
  console.log(`${g.pass ? "pass" : "FAIL"}     ${t.id} (${g.outcomes.length} checks)`);
  for (const o of failed) console.log(`         - ${o.name}: expected ${o.expected}, got ${o.found}`);
  if (!g.pass) bad++;
}
if (bad) {
  console.error(`\n${bad} task(s) fail with their reference answer.`);
  process.exit(1);
}
