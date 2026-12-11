---
name: gbtui
description: Benchmark LLM endpoints with Google DeepMind's gbench through `gbt`, gbench's terminal UI and agent CLI. Use when the user wants to evaluate, benchmark, compare or regression-gate a model served behind an OpenAI-compatible endpoint (Ollama, LM Studio, llama.cpp, vLLM, SGLang, hosted APIs), estimate whether a model fits in memory, inspect failing samples, or read gbench results — even if they only say "benchmark this model", "run gsm8k", "is it better than yesterday's run" or "does it fit on my GPU".
---

# gbtui (`gbt`)

`gbt` drives gbench (google-deepmind/gbench) through its public CLI and reads its result
files. Every command takes `--json` and answers with one envelope:

```json
{"schema_version":"1.0","ok":true,"data":{...}}
{"schema_version":"1.0","ok":false,"error":{"code":"...","message":"...","hint":"..."}}
```

Exit codes: `0` ok · `1` a verdict failed (gate, Golden Set) · `2` config, validation or
harness error · `124` timeout. Error codes are a closed list: `gbt schema --json`.
Input/output schema of any command: `gbt schema <command> --json`.

## Workflow

1. **Context first.** `gbt context --json` → gbench version, runtimes (what can run here),
   endpoints, active runs. If gbench is missing: `gbt setup`.
2. **Endpoint: URL + model id only.** `gbt endpoint add --url <base_url> --model <id> --json`.
   gbtui detects the provider, quantization, capabilities and the Hugging Face tokenizer
   (gbench needs one). Confirm the detected tokenizer with the user. If the result is
   `tokenizer_unresolved`, show `data.tokenizer.alternatives` and pass `--tokenizer <repo>`.
   Never pass `--trust-remote-code` without the user's explicit consent (it runs repo code).
3. **Plan.** `gbt plan --evals gsm8k,gpqa_diamond --eval-limit 20 --json` → exact gbench
   command, runtime chosen and why, policy, and gbench's own `--dry-run` verdict.
   Tell the user what will run before running it.
4. **Run in the background.**
   `gbt run --evals gsm8k --eval-limit 20 --background --idempotency-key <stable-key> --origin agent --json`
   → `job_id`. Retrying with the same key returns the same job. If the answer is
   `approval_required`, tell the user: a person approves in the TUI (Approvals) or with
   `gbt approve <job_id>` in their own terminal, then you `gbt wait <job_id>`. You cannot approve:
   `gbt approve` answers `human_required` to agents, and never pass `--origin cli` to get around a
   policy: the person observes and decides, you execute. If the answer is `infra_missing`, the
   suites need grader images, helper containers gbench starts during a suite (gbench builds them, never pulls them; `error.data.builds` lists
   them, and `error.data.manual` lists steps gbtui does not do). Building can take minutes and
   several GB: ask the user, and only with their yes re-run with `--build-images` (or
   `gbt provision --evals … --yes`). `--skip-infra-check` runs anyway, but those suites will fail.
5. **Wait / watch.** `gbt wait <job_id> --timeout 3600 --json`, or `gbt status <job_id> --json`,
   or stream `gbt events --follow --run <job_id>`.
6. **Read results.** `gbt show <run_id> --json` (scores + provenance), `gbt traces <run_id> <suite> --failures --json`.
7. **Compare / gate.** `gbt compare <baseline> <candidate> --json`;
   `gbt gate <baseline> <candidate> --max-drop 1 --json` (exit 0 pass, 1 fail, 2 not comparable).

## Rules

- **Report gbench's numbers verbatim** and cite `run_id`, `scaffold_id` and
  `leaderboard_comparable` (with its reason) next to every score. `mean_pct_gbtui` is
  gbtui's average, never a gbench metric.
- A result is the pair (subject, scaffold): compare models only under the same
  `scaffold_id`. `gbt compare` says `not_comparable` when both ids moved — do not compare then.
- `accuracy: null` means gbench withheld the score (harness error); never report it as 0.
- Exit 2 / `harness_error` is not a verdict on the model: read the log (`gbt status`) and fix
  the setup (missing image, tokenizer, network) instead of reporting a bad score.
- `--max-output-tokens` (default 64000) is sent as-is only with `--thinking`; without it each
  suite uses its official cap (e.g. gsm8k 256). Reasoning models usually need `--thinking`.
- Secrets travel by env var **name** (`--api-key-env OPENROUTER_API_KEY`), never by value.
- Reasoning budget: `--reasoning-budget N` (with `--thinking`) caps reasoning tokens per reply;
  gbtui's adapter then makes the model answer. Per model: `gbt endpoint set <name> --reasoning-budget N`.
- A whole pillar: `gbt run --pillar coding` (number or name: general, mathematics, coding, long, tool, multimodal).
- What a suite's numbers mean: `gbt suites --explain <suite> --json` (headline metric, range, direction).
- Suites have needs: HTTP only (anywhere), Linux sandbox (bubblewrap: cruxeval, lcb, codeforces,
  scicode…), Docker (swe_bench_*, terminal_bench, bfcl…). `gbt suites --json` lists `needs`;
  `gbt plan` picks the runtime (`host`, `docker`, `sbx`) and `--preflight` checks for real.

## The human is watching

The TUI is the human's observatory: every run you start appears there live, tagged with your
agent name (detected from your environment), and each step goes into a lab notebook. Keep runs
legible: use `--idempotency-key`, start long work with `--background`, and don't start a
second batch while one is queued unless the user asked. Several endpoints at once:
`gbt run --endpoint a,b,c ... --json` queues one job per endpoint.

## Local engines

`gbt endpoint discover --json` lists local servers and the models they serve, and
`gbt endpoint discover --add <model-id>` adds one. `gbt endpoint pull <model>` downloads into
Ollama. Use `gbt endpoint load|unload <name>` to keep a model in memory or free it.
`gbt endpoint import-gguf <file>` serves a GGUF with llama-server, which starts on demand.

## Other commands

`gbt runs` · `gbt leaderboard [--comparable]` · `gbt suites [--pillar X]` · `gbt mem [repo] --context N`
(memory fit via hf-mem) · `gbt hardware` · `gbt jobs` · `gbt cancel <job>` · `gbt annotate <run> --note …`
· `gbt metrics` · `gbt db sync|query "<select>"` · `gbt export <runs> --out <dir> [--format parquet]`
· `gbt report` (HTML) · `gbt docs` (open the docs) · `gbt sbx init` (sandbox, network, gbench: one step) · `gbt view <screen>` (exactly what the human sees in the TUI) · `gbt doctor`.
