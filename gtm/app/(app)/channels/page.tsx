import { CHANNELS, type ChannelKey } from "@/lib/channels";
import { q } from "@/lib/db";
import { apiReady } from "@/lib/publish";
import { requireUser } from "@/lib/session";
import { ChannelForm } from "@/components/forms";
import { ChannelBadge } from "@/components/ui";

export const metadata = { title: "渠道" };

const SETUP: Partial<Record<ChannelKey, string>> = {
  x: "环境变量 X_API_KEY、X_API_SECRET、X_ACCESS_TOKEN、X_ACCESS_SECRET（developer.x.com，App 权限 Read and write，改权限后重新生成 Access Token）。拉数据可加 X_BEARER_TOKEN。",
  linkedin: "环境变量 LINKEDIN_ACCESS_TOKEN、LINKEDIN_AUTHOR_URN（urn:li:organization:… 或 urn:li:person:…）。公司主页要申请 Community Management API。token 60 天过期。",
  xhs: "没有开放发帖 API。agent 写好、到点在群里提醒，人去发，发完把链接贴回来。",
  wechat: "第一版人工发。已认证的号以后可以推到草稿箱（需要固定出口 IP 白名单）。",
  jike: "没有开放发帖 API，人工发。",
  newsletter: "人工发：复制 Markdown 到你们的 newsletter 工具。",
  email: "永远人工发送。发之前核实收件人和地址，推测出来的邮箱不发。",
};

export default async function Channels() {
  const me = await requireUser();
  const rows = await q<{ key: string; enabled: boolean; autopost: boolean; daily_cap: number; min_gap_minutes: number; tz: string; slots: string[]; handle: string; notes: string }>("select * from gtm_channels");
  const by = Object.fromEntries(rows.map((r) => [r.key, r]));
  return (
    <>
      <div className="ph">
        <div>
          <h1>渠道</h1>
          <p>英文渠道（X、LinkedIn、Newsletter、冷邮件）面向 lab 和企业；中文渠道（小红书、公众号、即刻）面向国内专家和供应商。只有 API 渠道能自动发，而且要你在这里打开。</p>
        </div>
      </div>
      {(Object.keys(CHANNELS) as ChannelKey[]).map((k) => by[k] ? (
        <div key={k} className="box">
          <div className="box-h">
            <h2><ChannelBadge channel={k} /></h2>
            <span className="muted" style={{ fontSize: 12 }}>{CHANNELS[k].publish === "api" ? (apiReady(k) ? "API 已配置" : "API 未配置") : "人工发布"}</span>
          </div>
          <div className="pad muted" style={{ fontSize: 12.5, paddingBottom: 0 }}>读者：{CHANNELS[k].audience}。{SETUP[k]}</div>
          <ChannelForm ch={by[k]} admin={me.role === "admin"} apiReady={apiReady(k)} />
          <details className="pad" style={{ paddingTop: 0 }}>
            <summary className="muted" style={{ fontSize: 12, cursor: "pointer" }}>写法（agent 照这个写）</summary>
            <p style={{ fontSize: 12.5, color: "var(--ink-2)" }}>{CHANNELS[k].playbook}</p>
          </details>
        </div>
      ) : null)}
    </>
  );
}
