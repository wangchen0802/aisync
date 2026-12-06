import Link from "next/link";
import { aiEnabled } from "@/lib/agents";
import { CHANNELS, CHANNEL_KEYS } from "@/lib/channels";
import { getSetting, q } from "@/lib/db";
import { apiReady } from "@/lib/publish";
import { radarAvailable } from "@/lib/radar";
import { listPosts } from "@/lib/view";
import { PostList } from "@/components/postlist";
import { Icon, timeAgo } from "@/components/ui";

export default async function Home() {
  const [autopilot, paused, cooloff, [c], upcoming, runs, radar, hooks, chans] = await Promise.all([
    getSetting("autopilot", "dry_run"),
    getSetting("paused", "0"),
    getSetting("cooloff_minutes", "120"),
    q<{ review: number; draft: number; auto: number; approved: number; week: number; sim: number; facts: number; approved_facts: number; confidential: number }>(
      `select
        (select count(*)::int from gtm_posts where status = 'review') as review,
        (select count(*)::int from gtm_posts where status = 'draft') as draft,
        (select count(*)::int from gtm_posts where status = 'auto') as auto,
        (select count(*)::int from gtm_posts where status = 'approved') as approved,
        (select count(*)::int from gtm_posts where status = 'published' and published_at > now() - interval '7 days') as week,
        (select count(*)::int from gtm_posts where status = 'simulated' and published_at > now() - interval '7 days') as sim,
        (select count(*)::int from gtm_facts where not archived) as facts,
        (select count(*)::int from gtm_facts where approved and not archived) as approved_facts,
        (select coalesce(json_array_length((value::json)->'confidential'), 0) from gtm_settings where key = 'policy') as confidential`,
    ),
    listPosts(["auto", "approved"], "scheduled_at asc nulls last", 8),
    q<{ agent: string; trigger: string; started_at: string; summary: string; error: string | null }>("select agent, trigger, started_at, summary, error from gtm_runs order by started_at desc limit 6"),
    radarAvailable(),
    q<{ n: number }>("select count(*)::int as n from gtm_settings where key like 'notify_%' and value <> ''"),
    q<{ key: string; autopost: boolean }>("select key, autopost from gtm_channels where enabled"),
  ]);
  const ai = aiEnabled();
  const lark = (hooks[0]?.n ?? 0) > 0 || Boolean(process.env.LARK_WEBHOOK_URL || process.env.SLACK_WEBHOOK_URL);
  const dot = paused === "1" ? "paused" : autopilot === "on" ? "on" : autopilot === "dry_run" ? "dry" : "off";
  const autoCh = chans.filter((x) => x.autopost && apiReady(x.key)).map((x) => CHANNELS[x.key as keyof typeof CHANNELS]?.label);
  const setup: [boolean, React.ReactNode][] = [
    [apiReady("x"), <>X 的 API 密钥（X_API_KEY 等四个）</>],
    [apiReady("linkedin"), <>LinkedIn 的 token 和作者 URN</>],
    [lark, <>Lark / Slack 通知（<Link className="link" href="/settings">设置</Link>）</>],
    [c.approved_facts > 0, <>批准事实库里至少一条事实（{c.approved_facts}/{c.facts}，<Link className="link" href="/facts">去批准</Link>）</>],
    [c.confidential > 0, <>填保密名单（<Link className="link" href="/settings#policy">设置 → 审稿规则</Link>）</>],
    [Boolean(process.env.CRON_SECRET), <>CRON_SECRET，并每 15 分钟调用一次 /api/cron/tick</>],
    [ai, <>ANTHROPIC_API_KEY（可选：没有就用自己的 Claude 写，见 设置 → 连接 Claude）</>],
    [radar, <>和需求雷达共用数据库（可选：选题和外联用雷达的信号）</>],
  ];

  return (
    <>
      <div className="ph">
        <div>
          <h1>总览</h1>
          <p>Agent 负责选题、写稿和排期。审稿闸拦下有问题的，低风险的过冷静期自动发，其余的等你批准。</p>
        </div>
      </div>

      <div className="box pilot">
        <span className={`dot ${dot}`} />
        <div className="grow">
          <b>{paused === "1" ? "所有发布已暂停" : autopilot === "on" ? "自动驾驶开着" : autopilot === "dry_run" ? "演练模式" : "全人工模式"}</b>
          <div className="muted" style={{ fontSize: 12.5 }}>
            {paused === "1" ? "到点的稿子不会发出，恢复需要管理员。"
              : autopilot === "off" ? "所有稿子都等人批准。"
              : `低风险稿子冷静期 ${cooloff} 分钟，${autopilot === "on" ? "之后自动发出" : "之后只记录「本应发出」"}。允许自动发的渠道：${autoCh.length ? autoCh.join("、") : "还没有（渠道页里打开）"}。`}
          </div>
        </div>
        <Link className="btn sm" href="/settings">调整</Link>
      </div>

      <div className="stats4">
        <Link href="/queue" className="box stat"><small>待审</small><b>{c.review}</b></Link>
        <Link href="/queue?tab=draft" className="box stat"><small>需修改</small><b>{c.draft}</b></Link>
        <Link href="/queue?tab=scheduled" className="box stat"><small>冷静期 / 已排期</small><b>{c.auto + c.approved}</b></Link>
        <Link href="/queue?tab=published" className="box stat"><small>7 天已发布{c.sim ? ` · 演练 ${c.sim}` : ""}</small><b>{c.week}</b></Link>
      </div>

      <div className="grid2">
        <div className="box">
          <div className="box-h"><h2><Icon name="cal" />接下来要发的</h2><Link className="link" href="/queue?tab=scheduled">全部</Link></div>
          <PostList posts={upcoming} empty="还没有排期的稿子" />
        </div>
        <div className="stack">
          <div className="box">
            <div className="box-h"><h2><Icon name="check" />上线清单</h2></div>
            <ul className="pad checklist">
              {setup.map(([ok, t], i) => <li key={i}><span className={ok ? "okc" : "noc"}><Icon name={ok ? "check" : "x"} className="i sm" /></span><span>{t}</span></li>)}
            </ul>
          </div>
          <div className="box">
            <div className="box-h"><h2><Icon name="bolt" />Agent 最近在做什么</h2></div>
            <div className="pad ev">
              {runs.length ? runs.map((r, i) => (
                <div key={i}><time>{timeAgo(r.started_at)}</time><span><b>{({ planner: "选题", writer: "写稿" } as Record<string, string>)[r.agent] ?? r.agent}</b> · {r.trigger} · {r.error ? <span style={{ color: "var(--red)" }}>{r.error}</span> : r.summary || "进行中"}</span></div>
              )) : <span className="muted">还没有运行记录。去 <Link className="link" href="/ideas">选题</Link> 让 agent 出本周选题。</span>}
            </div>
          </div>
          <div className="box">
            <div className="box-h"><h2><Icon name="plug" />渠道</h2><Link className="link" href="/channels">配置</Link></div>
            <div className="pad row">
              {CHANNEL_KEYS.map((k) => (
                <span key={k} className="tp">{CHANNELS[k].label} · {CHANNELS[k].publish === "api" ? (apiReady(k) ? "API 已连" : "API 未配") : "人工发"}</span>
              ))}
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
