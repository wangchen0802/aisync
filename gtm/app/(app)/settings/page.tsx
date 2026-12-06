import { headers } from "next/headers";
import { ensureToken } from "@/auth";
import { resetMyToken } from "@/lib/actions";
import { getSetting, q } from "@/lib/db";
import { loadPolicy } from "@/lib/posts";
import { requireUser } from "@/lib/session";
import { ActionButton, CopyButton } from "@/components/client";
import { AutopilotControl, BrandForm, PillarEdit, PillarForm, PolicyForm, WebhookForm } from "@/components/forms";
import { Icon } from "@/components/ui";

export const metadata = { title: "设置" };

export default async function Settings() {
  const me = await requireUser();
  const admin = me.role === "admin";
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "";
  const base = host ? `${h.get("x-forwarded-proto") ?? "https"}://${host}` : "";
  const [mode, cooloff, voice, positioning, notYet, ws, policy, feishu, slack, wecom, pillars, token] = await Promise.all([
    getSetting("autopilot", "dry_run"), getSetting("cooloff_minutes", "120"), getSetting("voice"), getSetting("positioning"), getSetting("not_yet"),
    getSetting("workspace_name", "SimReal"), loadPolicy(), getSetting("notify_feishu"), getSetting("notify_slack"), getSetting("notify_wecom"),
    q<{ key: string; label: string; audience: string; description: string; channels: string[] }>("select * from gtm_pillars where not archived order by sort"),
    ensureToken(me.id),
  ]);
  const mcp = `${base}/api/mcp/${token}`;
  return (
    <>
      <div className="ph"><div><h1>设置</h1><p>{admin ? "你是管理员。" : "大部分设置只有管理员能改。"}</p></div></div>

      <div className="box">
        <div className="box-h"><h2><Icon name="bolt" />自动驾驶</h2></div>
        <div className="pad stack">
          <AutopilotControl mode={mode} admin={admin} cooloff={Number(cooloff)} />
          <div className="note">
            自动发布只在这些条件全部满足时发生：类型是观点 / 进展 / 改写分发；数字都来自已批准的事实并带标签；不点名、不 @ 人、不提客户、价格、融资、合规；链接在白名单里；渠道是 API 渠道且你在「渠道」里打开了自动发布；配置了 API Key 时还要过 Claude 的二次复核。之后还有冷静期，发出前再查一遍。冷邮件、私信、回复永远人工。顶栏的「暂停发布」任何人都能按。
          </div>
        </div>
      </div>

      <div className="box">
        <div className="box-h"><h2><Icon name="link" />连接 Claude（不用 API Key 也能让 agent 干活）</h2></div>
        <div className="pad stack" style={{ gap: 8 }}>
          <p className="muted" style={{ margin: 0 }}>把这个地址加成 Claude.ai 的自定义连接器（设置 → 连接器 → 添加自定义连接器），或者在 Claude Code 里运行下面的命令。之后在 Claude 里说「看看 SimReal 的 GTM 上下文，写一篇发 X 和 LinkedIn 的」，稿子会直接进队列过审稿闸。这个地址带你的个人密钥，不要外传。</p>
          <div className="row"><code className="code" style={{ flex: 1, overflow: "auto" }}>{mcp}</code><CopyButton text={mcp} /></div>
          <div className="row"><code className="code" style={{ flex: 1, overflow: "auto" }}>{`claude mcp add --transport http simreal-gtm ${mcp}`}</code><CopyButton text={`claude mcp add --transport http simreal-gtm ${mcp}`} /></div>
          <div><ActionButton className="btn sm ghost danger" action={resetMyToken} confirm="重置后旧地址失效">重置密钥</ActionButton></div>
        </div>
      </div>

      <div className="box">
        <div className="box-h"><h2><Icon name="send" />通知</h2></div>
        <WebhookForm v={{ feishu, slack, wecom }} admin={admin} />
      </div>

      <div className="box" id="policy">
        <div className="box-h"><h2><Icon name="shield" />审稿规则</h2></div>
        {admin ? <PolicyForm policy={policy as unknown as Record<string, string[]>} /> : <div className="pad muted">只有管理员能改。</div>}
      </div>

      <div className="box">
        <div className="box-h"><h2><Icon name="layers" />内容支柱</h2></div>
        {pillars.map((p) => (
          <div key={p.key} className="pad row" style={{ borderTop: "1px solid var(--line)", alignItems: "flex-start" }}>
            <div className="grow" style={{ minWidth: 0 }}>
              <b style={{ fontWeight: 600 }}>{p.label}</b> <span className="ref">{p.key}</span>
              <div className="muted" style={{ fontSize: 12.5 }}>读者：{p.audience}</div>
              <div style={{ fontSize: 12.5, color: "var(--ink-2)" }}>{p.description}</div>
            </div>
            {admin ? <PillarEdit p={p} /> : null}
          </div>
        ))}
        {admin ? <details className="pad" style={{ borderTop: "1px solid var(--line)" }}><summary className="link">新增支柱</summary><div style={{ marginTop: 10 }}><PillarForm /></div></details> : null}
      </div>

      <div className="box">
        <div className="box-h"><h2><Icon name="pen" />品牌</h2></div>
        {admin ? <BrandForm v={{ voice, positioning, not_yet: notYet, cooloff_minutes: Number(cooloff), workspace_name: ws }} /> : <div className="pad muted">只有管理员能改。</div>}
      </div>
    </>
  );
}
