import { createHmac, randomBytes } from "node:crypto";

export const pct = (s: string) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase());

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

