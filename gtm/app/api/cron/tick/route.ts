import { NextResponse } from "next/server";
import "@/lib/agents";
import { cronAllowed } from "@/lib/cron";
import { tick } from "@/lib/posts";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

/**
 * Publishes what is due. Call it every 10–15 minutes: Vercel cron on Pro, or any external scheduler with ?key=CRON_SECRET
 * (cron-job.org, a GitHub Actions schedule). Vercel Hobby only allows daily crons, so posts would wait until the next run.
 */
export async function GET(req: Request) {
  const gate = cronAllowed(req);
  if (!gate.ok) return NextResponse.json({ error: gate.reason }, { status: 401 });
  return NextResponse.json(await tick());
}
