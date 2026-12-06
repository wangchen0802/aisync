import "server-only";
import { createHmac, randomBytes } from "node:crypto";
import { splitParts, type ChannelKey } from "@/lib/channels";

/* Which channels the server can publish to (never returns secret values). */
export function apiReady(channel: string): boolean {
  if (channel === "x") return Boolean(process.env.X_API_KEY && process.env.X_API_SECRET && process.env.X_ACCESS_TOKEN && process.env.X_ACCESS_SECRET);
  if (channel === "linkedin") return Boolean(process.env.LINKEDIN_ACCESS_TOKEN && process.env.LINKEDIN_AUTHOR_URN);
  return false;
}

export type Published = { id: string; url: string; ids: string[] };

/* ───────── X (OAuth 1.0a user context: the company account's own keys) ───────── */

const pct = (s: string) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase());

/** OAuth 1.0a header. JSON bodies are not part of the signature; query parameters are. */
export function oauth1Header(method: string, url: string, keys: { key: string; secret: string; token: string; tokenSecret: string }, nonce = randomBytes(16).toString("hex"), ts = Math.floor(Date.now() / 1000).toString()) {
  const u = new URL(url);
  const oauth: Record<string, string> = {
    oauth_consumer_key: keys.key,
    oauth_nonce: nonce,
    oauth_signature_method: "HMAC-SHA1",
    oauth_timestamp: ts,
    oauth_token: keys.token,
    oauth_version: "1.0",
  };
  const params: [string, string][] = [...Object.entries(oauth), ...[...u.searchParams.entries()]];
  const paramStr = params.map(([k, v]) => [pct(k), pct(v)]).sort((a, b) => (a[0] === b[0] ? a[1].localeCompare(b[1]) : a[0].localeCompare(b[0]))).map(([k, v]) => `${k}=${v}`).join("&");
  const base = [method.toUpperCase(), pct(`${u.origin}${u.pathname}`), pct(paramStr)].join("&");
  const sig = createHmac("sha1", `${pct(keys.secret)}&${pct(keys.tokenSecret)}`).update(base).digest("base64");
  return "OAuth " + Object.entries({ ...oauth, oauth_signature: sig }).map(([k, v]) => `${pct(k)}="${pct(v)}"`).join(", ");
}

const xKeys = () => ({ key: process.env.X_API_KEY!, secret: process.env.X_API_SECRET!, token: process.env.X_ACCESS_TOKEN!, tokenSecret: process.env.X_ACCESS_SECRET! });
const X_API = () => (process.env.X_API_BASE || "https://api.x.com").replace(/\/+$/, "");

async function xPost(text: string, replyTo?: string): Promise<string> {
  const url = `${X_API()}/2/tweets`;
  const res = await fetch(url, {
    method: "POST",
    headers: { authorization: oauth1Header("POST", url, xKeys()), "content-type": "application/json" },
    body: JSON.stringify(replyTo ? { text, reply: { in_reply_to_tweet_id: replyTo } } : { text }),
    signal: AbortSignal.timeout(15_000),
  });
  const data = (await res.json().catch(() => null)) as { data?: { id: string }; detail?: string; title?: string; errors?: { message: string }[] } | null;
  if (!res.ok || !data?.data?.id) throw new Error(`X ${res.status}：${data?.detail ?? data?.errors?.[0]?.message ?? data?.title ?? "发布失败"}`);
  return data.data.id;
}

async function publishX(body: string, handle: string): Promise<Published> {
  const parts = splitParts("x", body);
  const ids: string[] = [];
  for (const p of parts) ids.push(await xPost(p, ids[ids.length - 1]));
  const who = handle.replace(/^@/, "") || "i";
  return { id: ids[0], ids, url: `https://x.com/${who}/status/${ids[0]}` };
}

export async function xMetrics(ids: string[]): Promise<Record<string, Record<string, number>>> {
  if (!ids.length) return {};
  const url = `${X_API()}/2/tweets?ids=${ids.slice(0, 100).join(",")}&tweet.fields=public_metrics`;
  const headers: Record<string, string> = process.env.X_BEARER_TOKEN
    ? { authorization: `Bearer ${process.env.X_BEARER_TOKEN}` }
    : { authorization: oauth1Header("GET", url, xKeys()) };
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new Error(`X metrics ${res.status}`);
  const data = (await res.json()) as { data?: { id: string; public_metrics: Record<string, number> }[] };
  return Object.fromEntries((data.data ?? []).map((t) => [t.id, t.public_metrics]));
}

/* ───────── LinkedIn (Posts API, a member or organization token) ───────── */

/** LinkedIn's "little text" format treats these as markup; escape them so the post reads as written. */
export function linkedinEscape(s: string) {
  return s.replace(/[\\|{}@[\]()<>#*_~]/g, (c) => `\\${c}`);
}

async function publishLinkedIn(body: string): Promise<Published> {
  const res = await fetch("https://api.linkedin.com/rest/posts", {
    method: "POST",
    headers: {
      authorization: `Bearer ${process.env.LINKEDIN_ACCESS_TOKEN}`,
      "content-type": "application/json",
      "linkedin-version": process.env.LINKEDIN_VERSION || "202511",
      "x-restli-protocol-version": "2.0.0",
    },
    body: JSON.stringify({
      author: process.env.LINKEDIN_AUTHOR_URN,
      commentary: linkedinEscape(body.trim()),
      visibility: "PUBLIC",
      distribution: { feedDistribution: "MAIN_FEED", targetEntities: [], thirdPartyDistributionChannels: [] },
      lifecycleState: "PUBLISHED",
      isReshareDisabledByAuthor: false,
    }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) {
    const t = await res.text().catch(() => "");
    throw new Error(`LinkedIn ${res.status}：${t.slice(0, 200) || "发布失败"}`);
  }
  const id = res.headers.get("x-restli-id") ?? "";
  return { id, ids: [id], url: id ? `https://www.linkedin.com/feed/update/${id}/` : "" };
}

export async function publishTo(channel: ChannelKey, body: string, handle: string): Promise<Published> {
  if (!apiReady(channel)) throw new Error("这个渠道的 API 还没配置");
  if (channel === "x") return publishX(body, handle);
  if (channel === "linkedin") return publishLinkedIn(body);
  throw new Error("这个渠道只能人工发布");
}
