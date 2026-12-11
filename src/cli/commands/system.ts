// gbt context | doctor | setup | schema | suites

import { COMPAT } from "../../assets.ts"
import { gbtOnPath } from "../../core/legacy.ts"
import { listHeartbeats } from "../../core/active.ts"
import { run as runProc, which } from "../../core/proc.ts"
import { CliError, ERROR_CODES, SCHEMA_VERSION } from "../envelope.ts"
import { allCommands, findCommand, register, schemaOf, type Ctx } from "../registry.ts"

const compat = COMPAT

export function installCommand(): string[] {
  return ["uv", "tool", "install", "--reinstall", "--python", compat.install.python, "--managed-python", compat.install.spec, ...compat.install.with.flatMap((w) => ["--with", w])]
}

async function gbenchState(ctx: Ctx) {
  try {
    const info = await ctx.svc.gbench.load()
    return {
      installed: true as const,
      version: info.capabilities.version,
      bin: info.install.bin,
      tested: compat.tested.some((t) => t.version === info.capabilities.version),
      flags: info.capabilities.flags.length,
      suites: info.catalog.suites.length,
      catalog_degraded: info.catalog.degraded,
    }
  } catch (e) {
    const err = e as Error & { hint?: string }
    return { installed: false as const, error: err.message, hint: err.hint }
  }
}

