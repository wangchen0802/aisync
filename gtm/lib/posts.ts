import "server-only";
import { CHANNELS, isChannel, KINDS, STATUS, type ChannelKey } from "@/lib/channels";
import { getSetting, logEvent, one, q } from "@/lib/db";
import { checkDraft, DEFAULT_POLICY, hasBlock, type Finding, type GuardFact, type GuardPolicy, type GuardResult } from "@/lib/guard";
import { notifyQuiet } from "@/lib/notify";
import { apiReady, publishTo, xMetrics } from "@/lib/publish";
import { nextSlot, fmtLocal } from "@/lib/schedule";

export type PostRow = {
  id: number; idea_id: number | null; channel: string; kind: string; lang: string; title: string; body: string;
  target: Record<string, string>; status: string; risk: string; findings: Finding[]; reasons: string[];
  ai_review: { ok: boolean; issues: string[] } | null; scheduled_at: string | null; published_at: string | null;
  external_id: string | null; external_url: string | null; error: string | null; metrics: Record<string, number | string>;
  author: string; created_at: string; updated_at: string;
};

export type ChannelRow = { key: string; enabled: boolean; autopost: boolean; daily_cap: number; min_gap_minutes: number; tz: string; slots: string[]; handle: string; notes: string };

export type Autopilot = "off" | "dry_run" | "on";

export type Ctx = { facts: GuardFact[]; policy: GuardPolicy; channels: Record<string, ChannelRow>; autopilot: Autopilot; paused: boolean; cooloff: number };

export async function loadPolicy(): Promise<GuardPolicy> {
  try {
    return { ...DEFAULT_POLICY, ...(JSON.parse(await getSetting("policy", "{}")) as Partial<GuardPolicy>) };
  } catch {
    return DEFAULT_POLICY;
  }
}

export async function loadCtx(): Promise<Ctx> {
  const [facts, policy, chans, autopilot, paused, cooloff] = await Promise.all([
    q<GuardFact>("select id, text, label, must_say, approved from gtm_facts where not archived"),
    loadPolicy(),
    q<ChannelRow>("select * from gtm_channels"),
    getSetting("autopilot", "dry_run"),
    getSetting("paused", "0"),
    getSetting("cooloff_minutes", "120"),
  ]);
  return {
    facts, policy,
    channels: Object.fromEntries(chans.map((c) => [c.key, c])),
    autopilot: (["off", "dry_run", "on"].includes(autopilot) ? autopilot : "dry_run") as Autopilot,
    paused: paused === "1",
    cooloff: Math.max(0, Number(cooloff) || 0),
  };
}

export function evaluate(p: Pick<PostRow, "channel" | "kind" | "title" | "body">, ctx: Ctx): GuardResult {
  const ch = ctx.channels[p.channel];
  return checkDraft(p, ctx.facts, ctx.policy, { enabled: ch?.enabled ?? false, autopost: ch?.autopost ?? false, apiReady: apiReady(p.channel) });
}

export const getPost = (id: number) => one<PostRow>("select * from gtm_posts where id = $1", [id]);

async function takenTimes(channel: string, exceptId: number) {
  const rows = await q<{ t: string }>(
    `select coalesce(published_at, scheduled_at) as t from gtm_posts
     where channel = $1 and id <> $2 and status in ('auto', 'approved', 'published', 'simulated')
       and coalesce(published_at, scheduled_at) > now() - interval '2 days'`,
    [channel, exceptId],
  );
  return rows.map((r) => new Date(r.t));
}

export async function suggestSlot(channel: string, exceptId: number, earliest = new Date()): Promise<Date | null> {
  const ctx = await loadCtx();
  const ch = ctx.channels[channel];
  if (!ch) return earliest;
  return nextSlot(earliest, ch, await takenTimes(channel, exceptId));
}

