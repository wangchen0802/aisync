import { rawQ } from "@/lib/db";
import { CHANNELS, CHANNEL_KEYS } from "@/lib/channels";
import { DEFAULT_POLICY } from "@/lib/guard";

/*
 * Starting content, taken from the company repository (wangchen0802/simr-internal):
 *   STYLE.md (voice), principles.md (honesty and outreach rules), product/site/drafts/home.md and one-pager.md (positioning
 *   and measured results). Facts start unapproved: the drafts they come from are "not published", so a person approves
 *   each one in 事实库 before any post may use its numbers.
 */

export const DEFAULT_VOICE = `Plain and precise. Short sentences. Common words. Say what is true and how we know it.
Calm. No exclamation marks, no emoji, no hype words (powerful, seamless, robust, revolutionary, cutting-edge).
Active, present tense. Sentence case. American spelling.
Honest by default. Never write "verified" for something that was not checked. Label a seller's claim as a claim. Every number carries its label: measured, synthetic data, peer (not checked by us), plan.
One word per thing: pack, seal, case, verifier, harness, environment, eval. No synonyms.
Chinese channels: 同样的规矩。口语、具体、不夸张；数字后面写清是在什么数据上量的。`;

export const DEFAULT_POSITIONING = `Category: SimReal turns a company's own records and workflows into verified environments, evals and harnesses for AI agents. One command. Built to run inside the company's walls.
Product scope (2026-12-05): eval, harness, training and private models on enterprise data and workflows. Data, Evals, Harness, Training, Private models are five equal parts; the rulebook (expert judgment turned into checked rules) ties them together.
Hero (draft): "Verified environments from your company's real work. One command."
Problem: Business work has no compiler. AI got good at code and math first because a compiler or a prover checks every answer. Nothing checks a trade break, a contract approval or a claim. We build the verifier.
How it works: Point (reads exports: CRM, tickets, procurement, contracts; read-only) → Generate (tasks from records, a checker from rules, a harness) → Verify (recorded answer scores 1, doing nothing scores 0, checker runs apart from the agent) → Measure (agent with and without the harness on unseen tasks, score with interval) → Refresh.
For labs: environments and data from real enterprise work, licensed separately, with provenance you can recompute.
Supply side (Chinese channels): we work with domain experts (CAD, STEM, quant finance, terminal tasks) who write hard tasks and checks; suppliers who hold enterprise data with clear rights.
Offer: "Your agent, your data, two weeks." (a plan, not a booking)`;

export const DEFAULT_NOT_YET = `We do NOT have, and must never imply: a paying customer; a run on customer data or a customer's production agent; a training result that made a model better; a run on a standard Linux host or inside a customer environment; any lab customer; any security certification.
Never call data "real enterprise data" or "rights cleared" unless a named rights holder and a written chain of rights exist.
Never name suppliers, buyers or people we talk to. Never quote anything a counterpart asked to keep confidential.`;

const FACTS: { text: string; label: string; must_say: string; source: string }[] = [
  {
    text: "A generated harness lifted one open model (gpt-oss-120b) by +0.10 strict score (95% CI +0.02 to +0.18), from 0.378 to 0.478, on 120 held-out tasks, with no training.",
    label: "Measured, synthetic data", must_say: "synthetic", source: "simr-internal product/site/drafts/home.md#proof-1",
  },
  {
    text: "A second, smaller model (Qwen3-30B) did not move with the harness: +0.006 (−0.055 to +0.067).",
    label: "Measured, synthetic data", must_say: "synthetic", source: "simr-internal product/site/drafts/home.md#proof-1",
  },
  {
    text: "The harness costs tokens: 22% more input per trial.",
    label: "Measured, synthetic data", must_say: "", source: "simr-internal product/site/drafts/home.md#proof-1",
  },
  {
    text: "Every task is checked before it ships: 120 of 120 recorded answers pass, 0 of 120 do-nothing runs pass, and the checker ran apart from the agent on all 1,920 trials with no network in any sandbox and no trial errors.",
    label: "Measured, same run, synthetic data", must_say: "", source: "simr-internal product/site/drafts/home.md#proof-2",
  },
  {
    text: "One command turned 120 records into 88 verified tasks in 48 seconds.",
    label: "Measured, synthetic company, macOS only", must_say: "synthetic", source: "simr-internal product/site/drafts/home.md#proof-3",
  },
  {
    text: "The full paired run (1,920 trials, two models, controls) cost about $5.60.",
    label: "Measured", must_say: "", source: "simr-internal product/site/drafts/home.md#proof-3",
  },
  {
    text: "On the same synthetic tasks, Sonnet scored 119/119 and two open models scored 0.23 and 0.47: the eval separates models, and is too easy for a frontier model today.",
    label: "Measured, synthetic data", must_say: "synthetic", source: "simr-internal product/site/drafts/one-pager.md",
  },
  {
    text: "Prime Intellect ran the first two task checks on 66,470 public coding tasks and dropped about 47%.",
    label: "Peer, not checked by us", must_say: "Prime Intellect", source: "simr-internal product/site/drafts/home.md#proof-2",
  },
  {
    text: "35+ vendors sell environments to labs (SemiAnalysis).",
    label: "Peer, not checked by us", must_say: "SemiAnalysis", source: "simr-internal product/site/drafts/one-pager.md",
  },
];

