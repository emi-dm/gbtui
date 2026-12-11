<div align="center">

<img src="docs/assets/small/logo.png" alt="gbtui" width="128">

# gbtui

### You observe. Agents execute.

The terminal UI and agent CLI for Google DeepMind's [gbench](https://github.com/google-deepmind/gbench).

[![Node 24](https://img.shields.io/badge/node-%E2%89%A5%2024-3c873a?logo=node.js&logoColor=white)](https://nodejs.org)
[![gbench 0.6](https://img.shields.io/badge/gbench-0.6-4285f4)](https://github.com/google-deepmind/gbench)
[![89 suites](https://img.shields.io/badge/benchmarks-89%20suites-b07cff)](#what-it-does)
[![License](https://img.shields.io/badge/license-Apache--2.0-blue)](LICENSE)

```sh
curl -fsSL https://raw.githubusercontent.com/emi-dm/gbtui/main/install.sh | bash
```

[Philosophy](#philosophy) · [Quick start](#quick-start) · [Approvals](#approvals) · [Sandbox](#the-sandbox) · [For agents](#for-agents) · [Uninstall](#uninstall)

</div>

---

## Philosophy

**You are the observer; agents are the executors.** Coding agents (Claude Code, Codex, Gemini CLI…) plan and run the benchmarks through `gbt … --json`. You watch, and you decide when it matters. Three principles follow from that:

| | |
|---|---|
| 🔭 **Agents run, you watch** | Every run shows up live in the **Observatory**, tagged with who started it. A **lab notebook** tells what each agent did, where and with what outcome. |
| ✋ **Agents ask, you decide** | Anything with a cost or a risk waits for a person: [approvals](#approvals) for agents' runs, building grader images, trusting a tokenizer's code. An agent can't say yes for you. |
| 📏 **gbench's numbers, untouched** | gbtui only drives gbench's public CLI and reads its results. Scores are gbench's own, with their provenance; [contract tests](#gbt-keeps-gbenchs-contract) fail the moment gbench changes. |

<p align="center">
<img src="docs/assets/small/benchi-agent.png" alt="" height="64">
<img src="docs/assets/small/benchi-ollama.png" alt="" height="64">
<img src="docs/assets/small/benchi-lmstudio.png" alt="" height="64">
<img src="docs/assets/small/benchi-docker.png" alt="" height="64">
<img src="docs/assets/small/benchi-local-ai.png" alt="" height="64">
</p>

## Quick start

```sh
curl -fsSL https://raw.githubusercontent.com/emi-dm/gbtui/main/install.sh | bash
gbt                                                  # the TUI: Observatory, results, suites…
gbt endpoint add --url http://localhost:11434 --model lfm3:1.7b-nvfp4
gbt install-skill                                    # teach your coding agents to use gbt
```

Then ask your agent to benchmark a model, and watch it in the Observatory (`2`). Or run one yourself: `gbt run --evals gsm8k --eval-limit 20`. `gbt docs` opens the full guide in your browser.

## What it does

- **Any OpenAI-compatible endpoint.** `gbt endpoint add` detects Ollama, LM Studio, llama.cpp, vLLM, SGLang… and finds the right Hugging Face tokenizer by fingerprinting the served model. `gbt endpoint discover` lists what runs locally.
- **89 suites, explained.** `gbt suites --explain <suite>` and the Suites screen say what each one measures and which direction is better. `gbt run --pillar coding` runs a whole pillar.
- **Three runtimes.** `host`, `docker` or a Docker Sandboxes microVM ([`sbx`](#the-sandbox)), picked per suite.
- **Grader images on demand.** Suites that grade inside images gbench never pulls (aime, cyberseceval, the SWE-bench family…) are checked before the run; gbtui builds them, in the run's runtime, only after you say yes.
- **Reasoning budget.** An endpoint adapter caps thinking tokens and appends an end message, and fixes Ollama ignoring "thinking off".
- **Results you can trust.** Results, sample traces, A/B comparison, a leaderboard, regression gates (`gbt gate`), SQLite and Parquet export, memory fit (`gbt mem`).

Details for each are in `gbt docs`.

## Approvals

Approvals are **off by default**. Turn them on with `gbt policy --init`, which writes `~/.config/gbtui/policy.json` (off again: `gbt policy --off`). Then a run waits for a person when:

| The run… | Why |
|---|---|
| is started by an **agent** (detected from its environment, or `--origin agent`) | You decide what agents spend your hardware and time on. |
| includes a suite that starts **grader containers** (aime, bfcl, the SWE-bench family, terminal_bench…) or needs **/dev/kvm**, or is a `--quality` run | They run containers on your machine. |
| matches `require_approval_for_suites` or `require_approval_for_runtimes` in the policy | Your own rules. `blocked_suites` refuses a suite outright. |

Runs you start **in the TUI** never wait: you are the one who approves. From the CLI, a run that needs approval becomes a waiting job.

Then:

- **The agent** gets `approval_required` with the job id. It tells you, and waits with `gbt wait <job>`.
- **You** approve or deny in the TUI (Approvals, `3`: `y` approves, `n` denies with a note the agent sees), or in your own terminal with `gbt approve <job>` / `gbt deny <job> --note "…"`.
- **An agent can't approve**, its own job or any other: `gbt approve` answers `human_required`. It may deny (that only stops a run), recorded under its name.

Approvals keep cooperative agents in check; they are not a security boundary. An agent is recognised by its environment, and `--origin cli` lets a person run gbt from inside an agent's shell. For code you don't trust, the boundary is [the sandbox](#the-sandbox).

Different from approvals, and always on: building grader images asks first (TUI dialog, a terminal prompt, `--build-images`; agents get `infra_missing`), and a tokenizer that ships code is never trusted without your explicit consent.

## The sandbox

Benchmarking runs **code nobody reviewed**: what the model wrote (cruxeval, lcb, codeforces…), shells for agents (terminal_bench, SWE-bench) and grader containers. The `sbx` runtime runs gbench in a [Docker Sandboxes](https://docs.docker.com/ai/sandboxes/) **microVM**:

| | `host` | `docker` | **`sbx`** |
|---|---|---|---|
| Boundary | your user | a container, your kernel | **a VM with its own kernel** |
| Grader containers | your Docker | your Docker, via **the socket (root on the host)** | **its own Docker** |
| Files it sees | everything you can | results folder + socket | **only gbtui's results folder** |
| Network | everything | everything | **only what gbtui allows, for this sandbox** |

`gbt sbx init` (or Runtimes → `i`) sets it up in one step: it creates the sandbox, installs gbench and adds **one network rule scoped to that sandbox** (Hugging Face, install sources, your endpoints). Build hosts are added only once you accept an image build. Keys travel by name (`-e NAME`), never on a command line. `auto` uses the host when it can; to sandbox every run, pick `sbx` (Runtimes → Enter, or `--runtime sbx`).

## For agents

```sh
gbt context --json                                       # start here
gbt plan --evals gsm8k --eval-limit 20 --json            # exact command, runtime, gbench --dry-run
gbt run --evals gsm8k --background --idempotency-key k1 --origin agent --json
gbt wait <job_id> --json
gbt traces <run_id> gsm8k --failures --json
gbt gate <baseline> <candidate> --max-drop 1 --json      # 0 pass · 1 fail · 2 not comparable
gbt schema --json                                        # every command's input/output schema
```

A versioned envelope, closed error codes and stable exit codes. `gbt install-skill` adds the [skill](skills/gbtui/SKILL.md) that teaches agents the workflow, approvals included. Runs from Claude Code, Codex, Gemini CLI, opencode, Cursor or aider are tagged automatically; `GBTUI_AGENT=<name>` for any other.

## Install

The installer works on macOS and Linux (Windows: WSL), needs no sudo and installs for your user only: gbtui in `~/.local/share/gbtui/app`, a private Node.js 24 only if yours is missing or older, `gbt`/`gbtui` in `~/.local/bin`, then uv (if missing) and gbench. Run it again to update. Options: `GBTUI_REF` (branch or tag), `GBTUI_HOME`, `GBTUI_BIN`, `GBTUI_NO_SETUP=1` (skip gbench), e.g. `curl … | GBTUI_NO_SETUP=1 bash`.

<details>
<summary>From a checkout · coming from the Python gbench-tui</summary>

```console
$ npm install && npm run build && npm install -g .   # Node 24 and uv required
$ gbt setup                                         # installs gbench
```

The old gbench-tui also installs a `gbt`. gbtui is always `gbtui` too: `gbtui legacy` shows what the old one left, `gbtui legacy --remove --yes` removes it.

</details>

## Develop

```console
$ npm install             # also turns on the git hooks
$ node src/main.ts        # Node 24 runs the TypeScript directly
$ npm test                # unit, screens, e2e (scripted fake gbench), contract (real gbench)
$ npm run test:fast       # unit + screens, ~1 s
$ npm run build:native    # one native executable (scriptc)
```

`src/gbench/` is the only code that knows gbench, `src/runtime/` where it runs, `src/core/` the runner, jobs and results, `src/cli/` the agent CLI, `src/ui/` the TUI.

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

`npm install` turns the hooks on (`git config core.hooksPath .githooks`); `--no-verify` skips them once. To move to a newer gbench: once gbench@main passes, update `tested` (and `scaffold_contract`, if the Scaffold Contract changed) in `gbench-compat.json`. Locally, the document tests fetch gbench's docs into `~/.cache/gbtui/gbench-docs/<commit>` (or use `GBENCH_SRC`); in CI they can't be skipped.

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



## Uninstall

gbtui keeps its own files in three folders. Running benchmarks also leaves things **outside** them: the sandbox, Docker images, gbench and its downloads. Remove them in this order. Each step is independent, so skip what you want to keep.

**1. The Docker Sandbox** (`sbx` runtime): the microVM, gbench inside it, the grader images built in it, its own Docker and its network rules.

```sh
sbx rm --force gbtui-runner         # stops and deletes it; the rules scoped to it go with it
sbx volume ls                       # volumes kept after removal, if any: sbx volume rm <name>
```

**2. Docker images** on your machine: the runner image of the `docker` runtime (`gbtui/gbench`), and the grader images built for the `host` and `docker` runtimes (`gbench-*`, `aider-benchmark`).

```sh
docker images --format '{{.Repository}}:{{.Tag}}' \
  | grep -E '^(gbtui/gbench|gbench-[a-z0-9-]+|aider-benchmark):' \
  | while read -r img; do docker rmi "$img"; done
docker builder prune                # build cache those images left (asks first; this cache is shared with your other builds)
```

Some suites (the SWE-bench family, terminal_bench…) pull their own task images while they run. List them with `docker images` and remove the ones you recognise.

**3. gbench** and what it downloaded:

```sh
uv tool uninstall gbench
rm -rf ~/.cache/gbench              # gbench's caches and prerequisites (datasets, checkouts, snapshots)
```

**4. gbtui**: its settings, results, caches and the program itself.

```sh
rm -rf ~/.config/gbtui              # settings, endpoints, policy
rm -rf ~/.local/share/gbtui         # results and the SQLite copy; with install.sh, also the app and its private Node.js
rm -rf ~/.cache/gbtui               # events, heartbeats, gbench sources fetched to build images, the docs page
rm -f ~/.local/bin/gbt ~/.local/bin/gbtui                                   # install.sh's launchers
rm -rf ~/.claude/skills/gbtui ~/.agents/skills/gbtui ~/.codex/skills/gbtui  # gbt install-skill
```

If you installed from a checkout with `npm install -g .`, run `npm uninstall -g gbtui` instead of removing the launchers. Moved folders (`GBTUI_HOME`, `GBTUI_DATA`, `GBTUI_CACHE`, `GBTUI_RESULTS`, or a results folder set in Settings) have to be removed from where you put them. **`~/.local/share/gbtui/results` holds every run you made**: copy it first if you want to keep them.

**5. Optional, shared with other tools.** Only remove these if nothing else uses them:

- **Hugging Face cache**: tokenizers and datasets gbench downloaded are in `~/.cache/huggingface` (or `$HF_HOME`). Other tools use it too: `hf cache ls` shows what is there and `hf cache rm <repo>` removes one, or `rm -rf ~/.cache/huggingface` drops all of it.
- **Models** you pulled through gbtui stay in their engine: `ollama rm <model>`, `docker model rm <model>`.
- **uv**, if the installer added it and you don't use it otherwise: `uv cache clean && rm -f ~/.local/bin/uv ~/.local/bin/uvx`.
- **The PATH line** the installer suggested in `~/.zshrc` or `~/.bashrc`: `~/.local/bin` is used by other tools too, so leave it unless you only added it for gbtui.
- **The old Python gbench-tui**: `gbtui legacy --remove --yes` before step 4, while `gbtui` still exists, and its Docker image: `docker rmi gbench-tui/gbench:latest`.

## License

Apache-2.0
