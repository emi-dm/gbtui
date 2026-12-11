// Parses gbench's human-readable catalog (`gbench --list all`,
// `gbench --eval-provenance`). gbench has no JSON catalog, so the parser is
// tolerant: unknown lines are ignored, and every section degrades on its own
// (recorded in `degraded`) instead of failing the whole catalog.

export interface Pillar {
  /** Position as printed by gbench (1-based). */
  index: number
  name: string
  suites: string[]
  /** Suites that run only when named (marked with `*`). */
  namedOnly: string[]
}

export interface Suite {
  name: string
  /** Date it was last reconciled with its upstream, e.g. "2026-10-10.2". */
  synced?: string
  /** "pinned" | "date-only" | "unverified" | anything newer gbench prints. */
  provenance?: string
  /** Sends native tools (a local run needs --tool-call-parser). */
  tools: boolean
  pillar?: string
  inEvalsAll: boolean
  /** Upstream revision or checksum from --eval-provenance. */
  upstreamRef?: string
}

export interface GoldenTask {
  id: string
  category: string
  description: string
}

export interface Preset {
  name: string
  description: string
}

export interface Catalog {
  pillars: Pillar[]
  suites: Suite[]
  golden: GoldenTask[]
  presets: Preset[]
  /** Sections whose format was not recognised. */
  degraded: string[]
}

type Section = "none" | "pillars" | "suites" | "presets" | "golden" | "other"

function sectionOf(line: string): Section | undefined {
  if (/^Built-in pillars\b/i.test(line)) return "pillars"
  if (/^Built-in eval suites\b/i.test(line)) return "suites"
  if (/^Presets\b/i.test(line)) return "presets"
  if (/^Golden Set tasks\b/i.test(line)) return "golden"
  if (/^[A-Z][A-Za-z ]+[(:]/.test(line) && !line.startsWith(" ")) return "other"
  return undefined
}

const PILLAR_HEAD = /^ {2}(\d+)\.\s+(.+?)\s{2,}\((.*)\)\s*$/
const SUITE_ROW = /^ {2}([a-z0-9][a-z0-9_]*)\s{2,}(.*)$/
const SYNCED = /^(\d{4}-\d{2}-\d{2}(?:\.\d+)?)\s+(\S+)\s*(.*)$/
const NOT_IN_ALL = /\(runs only when named[^)]*\)|\(not in --evals all\)/

function parseSuiteRest(name: string, rest: string): Suite {
  const suite: Suite = { name, tools: false, inEvalsAll: true }
  let r = rest.trim()
  if (r.startsWith("unverified")) {
    suite.provenance = "unverified"
    r = r.slice("unverified".length).trim()
  } else {
    const m = r.match(SYNCED)
    if (m) {
      suite.synced = m[1]
      suite.provenance = m[2]
      r = (m[3] ?? "").trim()
    }
  }
  if (r.startsWith("[tools]")) {
    suite.tools = true
    r = r.slice("[tools]".length).trim()
  }
  if (NOT_IN_ALL.test(r)) suite.inEvalsAll = false
  const pillar = r.replace(NOT_IN_ALL, "").replace(NOT_IN_ALL, "").trim()
  if (pillar) suite.pillar = pillar.replace(/^\d+\.\s*/, "")
  return suite
}

