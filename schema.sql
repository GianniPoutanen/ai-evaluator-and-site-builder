-- Cloudflare D1 table matching RunRecord (src/eval/runlog.ts).
-- Apply with: npx wrangler d1 execute <db-name> --file=schema.sql
CREATE TABLE IF NOT EXISTS runs (
  run_id              TEXT PRIMARY KEY,
  batch_id            TEXT NOT NULL,      -- an eval batch, or 'prod' for live customer traffic
  ts                  TEXT NOT NULL,      -- ISO 8601
  agent_id            TEXT NOT NULL,
  provider            TEXT NOT NULL,
  model               TEXT NOT NULL,
  suite               TEXT NOT NULL DEFAULT 'site' CHECK (suite IN ('site', 'db')),
  task_type           TEXT NOT NULL CHECK (task_type IN ('generate', 'change', 'schema', 'migration')),
  task_id             TEXT NOT NULL,
  level               TEXT,             -- easy | medium | hard (null for new sites)
  ok                  INTEGER NOT NULL,
  error               TEXT,
  error_status        INTEGER,          -- HTTP status of the error (429 rate limit, 401 bad key...)
  stop_reasons_json   TEXT,             -- why each call stopped, e.g. ["end_turn"], ["max_tokens"]
  total_ms            REAL NOT NULL,
  ttft_ms             REAL,
  calls               INTEGER NOT NULL,
  retries             INTEGER NOT NULL,
  input_tokens        INTEGER NOT NULL,
  output_tokens       INTEGER NOT NULL,
  cached_input_tokens INTEGER NOT NULL,
  cost_usd            REAL,
  checks_pass         INTEGER,
  checks_json         TEXT,
  diff_fraction       REAL,
  made_up_json        TEXT,             -- invented facts found on the page (JSON array)
  escalated           INTEGER,          -- cascade agents: 1 when the strong model was used
  output_path         TEXT              -- e.g. an R2 key for the generated HTML or SQL
);
CREATE INDEX IF NOT EXISTS runs_agent_task ON runs (agent_id, task_type, ts);
CREATE INDEX IF NOT EXISTS runs_batch ON runs (batch_id);