/** Optional second opinion from Claude, only for posts the rules would let through on their own. */
type Reviewer = (p: PostRow, ctx: Ctx) => Promise<{ ok: boolean; issues: string[] } | null>;
let reviewer: Reviewer | null = null;
export function setReviewer(r: Reviewer) {
  reviewer = r;
}

/**
 * Runs the gate on a post and routes it: blocked → 需修改; low risk → 冷静期 with an automatic slot; anything else → 待审.
 */
export async function submit(id: number, actor: string): Promise<PostRow> {
  const p = await getPost(id);
  if (!p) throw new Error(`稿子 #${id} 不存在`);
  if (["published", "rejected", "canceled"].includes(p.status)) throw new Error("这篇已经结束，不能再提交");
  const ctx = await loadCtx();
  const r = evaluate(p, ctx);
  let ai: PostRow["ai_review"] = null;
  if (r.risk === "low" && reviewer) {
    ai = await reviewer(p, ctx).catch((e) => ({ ok: false, issues: [`AI 复核失败：${(e as Error).message}`] }));
    if (ai && !ai.ok) {
      r.risk = "high";
      r.reasons.push("AI 复核提出了问题");
      for (const i of ai.issues) r.findings.push({ severity: "review", code: "ai", message: i });
    }
  }
  let status = "review";
  let at: Date | null = null;
  if (hasBlock(r)) status = "draft";
  else if (r.risk === "low" && ctx.autopilot !== "off" && !ctx.paused) {
    at = await suggestSlot(p.channel, p.id, new Date(Date.now() + ctx.cooloff * 60_000));
    if (at) status = "auto";
    else r.reasons.push("三周内没有空的发布时段");
  }
  if (r.risk === "low" && status === "review") {
    if (ctx.autopilot === "off") r.reasons.push("自动驾驶关着");
    if (ctx.paused) r.reasons.push("所有发布已暂停");
  }
  const row = await one<PostRow>(
    `update gtm_posts set status = $2, risk = $3, findings = $4, reasons = $5, ai_review = $6, scheduled_at = $7, error = null, updated_at = now()
     where id = $1 returning *`,
    [id, status, r.risk, JSON.stringify(r.findings), r.reasons, ai ? JSON.stringify(ai) : null, at?.toISOString() ?? null],
  );
  await logEvent(id, actor, "checked", `${STATUS[status]?.label ?? status} · ${r.risk === "low" ? "低风险" : "需人工"}${r.findings.length ? ` · ${r.findings.length} 个问题` : ""}`);
  if (status === "auto" && at) {
    const meta = CHANNELS[p.channel as ChannelKey];
    await notifyQuiet(
      `${ctx.autopilot === "dry_run" ? "【演练】" : ""}低风险稿件将自动发到 ${meta?.label ?? p.channel}`,
      `**${fmtLocal(at.toISOString())}（北京时间）**发出，冷静期内可以在控制台取消。\n\n> ${(p.title ? p.title + "\n" : "") + p.body.slice(0, 400)}`,
      `/posts/${id}`,
    );
  }
  return row!;
}

export async function approve(id: number, userId: number, actor: string, when: string | null): Promise<PostRow> {
  const p = await getPost(id);
  if (!p) throw new Error(`稿子 #${id} 不存在`);
  if (!["review", "auto", "failed", "draft", "simulated"].includes(p.status)) throw new Error("这个状态不能批准");
  const ctx = await loadCtx();
  const r = evaluate(p, ctx);
  if (hasBlock(r)) {
    await q("update gtm_posts set status = 'draft', findings = $2, reasons = $3, risk = 'high', updated_at = now() where id = $1", [id, JSON.stringify(r.findings), r.reasons]);
    throw new Error("还有必须修改的问题，先改完再批准");
  }
  let at = when ? new Date(when) : await suggestSlot(p.channel, id);
  if (at && Number.isNaN(at.getTime())) at = await suggestSlot(p.channel, id);
  const row = await one<PostRow>(
    `update gtm_posts set status = 'approved', approved_by = $2, scheduled_at = $3, findings = $4, reasons = $5, risk = $6, error = null, updated_at = now()
     where id = $1 returning *`,
    [id, userId, at?.toISOString() ?? null, JSON.stringify(r.findings), r.reasons, r.risk],
  );
  await logEvent(id, actor, "approved", at ? `排期 ${fmtLocal(at.toISOString())}（北京时间）` : "");
  return row!;
}

