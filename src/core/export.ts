// Export sample traces and scores as a dataset (JSONL or Parquet) with a
// Hugging Face dataset card. Schemas: gbench (as stored), chatml, sharegpt.

import { mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { parquetWriteFile } from "hyparquet-writer"
import { readSamples } from "../gbench/artifacts.ts"
import type { Redactor } from "../gbench/redact.ts"
import type { RunIndex, RunSummary } from "./runs.ts"

export type ExportSchema = "gbench" | "chatml" | "sharegpt"
export type ExportFormat = "jsonl" | "parquet"
export type ReasoningMode = "think_tags" | "separate" | "strip"

export interface ExportOptions {
  runs: string[]
  out: string
  format: ExportFormat
  schema: ExportSchema
  reasoning: ReasoningMode
  onlyCorrect?: boolean
}

type Row = Record<string, string | number | boolean | null>

function responseText(response: string, reasoning: string | undefined, mode: ReasoningMode): string {
  if (!reasoning || mode !== "think_tags") return response
  return `<think>\n${reasoning}\n</think>\n${response}`
}

export function exportRuns(index: RunIndex, redact: Redactor, o: ExportOptions): { samples: number; scores: number; files: string[] } {
  const samples: Row[] = []
  const scores: Row[] = []
  const used: RunSummary[] = []
  for (const id of o.runs) {
    const run = index.get(id)
    const art = run ? index.artifacts(id) : undefined
    if (!run || !art) continue
    used.push(run)
    for (const s of run.scores) scores.push({ run_id: run.id, model: run.model, quant: run.quant ?? null, kind: s.kind, suite: s.name, value: s.value, unit: s.unit, status: s.status, leaderboard_comparable: s.comparable ?? null, scaffold_id: s.scaffoldId ?? null })
    for (const e of art.evals) {
      for (const smp of e.file ? readSamples(e.file) : []) {
        if (o.onlyCorrect && smp.correct !== true) continue
        const reply = responseText(smp.response, smp.reasoning, o.reasoning)
        const base: Row = { run_id: run.id, model: run.model, suite: e.suite, sample: smp.index, correct: smp.correct ?? null, scaffold_id: e.scaffoldId ?? null }
        if (o.schema === "gbench") {
          samples.push({ ...base, prompt: smp.prompt, response: smp.response, reasoning: o.reasoning === "strip" ? null : smp.reasoning ?? null, gold: smp.gold ?? null, finish_reason: smp.finishReason ?? null, messages_json: JSON.stringify(smp.messages) })
        } else {
          const msgs = [...smp.messages.filter((m) => m && typeof m === "object"), { role: "assistant", content: reply, ...(o.reasoning === "separate" && smp.reasoning ? { reasoning_content: smp.reasoning } : {}) }]
          const conv = o.schema === "chatml" ? msgs : msgs.map((m) => ({ from: (m as { role?: string }).role === "assistant" ? "gpt" : (m as { role?: string }).role === "system" ? "system" : "human", value: (m as { content?: unknown }).content }))
          samples.push({ ...base, [o.schema === "chatml" ? "messages_json" : "conversations_json"]: JSON.stringify(conv) })
        }
      }
    }
  }
  const dir = join(o.out, "data")
  mkdirSync(dir, { recursive: true })
  const files: string[] = []
  const write = (name: string, rows: Row[]) => {
    const clean = rows.map((r) => redact.json(r))
    if (o.format === "jsonl") {
      const f = join(dir, `${name}.jsonl`)
      writeFileSync(f, clean.map((r) => JSON.stringify(r)).join("\n") + (clean.length ? "\n" : ""))
      files.push(f)
    } else if (clean.length) {
      const f = join(dir, `${name}.parquet`)
      const keys = [...new Set(clean.flatMap((r) => Object.keys(r)))]
      parquetWriteFile({ filename: f, columnData: keys.map((k) => ({ name: k, data: clean.map((r) => (r[k] === undefined ? null : r[k])) })) })
      files.push(f)
    }
  }
  write("samples", samples)
  write("scores", scores)
  const card = [
    "---", "license: other", "tags: [gbench, evaluation, gbtui]", "---", "",
    "# gbench evaluation traces", "",
    `Exported by gbtui from ${used.length} gbench run(s). Scores are gbench's own; samples are gbench's sample_traces (secrets redacted).`, "",
    "| run | model | suites | scaffold |", "|---|---|---|---|",
    ...used.map((r) => `| ${r.id} | ${r.model} | ${r.scores.map((s) => s.name).join(", ")} | ${r.scaffoldIds.join(", ")} |`),
    "", `schema: ${o.schema} · reasoning: ${o.reasoning}`,
  ].join("\n")
  writeFileSync(join(o.out, "README.md"), `${card}\n`)
  files.push(join(o.out, "README.md"))
  return { samples: samples.length, scores: scores.length, files }
}
