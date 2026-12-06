import Link from "next/link";
import { headers } from "next/headers";
import { logout } from "@/lib/actions";
import { getSetting, q, setSetting } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { NavLink, Toaster } from "@/components/client";
import { PauseButton } from "@/components/forms";
import { Icon, LogoMark } from "@/components/ui";

export const dynamic = "force-dynamic";
// Agents run as server actions on these pages.
export const maxDuration = 300;

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const me = await requireUser();
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  const base = host ? `${proto}://${host}` : "";
  const [[c], ws, saved, autopilot, paused] = await Promise.all([
    q<{ review: number; draft: number; auto: number; ideas: number; facts: number }>(
      `select
         (select count(*)::int from gtm_posts where status = 'review') as review,
         (select count(*)::int from gtm_posts where status = 'draft') as draft,
         (select count(*)::int from gtm_posts where status = 'auto') as auto,
         (select count(*)::int from gtm_ideas where status = 'new') as ideas,
         (select count(*)::int from gtm_facts where not approved and not archived) as facts`,
    ),
    getSetting("workspace_name", "SimReal"),
    getSetting("base_url", ""),
    getSetting("autopilot", "dry_run"),
    getSetting("paused", "0"),
  ]);
  if (base && !base.includes("localhost") && saved !== base) await setSetting("base_url", base);
  const mode = paused === "1" ? "已暂停" : ({ on: "自动驾驶", dry_run: "演练模式", off: "全人工" } as Record<string, string>)[autopilot] ?? autopilot;

  return (
    <div className="shell">
      <aside className="side">
        <Link href="/" className="ws">
          <LogoMark />
          <div><b>GTM 控制台</b><small>{ws} · {mode}</small></div>
        </Link>
        <nav className="nav main" aria-label="主导航">
          <h6>今天</h6>
          <NavLink href="/" icon="home" label="总览" />
          <NavLink href="/queue" icon="feed" label="队列" count={c.review + c.draft} hot />
          <h6>Agent</h6>
          <NavLink href="/ideas" icon="bulb" label="选题" count={c.ideas} />
          <NavLink href="/studio" icon="pen" label="写稿" />
          <h6>规矩</h6>
          <NavLink href="/facts" icon="shield" label="事实库" count={c.facts} />
          <NavLink href="/channels" icon="plug" label="渠道" />
          <NavLink href="/settings" icon="gear" label="设置" />
        </nav>
        <div className="me">
          <span className="av" style={{ background: "#3e63dd" }}>{(me.name || me.email).slice(0, 1).toUpperCase()}</span>
          <div className="who"><b>{me.name}</b><small>{me.role === "admin" ? "管理员" : "成员"} · {me.email}</small></div>
          <form action={logout}><button className="btn ghost icon" title="退出登录" aria-label="退出登录"><Icon name="out" /></button></form>
        </div>
      </aside>
      <div className="main">
        <header className="top">
          <span className="crumb"><b>{ws}</b> · Agent 原生 GTM</span>
          <span className="grow" />
          {c.auto ? <Link className="btn ghost" href="/queue?tab=auto"><Icon name="cal" />冷静期 {c.auto}</Link> : null}
          <PauseButton paused={paused === "1"} admin={me.role === "admin"} />
          <Link className="btn pri" href="/studio"><Icon name="plus" />写稿</Link>
        </header>
        <main className="content">{children}</main>
      </div>
      <Toaster />
    </div>
  );
}
