import { q } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { FactActions, FactForm } from "@/components/forms";
import { Empty, Icon } from "@/components/ui";

export const metadata = { title: "事实库" };

export default async function Facts() {
  const me = await requireUser();
  const [facts, usage] = await Promise.all([
    q<{ id: number; text: string; label: string; must_say: string; source: string; approved: boolean; updated_at: string }>("select * from gtm_facts where not archived order by approved, id"),
    q<{ n: number }>("select count(*)::int as n from gtm_posts where status = 'published'"),
  ]);
  const admin = me.role === "admin";
  return (
    <>
      <div className="ph">
        <div>
          <h1>事实库</h1>
          <p>对外内容里的每个数字都必须来自这里批准过的一条，并带上它的标签（合成数据、同行数据……）。没批准的数字一律转人工。这是「只写我们量过的数」的执行方式。</p>
        </div>
      </div>
      <div className="note">起始的 9 条来自 simr-internal 的首页和一页纸草稿（都标着「未发布」），所以默认没有批准。{admin ? "逐条确认可以公开再批准。" : "批准需要管理员。"} 已发布 {usage[0]?.n ?? 0} 篇。</div>
      <div className="box">
        <div className="box-h"><h2><Icon name="shield" />事实</h2><span className="c">{facts.filter((f) => f.approved).length}/{facts.length} 已批准</span></div>
        {facts.length ? facts.map((f) => (
          <div key={f.id} className="pad stack" style={{ gap: 6, borderTop: "1px solid var(--line)" }}>
            <div className="row" style={{ alignItems: "flex-start" }}>
              <span className="ref">F{f.id}</span>
              <span className={`tag ${f.approved ? "s-done" : "s-todo"}`}>{f.approved ? "已批准" : "未批准"}</span>
              <span className="grow" style={{ minWidth: 200 }}>{f.text}</span>
            </div>
            <div className="meta">
              {f.label ? <span>标签：<b>{f.label}</b></span> : null}
              {f.must_say ? <span>必须同时写出：<b>{f.must_say}</b></span> : null}
              {f.source ? <span>出处：{f.source}</span> : null}
              <span className="grow" />
              <FactActions fact={{ id: f.id, text: f.text, label: f.label, must_say: f.must_say, source: f.source }} approved={f.approved} admin={admin} />
            </div>
          </div>
        )) : <Empty title="事实库是空的" />}
      </div>
      <div className="box">
        <div className="box-h"><h2><Icon name="plus" />加一条</h2></div>
        <div className="pad"><FactForm /></div>
      </div>
    </>
  );
}
