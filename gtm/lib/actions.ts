"use server";

import { revalidatePath } from "next/cache";
import { resetToken, signOut } from "@/auth";
import {
  manualPlannerPrompt, manualWriterPrompt, outreachFromSignal, parseDrafts, parseIdeas, planIdeas, saveDrafts, saveIdeas, writeDrafts, ideaBrief,
} from "@/lib/agents";
import { CHANNELS, isChannel, KINDS, type ChannelKey } from "@/lib/channels";
import { logEvent, one, q, setSetting } from "@/lib/db";
import type { Finding, GuardPolicy } from "@/lib/guard";
import { notify } from "@/lib/notify";
import { approve, createPost, evaluate, getPost, loadCtx, loadPolicy, markPublished, publishNow, setStatus, submit } from "@/lib/posts";
import { sendWeeklyReport } from "@/lib/report";
import { requireUser } from "@/lib/session";

export type Result<T = undefined> = { ok: true; message?: string; data?: T } | { ok: false; error: string };

const fail = (e: unknown): { ok: false; error: string } => ({ ok: false, error: e instanceof Error ? e.message : String(e) });
const done = (message?: string) => {
  revalidatePath("/", "layout");
  return { ok: true as const, message };
};

async function admin() {
  const u = await requireUser();
  if (u.role !== "admin") throw new Error("只有管理员能改这项");
  return u;
}

const lines = (s: string) => s.split(/[\n,，]/).map((x) => x.trim()).filter(Boolean);

export async function logout() {
  await signOut({ redirectTo: "/login" });
}

/* ───────── posts ───────── */

export async function checkText(input: { channel: string; kind: string; title: string; body: string }): Promise<Result<{ findings: Finding[]; risk: string; reasons: string[] }>> {
  await requireUser();
  try {
    const r = evaluate(input, await loadCtx());
    return { ok: true, data: { findings: r.findings, risk: r.risk, reasons: r.reasons } };
  } catch (e) {
    return fail(e);
  }
}

export async function savePost(id: number, input: { channel: string; kind: string; title: string; body: string }): Promise<Result<string>> {
  const u = await requireUser();
  try {
    const p = await getPost(id);
    if (!p) throw new Error("稿子不存在");
    if (["published", "rejected", "canceled"].includes(p.status)) throw new Error("这篇已经结束，不能再改");
    if (!isChannel(input.channel)) throw new Error("未知渠道");
    const changed = p.title !== input.title || p.body !== input.body || p.kind !== input.kind || p.channel !== input.channel;
    await q("update gtm_posts set channel = $2, kind = $3, lang = $4, title = $5, body = $6, updated_at = now() where id = $1", [
      id, input.channel, KINDS[input.kind] ? input.kind : p.kind, CHANNELS[input.channel].lang, input.title.trim(), input.body.trim(),
    ]);
    if (changed) await logEvent(id, u.name, "edited", "");
    const r = await submit(id, u.name);
    return { ...done(r.status === "auto" ? "已保存：低风险，进入冷静期自动排期" : r.status === "draft" ? "已保存：还有必须修改的问题" : "已保存，等人批准"), data: r.status };
  } catch (e) {
    return fail(e);
  }
}

export async function newPost(input: { channel: string; kind: string; title: string; body: string }): Promise<Result<number>> {
  const u = await requireUser();
  try {
    const r = await createPost({ ...input, author: u.name, userId: u.id });
    revalidatePath("/", "layout");
    return { ok: true, data: r.id, message: "已创建并检查" };
  } catch (e) {
    return fail(e);
  }
}

export async function approvePost(id: number, when: string | null): Promise<Result> {
  const u = await requireUser();
  try {
    const r = await approve(id, u.id, u.name, when);
    const manual = CHANNELS[r.channel as ChannelKey]?.publish !== "api";
    return done(manual ? "已批准。到时间会提醒手动发布" : "已批准并排期");
  } catch (e) {
    return fail(e);
  }
}

export async function publishPostNow(id: number): Promise<Result> {
  const u = await requireUser();
  try {
    const url = await publishNow(id, u.name);
    return done(url ? `已发布：${url}` : "已发布");
  } catch (e) {
    revalidatePath("/", "layout");
    return fail(e);
  }
}

export async function unschedulePost(id: number): Promise<Result> {
  const u = await requireUser();
  try {
    await setStatus(id, u.name, "review");
    return done("已取消排期，转回待审");
  } catch (e) {
    return fail(e);
  }
}

