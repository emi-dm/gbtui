// gbtui's documentation as one self-contained HTML file (logo and mascots
// inlined once as CSS data URIs), so it opens from the TUI (`w`) or `gbt docs`
// with no server and no network, and also ships as docs/index.html.
//
// It is a small single-page site: every page is a <section data-route> and a
// hash router (#/, #/quick-start, #/benchmarks/<suite>, …) shows one at a time,
// with a sidebar menu, a search box that filters it, and a light/dark toggle.
// The benchmark pages are built from suite-docs.ts and, when gbench is
// installed, its live catalog (pillars, what each suite needs).

import { DOCS_IMAGES } from "../assets.ts"
import { pillarKey } from "../gbench/catalog.ts"
import { SUITE_DOCS, type MetricDoc, type SuiteDoc } from "../gbench/suite-docs.ts"

export interface DocsInput {
  version: string
  gbenchVersion?: string
  /** Pillar → suite names, in gbench's order. */
  pillars?: { name: string; suites: string[] }[]
  needs?: (suite: string) => string
  tools?: (suite: string) => boolean
  commands?: { name: string; summary: string }[]
}

type Img = keyof typeof DOCS_IMAGES

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")
/** An inlined image: drawn by a CSS class so each PNG is in the file once. */
const img = (k: Img, alt: string, cls = "") => `<i class="im im-${k} ${cls}" role="img" aria-label="${esc(alt)}"></i>`
const code = (s: string) => `<pre><code>${esc(s)}</code></pre>`
const tbl = (head: string[], rows: string[][]) =>
  `<div class="tw"><table><thead><tr>${head.map((h) => `<th>${h}</th>`).join("")}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`

const NEEDS: Record<string, string> = { http: "HTTP only", linux: "Linux sandbox", docker: "grader containers", special: "host only" }

/** "CODING & ALGORITHMIC DESIGN" → "Coding & algorithmic design"; other names unchanged. */
const pretty = (name: string) => (name === name.toUpperCase() ? name.charAt(0) + name.slice(1).toLowerCase() : name)

// ── icons (24×24, stroked) ─────────────────────────────────────────────────
const ICONS: Record<string, string> = {
  grid: '<rect x="3.5" y="3.5" width="7" height="7" rx="1.6"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.6"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.6"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.6"/>',
  layers: '<path d="M12 3 3 8l9 5 9-5-9-5z"/><path d="m3 12.5 9 5 9-5"/><path d="m3 17 9 5 9-5" opacity=".55"/>',
  gauge: '<path d="M4 16a8 8 0 1 1 16 0"/><path d="m12 16 4.5-5"/><circle cx="12" cy="16" r="1.4"/>',
  braces: '<path d="M8.5 4C6 4 6.5 7 6.5 9S5 12 3.5 12C5 12 6.5 13 6.5 15s-.5 5 2 5"/><path d="M15.5 4c2.5 0 2 3 2 5s1.5 3 3 3c-1.5 0-3 1-3 3s.5 5-2 5"/>',
  pulse: '<path d="M3 12h4l2.5-6 4 12 2.5-6H21"/>',
  shield: '<path d="M12 3 4.5 6v6c0 4.6 3.2 7.8 7.5 9 4.3-1.2 7.5-4.4 7.5-9V6L12 3z"/><path d="m8.7 12.2 2.3 2.3 4.4-4.6"/>',
  box: '<path d="M3.5 7.5 12 3.5l8.5 4v9L12 20.5l-8.5-4v-9z"/><path d="m3.5 7.5 8.5 4 8.5-4M12 11.5v9"/>',
  server: '<rect x="3.5" y="4" width="17" height="7" rx="2"/><rect x="3.5" y="13" width="17" height="7" rx="2"/><path d="M7.5 7.5h.01M7.5 16.5h.01M11 7.5h6M11 16.5h6"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/>',
  moon: '<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/>',
}
const icon = (k: string, cls = "ic") => `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[k]}</svg>`

// ── benchmarks ─────────────────────────────────────────────────────────────
interface Group {
  name: string
  key: string
  suites: SuiteDoc[]
}

function groupsOf(i: DocsInput): Group[] {
  const seen = new Set<string>()
  const groups: Group[] = []
  for (const p of i.pillars ?? []) {
    const suites = p.suites.map((s) => SUITE_DOCS[s]).filter((d): d is SuiteDoc => !!d && !seen.has(d.name))
    suites.forEach((d) => seen.add(d.name))
    if (suites.length) groups.push({ name: pretty(p.name), key: pillarKey(p.name), suites })
  }
  const rest = Object.values(SUITE_DOCS).filter((d) => !seen.has(d.name)).sort((a, b) => a.name.localeCompare(b.name))
  if (rest.length) groups.push({ name: i.pillars?.length ? "Named only" : "All suites", key: i.pillars?.length ? "named" : "all", suites: rest })
  return groups
}

const needsChip = (i: DocsInput, s: string) => {
  const n = i.needs?.(s)
  return n ? `<span class="chip n-${esc(n)}">${esc(NEEDS[n] ?? n)}</span>` : ""
}
const chips = (i: DocsInput, s: string) => `${needsChip(i, s)}${i.tools?.(s) ? '<span class="chip">native tools</span>' : ""}`

function suiteCard(d: SuiteDoc, i: DocsInput): string {
  return `<a class="sc" href="#/benchmarks/${d.name}" data-search="${esc(`${d.name} ${d.title} ${d.summary} ${[d.headline, ...d.metrics].map((m) => m.name).join(" ")}`.toLowerCase())}">
<span class="sc-h"><code>${esc(d.name)}</code><span class="chips">${chips(i, d.name)}</span></span>
<span class="sc-t">${esc(d.title)}</span><span class="sc-p">${esc(d.summary)}</span>
<span class="sc-m"><b>${esc(d.headline.name)}</b>${d.metrics.length ? ` + ${d.metrics.length} more metric${d.metrics.length > 1 ? "s" : ""}` : ""}</span></a>`
}

function metricRow(m: MetricDoc, head: boolean): string {
  const dir = m.better ? `<span class="dir ${m.better}">${m.better === "higher" ? "↑ higher is better" : "↓ lower is better"}</span>` : ""
  return `<div class="mrow${head ? " head" : ""}"><div class="mk"><code>${esc(m.name)}</code>${head ? '<span class="badge">headline</span>' : ""}</div>
<div class="mv"><p>${esc(m.meaning)}</p><div class="mt">${m.range ? `<span class="rng">${esc(m.range)}</span>` : ""}${dir}</div></div></div>`
}

function suitePage(d: SuiteDoc, g: Group, i: DocsInput, prev?: SuiteDoc, next?: SuiteDoc): string {
  return page(`/benchmarks/${d.name}`, d.name, `<nav class="crumbs"><a href="#/benchmarks">Benchmarks</a><span>›</span><a href="#/benchmarks?pillar=${g.key}">${esc(g.name)}</a></nav>
<header class="ph"><h1><code class="big">${esc(d.name)}</code></h1><p class="sub">${esc(d.title)}</p><div class="chips">${chips(i, d.name)}</div></header>
<p class="lead">${esc(d.summary)}</p>
<h2 class="h2s">Metrics</h2>
<div class="metrics">${metricRow(d.headline, true)}${d.metrics.map((m) => metricRow(m, false)).join("")}</div>
${d.notes ? `<div class="callout warn"><b>How to read it.</b> ${esc(d.notes)}</div>` : ""}
${d.upstream ? `<p class="up">Upstream: ${esc(d.upstream)}</p>` : ""}
<h2 class="h2s">Try it</h2>
${code(`gbt run --evals ${d.name} --eval-limit 20\ngbt suites --explain ${d.name}`)}
<nav class="pager">${prev ? `<a href="#/benchmarks/${prev.name}"><small>← previous</small><code>${esc(prev.name)}</code></a>` : "<span></span>"}${next ? `<a class="nx" href="#/benchmarks/${next.name}"><small>next →</small><code>${esc(next.name)}</code></a>` : ""}</nav>`)
}

