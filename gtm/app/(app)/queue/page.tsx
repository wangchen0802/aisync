import Link from "next/link";
import { q } from "@/lib/db";
import { listPosts } from "@/lib/view";
import { PostList } from "@/components/postlist";

export const metadata = { title: "队列" };

const TABS: [string, string, string[], string][] = [
  ["review", "待审", ["review"], "没有等你批准的稿子"],
  ["draft", "需修改", ["draft", "failed"], "没有需要修改的稿子"],
  ["scheduled", "冷静期 / 已排期", ["auto", "approved"], "没有排期的稿子"],
  ["published", "已发布", ["published", "simulated"], "还没发过"],
  ["closed", "已拒绝", ["rejected", "canceled"], "没有"],
];

export default async function Queue({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const sp = await searchParams;
  const tab = TABS.find((t) => t[0] === (sp.tab === "auto" ? "scheduled" : sp.tab)) ?? TABS[0];
  const order = tab[0] === "scheduled" ? "scheduled_at asc nulls last" : tab[0] === "published" ? "published_at desc" : "updated_at desc";
  const [posts, counts] = await Promise.all([
    listPosts(tab[2], order, 150),
    q<{ status: string; n: number }>("select status, count(*)::int as n from gtm_posts group by status"),
  ]);
  const n = (ss: string[]) => counts.filter((c) => ss.includes(c.status)).reduce((a, c) => a + c.n, 0);
  return (
    <>
      <div className="ph">
        <div>
          <h1>队列</h1>
          <p>每篇都过了审稿闸。「需修改」有必须改的问题；「待审」等人批准；「冷静期」是低风险、到点会自动发的，可以随时取消。</p>
        </div>
      </div>
      <nav className="tabs2">
        {TABS.map(([k, l, ss]) => <Link key={k} href={`/queue?tab=${k}`} aria-current={tab[0] === k ? "page" : undefined}>{l}<span>{n(ss)}</span></Link>)}
      </nav>
      <div className="box"><PostList posts={posts} empty={tab[3]} /></div>
    </>
  );
}
