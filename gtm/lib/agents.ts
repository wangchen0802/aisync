import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";
import { CHANNELS, CHANNEL_KEYS, KINDS, isChannel, type ChannelKey } from "@/lib/channels";
import { getSetting, one, q } from "@/lib/db";
import { createPost, setReviewer, type Ctx, type PostRow } from "@/lib/posts";
import { radarSignal, radarSignals } from "@/lib/radar";

export const aiEnabled = () => Boolean(process.env.ANTHROPIC_API_KEY);
const MODEL = () => process.env.ANTHROPIC_MODEL || "claude-opus-5-5";
// If the model declines a request, the API retries it on a suitable model in the same call.
const FALLBACK = { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const };

let _client: Anthropic | null = null;
const client = () => (_client ??= new Anthropic({ timeout: 180_000, maxRetries: 1 }));

const apiError = (e: unknown) => (e instanceof Anthropic.APIError ? `Claude API ${e.status}：${e.message}` : (e as Error).message);

async function run<T>(agent: string, trigger: string, fn: () => Promise<{ value: T; summary: string }>): Promise<T> {
  const r = await one<{ id: number }>("insert into gtm_runs (agent, trigger) values ($1, $2) returning id", [agent, trigger]);
  try {
    const { value, summary } = await fn();
    await q("update gtm_runs set finished_at = now(), summary = $2 where id = $1", [r!.id, summary]);
    return value;
  } catch (e) {
    await q("update gtm_runs set finished_at = now(), error = $2 where id = $1", [r!.id, apiError(e)]);
    throw new Error(apiError(e));
  }
}

/* ───────── shared context ───────── */

export async function brandContext(opts: { channels?: ChannelKey[] } = {}) {
  const [voice, positioning, notYet, facts, pillars, recent] = await Promise.all([
    getSetting("voice"),
    getSetting("positioning"),
    getSetting("not_yet"),
    q<{ id: number; text: string; label: string; must_say: string }>("select id, text, label, must_say from gtm_facts where approved and not archived order by id"),
    q<{ key: string; label: string; audience: string; description: string; channels: string[] }>("select * from gtm_pillars where not archived order by sort"),
    q<{ channel: string; title: string; body: string; status: string }>(
      "select channel, title, left(body, 160) as body, status from gtm_posts where status in ('published', 'approved', 'auto', 'simulated') order by coalesce(published_at, scheduled_at, created_at) desc limit 20",
    ),
  ]);
  const chans = opts.channels?.length ? opts.channels : CHANNEL_KEYS;
  return `<voice>\n${voice}\n</voice>

<positioning>\n${positioning}\n</positioning>

<never_claim>\n${notYet}\n</never_claim>

<facts>
Only these numbers may appear in a post. Copy a number exactly, and include the fact's must_say word in the same post. If a post needs a number that is not here, write it without the number.
${facts.length ? facts.map((f) => `[F${f.id}] ${f.text} — label: ${f.label}${f.must_say ? ` — must_say: "${f.must_say}"` : ""}`).join("\n") : "(none approved yet: write without numbers)"}
</facts>

<pillars>
${pillars.map((p) => `- ${p.key}: ${p.label}. Audience: ${p.audience}. ${p.description} Channels: ${p.channels.join(", ")}`).join("\n")}
</pillars>

<channels>
${chans.map((k) => `- ${k} (${CHANNELS[k].label}, ${CHANNELS[k].lang === "zh" ? "中文" : "English"}; audience: ${CHANNELS[k].audience})${CHANNELS[k].hasTitle ? ` title ≤ ${CHANNELS[k].titleMax}` : ""}; body ≤ ${CHANNELS[k].bodyMax}${CHANNELS[k].thread ? " per part" : ""}: ${CHANNELS[k].playbook}`).join("\n")}
</channels>

<kinds>
${Object.entries(KINDS).map(([k, v]) => `- ${k}: ${v.help}`).join("\n")}
</kinds>

<recent_posts>
${recent.length ? recent.map((r) => `- [${r.channel}] ${r.title ? r.title + " — " : ""}${r.body.replace(/\s+/g, " ")}`).join("\n") : "(none yet)"}
</recent_posts>`;
}

