import Link from "next/link";
import type { ListPost } from "@/lib/view";
import { fmtLocal } from "@/lib/schedule";
import { ChannelBadge, Empty, KindTag, RiskTag, StatusTag, timeAgo } from "@/components/ui";

export function PostList({ posts, empty }: { posts: ListPost[]; empty: string }) {
  if (!posts.length) return <Empty title={empty} />;
  return (
    <div className="plist">
      {posts.map((p) => {
        const blocks = p.findings.filter((f) => f.severity === "block").length;
        const reviews = p.findings.length - blocks;
        return (
          <Link key={p.id} href={`/posts/${p.id}`} className="prow">
            <div className="lead">
              <ChannelBadge channel={p.channel} />
              <StatusTag status={p.status} />
            </div>
            <div className="txt">
              {p.title ? <b>{p.title}</b> : null}
              <p>{p.body}</p>
              <div className="meta">
                <KindTag kind={p.kind} />
                <RiskTag risk={p.risk} />
                {blocks ? <span style={{ color: "var(--red)" }}>{blocks} 处必须改</span> : null}
                {reviews ? <span style={{ color: "var(--amber)" }}>{reviews} 处需人看</span> : null}
                <span>{p.author}</span>
              </div>
            </div>
            <div className="side-r">
              <span className="ref">#{p.id}</span>
              {p.published_at ? <span>{p.status === "simulated" ? "本应" : ""}发于 {fmtLocal(p.published_at)}</span>
                : p.scheduled_at ? <span title="北京时间">{fmtLocal(p.scheduled_at)} · {timeAgo(p.scheduled_at)}</span>
                : <span>{timeAgo(p.created_at)}</span>}
              {p.metrics?.impression_count != null ? <span>曝光 {p.metrics.impression_count} · 赞 {p.metrics.like_count ?? 0}</span> : null}
            </div>
          </Link>
        );
      })}
    </div>
  );
}
