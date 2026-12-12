# AI site builder and agent evaluator

Find out which AI model is good enough for a job, and what it really costs.

This project runs AI agents over a fixed set of tasks, checks every answer automatically, and shows pass rates, speed and cost side by side in a dashboard. It began as a way to choose models for a website builder and now tests database design too.

![The dashboard comparing five agents over 200 website runs](docs/dashboard.jpg)

- **Compares models and approaches.** Claude, OpenAI, Gemini, Groq, OpenRouter and local Ollama models, each with one prompt, plan-then-build, or a cheap model backed by a stronger one.
- **Checks answers by code, not by opinion.** Websites are checked for missing details and made-up facts. Databases are run, and tested with good and bad data.
- **Ranks by cost per good result:** total spend divided by the runs that passed every check.
- **Explains failures** with evidence, and keeps provider trouble (rate limits, outages) apart from model mistakes.

## Quick start

You need [Node.js](https://nodejs.org) 23.6 or later. Commands are for PowerShell.

```powershell
npm install
npm run eval -- --agents mock --limit 3
```

The `mock` agent is a fake model, so this needs no keys and costs nothing. Open `runs/dashboard.html` to see the result.

To test real models, copy the settings file and add a key for each provider you want to use:

```powershell
copy .env.example .env
npm run eval -- --agents groq,claude-haiku --limit 3
```

> **Cost:** agents run only when you name them in `--agents`, so nothing paid runs by accident. Start with a small `--limit`: a full run on a large model such as Claude Opus can cost a few dollars.

## Commands

| Command | What it does |
|---|---|
| `npm run eval -- --agents <ids>` | Run tasks, log the results and rebuild the dashboard |
| `npm run agents` | List every agent |
| `npm run report` | Summarise the latest batch in the terminal (`-- --all` for every batch) |
| `npm run dashboard` | Rebuild the dashboard, re-checking saved answers with the current checks |
| `npm run check:db` | Confirm the database tests pass with their reference answers |
| `npm run typecheck` | Check the TypeScript |

Options for `npm run eval`:

| Option | Values |
|---|---|
| `--agents` | Required. Comma-separated agent ids |
| `--suite` | `site` (default) or `db` |
| `--tasks` | Websites: `generate`, `change` or `all`. Databases: task ids such as `db01-contacts`, or `all` |
| `--level` | `easy`, `medium`, `hard`, or several separated by commas. New-site tasks have no level and are not filtered |
| `--limit` | Only the first N tasks (for websites, the first N new sites and the first N changes) |
| `--repeat` | Run every task N times |

For example, the hard website edits on two agents:

```powershell
npm run eval -- --agents groq,claude-haiku --tasks change --level hard
```

## Agents

An agent is a model plus an approach.

| Agent | Model | Key in `.env` |
|---|---|---|
| `claude-opus`, `claude-sonnet`, `claude-haiku` | Claude Opus 5.5, Sonnet 5.5, Haiku 5.5 | `ANTHROPIC_API_KEY` |
| `openai` | `gpt-5-mini` | `OPENAI_API_KEY` |
| `gemini` | `gemini-2.5-flash` | `GEMINI_API_KEY` |
| `groq`, `groq-small` | `gpt-oss-120b`, `gpt-oss-20b` | `GROQ_API_KEY` (free tier) |
| `openrouter`, `openrouter-fast` | Nemotron 3 Ultra, Nemotron 3.5 Lightning | `OPENROUTER_API_KEY` (free models) |
| `ollama` | `llama3.1:8b`, on your own computer | none |
| `mock` | A fake model for testing the pipeline | none |

Two other approaches build on these:

- **Plan-then-build** (`claude-opus-plan`, `openai-plan`, `groq-plan`, `openrouter-plan`): one call plans the page, then parallel calls write its sections. Edits and database tasks use a single prompt.
- **Cascades** (`cascade-haiku-opus`, `cascade-groq-opus`, `cascade-groq-haiku`): the cheap model answers first, and the strong one steps in only if that answer fails a basic check or the call fails. The check uses only what a live product would know, never the test's expected answers.

All models except the Claude ones can be changed in `.env`.

**Free tiers** have tight limits. Groq allows about 8,000 tokens a minute, and OpenRouter caps free requests per day. Waits for rate limits count towards total time. Free tiers may also use prompts for training, so send them test data only.

## Test suites

### Websites (`--suite site`)

- **20 new sites**, each from a brief for a made-up local business.
- **28 changes** to one café page: 16 easy (swap some text), 4 medium (add or reword content) and 8 hard (new sections, dark mode, a Finnish translation).

A page must be complete HTML, show the business's name, phone and address, and contain no made-up facts such as invented reviews, prices or awards. A change must do what was asked. The share of lines that changed is also recorded, to show how surgical the edit was.

The made-up facts check is pattern matching. It misses vague claims ("our friendly team") and can occasionally flag a harmless phrase, so the dashboard lists every finding for you to judge.

### Databases (`--suite db`)

Eight tasks, from a contact list to a migration of a table that already holds data. The model writes a SQLite schema and a set of named operations. Each check then runs in a fresh in-memory database using only those operations:

- Do queries return the right answers?
- Does the database itself refuse bad data?
- Does the migration keep the existing data?
- Does every table have a primary key?

Every task has a correct reference answer in `fixtures/db/`. If `npm run check:db` fails, the test is wrong, not the models.

## The dashboard

`runs/dashboard.html` is a single file with a tab for each suite. It shows:

- agents compared on pass rate, speed, tokens and cost
- pass rate by difficulty, to see which model is good enough for which job
- failures by agent and by task, with the reason and evidence for each one
- the answers themselves: page previews for websites, a grid of checks and the SQL for databases

Most browsers open the file directly. To serve it instead:

```powershell
python -m http.server 8123 --bind 127.0.0.1 --directory runs
```

Then open <http://localhost:8123/dashboard.html>, or add `#db` for the Databases tab.

## Example results

From one run of each task on 11 December 2026. With a single run per task, small differences between agents mean little.

| Agent | New sites passed | Changes passed (easy and medium) | Total cost |
|---|---|---|---|
| `claude-haiku` | 20 of 20 | 20 of 20 | $0.043 |
| `groq` | 19 of 20 | 20 of 20 | free |
| `openrouter` | 17 of 20 | 20 of 20 | free |

`claude-haiku` also passed all 8 database tasks, for $0.011. The free models have no database results yet, because their providers refused the requests.

## Reading the numbers

- **Tokens:** don't compare them across providers. Each one counts tokens differently, and reasoning models bill hidden thinking as output.
- **Cost:** it comes from the price table in `src/core/pricing.ts`, which needs keeping up to date. Models with no price, currently OpenAI and Gemini, show `?`. A failed call is logged as $0 even if the provider billed part of it.
- **Time to first token:** for models that think first, this includes the thinking. `CLAUDE_EFFORT` in `.env` trades quality for speed and cost on Claude Opus, Sonnet and Haiku.
- **Runs are one at a time** so they don't slow each other down.

## Project layout

```
src/cli/          the commands above
src/agents/       approaches, and the registry that lists every agent
src/providers/    one client per provider, plus retries
src/core/         shared types and the price table
src/eval/         tasks, checks, scoring, failure explanations, run log
src/eval/db/      database tasks and grader
src/dashboard/    dashboard template and builder
fixtures/         the café page and the database reference answers
schema.sql        the run log as a Cloudflare D1 table
runs/             your results (not in git)
```

Each run is one line in `runs/runs.jsonl`, and each answer is a file in `runs/outputs/`.

## Extending it

- **A model or approach:** add it to `src/agents/registry.ts`, and its price to `src/core/pricing.ts`.
- **A website task:** add it to `src/eval/tasks/briefs.ts` or `changes.ts`.
- **A database task:** add it to `src/eval/db/tasks.ts`, write its reference answer in `fixtures/db/`, then run `npm run check:db`.
- **A new suite:** use `src/eval/db/` as the pattern. You also need to connect it in `src/cli/eval.ts`, `src/eval/runlog.ts`, `src/eval/score.ts`, `src/eval/failures.ts` and the dashboard.

## Planned

- Accessibility and phone-layout checks in a real browser
- Test suites for vague requests and for understanding a codebase
- Small edits as find-and-replace instead of rewriting the whole page
- Logging live traffic to the same D1 table

## Licence

[MIT](LICENSE)
