// Parses `gbench --preflight` (a text table) and the `[INFRA REQUIRED]` lines
// gbench logs during a run. This is the source of truth for "can this suite run
// here?"; gbtui's own requirement table is only a hint for choosing a runtime.

export interface PreflightCheck {
  name: string
  ok: boolean
  /** gbench truncates long reasons with "..."; `truncated` says so. */
  reason: string
  truncated: boolean
  /** True for host-level checks (disk, docker daemon, endpoint), false for suites. */
  global: boolean
  /** Image named in the reason, when the check failed for a missing image. */
  missingImage?: string
  /** Docs page for the suite in gbench's repository. */
  docsUrl?: string
}

export interface PreflightReport {
  passed: number
  failed: number
  checks: PreflightCheck[]
  /** False when no table was recognised (format drift or crash). */
  parsed: boolean
}

const HEADLINE = /PREFLIGHT:\s*(\d+)\s+PASS,\s*(\d+)\s+FAIL(?:\s*\((\d+) suites?,\s*(\d+) global)?/
const IMAGE = /image '([^']+)'/
const SUITE_NAME = /^[a-z0-9][a-z0-9_]*$/

export function suiteDocsUrl(suite: string): string {
  return `https://github.com/google-deepmind/gbench/blob/main/docs/evals/${suite}.md`
}

export function parsePreflight(output: string, knownSuites: readonly string[] = []): PreflightReport {
  const lines = output.split(/\r?\n/)
  const head = lines.findIndex((l) => HEADLINE.test(l))
  const report: PreflightReport = { passed: 0, failed: 0, checks: [], parsed: false }
  if (head < 0) return report
  const m = lines[head]?.match(HEADLINE)
  report.passed = Number(m?.[1] ?? 0)
  report.failed = Number(m?.[2] ?? 0)
  // Column widths come from the dashes row under the header.
  const dashIdx = lines.findIndex((l, i) => i > head && /^\s*-{3,}(\s+-{3,})+\s*$/.test(l))
  if (dashIdx < 0) return report
  const dashes = lines[dashIdx] ?? ""
  const starts: number[] = []
  for (const mm of dashes.matchAll(/-+/g)) starts.push(mm.index ?? 0)
  const col = (line: string, i: number) =>
    line.slice(starts[i] ?? 0, i + 1 < starts.length ? starts[i + 1] : undefined).trim()
  const known = new Set(knownSuites)
  for (let i = dashIdx + 1; i < lines.length; i++) {
    const line = lines[i] ?? ""
    if (!line.trim()) break
    const name = col(line, 0)
    const result = col(line, 1).toUpperCase()
    const reason = starts.length > 2 ? line.slice(starts[2]).trim() : ""
    if (!name || (result !== "PASS" && result !== "FAIL")) continue
    const isSuite = known.size ? known.has(name) : SUITE_NAME.test(name)
    report.checks.push({
      name,
      ok: result === "PASS",
      reason,
      truncated: reason.endsWith("..."),
      global: !isSuite,
      missingImage: reason.match(IMAGE)?.[1],
      docsUrl: isSuite ? suiteDocsUrl(name) : undefined,
    })
  }
  report.parsed = report.checks.length > 0
  return report
}

export interface InfraRequired {
  suite: string
  reason: string
}

/** `[INFRA REQUIRED] <suite> cannot run ...: <reason>` lines from a run log. */
export function parseInfraRequired(output: string): InfraRequired[] {
  const out: InfraRequired[] = []
  for (const m of output.matchAll(/\[INFRA REQUIRED\]\s+(\S+)\s+cannot run[^:]*:\s*(.+)/g)) {
    if (m[1]) out.push({ suite: m[1], reason: (m[2] ?? "").trim() })
  }
  return out
}
