import { NextResponse } from "next/server";
import "@/lib/agents";
import { CHANNELS, type ChannelKey } from "@/lib/channels";
import { cronAllowed } from "@/lib/cron";
import { q } from "@/lib/db";
import { notifyQuiet } from "@/lib/notify";
import { refreshMetrics, tick } from "@/lib/posts";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

/** Daily: publish anything due (fallback for Hobby plans), refresh X metrics, and remind the team what waits for review. */
export async function GET(req: Request) {
  const gate = cronAllowed(req);
  if (!gate.ok) return NextResponse.json({ error: gate.reason }, { status: 401 });
  const published = await tick();
  const metrics = await refreshMetrics().catch((e) => `error: ${(e as Error).message}`);
  const waiting = await q<{ id: number; channel: string; title: string; body: string; status: string }>(
    "select id, channel, title, left(body, 80) as body, status from gtm_posts where status in ('review', 'draft') order by created_at limit 12",
  );
  if (waiting.length)
    await notifyQuiet(
      `GTM：${waiting.length} 篇稿子等人处理`,
      waiting.map((p) => `- #${p.id} ${CHANNELS[p.channel as ChannelKey]?.label ?? p.channel}${p.status === "draft" ? "（需修改）" : ""}：${(p.title || p.body).replace(/\s+/g, " ").slice(0, 50)}`).join("\n"),
      "/queue",
    );
  return NextResponse.json({ published, metrics, waiting: waiting.length });
}
