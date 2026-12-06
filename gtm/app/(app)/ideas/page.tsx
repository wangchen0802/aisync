import { aiEnabled } from "@/lib/agents";
import { CHANNELS, KINDS, type ChannelKey } from "@/lib/channels";
import { q } from "@/lib/db";
import { radarAvailable, radarSignals } from "@/lib/radar";
import { IdeaActions, MaterialDone, MaterialForm, OutreachButton, PlannerBar } from "@/components/forms";
import { Empty, Icon, KindTag, timeAgo } from "@/components/ui";

export const metadata = { title: "选题" };

export default async function Ideas() {
  const ai = aiEnabled();
  const [ideas, materials, pillars, radar] = await Promise.all([
    q<{ id: number; title: string; angle: string; pillar: string; kind: string; channels: string[]; why: string; refs: string; engine: string; created_at: string }>(
      "select * from gtm_ideas where status = 'new' order by created_at desc limit 60",
    ),
    q<{ id: number; kind: string; title: string; body: string; url: string; created_at: string }>("select * from gtm_materials where not used order by created_at desc limit 30"),
    q<{ key: string; label: string }>("select key, label from gtm_pillars"),
    radarAvailable(),
  ]);
  const demand = radar ? await radarSignals({ days: 14, intent: "demand", limit: 8, minRelevance: 45 }) : [];
  const pl = Object.fromEntries(pillars.map((p) => [p.key, p.label]));
  return (
    <>
      <div className="ph">
        <div>
          <h1>选题</h1>
          <p>选题 agent 读素材、事实库、内容支柱和需求雷达的信号，每周出一批选题（周一自动跑）。选中的一键写成各渠道的稿子。</p>
        </div>
        <PlannerBar ai={ai} />
      </div>
      <div className="grid2">
        <div className="box">
          <div className="box-h"><h2><Icon name="bulb" />选题池</h2><span className="c">{ideas.length}</span></div>
          {ideas.length ? (
            <div className="plist">
              {ideas.map((i) => (
                <div key={i.id} className="pad stack" style={{ gap: 6, borderTop: "1px solid var(--line)" }}>
                  <div className="row"><b style={{ fontWeight: 600 }}>{i.title}</b></div>
                  <div className="meta">
                    <KindTag kind={i.kind} />
                    {i.pillar ? <span className="tp">{pl[i.pillar] ?? i.pillar}</span> : null}
                    {i.channels.map((c) => <span key={c} className="tp">{CHANNELS[c as ChannelKey]?.label ?? c}</span>)}
                    <span>{i.engine === "ai" ? "agent" : i.engine} · {timeAgo(i.created_at)}</span>
                  </div>
                  {i.angle ? <div style={{ color: "var(--ink-2)" }}>{i.angle}</div> : null}
                  {i.why ? <div className="muted" style={{ fontSize: 12.5 }}>为什么现在：{i.why}{i.refs ? ` · 依据 ${i.refs}` : ""}</div> : null}
                  <IdeaActions id={i.id} ai={ai} />
                </div>
              ))}
            </div>
          ) : <Empty title="选题池是空的">{ai ? "点右上角让 agent 出本周选题。" : "复制选题提示词到你的 Claude，再把结果粘贴回来。"}</Empty>}
        </div>
        <div className="stack">
          <div className="box">
            <div className="box-h"><h2><Icon name="note" />素材</h2><span className="c">{materials.length}</span></div>
            <MaterialForm />
            {materials.map((m) => (
              <div key={m.id} className="pad row" style={{ borderTop: "1px solid var(--line)", alignItems: "flex-start" }}>
                <div className="grow" style={{ minWidth: 0 }}>
                  <div className="row"><span className="ref">M{m.id}</span><b style={{ fontWeight: 500 }}>{m.title || m.body.slice(0, 40)}</b></div>
                  {m.title && m.body ? <div className="muted" style={{ fontSize: 12.5, whiteSpace: "pre-wrap" }}>{m.body.slice(0, 280)}</div> : null}
                  {m.url ? <a className="link" href={m.url} target="_blank" rel="noreferrer">{m.url.slice(0, 60)}</a> : null}
                </div>
                <MaterialDone id={m.id} />
              </div>
            ))}
          </div>
          <div className="box">
            <div className="box-h"><h2><Icon name="send" />雷达上的明确需求</h2></div>
            {!radar ? <div className="pad muted">没有接上需求雷达。和雷达用同一个 DATABASE_URL，这里会列出最近有人公开说「在找」的信号，一键写外联邮件。</div>
              : demand.length ? demand.map((s) => (
                <div key={s.id} className="pad stack" style={{ gap: 4, borderTop: "1px solid var(--line)" }}>
                  <div className="row"><span className="ref">#{s.id}</span><b style={{ fontWeight: 500 }}>{s.org || s.channel}</b><span className="muted" style={{ fontSize: 12 }}>相关度 {s.relevance} · {timeAgo(s.at)}</span></div>
                  <div>{s.title}</div>
                  {s.summary ? <div className="muted" style={{ fontSize: 12.5 }}>{s.summary}</div> : null}
                  <div className="row">{s.url ? <a className="link" href={s.url} target="_blank" rel="noreferrer">原文</a> : null}<OutreachButton signalId={s.id} ai={ai} /></div>
                </div>
              )) : <div className="pad muted">最近 14 天没有高相关的明确需求。</div>}
          </div>
          <div className="note">类型说明：{Object.values(KINDS).map((k) => `${k.label}${k.lowRisk ? "（可自动）" : ""}`).join("、")}</div>
        </div>
      </div>
    </>
  );
}