export async function rejectPost(id: number, note = ""): Promise<Result> {
  const u = await requireUser();
  try {
    await setStatus(id, u.name, "rejected", note);
    return done("已拒绝");
  } catch (e) {
    return fail(e);
  }
}

export async function markPostPublished(id: number, url: string): Promise<Result> {
  const u = await requireUser();
  try {
    await markPublished(id, u.name, url);
    return done("已标记为已发布");
  } catch (e) {
    return fail(e);
  }
}

export async function recheckPost(id: number): Promise<Result> {
  const u = await requireUser();
  try {
    const r = await submit(id, u.name);
    return done(`重新检查完：${r.status === "auto" ? "低风险，冷静期" : r.status === "draft" ? "需修改" : "待审"}`);
  } catch (e) {
    return fail(e);
  }
}

/* ───────── writer ───────── */

function channelList(cs: string[]): ChannelKey[] {
  const out = cs.filter(isChannel);
  if (!out.length) throw new Error("至少选一个渠道");
  return out;
}

export async function generateDrafts(input: { brief: string; channels: string[]; ideaId?: number | null }): Promise<Result<number[]>> {
  const u = await requireUser();
  try {
    if (!input.brief.trim()) throw new Error("先写一句要讲什么");
    const posts = await writeDrafts(input.brief, channelList(input.channels), { ideaId: input.ideaId, userId: u.id });
    revalidatePath("/", "layout");
    return { ok: true, data: posts.map((p) => p.id), message: `写好 ${posts.length} 篇，已过审稿闸` };
  } catch (e) {
    return fail(e);
  }
}

export async function writerPromptFor(input: { brief: string; channels: string[] }): Promise<Result<string>> {
  await requireUser();
  try {
    if (!input.brief.trim()) throw new Error("先写一句要讲什么");
    return { ok: true, data: await manualWriterPrompt(input.brief, channelList(input.channels)) };
  } catch (e) {
    return fail(e);
  }
}

export async function importDrafts(input: { json: string; ideaId?: number | null }): Promise<Result<number[]>> {
  const u = await requireUser();
  try {
    const posts = await saveDrafts(parseDrafts(input.json), { ideaId: input.ideaId, author: `${u.name}（粘贴）`, userId: u.id });
    revalidatePath("/", "layout");
    return { ok: true, data: posts.map((p) => p.id), message: `导入 ${posts.length} 篇，已过审稿闸` };
  } catch (e) {
    return fail(e);
  }
}

/* ───────── planner ───────── */

export async function runPlanner(count = 6): Promise<Result> {
  const u = await requireUser();
  try {
    const ids = await planIdeas({ count, userId: u.id });
    return done(`出了 ${ids.length} 个选题`);
  } catch (e) {
    return fail(e);
  }
}

export async function plannerPromptFor(count = 6): Promise<Result<string>> {
  await requireUser();
  try {
    return { ok: true, data: await manualPlannerPrompt(count) };
  } catch (e) {
    return fail(e);
  }
}

export async function importIdeas(json: string): Promise<Result> {
  const u = await requireUser();
  try {
    const ids = await saveIdeas(parseIdeas(json), "paste", u.id);
    return done(`导入 ${ids.length} 个选题`);
  } catch (e) {
    return fail(e);
  }
}

export async function draftIdea(id: number): Promise<Result<number[]>> {
  const u = await requireUser();
  try {
    const i = await one<{ id: number; title: string; angle: string; pillar: string; kind: string; why: string; refs: string; channels: string[] }>("select * from gtm_ideas where id = $1", [id]);
    if (!i) throw new Error("选题不存在");
    const posts = await writeDrafts(ideaBrief(i), channelList(i.channels.length ? i.channels : ["x", "linkedin"]), { ideaId: id, userId: u.id });
    revalidatePath("/", "layout");
    return { ok: true, data: posts.map((p) => p.id), message: `写好 ${posts.length} 篇` };
  } catch (e) {
    return fail(e);
  }
}

export async function ideaPrompt(id: number): Promise<Result<string>> {
  await requireUser();
  try {
    const i = await one<{ title: string; angle: string; pillar: string; kind: string; why: string; refs: string; channels: string[] }>("select * from gtm_ideas where id = $1", [id]);
    if (!i) throw new Error("选题不存在");
    return { ok: true, data: await manualWriterPrompt(ideaBrief(i), channelList(i.channels.length ? i.channels : ["x", "linkedin"])) };
  } catch (e) {
    return fail(e);
  }
}