export function parseList(text: string): Catalog {
  const catalog: Catalog = { pillars: [], suites: [], golden: [], presets: [], degraded: [] }
  let section: Section = "none"
  let pendingPillar: Pillar | undefined
  const seen = new Set<Section>()
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/\s+$/, "")
    if (!line) continue
    const next = sectionOf(line)
    if (next) {
      section = next
      seen.add(next)
      pendingPillar = undefined
      continue
    }
    switch (section) {
      case "pillars": {
        const head = line.match(PILLAR_HEAD)
        if (head) {
          pendingPillar = { index: Number(head[1]), name: head[2] ?? "", suites: [], namedOnly: [] }
          catalog.pillars.push(pendingPillar)
        } else if (pendingPillar && /^ {4,}\S/.test(line)) {
          for (const token of line.trim().split(/\s+/)) {
            const named = token.endsWith("*")
            const id = named ? token.slice(0, -1) : token
            pendingPillar.suites.push(id)
            if (named) pendingPillar.namedOnly.push(id)
          }
        }
        break
      }
      case "suites": {
        if (/^ {2}(columns:|NB\b)/.test(line)) break
        const row = line.match(SUITE_ROW)
        if (row?.[1]) catalog.suites.push(parseSuiteRest(row[1], row[2] ?? ""))
        break
      }
      case "presets": {
        const m = line.match(/^ {2}(\S+)\s+(.*)$/)
        if (m?.[1]) catalog.presets.push({ name: m[1], description: (m[2] ?? "").trim() })
        break
      }
      case "golden": {
        const m = line.match(/^ {2}(\S+)\s{2,}(\S+)\s*(.*)$/)
        if (m?.[1]) catalog.golden.push({ id: m[1], category: m[2] ?? "", description: (m[3] ?? "").trim() })
        else {
          const id = line.trim().split(/\s+/)[0]
          if (id) catalog.golden.push({ id, category: "", description: "" })
        }
        break
      }
      default:
        break
    }
  }
  // A suite listed in a pillar but missing from the suites table (format drift)
  // still shows up, so the UI never loses a runnable name.
  const known = new Set(catalog.suites.map((s) => s.name))
  for (const p of catalog.pillars) {
    for (const s of p.suites) {
      if (!known.has(s)) {
        catalog.suites.push({ name: s, tools: false, pillar: p.name, inEvalsAll: !p.namedOnly.includes(s) })
        known.add(s)
      }
    }
  }
  if (!seen.has("pillars") || catalog.pillars.length === 0) catalog.degraded.push("pillars")
  if (!seen.has("suites") || catalog.suites.length === 0) catalog.degraded.push("suites")
  if (!seen.has("golden")) catalog.degraded.push("golden")
  if (!seen.has("presets")) catalog.degraded.push("presets")
  return catalog
}

/** Adds the upstream reference column of `gbench --eval-provenance` to the suites. */
export function mergeProvenance(catalog: Catalog, provenanceText: string): Catalog {
  const byName = new Map(catalog.suites.map((s) => [s.name, s]))
  for (const line of provenanceText.split(/\r?\n/)) {
    const m = line.match(/^ {2}([a-z0-9][a-z0-9_]*)\s{2,}(\S+)\s{2,}(\S+)\s{2,}(.*)$/)
    if (!m?.[1]) continue
    const suite = byName.get(m[1])
    if (!suite) continue
    suite.synced ??= m[2]
    suite.provenance ??= m[3]
    suite.upstreamRef = (m[4] ?? "").trim()
  }
  return catalog
}

export function pillarOf(catalog: Catalog, suite: string): string | undefined {
  return catalog.suites.find((s) => s.name === suite)?.pillar
}

/** Short label for a pillar: "CODING & ALGORITHMIC DESIGN" → "coding". */
export function pillarKey(name: string): string {
  return (name.toLowerCase().match(/[a-z]+/) ?? [name.toLowerCase()])[0]
}

/**
 * The pillar a query names: its number (as gbench prints it), its short key
 * ("coding", "math", "tool", "long", "multimodal", "general") or any substring.
 */
export function findPillar(cat: Catalog, query: string): Pillar | undefined {
  const q = query.trim().toLowerCase()
  if (!q) return undefined
  if (/^\d+$/.test(q)) return cat.pillars.find((p) => p.index === Number(q))
  return cat.pillars.find((p) => pillarKey(p.name) === q) ?? cat.pillars.find((p) => p.name.toLowerCase().includes(q))
}

/** The suites a pillar runs with `--evals all` (named-only suites are left out). */
export function suitesOfPillar(p: Pillar): string[] {
  return p.suites.filter((s) => !p.namedOnly.includes(s))
}
