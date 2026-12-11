<div align="center">

<img src="docs/assets/small/logo.png" alt="gbtui" width="128">

# gbtui

**A lab for watching agents benchmark models.**

The terminal UI and agent CLI for Google DeepMind's [gbench](https://github.com/google-deepmind/gbench).
Point it at any OpenAI-compatible endpoint, pick suites, and watch every run live —
yours and your coding agents'.

[![Node 24](https://img.shields.io/badge/node-%E2%89%A5%2024-3c873a?logo=node.js&logoColor=white)](https://nodejs.org)
[![gbench 0.6](https://img.shields.io/badge/gbench-0.6-4285f4)](https://github.com/google-deepmind/gbench)
[![89 suites](https://img.shields.io/badge/benchmarks-89%20suites-b07cff)](#benchmarks-and-documentation)
[![License](https://img.shields.io/badge/license-Apache--2.0-blue)](LICENSE)

```sh
curl -fsSL https://raw.githubusercontent.com/emi-dm/gbtui/main/install.sh | bash
```

[Install](#install) · [Quick start](#quick-start) · [Features](#why-gbtui) · [For agents](#for-agents) · [Docs](#benchmarks-and-documentation)

</div>

---

## Why gbtui

<table>
<tr>
<td width="50%" valign="top">

### 🔭 See every run live
The **Observatory** shows every gbench run as it happens and who started it: you, Claude Code, Codex, Gemini CLI… A **lab notebook** tells, one line per run, what each agent did, where and with what outcome.

</td>
<td width="50%" valign="top">

### 🤖 Agents drive it, you stay in control
`gbt <command> --json` gives agents a versioned envelope, closed error codes and stable exit codes, plus a [skill](skills/gbtui/SKILL.md) that teaches them the workflow. Approvals and image builds wait for a human.

</td>
</tr>
<tr>
<td valign="top">

### 🛡️ Untrusted code stays in a microVM
Model-written code, agent shells and grader containers run in a **[Docker Sandboxes](#️-benchmarks-in-a-sandbox-docker-sandboxes) microVM** with its own kernel and Docker, its network limited to what gbtui allows. `gbt sbx init` sets it up in one step.

</td>
<td valign="top">

### 🧱 Missing images? Built for you, with your OK
Many suites grade inside images gbench never pulls. gbtui checks what is missing **in the runtime the run will use**, shows the list, and builds them only when you say yes.

</td>
</tr>
<tr>
<td valign="top">

### 🧠 Never wait on a thinking loop
A small endpoint adapter adds a **reasoning budget** with an end message, and fixes Ollama ignoring "thinking off" (LFM3 1.7B on gsm8k: 0 % → 100 %).

</td>
<td valign="top">

### 📊 Know what every number means
All 89 suites explained: headline metric, range and which direction is better. Results, traces, A/B comparison, a leaderboard, regression gates, SQLite and Parquet export. Scores are always gbench's own numbers.

</td>
</tr>
</table>

<p align="center">
<img src="docs/assets/small/benchi-ollama.png" alt="" height="72">
<img src="docs/assets/small/benchi-lmstudio.png" alt="" height="72">
<img src="docs/assets/small/benchi-docker.png" alt="" height="72">
<img src="docs/assets/small/benchi-local-ai.png" alt="" height="72">
<img src="docs/assets/small/benchi-agent.png" alt="" height="72">
<br><sub>Ollama · LM Studio · Docker · local engines · agents</sub>
</p>

gbtui only uses **gbench's public contract**: it runs the `gbench` CLI and reads the result folder. It never imports gbench, so a gbench update cannot break it silently: [contract tests](#gbt-keeps-gbenchs-contract) run gbt's CLI against gbench's on every commit, push and PR.

## 🛡️ Benchmarks in a sandbox: Docker Sandboxes

Benchmarking a model means **running code nobody has reviewed**. Coding suites execute what the model wrote (cruxeval, lcb, codeforces, scicode…), agentic suites hand it a shell (terminal_bench, the SWE-bench family), and grader suites start containers. Run on your machine, that code shares your files, your network and, through the Docker socket, root on your host.

gbtui's `sbx` runtime runs gbench inside a [Docker Sandboxes](https://docs.docker.com/ai/sandboxes/) **microVM** instead:

| | `host` | `docker` | **`sbx`** |
|---|---|---|---|
| Isolation boundary | none: your user | a container, sharing your kernel | **a virtual machine with its own kernel** |
| Model-written code | on your machine (bubblewrap on Linux only) | in the container | **inside the microVM**, plus bubblewrap |
| Grader containers | your Docker | your Docker, through **the mounted socket (root on the host)** | **the sandbox's own Docker daemon**, never yours |
| Files it can see | everything your user can | the results folder (+ the socket) | **only gbtui's results folder** |
| Network | everything | everything | **only what gbtui allows, for this sandbox only** |
| Runs every suite class | no (macOS: HTTP and grader only) | grader suites only with the socket | **yes** |

What gbtui does so the sandbox stays tight without getting in your way:

- **One step to set up.** `gbt sbx init` (or Runtimes → `i`) creates the sandbox, installs gbench inside it, and adds **one network rule scoped to that sandbox, never global**: Hugging Face, the install sources, your saved endpoints and gbtui's endpoint adapter. You don't approve anything by hand, and nothing else gets out.
- **Build hosts only with your OK.** Grader images are built inside the sandbox, by its own Docker. The extra rule for build sources (Docker Hub, distro mirrors, PyPI, npm, GitHub…) is added **only after you accept** the build, and only for this sandbox.
- **Secrets by name.** API keys reach gbench as `-e NAME`, read from gbtui's own environment. The value never appears on a command line, in a log or in the run folder.
- **Only the results come back.** The microVM mounts gbtui's results folder at the same path, so results, traces and the Observatory work exactly as with any other runtime.

`runtime: auto` uses the host when it can run a suite and falls back to `sbx`. **To keep every run sandboxed, choose `sbx`**: Runtimes → Enter on sbx, Settings → Runtime, or `gbt run … --runtime sbx`. The Runtimes screen says what each runtime can run here and, if something is missing, the exact command to fix it.

## Install

```sh
curl -fsSL https://raw.githubusercontent.com/emi-dm/gbtui/main/install.sh | bash
```

The [installer](install.sh) works on macOS and Linux (Windows: WSL), needs no sudo, and installs for your user only:

| What | Where |
|---|---|
| gbtui, built | `~/.local/share/gbtui/app` |
| Node.js 24, **only if yours is missing or older** (checksum-verified) | `~/.local/share/gbtui/node` |
| the `gbt` and `gbtui` commands | `~/.local/bin` |
| [uv](https://docs.astral.sh/uv/) (if missing) and gbench, via `gbt setup` | `~/.local/bin`, uv's tool dir |

Run the same command again to **update**. Options are environment variables for `bash`, e.g. `curl -fsSL …/install.sh | GBTUI_NO_SETUP=1 bash`:

| Variable | Default | |
|---|---|---|
| `GBTUI_REF` | `main` | branch or tag to install |
| `GBTUI_HOME` | `~/.local/share/gbtui` | install root |
| `GBTUI_BIN` | `~/.local/bin` | where `gbt` and `gbtui` go |
| `GBTUI_NO_SETUP=1` | | skip uv and gbench (run `gbt setup` later) |

Uninstall: `rm -rf ~/.local/share/gbtui ~/.local/bin/gbt ~/.local/bin/gbtui`.

<details>
<summary>From a checkout instead</summary>

Requirements: Node.js 24 and uv.

```console
$ npm install
$ npm run build          # compiles to dist/
$ npm install -g .       # puts `gbt` and `gbtui` on your PATH
$ gbt setup              # installs gbench with uv (Python 3.12 managed by uv)
$ gbt doctor
```

During development you can skip the build and run the sources directly with `node src/main.ts`.

</details>

<details>
<summary>Coming from the Python gbench-tui</summary>

The old gbench-tui also installs a `gbt` command (a uv tool in `~/.local/bin`), and its `gbt setup` added a `gbench-tui` agent skill and a `gbench-tui` MCP server to your agents. Whichever `gbt` comes first on your PATH wins, and agents may still call the old one. gbtui is always available as `gbtui`. Use that name to clean up:

```console
$ gbtui legacy                  # shows what the old one left: command, skill, MCP entries
$ gbtui legacy --remove --yes   # uv tool uninstall + removes its skill and MCP entries (configs backed up)
$ gbt doctor                    # now gbt is gbtui
```

</details>

## Quick start

```console
$ gbt                                   # the TUI
$ gbt endpoint add --url http://localhost:11434 --model lfm3:1.7b-nvfp4
✓ lfm3-1.7b-nvfp4: lfm3:1.7b-nvfp4 @ http://localhost:11434/v1
  provider   ollama · nvfp4 · completion, tools, thinking
  tokenizer  LiquidAI/LFM3-1.7B (fingerprint: fingerprint match among 8 candidates)
$ gbt run --evals gsm8k --eval-limit 20 --thinking
$ gbt run --pillar coding               # a whole pillar
$ gbt leaderboard
$ gbt docs                              # the full guide, in your browser
```

In the TUI: `1` New run · `2` Observatory · `4` Endpoints · `5` Results · `7` Suites · `9` Runtimes · `w` Docs · `?` every key · `t` theme (17 of them).

## An endpoint is a URL and a model id

gbench needs a Hugging Face tokenizer for any remote endpoint. You don't need to know which one. `gbt endpoint add` does the following:

1. Detects the server: Ollama, LM Studio, llama.cpp, vLLM, SGLang or any other OpenAI-compatible server.
2. Reads the served model's structural fingerprint: architecture, layers, widths, heads, vocabulary and context.
3. Searches the Hub for candidate repos.
4. Follows quantized and fine-tuned repos back to their `base_model` root.
5. Accepts a repo only when its `config.json` matches the fingerprint.

A tokenizer that ships Python code (`trust_remote_code`) is flagged and never enabled without your explicit consent.

## Local engines

`gbt endpoint discover` finds what's running locally:

- Ollama (`:11434`)
- LM Studio (`:1234`)
- llama.cpp (`:8080`)
- vLLM (`:8000`)
- SGLang (`:30000`)
- Docker Model Runner (`:12434`)

It also lists the models each one serves.

- `gbt endpoint pull` downloads a model into Ollama, or into Docker Model Runner with `--docker`.
- `gbt endpoint load|unload` keeps a model in memory or frees it (Ollama, LM Studio, llama-server).
- `gbt endpoint import-gguf <file>` adds a local GGUF. It runs through `llama-server`, which starts on demand when a run needs it. The tokenizer is read from the GGUF's own metadata.

## Where gbench runs

Some suites need more than HTTP:

| needs | suites | runs on |
|---|---|---|
| HTTP only | gsm8k, mmlu, gpqa, … | anywhere |
| Linux sandbox (bubblewrap) | cruxeval, lcb, codeforces, scicode, … | Linux host, `sbx`, `docker` |
| grader containers (gbench starts helper containers from images it builds) | swe_bench_*, terminal_bench, bfcl, aime, … | host with Docker, `sbx`, `docker` + socket |

With the default `runtime: auto`, gbtui picks the runtime:

- **`host`**: gbench runs directly on this machine.
- **`sbx`**: a [Docker Sandboxes](https://docs.docker.com/ai/sandboxes/) microVM with its own Docker daemon. It is the most isolated option.
- **`docker`**: an ephemeral container made from gbtui's **runner image** (`gbtui/gbench`, built from [`docker/Dockerfile.gbench`](docker/Dockerfile.gbench) with `gbt docker build`). Paths are mounted at the same location as on the host, so docker-out-of-docker suites find their files.

`gbench --preflight`, run inside the chosen runtime, has the final word. `gbt plan` shows the decision and the reason for it. `gbt docker build` prepares the docker runtime.

`gbt sbx init` (or Runtimes → `i` in the TUI) prepares the sandbox in one step. It creates the sandbox and adds one network rule **scoped to that sandbox only** (never global), so you don't approve anything by hand. The rule covers Hugging Face, the install sources (astral.sh, PyPI, GitHub), every saved endpoint and gbtui's endpoint adapter. Then it installs gbench. Before each run, gbtui adds any new endpoint to the rule. `--dry-run` only prints the commands.

Two kinds of images, not to be mixed up: the **runner image** `gbtui/gbench` is what gbench runs in, for the `docker` runtime only. **Grader images** (e.g. `gbench-matharena:<rev>` for `aime`) are helper containers gbench starts during a suite, in any runtime; gbench builds them from its repo and never pulls them. gbtui checks and builds them with your consent (see below).

## Thinking and reasoning budget

**Thinking** (`--thinking`) lets reasoning models think, up to `--max-output-tokens` per reply. gbench has no option to cap the thinking alone, so gbtui puts a small **endpoint adapter** (an OpenAI-compatible proxy on `127.0.0.1:11439`) between gbench and the server when a run needs one:

- **Reasoning budget**: when a reply has used N reasoning tokens and has not started its answer, the adapter stops it. It then asks again with the reasoning so far plus an **end message** as a prefilled assistant turn, with thinking off, and gbench gets one reply: reasoning, then answer. Set the budget per model (`gbt endpoint set <name> --reasoning-budget 2048 --reasoning-end-message "…"`, or Endpoints → `R`) or per run (`gbt run … --thinking --reasoning-budget 1024`, or the New run form). Runs with a budget are tagged `reasoning_budget:N`.
- **Ollama's thinking switch**: Ollama ignores gbench's `chat_template_kwargs.enable_thinking=false`, so a reasoning model thinks anyway, and short suite caps cut every reply before the answer (LFM3 1.7B: gsm8k 0 % → 100 % once fixed). For Ollama reasoning models, the adapter maps Thinking off to `reasoning_effort: "none"` (Settings → Ollama thinking switch).

Performance runs never go through the adapter. gbench pins the endpoint URL in the scaffold, so runs through the adapter, like runs in docker/sbx (`host.docker.internal`), get their own `scaffold_id`.

## Images some suites need

Many suites grade or run in a local Docker image that gbench never pulls (aime → `gbench-matharena`, cyberseceval, bfcl, the SWE-bench family…); it builds them from its own repository. Before a run, gbtui asks gbench's own checks, **in the runtime the run will use**, which images are missing, and asks you before building anything:

- **TUI**: starting a run that needs images opens *Images needed*: `y` builds them and then starts the run, `s` runs anyway (those suites end as "infrastructure missing"), `Esc` goes back.
- **CLI**: `gbt run …` prompts on a terminal; `--build-images` builds without asking, `--skip-infra-check` skips the check. `gbt provision --evals aime,cyberseceval [--runtime sbx] [--dry-run] [--yes]` builds them without running anything. `gbt plan` lists what is missing.
- **Agents** (no terminal): the run is refused with `infra_missing` and the list of images, so the agent asks the person first.

Images are built from a checkout of gbench at the exact commit installed in that runtime. With **sbx** they are built inside the sandbox, by its own Docker daemon, where gbench looks for them. Once you accept, gbtui adds a network rule for the build sources (Docker Hub, distro mirrors, PyPI, npm, GitHub…), scoped to the gbtui sandbox only. Prerequisites that are not images, such as datasets (codeforces' `generated_tests` mirror), `GEMINI_API_KEY`, checkouts (API-Bank, LiveBench) or `/dev/kvm`, are listed with gbench's exact instructions but not done for you.

## Benchmarks and documentation

Run a whole pillar with `gbt run --pillar coding` (or `--pillar 3`; several: `--pillar coding,mathematics`, combinable with `--evals`). In the TUI, New run → **Pillar** (←→), or press `p` in the suite picker to select/unselect the highlighted suite's whole pillar.


`gbt suites --explain <suite>` and the TUI's Suites screen explain what every suite measures: its headline metric, the other metrics it reports, their range and which direction is better. `gbt docs` (or `w` on Home) opens the full documentation in your browser, including every benchmark. It is one offline HTML page; `npm run docs` regenerates [`docs/index.html`](docs/index.html).

## Memory fit

`gbt mem` and the TUI's Memory fit screen call [hf-mem](https://github.com/alvarobartt/hf-mem) (`-o json`) and compare its estimate with the memory detected on this machine. For a quantized endpoint, gbtui picks the GGUF file that matches the served quantization (e.g. `LFM3-1.7B-NVFP4.gguf`), so the estimate is for the weights actually being served.

## For agents

```console
$ gbt context --json                                    # start here
$ gbt plan --evals gsm8k --eval-limit 20 --json        # exact command, runtime, gbench --dry-run
$ gbt run --evals gsm8k --background --idempotency-key k1 --origin agent --json
$ gbt wait <job_id> --json
$ gbt traces <run_id> gsm8k --failures --json
$ gbt gate <baseline> <candidate> --max-drop 1 --json  # exit 0 pass · 1 fail · 2 not comparable
$ gbt view live                                         # what the human sees
$ gbt schema --json                                     # every command's input/output schema
$ gbt install-skill                                     # ~/.claude/skills and ~/.agents/skills
$ gbt run --endpoint a,b,c --evals gsm8k --json         # a batch: queued jobs, one after another
$ gbt metrics --json · gbt db query "select * from v_model_summary" · gbt report · gbt export latest --out ds
```

Runs started from Claude Code, Codex, Gemini CLI, opencode, Cursor or aider are tagged with the agent's name automatically, from the environment their harness sets. Set `GBTUI_AGENT=<name>` for any other agent.

Approvals are opt-in. With `gbt policy --init`, runs started by agents and runs that start Docker containers wait for a human: the TUI's Approvals screen or `gbt approve <job>`.

Scores are always gbench's own numbers. gbtui shows `scaffold_id` and `leaderboard_comparable` next to them. It refuses to compare runs whose subject and scaffold both changed (gbench's Scaffold Contract).

## Develop

```console
$ npm install             # also turns on the git hooks below
$ node src/main.ts        # Node 24 runs the TypeScript directly
$ npm test                # unit, screens, e2e (with a scripted fake gbench), contract (needs gbench)
$ npm run test:fast       # unit + screens, ~1 s
$ npm run test:contract   # gbt's CLI against the real gbench CLI
$ npm run typecheck
$ npm run build           # dist/
$ npm run build:native    # one native executable with scriptc (dist/gbt, ~19 MB, starts in ~5 ms)
```

### gbt keeps gbench's contract

gbench publishes its contract in its repository: [`docs/cli-reference.md`](https://github.com/google-deepmind/gbench/blob/main/docs/cli-reference.md) (flags), [`docs/results.md`](https://github.com/google-deepmind/gbench/blob/main/docs/results.md) (results layout, fields, provenance, exit codes), [`docs/scaffold-versioning.md`](https://github.com/google-deepmind/gbench/blob/main/docs/scaffold-versioning.md) (the Scaffold Contract) and [`docs/environment-variables.md`](https://github.com/google-deepmind/gbench/blob/main/docs/environment-variables.md). gbtui depends on gbench only through that contract, and [`test/contract`](test/contract) checks it in two layers. Only gbt and gbench are involved: no coding agent and no endpoint adapter, with an isolated config and a scripted OpenAI-compatible server instead of a model.

**1. Against the documents** ([`docs.test.ts`](test/contract/docs.test.ts)). It reads those files at the exact gbench commit installed, and fails as soon as gbench changes what gbtui relies on:

| Checked | Against |
|---|---|
| every flag gbtui passes exists, with the documented type (bare flag, one value, list) | `cli-reference.md` |
| exit codes are exactly 0 / 1 / 2 with the documented meaning, and gbtui maps them that way (`[INFRA REQUIRED]` is a harness error) | `results.md` |
| the files gbtui reads are in the documented layout, and the provenance fields it shows are documented | `results.md` |
| the Scaffold Contract version is the one gbtui compares runs under (`scaffold_contract` in `gbench-compat.json`) | `scaffold-versioning.md`, `gbench/core/scaffold.py` |
| `GBENCH_SANDBOX=required` is a documented value; the web auth token is the documented one | `environment-variables.md` |

**2. Against gbench's behaviour** ([`cli.test.ts`](test/contract/cli.test.ts), [`live.test.ts`](test/contract/live.test.ts)). `gbt … --json` runs as a process and drives the real `gbench` CLI:

| | |
|---|---|
| `gbt plan` | gbench accepts every command and mode gbtui builds (`--dry-run`) |
| `gbt suites` | `gbench --list` parses with no degraded section |
| `gbt run` | a real gsm8k run finishes; its `eval_*.json` carries every field `results.md` promises; `metadata.json` has each condition's scaffold and subject ids |
| exit codes | a failing Golden Set exits **1** (`verdict_failed`); a suite without its grader image exits **2** (`harness_error`) |
| `gbt show` / `gbt events` | the run folder reads back whole; gbench's log lines became run and suite events |
| `gbt provision` | gbench's preflight API still names each missing grader image and its exact `docker build` |

It runs at three points:

| When | What | Where |
|---|---|---|
| every commit | typecheck + unit and screen tests | git hook [`.githooks/pre-commit`](.githooks/pre-commit) |
| every push | typecheck + all tests, contract included; refused if gbench is not installed | git hook [`.githooks/pre-push`](.githooks/pre-push) |
| every push and PR | the same, on Linux, against the **pinned** gbench (the commit in [`gbench-compat.json`](gbench-compat.json), must pass) and **gbench@main** (early warning) | [`ci.yml`](.github/workflows/ci.yml) |
| weekly | gbench@main and hf-mem | [`gbench-canary.yml`](.github/workflows/gbench-canary.yml) |

`npm install` turns the hooks on (`git config core.hooksPath .githooks`); `--no-verify` skips them once. To move to a newer gbench: once gbench@main passes, update `tested` (and `scaffold_contract`, if the Scaffold Contract changed) in `gbench-compat.json`. Locally, the document tests fetch gbench's docs into `~/.cache/gbtui/gbench-src/<commit>` (or use `GBENCH_SRC`); in CI they can't be skipped.

Layout:

- [`src/gbench/`](src/gbench) is the only code that knows gbench.
- [`src/hfmem/`](src/hfmem) is the only code that knows hf-mem.
- [`src/runtime/`](src/runtime) handles where gbench runs: host, docker and sbx.
- [`src/core/`](src/core) holds the runner, jobs, results, comparison and SQLite.
- [`src/cli/`](src/cli) is the agent CLI.
- [`src/ui/`](src/ui) is the TUI.

The `sbx` runtime is covered by end-to-end tests against a fake `sbx` CLI that follows Docker Sandboxes' documented syntax (`test/fake/sbx`). A real sandbox can't be nested inside another, so check it once by hand on a host with Docker Sandboxes:

```console
$ gbt sbx init --yes                 # creates gbtui-runner and installs gbench inside it
$ gbt run --golden --runtime sbx
```


## License

Apache-2.0