export async function setIdeaStatus(id: number, status: "new" | "dropped" | "drafted"): Promise<Result> {
  await requireUser();
  await q("update gtm_ideas set status = $2 where id = $1", [id, status]);
  return done(status === "dropped" ? "已放弃" : "已更新");
}

export async function addMaterial(input: { kind: string; title: string; body: string; url: string }): Promise<Result> {
  const u = await requireUser();
  if (!input.body.trim() && !input.title.trim()) return { ok: false, error: "写点内容" };
  await q("insert into gtm_materials (kind, title, body, url, created_by) values ($1, $2, $3, $4, $5)", [input.kind || "note", input.title.trim(), input.body.trim(), input.url.trim(), u.id]);
  return done("已加入素材");
}

export async function setMaterialUsed(id: number, used: boolean): Promise<Result> {
  await requireUser();
  await q("update gtm_materials set used = $2 where id = $1", [id, used]);
  return done(used ? "已归档" : "已恢复");
}

export async function draftOutreach(signalId: number): Promise<Result<number[]>> {
  const u = await requireUser();
  try {
    const posts = await outreachFromSignal(signalId, u.id);
    revalidatePath("/", "layout");
    return { ok: true, data: posts.map((p) => p.id), message: "外联邮件草稿已写好，待审" };
  } catch (e) {
    return fail(e);
  }
}

/* ───────── facts ───────── */

export async function saveFact(input: { id?: number; text: string; label: string; must_say: string; source: string }): Promise<Result> {
  const u = await requireUser();
  try {
    if (!input.text.trim()) throw new Error("事实不能为空");
    if (input.id) {
      // Editing an approved fact un-approves it: a person must look again.
      await q("update gtm_facts set text = $2, label = $3, must_say = $4, source = $5, approved = false, updated_at = now() where id = $1", [input.id, input.text.trim(), input.label.trim(), input.must_say.trim(), input.source.trim()]);
      return done("已保存。改过的事实需要重新批准");
    }
    await q("insert into gtm_facts (text, label, must_say, source, created_by) values ($1, $2, $3, $4, $5)", [input.text.trim(), input.label.trim(), input.must_say.trim(), input.source.trim(), u.id]);
    return done("已加入，等管理员批准");
  } catch (e) {
    return fail(e);
  }
}

export async function setFactApproved(id: number, approved: boolean): Promise<Result> {
  try {
    await admin();
    await q("update gtm_facts set approved = $2, updated_at = now() where id = $1", [id, approved]);
    return done(approved ? "已批准公开使用" : "已撤回批准");
  } catch (e) {
    return fail(e);
  }
}

export async function archiveFact(id: number): Promise<Result> {
  try {
    await admin();
    await q("update gtm_facts set archived = true, approved = false where id = $1", [id]);
    return done("已归档");
  } catch (e) {
    return fail(e);
  }
}

/* ───────── channels & settings ───────── */

export async function saveChannel(key: string, input: { enabled: boolean; autopost: boolean; daily_cap: number; min_gap_minutes: number; tz: string; slots: string; handle: string; notes: string }): Promise<Result> {
  try {
    await admin();
    if (!isChannel(key)) throw new Error("未知渠道");
    try {
      new Intl.DateTimeFormat("en-US", { timeZone: input.tz });
    } catch {
      throw new Error(`时区不对：${input.tz}`);
    }
    const slots = lines(input.slots).filter((s) => /^\d{1,2}:\d{2}$/.test(s));
    await q(
      "update gtm_channels set enabled = $2, autopost = $3, daily_cap = $4, min_gap_minutes = $5, tz = $6, slots = $7, handle = $8, notes = $9 where key = $1",
      [key, input.enabled, CHANNELS[key].publish === "api" && input.autopost, Math.max(1, Math.min(50, Math.round(input.daily_cap) || 1)), Math.max(0, Math.round(input.min_gap_minutes) || 0), input.tz, slots, input.handle.trim(), input.notes.trim()],
    );
    return done("已保存");
  } catch (e) {
    return fail(e);
  }
}

export async function setAutopilot(mode: string): Promise<Result> {
  try {
    const u = await admin();
    if (!["off", "dry_run", "on"].includes(mode)) throw new Error("未知模式");
    await setSetting("autopilot", mode);
    await logEvent(null, u.name, "autopilot", mode);
    return done({ off: "自动驾驶已关闭：所有稿件人工审核", dry_run: "演练模式：低风险稿件到点只记录、不发出", on: "自动驾驶已开启：低风险稿件过冷静期后自动发出" }[mode]);
  } catch (e) {
    return fail(e);
  }
}

