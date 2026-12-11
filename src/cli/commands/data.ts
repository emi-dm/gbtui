// gbt db sync|query · gbt export

import { createRedactor } from "../../gbench/redact.ts"
import { dbPath, openDb, queryDb, syncDb } from "../../core/db.ts"
import { exportRuns, type ExportFormat, type ExportSchema, type ReasoningMode } from "../../core/export.ts"
import { RunIndex } from "../../core/runs.ts"
import { CliError } from "../envelope.ts"
import { register, type Ctx } from "../registry.ts"

async function index(ctx: Ctx): Promise<RunIndex> {
  const idx = new RunIndex(ctx.svc.config.resultsDir)
  try {
    idx.setCatalog((await ctx.svc.gbench.load()).catalog)
  } catch {
    // fine without gbench
  }
  return idx
}

register(
  {
    name: "db sync",
    summary: "Rebuild gbench_results.db (SQLite) from the results folder",
    opts: [],
    async run(ctx) {
      const idx = await index(ctx)
      const path = dbPath(ctx.svc.config.resultsDir)
      const db = openDb(path)
      let catalog
      try {
        catalog = (await ctx.svc.gbench.load()).catalog
      } catch {
        catalog = undefined
      }
      const r = syncDb(db, idx.list({ includeArchived: true, force: true }), catalog)
      db.close()
      return { data: { path, ...r }, text: `${path}: ${r.runs} runs, ${r.scores} scores` }
    },
  },
  {
    name: "db query",
    summary: "Read-only SQL over gbench_results.db (tables runs, scores, benchmarks; views v_leaderboard, v_model_summary)",
    opts: [{ name: "sql", type: "string", positional: true, required: true, description: "One SELECT statement" }],
    async run(ctx) {
      const db = openDb(dbPath(ctx.svc.config.resultsDir))
      try {
        const rows = queryDb(db, ctx.args.sql as string, 10_000)
        return { data: rows, list: rows, text: rows.map((r) => JSON.stringify(r)).join("\n") || "(no rows)" }
      } catch (e) {
        throw new CliError("invalid_args", (e as Error).message, { hint: "gbt db sync first; e.g. gbt db query \"select * from v_model_summary\"" })
      } finally {
        db.close()
      }
    },
  },
  {
    name: "export",
    summary: "Export runs' sample traces and scores as a dataset (JSONL or Parquet + dataset card)",
    opts: [
      { name: "run", type: "list", positional: true, required: true, description: "Run ids (or latest)" },
      { name: "out", type: "string", required: true, description: "Output folder" },
      { name: "format", type: "string", default: "jsonl", choices: ["jsonl", "parquet"], description: "File format" },
      { name: "schema", type: "string", default: "gbench", choices: ["gbench", "chatml", "sharegpt"], description: "Row schema" },
      { name: "reasoning", type: "string", default: "separate", choices: ["think_tags", "separate", "strip"], description: "How to keep reasoning" },
      { name: "only-correct", type: "boolean", description: "Only correct samples" },
    ],
    async run(ctx) {
      const idx = await index(ctx)
      const ids = (ctx.args.run as string[]).map((id) => (id === "latest" ? idx.list()[0]?.id ?? id : id))
      const r = exportRuns(idx, createRedactor(ctx.svc.env), {
        runs: ids, out: ctx.args.out as string, format: ctx.args.format as ExportFormat, schema: ctx.args.schema as ExportSchema,
        reasoning: ctx.args.reasoning as ReasoningMode, onlyCorrect: ctx.args.onlyCorrect as boolean | undefined,
      })
      return { data: r, text: `${r.samples} samples, ${r.scores} scores\n${r.files.map((f) => `  ${f}`).join("\n")}` }
    },
  },
)
