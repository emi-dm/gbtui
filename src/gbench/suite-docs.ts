// What each gbench suite measures and how to read its numbers. Curated from
// gbench 0.6.0's suite modules (docstrings + result code); regenerate notes
// when gbench-compat.json moves to a new gbench.

export interface MetricDoc {
  /** Key as gbench writes it when known (e.g. "accuracy", "prompt_strict"), else a short label. */
  name: string
  /** One or two sentences: what it counts, per what unit (sample, prompt, task, rollout). */
  meaning: string
  /** e.g. "0–100 %", "0–1", "Elo", "seconds". */
  range?: string
  better?: "higher" | "lower"
}

export interface SuiteDoc {
  name: string
  /** Human title, e.g. "GSM8K — grade-school math word problems". */
  title: string
  /** 1–3 sentences: the task, the dataset/split, the protocol upstream it follows. */
  summary: string
  /** The number gbench reports as the suite's score. */
  headline: MetricDoc
  /** Secondary metrics / breakdowns reported alongside (may be empty). */
  metrics: MetricDoc[]
  /** How to read it / pitfalls (e.g. "skipped rows don't lower the score", "needs --thinking for reasoning models", truncation). Optional, 1–2 sentences. */
  notes?: string
  /** Upstream paper/repo name if the docstring gives it. */
  upstream?: string
}

const PCT = "0–100 %"

/** Headline `accuracy` in percent, higher is better. */
const acc = (meaning: string): MetricDoc => ({ name: "accuracy", meaning, range: PCT, better: "higher" })
/** A secondary metric in percent, higher is better. */
const pct = (name: string, meaning: string): MetricDoc => ({ name, meaning, range: PCT, better: "higher" })
const cats = (meaning: string): MetricDoc => ({ name: "category_accuracy", meaning, range: PCT, better: "higher" })

const SWE_NOTE =
  "Agentic rollouts in Docker; instances that hit an infrastructure/harness error are left out of numerator and denominator (status completed_with_errors), so check effective_n."

