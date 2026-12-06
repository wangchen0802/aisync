import "server-only";
import { one, q } from "@/lib/db";

/*
 * Demand Radar (../radar) keeps its signals in rd_signals. When both apps share a database, the planner uses recent
 * high-relevance signals as hooks and the outreach agent drafts emails from explicit demand. Read-only.
 */

export type RadarSignal = {
  id: number; channel: string; intent: string; title: string; summary: string; body: string; org: string; url: string | null;
  relevance: number; buyers: string[]; topics: string[]; at: string;
};

export async function radarAvailable(): Promise<boolean> {
  const r = await one<{ ok: boolean }>("select to_regclass('public.rd_signals') is not null as ok").catch(() => null);
  return Boolean(r?.ok);
}

export async function radarSignals(opts: { days?: number; limit?: number; intent?: string; minRelevance?: number } = {}): Promise<RadarSignal[]> {
  if (!(await radarAvailable())) return [];
  return q<RadarSignal>(
    `select id, channel, intent, title, summary, left(body, 800) as body, org, url, relevance, buyers, topics,
            coalesce(published_at, first_seen_at) as at
     from rd_signals
     where not dismissed and relevance >= $1 and coalesce(published_at, first_seen_at) > now() - make_interval(days => $2)
       and ($3 = '' or intent = $3)
     order by relevance desc, coalesce(published_at, first_seen_at) desc limit $4`,
    [opts.minRelevance ?? 50, opts.days ?? 7, opts.intent ?? "", opts.limit ?? 15],
  );
}

export async function radarSignal(id: number): Promise<RadarSignal | null> {
  if (!(await radarAvailable())) return null;
  return one<RadarSignal>(
    `select id, channel, intent, title, summary, left(body, 2000) as body, org, url, relevance, buyers, topics,
            coalesce(published_at, first_seen_at) as at from rd_signals where id = $1`,
    [id],
  );
}