export async function setStatus(id: number, actor: string, status: "review" | "rejected" | "canceled", note = "") {
  const p = await getPost(id);
  if (!p) throw new Error(`稿子 #${id} 不存在`);
  if (p.status === "published") throw new Error("已经发出去了。要撤回请到平台上删除");
  await q("update gtm_posts set status = $2, scheduled_at = case when $2 = 'review' then null else scheduled_at end, updated_at = now() where id = $1", [id, status]);
  await logEvent(id, actor, status === "review" ? "unscheduled" : status, note);
}

async function doPublish(p: PostRow, actor: string, ctx: Ctx) {
  const ch = ctx.channels[p.channel];
  try {
    const res = await publishTo(p.channel as ChannelKey, p.body, ch?.handle ?? "");
    await q(
      "update gtm_posts set status = 'published', published_at = now(), external_id = $2, external_url = $3, target = target || $4, error = null, updated_at = now() where id = $1",
      [p.id, res.id, res.url, JSON.stringify({ thread_ids: res.ids.join(",") })],
    );
    await logEvent(p.id, actor, "published", res.url);
    return { ok: true as const, url: res.url };
  } catch (e) {
    const msg = (e as Error).message;
    await q("update gtm_posts set status = 'failed', error = $2, updated_at = now() where id = $1", [p.id, msg]);
    await logEvent(p.id, actor, "failed", msg);
    await notifyQuiet(`发布失败：${CHANNELS[p.channel as ChannelKey]?.label ?? p.channel} #${p.id}`, msg, `/posts/${p.id}`);
    return { ok: false as const, error: msg };
  }
}

/** A person pressed 立即发布. Still goes through the gate and the global pause. */
export async function publishNow(id: number, actor: string) {
  const p = await getPost(id);
  if (!p) throw new Error(`稿子 #${id} 不存在`);
  if (p.status !== "approved") throw new Error("先批准，再发布");
  const ctx = await loadCtx();
  if (ctx.paused) throw new Error("所有发布已暂停（设置 → 自动驾驶）");
  if (CHANNELS[p.channel as ChannelKey]?.publish !== "api") throw new Error("这个渠道只能人工发布：复制内容去发，然后填上链接");
  const r = evaluate(p, ctx);
  if (hasBlock(r)) throw new Error("还有必须修改的问题");
  const res = await doPublish(p, actor, ctx);
  if (!res.ok) throw new Error(res.error);
  return res.url;
}

export async function markPublished(id: number, actor: string, url: string) {
  const p = await getPost(id);
  if (!p) throw new Error(`稿子 #${id} 不存在`);
  if (!["approved", "failed"].includes(p.status)) throw new Error("先批准，再标记已发布");
  await q("update gtm_posts set status = 'published', published_at = now(), external_url = nullif($2, ''), error = null, updated_at = now() where id = $1", [id, url.trim()]);
  await logEvent(id, actor, "published", url ? `手动发布 ${url}` : "手动发布");
}