const RULES = `Hard rules, in order:
1. Never state a number that is not in <facts>. Never round, combine or extrapolate one. When you use one, keep its label word (must_say) in the same post.
2. Never claim or imply anything in <never_claim>. No customer names, supplier names, people's names, emails, phone numbers or WeChat IDs.
3. Follow <voice>. No hype words, no emoji, no exclamation marks in English. Plain, specific, calm.
4. Follow the channel's playbook and limits exactly. X threads: parts separated by a line containing only ---.
5. Pick the most honest kind. A post that names another company is "news"; anything that recruits or promises pay is "recruit"; anything about a release is "launch".
6. Do not repeat a recent post. Each post must stand on its own.`;

/* ───────── writer ───────── */

const DraftSchema = z.object({
  channel: z.enum(CHANNEL_KEYS as [ChannelKey, ...ChannelKey[]]),
  kind: z.enum(Object.keys(KINDS) as [string, ...string[]]),
  title: z.string().describe("Title / subject. Empty for channels without a title."),
  body: z.string().describe("The full post. X threads: parts separated by a line with only ---."),
  facts_used: z.array(z.number().int()).describe("Ids of the facts whose numbers appear (F12 → 12)."),
  note: z.string().describe("One line for the reviewer, in Chinese: what this post is for and anything they should double-check."),
});
const DraftsSchema = z.object({ drafts: z.array(DraftSchema) });
export type DraftOut = z.infer<typeof DraftSchema>;

const WRITER_SYSTEM = `You are SimReal's content writer. SimReal sells verified environments, evals, harnesses and training built from a company's own records, and supplies environments and data to AI labs. You write one post per requested channel from a brief. Every post goes through a review gate that rejects unbacked numbers, hype and confidential names, so write to pass it.`;

export function writerPrompt(context: string, brief: string, channels: ChannelKey[]) {
  return `${context}

${RULES}

<brief>
${brief}
</brief>

Write one post for each of these channels: ${channels.join(", ")}. Adapt the idea to each channel's audience and language; do not translate one post word for word.`;
}

/** Same prompt for people without an API key: paste it into Claude / ChatGPT, then paste the JSON back. */
export async function manualWriterPrompt(brief: string, channels: ChannelKey[]) {
  const ctx = await brandContext({ channels });
  return `${WRITER_SYSTEM}

${writerPrompt(ctx, brief, channels)}

Reply with JSON only, no prose, in this shape:
{"drafts":[{"channel":"x|linkedin|xhs|wechat|jike|newsletter|email","kind":"insight|update|repost|launch|news|recruit|event|reply|outreach","title":"","body":"","facts_used":[],"note":"给审稿人的一句话"}]}`;
}

export function parseDrafts(raw: string): DraftOut[] {
  const text = raw.trim().replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, "");
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end < start) throw new Error("没有找到 JSON");
  const parsed = DraftsSchema.safeParse(JSON.parse(text.slice(start, end + 1)));
  if (!parsed.success) throw new Error(`JSON 格式不对：${parsed.error.issues[0]?.path.join(".")} ${parsed.error.issues[0]?.message}`);
  return parsed.data.drafts;
}

export async function saveDrafts(drafts: DraftOut[], opts: { ideaId?: number | null; author: string; userId?: number | null; target?: Record<string, string> }) {
  const out: PostRow[] = [];
  for (const d of drafts) {
    if (!isChannel(d.channel)) continue;
    out.push(await createPost({ channel: d.channel, kind: d.kind, title: d.title, body: d.body, idea_id: opts.ideaId, target: { ...opts.target, note: d.note }, author: opts.author, userId: opts.userId }));
  }
  if (opts.ideaId) await q("update gtm_ideas set status = 'drafted' where id = $1", [opts.ideaId]);
  return out;
}

