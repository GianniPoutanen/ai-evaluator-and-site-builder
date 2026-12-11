# AI site builder + agent evaluator

Several website-building agents behind one interface, plus a harness that runs them all over a fixed test set and measures **speed, tokens, cost and output quality**.

An "agent" is an approach on a model, so the harness compares providers (Claude, OpenAI, Gemini, a local Ollama model) **and** approaches on the same model (one prompt vs. plan-then-build).

## Quick start

```powershell
npm install
copy .env.example .env      # add the keys you have
npm run agents              # list agents
npm run eval -- --agents mock --limit 3          # pipeline check, no keys or spend
npm run eval -- --agents claude-opus,openai --limit 5
npm run report              # summary of the latest batch (--all for everything)
npm run dashboard           # rebuild runs/dashboard.html (eval also does this when it finishes)
                            # one self-contained file: charts, tables and every generated page
```

Options for `npm run eval --`: `--agents a,b`, `--tasks generate|change|all`, `--limit N` (first N of each task set), `--repeat N`.
With no `--agents`, it runs the main agent of every provider that has a key in `.env`.

Claude credentials: `ant auth login` (or set `ANTHROPIC_API_KEY`).

### Free models

No downloads needed: these run on the provider's servers. Add a key to `.env` and run e.g. `npm run eval -- --agents groq,openrouter --limit 3`.

| Agent | Provider / default model | Free-tier notes |
|---|---|---|
| `groq`, `groq-plan` | Groq, `openai/gpt-oss-120b` | very fast; about 8K tokens/min, so runs pause for rate limits |
| `groq-small` | Groq, `openai/gpt-oss-20b` | same limits, smaller model |
| `openrouter`, `openrouter-plan` | OpenRouter, `nvidia/nemotron-3-ultra-550b-a55b:free` | free IDs end in `:free` and change often |
| `openrouter-fast` | OpenRouter, `nvidia/nemotron-3.5-lightning:free` | smaller, faster model |
| `gemini` | Google AI Studio free tier | set `GEMINI_API_KEY` |

Free tiers may use prompts for training, so send them test data only. Rate-limit waits are retried (honouring `retry-after`) and show up in the retries column and in total time, so compare free-tier latency with that in mind.

## How it fits together

```
src/core/types.ts        SiteAgent: generateSite(brief), applyChange(html, request)
                         LlmClient: one provider + model, returns text + CallMetrics
src/providers/           anthropic, openai, gemini, ollama, mock (streamed, so TTFT is real)
src/agents/              single-prompt, plan-then-build, registry (add agents here)
src/eval/tasks/          20 made-up business briefs, 20 change requests
fixtures/base-cafe.html  the page every change request is applied to
src/eval/checks.ts       automatic quality checks + line diff for changes
src/eval/runlog.ts       one RunRecord per run -> runs/runs.jsonl, page -> runs/outputs/
schema.sql               the same record as a Cloudflare D1 table
```

Every call records input / output / cached tokens, time to first token, total time, retries (SDK auto-retries are off so they can be counted) and cost from `src/core/pricing.ts`.

## What is measured

| Column | Meaning |
|---|---|
| ok % | the call finished without an error |
| checks % | the page passed every automatic check |
| ttft p50 | median time to first token (first call of the task) |
| time p50 / p90 | wall time for the whole task |
| in / out tok avg | tokens per task, all calls summed |
| **cost / good result** | total spend ÷ runs that passed their checks: the headline number |
| diff avg | change tasks: share of lines that differ from the base page (lower = more surgical) |
| made up % | pages containing facts the brief doesn't support (see below) |
| escalated | cascade agents: share of tasks the cheap model couldn't handle |

Checks: generated pages must be a complete HTML document, show the business name, phone and street address as given, and contain no made-up facts. Change tasks must contain / no longer contain specific text, and the diff shows whether the agent changed only what it was asked to.

### Difficulty levels

The 28 change tasks are tagged **easy** (swap text: hours, phone, price), **medium** (add or reword content inside the existing structure: a menu item, a banner) or **hard** (new structure, CSS or whole-page work: a new section, sticky header, nav menu, contact form, dark mode, Finnish translation, Open Graph tags). Run one level with `--level hard`. The dashboard's *Pass rate by difficulty* table shows which model is good enough for which job.

### Made-up content