/** Cron: publish what is due. Agent-approved posts are re-checked and obey the autopilot mode; human-approved ones go out. */
export async function tick() {
  const ctx = await loadCtx();
  if (ctx.paused) return { paused: true, published: 0, simulated: 0, returned: 0, failed: 0, reminded: 0 };
  const due = await q<PostRow>("select * from gtm_posts where status in ('auto', 'approved') and scheduled_at <= now() order by scheduled_at limit 20");
  const out = { paused: false, published: 0, simulated: 0, returned: 0, failed: 0, reminded: 0 };
  for (const p of due) {
    const meta = CHANNELS[p.channel as ChannelKey];
    if (!meta) continue;
    const r = evaluate(p, ctx);
    if (hasBlock(r)) {
      await q("update gtm_posts set status = 'draft', findings = $2, reasons = $3, risk = 'high', scheduled_at = null, updated_at = now() where id = $1", [p.id, JSON.stringify(r.findings), r.reasons]);
      await logEvent(p.id, "system", "returned", "发布前复查发现必须修改的问题");
      out.returned++;
      continue;
    }
    if (meta.publish !== "api") {
      if (p.status === "approved" && !(await one("select 1 from gtm_events where post_id = $1 and action = 'reminded'", [p.id]))) {
        await notifyQuiet(`该手动发 ${meta.label} 了：#${p.id}`, `${p.title ? `**${p.title}**\n` : ""}${p.body.slice(0, 500)}`, `/posts/${p.id}`);
        await logEvent(p.id, "system", "reminded", "");
        out.reminded++;
      }
      continue;
    }
    if (p.status === "auto") {
      if (r.risk !== "low" || ctx.autopilot === "off") {
        await q("update gtm_posts set status = 'review', risk = $2, findings = $3, reasons = $4, scheduled_at = null, updated_at = now() where id = $1", [p.id, r.risk, JSON.stringify(r.findings), r.reasons.length ? r.reasons : ["自动驾驶关着"]]);
        await logEvent(p.id, "system", "returned", "发布前复查：不再符合自动发布条件，转人工");
        out.returned++;
        continue;
      }
      if (ctx.autopilot === "dry_run") {
        await q("update gtm_posts set status = 'simulated', published_at = now(), updated_at = now() where id = $1", [p.id]);
        await logEvent(p.id, "system", "simulated", "演练模式：本应在这时自动发出");
        out.simulated++;
        continue;
      }
    }
    const res = await doPublish(p, p.status === "auto" ? "autopilot" : "system", ctx);
    if (res.ok) out.published++;
    else out.failed++;
  }
  return out;
}

export async function refreshMetrics() {
  const rows = await q<{ id: number; external_id: string }>(
    "select id, external_id from gtm_posts where channel = 'x' and status = 'published' and external_id is not null and published_at > now() - interval '30 days'",
  );
  if (!rows.length || !(process.env.X_BEARER_TOKEN || apiReady("x"))) return 0;
  const m = await xMetrics(rows.map((r) => r.external_id));
  let n = 0;
  for (const r of rows) {
    const pm = m[r.external_id];
    if (!pm) continue;
    await q("update gtm_posts set metrics = $2 where id = $1", [r.id, JSON.stringify({ ...pm, fetched_at: new Date().toISOString() })]);
    n++;
  }
  return n;
}

/** Creates a post from an agent or a person and immediately runs the gate on it. */
export async function createPost(input: { channel: string; kind: string; title?: string; body: string; idea_id?: number | null; target?: Record<string, string>; author: string; userId?: number | null }) {
  if (!isChannel(input.channel)) throw new Error(`未知渠道 ${input.channel}`);
  const kind = KINDS[input.kind] ? input.kind : "insight";
  const row = await one<{ id: number }>(
    `insert into gtm_posts (idea_id, channel, kind, lang, title, body, target, author, created_by) values ($1, $2, $3, $4, $5, $6, $7, $8, $9) returning id`,
    [input.idea_id ?? null, input.channel, input.channel === "email" ? "outreach" : kind, CHANNELS[input.channel].lang, (input.title ?? "").trim(), input.body.trim(), JSON.stringify(input.target ?? {}), input.author, input.userId ?? null],
  );
  await logEvent(row!.id, input.author, "created", "");
  return submit(row!.id, input.author);
}
