import { NextResponse } from "next/server";
import { aiEnabled, ideaBrief, planIdeas, writeDrafts } from "@/lib/agents";
import { isChannel, type ChannelKey } from "@/lib/channels";
import { cronAllowed } from "@/lib/cron";
import { getSetting, q } from "@/lib/db";
import { sendWeeklyReport } from "@/lib/report";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * Monday: the weekly report, then (if an API key is set and 设置 → 每周自动选题 is on) the planner proposes ideas and
 * the writer drafts the top few. Every draft goes through the review gate like any other.
 */
export async function GET(req: Request) {
  const gate = cronAllowed(req);
  if (!gate.ok) return NextResponse.json({ error: gate.reason }, { status: 401 });
  const out: Record<string, unknown> = {};
  out.report = await sendWeeklyReport().then((c) => c.length).catch((e) => `error: ${(e as Error).message}`);
  if (aiEnabled() && (await getSetting("weekly_plan", "1")) === "1") {
    try {
      const ids = await planIdeas({ count: 6, trigger: "cron" });
      const n = Math.max(0, Math.min(6, Number(await getSetting("weekly_drafts", "3")) || 0));
      const ideas = await q<{ id: number; title: string; angle: string; pillar: string; kind: string; why: string; refs: string; channels: string[] }>(
        "select * from gtm_ideas where id = any($1) order by id limit $2",
        [ids, n],
      );
      let drafted = 0;
      for (const i of ideas) {
        const cs = i.channels.filter(isChannel) as ChannelKey[];
        drafted += (await writeDrafts(ideaBrief(i), cs.length ? cs : ["x"], { ideaId: i.id, trigger: "cron" })).length;
      }
      out.ideas = ids.length;
      out.drafted = drafted;
    } catch (e) {
      out.error = (e as Error).message;
    }
  }
  return NextResponse.json(out);
}
