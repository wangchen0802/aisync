import "server-only";
import { brandContext, manualWriterPrompt, saveDrafts, saveIdeas, type DraftOut } from "@/lib/agents";
import { CHANNEL_KEYS, CHANNELS, KINDS, STATUS, isChannel, type ChannelKey } from "@/lib/channels";
import { q } from "@/lib/db";
import { radarSignals } from "@/lib/radar";
import type { SessionUser } from "@/lib/users";

// Minimal stateless MCP server (Streamable HTTP, JSON responses), same shape as Demand Radar's. It lets a person's own
// Claude (Claude.ai, Claude Code) act as the writer: read the brand context, then submit drafts. Drafts land in the
// queue and pass the same review gate; nothing here can publish.

export const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, POST, OPTIONS",
  "access-control-allow-headers": "authorization, content-type, mcp-protocol-version, mcp-session-id",
  "access-control-max-age": "86400",
};

export function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8", ...CORS } });
}

const TOOLS = [
  {
    name: "gtm_context",
    description: "SimReal 的品牌上下文：语气（STYLE）、定位、绝不能说的话、事实库（唯一允许出现的数字）、内容支柱、各渠道写法、最近发过的内容。写任何对外内容之前先调用。",
    inputSchema: { type: "object", properties: { channels: { type: "array", items: { type: "string", enum: CHANNEL_KEYS }, description: "只看这些渠道的写法，默认全部" } } },
  },
  {
    name: "writing_brief",
    description: "给一个想法，返回完整的写稿指令（含上下文和硬规矩）。照着写，然后用 submit_drafts 提交。",
    inputSchema: { type: "object", properties: { idea: { type: "string" }, channels: { type: "array", items: { type: "string", enum: CHANNEL_KEYS } } }, required: ["idea", "channels"] },
  },
  {
    name: "submit_drafts",
    description: "把写好的稿子交进 GTM 队列。每篇都会过审稿闸：有问题的退回需修改，其余进待审；只有低风险且渠道允许的才会进冷静期自动排期。这个工具不会直接发布任何东西。",
    inputSchema: {
      type: "object",
      properties: {
        drafts: {
          type: "array",
          items: {
            type: "object",
            properties: {
              channel: { type: "string", enum: CHANNEL_KEYS },
              kind: { type: "string", enum: Object.keys(KINDS) },
              title: { type: "string", description: "有标题的渠道才填（小红书、公众号、Newsletter、冷邮件主题）" },
              body: { type: "string", description: "正文。X 串推用单独一行 --- 分隔" },
              note: { type: "string", description: "给审稿人的一句话" },
            },
            required: ["channel", "kind", "body"],
          },
        },
      },
      required: ["drafts"],
    },
  },
  {
    name: "add_ideas",
    description: "把选题放进选题池（之后可以在控制台一键写稿）。",
    inputSchema: {
      type: "object",
      properties: {
        ideas: {
          type: "array",
          items: {
            type: "object",
            properties: {
              title: { type: "string" }, angle: { type: "string" }, pillar: { type: "string" }, kind: { type: "string", enum: Object.keys(KINDS) },
              channels: { type: "array", items: { type: "string", enum: CHANNEL_KEYS } }, why: { type: "string" }, refs: { type: "string" },
            },
            required: ["title", "channels"],
          },
        },
      },
      required: ["ideas"],
    },
  },
  {
    name: "add_material",
    description: "收录素材：产品进展、实测结果、活动、想法、链接。选题 agent 会用到。",
    inputSchema: { type: "object", properties: { title: { type: "string" }, body: { type: "string" }, url: { type: "string" }, kind: { type: "string", enum: ["update", "result", "event", "note", "link"] } }, required: ["body"] },
  },
  {
    name: "queue",
    description: "看队列：待审、冷静期、已排期、最近发布，带审稿闸的发现。",
    inputSchema: { type: "object", properties: { status: { type: "string", enum: Object.keys(STATUS) } } },
  },
  {
    name: "market_signals",
    description: "需求雷达最近的高相关信号（实验室和数据商在招什么、要什么），可以当选题和外联的由头。",
    inputSchema: { type: "object", properties: { days: { type: "number" }, intent: { type: "string", description: "demand / hiring / news …" } } },
  },
];