export async function writeDrafts(brief: string, channels: ChannelKey[], opts: { ideaId?: number | null; userId?: number | null; trigger?: string; target?: Record<string, string> } = {}) {
  if (!aiEnabled()) throw new Error("没有配置 ANTHROPIC_API_KEY：用「复制提示词」在自己的 Claude / ChatGPT 里写，再把结果粘贴回来");
  return run("writer", opts.trigger ?? "manual", async () => {
    const ctx = await brandContext({ channels });
    const res = await client().beta.messages.parse({
      model: MODEL(),
      max_tokens: 32000,
      ...FALLBACK,
      output_config: { effort: "high", format: betaZodOutputFormat(DraftsSchema) },
      system: WRITER_SYSTEM,
      messages: [{ role: "user", content: writerPrompt(ctx, brief, channels) }],
    });
    if (res.stop_reason === "refusal" || !res.parsed_output) throw new Error(`写稿失败（${res.stop_reason}）`);
    const posts = await saveDrafts(res.parsed_output.drafts, { ideaId: opts.ideaId, author: "writer", userId: opts.userId, target: opts.target });
    return { value: posts, summary: `${posts.length} 篇：${posts.map((p) => `${CHANNELS[p.channel as ChannelKey]?.label}·${p.status}`).join("、")}` };
  });
}

/* ───────── planner ───────── */

const IdeaSchema = z.object({
  ideas: z.array(z.object({
    title: z.string().describe("中文，一句话说清这条内容讲什么"),
    angle: z.string().describe("中文，2–3 句：切入角度、核心论点、用哪些事实（写 F 编号）"),
    pillar: z.string().describe("pillar key"),
    kind: z.enum(Object.keys(KINDS) as [string, ...string[]]),
    channels: z.array(z.enum(CHANNEL_KEYS as [ChannelKey, ...ChannelKey[]])),
    why: z.string().describe("中文，一句：为什么是现在、为什么对这群读者有用"),
    refs: z.string().describe("依据：素材编号 M12、雷达信号 #123、事实 F3，没有就留空"),
  })),
});

const PLANNER_SYSTEM = `You are SimReal's head of content. Each week you pick what to publish. You balance the pillars, the channels and the two audiences (demand: AI labs and enterprises, in English; supply: Chinese domain experts and data suppliers, in Chinese). You only plan posts that can be written honestly from the facts and materials given. Prefer one strong idea adapted to several channels over many thin ones. The company's first goal is revenue and customers in the next three months: favour ideas that make a lab or an enterprise want to talk to us, or bring us experts and data.`;

export async function planIdeas(opts: { count?: number; userId?: number | null; trigger?: string } = {}) {
  if (!aiEnabled()) throw new Error("没有配置 ANTHROPIC_API_KEY：用「复制提示词」在自己的 Claude / ChatGPT 里出选题");
  return run("planner", opts.trigger ?? "manual", async () => {
    const prompt = await plannerPrompt(opts.count ?? 6);
    const res = await client().beta.messages.parse({
      model: MODEL(),
      max_tokens: 16000,
      ...FALLBACK,
      output_config: { effort: "high", format: betaZodOutputFormat(IdeaSchema) },
      system: PLANNER_SYSTEM,
      messages: [{ role: "user", content: prompt }],
    });
    if (res.stop_reason === "refusal" || !res.parsed_output) throw new Error(`出选题失败（${res.stop_reason}）`);
    const ids = await saveIdeas(res.parsed_output.ideas, "ai", opts.userId);
    return { value: ids, summary: `${ids.length} 个选题` };
  });
}