export async function setPaused(paused: boolean): Promise<Result> {
  try {
    const u = await requireUser();
    // Anyone can stop everything; only an admin can start it again.
    if (!paused && u.role !== "admin") throw new Error("只有管理员能恢复发布");
    await setSetting("paused", paused ? "1" : "0");
    await logEvent(null, u.name, paused ? "paused" : "resumed", "");
    if (paused) await notify("GTM 已暂停所有发布", `${u.name} 按下了暂停。恢复需要管理员。`, "/settings").catch(() => null);
    return done(paused ? "已暂停所有发布" : "已恢复发布");
  } catch (e) {
    return fail(e);
  }
}

export async function saveBrand(input: { voice: string; positioning: string; not_yet: string; cooloff_minutes: number; workspace_name: string }): Promise<Result> {
  try {
    await admin();
    await setSetting("voice", input.voice.trim());
    await setSetting("positioning", input.positioning.trim());
    await setSetting("not_yet", input.not_yet.trim());
    await setSetting("cooloff_minutes", String(Math.max(30, Math.min(7 * 24 * 60, Math.round(input.cooloff_minutes) || 120))));
    await setSetting("workspace_name", input.workspace_name.trim() || "SimReal");
    return done("已保存");
  } catch (e) {
    return fail(e);
  }
}

export async function savePolicy(input: Record<keyof GuardPolicy, string>): Promise<Result> {
  try {
    await admin();
    const cur = await loadPolicy();
    const next: GuardPolicy = { ...cur };
    for (const k of Object.keys(cur) as (keyof GuardPolicy)[]) if (typeof input[k] === "string") next[k] = lines(input[k]);
    // The two lists that keep us honest cannot be emptied from the UI.
    if (!next.absolutes.length || !next.customerClaims.length) throw new Error("「绝对化用语」和「客户声明」两张表不能清空");
    await setSetting("policy", JSON.stringify(next));
    return done("审稿规则已保存，新稿件按新规则检查");
  } catch (e) {
    return fail(e);
  }
}

export async function savePillar(input: { key: string; label: string; audience: string; description: string; channels: string[] }): Promise<Result> {
  try {
    await admin();
    const key = input.key.trim().toLowerCase().replace(/[^a-z0-9_]/g, "_");
    if (!key || !input.label.trim()) throw new Error("key 和名称都要填");
    await q(
      `insert into gtm_pillars (key, label, audience, description, channels, sort) values ($1, $2, $3, $4, $5, (select coalesce(max(sort), 0) + 1 from gtm_pillars))
       on conflict (key) do update set label = excluded.label, audience = excluded.audience, description = excluded.description, channels = excluded.channels, archived = false`,
      [key, input.label.trim(), input.audience.trim(), input.description.trim(), input.channels.filter(isChannel)],
    );
    return done("已保存");
  } catch (e) {
    return fail(e);
  }
}

export async function archivePillar(key: string): Promise<Result> {
  try {
    await admin();
    await q("update gtm_pillars set archived = true where key = $1", [key]);
    return done("已归档");
  } catch (e) {
    return fail(e);
  }
}

export async function saveWebhooks(input: { feishu: string; slack: string; wecom: string }): Promise<Result> {
  try {
    await admin();
    for (const [k, v] of Object.entries(input)) {
      if (v && !/^https:\/\//.test(v.trim())) throw new Error("Webhook 地址要以 https:// 开头");
      await setSetting(`notify_${k}`, v.trim());
    }
    return done("已保存");
  } catch (e) {
    return fail(e);
  }
}

export async function testNotify(): Promise<Result> {
  try {
    await requireUser();
    const on = await notify("GTM 控制台测试消息", "能看到这条，说明通知通了。", "/");
    return { ok: true, message: `已发到 ${on.length} 个渠道` };
  } catch (e) {
    return fail(e);
  }
}

export async function sendReport(): Promise<Result> {
  try {
    await requireUser();
    await sendWeeklyReport();
    return { ok: true, message: "周报已发出" };
  } catch (e) {
    return fail(e);
  }
}

export async function resetMyToken(): Promise<Result> {
  const u = await requireUser();
  await resetToken(u.id);
  return done("已重置，旧的连接地址失效");
}
