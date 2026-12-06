import "server-only";
import { CHANNELS, STATUS, type ChannelKey } from "@/lib/channels";
import { q } from "@/lib/db";
import { notify } from "@/lib/notify";

type Row = { id: number; channel: string; title: string; body: string; status: string; external_url: string | null; metrics: Record<string, number> };

export async function weeklyReport(days = 7) {
  const [byStatus, published, waiting] = await Promise.all([
    q<{ status: string; n: number }>("select status, count(*)::int as n from gtm_posts where updated_at > now() - make_interval(days => $1) group by status", [days]),
    q<Row>("select id, channel, title, left(body, 120) as body, status, external_url, metrics from gtm_posts where status in ('published', 'simulated') and published_at > now() - make_interval(days => $1) order by published_at", [days]),
    q<{ n: number }>("select count(*)::int as n from gtm_posts where status = 'review'"),
  ]);
  const score = (r: Row) => (r.metrics?.impression_count ?? 0) + 20 * ((r.metrics?.like_count ?? 0) + (r.metrics?.retweet_count ?? 0) + (r.metrics?.reply_count ?? 0));
  const top = [...published].filter((r) => r.status === "published").sort((a, b) => score(b) - score(a)).slice(0, 5);
  const per = new Map<string, number>();
  for (const r of published.filter((x) => x.status === "published")) per.set(r.channel, (per.get(r.channel) ?? 0) + 1);
  const md = [
    `**最近 ${days} 天**：已发布 ${published.filter((r) => r.status === "published").length} 篇，演练 ${published.filter((r) => r.status === "simulated").length} 篇，待审 ${waiting[0]?.n ?? 0} 篇。`,
    per.size ? `按渠道：${[...per].map(([k, n]) => `${CHANNELS[k as ChannelKey]?.label ?? k} ${n}`).join("、")}` : "",
    byStatus.length ? `状态变化：${byStatus.map((s) => `${STATUS[s.status]?.label ?? s.status} ${s.n}`).join("、")}` : "",
    top.length ? `\n**表现最好的**\n${top.map((r) => `- ${CHANNELS[r.channel as ChannelKey]?.label} #${r.id}：${(r.title || r.body).replace(/\s+/g, " ").slice(0, 60)}${r.metrics?.impression_count != null ? `（曝光 ${r.metrics.impression_count}，赞 ${r.metrics.like_count ?? 0}）` : ""}`).join("\n")}` : "",
  ].filter(Boolean).join("\n");
  return md;
}

export async function sendWeeklyReport() {
  const md = await weeklyReport(7);
  return notify("GTM 周报", md, "/");
}