export async function plannerPrompt(count: number) {
  const [ctx, materials, signals] = await Promise.all([
    brandContext(),
    q<{ id: number; kind: string; title: string; body: string; url: string }>("select id, kind, title, left(body, 1200) as body, url from gtm_materials where not used order by created_at desc limit 20"),
    radarSignals({ days: 10, limit: 15, minRelevance: 55 }),
  ]);
  return `${ctx}

<materials>
Raw material from the team (product updates, results, events, notes):
${materials.length ? materials.map((m) => `[M${m.id}] (${m.kind}) ${m.title}\n${m.body}${m.url ? `\n${m.url}` : ""}`).join("\n\n") : "(none)"}
</materials>

<market_signals>
From Demand Radar: what AI labs and data vendors are hiring for and asking for. Use as hooks and timing, never as claims about us.
${signals.length ? signals.map((s) => `[#${s.id}] ${s.intent} · ${s.org || s.channel} · ${s.title}${s.summary ? ` — ${s.summary}` : ""}`).join("\n") : "(radar not connected)"}
</market_signals>

${RULES}

Propose ${count} ideas for the coming week.`;
}

export async function manualPlannerPrompt(count = 6) {
  return `${PLANNER_SYSTEM}

${await plannerPrompt(count)}

Reply with JSON only: {"ideas":[{"title":"","angle":"","pillar":"","kind":"insight","channels":["x"],"why":"","refs":""}]}`;
}

export async function saveIdeas(ideas: z.infer<typeof IdeaSchema>["ideas"], engine: string, userId?: number | null) {
  const ids: number[] = [];
  for (const i of ideas) {
    const r = await one<{ id: number }>(
      "insert into gtm_ideas (title, angle, pillar, kind, channels, why, refs, engine, created_by) values ($1, $2, $3, $4, $5, $6, $7, $8, $9) returning id",
      [i.title, i.angle, i.pillar, KINDS[i.kind] ? i.kind : "insight", i.channels.filter(isChannel), i.why, i.refs, engine, userId ?? null],
    );
    ids.push(r!.id);
  }
  return ids;
}

export function parseIdeas(raw: string) {
  const text = raw.trim().replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, "");
  const parsed = IdeaSchema.safeParse(JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1)));
  if (!parsed.success) throw new Error(`JSON 格式不对：${parsed.error.issues[0]?.message}`);
  return parsed.data.ideas;
}

export const ideaBrief = (i: { title: string; angle: string; pillar: string; kind: string; why: string; refs: string }) =>
  `Idea: ${i.title}\nAngle: ${i.angle}\nPillar: ${i.pillar}\nSuggested kind: ${i.kind}\nWhy now: ${i.why}${i.refs ? `\nBased on: ${i.refs}` : ""}`;

/* ───────── outreach (always a person sends) ───────── */

export async function outreachFromSignal(signalId: number, userId: number | null) {
  const s = await radarSignal(signalId);
  if (!s) throw new Error(`雷达信号 #${signalId} 不存在（或者没有和需求雷达共用数据库）`);
  const brief = `Cold email to the person behind this public signal. If the signal does not name a person, address the team and leave [Name].
Why them: ${s.org || "unknown org"} — ${s.title}
${s.summary}
${s.body}
${s.url ? `Source: ${s.url}` : ""}
Pick the one fact most relevant to what they are looking for. One ask: a 20-minute call.`;
  return writeDrafts(brief, ["email"], { userId, trigger: `radar#${signalId}`, target: { org: s.org, signal_id: String(s.id), signal_url: s.url ?? "" } });
}

/* ───────── second-opinion review (only for posts the rules would autopost) ───────── */

const ReviewSchema = z.object({
  ok: z.boolean().describe("true only if this post can go out with no person looking at it"),
  issues: z.array(z.string()).describe("中文，每条一句：具体哪里有问题"),
});

setReviewer(async (p: PostRow, _ctx: Ctx) => {
  if (!aiEnabled()) return null;
  const ctx = await brandContext({ channels: [p.channel as ChannelKey] });
  const res = await client().beta.messages.parse({
    model: MODEL(),
    max_tokens: 4000,
    ...FALLBACK,
    output_config: { effort: "medium", format: betaZodOutputFormat(ReviewSchema) },
    system:
      "You are the last check before a post is published with no human review. Be strict. Flag anything that is not plainly true from the facts, overstates, implies a customer or a result we do not have, could embarrass the company, reads as spam, or breaks the voice or the channel playbook. When in doubt, ok=false.",
    messages: [{ role: "user", content: `${ctx}\n\n${RULES}\n\n<post channel="${p.channel}" kind="${p.kind}">\n${p.title ? `Title: ${p.title}\n` : ""}${p.body}\n</post>` }],
  });
  return res.parsed_output ?? { ok: false, issues: [`AI 复核没有给出结果（${res.stop_reason}）`] };
});
