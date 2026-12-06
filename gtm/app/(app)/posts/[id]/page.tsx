import { Fragment } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CHANNELS, type ChannelKey } from "@/lib/channels";
import { q } from "@/lib/db";
import { getPost, suggestSlot } from "@/lib/posts";
import { apiReady } from "@/lib/publish";
import { fmtLocal } from "@/lib/schedule";
import { PostEditor } from "@/components/forms";
import { ChannelBadge, Icon, KindTag, StatusTag, timeAgo } from "@/components/ui";

export default async function PostPage({ params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  const p = Number.isFinite(id) ? await getPost(id) : null;
  if (!p) notFound();
  const [events, idea, suggested] = await Promise.all([
    q<{ actor: string; action: string; detail: string; created_at: string }>("select actor, action, detail, created_at from gtm_events where post_id = $1 order by created_at desc", [id]),
    p.idea_id ? q<{ id: number; title: string }>("select id, title from gtm_ideas where id = $1", [p.idea_id]) : Promise.resolve([]),
    ["review", "draft", "failed", "simulated"].includes(p.status) ? suggestSlot(p.channel, p.id) : Promise.resolve(null),
  ]);
  const meta = CHANNELS[p.channel as ChannelKey];
  const ACT: Record<string, string> = {
    created: "创建", checked: "审稿闸", edited: "修改", approved: "批准", published: "发布", failed: "发布失败", simulated: "演练", returned: "退回",
    unscheduled: "取消排期", rejected: "拒绝", canceled: "取消", reminded: "提醒手动发布",
  };
  return (
    <>
      <Link href="/queue" className="more"><Icon name="back" />队列</Link>
      <div className="ph">
        <div>
          <h1 className="row" style={{ gap: 10 }}><ChannelBadge channel={p.channel} /> <span className="ref">#{p.id}</span> <StatusTag status={p.status} /> <KindTag kind={p.kind} /></h1>
          <p>
            {p.author} 写于 {timeAgo(p.created_at)}
            {p.scheduled_at && ["auto", "approved"].includes(p.status) ? ` · 排期 ${fmtLocal(p.scheduled_at)}（北京时间，${timeAgo(p.scheduled_at)}）` : ""}
            {p.external_url ? <> · <a className="link" href={p.external_url} target="_blank" rel="noreferrer">查看原帖</a></> : null}
            {idea[0] ? <> · 来自选题 <Link className="link" href="/ideas">#{idea[0].id} {idea[0].title}</Link></> : null}
          </p>
        </div>
      </div>
      {p.target?.note ? <div className="note">写稿 agent 的备注：{p.target.note}</div> : null}
      {p.target?.signal_url ? <div className="note">外联依据：雷达信号 #{p.target.signal_id}{p.target.org ? ` · ${p.target.org}` : ""} · <a className="link" href={p.target.signal_url} target="_blank" rel="noreferrer">原文</a>。发送前核实收件人和地址：推测出来的邮箱不发。</div> : null}
      {p.error ? <div className="note err">{p.error}</div> : null}
      {p.status === "auto" ? <div className="note warn">低风险，冷静期中：{fmtLocal(p.scheduled_at)}（北京时间）会{meta?.publish === "api" ? "自动发出" : "提醒"}。不想发就点「取消自动发布，转人工」。</div> : null}
      <PostEditor
        post={{ id: p.id, channel: p.channel, kind: p.kind, title: p.title, body: p.body, status: p.status, scheduled_at: p.scheduled_at, external_url: p.external_url }}
        findings={p.findings}
        reasons={p.reasons}
        risk={p.risk}
        apiReady={apiReady(p.channel)}
        suggested={suggested?.toISOString() ?? null}
      />
      {p.metrics && Object.keys(p.metrics).length ? (
        <div className="box">
          <div className="box-h"><h2>数据</h2></div>
          <dl className="pad kv">{Object.entries(p.metrics).map(([k, v]) => <Fragment key={k}><dt>{k}</dt><dd>{String(v)}</dd></Fragment>)}</dl>
        </div>
      ) : null}
      <div className="box">
        <div className="box-h"><h2>记录</h2></div>
        <div className="pad ev">
          {events.map((e, i) => <div key={i}><time>{timeAgo(e.created_at)}</time><span><b>{e.actor}</b> · {ACT[e.action] ?? e.action}{e.detail ? ` · ${e.detail}` : ""}</span></div>)}
        </div>
      </div>
    </>
  );
}