`findMadeUp` (in `src/eval/checks.ts`) lists facts on the page that the brief (or, for edits, the base page plus the request) does not contain: emails, phone numbers, prices, years ("since 2009"), ratings, reviews and testimonials, awards, and numeric claims ("500 happy customers"). It is plain pattern matching, so every finding can be explained and read on the dashboard. It misses invented prose ("our friendly team") and can occasionally flag a harmless phrase.

### Cheap-first cascades

`cascade-groq-haiku`, `cascade-groq-opus` and `cascade-haiku-opus` try the cheap model first and call the strong one only when the answer fails a gate. The gate uses only checks that also work in production, where no expected answer exists (a complete page, the brief's details present, something actually changed, no made-up facts). It never sees the eval's expectations, so a wrong-but-plausible cheap answer gets through here just as it would for a real customer. Compare their cost per good result with the strong model alone.

### Test types

Tests are grouped into suites, and the dashboard has one tab per suite. Every agent works for every suite: website-only approaches (plan-then-build) answer other suites with a single prompt, and cascades use each suite's own production gate.

- **Websites** (`--suite site`, the default): 20 new sites and 28 changes.
- **Databases** (`--suite db`): 8 tasks (2 easy, 3 medium, 3 hard, one of them a migration of a database that already holds data). The model writes a SQLite schema plus named operations (`-- name: add_staff` followed by one statement). The grader runs each hidden check in a fresh in-memory database (Node's built-in `node:sqlite`, no setup) using only those operations: does it give the right answers, does the database itself refuse bad data, does a migration keep existing data, does every table have a primary key. A cascade only checks that the SQL runs and every operation exists, never the hidden checks.

```powershell
npm run eval -- --suite db --agents mock
```

`fixtures/db/` holds a correct reference answer for every database task. `npm run check:db` grades them: every one must pass, or the test itself is wrong. Run it after changing a task or the grader.

To add a suite: a task list, a prompt that returns a `TextJob` (see `src/eval/db/grader.ts`), a grader, failure kinds in `src/eval/failures.ts`, and a tab in `SUITES` in the dashboard template.

To view the dashboard once it is over about 1 MB, serve the folder instead of opening the file: `python -m http.server 8123 --directory runs`, then open http://localhost:8123/dashboard.html (add `#db` for the database tab).

### Failures

The dashboard's *Failures* section sorts every failed run into **provider problems** (rate limit, blocked, outage, key: not the model's fault), **broken output** (empty, cut off, refused, not HTML) and **quality failures** (missing business info, change not applied, old text left in, made-up facts). It shows a grid of agents × failure kinds, the tasks most agents fail (often a sign of a bad test rather than weak models), and for each failed run: the request, each reason with evidence (the closest text the page actually has, or where unwanted text still is), stop reason, tokens, HTTP status, a line diff for changes, and the page with any made-up text highlighted. A switch leaves provider problems out of every pass rate. The logic is in `src/eval/failures.ts`.

### Re-scoring

`npm run dashboard` re-scores every saved page with the current checks, so improving a check updates old runs too. The run log keeps the scores from run time.

### Why tokens are a secondary column

Each provider has its own tokenizer, so 1,000 tokens from one model is not the same amount of text as 1,000 from another. Reasoning models also bill hidden thinking tokens as output. Cost per good result compares what actually matters (money for a usable page) across providers; tokens are useful within one provider, e.g. single-prompt vs. plan-then-build on the same model.

Also: Claude Opus 5.5 thinks before it answers, so its time to first *text* token includes thinking time. Set `CLAUDE_EFFORT` (low / medium / high) to trade quality against speed and cost.

## Notes

- Prices in `src/core/pricing.ts` must be kept current. Models without an entry show cost `?` instead of a guess; OpenAI and Gemini entries still need filling in.
- Claude calls use server-side refusal fallbacks (`fallbacks: "default"`); the logged `model` is the model that actually answered.
- A failed call logs cost 0, though the provider may have billed part of it.
- Runs are sequential on purpose so parallel requests don't skew latency.

## Next steps

1. Accessibility and phone-layout checks in a headless browser (axe-core, 390 px overflow)
2. Edits as find-and-replace pairs instead of whole pages, for speed and cost on small changes
3. Log live easysite.win traffic to the same D1 table with `batch_id = 'prod'`
4. Pairwise judge model for overall quality, spot-checked against human picks