register(
  {
    name: "context",
    summary: "One-shot snapshot for agents: gbench, runtimes, endpoints, active runs",
    opts: [],
    output: { type: "object", properties: { gbench: {}, runtimes: {}, endpoints: {}, active_runs: {}, sandbox: {}, guidance: {} } },
    async run(ctx) {
      const { svc } = ctx
      const [gbench, runtimes] = await Promise.all([gbenchState(ctx), svc.probe()])
      const s = svc.config.settings
      const data = {
        gbtui_contract: SCHEMA_VERSION,
        gbench,
        runtimes,
        runtime_preference: s.runtime,
        sandbox: svc.sandbox,
        endpoints: s.endpoints.map((e) => ({ name: e.name, base_url: e.baseUrl, model: e.model, tokenizer: e.tokenizer, tokenizer_confidence: e.tokenizerConfidence, provider: e.provider, quant: e.quant, capabilities: e.capabilities, active: e.name === s.active })),
        results_dir: svc.config.resultsDir,
        active_runs: listHeartbeats(svc.config.paths.cache).map((h) => ({ run_id: h.run_id, job_id: h.job_id, origin: h.origin, kind: h.kind, endpoint: h.endpoint, phase: h.progress.phase, done: h.progress.done, total: h.progress.total, outcome: h.outcome })),
        guidance: [
          "Confirm base_url, model and tokenizer with the user before running.",
          "Plan first: gbt plan ... --json, then gbt run ... --background --idempotency-key <k> --json.",
          "Cite run_id, scaffold_id and leaderboard_comparable with every score; report gbench's numbers verbatim.",
          "Pass secrets by env var NAME (--api-key-env), never by value.",
        ],
      }
      const lines = [
        `gbench   ${gbench.installed ? `${gbench.version} (${gbench.bin})${gbench.tested ? "" : "  ⚠ untested version"}` : `missing — ${gbench.hint ?? gbench.error}`}`,
        `runtime  ${s.runtime}; ${Object.values(runtimes).map((r) => `${r.id}: ${r.available ? "ok" : "no"} [http ${r.canRun.http ? "✓" : "·"} linux ${r.canRun.linux ? "✓" : "·"} docker ${r.canRun.docker ? "✓" : "·"}]`).join("  ")}`,
        `sandbox  ${svc.sandbox.inside ? `inside Docker Sandbox ${svc.sandbox.name ?? ""}` : "no"}`,
        `results  ${svc.config.resultsDir}`,
        `endpoints ${s.endpoints.length ? "" : "none (gbt endpoint add --url URL --model ID)"}`,
        ...s.endpoints.map((e) => `  ${e.name === s.active ? "●" : "○"} ${e.name}  ${e.model} @ ${e.baseUrl}  tokenizer ${e.tokenizer ?? "?"}`),
      ]
      return { data, text: lines.join("\n") }
    },
  },
  {
    name: "doctor",
    summary: "Check gbench, its contract, runtimes and endpoints; exit 1 on problems",
    opts: [{ name: "contract", type: "boolean", description: "Also run gbench --dry-run with a generated argv" }],
    async run(ctx) {
      const checks: { name: string; ok: boolean; detail: string; fix?: string }[] = []
      const g = await gbenchState(ctx)
      checks.push(g.installed
        ? { name: "gbench", ok: true, detail: `${g.version} at ${g.bin}` }
        : { name: "gbench", ok: false, detail: g.error, fix: g.hint ?? installCommand().join(" ") })
      if (g.installed) {
        checks.push({ name: "gbench version tested", ok: g.tested, detail: g.tested ? "in gbench-compat.json" : `${g.version} not in gbench-compat.json (gbtui may still work)` })
        checks.push({ name: "catalog parse", ok: g.catalog_degraded.length === 0, detail: g.catalog_degraded.length ? `degraded: ${g.catalog_degraded.join(", ")}` : `${g.suites} suites` })
      }
      if (ctx.args.contract && g.installed) {
        const r = await ctx.svc.gbench.dryRun({ endpoint: { baseUrl: "http://127.0.0.1:9/v1", model: "m", tokenizer: "gpt2" }, resultsDir: ctx.svc.config.paths.cache, mode: { kind: "evals", suites: ["gsm8k"], maxOutputTokens: 64, limit: 1 } })
        checks.push({ name: "contract: --dry-run accepts gbtui argv", ok: r.ok, detail: r.ok ? "ok" : r.output.split("\n").slice(-3).join(" ") })
      }
      checks.push({ name: "uv", ok: await which("uv"), detail: "needed by gbt setup", fix: "curl -LsSf https://astral.sh/uv/install.sh | sh" })
      const onPath = gbtOnPath(ctx.svc.env)
      if (onPath.legacy) {
        checks.push({ name: "gbt on PATH", ok: false, detail: `${onPath.path} is the old Python gbench-tui, not gbtui`, fix: "gbtui legacy --remove --yes" })
      }
      for (const s of Object.values(await ctx.svc.probe(undefined, true))) {
        checks.push({ name: `runtime ${s.id}`, ok: s.available, detail: `${s.reason}; ${Object.entries(s.details).map(([k, v]) => `${k}: ${v}`).join("; ")}` })
      }
      for (const e of ctx.svc.config.settings.endpoints) {
        const r = await fetch(`${e.baseUrl}/models`, { signal: AbortSignal.timeout(4000) }).then((x) => x.ok, () => false)
        checks.push({ name: `endpoint ${e.name}`, ok: r, detail: r ? `${e.baseUrl} answers` : `${e.baseUrl} unreachable` })
        if (!e.tokenizer) checks.push({ name: `tokenizer ${e.name}`, ok: false, detail: "missing", fix: `gbt endpoint add --name ${e.name} --url ${e.baseUrl} --model ${e.model}` })
      }
      const critical = checks.filter((c) => !c.ok && (c.name === "gbench" || c.name.startsWith("contract") || c.name === "catalog parse"))
      const text = checks.map((c) => `${c.ok ? "✓" : "✗"} ${c.name.padEnd(36)} ${c.detail}${!c.ok && c.fix ? `\n    fix: ${c.fix}` : ""}`).join("\n")
      return { data: { ok: critical.length === 0, checks }, text, exitCode: critical.length ? 1 : 0 }
    },
  },
  {
    name: "setup",
    summary: "Install or upgrade gbench (uv tool, Python 3.12 managed by uv)",
    opts: [{ name: "print", type: "boolean", description: "Only print the command" }],
    async run(ctx) {
      const cmd = installCommand()
      if (ctx.args.print) return { data: { command: cmd }, text: cmd.join(" ") }
      if (!(await which("uv"))) throw new CliError("gbench_missing", "uv is not installed", { hint: "curl -LsSf https://astral.sh/uv/install.sh | sh" })
      ctx.say(`$ ${cmd.join(" ")}`)
      const r = await runProc(cmd[0] as string, cmd.slice(1), { timeoutMs: 1_800_000 })
      if (r.code !== 0) throw new CliError("gbench_missing", "gbench install failed", { data: { output: (r.stderr || r.stdout).slice(-2000) } })
      const info = await ctx.svc.gbench.load(true)
      return { data: { installed: true, version: info.capabilities.version, bin: info.install.bin }, text: `gbench ${info.capabilities.version} installed at ${info.install.bin}` }
    },
  },
  {
    name: "schema",
    summary: "JSON Schemas of commands (input/output) and the error codes",
    opts: [{ name: "command", type: "list", positional: true, description: "Command name (omit for all)" }],
    async run(ctx) {
      const words = (ctx.args.command as string[] | undefined) ?? []
      if (words.length) {
        const found = findCommand(words)
        if (!found) throw new CliError("not_found", `unknown command "${words.join(" ")}"`)
        return { data: schemaOf(found.cmd) }
      }
      return { data: { schema_version: SCHEMA_VERSION, error_codes: ERROR_CODES, exit_codes: { "0": "ok", "1": "verdict failed (gate, golden)", "2": "config, validation or harness error", "124": "timeout" }, commands: allCommands().map(schemaOf) } }
    },
  },
  {
    name: "suites",
    summary: "gbench's catalog: pillars, suites (with runtime class), golden tasks",
    opts: [
      { name: "pillar", type: "string", description: "Filter by pillar name (substring)" },
      { name: "search", alias: "s", type: "string", description: "Filter by suite name (substring)" },
      { name: "explain", type: "string", description: "One suite: what it measures and how to read each metric" },
    ],
    async run(ctx) {
      const { classOf } = await import("../../runtime/requirements.ts")
      const { suiteDoc } = await import("../../gbench/suite-docs.ts")
      const explain = ctx.args.explain as string | undefined
      if (explain) {
        const d = suiteDoc(explain)
        if (!d) throw new CliError("not_found", `no notes for suite ${explain}`, { hint: "gbt suites" })
        const m = (x: { name: string; meaning: string; range?: string; better?: string }) => `  ${x.name}${x.range ? ` (${x.range}` : ""}${x.better ? `${x.range ? ", " : " ("}${x.better} is better)` : x.range ? ")" : ""}\n    ${x.meaning}`
        const text = [d.title, "", d.summary, "", "Headline", m(d.headline), ...(d.metrics.length ? ["", "Also reported", ...d.metrics.map(m)] : []), ...(d.notes ? ["", `Note: ${d.notes}`] : []), ...(d.upstream ? [`Upstream: ${d.upstream}`] : [])].join("\n")
        return { data: { ...d, needs: classOf(d.name) }, text }
      }
      const { catalog } = await ctx.svc.gbench.load()
      const p = (ctx.args.pillar as string | undefined)?.toLowerCase()
      const q = (ctx.args.search as string | undefined)?.toLowerCase()
      const suites = catalog.suites
        .filter((s) => (!p || s.pillar?.toLowerCase().includes(p)) && (!q || s.name.includes(q)))
        .map((s) => ({ name: s.name, pillar: s.pillar, in_evals_all: s.inEvalsAll, tools: s.tools, provenance: s.provenance, synced: s.synced, needs: classOf(s.name), title: suiteDoc(s.name)?.title, headline_metric: suiteDoc(s.name)?.headline.name }))
      const text = suites.map((s) => `${s.name.padEnd(26)} ${(s.needs === "http" ? "" : s.needs).padEnd(8)} ${s.tools ? "[tools] " : "        "}${s.pillar ?? ""}${s.in_evals_all ? "" : "  (named only)"}`).join("\n")
      return { data: suites, list: suites, text: `${text}\n\n${suites.length} suites · golden tasks: ${catalog.golden.length} · pillars: ${catalog.pillars.map((x) => x.name).join(" / ")}` }
    },
  },
)