async function callTool(me: SessionUser, name: string, a: Record<string, unknown>): Promise<string> {
  const chans = (v: unknown) => (Array.isArray(v) ? v.map(String).filter(isChannel) : []) as ChannelKey[];
  switch (name) {
    case "gtm_context":
      return brandContext({ channels: chans(a.channels) });
    case "writing_brief": {
      const cs = chans(a.channels);
      if (!cs.length) throw new Error("至少一个渠道");
      return manualWriterPrompt(String(a.idea ?? ""), cs);
    }
    case "submit_drafts": {
      const raw = Array.isArray(a.drafts) ? (a.drafts as Record<string, unknown>[]) : [];
      const drafts: DraftOut[] = raw.map((d) => ({
        channel: String(d.channel) as ChannelKey, kind: String(d.kind ?? "insight"), title: String(d.title ?? ""), body: String(d.body ?? ""), facts_used: [], note: String(d.note ?? ""),
      })).filter((d) => isChannel(d.channel) && d.body.trim());
      if (!drafts.length) throw new Error("没有可用的稿子");
      const posts = await saveDrafts(drafts, { author: `${me.name}（Claude）`, userId: me.id });
      return posts.map((p) => {
        const f = p.findings.map((x) => `  - [${x.severity === "block" ? "必须改" : "需人看"}] ${x.message}${x.excerpt ? `：${x.excerpt}` : ""}`).join("\n");
        return `#${p.id} ${CHANNELS[p.channel as ChannelKey].label} → ${STATUS[p.status]?.label ?? p.status}${p.reasons.length ? `（${p.reasons.join("；")}）` : ""}${f ? `\n${f}` : ""}`;
      }).join("\n") + "\n\n需修改的稿子可以改完再提交一次。";
    }
    case "add_ideas": {
      const raw = Array.isArray(a.ideas) ? (a.ideas as Record<string, unknown>[]) : [];
      const ids = await saveIdeas(raw.map((i) => ({
        title: String(i.title ?? ""), angle: String(i.angle ?? ""), pillar: String(i.pillar ?? ""), kind: String(i.kind ?? "insight"),
        channels: chans(i.channels), why: String(i.why ?? ""), refs: String(i.refs ?? ""),
      })).filter((i) => i.title), "claude", me.id);
      return `已加入 ${ids.length} 个选题：${ids.map((x) => `#${x}`).join(" ")}`;
    }
    case "add_material": {
      await q("insert into gtm_materials (kind, title, body, url, created_by) values ($1, $2, $3, $4, $5)", [String(a.kind ?? "note"), String(a.title ?? ""), String(a.body ?? ""), String(a.url ?? ""), me.id]);
      return "已收录";
    }
    case "queue": {
      const st = a.status && STATUS[String(a.status)] ? [String(a.status)] : ["draft", "review", "auto", "approved"];
      const rows = await q<{ id: number; channel: string; kind: string; status: string; title: string; body: string; scheduled_at: string | null; findings: { message: string }[] }>(
        "select id, channel, kind, status, title, left(body, 200) as body, scheduled_at, findings from gtm_posts where status = any($1) order by updated_at desc limit 40",
        [st],
      );
      if (!rows.length) return "队列是空的。";
      return rows.map((r) => `#${r.id} [${STATUS[r.status]?.label}] ${CHANNELS[r.channel as ChannelKey]?.label} · ${KINDS[r.kind]?.label ?? r.kind}${r.scheduled_at ? ` · ${r.scheduled_at.slice(0, 16)}Z` : ""}\n${r.title ? r.title + " — " : ""}${r.body.replace(/\s+/g, " ")}${r.findings.length ? `\n  问题：${r.findings.map((f) => f.message).join("；")}` : ""}`).join("\n\n");
    }
    case "market_signals": {
      const rows = await radarSignals({ days: Number(a.days) || 7, intent: a.intent ? String(a.intent) : "", limit: 25, minRelevance: 45 });
      if (!rows.length) return "没有信号（需求雷达没接上，或者最近没有高相关信号）。";
      return rows.map((s) => `[#${s.id}] ${s.intent} · ${s.org || s.channel} · 相关度 ${s.relevance}\n${s.title}${s.summary ? `\n${s.summary}` : ""}${s.url ? `\n${s.url}` : ""}`).join("\n\n");
    }
    default:
      throw new Error(`unknown tool ${name}`);
  }
}

type Rpc = { jsonrpc: "2.0"; id?: string | number | null; method: string; params?: Record<string, unknown> };

async function handle(me: SessionUser, msg: Rpc) {
  const ok = (result: unknown) => ({ jsonrpc: "2.0", id: msg.id ?? null, result });
  const err = (code: number, message: string) => ({ jsonrpc: "2.0", id: msg.id ?? null, error: { code, message } });
  switch (msg.method) {
    case "initialize":
      return ok({
        protocolVersion: (msg.params?.protocolVersion as string) || "2025-06-18",
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: "simreal-gtm", version: "0.1.0" },
        instructions:
          "SimReal 的 GTM 控制台。写任何对外内容之前先调用 gtm_context（或 writing_brief），严格遵守其中的语气、事实库和绝不能说的话；写完用 submit_drafts 交进队列，看审稿闸的结果，需修改的改完再交。你不能发布任何东西，发布由审稿闸和人决定。",
      });
    case "ping":
      return ok({});
    case "tools/list":
      return ok({ tools: TOOLS });
    case "tools/call":
      try {
        const text = await callTool(me, String(msg.params?.name ?? ""), (msg.params?.arguments ?? {}) as Record<string, unknown>);
        return ok({ content: [{ type: "text", text }] });
      } catch (e) {
        return ok({ content: [{ type: "text", text: e instanceof Error ? e.message : "调用失败" }], isError: true });
      }
    default:
      if (msg.method?.startsWith("notifications/")) return null;
      return err(-32601, `Method not found: ${msg.method}`);
  }
}

export async function mcpPost(req: Request, me: SessionUser | null) {
  if (!me) return json({ jsonrpc: "2.0", id: null, error: { code: -32001, message: "Unauthorized: invalid GTM token" } }, 401);
  let body: Rpc | Rpc[];
  try {
    body = await req.json();
  } catch {
    return json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }, 400);
  }
  if (Array.isArray(body)) {
    const out = (await Promise.all(body.map((m) => handle(me, m)))).filter(Boolean);
    return out.length ? json(out) : new Response(null, { status: 202, headers: CORS });
  }
  const res = await handle(me, body);
  return res ? json(res) : new Response(null, { status: 202, headers: CORS });
}

export const bearer = (req: Request) => (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