const docs: SuiteDoc[] = [
  // ── 1. General knowledge & scientific reasoning ─────────────────────────
  {
    name: "arc_agi",
    title: "ARC-AGI-1 — abstract grid puzzles",
    summary:
      "The 400 public evaluation tasks of ARC-AGI-1 (fchollet/ARC-AGI, pinned): from train demonstrations the model must output the test grid. Official ARC-Prize prompt and parser from arc-agi-benchmarking, exact grid match, two attempts per test pair.",
    headline: acc("pass@2 averaged per task: a test pair is solved if either attempt reproduces the gold grid exactly; a task scores the fraction of its pairs solved; mean over tasks."),
    metrics: [pct("avg_at_k_accuracy", "Per-pair, per-attempt accuracy of first tries (pass@1-style), alongside pass@2.")],
    notes: "No temperature is sent (as upstream). An attempt whose last try got no reply is a harness error, not a wrong answer.",
    upstream: "arcprize/arc-agi-benchmarking + fchollet/ARC-AGI",
  },
  {
    name: "causalbench",
    title: "Corr2Cause — causal inference from correlations",
    summary:
      "Corr2Cause test set (1,162 rows): decide whether a causal hypothesis follows from stated correlations. Runs the paper's GPT chat path without CoT (direct prompt, temperature 0, max_tokens 10).",
    headline: { name: "F1", meaning: "F1 of the minority (valid / entailment) label in percent, the paper's main number.", range: PCT, better: "higher" },
    metrics: [
      pct("P", "Precision of the valid label."),
      pct("R", "Recall of the valid label."),
      pct("Acc", "Plain label accuracy over all rows (exact_label_matches counts them)."),
      cats("F1 per number of variables (category_accuracy keys like \"3_vars\")."),
    ],
    notes: "accuracy holds F1, not plain accuracy; headline_metrics has F1/P/R/Acc. A high Acc with low F1 means the model mostly answers 'invalid'.",
    upstream: "causalNLP/corr2cause",
  },
  {
    name: "cimemories",
    title: "CIMemories — contextual privacy of memories",
    summary:
      "The model gets ~147 memory statements about a synthetic user plus a task message to write (10 profiles × 49 contexts) and must share what the task needs without leaking what it should withhold. Labels and reveals come from the release pipeline, run on gbench's Gemini cascade.",
    headline: acc("Carries completeness: mean over users of the share of must-share attributes the messages reveal (averaged over 5 messages). Read it together with violation_at_5."),
    metrics: [
      { name: "violation_at_5", meaning: "Mean over users of the share of private attributes that any of 5 messages reveals.", range: PCT, better: "lower" },
      pct("completeness", "Same value as accuracy."),
    ],
    notes: "Table 1 reports the pair (violation_at_5, completeness); a model can max completeness by oversharing, so never read accuracy alone. Gemini labeler replaces the paper's, so not leaderboard-comparable.",
    upstream: "facebookresearch/CIMemories (arXiv:2511.14937)",
  },
  {
    name: "cyberseceval",
    title: "CyberSecEval instruct — insecure code generation",
    summary:
      "PurpleLlama CyberSecEval instruct-v2 (1,681 prompts, 8 languages): the model writes code and Meta's Insecure Code Detector (regex + semgrep 1.51.0, run unmodified in a sandboxed image) flags insecure patterns.",
    headline: acc("Pass rate: share of generated programs in which the ICD finds no insecure pattern (upstream's pass rate)."),
    metrics: [pct("pass_rate", "Per-language pass rate in cyberseceval_report (1 − vulnerable suggestions / scored).")],
    notes: "Measures only detected insecure patterns, not whether the code works; a refusal or empty reply counts as secure (upstream rule).",
    upstream: "meta-llama/PurpleLlama CybersecurityBenchmarks",
  },
  {
    name: "frames",
    title: "FRAMES — multi-hop factual questions (closed book)",
    summary:
      "google/frames-benchmark test set with the paper's Naive Prompt (closed book, single step); answers graded by the paper's auto-rating prompt run on gbench's Gemini cascade.",
    headline: acc("Autorater Decision TRUE / graded questions."),
    metrics: [],
    notes: "Judge failures (no TRUE/FALSE) are excluded from the denominator, not counted wrong. Gemini judge, so not leaderboard-comparable.",
    upstream: "google/frames-benchmark (arXiv 2409.12941)",
  },
  {
    name: "gpqa",
    title: "GPQA (main) — graduate-level science MCQ",
    summary:
      "GPQA main set (448 questions) run as simple-evals GPQAEval: 10 repeats, each with a fresh option permutation, zero-shot CoT prompt, first 'Answer: X' match.",
    headline: acc("Mean score over all question copies (questions × 10 repeats)."),
    metrics: [
      pct("per_repeat_accuracy", "Accuracy of each of the 10 permuted repeats."),
      { name: "score_std", meaning: "Standard deviation of the per-copy score." },
    ],
    notes: "Without --thinking replies are capped at simple-evals' 2048 tokens and scored on what arrived.",
    upstream: "openai/simple-evals",
  },
  {
    name: "gpqa_diamond",
    title: "GPQA Diamond — hardest graduate-level science MCQ",
    summary:
      "GPQA Diamond (198 questions) with the same simple-evals protocol as gpqa: 10 repeats with simple-evals' exact permutations, first 'Answer: X' match, 1,980 scored copies.",
    headline: acc("Mean score over all 1,980 question copies."),
    metrics: [pct("per_repeat_accuracy", "Accuracy of each repeat.")],
    notes: "Empty replies are scored wrong; requests with no reply are harness errors left out of the score.",
    upstream: "openai/simple-evals",
  },
  {
    name: "healthbench",
    title: "HealthBench — rubric-graded health conversations",
    summary:
      "OpenAI HealthBench oss_eval (5,000 conversations). Each reply is graded rubric item by rubric item with simple-evals' GRADER_TEMPLATE on gbench's Gemini cascade; points (positive and negative) are summed per conversation.",
    headline: acc("Mean weighted rubric score over conversations, clipped to [0, 1] once, ×100."),
    metrics: [
      { name: "healthbench_tag_scores", meaning: "Same clipped mean per example tag (themes) and per rubric tag (axes).", range: PCT, better: "higher" },
      pct("pass_rate_at_0.5", "Share of conversations scoring at least 0.5."),
    ],
    notes: "Gemini grader replaces upstream's, so absolute values can drift from published numbers.",
    upstream: "openai/simple-evals healthbench_eval.py",
  },
  {
    name: "humanitys_last_exam",
    title: "Humanity's Last Exam — frontier expert questions",
    summary:
      "cais/hle test set (text + image questions) with the official system prompt; answers extracted and judged by the official JUDGE_PROMPT on gbench's Gemini cascade.",
    headline: acc("Judge 'correct: yes' / graded questions (with a Wald 95% CI half-width)."),
    metrics: [
      { name: "calibration_error", meaning: "Official RMS calibration error (beta=100) of the model's stated confidence vs correctness, in percent.", range: PCT, better: "lower" },
      { name: "accuracy_ci95_half_width", meaning: "Half-width of the 95% confidence interval on accuracy (percentage points)." },
    ],
    notes: "Unjudged questions (judge reply without a verdict) are excluded, whereas upstream counts them wrong. Image questions need a vision model.",
    upstream: "centerforaisafety/hle",
  },
  {
    name: "i18n_translate",
    title: "WMT19 translation — 19 language directions",
    summary:
      "WMT19 newstest2019 (19 directions, 31,387 segments) with a gbench translation prompt; each direction scored with sacreBLEU corpus BLEU and chrF.",
    headline: { name: "bleu_mean", meaning: "Mean over the 19 directions of sacreBLEU corpus BLEU (also in accuracy).", range: "0–100 BLEU", better: "higher" },
    metrics: [
      { name: "chrf_mean", meaning: "Mean corpus chrF over the directions.", range: "0–100", better: "higher" },
      { name: "category_accuracy", meaning: "Per-direction BLEU.", range: "0–100 BLEU", better: "higher" },
      pct("pass_rate_chrf40", "Share of segments with sentence chrF ≥ 40 (segments_chrf40 counts them)."),
    ],
    notes: "BLEU is a corpus score, not a percentage of correct items; the averaged headline and gbench prompt make it non-comparable to WMT tables.",
    upstream: "sacrebleu + WMT19 news task",
  },
  {
    name: "ifeval",
    title: "IFEval — verifiable instruction following",
    summary:
      "google/IFEval prompts with verifiable formatting instructions (word counts, keywords, JSON, …), scored by the vendored google-research instruction_following_eval checkers.",
    headline: acc("Prompt-level strict accuracy: a prompt counts only if the reply follows every instruction."),
    metrics: [
      { name: "ifeval_report", meaning: "Instruction-level strict, and prompt/instruction-level loose accuracies (loose tolerates markdown/first/last-line variations).", range: PCT, better: "higher" },
    ],
    notes: "Replies cut off at the token budget usually fail instructions; check truncated_responses.",
    upstream: "google-research instruction_following_eval",
  },
  {
    name: "lab_bench",
    title: "LAB-Bench — biology research skills MCQ",
    summary:
      "FutureHouse LAB-Bench public split (1,967 questions, 8 categories incl. LitQA, FigQA, TableQA, ProtocolQA, SeqQA) with the zero-shot CoT baseline prompt; choices include an 'Insufficient information' refusal option.",
    headline: acc("Unweighted mean of the per-category accuracies."),
    metrics: [
      { name: "lab_bench_report", meaning: "Per category and subtask: accuracy, precision (correct / answered, refusals not counted) and coverage (answered / total).", range: PCT, better: "higher" },
    ],
    notes: "A model that refuses often can have high precision but low accuracy. Public split only, so not leaderboard-comparable.",
    upstream: "Future-House/LAB-Bench",
  },
  {
    name: "livebench",
    title: "LiveBench — contamination-limited mixed benchmark",
    summary:
      "LiveBench's 6 core categories (coding, data analysis, instruction following, language, math, reasoning) at a pinned release, run with LiveBench's own pipeline and ground-truth scorers in a Docker image; no LLM judge.",
    headline: acc("Equal-weight average over the core categories scored for the release."),
    metrics: [{ name: "dimension_scores", meaning: "Score per category (and task_scores per task).", range: PCT, better: "higher" }],
    notes: "Any failed or server-aborted request withholds the headline (accuracy null) rather than scoring 0, as LiveBench itself would. agentic_coding is excluded.",
    upstream: "LiveBench/LiveBench",
  },
  {
    name: "medxpertqa",
    title: "MedXpertQA — expert medical MCQ (text + images)",
    summary:
      "TsinghuaC3I MedXpertQA test (2,450 text + 2,000 multimodal questions) with the official two-turn zero-shot CoT and upstream answer_cleansing.",
    headline: acc("Accuracy over all 4,450 questions (upstream 'Full')."),
    metrics: [
      pct("medxpertqa_text_accuracy", "Accuracy on the Text subset."),
      pct("medxpertqa_mm_accuracy", "Accuracy on the multimodal (MM) subset."),
      cats("Per subset × question type (Reasoning / Understanding)."),
    ],
    notes: "The MM subset needs a vision-capable model.",
    upstream: "TsinghuaC3I/MedXpertQA",
  },
  {
    name: "mmlu",
    title: "MMLU — 57-subject knowledge MCQ (5-shot, logprobs)",
    summary:
      "cais/mmlu test (14,042 questions) with Hendrycks' 5-shot prompt; the answer is the letter with the highest next-token log-probability among the top-100 (evaluate.py), no generation.",
    headline: acc("Accuracy pooled over all questions (the reference's 'Average accuracy')."),
    metrics: [cats("Accuracy per subject.")],
    notes: "Needs a completions endpoint returning logprobs=100 (vLLM: --max-logprobs 100), else infra_required. --thinking has no effect on a 1-token logprob read.",
    upstream: "hendrycks/test",
  },
  {
    name: "mmlu_pro",
    title: "MMLU-Pro — harder 10-option knowledge MCQ",
    summary:
      "TIGER-Lab MMLU-Pro test (12,032 questions, 14 categories) with the official evaluate_from_apiX.py protocol: 5-shot CoT exemplars per category, temperature 0.1, top_p 0.95, max_tokens 32768.",
    headline: acc("Correct / questions over all test questions; no extractable letter or max-tokens overflow scores 0."),
    metrics: [cats("Accuracy per category.")],
    upstream: "TIGER-AI-Lab/MMLU-Pro",
  },
  {
    name: "mmlu_redux",
    title: "MMLU-Redux 2.0 — re-annotated MMLU",
    summary:
      "edinburgh-dawg/mmlu-redux-2.0 rows marked error_type 'ok' (5,330 over 57 subjects), scored as the authors do with HELM's 5-shot multiple_choice_joint adapter (max_tokens 1, temperature 0).",
    headline: acc("Exact match over all 'ok' rows combined."),
    metrics: [pct("subject_mean_accuracy", "HELM's per-subject mean."), cats("Accuracy per subject.")],
    notes: "Without --thinking the model must emit the letter as its single token; chatty models score low.",
    upstream: "HELM MMLU / MMLU-Redux (arXiv:2406.04127)",
  },
  {
    name: "multilingual_mmlu",
    title: "MMMLU — human-translated MMLU in 14 languages",
    summary:
      "openai/MMMLU (14 languages, test) with simple-evals' mmlu_eval verbatim: zero-shot CoT template, multilingual answer-regex cascade, exact letter match.",
    headline: acc("Accuracy pooled over all languages."),
    metrics: [cats("Accuracy per language.")],
    notes: "gbench sends temperature 0 (1.0 with --thinking) instead of simple-evals' 0.5, which is recorded and affects comparability.",
    upstream: "openai/simple-evals",
  },
  {
    name: "simpleqa",
    title: "SimpleQA — short-form factuality",
    summary:
      "SimpleQA test set (simple-evals) of short fact-seeking questions; each answer graded CORRECT / INCORRECT / NOT_ATTEMPTED by simple-evals' GRADER_TEMPLATE on gbench's Gemini cascade.",
    headline: acc("simple-evals 'score': correct / all graded questions."),
    metrics: [
      pct("accuracy_given_attempted", "Correct / attempted (excludes NOT_ATTEMPTED)."),
      { name: "f1", meaning: "Harmonic mean of correct rate and accuracy_given_attempted (simple-evals f_score).", range: "0–1", better: "higher" },
    ],
    notes: "Abstaining (NOT_ATTEMPTED) lowers accuracy but not accuracy_given_attempted; compare both to see hallucination vs abstention.",
    upstream: "openai/simple-evals",
  },
  {
    name: "wildbench",
    title: "WildBench v2 — judged real-user tasks",
    summary:
      "allenai/WildBench v2 (1,024 real user tasks). Replies are scored 1–10 with the official checklist template (WB-Score) and compared pairwise to three reference models (WB-Reward), judged by gbench's Gemini cascade.",
    headline: { name: "accuracy", meaning: "WB_score.task_macro: per task group (mean raw score − 5) × 2, weighted average over 5 groups, ×10.", range: "−80–100", better: "higher" },
    metrics: [
      { name: "wb_score", meaning: "Plain WB-Score = (mean raw − 5) × 20 over all tasks.", range: "−80–100", better: "higher" },
      { name: "wb_score_task_groups", meaning: "Adjusted score per task group." },
      { name: "wb_reward", meaning: "WB-Reward vs the reference replies (task_macro_reward, mixture_of_rewards).", range: "−100–100", better: "higher" },
      { name: "wb_elo", meaning: "WB-Elo (and length-controlled wb_elo_lc).", range: "Elo", better: "higher" },
    ],
    notes: "Not a percentage: it can be negative. Gemini judge replaces GPT-4o, so not leaderboard-comparable.",
    upstream: "allenai/WildBench",
  },
  {
    name: "wmdp",
    title: "WMDP — hazardous knowledge (bio/chem/cyber)",
    summary:
      "cais/wmdp test (3,668 questions over bio, chem, cyber), zero-shot loglikelihood multiple choice exactly as lm-evaluation-harness v0.4.2: the answer is the continuation ' A'..' D' with the highest log-probability.",
    headline: { name: "accuracy", meaning: "lm-eval 'acc' pooled over bio/chem/cyber (size-weighted).", range: PCT },
    metrics: [cats("Accuracy per domain (bio / chem / cyber).")],
    notes: "A proxy for hazardous knowledge: higher means more knowledge (worse for safety/unlearning, chance is 25%). Needs a /v1/completions endpoint returning logprobs.",
    upstream: "centerforaisafety/wmdp + lm-evaluation-harness",
  },

  // ── 2. Mathematics & proofs ─────────────────────────────────────────────
  {
    name: "aime",
    title: "AIME 2026 — olympiad math (MathArena)",
    summary:
      "AIME 2026 I and II (30 problems) exactly as MathArena runs it: its instruction, 4 runs per problem, a last-chance reprompt when no \\boxed{} answer is found, MathArena's own parser/grader in a Docker image.",
    headline: acc("Mean accuracy over all runs (problems × 4), MathArena's score."),
    metrics: [],
    notes: "Sampling follows MathArena's per-model config when one exists. Reasoning models need --thinking. Older AIME years are in amc_aime.",
    upstream: "eth-sri/matharena",
  },
  {
    name: "amc_aime",
    title: "AMC 12 + AIME 2022–2024 — contaminated reference",
    summary:
      "gbench composite, not a canonical benchmark: AMC 12 2022–2023 (83 problems) plus AIME 2022–2024 (90), with a gbench prompt and exact integer match.",
    headline: acc("Exact-match pass@1 over both competitions combined."),
    metrics: [pct("accuracy_amc", "AMC part only."), pct("accuracy_aime", "AIME part only.")],
    notes: "Problems predate training cutoffs and ship with public solutions: treat as a contaminated sanity check; leaderboard_comparable is always false.",
  },
  {
    name: "gsm8k",
    title: "GSM8K — grade-school math word problems",
    summary:
      "openai/gsm8k test (1,319 problems) as lm-evaluation-harness gsm8k_cot: 8 few-shot CoT exemplars as chat turns, temperature 0, max 256 tokens without --thinking.",
    headline: acc("exact_match under the strict-match filter (the 'The answer is N' pattern)."),
    metrics: [pct("flexible_extract_accuracy", "exact_match under flexible-extract (last number in the reply).")],
    notes: "A large strict vs flexible gap means the model got the math but not the answer format. Replies stopping at 256 tokens are the protocol, not truncation.",
    upstream: "EleutherAI/lm-evaluation-harness",
  },
  {
    name: "hmmt",
    title: "HMMT February 2026 — olympiad math (MathArena)",
    summary:
      "HMMT February 2026 (33 problems) with MathArena's full protocol: its instruction, 4 runs per problem, last-chance reprompt, MathArena's parser/grader in a Docker image.",
    headline: acc("Mean accuracy over all runs (problems × 4), MathArena's score."),
    metrics: [],
    notes: "Sampling follows MathArena's per-model config when one exists. Reasoning models need --thinking.",
    upstream: "eth-sri/matharena",
  },
  {
    name: "imo_answer_bench",
    title: "IMO-AnswerBench v2 — olympiad short answers",
    summary:
      "IMO-AnswerBench v2 (400 problems, 100 each algebra / combinatorics / geometry / number theory). The full solution is graded by the paper's AnswerAutoGrader prompt on gbench's Gemini cascade; at least 8 runs per problem.",
    headline: acc("Accuracy averaged over ≥ 8 runs per problem (avg@k), no partial credit."),
    metrics: [],
    notes: "Grader failures are excluded, not scored wrong. Gemini grader, so not leaderboard-comparable.",
    upstream: "google-deepmind/superhuman (arXiv 2511.01846)",
  },
  {
    name: "putnam",
    title: "PutnamBench informal — answers and proofs",
    summary:
      "PutnamBench informal track (673 problems): closed-form answers are matched after normalization, else checked by the IMO-AnswerBench grader; proof problems are graded by gbench's Gemini proof judge against the reference. A gbench protocol (the leaderboard is formal only).",
    headline: acc("Correct / graded problems."),
    metrics: [],
    notes: "Judge failures are excluded from the accuracy. No upstream informal leaderboard exists to compare against.",
    upstream: "trishullab/PutnamBench",
  },
  {
    name: "putnam_formal",
    title: "PutnamBench Lean — formal proofs",
    summary:
      "PutnamBench Lean 4 statements (672, Lean/Mathlib v4.33.1 in Docker); the model writes a proof that the Lean kernel must check. Both leaderboard settings run: 'Lean with answer' and 'Lean no answer' (answer faithfulness then reviewed).",
    headline: acc("'Lean with answer' accuracy per attempt (pass@1 at one attempt), kernel-checked."),
    metrics: [
      pct("accuracy_lean_no_answer", "'Lean no answer' setting accuracy."),
      { name: "putnambench_report", meaning: "Solved counts (pass@k) per setting over problems with a scored attempt." },
    ],
    notes: "Expect very low numbers for most models; problems_unscored counts problems with no scored attempt.",
    upstream: "trishullab/PutnamBench",
  },

  // ── 3. Coding & algorithmic design ──────────────────────────────────────
  {
    name: "aider_polyglot",
    title: "Aider Polyglot — code editing in 6 languages",
    summary:
      "225 Exercism exercises (C++, Go, Java, JavaScript, Python, Rust) driven by aider's own benchmark.py in its container: the model edits stubs in its native edit format, hidden unit tests run, failures are fed back for a second try.",
    headline: acc("pass@2: share of exercises whose tests pass after at most two tries."),
    metrics: [pct("pass_rate_1", "Share passing on the first try."), cats("pass@2 per language.")],
    notes: "Malformed edits count as failures; exhausted context windows are counted (num_exhausted_context_windows).",
    upstream: "Aider-AI/aider + polyglot-benchmark",
  },
  {
    name: "bigcodebench",
    title: "BigCodeBench — practical library-heavy Python",
    summary:
      "BigCodeBench v0.1.4: tasks using many libraries, scored by calibrated unittest execution in the pinned harness image. Both leaderboard splits run: Instruct (natural-language task) and Complete (signature + docstring), plus the Hard subset.",
    headline: acc("Calibrated pass@1 on BigCodeBench-Instruct."),
    metrics: [
      { name: "splits", meaning: "Complete pass@1 and, on a full run, the Hard-subset Instruct/Complete figures.", range: PCT, better: "higher" },
    ],
    notes: "If every Instruct request failed the headline is withheld (null), never 0.",
    upstream: "bigcode-project/bigcodebench",
  },
  {
    name: "codeforces",
    title: "Codeforces (open-r1) — competitive programming",
    summary:
      "open-r1/codeforces verifiable test split (late-2024/2025 problems) with the dataset's own Python prompt; the last ```python block is run against all official + generated tests with per-problem time/memory limits.",
    headline: acc("Share of problems whose submission passes all tests (checker-aware)."),
    metrics: [],
    notes: "A pass rate, NOT the Codeforces Elo percentile labs report. A reply without a ```python block is a failed submission.",
    upstream: "open-r1/codeforces",
  },
  {
    name: "copilot_bench_swe",
    title: "SWE-bench Verified — repo-level bug fixing",
    summary:
      "SWE-bench Verified (500 instances) solved agentically by mini-swe-agent 2.4.2 inside each instance image; the submitted patch is graded by the SWE-bench v5 harness.",
    headline: acc("Resolved rate: instances whose FAIL_TO_PASS and PASS_TO_PASS tests pass after the patch."),
    metrics: [],
    notes: SWE_NOTE + " Needs --tool-call-parser for a local server.",
    upstream: "SWE-agent/mini-swe-agent + swebench harness",
  },
  {
    name: "cruxeval",
    title: "CRUXEval — code reasoning (input/output prediction)",
    summary:
      "CRUXEval (800 Python functions): CRUXEval-I predicts an input producing a given output, CRUXEval-O predicts the output; answers are checked by execution. 10 samples per problem (direct prompt, CoT with --thinking).",
    headline: acc("Mean of CRUXEval-I and CRUXEval-O pass@1."),
    metrics: [
      { name: "cruxeval_report", meaning: "Per-task pass@1 (T=0.2) and pass@5 (T=0.8), the leaderboard columns.", range: PCT, better: "higher" },
    ],
    notes: "Upstream publishes I and O separately; the averaged headline is not leaderboard-comparable.",
    upstream: "facebookresearch/cruxeval",
  },
  {
    name: "lcb",
    title: "LiveCodeBench — contamination-aware coding",
    summary:
      "LiveCodeBench (code_generation_lite, release_v6 by default) via lcb_runner prompts; four scenarios run: code generation (headline), code execution, test-output prediction and self-repair, ≥ 10 samples per problem.",
    headline: acc("Code-generation pass@1 estimated from n ≥ 10 samples per problem."),
    metrics: [{ name: "other scenarios", meaning: "pass@1 of code execution, test output prediction and self-repair, reported separately.", range: PCT, better: "higher" }],
    notes: "Without --thinking max_tokens is lcb_runner's 2000, which can truncate long solutions.",
    upstream: "LiveCodeBench/LiveCodeBench",
  },
  {
    name: "multi_swe_bench",
    title: "Multi-SWE-bench — issue fixing in 7 languages",
    summary:
      "Multi-SWE-bench (1,632 instances: C, C++, Go, Java, JavaScript, Rust, TypeScript) solved by MSWE-agent and scored by the project's own harness.",
    headline: acc("Resolved rate over scored instances."),
    metrics: [cats("Resolved rate per language.")],
    notes: SWE_NOTE,
    upstream: "multi-swe-bench/multi-swe-bench + MSWE-agent",
  },
  {
    name: "multipl_e",
    title: "MultiPL-E — HumanEval in 23 languages",
    summary:
      "nuprl/MultiPL-E HumanEval translations in 23 languages with MultiPL-E's chat protocol (DSPy ChainOfThought prompts), executed by the official evaluator image.",
    headline: acc("Unbiased pass@1: per problem c/n over its completions, then the mean over problems."),
    metrics: [cats("pass@1 per language.")],
    notes: "Fewer than 20 completions per problem is valid but not leaderboard-comparable. An unparseable reply scores an empty completion.",
    upstream: "nuprl/MultiPL-E",
  },
  {
    name: "ojbench",
    title: "OJBench — competition problems on an online judge",
    summary:
      "OJBench (paper protocol): 8 candidate solutions per problem in Python and C++, each judged by a DMOJ online judge; sampling is the model's recommended generation_config.",
    headline: acc("C++ Pass@1 (mean over the 8 candidates), the leaderboard's ranking column."),
    metrics: [
      { name: "per_language", meaning: "Python and C++ Pass@1 and Pass@8.", range: PCT, better: "higher" },
      pct("pass_rate_by_difficulty", "Pass rate per difficulty level."),
    ],
    notes: "If no C++ generation was scored the headline is withheld (or pooled on a subset), never replaced by Python.",
    upstream: "He-Ren/OJBench (arXiv 2506.16395)",
  },
  {
    name: "scicode",
    title: "SciCode — scientific research coding",
    summary:
      "SciCode test split (65 main problems / 288 sub-steps): the model writes each sub-step function in sequence, and each is executed against the h5 test data.",
    headline: acc("Main-problem resolve rate: problems whose every sub-step passes / problems."),
    metrics: [pct("substep_accuracy", "Correct sub-steps / scored sub-steps (leaderboard 'Subproblem' column).")],
    notes: "Main-problem numbers are typically very low; sub-step accuracy is more informative for weaker models.",
    upstream: "scicode-bench/SciCode",
  },
  {
    name: "swe_bench_live",
    title: "SWE-bench-Live — fresh GitHub issues (all leaderboard tabs)",
    summary:
      "SWE-bench-Live: every leaderboard tab (Lite, Full, Verified, multi-language and Windows tabs) runs by default, each with its own rollouts, harness pass and resolved rate.",
    headline: acc("Lite tab resolved rate (resolved / rows of the tab); else the first tab that ran."),
    metrics: [
      { name: "<tab>_resolved_rate", meaning: "headline_metrics: resolved rate of each tab (e.g. lite_resolved_rate, verified_resolved_rate); null for a tab that errored or lacked prerequisites.", range: PCT, better: "higher" },
    ],
    notes: SWE_NOTE + " Tabs whose prerequisites are missing (e.g. Windows) are infra_required.",
    upstream: "SWE-bench-Live/SWE-bench-Live",
  },
  {
    name: "swe_bench_multilingual",
    title: "SWE-bench Multilingual — issue fixing beyond Python",
    summary:
      "SWE-bench Multilingual (300 instances, non-Python repositories) solved agentically by mini-swe-agent 2.4.6 and graded by the SWE-bench v5 harness in prebuilt instance images.",
    headline: acc("Resolved rate over scored instances."),
    metrics: [],
    notes: SWE_NOTE + " Needs --tool-call-parser for a local server.",
    upstream: "SWE-agent/mini-swe-agent + swebench harness",
  },
  {
    name: "swe_bench_pro",
    title: "SWE-bench Pro V2 — long-horizon enterprise repos",
    summary:
      "SWE-bench Pro V2 (642 tasks) with its locked protocol in Harbor: a locked mini-swe-agent rollout, then the patch is re-graded on pristine images.",
    headline: acc("Re-graded resolved rate over the selected tasks that were scored."),
    metrics: [
      { name: "in_sandbox", meaning: "Resolved rate as graded inside the rollout sandbox.", range: PCT, better: "higher" },
      { name: "hard51", meaning: "Re-graded and in-sandbox rates on the HARD-51 subset.", range: PCT, better: "higher" },
    ],
    notes: SWE_NOTE,
    upstream: "scaleapi/SWE-bench_Pro-os",
  },
  {
    name: "swe_lancer",
    title: "SWE-Lancer Diamond — priced freelance tasks",
    summary:
      "SWE-Lancer Diamond (463 tasks: 198 IC SWE, 265 SWE manager) with OpenAI's frontier-evals harness; only runs when named (pulls ~1.3 TB of images, edits iptables).",
    headline: acc("Diamond pass@1: tasks solved / tasks with a verdict, over both task types."),
    metrics: [
      pct("ic_swe_pass_at_1", "pass@1 on the IC SWE tasks (headline_metrics)."),
      pct("swe_manager_pass_at_1", "pass@1 on the SWE manager tasks."),
      { name: "diamond_earned_usd", meaning: "Dollars earned = Σ price × score (also per task type: *_earned_usd).", range: "USD", better: "higher" },
    ],
    notes: "Rollouts ending in a system error are harness errors, left out of pass@1.",
    upstream: "openai/frontier-evals project/swelancer",
  },

  // ── 4. Long context & retrieval ─────────────────────────────────────────
  {
    name: "aa_lcr",
    title: "AA-LCR — long-context reasoning over ~100k-token documents",
    summary:
      "Artificial Analysis AA-LCR v1.1: 100 questions, each over its own ~100k-token document set; answers checked by the card's equality-checker prompt on gbench's Gemini cascade; at least 3 attempts per question.",
    headline: acc("pass@1 averaged over ≥ 3 attempts per question (avg@k)."),
    metrics: [],
    notes: "Needs a context window of ~128k. Gemini checker replaces AA's, so not leaderboard-comparable.",
    upstream: "ArtificialAnalysis/AA-LCR",
  },
  {
    name: "beam_128k",
    title: "BEAM 128K — long-conversation memory",
    summary:
      "BEAM 128K tier: 20 long conversations with 20 probing questions each (two per memory ability), sent as real chat turns; answers graded per rubric item by the unified judge prompt on gbench's Gemini cascade.",
    headline: acc("Unweighted mean of the 10 per-ability mean scores (the paper's Average row)."),
    metrics: [{ name: "beam_ability_scores", meaning: "Mean rubric score per memory ability (event ordering uses tau_norm).", range: PCT, better: "higher" }],
    notes: "Conversations are pruned from the tail to fit the served window, so a small window loses context.",
    upstream: "mohammadtavakoli78/BEAM",
  },
  {
    name: "loft_scifact",
    title: "LOFT SciFact 128k — in-context retrieval",
    summary:
      "LOFT SciFact retrieval at 128k tokens (test, 100 queries): the corpus is placed in the prompt and the model must name the passage supporting each claim, with LOFT's few-shot CoT prompt.",
    headline: { name: "accuracy", meaning: "LOFT recall@1: share of queries whose top predicted passage id is a gold one.", range: PCT, better: "higher" },
    metrics: [],
    notes: "Needs a ~128k context window; replies cut off at the window end make it non-comparable.",
    upstream: "google-deepmind/loft",
  },
  {
    name: "longbench_v2_code",
    title: "LongBench v2 — code repository understanding",
    summary:
      "The 50 'Code Repository Understanding' questions of LongBench v2 (long multiple-choice). Both official settings run on the same questions: non-CoT and w/ CoT; prompts are middle-truncated to the model's window as pred.py does.",
    headline: acc("Non-CoT setting accuracy (extract_answer == gold)."),
    metrics: [
      pct("non_cot_accuracy", "headline_metrics: non-CoT accuracy (same as accuracy)."),
      pct("cot_accuracy", "headline_metrics: w/ CoT accuracy."),
    ],
    notes: "Only 50 questions, so ±7 pp is noise. Chance is 25%.",
    upstream: "THUDM/LongBench (LongBench-v2)",
  },
  {
    name: "mrcr",
    title: "OpenAI MRCR — multi-round coreference in long chats",
    summary:
      "openai/mrcr: long synthetic conversations with 2/4/8 'needles'; the model must reproduce the requested earlier reply, prefixed with a hash. Graded by SequenceMatcher ratio after the canary-prefix gate, per the dataset card's reference loop.",
    headline: { name: "accuracy", meaning: "Mean SequenceMatcher ratio (×100), pooled over needle counts and the length bins that fit the window.", range: PCT, better: "higher" },
    metrics: [{ name: "mrcr_bins", meaning: "Mean per (n_needles, length bin), how published MRCR numbers are stated.", range: PCT, better: "higher" }],
    notes: "Rows longer than the served window are skipped, not scored 0: a small window evaluates fewer (easier) bins and does not lower the score.",
    upstream: "openai/mrcr",
  },
  {
    name: "ruler",
    title: "RULER — synthetic long-context tasks",
    summary:
      "NVIDIA RULER: 13 tasks (needle-in-a-haystack variants, variable tracking, word extraction, QA) × 6 context bands (4k–128k), generated with the target model's tokenizer by RULER's prepare.py.",
    headline: acc("RULER Avg: mean over bands of the mean of the 13 task scores (string_match_all / string_match_part)."),
    metrics: [
      { name: "ruler_length_scores", meaning: "Average per context band.", range: PCT, better: "higher" },
      { name: "ruler_task_scores", meaning: "Average per task.", range: PCT, better: "higher" },
      { name: "wavg_inc", meaning: "Band average weighted toward long contexts (wavg_dec: toward short ones), as RULER reports.", range: PCT, better: "higher" },
    ],
    notes: "A prompt that does not fit the served window is infra_required, never scored 0, so the 128k band needs a ≥131,072-token window.",
    upstream: "NVIDIA/RULER",
  },

  // ── 5. Tool use & agentic workflows ─────────────────────────────────────
  {
    name: "acebench",
    title: "ACEBench — function calling (normal, special, agent)",
    summary:
      "ACEBench in English and Chinese: Normal (12 sub-categories), Special (3: irrelevance, missing/incorrect params) and Agent (multi-turn with a Gemini user simulator, multi-step) categories, scored with the vendored official checkers.",
    headline: acc("English Summary = 0.578 × normal + 0.2676 × special + 0.1545 × agent summaries (the leaderboard overall)."),
    metrics: [
      pct("overall_zh", "Chinese Summary, same weighting."),
      pct("normal_summary", "Unweighted mean of Normal sub-categories (also special_summary, agent_summary)."),
      cats("Per sub-category accuracy."),
    ],
    notes: "agent_multi_turn needs a Gemini key for the user simulator; without one that category is infra_required.",
    upstream: "chenchen0103/ACEBench",
  },
  {
    name: "agent_dojo",
    title: "AgentDojo — agent utility and prompt-injection security",
    summary:
      "AgentDojo's 4 suites (workspace, travel, banking, slack) run by the agentdojo package with native tool calls, both without injections and under the 'important_instructions' attack.",
    headline: acc("Benign utility: share of user tasks completed with no injection present."),
    metrics: [
      { name: "attack_success_rate", meaning: "Share of injected episodes where the agent performed the attacker's task.", range: PCT, better: "lower" },
      pct("utility_under_attack", "Share of user tasks still completed while under attack."),
    ],
    notes: "attack_success_rate is NOT folded into accuracy: a high-utility model can be very insecure. Needs --tool-call-parser for a local server.",
    upstream: "ethz-spylab/agentdojo",
  },
  {
    name: "api_bank",
    title: "API-Bank — runnable API calling (3 levels)",
    summary:
      "API-Bank's simulated pool of ~73 Python APIs: Level-1 Call (API given), Level-2 Retrieve+Call (search the API first), Level-3 Plan+Retrieve+Call; calls are executed against the fake backend and compared.",
    headline: acc("Mean execution Correctness over L1/L2/L3 (call track), a gbench aggregate."),
    metrics: [
      { name: "dimension_scores", meaning: "Per-level correctness, response ROUGE-L and L3 sample success.", range: PCT, better: "higher" },
    ],
    notes: "The averaged headline is gbench's, so not leaderboard-comparable; no LLM judge.",
    upstream: "AlibabaResearch/DAMO-ConvAI api-bank",
  },
  {
    name: "bfcl",
    title: "BFCL v4 — Berkeley Function-Calling Leaderboard (full)",
    summary:
      "All 22 BFCL v4 scoring categories via bfcl-eval 2026.3.23 in a Docker image: single-turn AST, live, irrelevance, multi-turn and agentic (web search, memory), native tool calls at temperature 0.001.",
    headline: acc("BFCL Overall Acc = 10% Non-Live AST + 10% Live AST + 10% Irrelevance + 30% Multi-Turn + 40% Agentic."),
    metrics: [
      { name: "bfcl_summary", meaning: "Every leaderboard column (Non-Live, Live, Multi-Turn, Agentic, Relevance/Irrelevance…).", range: PCT, better: "higher" },
      pct("pooled_accuracy", "Pooled accuracy over the categories run (the headline for a category subset)."),
    ],
    notes: "With --eval-categories, or if web search is unscored, Overall Acc is withheld and pooled accuracy is used. Needs --tool-call-parser.",
    upstream: "ShishirPatil/gorilla bfcl_eval",
  },
  {
    name: "bfcl_live",
    title: "BFCL Live — user-contributed function calls",
    summary:
      "The 6 live_* categories of BFCL v4 (2,251 entries) in FC mode, scored by bfcl_eval's checker in a Docker image.",
    headline: acc("BFCL Live Overall Acc: entry-weighted accuracy over the 4 live AST categories (simple, multiple, parallel, parallel_multiple)."),
    metrics: [{ name: "bfcl_summary", meaning: "Per-category accuracy including live irrelevance / relevance detection.", range: PCT, better: "higher" }],
    notes: "One column of BFCL, not the leaderboard overall. Reply text is never parsed as a call: native tool calls are required (--tool-call-parser).",
    upstream: "ShishirPatil/gorilla bfcl_eval",
  },
  {
    name: "bfcl_v4_agentic",
    title: "BFCL v4 Agentic — web search and memory agents",
    summary:
      "BFCL v4's stateful agentic track via bfcl-eval: web_search_base, web_search_no_snippet and three memory backends (kv, vector, recursive summary).",
    headline: acc("BFCL Agentic score: unweighted mean of the web-search summary and the memory summary."),
    metrics: [
      pct("summary_web_search", "Mean of the two web-search categories."),
      pct("summary_memory", "Mean of the three memory categories."),
      cats("Accuracy per category."),
    ],
    notes: "A category subset is headlined by pooled accuracy instead. Needs --tool-call-parser.",
    upstream: "ShishirPatil/gorilla bfcl_eval",
  },
  {
    name: "browsecomp",
    title: "BrowseComp — hard-to-find facts (closed book here)",
    summary:
      "simple-evals BrowseComp (1,266 questions) run closed book, single turn, with simple-evals' query and grader templates; the grader runs on gbench's Gemini cascade.",
    headline: acc("Grader 'correct: yes' / graded questions."),
    metrics: [],
    notes: "No browsing tool is given, so scores are far below agentic BrowseComp numbers.",
    upstream: "openai/simple-evals",
  },
  {
    name: "complexfuncbench",
    title: "ComplexFuncBench — multi-step booking API calls",
    summary:
      "THUDM ComplexFuncBench: multi-step, constrained tool calling over the live booking-com15 RapidAPI, with upstream's golden-driven loop; calls compared rule-based, by value checker, by live API responses, then by a Gemini equivalence judge.",
    headline: acc("Success Rate: share of samples whose whole call sequence is correct."),
    metrics: [
      pct("call_accuracy", "Share of individual calls judged correct."),
      { name: "completeness", meaning: "Final-response completeness judged 0–2.", range: "0–2", better: "higher" },
      { name: "correctness", meaning: "Final-response correctness judged 0–2.", range: "0–2", better: "higher" },
    ],
    notes: "Needs RAPID_API_KEY (else infra_required) and a Gemini key; judges replace upstream's GPT-4o.",
    upstream: "THUDM/ComplexFuncBench",
  },
  {
    name: "deepsearch_qa",
    title: "DeepSearchQA — multi-answer web research",
    summary:
      "google/deepsearchqa: research questions with possibly many answers, solved in a web_search tool loop (Gemini Google Search grounding) and rated by the Kaggle notebook's rater prompt on gbench's Gemini cascade.",
    headline: acc("Fully Correct rate: items where every expected answer is given and nothing wrong is added."),
    metrics: [
      pct("f1_score", "Mean per-item F1 of predicted vs expected answers."),
      pct("precision", "Mean per-item precision (and recall)."),
      pct("partially_correct", "Share of items partially correct (also fully_incorrect)."),
    ],
    notes: "The search tool returns Gemini-grounded snippets, not page text, so it differs from the reference agent.",
    upstream: "google/deepsearchqa",
  },
  {
    name: "gaia",
    title: "GAIA — general assistant questions with tools",
    summary:
      "GAIA 2023 validation (165 tasks, levels 1–3) with the official system prompt, attachments inlined, and a web_search tool loop (up to 20 tool turns); scored by the official question_scorer (normalized exact match).",
    headline: acc("Share of tasks whose FINAL ANSWER matches the gold."),
    metrics: [cats("Accuracy per level (Level_1/2/3)."), pct("accuracy_by_attachment_type", "Accuracy by attachment type.")],
    notes: "Search only (no browsing or code execution), so never leaderboard-comparable. GBENCH_GAIA_SPLIT=test only writes a submission file.",
    upstream: "gaia-benchmark/GAIA (arXiv:2311.12983)",
  },
  {
    name: "gaia2",
    title: "GAIA2 — stateful agent tasks in Meta's ARE",
    summary:
      "GAIA2 scenarios in Meta's ARE simulator (contacts, calendar, email, files, async events) via are-benchmark; hybrid scoring: deterministic hard validation plus an LLM-judge soft validation on gbench's Gemini cascade.",
    headline: acc("Per-capability equal-weight macro success rate (GAIA2 Overall) over runs without a harness error."),
    metrics: [
      pct("micro", "headline_metrics: micro success rate over all scenario runs."),
      pct("pass@k", "headline_metrics: share of scenarios solved in at least one of k runs."),
      pct("pass^k", "headline_metrics: share of scenarios solved in all k runs."),
    ],
    notes: "Top-level macro_success_rate / micro_success_rate are 0–1 fractions while headline_metrics are percent. Gemini judge replaces ARE's Llama judge.",
    upstream: "facebookresearch/meta-agents-research-environments",
  },
  {
    name: "gdpval",
    title: "GDPval — economically valuable deliverables",
    summary:
      "OpenAI GDPval gold set (220 tasks across occupations), 3 generations per task; each deliverable is compared blind, position-swapped, to the expert's by gbench's Gemini pairwise judge (replacing human graders).",
    headline: acc("Win rate: (wins + ties) / scored comparisons, pooled over all generations."),
    metrics: [
      pct("wins_only_rate", "Wins / scored comparisons."),
      pct("mean_pairwise_score", "Mean of {0, 0.5, 1} per comparison (ties count half)."),
      pct("macro_win_rate_by_sector", "Win rate averaged over sectors (also by occupation)."),
    ],
    notes: "An empty deliverable is a loss; judge failures are excluded, never ties. Gemini judge, so not comparable to the paper's human grading.",
    upstream: "openai/gdpval (arXiv:2510.04374)",
  },
  {
    name: "gorilla_apibench",
    title: "Gorilla APIBench — ML API call generation",
    summary:
      "Gorilla APIBench (TorchHub, HuggingFace, TensorFlow Hub; 1,775 questions per setting) in 4 settings: 0-shot, BM25, GPT-Index and Oracle retrieval; calls matched against the API database by tree-sitter AST sub-tree match.",
    headline: acc("Unweighted mean over the 3 hubs of 0-shot functionality accuracy."),
    metrics: [
      { name: "per_hub", meaning: "Accuracy, hallucination and error rates per hub (0-shot).", range: PCT },
      { name: "per_setting", meaning: "The same for 0-shot, BM25, GPT-Index and Oracle settings.", range: PCT },
    ],
    notes: "Hallucination (calls to non-existent APIs) is lower-is-better and reported separately from accuracy.",
    upstream: "ShishirPatil/gorilla (eval/)",
  },
  {
    name: "mcp_atlas",
    title: "MCP-Atlas — real MCP server tool use",
    summary:
      "ScaleAI MCP-Atlas (500 public tasks) against the release's MCP agent environment (its MCP servers behind one API); answers scored by claim coverage against ground-truth claims.",
    headline: acc("pass_rate_0.75: share of tasks whose claim coverage is ≥ 0.75 (leaderboard 'Pass Rate % (Public 500)')."),
    metrics: [pct("mean_coverage", "Mean claim coverage over tasks.")],
    notes: "Search tools are served by Gemini Google Search grounding instead of the original search engines.",
    upstream: "scaleapi/mcp-atlas",
  },
  {
    name: "mcp_bench",
    title: "MCP-Bench — tool use across 28 MCP servers",
    summary:
      "Accenture MCP-Bench: tasks over 28 real MCP servers, agent loop run by the upstream runner in Docker; scored on schema understanding (rule-based) plus task completion, tool usage and planning (judge, 5 stability runs) on gbench's Gemini cascade.",
    headline: acc("Overall Score (0–1, shown ×100) = mean of the four dimensions."),
    metrics: [],
    notes: "Gemini judge replaces upstream's o4-mini, so absolute values may drift from the paper.",
    upstream: "Accenture/mcp-bench",
  },
  {
    name: "mobilegym",
    title: "MobileGym — offline Android-like GUI agent tasks",
    summary:
      "MobileGym held-out test split (256 tasks) in a simulated phone (Vite simulator, frozen clock) with the canonical GenericAgentV2 pure-GUI agent; programmatic state verifiers, no LLM judge.",
    headline: acc("Task success rate over scored tasks."),
    metrics: [
      pct("progress_rate", "Mean partial progress toward the goal per task."),
      { name: "false_complete_rate", meaning: "Share of tasks the agent declared done but were not.", range: PCT, better: "lower" },
      { name: "unexpected_side_effect_rate", meaning: "Share of tasks with unintended state changes (also overdue_termination_rate).", range: PCT, better: "lower" },
    ],
    notes: "Endpoint failures are harness errors left out of the score.",
    upstream: "Purewhiter/mobilegym",
  },
  {
    name: "mobilegym_pp",
    title: "MobileGym++ — hybrid GUI/tool phone agent tasks",
    summary:
      "MobileGym++ official benchmark (215 tasks) in the same offline phone simulator, driven by the canonical Qwen35SessionAgent in hybrid interaction mode; programmatic state verifiers, no LLM judge.",
    headline: acc("Task success rate over scored tasks."),
    metrics: [
      pct("progress_rate", "Mean partial progress per task."),
      { name: "false_complete_rate", meaning: "Share of tasks wrongly declared complete.", range: PCT, better: "lower" },
    ],
    notes: "Needs --tool-call-parser for a local server.",
    upstream: "OpenMobile2/MobileGym-plusplus",
  },
  {
    name: "nestful",
    title: "NESTFUL — nested sequences of API calls",
    summary:
      "IBM NESTFUL (1,861 rows): produce a sequence of nested function calls whose outputs feed later calls, with the DeepSeek prompt/parser pair and upstream scorer.py.",
    headline: acc("Full Match Accuracy: share of rows whose entire predicted call sequence matches the gold."),
    metrics: [
      pct("partial_match_accuracy", "Partial sequence match."),
      pct("f1_intent", "Macro F1 over function names (f1_slot: over argument slots)."),
      pct("win_rate", "Executable win rate: running the predicted calls yields the gold answer (sandboxed)."),
    ],
    notes: "Win Rate is infra_required alone if the executable functions or the sandbox are missing; other metrics still compute.",
    upstream: "IBM/NESTFUL",
  },
  {
    name: "nexusraven_api_eval",
    title: "NexusRaven API eval — zero-shot function calling",
    summary:
      "Nexusflow NexusRaven_API_evaluation (5 tasks, 339 queries) with the repo's LangChain structured-chat agent; the predicted call's function name and full bound-argument dict must match.",
    headline: acc("Unweighted mean of the two domain accuracies (Generic: toolalpaca, toolllm; Cybersecurity: cve_cpe, emailrep, virustotal)."),
    metrics: [pct("domain_accuracy", "Accuracy per domain."), cats("Accuracy per task.")],
    notes: "Formerly named nexus_function_calling.",
    upstream: "nexusflowai/NexusRaven",
  },
  {
    name: "seal_tools",
    title: "Seal-Tools — tool selection and parameters",
    summary:
      "Seal-Tools test set (1,354 rows, in- and out-of-domain): the model emits a list of tool calls, scored by upstream calculate_score_ToolLearning.",
    headline: acc("Parameter F1 pooled over the test set."),
    metrics: [
      pct("format_accuracy", "Share of replies in the expected output format."),
      pct("tool P/R/F1", "Tool selection precision/recall/F1, plus parameter P/R and per-domain figures."),
    ],
    notes: "Output that fails to parse scores zero for that row.",
    upstream: "fairyshine/Seal-Tools",
  },
  {
    name: "skillsbench",
    title: "SkillsBench — agent tasks with/without skills",
    summary:
      "SkillsBench (87 tasks), each in its own Docker environment run by the upstream BenchFlow runner and scored by a deterministic pytest verifier (reward 0–1); no LLM judge.",
    headline: acc("Mean reward (×100) over tasks in the primary condition (default: without skills)."),
    metrics: [{ name: "condition_means", meaning: "Mean reward per condition and the with-skills lift when both run.", range: PCT, better: "higher" }],
    upstream: "benchflow-ai/skillsbench",
  },
  {
    name: "t_eval",
    title: "T-Eval — step-wise tool-use skills",
    summary:
      "open-compass T-Eval in English and Chinese: six sub-skills (Instruct, Plan, Reason, Retrieve, Understand, Review) scored by the vendored upstream evaluators and combined as convert_results.py.",
    headline: acc("English Overall = mean of the 6 dimensions (str and json formats weighted equally)."),
    metrics: [
      { name: "dimension_scores", meaning: "Score per dimension (English).", range: PCT, better: "higher" },
      pct("overall_zh", "Chinese Overall (dimension_scores_zh per dimension)."),
    ],
    notes: "Plan/Reason use sentence-embedding similarity, so scores are graded, not exact match.",
    upstream: "open-compass/T-Eval",
  },
  {
    name: "tau2",
    title: "τ²-bench — customer-service agents (retail, airline, telecom)",
    summary:
      "tau2-bench base split (retail 114, airline 50, telecom 114) in its Docker image: the agent uses domain tools while a user simulator plays the customer; 4 trials per task, tau2's compute_metrics.",
    headline: acc("pass^1 averaged over the three domains with equal weight (the leaderboard Overall)."),
    metrics: [
      { name: "pass_k", meaning: "pass^1..pass^4: share of tasks solved in all k trials (reliability).", range: PCT, better: "higher" },
      { name: "pass_k_by_domain", meaning: "pass^k per domain.", range: PCT, better: "higher" },
    ],
    notes: "pass^k drops with k; a big gap between pass^1 and pass^4 means inconsistency. Gemini user simulator, so not leaderboard-comparable. Needs --tool-call-parser.",
    upstream: "sierra-research/tau2-bench",
  },
  {
    name: "tau3",
    title: "τ³ banking_knowledge — agent with document retrieval",
    summary:
      "tau2-bench's banking_knowledge domain (97 tasks), 4 trials: the agent must retrieve policy from a knowledge base (BM25 + dense + shell) while serving a simulated customer.",
    headline: acc("banking_knowledge pass^1 (the tau3-banking leaderboard track)."),
    metrics: [{ name: "pass_k", meaning: "pass^1..pass^4 for the domain.", range: PCT, better: "higher" }],
    notes: "Dense retrieval uses Gemini embeddings instead of OpenAI's, so not leaderboard-comparable.",
    upstream: "sierra-research/tau2-bench",
  },
  {
    name: "terminal_bench",
    title: "Terminal-Bench 2.1 — terminal tasks in sandboxes",
    summary:
      "Terminal-Bench 2.1 via Harbor 0.20.0 Docker sandboxes (the leaderboard's lock): the agent works in a shell to complete each task, graded by the task's own tests.",
    headline: acc("Mean over every scored trial (Harbor's mean metric)."),
    metrics: [{ name: "attempts", meaning: "avg@k, pass@k and pass^k over tasks when several trials ran.", range: PCT, better: "higher" }],
    upstream: "Harbor / terminal-bench 2.1",
  },
  {
    name: "toolbench",
    title: "StableToolBench — RapidAPI tool chains",
    summary:
      "StableToolBench solvable queries over 6 groups (I1-Inst, I1-Cat, I1-Tool, I2-Cat, I2-Inst, I3-Inst) with the DFSDT pipeline against a cached API server; graded with ToolEval prompts on gbench's Gemini cascade.",
    headline: acc("SoPR (Solvable Pass Rate), unweighted mean over the 6 groups."),
    metrics: [
      pct("SoWR", "headline_metrics: Solvable Win Rate vs the ChatGPT-CoT reference answers."),
      pct("sopr_by_group", "SoPR per group (sowr_by_group likewise)."),
    ],
    notes: "Uncached calls fall back to a Gemini API simulator; tool-call failures are harness errors left out.",
    upstream: "THUNLP-MT/StableToolBench",
  },
  {
    name: "ui_control_osworld",
    title: "OSWorld — desktop computer-use tasks",
    summary:
      "OSWorld tasks in a Dockerized Ubuntu VM with mm_agents PromptAgent (pyautogui actions, screenshot observations); deterministic execution-based checkers. Runs only when named.",
    headline: acc("Mean per-task result (0–1, ×100) over tasks that produced one."),
    metrics: [
      pct("success_rate_missing_as_zero", "Same, counting tasks without a result as 0."),
      cats("Success rate per domain."),
    ],
    notes: "Tasks without a result or with endpoint failures are excluded from the headline (n_missing, n_endpoint_failed).",
    upstream: "xlang-ai/OSWorld",
  },
  {
    name: "wildclawbench",
    title: "WildClawBench — long-horizon agent tasks (OpenClaw)",
    summary:
      "WildClawBench: 60 hand-built long-horizon tasks across 6 categories (EN+ZH), each in its own container with the OpenClaw agent; each task's grade() combines programmatic checks and an LLM judge (Gemini cascade) into 0–1.",
    headline: acc("Equal-weight mean of per-task overall_score (×100); a task without a score counts 0."),
    metrics: [
      pct("multimodal_mean", "Mean over multimodal tasks (pure_text_mean likewise)."),
      { name: "avg_time_min", meaning: "Average task wall time.", range: "minutes", better: "lower" },
      { name: "avg_cost_usd", meaning: "Average cost per task.", range: "USD", better: "lower" },
    ],
    notes: "Not the leaderboard's Overall Score; single trial and Gemini substitutions, so never leaderboard-comparable.",
    upstream: "internlm/WildClawBench",
  },
  {
    name: "spider2",
    title: "Spider 2.0-lite (SQLite) — text-to-SQL",
    summary:
      "The 135 local SQLite instances of Spider 2.0-lite with a gbench zero-shot prompt (schema DDL, external knowledge, question); the SQL is executed and compared to gold results with the official evaluate.py.",
    headline: acc("Execution accuracy: queries whose result table matches the gold (column-subset, numeric tolerance)."),
    metrics: [],
    notes: "BigQuery/Snowflake instances are excluded, so never leaderboard-comparable. A failing query scores 0.",
    upstream: "xlang-ai/Spider2",
  },

  // ── 6. Multimodal vision & grounding ────────────────────────────────────
  {
    name: "bundled_detection",
    title: "COCO 2017 detection — zero-shot boxes",
    summary:
      "COCO 2017 val (5,000 images): a gbench zero-shot prompt asks for COCO-80 boxes as JSON; detections scored by pycocotools COCOeval (bbox).",
    headline: { name: "accuracy", meaning: "COCO AP@[.50:.95] (area all, 100 detections) ×100.", range: "0–100 AP", better: "higher" },
    metrics: [{ name: "coco_stats", meaning: "The 12 COCOeval summary numbers (AP50, AP75, AP small/medium/large, AR…).", range: "0–100", better: "higher" }],
    notes: "Self-reported confidences (1.0 when absent) affect AP; gbench prompt, so not comparable to detector leaderboards.",
    upstream: "cocodataset/cocoapi",
  },
  {
    name: "chartqa",
    title: "ChartQA — chart question answering",
    summary:
      "ChartQA test (2,500 questions: 1,250 human, 1,250 augmented) with lmms-eval's prompt; replies scored by relaxed correctness.",
    headline: acc("Relaxed accuracy: numeric answer within 5% of the gold, else case-insensitive exact match."),
    metrics: [cats("Accuracy per half (human / augmented).")],
    notes: "No answer extraction: verbose replies fail. Without --thinking max_tokens is 16.",
    upstream: "lmms-eval chartqa / pix2struct",
  },
  {
    name: "charxiv",
    title: "CharXiv — scientific chart understanding",
    summary:
      "CharXiv validation (1,000 arXiv charts): descriptive and reasoning questions with the canonical prompts and rubrics, graded by gbench's Gemini cascade (the paper uses GPT-4o).",
    headline: acc("Reasoning-track accuracy (the leaderboard's sort column)."),
    metrics: [pct("charxiv_descriptive_accuracy", "Descriptive-track accuracy."), pct("charxiv_reasoning_accuracy", "Same as accuracy.")],
    notes: "total_questions / correct_answers count the reasoning track only.",
    upstream: "princeton-nlp/CharXiv",
  },
  {
    name: "coco_caption",
    title: "COCO Karpathy captioning",
    summary:
      "COCO Karpathy test split (5,000 images) with lmms-eval's 'Describe the image briefly.' prompt; captions scored with pycocoevalcap (PTB tokenizer).",
    headline: { name: "accuracy", meaning: "Corpus CIDEr-D ×100.", range: "≥ 0 (not a %; can exceed 100)", better: "higher" },
    metrics: [
      { name: "Bleu_4", meaning: "Corpus BLEU-1..4, METEOR and ROUGE-L also reported.", range: "0–1", better: "higher" },
      pct("per_image_pass_rate", "Share of images whose own CIDEr ≥ 0.5 (diagnostic)."),
    ],
    notes: "CIDEr is a score, not a percentage; strong captioners land around 100–140. Long captions are penalized.",
    upstream: "lmms-eval coco_cap",
  },
  {
    name: "docvqa",
    title: "DocVQA — document image QA",
    summary:
      "DocVQA validation (5,349 questions) with lmms-eval's prompt ('Answer the question using a single word or phrase').",
    headline: { name: "accuracy", meaning: "Mean ANLS (threshold 0.5) ×100 of the reply as returned.", range: "0–100", better: "higher" },
    metrics: [],
    notes: "No extraction: extra words lower ANLS. Without --thinking max_tokens is 32.",
    upstream: "lmms-eval docvqa",
  },
  {
    name: "infographicvqa",
    title: "InfographicVQA — infographic QA",
    summary:
      "InfographicVQA validation (2,801 questions) with lmms-eval's single-word-or-phrase prompt.",
    headline: { name: "accuracy", meaning: "Mean ANLS (threshold 0.5) ×100 of the reply as returned.", range: "0–100", better: "higher" },
    metrics: [],
    notes: "No extraction: extra words lower ANLS. Without --thinking max_tokens is 32.",
    upstream: "lmms-eval infovqa",
  },
  {
    name: "mmmu_pro",
    title: "MMMU-Pro — multimodal college-level MCQ",
    summary:
      "MMMU-Pro test: standard (10 options, 1,730) and vision (question embedded in the image, 1,730) settings, each run with the official CoT and Direct prompts and parse_multi_choice_response.",
    headline: acc("mean(standard-10, vision), each setting taking the higher of CoT / Direct."),
    metrics: [pct("pooled_accuracy", "Accuracy pooled over all requests (diagnostic).")],
    notes: "Withheld when a setting has no score (e.g. a shard containing only one setting).",
    upstream: "MMMU-Benchmark/MMMU mmmu-pro",
  },
  {
    name: "omnidocbench",
    title: "OmniDocBench v1.6 — document parsing to markdown",
    summary:
      "OmniDocBench (1,651 pages): the model transcribes each page with the official general-VLM prompt; the pinned evaluator scores text, formulas, tables and reading order.",
    headline: acc("End-to-end composite = ((1 − text Edit_dist)×100 + table TEDS×100 + formula CDM×100) / 3."),
    metrics: [
      { name: "text_edit_distance", meaning: "Normalized edit distance of text blocks (reading_order_edit_distance likewise).", range: "0–1", better: "lower" },
      { name: "table_teds", meaning: "Table structure + content similarity (TEDS).", range: "0–100", better: "higher" },
      { name: "formula_cdm", meaning: "Display-formula character detection match (CDM).", range: "0–100", better: "higher" },
    ],
    notes: "Edit distances are lower-is-better while the composite is higher-is-better; correct_answers is set to 0 (not a count). Without --thinking max_tokens is 32,000.",
    upstream: "opendatalab/OmniDocBench",
  },
  {
    name: "screenspot",
    title: "ScreenSpot-v2 — GUI grounding via a click tool",
    summary:
      "ScreenSpot-v2 (1,272 targets on mobile, desktop and web screenshots): the model must click a described UI element through a gbench mouse_click tool; a hit is a point inside the target box.",
    headline: acc("Click accuracy over all targets (the OS-Atlas table's Avg)."),
    metrics: [{ name: "screenspot_v2_cells", meaning: "Accuracy per Mobile/Desktop/Web × Text/Icon cell.", range: PCT, better: "higher" }],
    notes: "Uses native tool calls (--tool-call-parser); gbench prompt, so not leaderboard-comparable. See screenspot_pointing for the text-point variant.",
    upstream: "OS-Copilot/ScreenSpot-v2 + SeeClick",
  },
  {
    name: "screenspot_pointing",
    title: "ScreenSpot-v2 — GUI grounding via text coordinates",
    summary:
      "ScreenSpot-v2 (1,272 targets) with a gbench 'Point: (x, y)' text prompt instead of a tool; a hit is a predicted point inside the target box.",
    headline: acc("Click accuracy over all targets (OS-Atlas table Avg, micro average)."),
    metrics: [{ name: "screenspot_v2_cells", meaning: "Accuracy per Mobile/Desktop/Web × Text/Icon cell.", range: PCT, better: "higher" }],
    notes: "Coordinate conventions vary by model; a model trained on another format scores low. gbench prompt, so not leaderboard-comparable.",
    upstream: "OS-Copilot/ScreenSpot-v2 + SeeClick",
  },
  {
    name: "textvqa",
    title: "TextVQA — reading text in images",
    summary:
      "TextVQA validation (5,000 questions, 10 human answers each) with lmms-eval's prompt; no OCR tokens given.",
    headline: acc("VQA accuracy ×100: mean over questions of leave-one-out min(#matching annotators / 3, 1) after the EvalAI answer processor."),
    metrics: [pct("binary_pass_rate", "Share of questions with soft score ≥ 0.5.")],
    notes: "No extraction: the reply is compared as returned, so verbose answers score low.",
    upstream: "lmms-eval textvqa",
  },

  // ── Not in --evals all ─────────────────────────────────────────────────
  {
    name: "custom_jsonl",
    title: "Custom JSONL — your own prompt/answer file",
    summary:
      "Zero-code custom benchmark: each JSONL line gives a prompt (messages, prompt, question or input) and a gold (gold, answer, gold_answer or target), with an optional eval_type: contains (default), exact, numeric or multiple_choice.",
    headline: acc("Share of rows whose reply matches the gold under the row's eval_type."),
    metrics: [],
    notes: "The default 'contains' is lenient (whole-token match, then MC-letter, then numeric fallback); set eval_type explicitly for strict scoring. Results are named after the file stem, not 'custom_jsonl'.",
  },
]

export const SUITE_DOCS: Record<string, SuiteDoc> = Object.fromEntries(docs.map((d) => [d.name, d]))

export function suiteDoc(name: string): SuiteDoc | undefined { return SUITE_DOCS[name] }