function benchmarksPage(i: DocsInput, groups: Group[]): string {
  const n = Object.keys(SUITE_DOCS).length
  const nav = groups.map((g) => `<a href="#/benchmarks?pillar=${g.key}">${esc(g.name)} <b>${g.suites.length}</b></a>`).join("")
  return page("/benchmarks", "Benchmarks", `${ph("Reference", "Benchmarks & their metrics", `What each of the ${n} suites measures, the number gbench reports as its score (the <b class="hl">headline</b>), and what else it records. Open a suite for its metrics explained. The same notes are in the TUI (Suites, <kbd>7</kbd>) and in <code>gbt suites --explain &lt;suite&gt;</code>. Scores are gbench's own and on gbench's scale: most are percentages, but some aren't (CIDEr, WB-score, BLEU, AP).`)}
<div class="filter">${icon("search")}<input id="q" type="search" placeholder="Filter ${n} suites: name, task, metric…" autocomplete="off"><span id="count"></span></div>
<nav class="pills">${nav}</nav>
${groups.map((g) => `<section class="pillar" id="pillar-${g.key}"><h2 class="ptitle">${esc(g.name)}<small>${g.suites.length} suites</small></h2><div class="sgrid">${g.suites.map((d) => suiteCard(d, i)).join("")}</div></section>`).join("")}`)
}

// ── page scaffolding ───────────────────────────────────────────────────────
const page = (route: string, title: string, body: string, cls = "") => `<section class="page${cls ? ` ${cls}` : ""}" data-route="${route}" data-title="${esc(title)}" hidden>${body}</section>`
const ph = (eyebrow: string, title: string, lead?: string) => `<header class="ph"><div class="eyebrow">${eyebrow}</div><h1>${title}</h1>${lead ? `<p class="lead">${lead}</p>` : ""}</header>`

/** The guide's reading order, for the prev/next links at the bottom of each page. */
const ORDER: [string, string][] = [
  ["/", "Overview"],
  ["/quick-start", "Quick start"],
  ["/tui", "The TUI"],
  ["/endpoints", "Endpoints & local engines"],
  ["/reasoning", "Reasoning budget"],
  ["/runtimes", "Runtimes"],
  ["/images", "Images & infrastructure"],
  ["/agents", "Agents & CLI"],
  ["/contract", "How gbtui talks to gbench"],
  ["/benchmarks", "Benchmarks"],
  ["/results", "Reading results"],
]
function pager(route: string): string {
  const k = ORDER.findIndex(([r]) => r === route)
  const p = ORDER[k - 1]
  const n = ORDER[k + 1]
  return `<nav class="pager">${p ? `<a href="#${p[0]}"><small>← previous</small>${esc(p[1])}</a>` : "<span></span>"}${n ? `<a class="nx" href="#${n[0]}"><small>next →</small>${esc(n[1])}</a>` : ""}</nav>`
}

// ── terminal mockups (illustrative, HTML/CSS only) ─────────────────────────
const term = (title: string, body: string, cls = "") => `<div class="term ${cls}"><div class="tb"><i></i><i></i><i></i><span>${title}</span></div><div class="tbody">${body}</div></div>`
const bar = (pct: number) => `<span class="pb"><i style="width:${pct}%"></i></span>`

function observatory(): string {
  const tabs = ["1 New run", "2 Observatory", "3 Approvals", "4 Endpoints", "5 Results", "6 Leaderboard", "7 Suites"]
  const prog = (s: string, pct: number, right: string) => `<div class="l"><span class="w10">${s}</span>${bar(pct)} <span class="c-u">${right}</span></div>`
  const nb = (t: string, who: string, mark: string, model: string, rt: string, what: string, tail: string) =>
    `<div class="l"><span class="c-f">${t}</span> <span class="who ${who === "you" ? "c-s" : "c-o"}">▌${who}</span> ${mark} <span class="c-t">${model}</span> <span class="rt">▐${rt}▌</span> ${what}  ${tail}</div>`
  return term(
    "gbt — Observatory",
    `<div class="tabs">${tabs.map((t, n) => `<span${n === 1 ? ' class="on"' : ""}>${t}</span>`).join("")}<span class="live">◉ 2 live</span></div>
<div class="tgrid"><div class="pane"><h6>live runs</h6>
<div class="l sel"><span class="c-s">⠹</span> <span class="c-s">you</span>     <span class="c-t">lfm3-1.7b-nvfp4</span>  <span class="rt">sbx</span></div>
<div class="l"><span class="c-s">⠼</span> <span class="c-o">claude</span>  <span class="c-t">qwen3-4b-q4</span>      <span class="rt">docker</span></div>
<div class="l"><span class="c-m">●</span> <span class="c-o">codex</span>   <span class="c-t">gemma-3-12b</span>      <span class="c-m">done</span></div>
<div class="l"><span class="c-r">●</span> <span class="c-s">you</span>     <span class="c-t">edm-i3-8b</span>        <span class="c-r">error</span></div></div>
<div class="pane"><h6>lfm3-1.7b-nvfp4 · 3 suites · thinking · budget 2048</h6>
${prog("gsm8k", 82, "164/200  acc 71.3 %")}
${prog("ifeval", 40, "216/541")}
${prog("humaneval", 6, " 10/164")}
<div class="l c-f">adapter 127.0.0.1:11439 · 3 replies cut at budget</div></div></div>
<div class="pane nbk"><h6>lab notebook</h6>
${nb("10:18", "claude", '<span class="c-m">✓</span>', "qwen3-4b…", "docker", "mmlu_pro", '<span class="c-m">71.4 %</span> <span class="c-f">· 6m12s</span>')}
${nb("10:19", "you", '<span class="c-s">▸</span>', "lfm3-1.7b…", "sbx", "gsm8k · ifeval · humaneval", '<span class="c-u">started · 20 samples each</span>')}
${nb("10:20", "you", '<span class="c-g">⬡</span>', "lfm3-1.7b…", "sbx", "cyberseceval", '<span class="c-g">image built in the sandbox</span> <span class="c-f">· 2m40s</span>')}
${nb("10:21", "you", '<span class="c-r">✗</span>', "edm-i3…", "sbx", "gsm8k · cyberseceval", '<span class="c-r">harness error</span> <span class="c-f">· 20s</span>')}</div>
<div class="sbar"><span><kbd>?</kbd> keys</span><span><kbd>t</kbd> theme</span><span><kbd>w</kbd> docs</span><span><kbd>Enter</kbd> open run</span></div>`,
    "big",
  )
}

function picker(): string {
  const row = (on: boolean, s: string, tag = "") => `<div class="l"><span class="${on ? "c-o b" : "c-f"}">${on ? "◉" : "○"}</span> <span class="w14${on ? " c-t" : " c-u"}">${s}</span>${tag}</div>`
  const dock = ' <span class="tg c-r">docker</span>'
  const lin = ' <span class="tg c-s">linux</span>'
  return term(
    "gbt — New run · suites",
    `<div class="l"><span class="c-v b">▾ CODING &amp; ALGORITHMIC DESIGN</span>   <span class="c-u">3/12</span></div>
${row(true, "lcb", lin)}${row(true, "multipl_e", dock)}${row(true, "cruxeval", lin)}${row(false, "codeforces", dock)}${row(false, "swe_bench_pro", dock)}
<div class="l"><span class="c-v b">▸ MATHEMATICS &amp; PROOFS</span>        <span class="c-u">2/7</span></div>
<div class="l"><span class="c-v b">▸ TOOL USE &amp; AGENTIC</span>           <span class="c-u">0/29</span></div>
<div class="sbar"><span><kbd>Space</kbd> pick</span><span><kbd>p</kbd> whole pillar</span><span><kbd>Enter</kbd> run</span></div>`,
  )
}

function endpointsTerm(): string {
  const row = (dot: string, load: boolean, act: boolean, name: string, eng: string, sel = false) =>
    `<div class="l${sel ? " sel" : ""}">${dot} <span class="c-s">${load ? "▴" : " "}</span> <span class="c-g">${act ? "✦" : " "}</span> <span class="w18 c-t">${name}</span><span class="c-u">${eng}</span></div>`
  return term(
    "gbt — Endpoints",
    `${row('<span class="c-m">●</span>', true, true, "lfm3-1.7b-nvfp4", "ollama", true)}
${row('<span class="c-m">●</span>', true, false, "qwen3-4b-q4", "lm studio")}
${row('<span class="c-m">●</span>', false, false, "gemma-3-12b", "llama.cpp")}
${row('<span class="c-r">●</span>', false, false, "openrouter-kimi", "api · key from env")}
${row('<span class="c-f">○</span>', false, false, "vllm-box", "checking…")}
<div class="l c-f">──────────────────────────────────────</div>
<div class="l"><span class="c-m">● serving</span> · <span class="c-s">▴ loaded in memory</span> · <span class="c-g">✦ active</span></div>
<div class="l c-u">tokenizer LiquidAI/LFM3-1.7B · budget 2048</div>
<div class="sbar"><span><kbd>a</kbd> add</span><span><kbd>T</kbd> tokenizer</span><span><kbd>R</kbd> reasoning</span></div>`,
  )
}

function infraDialog(): string {
  return term(
    "gbt — New run",
    `<div class="dlg"><div class="dh">Missing before this run · <span class="c-s">sbx</span> (inside the sandbox)</div>
<div class="l c-u">built from gbench's repo, never pulled:</div>
<div class="l"><span class="c-g">⬡</span> <span class="w14 c-t">cyberseceval</span><span class="c-u">1 image</span></div>
<div class="l"><span class="c-g">⬡</span> <span class="w14 c-t">multipl_e</span><span class="c-u">2 images</span></div>
<div class="l"><span class="c-r">!</span> <span class="w14 c-t">codeforces</span><span class="c-u">manual: tests mirror</span></div>
<div class="l c-f">build hosts allowed only after you accept</div>
<div class="keys"><span><kbd>y</kbd> build &amp; run</span><span><kbd>s</kbd> run anyway</span><span><kbd>Esc</kbd> cancel</span></div></div>`,
  )
}

function budgetTerm(): string {
  return term(
    "gsm8k · reply 37 · reasoning budget 2048",
    `<div class="l"><span class="w10 c-u">thinking</span><span class="pb full"><i></i><em></em></span> <span class="c-t">2048</span><span class="c-f"> / 2048 tok</span></div>
<div class="l"><span class="c-g">✂ budget reached</span> <span class="c-u">→ end message appended:</span></div>
<div class="l c-o">  “…I have to give the solution based on the</div>
<div class="l c-o">   thinking directly now.”</div>
<div class="l"><span class="w10 c-u">answer</span><span class="c-t">The total is 18.</span>  <span class="c-m">✓ scored</span></div>
<div class="l c-f">──────────────────────────────────────────</div>
<div class="l"><span class="c-f">without a budget:</span> <span class="c-r">7,912 tok of thinking · cut · ✗</span></div>`,
  )
}

function sandboxViz(): string {
  return `<div class="sbx" role="img" aria-label="gbench runs inside a Docker Sandboxes microVM with its own Docker">
<div class="lay host"><span class="lt">your machine</span>
<div class="lay vm"><span class="lt">${icon("shield", "ic sm")} Docker Sandboxes microVM · <code>sbx</code></span>
<div class="lay dk"><span class="lt">${icon("box", "ic sm")} its own Docker</span><div class="ctrs"><i>gbench</i><i>grader</i><i>harness</i><i>model-written code</i></div></div>
<div class="net"><b>network</b> Hugging Face · PyPI · your endpoints — <em>this sandbox only</em></div></div>
<div class="sock">✓ your Docker socket is never mounted</div></div></div>`
}

function agentTerm(): string {
  return term(
    "claude code · driving gbt",
    `<div class="l"><span class="c-o">claude ▸</span> <span class="c-t">gbt run --evals cyberseceval --background --json</span></div>
<div class="l c-u">{"ok":false,"error":{"code":"<span class="c-r">infra_missing</span>",</div>
<div class="l c-u"> "hint":"ask the person, then re-run with --build-images"}}</div>
<div class="l"><span class="c-o">claude ▸</span> cyberseceval needs 1 grader image in sbx. Build it?</div>
<div class="l"><span class="c-s">you    ▸</span> <span class="c-t">yes</span></div>
<div class="l"><span class="c-o">claude ▸</span> <span class="c-t">gbt run … --build-images --background --json</span></div>
<div class="l c-u">{"ok":true,"data":{"job_id":"<span class="c-m">j_7f3a</span>","status":"running"}}</div>
<div class="l"><span class="c-m">◉</span> <span class="c-u">live in the Observatory, tagged</span> <span class="c-o">claude</span><span class="cur"></span></div>`,
  )
}

function gateTerm(): string {
  const r = (s: string, a: string, b: string, dd: string, ok: boolean) => `<div class="l"><span class="w14 c-t">${s}</span><span class="w10">${a}</span><span class="w10">${b}</span><span class="${ok ? "c-m" : "c-r"}">${dd}  ${ok ? "✓" : "✗"}</span></div>`
  return term(
    "gbt gate",
    `<div class="l"><span class="c-f">$</span> <span class="c-t">gbt gate nightly-1204 nightly-1211 --max-drop 1</span></div>
<div class="l c-f"><span class="w14">suite</span><span class="w10">baseline</span><span class="w10">candidate</span>Δ</div>
${r("gsm8k", "71.3", "72.0", "+0.7", true)}${r("ifeval", "64.8", "65.1", "+0.3", true)}${r("mmlu_pro", "52.6", "52.1", "−0.5", true)}${r("humaneval", "48.2", "45.9", "−2.3", false)}
<div class="l"><span class="c-r b">✗ gate failed</span> <span class="c-u">humaneval dropped 2.3 &gt; 1 · exit 1</span></div>
<div class="l c-f">same scaffold_id on both sides ✓ comparable</div>`,
  )
}

function metricViz(i: DocsInput): string {
  const d = SUITE_DOCS.ifeval ?? Object.values(SUITE_DOCS)[0]
  if (!d) return ""
  return `<a class="mviz" href="#/benchmarks/${d.name}"><div class="mviz-h"><code>${esc(d.name)}</code><span class="chips">${chips(i, d.name)}</span></div><div class="sub">${esc(d.title)}</div>
<div class="metrics">${metricRow(d.headline, true)}${d.metrics.slice(0, 2).map((m) => metricRow(m, false)).join("")}</div>
${d.notes ? `<div class="mviz-n"><b>How to read it.</b> ${esc(d.notes)}</div>` : ""}</a>`
}

// ── home ───────────────────────────────────────────────────────────────────
function home(i: DocsInput, groups: Group[], ncmd: number): string {
  const suites = Object.values(SUITE_DOCS)
  const nSuites = suites.length
  const nMetrics = suites.reduce((n, d) => n + 1 + d.metrics.length, 0)
  const pillars = groups.filter((g) => g.key !== "named" && g.key !== "all")
  type Stat = [string, string, string]
  const stats: Stat[] = [
    [String(nSuites), "benchmark suites", "#/benchmarks"],
    ...(pillars.length ? [[String(pillars.length), "pillars", "#/benchmarks"] as Stat] : []),
    [String(nMetrics), "metrics explained", "#/benchmarks"],
    ["3", "runtimes", "#/runtimes"],
    ...(ncmd ? [[String(ncmd), "JSON commands", "#/agents"] as Stat] : []),
    ["17", "TUI themes", "#/tui"],
  ]
  // Benefit-led sections, alternating copy and visual.
  const bens: { tag: string; ic: string; h: string; p: string; pts: string[]; href: string; more: string; vis: string }[] = [
    {
      tag: "Live Observatory", ic: "pulse", h: "See every agent's run live",
      p: "Runs you start and runs your coding agents start land in one place, with progress per suite, the log and a lab notebook of every step.",
      pts: ["Tagged by who started it: you, claude, codex…", "Harness errors flagged the moment they happen", "Share a live view with <code>gbt view</code>"],
      href: "#/tui", more: "Tour the TUI", vis: observatory(),
    },
    {
      tag: "Reasoning budget", ic: "gauge", h: "Never wait on a thinking loop",
      p: "Cap the thinking, not the answer. When a reply hits its budget, gbtui stops the model, appends an end message and makes it answer from there.",
      pts: ["Per model or per run, from the TUI or the CLI", "Fixes Ollama's ignored Thinking-off switch", "Budgeted runs are tagged, so comparisons stay honest"],
      href: "#/reasoning", more: "How the adapter works", vis: budgetTerm(),
    },
    {
      tag: "Docker Sandboxes", ic: "layers", h: "Run anything safely",
      p: "Some suites run model-written code and start containers. In a Docker Sandboxes microVM they get their own Docker — never your socket — and a network rule scoped to that sandbox.",
      pts: ["<code>auto</code> picks host, docker or sbx for what you asked", "One step to set up: <code>gbt sbx init</code>", "No network rule to approve by hand"],
      href: "#/runtimes", more: "Compare the runtimes", vis: sandboxViz(),
    },
    {
      tag: "Image provisioning", ic: "box", h: "Missing images? Built for you, with your OK",
      p: "Many suites grade in images gbench never pulls. gbtui checks before the run, in the runtime it will use, and builds them from gbench at the installed commit — only when you say yes.",
      pts: ["<kbd>y</kbd> build &amp; run · <kbd>s</kbd> run anyway · <kbd>Esc</kbd> cancel", "In sbx, built inside the sandbox's own Docker", "Manual prerequisites listed, never guessed"],
      href: "#/images", more: "Images &amp; infrastructure", vis: infraDialog(),
    },
    {
      tag: "Agents-first CLI", ic: "braces", h: "Agents drive it, you stay in control",
      p: "Every command speaks versioned JSON with stable exit codes, so agents can plan, run, wait and gate. Anything that needs a person — approvals, building images — comes back to you.",
      pts: ["<code>infra_missing</code>: the agent must ask before building", "Approval policies hold runs for a human", "<code>gbt install-skill</code> teaches Claude Code, Codex and others"],
      href: "#/agents", more: "The JSON CLI", vis: agentTerm(),
    },
    {
      tag: `${nSuites} suites explained`, ic: "grid", h: "Know what every metric means",
      p: `What each of the ${nSuites} suites measures, the number gbench reports as its score, what else it records, and the pitfalls — in the docs, the TUI and <code>gbt suites --explain</code>.`,
      pts: [`${nMetrics} metrics, with range and direction`, pillars.length ? `${pillars.length} pillars: pick one whole, or hand-pick suites` : "Pick suites by name, task or metric", "What each suite needs to run, up front"],
      href: "#/benchmarks", more: "Browse the benchmarks", vis: metricViz(i),
    },
    {
      tag: "Regression gates", ic: "shield", h: "Catch regressions",
      p: "Compare runs under the same scaffold and fail a candidate that drops below its baseline. A verdict with an exit code, ready for CI or a nightly agent.",
      pts: ["<code>gbt gate --max-drop 1</code> · exit 1 on a drop", "<code>gbt compare</code> warns when runs aren't comparable", "Failing sample traces one command away"],
      href: "#/results", more: "Reading results", vis: gateTerm(),
    },
  ]
  const feats: [string, string, string, string][] = [
    ["pulse", "Live Observatory", "Every run, yours and your agents', with a lab notebook.", "#/tui"],
    ["gauge", "Reasoning budget", "An endpoint adapter caps thinking and forces an answer.", "#/reasoning"],
    ["layers", "3 runtimes", "host, Docker, or a Docker Sandboxes microVM with its own Docker.", "#/runtimes"],
    ["box", "Image provisioning", "Checks and builds grader images, with your consent.", "#/images"],
    ["braces", "JSON CLI", "Versioned envelopes, stable exit codes, background jobs.", "#/agents"],
    ["grid", `${nSuites} suites`, `${pillars.length ? `${pillars.length} pillars, ` : ""}${nMetrics} metrics explained.`, "#/benchmarks"],
    ["shield", "Regression gates", "Pass/fail verdicts between baseline and candidate.", "#/results"],
    ["server", "Local engines", "Ollama, LM Studio, llama.cpp, vLLM, SGLang, any OpenAI API.", "#/endpoints"],
  ]
  const max = Math.max(1, ...groups.map((g) => g.suites.length))
  const needCounts = new Map<string, number>()
  if (i.needs) for (const d of suites) needCounts.set(i.needs(d.name), (needCounts.get(i.needs(d.name)) ?? 0) + 1)
  const needOrder = ["http", "linux", "docker", "special"].filter((k) => needCounts.get(k))
  const mascots: [Img, string, string, string][] = [
    ["ollama", "Ollama", "pull, load, keep-alive", "#/endpoints"],
    ["lmstudio", "LM Studio", "found on its port", "#/endpoints"],
    ["localai", "llama.cpp & co.", "serve a GGUF on demand", "#/endpoints"],
    ["docker", "Docker & sbx", "isolated runs, own Docker", "#/runtimes"],
    ["agent", "Your agents", "JSON in, JSON out", "#/agents"],
  ]
  return page(
    "/",
    "Overview",
    `<div class="hero">
<div class="hero-copy">${img("logo", "gbtui logo", "hero-logo")}
<div class="kicker"><span class="dot"></span>gbtui ${esc(i.version)}${i.gbenchVersion ? ` · for gbench ${esc(i.gbenchVersion)}` : ""}</div>
<h1>A lab for watching <span class="gt">agents benchmark models</span>.</h1>
<p class="pitch">gbtui (<code>gbt</code>) is gbench's terminal UI and agent CLI. Point it at any OpenAI-compatible endpoint, pick suites, and it decides where gbench runs, builds what the suites need, and shows every run live — yours and your coding agents'.</p>
<div class="cta"><a class="btn pri" href="#/quick-start">Quick start <span>→</span></a><a class="btn" href="#/benchmarks">Browse ${nSuites} benchmarks</a></div>
</div>
<div class="hero-install"><div class="lbl">Install</div>${code("curl -fsSL https://raw.githubusercontent.com/emi-dm/gbtui/main/install.sh | bash\ngbt                    # opens the TUI")}</div>
</div>
<div class="stats">${stats.map(([n, l, h]) => `<a href="${h}"><b>${n}</b><span>${l}</span></a>`).join("")}</div>

${bens.map((b, k) => `<section class="ben${k === 0 ? " wide" : k % 2 ? "" : " rev"}"><div class="ben-copy"><div class="ben-tag"><span class="fi">${icon(b.ic)}</span>${b.tag}</div><h2>${b.h}</h2><p>${b.p}</p><ul class="ticks">${b.pts.map((t) => `<li>${t}</li>`).join("")}</ul><a class="more" href="${b.href}">${b.more} <span>→</span></a></div><div class="ben-vis">${b.vis}</div></section>`).join("\n")}
<p class="ill-note">Terminal windows on this page are illustrative mockups.</p>

<h2 class="sec-t">Everything in the box</h2>
<div class="feats">${feats.map(([ic, t, p, h]) => `<a class="feat" href="${h}"><span class="fi">${icon(ic)}</span><h3>${t}</h3><p>${p}</p></a>`).join("")}</div>

<h2 class="sec-t">The catalog at a glance</h2>
<div class="glance">
<div class="panel"><h3>Suites per pillar</h3><div class="bars">${groups.map((g) => `<a class="brow" href="#/benchmarks?pillar=${g.key}"><span class="bl">${esc(g.name)}</span><span class="bt"><i style="width:${Math.round((g.suites.length / max) * 100)}%"></i></span><b>${g.suites.length}</b></a>`).join("")}</div></div>
${needOrder.length ? `<div class="panel"><h3>What they need to run</h3><div class="needs">${needOrder.map((k) => `<div class="nd n-${k}"><b>${needCounts.get(k)}</b><span>${esc(NEEDS[k] ?? k)}</span><i style="width:${Math.round(((needCounts.get(k) ?? 0) / nSuites) * 100)}%"></i></div>`).join("")}</div><p class="small">With runtime <code>auto</code>, gbtui picks the first runtime that can run all of them. <a href="#/runtimes">How →</a></p></div>` : ""}
</div>

<h2 class="sec-t">Works with what you already run</h2>
<div class="mascots">${mascots.map(([k, t, p, h]) => `<a href="${h}">${img(k, `${t} mascot`)}<b>${t}</b><span>${p}</span></a>`).join("")}</div>

<div class="endcta"><div class="endcta-copy"><h2>Your first score in four steps.</h2><p>Install, add an endpoint, run. Open these docs any time, offline, with <code>gbt docs</code> or <kbd>w</kbd> in the TUI.</p><div class="cta"><a class="btn pri" href="#/quick-start">Quick start <span>→</span></a><a class="btn" href="#/agents">For agents</a></div></div>
<div class="endcta-code">${code("curl -fsSL https://raw.githubusercontent.com/emi-dm/gbtui/main/install.sh | bash\ngbt endpoint add --url http://127.0.0.1:11434/v1 --model lfm3:1.7b-nvfp4\ngbt run --evals gsm8k --eval-limit 20\ngbt docs")}</div></div>`,
    "home",
  )
}

// ── contract page ──────────────────────────────────────────────────────────
function contractDiagram(): string {
  const arrow = (label: string, cls = "") => `<div class="cd-ar ${cls}"><span>${label}</span></div>`
  return `<figure class="cd" aria-label="Diagram: gbtui plans a gbench run, launches it in a runtime, gbench calls the endpoint; output, exit code and result files flow back to gbtui">
<div class="cd-fwd">
<div class="cd-n cd-gb"><div class="cd-h">gbtui</div><div class="cd-chips"><span>TUI</span><span>CLI</span><span>agents · --json</span></div>
<div class="cd-sub"><b>plan</b><ul><li>flags checked against <code>gbench --help</code></li><li>argv · env · keys by name</li><li>runtime choice from suite needs</li></ul></div></div>
${arrow("argv + env")}
<div class="cd-n cd-rt"><div class="cd-h">runtime</div><div class="cd-tabs"><span><b>host</b> process</span><span><b>docker</b> run --rm</span><span><b>sbx</b> microVM</span></div>
<div class="cd-n cd-gbench"><div class="cd-h">gbench</div><span>runs suites · writes results to <code>--results-dir</code></span></div></div>
${arrow("OpenAI chat API")}
<div class="cd-n cd-ep"><div class="cd-h">endpoint</div><span>your model server</span>
<div class="cd-ad"><b>or via gbtui's adapter</b><code>127.0.0.1:11439</code><span>reasoning budget · Ollama thinking switch</span></div></div>
</div>
<div class="cd-back"><div class="cd-bh">what comes back · gbench → gbtui</div>
<div class="cd-r"><span class="cd-src">stdout + stderr lines</span><i></i><span class="cd-dst">progress · heartbeats · <code>events.jsonl</code> · <code>gbtui.log</code></span></div>
<div class="cd-r"><span class="cd-src">exit code</span><i></i><span class="cd-dst">status: <code>0</code> ok · <code>1</code> verdict_failed · <code>2</code> harness_error</span></div>
<div class="cd-r"><span class="cd-src">results dir: gbench's JSON + <code>gbtui.json</code></span><i></i><span class="cd-dst">Results · Leaderboard · <code>gbench_results.db</code></span></div>
</div></figure>`
}

function contractPage(): string {
  const c = (s: string) => `<code>${esc(s)}</code>`
  return page("/contract", "How gbtui talks to gbench", `${ph("Guide", "How gbtui talks to gbench", "gbtui never imports gbench or patches it. It runs the <code>gbench</code> CLI with flags it has checked, in the runtime it picked, then reads what gbench prints, its exit code and the files it writes. This page is that contract.")}
${contractDiagram()}
<h2 class="h2s">The contract surfaces</h2>
${tbl(["Surface", "What", "Details"], [
  ["<span class=\"dirp s\">sends</span>", "Flags", `${c("--remote-endpoint")} ${c("--models")} ${c("--served-model-id")} ${c("--tokenizer")} ${c("--results-dir")} ${c("--tags")} (${c("gbtui_run")}, ${c("quant")}, ${c("reasoning_budget")}), then the mode: ${c("--evals-only")} ${c("--evals …")} ${c("--max-output-tokens")} ${c("--eval-limit")} ${c("--eval-thinking")} …, ${c("--golden-only")}, ${c("--quality-only")}, ${c("--personal")} / ${c("--serving-only")} / ${c("--stress-test")}, and ${c("--skip-existing")} ${c("--timeout")} ${c("--dry-run")} ${c("--preflight")}. Each flag is looked up in the installed gbench's ${c("--help")} before it is emitted.`],
  ["<span class=\"dirp s\">sends</span>", "Environment", `${c("PYTHONUNBUFFERED=1")}, ${c("COLUMNS=200")}, ${c("NO_COLOR=1")} (plain, wide log lines); ${c("GBENCH_WEB_TOKEN")} removed; your Settings' gbench env. In ${c("docker")}: ${c("GBENCH_SANDBOX=required")}.`],
  ["<span class=\"dirp s\">sends</span>", "Keys, by variable name", `The endpoint's ${c("--api-key-env")} variable is copied to ${c("OPENAI_API_KEY")}. ${c("OPENAI_API_KEY")} ${c("VLLM_API_KEY")} ${c("HF_TOKEN")} ${c("GEMINI_API_KEY(S)")} reach docker/sbx as bare ${c("-e NAME")}: the value never appears on a command line, and logs are redacted.`],
  ["<span class=\"dirp s\">sends</span>", "Endpoint URL", `host: as is. docker / sbx: ${c("localhost")} / ${c("127.0.0.1")} become ${c("host.docker.internal")}. With the adapter, gbench gets ${c("http://127.0.0.1:11439/v1")} (mapped the same way) and the adapter calls your server.`],
  ["<span class=\"dirp r\">reads</span>", "Version, capabilities, catalog", `${c("gbench --version")}, ${c("--help")} (every flag, its arguments and choices), ${c("--list all")} (pillars, suites), ${c("--eval-provenance")}; cached per gbench version and install.`],
  ["<span class=\"dirp r\">reads</span>", "Checks before a run", `${c("gbench … --dry-run")} for the plan. For images, gbench's own Python checks (${c("gbench.smoke.check_suite")}, ${c("check_docker")}) run with gbench's interpreter inside the runtime.`],
  ["<span class=\"dirp r\">reads</span>", "Progress lines", `${c("Results directory:")} · ${c("Running eval: X")} · ${c("Eval [X]: 40%|…| 216/541")} · ${c("[pool] X started / finished:")} · Golden Set, Quality and performance phase lines · ${c("- ERROR -")}. Finished ${c("eval_*.json")} files in the run folder are counted too, and they are authoritative.`],
  ["<span class=\"dirp r\">reads</span>", c("[INFRA REQUIRED]"), `${c("[INFRA REQUIRED] <suite> cannot run …")} lines become one short reason per suite in the outcome (e.g. the image to build); the log keeps gbench's exact fix.`],
  ["<span class=\"dirp r\">reads</span>", "Exit code", `${c("0")} ok · ${c("1")} verdict_failed (Golden Set failing cases) · ${c("2")} harness_error, not a verdict on the model · signal or cancel: cancelled · could not start: failed_to_start.`],
  ["<span class=\"dirp r\">reads</span>", "Result files", `${c("metadata.json")} ${c("summary.json")} ${c("eval_*.json")} ${c("performance/*.json")} ${c("quality/*.json")}, including ${c("scaffold_id")} and ${c("subject_id")} to decide what can be compared. Unreadable files become warnings, not crashes.`],
  ["<span class=\"dirp g\">guarantees</span>", "gbench's files stay gbench's", `gbtui does not edit them. Its own notes (status, runtime, command, notes, tags, validity, adapter stats) go in ${c("gbtui.json")} next to them; only ${c("gbt rm")} deletes a run folder.`],
  ["<span class=\"dirp g\">guarantees</span>", "Numbers verbatim", `Scores are shown exactly as gbench wrote them, on gbench's scale. ${c("gbench_results.db")} is gbtui's SQLite mirror, rebuilt from the files (${c("gbt db sync")}); the files stay the source of truth.`],
])}
<h2 class="h2s">A run folder</h2>
${code(`<results>/<run_id>/
  gbtui.json        gbtui's notes: status, exit code, runtime, command, adapter…
  gbtui.log         the command, the runtime choice, every gbench line
  <gbench run dir>/ what gbench writes under --results-dir
    metadata.json  summary.json  eval_<suite>….json  performance/  quality/
<results>/gbench_results.db     gbtui's SQLite mirror (gbt db sync)
~/.cache/gbtui/active_runs/     live heartbeats, one per run
~/.cache/gbtui/events.jsonl     run_started · suite_started · progress · run_finished`)}
<h2 class="h2s">What can break, and how gbtui notices</h2>
<div class="cols">
<div class="card"><h3>A flag is renamed or dropped</h3><p>The argv builder finds no such flag in ${c("--help")} and stops before running: the CLI returns ${c("gbench_unsupported_flag")} (with the flag) and suggests ${c("gbt doctor")}, which also says whether this gbench version is one gbtui was tested with (${c("gbench-compat.json")}).</p></div>
<div class="card"><h3>Log wording changes</h3><p>Progress lines stop matching: the bar becomes indeterminate and the raw log is shown, while finished ${c("eval_*.json")} files still count completed suites. Status still comes from the exit code.</p></div>
<div class="card"><h3>Output formats drift</h3><p>The ${c("--list")} parser records what it couldn't read as degraded instead of failing; result readers are lenient and keep the raw JSON.</p></div>
</div>
${pager("/contract")}`)
}

// ── renderDocs ─────────────────────────────────────────────────────────────
export function renderDocs(i: DocsInput): string {
  const cmds = (i.commands ?? []).filter((c) => c.name !== "job-worker")
  const groups = groupsOf(i)
  const all = groups.flatMap((g) => g.suites.map((d) => ({ d, g })))
  const nSuites = Object.keys(SUITE_DOCS).length

  const sideLink = (route: string, label: string, keys: string, extra = "") => `<a href="#${route}" data-s="${esc(`${label} ${keys}`.toLowerCase())}">${label}${extra}</a>`
  const side = `<div class="grp">Get started</div>
${sideLink("/", "Overview", "home intro features")}
${sideLink("/quick-start", "Quick start", "install setup endpoint plan run read")}
<div class="grp">Guide</div>
${sideLink("/tui", "The TUI", "keys screens observatory themes")}
${sideLink("/endpoints", "Endpoints &amp; local engines", "ollama lm studio llama.cpp vllm sglang api key")}
${sideLink("/reasoning", "Reasoning budget", "thinking end message adapter ollama")}
${sideLink("/runtimes", "Runtimes", "host docker sbx sandbox microvm")}
${sideLink("/images", "Images &amp; infrastructure", "provision build images grader harness infra_missing sbx network")}
${sideLink("/agents", "Agents &amp; CLI", "json commands exit codes skill gate wait")}
${sideLink("/contract", "How gbtui talks to gbench", "contract argv flags env exit codes progress log results gbtui.json capabilities diagram")}
<div class="grp">Reference</div>
${sideLink("/benchmarks", "Benchmarks", "suites metrics pillars", `<b class="n">${nSuites}</b>`)}
<div class="ptree">${groups.map((g) => `<details data-k="${g.key}"><summary><a class="pl" href="#/benchmarks?pillar=${g.key}" data-s="${esc(g.name.toLowerCase())}">${esc(g.name)}</a><b class="n">${g.suites.length}</b></summary>
${g.suites.map((d) => `<a class="s" href="#/benchmarks/${d.name}" data-s="${esc(`${d.name} ${d.title} ${d.headline.name} ${d.metrics.map((m) => m.name).join(" ")}`.toLowerCase())}">${esc(d.name)}</a>`).join("")}</details>`).join("")}</div>
${sideLink("/results", "Reading results", "scaffold subject compare null samples")}
<div class="none" id="nav-none" hidden>No matches</div>`

  const pages = [
    home(i, groups, cmds.length),

    page("/quick-start", "Quick start", `${ph("Get started", "Quick start", "Four steps from nothing to gbench's own numbers. Everything here also works from the TUI: run <code>gbt</code> and follow the keys.")}
<div class="steps">
<div class="step"><span class="sn">1</span><div><h3>Add an endpoint</h3><p>Only a URL and a model id. Provider, quantization, context and the Hugging Face tokenizer gbench needs are detected.</p>${code("gbt endpoint add --url http://127.0.0.1:11434/v1 \\\n  --model lfm3:1.7b-nvfp4")}</div></div>
<div class="step"><span class="sn">2</span><div><h3>Plan</h3><p>The exact gbench command, the runtime gbtui picked and why, the images the suites still need, and gbench's own <code>--dry-run</code> verdict.</p>${code("gbt plan --evals gsm8k,ifeval --eval-limit 20")}</div></div>
<div class="step"><span class="sn">3</span><div><h3>Run</h3><p>Foreground, or as a background job agents can wait on. Every run shows up live in the TUI.</p>${code("gbt run --evals gsm8k --eval-limit 20\ngbt run --pillar coding --eval-limit 5")}</div></div>
<div class="step"><span class="sn">4</span><div><h3>Read</h3><p>Scores, provenance, failing sample traces, comparisons and regression gates.</p>${code("gbt runs\ngbt traces <run> gsm8k --failures")}</div></div>
</div>
<div class="callout">Before installing: gbtui needs Node ≥ 24; <code>gbt setup</code> installs gbench with uv (Python 3.12). Suites that grade in Docker also need images — see <a href="#/images">Images &amp; infrastructure</a>.</div>
${pager("/quick-start")}`),

    page("/tui", "The TUI", `${ph("Guide", "The TUI <small>gbt</small>", "Every screen is one key away from Home. <kbd>?</kbd> lists all keys, <kbd>t</kbd> cycles 17 themes, <kbd>w</kbd> opens this page.")}
${tbl(["Key", "Screen", "What it is for"], [
  ["<kbd>1</kbd>", "New run", "Endpoint, a whole pillar or hand-picked suites (<kbd>Space</kbd>, <kbd>p</kbd> = whole pillar), samples, Thinking, reasoning budget, runtime — with a live preview of the gbench command and where it will run. Starting a run checks the images the suites need first (<a href=\"#/images\">Images</a>)."],
  ["<kbd>2</kbd>", "Observatory", "Live runs (yours and your agents'), progress per suite, the log, and a lab notebook of every step."],
  ["<kbd>3</kbd>", "Approvals", "Background jobs, and runs an approval policy holds for a human: <kbd>y</kbd> approves, <kbd>n</kbd> denies. Only a person approves; agents get <code>human_required</code>."],
  ["<kbd>4</kbd>", "Endpoints", "Add, discover local servers, pull into Ollama, load/unload, import a GGUF, set the tokenizer (<kbd>T</kbd>) and the reasoning budget (<kbd>R</kbd>)."],
  ["<kbd>5</kbd>", "Results", "Runs, scores, provenance (scaffold/subject ids), sample traces; mark two runs and compare."],
  ["<kbd>6</kbd>", "Leaderboard", "Latest valid score per model and suite."],
  ["<kbd>7</kbd>", "Suites", "gbench's catalog by pillar, what each suite needs, and what each metric means."],
  ["<kbd>m</kbd>", "Metrics", "What each suite recorded in your runs (headline metrics, categories)."],
  ["<kbd>8</kbd>", "Memory fit", "Weights + KV cache vs this machine (hf-mem)."],
  ["<kbd>9</kbd>", "Runtimes", "What host, docker and sbx can run here; <kbd>i</kbd> sets the sandbox up."],
  ["<kbd>d</kbd>", "Data", "SQLite over every result, saved queries, JSONL/Parquet export."],
  ["<kbd>0</kbd>", "Settings", "Theme, defaults, runtime preference, the endpoint adapter."],
])}
<div class="figs2"><figure class="fig">${observatory()}<figcaption><b>Observatory</b> (<kbd>2</kbd>) — illustrative mockup.</figcaption></figure><figure class="fig">${picker()}<figcaption><b>New run</b> (<kbd>1</kbd>) — pick a whole pillar or hand-pick suites. Illustrative mockup.</figcaption></figure></div>
${pager("/tui")}`),

    page("/endpoints", "Endpoints & local engines", `${ph("Guide", "Endpoints &amp; local engines", "Anything that speaks the OpenAI chat API works: hosted APIs, or a server on this machine. gbtui finds the local ones for you.")}
<div class="cols">
<div class="card m">${img("ollama", "Ollama mascot")}<div><h3>Ollama</h3><p><code>gbt endpoint discover</code>, <code>gbt endpoint pull &lt;model&gt;</code>, keep-alive load/unload. Reasoning models get the thinking switch fixed (<a href="#/reasoning">see Reasoning</a>).</p></div></div>
<div class="card m">${img("lmstudio", "LM Studio mascot")}<div><h3>LM Studio</h3><p>Discovered on its port; <code>gbt endpoint load</code> / <code>unload</code> drive <code>lms</code>.</p></div></div>
<div class="card m">${img("localai", "llama.cpp mascot")}<div><h3>llama.cpp · vLLM · SGLang</h3><p><code>gbt endpoint import-gguf file.gguf</code> serves a GGUF with llama-server, started on demand for each run.</p></div></div>
</div>
<div class="callout">Secrets travel by variable <b>name</b>: <code>gbt endpoint set &lt;name&gt; --api-key-env API_KEY</code>. The key itself never reaches a command line or a log.</div>
<div class="split"><div><h2 class="h2s">In the TUI</h2><p>Endpoints (<kbd>4</kbd>) marks each model: <b class="c-ok">●</b> serving (or down), <b class="c-info">▴</b> loaded in memory, <b class="c-warn">✦</b> the active endpoint new runs use.</p></div>${endpointsTerm()}</div>
${pager("/endpoints")}`),

    page("/reasoning", "Reasoning budget", `${ph("Guide", "Reasoning: Thinking, budget, end message", "With <b>Thinking</b> on, gbench lets reasoning models think (<code>--eval-thinking</code>), up to <b>Max output tokens</b> per reply. A <b>reasoning budget</b> caps the thinking alone: when a reply has used that many reasoning tokens and has not started its answer, gbtui stops the model, appends the <b>end message</b> to its reasoning, and asks it to answer from there.")}
<div class="cols">
<div class="card"><h3>Per model</h3><p>Endpoints → <kbd>R</kbd>, or:</p>${code("gbt endpoint set lfm3-1.7b-nvfp4 \\\n  --reasoning-budget 2048 \\\n  --reasoning-end-message \"Time is up. Answer now.\"")}</div>
<div class="card"><h3>Per run</h3><p>New run shows both fields when Thinking is on, or:</p>${code("gbt run --evals gsm8k --thinking \\\n  --max-output-tokens 8192 --reasoning-budget 1024")}</div>
<div class="card"><h3>Default end message</h3><p>“Considering the limited time by the user, I have to give the solution based on the thinking directly now.”</p></div>
</div>
<h2 class="h2s">How it works</h2>
<div class="flow"><div><b>gbench</b><span>asks the adapter</span></div><i>→</i><div><b>adapter</b><span>127.0.0.1:11439 · counts reasoning tokens</span></div><i>→</i><div><b>your server</b><span>streams the reply</span></div></div>
<p>gbench has no reasoning-budget option, so gbtui runs a small <b>endpoint adapter</b> on <code>127.0.0.1:11439</code> for the run and gives gbench its URL. It streams each reply from the server and counts reasoning tokens. When the budget runs out, it sends the conversation again with the reasoning so far plus the end message as a prefilled assistant turn (thinking off), and returns one reply: reasoning, then answer. Usage counts both passes. Runs with a budget are tagged <code>reasoning_budget:N</code>. Performance runs never go through the adapter, so their timings stay the server's own.</p>
<div class="callout warn"><b>Ollama and Thinking off.</b> Ollama ignores gbench's switch (<code>chat_template_kwargs.enable_thinking=false</code>), so a reasoning model thinks anyway, and suites with a short official cap (gsm8k: 256 tokens) cut every reply before the answer. With LFM3 1.7B that turned gsm8k from 100 % into 0 %. For Ollama reasoning models the adapter turns Thinking off into <code>reasoning_effort: "none"</code>. It is on by default (Settings → Ollama thinking switch).</div>
${pager("/reasoning")}`),

    page("/runtimes", "Runtimes", `${ph("Guide", "Runtimes: where gbench runs", "Suites have needs. Some only need HTTP; some run model-written code in a Linux sandbox (bubblewrap); some start Docker containers. With runtime <code>auto</code>, gbtui picks the first runtime that can run everything you asked for.")}
<div class="split"><div>${tbl(["Runtime", "What it is", "Runs"], [
  ["<code>host</code>", "gbench on this machine", "HTTP suites; code-executing suites on Linux with bubblewrap; grader suites with Docker"],
  ["<code>docker</code>", "gbench in a throwaway container made from gbtui's <b>runner image</b> <code>gbtui/gbench</code> (<code>gbt docker build</code>)", "HTTP and code-executing suites; grader suites only with the socket mounted (that is root on the host)"],
  ["<code>sbx</code>", "A Docker Sandboxes microVM with its own Docker", "Everything, without handing out your Docker socket"],
])}</div>${img("docker", "Docker mascot", "mascot")}</div>
<h2 class="h2s">Two kinds of Docker images — don't mix them up</h2>
${tbl(["", "What it is", "Who builds it", "Needed for"], [
  ["<b>Runner image</b><br><code>gbtui/gbench</code>", "The container <b>gbench itself runs in</b> when the runtime is <code>docker</code>: Linux, bubblewrap, the Docker CLI and gbench.", "gbtui: <code>gbt docker build</code>", "Only the <code>docker</code> runtime"],
  ["<b>Grader images</b><br><code>gbench-matharena</code>, <code>gbench-cyberseceval</code>…", "Helper containers <b>gbench starts during a suite</b> to grade answers or run the model's code (the <code>grader</code> tag in Suites).", "From gbench's repo, at the installed commit — gbtui asks, then builds (<a href=\"#/images\">Images</a>)", "Grader suites, in <b>any</b> runtime: host uses your Docker, sbx its own, docker needs your socket"],
])}
<h2 class="h2s">Docker Sandbox in one step</h2>
<p>Runtimes → <kbd>i</kbd>, or <code>gbt sbx init</code>. It creates the sandbox, adds one network rule <b>scoped to that sandbox</b>, and installs gbench. You don't have to approve any rule by hand. The rule covers Hugging Face (tokenizers, datasets), the install sources (astral.sh, PyPI, GitHub), every saved endpoint and the endpoint adapter. A run against a new endpoint adds that endpoint to the rule before gbench starts. Building images in the sandbox adds the build hosts only when you accept (<a href="#/images">Images &amp; infrastructure</a>).</p>
<div class="callout">How each runtime launches gbench and rewrites the endpoint URL is on <a href="#/contract">How gbtui talks to gbench</a>.</div>
${code("gbt sbx init              # create · allow network (this sandbox only) · install gbench\ngbt sbx init --dry-run    # only print the commands\ngbt sbx init --reinstall  # reinstall gbench in the sandbox")}
${pager("/runtimes")}`),

    page("/images", "Images & infrastructure", `${ph("Guide", "Images &amp; infrastructure", "Many suites grade or run their harness inside Docker images that gbench <b>builds from its own repository and never pulls</b> — no registry has them. They must be built from the gbench repo at the commit that is installed, in the Docker daemon the run will use. gbtui checks this before a run and asks before building anything.")}
<div class="steps3">
<div class="card"><span class="sn">1</span><h3>Check</h3><p>Before a run, gbtui asks gbench's preflight — <b>in the runtime the run will use</b> — which of the selected suites are missing something, and lists the images to build.</p></div>
<div class="card"><span class="sn">2</span><h3>Ask</h3><p>Nothing is built without your consent: <kbd>y</kbd> in the TUI, a prompt or <code>--build-images</code> on the CLI. Agents get an error and must ask you.</p></div>
<div class="card"><span class="sn">3</span><h3>Build</h3><p>From a checkout of gbench at the exact installed commit, where gbench will look: <code>host</code>/<code>docker</code> → the host's Docker; <code>sbx</code> → the sandbox's own Docker, inside the microVM.</p></div>
</div>
<div class="split"><div><h2 class="h2s">In the TUI</h2><p>When you start a run (New run, <kbd>1</kbd>) and something is missing, a dialog lists the images per suite and the manual steps, then asks:</p>
<ul class="keys-list"><li><kbd>y</kbd> build the images, then run</li><li><kbd>s</kbd> run anyway (those suites will likely fail with a harness error)</li><li><kbd>Esc</kbd> cancel</li></ul></div>${infraDialog()}</div>
<h2 class="h2s">On the CLI</h2>
${tbl(["Command / flag", "What it does"], [
  ["<code>gbt run … --build-images</code>", "Build the missing images without asking (in the run's runtime; sbx: inside the sandbox), then run."],
  ["<code>gbt run … --skip-infra-check</code>", "Don't check the suites' images before starting."],
  ["<code>gbt run …</code> in a terminal", "Shows what is missing and asks y/N before building."],
  ["<code>gbt plan …</code>", "Includes the images section: what is missing, or <code>images nothing missing</code>."],
  ["<code>gbt provision --evals aime,cyberseceval</code>", "Check and build ahead of time. <code>--runtime sbx</code> picks where; <code>--dry-run</code> only lists what is missing and the exact build steps; <code>--yes</code> builds without asking."],
])}
${code("gbt provision --evals aime,cyberseceval --runtime sbx --dry-run\ngbt provision --evals aime,cyberseceval --runtime sbx --yes")}
<h2 class="h2s">For agents</h2>
<p>A non-interactive caller (an agent, <code>--json</code>, no TTY) never builds silently: the run is refused with error code <code>infra_missing</code> (exit 2) and the plan in <code>error.data</code>. The agent must <b>ask the person</b>, then re-run with <code>--build-images</code> (or <code>gbt provision … --yes</code>), or with <code>--skip-infra-check</code> to run anyway.</p>
${code('{"schema_version":"1.0","ok":false,\n "error":{"code":"infra_missing",\n  "message":"1 image(s) are missing for cyberseceval in sbx: …",\n  "hint":"ask the person, then re-run with --build-images (or gbt provision …); --skip-infra-check runs anyway",\n  "data":{"runtime":"sbx","builds":[…],"manual":[…]}}}')}
<h2 class="h2s">In a Docker Sandbox</h2>
<p>With <code>sbx</code>, images are built inside the sandbox's own Docker (in the microVM), so your host's Docker is never touched. Building needs the network: gbtui adds a <b>sandbox-scoped</b> rule for the build hosts — only <b>after you accept</b> the build.</p>
<div class="hosts">${["Docker Hub", "ghcr.io", "Debian &amp; Ubuntu mirrors", "PyPI", "astral.sh", "PyTorch", "npm &amp; Node.js", "GitHub", "Rust (crates)", "Go modules", "Maven", "RubyGems", "Lean", "Anaconda"].map((h) => `<span>${h}</span>`).join("")}</div>
<h2 class="h2s">Still manual</h2>
<p>Some prerequisites can't be built for you. gbtui lists them in the dialog, in <code>gbt plan</code> and <code>gbt provision</code>, but does not do them:</p>
<ul class="manual"><li><b>Datasets</b> — e.g. codeforces' <code>generated_tests</code> mirror, or checkouts outside the gbench repo.</li><li><b>API keys</b> — e.g. <code>GEMINI_API_KEY</code> for suites graded by a Gemini judge.</li><li><b>Benchmark checkouts</b> — e.g. API-Bank.</li><li><b>Hardware</b> — <code>/dev/kvm</code> for suites that boot emulators or VMs.</li></ul>
${pager("/images")}`),

    page("/agents", "Agents & CLI", `${ph("Guide", "For coding agents <small>gbt … --json</small>")}
<div class="split"><div>
<p class="lead">Every command answers with a versioned JSON envelope (<code>{"schema_version":"1.0","ok":true,"data":…}</code>) and stable exit codes: <code>0</code> ok · <code>1</code> verdict failed · <code>2</code> config or harness error · <code>124</code> timeout. <code>gbt install-skill</code> teaches Claude Code, Codex and other agents the workflow. Runs they start appear in the Observatory, tagged with the agent's name.</p>
${code("gbt context --json\ngbt run --evals gsm8k --eval-limit 20 --background \\\n  --idempotency-key nightly-gsm8k --json\ngbt wait <job_id> --timeout 3600 --json\ngbt gate <baseline> <candidate> --max-drop 1 --json")}
<div class="callout">If a run needs images that aren't built, agents get <code>infra_missing</code> and must ask the person first — see <a href="#/images">Images &amp; infrastructure</a>. What gbtui sends to gbench and reads back (flags, exit codes, result files) is on <a href="#/contract">How gbtui talks to gbench</a>.</div>
</div>${img("agent", "Agent mascot", "mascot")}</div>
${cmds.length ? `<h2 class="h2s">Commands <small>${cmds.length}</small></h2>${tbl(["Command", "Summary"], cmds.map((c) => [`<code>gbt ${esc(c.name)}</code>`, esc(c.summary)]))}` : ""}
${pager("/agents")}`),

    contractPage(),

    benchmarksPage(i, groups),

    ...all.map(({ d, g }, k) => suitePage(d, g, i, all[k - 1]?.d, all[k + 1]?.d)),

    page("/results", "Reading results", `${ph("Reference", "Reading results")}
<div class="cols">
<div class="card"><h3>Subject × scaffold</h3><p>gbench identifies a result by the model (subject) and how it was asked (scaffold). Compare two runs only under the same <code>scaffold_id</code>. <code>gbt compare</code> says so when you can't.</p></div>
<div class="card"><h3>Endpoint URL is part of the scaffold</h3><p>For a server gbench didn't start, the scaffold pins the endpoint URL. The same model gets different scaffold ids on host (<code>127.0.0.1</code>), in docker/sbx (<code>host.docker.internal</code>) or through the adapter. Keep the runtime fixed when you compare.</p></div>
<div class="card"><h3>null ≠ 0</h3><p><code>accuracy: null</code> means gbench withheld the score (harness error). Exit 2 is a setup problem, not a verdict on the model: read the log. A missing image is the usual cause — see <a href="#/images">Images</a>.</p></div>
<div class="card"><h3>Samples</h3><p><code>--eval-limit</code> is for quick looks. Only full sets give leaderboard-grade numbers.</p></div>
</div>
${pager("/results")}`),

    page("/404", "Not found", `${ph("", "Page not found", 'That page isn\'t here. <a href="#/">Back to the overview</a>.')}`),
  ]

  const imgCss = (Object.keys(DOCS_IMAGES) as Img[]).map((k) => `.im-${k}{background-image:url(data:image/png;base64,${DOCS_IMAGES[k]})}`).join("\n")

  return `<!DOCTYPE html>
<html lang="en" data-theme="light">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>gbtui ${esc(i.version)} — documentation</title>
<link rel="icon" href="data:,">
<script>try{var t=localStorage.getItem("gbtui-docs-theme");if(t==="dark"||t==="light")document.documentElement.setAttribute("data-theme",t)}catch(e){}</script>
<style>
:root{--bg:#fbf9f6;--side:#f6f3ee;--panel:#fff;--raised:#f3efe9;--rule:#e8e2d9;--rule2:#dcd5ca;--text:#1d1b24;--soft:#3d3a49;--muted:#625e70;--faint:#8b8696;--sapphire:#1d6bd0;--violet:#6a3ff0;--orchid:#9b33c4;--coral:#d13d47;--mint:#0b8455;--gold:#9a6200;--accent-bg:rgba(106,63,240,.08);--pre:#f5f1ea;--shadow:0 1px 2px rgba(40,25,70,.05),0 10px 30px -16px rgba(40,25,70,.18);--grad:linear-gradient(90deg,#5fafff,#af87ff 38%,#d787ff 68%,#ff8787);--gradt:linear-gradient(90deg,#2a7fe8,#7a52f5 40%,#b045d6 70%,#e8505a);--glow:rgba(175,135,255,.28);--mono:"JetBrains Mono","SF Mono",ui-monospace,Menlo,Consolas,monospace;--sans:Inter,"SF Pro Text",system-ui,-apple-system,"Segoe UI",sans-serif;color-scheme:light}
[data-theme=dark]{--bg:#0c0d13;--side:#0f1018;--panel:#13151f;--raised:#191c29;--rule:#262a3b;--rule2:#30354a;--text:#e8eaf4;--soft:#c3c7dc;--muted:#9a9fb8;--faint:#6b708e;--sapphire:#5fafff;--violet:#af87ff;--orchid:#d787ff;--coral:#ff8787;--mint:#5fffaf;--gold:#ffd75f;--accent-bg:rgba(175,135,255,.12);--pre:#090a0f;--shadow:none;--gradt:var(--grad);--glow:rgba(175,135,255,.35);color-scheme:dark}
*{box-sizing:border-box}[hidden]{display:none!important}.hidden{display:none!important}
html{scroll-padding-top:78px}
body{margin:0;background:var(--bg);color:var(--text);font:15px/1.65 var(--sans);-webkit-font-smoothing:antialiased}
a{color:var(--sapphire);text-decoration:none}a:hover{text-decoration:underline}
code{font-family:var(--mono);font-size:.87em;color:var(--orchid)}
pre{position:relative;background:var(--pre);border:1px solid var(--rule);border-radius:10px;padding:13px 16px;overflow:auto;margin:12px 0}pre code{color:var(--soft);font-size:13px;line-height:1.6}
pre .cp{position:absolute;top:7px;right:7px;font:11px var(--mono);color:var(--muted);background:var(--panel);border:1px solid var(--rule);border-radius:6px;padding:2px 8px;cursor:pointer;opacity:0;transition:opacity .15s}pre:hover .cp,pre .cp:focus{opacity:1}
kbd{font:12px var(--mono);background:var(--panel);border:1px solid var(--rule2);border-bottom-width:2px;border-radius:5px;padding:0 6px;color:var(--text)}
.im{display:inline-block;background-size:contain;background-repeat:no-repeat;background-position:center;font-style:normal}
${imgCss}
/* top bar */
.top{position:fixed;top:0;left:0;right:0;height:60px;z-index:20;display:flex;align-items:center;gap:14px;padding:0 18px;background:color-mix(in srgb,var(--bg) 86%,transparent);backdrop-filter:blur(12px);border-bottom:1px solid var(--rule)}
.top::after{content:"";position:absolute;left:0;right:0;bottom:-1px;height:2px;background:var(--grad);opacity:.7}
.brand{display:flex;align-items:center;gap:10px;font-weight:750;font-size:17px;letter-spacing:.01em;color:var(--text);width:230px}.brand:hover{text-decoration:none}.brand .im{width:32px;height:32px}.brand small{font:500 11px var(--mono);color:var(--faint)}
.sbox{position:relative;flex:0 1 380px;display:flex;align-items:center}.sbox .ic{position:absolute;left:11px;width:16px;height:16px;color:var(--faint)}
.sbox input{width:100%;background:var(--panel);border:1px solid var(--rule);border-radius:9px;padding:8px 36px 8px 34px;color:var(--text);font:14px var(--sans);outline:none}.sbox input:focus{border-color:var(--violet);box-shadow:0 0 0 3px var(--accent-bg)}
.sbox kbd{position:absolute;right:9px;color:var(--faint)}
.tr{margin-left:auto;display:flex;align-items:center;gap:12px}.ver{font:12px var(--mono);color:var(--faint);white-space:nowrap}
.ibtn{display:grid;place-items:center;width:36px;height:36px;border-radius:9px;border:1px solid var(--rule);background:var(--panel);color:var(--soft);cursor:pointer}.ibtn:hover{color:var(--violet);border-color:var(--violet)}.ibtn .ic{width:18px;height:18px}
.menu-btn{display:none}
[data-theme=light] .i-sun,[data-theme=dark] .i-moon{display:none}
/* sidebar */
.side{position:fixed;top:60px;bottom:0;left:0;width:272px;overflow-y:auto;background:var(--side);border-right:1px solid var(--rule);padding:18px 14px 40px;font-size:14px;z-index:15}
.side .grp{font:600 11px var(--mono);letter-spacing:.09em;text-transform:uppercase;color:var(--faint);margin:18px 10px 6px}.side .grp:first-child{margin-top:2px}
.side a{display:flex;align-items:center;gap:8px;padding:6px 10px;border-radius:8px;color:var(--soft);line-height:1.35}.side a:hover{background:var(--raised);text-decoration:none;color:var(--text)}
.side a.on{background:var(--accent-bg);color:var(--violet);font-weight:600;box-shadow:inset 3px 0 0 var(--violet)}
.side .n{margin-left:auto;font:600 11px var(--mono);color:var(--faint);font-weight:500}
.ptree{margin:2px 0 4px 10px;border-left:1px solid var(--rule)}
.ptree summary{display:flex;align-items:center;list-style:none;cursor:pointer;padding-left:4px;border-radius:8px}.ptree summary::-webkit-details-marker{display:none}
.ptree summary::before{content:"›";width:12px;color:var(--faint);transition:transform .15s;display:inline-block;text-align:center}.ptree details[open]>summary::before{transform:rotate(90deg)}
.ptree summary a{flex:1;padding:5px 6px;font-size:13px}.ptree summary .n{margin-right:8px}
.ptree a.s{font:12.5px var(--mono);padding:3px 10px 3px 30px;color:var(--muted)}.ptree a.s.on{color:var(--violet)}
.side .none{color:var(--faint);padding:8px 10px;font-size:13px}
.searching .side .grp{display:none}
.scrim{display:none}
/* main */
main{margin-left:272px;padding:96px 56px 80px}
.page{max-width:980px;margin:0 auto;animation:fade .25s ease}.page.home{max-width:1100px}
@keyframes fade{from{opacity:.35;transform:translateY(4px)}to{opacity:1;transform:none}}
.ph{margin:0 0 22px}.eyebrow{font:600 12px var(--mono);letter-spacing:.09em;text-transform:uppercase;background:var(--gradt);-webkit-background-clip:text;background-clip:text;color:transparent;display:inline-block}
h1{font-size:36px;line-height:1.15;letter-spacing:-.02em;margin:4px 0 10px}h1 small,.h2s small{font:500 13px var(--mono);color:var(--faint);margin-left:10px;letter-spacing:.04em}
.lead{color:var(--soft);font-size:16.5px;max-width:800px;margin:0 0 14px}
p{color:var(--soft)}
.h2s{font-size:21px;letter-spacing:-.01em;margin:36px 0 10px}
h3{font-size:16px;margin:0 0 6px}
.cols{display:grid;grid-template-columns:repeat(auto-fit,minmax(270px,1fr));gap:16px;margin:18px 0}
.card{background:var(--panel);border:1px solid var(--rule);border-radius:14px;padding:18px 20px;box-shadow:var(--shadow)}.card p{margin:0;color:var(--muted);font-size:14px}.card pre{margin-bottom:0}
.card.m{display:grid;grid-template-columns:76px 1fr;gap:16px;align-items:start}.card.m .im{width:76px;height:76px;border-radius:14px}
.split{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:32px;align-items:start}.split>.term{width:420px;margin-top:20px}
.mascot{width:190px;height:190px;border-radius:22px}
.tw{overflow-x:auto;margin:12px 0;border:1px solid var(--rule);border-radius:12px;background:var(--panel);box-shadow:var(--shadow)}
table{border-collapse:collapse;width:100%;font-size:14px}th,td{text-align:left;padding:9px 14px;border-bottom:1px solid var(--rule);vertical-align:top}tr:last-child td{border-bottom:0}th{color:var(--faint);font:600 11px var(--mono);text-transform:uppercase;letter-spacing:.07em;background:var(--raised)}td:first-child{white-space:nowrap}td{color:var(--soft)}
.callout{border-left:3px solid var(--violet);background:var(--accent-bg);padding:12px 16px;border-radius:0 10px 10px 0;color:var(--soft);margin:18px 0;font-size:14.5px}.callout.warn{border-color:var(--gold);background:color-mix(in srgb,var(--gold) 9%,transparent)}
.c-ok{color:var(--mint)}.c-info{color:var(--sapphire)}.c-warn{color:var(--gold)}
.steps{display:grid;gap:14px;margin:8px 0 20px}.step{display:grid;grid-template-columns:44px 1fr;gap:16px;background:var(--panel);border:1px solid var(--rule);border-radius:14px;padding:18px 20px;box-shadow:var(--shadow)}.step p{margin:0;color:var(--muted)}.step pre{margin-bottom:0}
.sn{display:grid;place-items:center;width:36px;height:36px;border-radius:50%;background:var(--grad);color:#fff;font:700 15px var(--sans);text-shadow:0 1px 2px rgba(0,0,0,.25)}
.steps3{display:grid;grid-template-columns:repeat(3,1fr);gap:14px;margin:18px 0}.steps3 .sn{margin-bottom:10px}
.flow{display:flex;align-items:stretch;gap:10px;margin:14px 0 6px;flex-wrap:wrap}.flow div{flex:1;min-width:160px;background:var(--panel);border:1px solid var(--rule);border-radius:12px;padding:10px 14px;box-shadow:var(--shadow)}.flow b{display:block;font-family:var(--mono);font-size:13px;color:var(--violet)}.flow span{font-size:13px;color:var(--muted)}.flow i{align-self:center;font-style:normal;color:var(--faint);font-size:20px}
.keys-list,.manual{padding-left:0;list-style:none}.keys-list li{margin:6px 0;color:var(--soft)}.keys-list kbd{margin-right:8px}
.manual li{position:relative;padding:8px 12px 8px 34px;margin:6px 0;background:var(--panel);border:1px solid var(--rule);border-radius:10px;color:var(--soft);font-size:14.5px}.manual li::before{content:"!";position:absolute;left:11px;top:8px;width:16px;height:16px;margin-top:3px;border-radius:50%;background:color-mix(in srgb,var(--gold) 18%,transparent);color:var(--gold);font:700 11px/16px var(--mono);text-align:center}
.hosts{display:flex;flex-wrap:wrap;gap:7px;margin:10px 0}.hosts span{font:12px var(--mono);padding:3px 10px;border-radius:999px;border:1px solid var(--rule);background:var(--panel);color:var(--soft)}
.pager{display:flex;justify-content:space-between;gap:14px;margin:46px 0 0;padding-top:20px;border-top:1px solid var(--rule)}.pager a{display:flex;flex-direction:column;padding:10px 16px;border:1px solid var(--rule);border-radius:12px;background:var(--panel);color:var(--text);font-weight:600;min-width:180px}.pager a:hover{border-color:var(--violet);text-decoration:none}.pager a.nx{text-align:right;margin-left:auto}.pager small{font:500 11.5px var(--mono);color:var(--faint)}.pager code{color:var(--text)}
/* home */
.hero{display:grid;grid-template-columns:minmax(0,1.35fr) minmax(0,1fr);gap:40px;align-items:end;padding:8px 0 30px;position:relative}
.hero::before{content:"";position:absolute;inset:-80px -40px auto auto;width:520px;height:420px;background:radial-gradient(closest-side,var(--glow),transparent);pointer-events:none;z-index:-1}
.hero-logo{width:84px;height:84px;filter:drop-shadow(0 10px 30px var(--glow))}
.kicker{display:inline-flex;align-items:center;gap:8px;margin:14px 0 6px;font:500 12px var(--mono);color:var(--muted);border:1px solid var(--rule);background:var(--panel);border-radius:999px;padding:3px 12px}.kicker .dot{width:7px;height:7px;border-radius:50%;background:var(--mint);box-shadow:0 0 0 3px color-mix(in srgb,var(--mint) 22%,transparent)}
.hero h1{font-size:50px;line-height:1.06;letter-spacing:-.03em;margin:10px 0 14px}.gt{background:var(--gradt);-webkit-background-clip:text;background-clip:text;color:transparent}
.pitch{font-size:17.5px;color:var(--soft);max-width:640px;margin:0 0 22px}
.cta{display:flex;gap:12px;flex-wrap:wrap}.btn{display:inline-flex;align-items:center;gap:8px;padding:11px 20px;border-radius:11px;font-weight:650;border:1px solid var(--rule2);background:var(--panel);color:var(--text);box-shadow:var(--shadow)}.btn:hover{text-decoration:none;border-color:var(--violet)}.btn.pri{border:0;color:#fff;background:linear-gradient(90deg,#3d8af0,#7a52f5 55%,#b045d6);box-shadow:0 10px 24px -10px rgba(106,63,240,.6)}.btn.pri:hover{filter:brightness(1.06)}
.hero-install .lbl{font:600 11px var(--mono);letter-spacing:.09em;text-transform:uppercase;color:var(--faint)}
.stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));border:1px solid var(--rule);border-radius:16px;background:var(--panel);box-shadow:var(--shadow);overflow:hidden;margin:6px 0 34px}
.stats a{padding:16px 18px;border-left:1px solid var(--rule);color:var(--muted);font-size:13px}.stats a:first-child{border-left:0}.stats a:hover{background:var(--raised);text-decoration:none}.stats b{display:block;font-size:30px;line-height:1.1;letter-spacing:-.02em;background:var(--gradt);-webkit-background-clip:text;background-clip:text;color:transparent;font-weight:800}
.fig{margin:0 0 30px}.fig figcaption{font-size:13.5px;color:var(--muted);margin-top:12px;text-align:center}.fig .ill{color:var(--faint);font-size:12px}
.figs2{display:grid;grid-template-columns:1fr 1fr;gap:22px}
.sec-t{font-size:26px;letter-spacing:-.02em;margin:36px 0 16px}
.feats{display:grid;grid-template-columns:repeat(4,1fr);gap:14px}
.feat{display:block;background:var(--panel);border:1px solid var(--rule);border-radius:14px;padding:18px;box-shadow:var(--shadow);color:inherit;transition:transform .15s,border-color .15s}.feat:hover{text-decoration:none;transform:translateY(-2px);border-color:var(--violet)}
.feat .fi{display:grid;place-items:center;width:40px;height:40px;border-radius:11px;background:var(--accent-bg);color:var(--violet);margin-bottom:12px}.feat .ic{width:22px;height:22px}.feat h3{font-size:15.5px}.feat p{margin:0;font-size:13.5px;color:var(--muted)}
.glance{display:grid;grid-template-columns:1.4fr 1fr;gap:16px}.panel{background:var(--panel);border:1px solid var(--rule);border-radius:14px;padding:18px 20px;box-shadow:var(--shadow)}.panel h3{font:600 12px var(--mono);letter-spacing:.08em;text-transform:uppercase;color:var(--faint);margin-bottom:12px}
.bars{display:grid;gap:9px}.brow{display:grid;grid-template-columns:minmax(0,210px) 1fr 30px;gap:12px;align-items:center;color:var(--soft);font-size:13.5px}.brow:hover{text-decoration:none;color:var(--violet)}.bl{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.bt{height:10px;border-radius:99px;background:var(--raised);overflow:hidden}.bt i{display:block;height:100%;border-radius:99px;background:var(--grad)}.brow b{font:600 13px var(--mono);text-align:right;color:var(--text)}
.needs{display:grid;grid-template-columns:1fr 1fr;gap:10px}.nd{position:relative;border:1px solid var(--rule);border-radius:12px;padding:10px 12px 14px;overflow:hidden}.nd b{display:block;font-size:24px;line-height:1.1}.nd span{font-size:12.5px;color:var(--muted)}.nd i{position:absolute;left:0;bottom:0;height:4px;background:currentColor}.nd.n-http{color:var(--mint)}.nd.n-linux{color:var(--sapphire)}.nd.n-docker{color:var(--coral)}.nd.n-special{color:var(--gold)}.nd b{color:var(--text)}
.small{font-size:13px;color:var(--muted);margin:12px 0 0}
.mascots{display:grid;grid-template-columns:repeat(5,1fr);gap:14px}.mascots a{display:flex;flex-direction:column;align-items:center;text-align:center;padding:14px 10px;border-radius:16px;border:1px solid var(--rule);background:var(--panel);box-shadow:var(--shadow);color:var(--text)}.mascots a:hover{text-decoration:none;border-color:var(--violet)}.mascots .im{width:110px;height:110px;border-radius:18px;margin-bottom:8px}.mascots b{font-size:14px}.mascots span{font-size:12.5px;color:var(--muted)}
.endcta{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.1fr);align-items:center;gap:28px;margin:56px 0 0;padding:32px 34px;border-radius:20px;background:linear-gradient(120deg,color-mix(in srgb,#5fafff 14%,var(--panel)),color-mix(in srgb,#d787ff 16%,var(--panel)));border:1px solid var(--rule);box-shadow:var(--shadow)}.endcta h2{margin:0 0 6px;font-size:28px;letter-spacing:-.02em}.endcta p{margin:0 0 18px}.endcta pre .cp{opacity:1}
.ben{display:grid;grid-template-columns:minmax(0,.9fr) minmax(0,1.1fr);gap:52px;align-items:center;margin:72px 0}.ben.rev .ben-copy{order:2}.ben-copy,.ben-vis{min-width:0}.ben.wide{grid-template-columns:1fr;gap:26px;margin-top:56px}.ben.wide .ben-copy{text-align:center;max-width:760px;margin:0 auto}.ben.wide .ticks{display:flex;flex-wrap:wrap;justify-content:center;gap:4px 22px}
.ben-tag{display:inline-flex;align-items:center;gap:10px;font:600 12px var(--mono);letter-spacing:.08em;text-transform:uppercase;color:var(--violet)}.ben-tag .fi{display:grid;place-items:center;width:34px;height:34px;border-radius:10px;background:var(--accent-bg)}.ben-tag .ic{width:19px;height:19px}
.ben h2{font-size:32px;line-height:1.12;letter-spacing:-.025em;margin:12px 0 10px}.ben p{font-size:16px;margin:0 0 14px}
.ticks{list-style:none;padding:0;margin:0 0 16px}.ticks li{position:relative;padding-left:26px;margin:7px 0;color:var(--soft);font-size:14.5px}.ticks li::before{content:"";position:absolute;left:0;top:4px;width:16px;height:16px;border-radius:50%;background:var(--grad)}.ticks li::after{content:"";position:absolute;left:5px;top:8px;width:6px;height:3px;border:solid #fff;border-width:0 0 2px 2px;transform:rotate(-45deg)}
.more{font-weight:650}.more span{display:inline-block;transition:transform .15s}.more:hover span{transform:translateX(3px)}
.ben-vis{position:relative}.ben-vis::before{content:"";position:absolute;inset:8% 6%;background:radial-gradient(closest-side,var(--glow),transparent);filter:blur(30px);z-index:-1}
.ill-note{text-align:center;font-size:12px;color:var(--faint)}
.ic.sm{width:15px;height:15px;vertical-align:-3px}
.sbx{font-size:13px}.lay{border-radius:14px;padding:12px 14px 14px;border:1px solid var(--rule)}.lay .lt{display:block;font:600 12px var(--mono);color:var(--muted);margin-bottom:10px}
.lay.host{background:var(--panel);box-shadow:var(--shadow)}.lay.vm{border:1.5px solid var(--violet);background:var(--accent-bg)}.lay.vm>.lt{color:var(--violet)}.lay.dk{background:var(--panel);border-style:dashed}.lay.dk>.lt{color:var(--sapphire)}
.ctrs{display:grid;grid-template-columns:1fr 1fr;gap:8px}.ctrs i{font:12px var(--mono);font-style:normal;padding:8px 10px;border-radius:9px;background:var(--raised);border:1px solid var(--rule);color:var(--soft)}
.net{margin-top:10px;font-size:12.5px;color:var(--soft)}.net b{font:600 11px var(--mono);text-transform:uppercase;letter-spacing:.07em;color:var(--mint);margin-right:6px}.net em{color:var(--mint);font-style:normal}
.sock{margin-top:10px;font:12.5px var(--mono);color:var(--mint)}
.mviz{display:block;color:inherit;background:var(--panel);border:1px solid var(--rule);border-radius:16px;padding:18px;box-shadow:var(--shadow)}.mviz:hover{text-decoration:none;border-color:var(--violet)}.mviz-h{display:flex;justify-content:space-between;align-items:center}.mviz-h code{font-size:20px;font-weight:700;color:var(--text)}.mviz .sub{font-size:14.5px}.mviz .metrics{box-shadow:none}.mviz .mrow{grid-template-columns:150px 1fr;padding:11px 14px}.mviz .mv p{font-size:13.5px}.mviz-n{margin-top:12px;font-size:13px;color:var(--soft);border-left:3px solid var(--gold);padding-left:10px}
.pb.full{position:relative;overflow:visible;width:200px}.pb.full i{width:100%;border-radius:9px}.pb.full em{position:absolute;right:-2px;top:-4px;width:2px;height:16px;background:#ffd75f}
.cur{display:inline-block;width:7px;height:14px;background:#cfd3e6;vertical-align:-2px;margin-left:6px;animation:blink 1.1s steps(1) infinite}
@keyframes blink{50%{opacity:0}}@keyframes grow{from{width:0}}@keyframes pulse{0%,100%{box-shadow:0 0 0 3px color-mix(in srgb,var(--mint) 25%,transparent)}50%{box-shadow:0 0 0 7px color-mix(in srgb,var(--mint) 0%,transparent)}}@keyframes rise{from{opacity:0;transform:translateY(14px)}to{opacity:1;transform:none}}
.pb i,.bt i,.nd i{animation:grow 1.4s cubic-bezier(.2,.7,.2,1)}.kicker .dot{animation:pulse 2s ease-in-out infinite}
.home .hero-copy,.home .hero-install,.home .stats{animation:rise .6s ease both}.home .hero-install{animation-delay:.1s}.home .stats{animation-delay:.18s}
.home .ben-vis .term,.home .ben-vis .sbx,.home .ben-vis .mviz{transition:transform .25s ease}.home .ben:hover .ben-vis .term,.home .ben:hover .ben-vis .sbx,.home .ben:hover .ben-vis .mviz{transform:translateY(-3px)}
@media (prefers-reduced-motion:reduce){*,*::before,*::after{animation:none!important;transition:none!important}}
/* terminal mockups (always dark) */
.term{background:#0e1016;border:1px solid #23263a;border-radius:12px;overflow:hidden;font:12.5px/1.7 var(--mono);color:#cfd3e6;box-shadow:0 28px 60px -28px rgba(40,20,90,.5),0 2px 6px rgba(20,10,40,.08);text-align:left}
.term .tb{display:flex;align-items:center;gap:7px;padding:9px 12px;background:#161824;border-bottom:1px solid #23263a}.term .tb i{width:11px;height:11px;border-radius:50%;background:#ff5f57}.term .tb i:nth-child(2){background:#febc2e}.term .tb i:nth-child(3){background:#28c840}.term .tb span{margin-left:10px;color:#8a8fa8;font-size:12px}
.tbody{padding:12px 14px;overflow-x:auto}.term .l{white-space:pre;min-height:1.7em}.term .l.sel{background:#1d2033;margin:0 -6px;padding:0 6px;border-radius:4px}
.term kbd{background:#1b1e2c;border-color:#30354a;color:#e8eaf4;font-size:11px}
.c-s{color:#5fafff}.c-v{color:#af87ff}.c-o{color:#d787ff}.c-r{color:#ff8787}.c-m{color:#5fffaf}.c-g{color:#ffd75f}.c-f{color:#5d6280}.c-u{color:#8a8fa8}.c-t{color:#e8eaf4}.b{font-weight:700}
.w10{display:inline-block;width:10ch}.w14{display:inline-block;width:14ch}.w18{display:inline-block;width:18ch}
.tabs{display:flex;gap:4px;flex-wrap:nowrap;margin-bottom:10px;white-space:nowrap}.tabs span{padding:1px 8px;border-radius:5px;color:#8a8fa8}.tabs span.on{background:linear-gradient(90deg,#5fafff,#af87ff);color:#0c0d13;font-weight:700}.tabs .live{margin-left:auto;color:#5fffaf}
.tgrid{display:grid;grid-template-columns:minmax(0,.9fr) minmax(0,1.1fr);gap:10px;margin-bottom:10px}.pane{border:1px solid #262a3b;border-radius:8px;padding:7px 10px;overflow:hidden}.pane h6{margin:0 0 4px;font:600 10.5px var(--mono);color:#af87ff;text-transform:uppercase;letter-spacing:.08em}
.pb{display:inline-block;width:110px;height:8px;border-radius:9px;background:#23263a;vertical-align:middle;overflow:hidden}.pb i{display:block;height:100%;background:linear-gradient(90deg,#5fafff,#af87ff 50%,#d787ff)}
.rt{color:#0c0d13;background:#5fafff;border-radius:3px;padding:0 3px}.tg{font-size:11px}
.sbar{display:flex;gap:16px;margin-top:10px;padding-top:8px;border-top:1px solid #23263a;color:#8a8fa8;font-size:11.5px}
.dlg{border:1px solid #af87ff;border-radius:9px;padding:10px 12px;background:#141625;box-shadow:0 0 0 4px rgba(175,135,255,.12)}.dlg .dh{color:#e8eaf4;font-weight:700;margin-bottom:4px}.dlg .keys{display:flex;gap:16px;margin-top:10px;color:#cfd3e6;font-size:12px}
.term.big{font-size:12.5px}
/* benchmarks */
.filter{position:sticky;top:60px;z-index:5;display:flex;gap:12px;align-items:center;background:var(--bg);padding:12px 0 10px}.filter .ic{position:absolute;left:13px;width:17px;height:17px;color:var(--faint)}
.filter input{flex:1;background:var(--panel);border:1px solid var(--rule);border-radius:11px;padding:11px 14px 11px 40px;color:var(--text);font:15px var(--sans);outline:none;box-shadow:var(--shadow)}.filter input:focus{border-color:var(--violet)}
#count{font:12px var(--mono);color:var(--faint);min-width:80px;text-align:right}
.pills{display:flex;flex-wrap:wrap;gap:8px;margin:2px 0 10px}.pills a{font-size:12.5px;color:var(--soft);background:var(--panel);border:1px solid var(--rule);border-radius:999px;padding:4px 12px}.pills a:hover{border-color:var(--violet);text-decoration:none}.pills a b{color:var(--violet);font:600 12px var(--mono);margin-left:4px}
.ptitle{font-size:19px;margin:34px 0 12px;display:flex;align-items:baseline;gap:10px}.ptitle small{font:500 12px var(--mono);color:var(--faint)}
.sgrid{display:grid;grid-template-columns:repeat(auto-fill,minmax(290px,1fr));gap:12px}
.sc{display:flex;flex-direction:column;gap:3px;background:var(--panel);border:1px solid var(--rule);border-radius:12px;padding:13px 15px;color:inherit;box-shadow:var(--shadow);transition:border-color .15s,transform .15s}.sc:hover{text-decoration:none;border-color:var(--violet);transform:translateY(-1px)}
.sc-h{display:flex;justify-content:space-between;align-items:center;gap:8px}.sc-h code{font-size:14px;font-weight:600;color:var(--text)}.sc-t{color:var(--sapphire);font-size:13.5px;font-weight:600}.sc-p{color:var(--muted);font-size:13px;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}.sc-m{font:11.5px var(--mono);color:var(--faint);margin-top:4px}.sc-m b{color:var(--gold);font-weight:600}
.chips{display:flex;gap:6px;flex-wrap:wrap}.chip{font:11px var(--mono);border:1px solid var(--rule);border-radius:999px;padding:0 8px;color:var(--muted);white-space:nowrap}.chip.n-linux{color:var(--sapphire)}.chip.n-docker{color:var(--coral)}.chip.n-http{color:var(--mint)}.chip.n-special{color:var(--gold)}
.hl{color:var(--gold)}
.crumbs{font-size:13px;color:var(--faint);display:flex;gap:8px;margin-bottom:8px}
code.big{font-size:32px;color:var(--text)}.sub{font-size:17px;color:var(--sapphire);font-weight:600;margin:0 0 10px}
.metrics{border:1px solid var(--rule);border-radius:14px;background:var(--panel);box-shadow:var(--shadow);overflow:hidden}
.mrow{display:grid;grid-template-columns:240px 1fr;gap:18px;padding:14px 18px;border-top:1px solid var(--rule)}.mrow:first-child{border-top:0}.mrow.head{background:color-mix(in srgb,var(--gold) 7%,transparent)}
.mk code{font-size:14px;font-weight:600;color:var(--text);word-break:break-word}.mrow.head .mk code{color:var(--gold)}.badge{display:inline-block;margin-left:8px;font:600 10px var(--mono);text-transform:uppercase;letter-spacing:.07em;color:var(--gold);border:1px solid currentColor;border-radius:5px;padding:0 5px;vertical-align:2px}
.mv p{margin:0;color:var(--soft);font-size:14.5px}.mt{display:flex;gap:10px;margin-top:5px;font:12px var(--mono);color:var(--faint)}.dir.higher{color:var(--mint)}.dir.lower{color:var(--coral)}
.up{font-size:13px;color:var(--faint)}
footer{margin:60px auto 0;max-width:980px;color:var(--faint);font-size:13px;padding-top:20px;border-top:1px solid var(--rule)}
/* contract diagram */
.cd code,td code{white-space:nowrap}
.cd{margin:18px 0 8px;padding:18px;border:1px solid var(--rule);border-radius:16px;background:var(--panel);box-shadow:var(--shadow)}
.cd-fwd{display:grid;grid-template-columns:minmax(0,1fr) 92px minmax(0,1.15fr) 92px minmax(0,1fr);align-items:stretch}
.cd-n{border:1.5px solid var(--rule2);border-radius:13px;padding:12px 14px;background:var(--bg);font-size:13px;color:var(--soft)}
.cd-h{font:700 13px var(--mono);letter-spacing:.05em;text-transform:uppercase;margin-bottom:6px;color:var(--text)}
.cd-gb{border-color:var(--violet)}.cd-gb>.cd-h{color:var(--violet)}.cd-rt{border-style:dashed}.cd-ep{border-color:var(--mint)}.cd-ep>.cd-h{color:var(--mint)}
.cd-chips,.cd-tabs{display:flex;flex-wrap:wrap;gap:5px;margin-bottom:8px}.cd-chips span,.cd-tabs span{font:11.5px var(--mono);border:1px solid var(--rule);border-radius:999px;padding:1px 8px;background:var(--panel)}.cd-tabs b{color:var(--sapphire);font-weight:600}
.cd-sub{border-top:1px dashed var(--rule2);padding-top:7px}.cd-sub ul{margin:4px 0 0;padding-left:16px}.cd-sub li{margin:2px 0}
.cd-gbench{border-color:var(--sapphire);background:var(--panel)}.cd-gbench>.cd-h{color:var(--sapphire)}
.cd-ad{margin-top:10px;border:1px dashed var(--gold);border-radius:10px;padding:7px 9px;display:flex;flex-direction:column;gap:1px}.cd-ad b{font-size:12px;color:var(--gold)}.cd-ad span{font-size:12px}
.cd-ar{position:relative;display:flex;align-items:center;justify-content:center}.cd-ar::before{content:"";position:absolute;left:8px;right:12px;top:50%;height:2px;background:var(--grad)}.cd-ar::after{content:"";position:absolute;right:4px;top:calc(50% - 6px);border:6px solid transparent;border-left:9px solid #d787ff;border-right:0}
.cd-ar span{position:relative;z-index:1;font:600 10.5px var(--mono);text-align:center;background:var(--panel);padding:2px 5px;color:var(--muted);transform:translateY(-16px)}
.cd-back{margin-top:16px;border-top:1px dashed var(--rule2);padding-top:12px;display:grid;gap:8px}.cd-bh{font:600 11px var(--mono);letter-spacing:.08em;text-transform:uppercase;color:var(--faint)}
.cd-r{display:grid;grid-template-columns:minmax(0,1fr) 70px minmax(0,1.3fr);align-items:center;gap:6px;font-size:13px}
.cd-src{justify-self:end;text-align:right;border:1px solid var(--sapphire);border-radius:9px;padding:4px 10px;color:var(--soft);background:var(--bg)}.cd-dst{border:1px solid var(--violet);border-radius:9px;padding:4px 10px;color:var(--soft);background:var(--accent-bg)}
.cd-r i{position:relative;height:2px;background:linear-gradient(90deg,var(--sapphire),var(--violet))}.cd-r i::after{content:"";position:absolute;right:-2px;top:-5px;border:6px solid transparent;border-left:8px solid var(--violet);border-right:0}
.dirp{font:600 10.5px var(--mono);text-transform:uppercase;letter-spacing:.06em;border-radius:5px;padding:1px 6px}.dirp.s{color:var(--sapphire);background:color-mix(in srgb,var(--sapphire) 12%,transparent)}.dirp.r{color:var(--violet);background:var(--accent-bg)}.dirp.g{color:var(--mint);background:color-mix(in srgb,var(--mint) 12%,transparent)}
@media (max-width:1180px){.cd-fwd{grid-template-columns:1fr}.cd-ar{height:46px}.cd-ar::before{left:50%;right:auto;top:6px;bottom:12px;width:2px;height:auto}.cd-ar::after{left:calc(50% - 6px);right:auto;top:auto;bottom:3px;border:6px solid transparent;border-top:9px solid #d787ff;border-bottom:0}.cd-ar span{transform:translateX(70px)}.cd-r{grid-template-columns:1fr;gap:4px}.cd-src{justify-self:start;text-align:left}.cd-r i{width:2px;height:16px;margin-left:18px;background:var(--violet)}.cd-r i::after{right:auto;left:-5px;top:auto;bottom:-6px;border:6px solid transparent;border-top:8px solid var(--violet);border-bottom:0}}
@media (max-width:1180px){.ben{gap:32px}.ben h2{font-size:27px}.endcta{grid-template-columns:1fr}.feats{grid-template-columns:repeat(2,1fr)}.mascots{grid-template-columns:repeat(3,1fr)}.figs2,.glance{grid-template-columns:1fr}.hero{grid-template-columns:1fr;gap:10px}}
@media (max-width:860px){
.menu-btn{display:grid}.brand{width:auto}.brand small,.ver{display:none}.sbox{flex:1}
.side{transform:translateX(-100%);transition:transform .2s ease;box-shadow:0 0 40px rgba(0,0,0,.2)}.nav-open .side{transform:none}
.nav-open .scrim{display:block;position:fixed;inset:60px 0 0 0;background:rgba(10,8,20,.35);z-index:14}
main{margin-left:0;padding:84px 20px 60px}h1{font-size:30px}.hero h1{font-size:36px}
.split{grid-template-columns:1fr}.split>.term{width:auto}.ben{grid-template-columns:1fr;margin:48px 0}.ben.rev .ben-copy{order:0}.mascot{display:none}.steps3{grid-template-columns:1fr}.mrow{grid-template-columns:1fr;gap:4px}.mascots{grid-template-columns:repeat(2,1fr)}.feats{grid-template-columns:1fr}.tgrid{grid-template-columns:1fr}.brow{grid-template-columns:minmax(0,130px) 1fr 26px}.sbox kbd{display:none}
}
</style>
</head>
<body>
<header class="top">
<button class="ibtn menu-btn" id="menu" aria-label="Menu">${icon("menu")}</button>
<a class="brand" href="#/">${img("logo", "gbtui logo")}<span>gbtui</span><small>docs</small></a>
<label class="sbox">${icon("search")}<input id="nav-q" type="search" placeholder="Search docs & suites…" autocomplete="off" aria-label="Search the menu"><kbd>/</kbd></label>
<div class="tr"><span class="ver">gbtui ${esc(i.version)}${i.gbenchVersion ? ` · gbench ${esc(i.gbenchVersion)}` : ""}</span>
<button class="ibtn" id="theme" aria-label="Toggle light/dark theme" title="Toggle light/dark theme"><span class="i-moon">${icon("moon")}</span><span class="i-sun">${icon("sun")}</span></button></div>
</header>
<nav class="side" id="side" aria-label="Documentation">${side}</nav>
<div class="scrim" id="scrim"></div>
<main id="main">
${pages.join("\n")}
<footer>gbtui ${esc(i.version)} · Apache-2.0 · <a href="https://github.com/google-deepmind/gbench">gbench</a> · <a href="https://github.com/emi-dm/gbtui">gbtui on GitHub</a></footer>
</main>
<script>
(function(){
var d=document,root=d.documentElement,body=d.body,base="gbtui docs";
function $$(s,el){return [].slice.call((el||d).querySelectorAll(s))}
var pages=$$("[data-route]"),byRoute={};pages.forEach(function(p){byRoute[p.getAttribute("data-route")]=p});
var links=$$("#side a[href^='#/']"),groups=$$("#side details");
var icon=d.querySelector(".im-logo");if(icon){var m=getComputedStyle(icon).backgroundImage.match(/url\\("?(.*?)"?\\)/);if(m)d.querySelector("link[rel=icon]").href=m[1]}
function parse(){var h=location.hash.slice(1);try{h=decodeURIComponent(h)}catch(e){}
if(!h)return{path:"/",q:{}};
if(h.charAt(0)!=="/"){var s=h.match(/^suite-(.+)$/);h=s?"/benchmarks/"+s[1]:h==="start"?"/quick-start":h==="top"?"/":"/"+h}
var k=h.indexOf("?"),path=k<0?h:h.slice(0,k),q={};
if(k>=0)h.slice(k+1).split("&").forEach(function(kv){var a=kv.split("=");if(a[0])q[a[0]]=a[1]||""});
if(path.length>1&&path.charAt(path.length-1)==="/")path=path.slice(0,-1);
return{path:path,q:q}}
var cur=null;
function route(){var r=parse(),page=byRoute[r.path]||byRoute["/404"],changed=page!==cur;
pages.forEach(function(p){p.hidden=p!==page});cur=page;
var t=page.getAttribute("data-title");d.title=(t&&r.path!=="/"?t+" · ":"")+base;
var want="#"+r.path+(r.q.pillar&&r.path==="/benchmarks"?"?pillar="+r.q.pillar:"");
var active=null;links.forEach(function(a){var on=a.getAttribute("href")===want;a.classList.toggle("on",on);if(on)active=a});
if(!searching()){groups.forEach(function(g){g.open=!!(active&&g.contains(active))||(r.path.indexOf("/benchmarks/")===0&&!!g.querySelector("a.s.on"))})}
if(active&&active.scrollIntoView&&!searching()){var sb=d.getElementById("side"),ar=active.getBoundingClientRect(),sr=sb.getBoundingClientRect();if(ar.top<sr.top+60||ar.bottom>sr.bottom-20)active.scrollIntoView({block:"center"})}
body.classList.remove("nav-open");
if(r.q.pillar&&r.path==="/benchmarks"){var el=d.getElementById("pillar-"+r.q.pillar);if(el){setTimeout(function(){el.scrollIntoView()},0);return}}
if(changed||r.path==="/benchmarks")window.scrollTo(0,0)}
window.addEventListener("hashchange",route);
// theme
d.getElementById("theme").addEventListener("click",function(){var n=root.getAttribute("data-theme")==="dark"?"light":"dark";root.setAttribute("data-theme",n);try{localStorage.setItem("gbtui-docs-theme",n)}catch(e){}});
// drawer
d.getElementById("menu").addEventListener("click",function(){body.classList.toggle("nav-open")});
d.getElementById("scrim").addEventListener("click",function(){body.classList.remove("nav-open")});
// menu search
var nq=d.getElementById("nav-q"),items=$$("#side [data-s]"),none=d.getElementById("nav-none");
function searching(){return !!nq.value.trim()}
function nf(){var t=nq.value.toLowerCase().trim(),ws=t?t.split(/\\s+/):[],n=0;
items.forEach(function(a){var ok=ws.every(function(w){return a.getAttribute("data-s").indexOf(w)>=0});a.classList.toggle("hidden",!ok&&!a.classList.contains("pl"));if(ok)n++});
groups.forEach(function(g){var pl=g.querySelector("a.pl"),hit=!!g.querySelector("a.s:not(.hidden)"),own=ws.every(function(w){return pl.getAttribute("data-s").indexOf(w)>=0});
g.classList.toggle("hidden",!!t&&!hit&&!own);if(t)g.open=hit});
root.classList.toggle("searching",!!t);none.hidden=!t||n>0;
if(!t)route()}
nq.addEventListener("input",function(){nf();if(window.innerWidth<=860&&nq.value)body.classList.add("nav-open")});
nq.addEventListener("keydown",function(e){if(e.key==="Enter"){var a=$$("#side a[href^='#/']").filter(function(x){return !x.classList.contains("hidden")&&!(x.closest("details")&&x.closest("details").classList.contains("hidden"))&&(searching()?x.classList.contains("s")||!x.classList.contains("pl"):true)})[0];if(a){location.hash=a.getAttribute("href");nq.value="";nf();nq.blur()}}else if(e.key==="Escape"){nq.value="";nf();nq.blur()}});
d.addEventListener("keydown",function(e){if(e.key==="/"&&!/INPUT|TEXTAREA/.test((e.target.tagName||""))){e.preventDefault();nq.focus()}});
// benchmarks filter
var q=d.getElementById("q"),count=d.getElementById("count"),cards=$$(".sc");
function f(){var t=(q.value||"").toLowerCase().trim(),n=0;cards.forEach(function(c){var ok=!t||t.split(/\\s+/).every(function(w){return c.getAttribute("data-search").indexOf(w)>=0});c.classList.toggle("hidden",!ok);if(ok)n++});
$$(".pillar").forEach(function(s){s.classList.toggle("hidden",!s.querySelector(".sc:not(.hidden)"))});count.textContent=n+" / "+cards.length}
if(q){q.addEventListener("input",f);f()}
// copy buttons
$$("pre").forEach(function(p){var b=d.createElement("button");b.className="cp";b.type="button";b.textContent="copy";b.addEventListener("click",function(){var c=p.querySelector("code");if(navigator.clipboard)navigator.clipboard.writeText(c?c.innerText:p.innerText).then(function(){b.textContent="copied";setTimeout(function(){b.textContent="copy"},1200)})});p.appendChild(b)});
route();
})();
</script>
</body>
</html>
`
}