const PILLARS = [
  { key: "compiler", label: "Business work has no compiler", audience: "企业 AI 负责人、lab 的 post-training 团队", channels: ["x", "linkedin", "newsletter"],
    description: "问题框架：代码和数学先变好，是因为有编译器 / 证明器判对错；业务工作没有。我们从企业自己的记录和规则里造出判分器。" },
  { key: "verified", label: "Nothing ships unverified", audience: "lab 的数据 / RL 环境团队", channels: ["x", "linkedin"],
    description: "方法论：每道题发出去之前三项检查（记录的答案得 1、什么都不做得 0、判分器和智能体分开跑）。讲怎么做、为什么，用事实库里的数。" },
  { key: "inside", label: "Your data stays inside your walls", audience: "企业 IT / 安全 / 数据负责人", channels: ["linkedin", "wechat"],
    description: "一条命令跑在企业自己的机器上，原件不出门。安全承诺必须配上对方能查证的办法，不说绝对安全。" },
  { key: "build", label: "Build in public, with labels", audience: "AI 创业者、投资人、开发者", channels: ["x", "jike", "newsletter"],
    description: "进展和实测：做成了什么、量到了什么、没做成什么。每个数字都带标签（合成数据 / 同行数据）。" },
  { key: "labs", label: "For labs: environments with provenance", audience: "AI lab 的数据采购和 RL 环境负责人", channels: ["x", "linkedin", "email"],
    description: "面向 lab：来自真实企业工作的环境和数据，单独授权，来源可以重算。今天这条线没有现货，只讲方法和在找的合作。" },
  { key: "experts", label: "专家出题与数据供给（中文）", audience: "国内行业专家、数据供应商", channels: ["xhs", "wechat", "jike"],
    description: "供给侧招募：会 CAD / 理科 / 量化 / 终端任务的专家给 AI 出难题、写判分；有企业数据和清楚权利的供应商。报酬只写已定的。" },
];

export async function seed() {
  const has = await rawQ<{ c: number }>("select count(*)::int as c from gtm_settings where key = 'seeded'");
  if (has[0]?.c) return;
  for (const k of CHANNEL_KEYS) {
    const d = CHANNELS[k].defaults;
    await rawQ(
      "insert into gtm_channels (key, tz, slots, daily_cap, min_gap_minutes) values ($1, $2, $3, $4, $5) on conflict (key) do nothing",
      [k, d.tz, d.slots, d.daily_cap, d.min_gap_minutes],
    );
  }
  for (const [i, p] of PILLARS.entries()) {
    await rawQ(
      "insert into gtm_pillars (key, label, audience, description, channels, sort) values ($1, $2, $3, $4, $5, $6) on conflict (key) do nothing",
      [p.key, p.label, p.audience, p.description, p.channels, i],
    );
  }
  const nf = await rawQ<{ c: number }>("select count(*)::int as c from gtm_facts");
  if (!nf[0]?.c) for (const f of FACTS) await rawQ("insert into gtm_facts (text, label, must_say, source) values ($1, $2, $3, $4)", [f.text, f.label, f.must_say, f.source]);
  const settings: Record<string, string> = {
    autopilot: "dry_run",
    paused: "0",
    cooloff_minutes: "120",
    policy: JSON.stringify(DEFAULT_POLICY),
    voice: DEFAULT_VOICE,
    positioning: DEFAULT_POSITIONING,
    not_yet: DEFAULT_NOT_YET,
    workspace_name: "SimReal",
  };
  for (const [k, v] of Object.entries(settings)) await rawQ("insert into gtm_settings (key, value) values ($1, $2) on conflict (key) do nothing", [k, v]);
  await rawQ("insert into gtm_settings (key, value) values ('seeded', '1') on conflict (key) do nothing");
}
