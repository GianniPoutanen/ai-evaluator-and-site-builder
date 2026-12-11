import { parseArgs } from "node:util";
import { readRuns } from "../eval/runlog.ts";
import { summarize } from "../eval/summary.ts";

/** Summarise logged runs: the latest batch by default, --batch <id>, or --all. */
const { values: args } = parseArgs({
  options: { batch: { type: "string", short: "b" }, all: { type: "boolean", default: false } },
});

const runs = await readRuns();
if (runs.length === 0) {
  console.log("No runs yet. Run npm run eval first.");
  process.exit(0);
}
const batches = [...new Set(runs.map((r) => r.batchId))];
const batch = args.batch ?? batches.at(-1)!;
const picked = args.all ? runs : runs.filter((r) => r.batchId === batch);
console.log(args.all ? `All ${batches.length} batches, ${runs.length} runs` : `Batch ${batch}, ${picked.length} runs`);
console.table(summarize(picked));
