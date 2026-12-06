/**
 * The review gate. Pure and deterministic: every post passes through it before it can be scheduled, and again right
 * before it is published. It decides two things:
 *   1. findings: what is wrong with the text (block = cannot go out until fixed; review = a person must look);
 *   2. risk: "low" only when nothing needs a person, the kind is low-risk and the channel allows autoposting.
 * Anything it is unsure about goes to a person. It never makes a post less safe than the human default.
 */
import { CHANNELS, KINDS, lengthOf, splitParts, type ChannelKey } from "@/lib/channels";

export type Severity = "block" | "review";
export type Finding = { code: string; severity: Severity; message: string; excerpt?: string };

export type GuardFact = { id: number; text: string; label: string; must_say: string; approved: boolean };

export type GuardPolicy = {
  hype: string[];
  confidential: string[];
  allowedDomains: string[];
  allowedNumbers: string[];
  sensitive: string[];
  customerClaims: string[];
  absolutes: string[];
};

export type GuardChannel = { enabled: boolean; autopost: boolean; apiReady: boolean };

export type GuardDraft = { channel: string; kind: string; title: string; body: string };

export type GuardResult = { findings: Finding[]; risk: "low" | "high"; reasons: string[]; facts: number[] };

export const DEFAULT_POLICY: GuardPolicy = {
  // STYLE.md "Voice": no hype words. Chinese equivalents for the Chinese channels.
  hype: [
    "powerful", "seamless", "seamlessly", "robust", "revolutionary", "revolutionize", "cutting-edge", "game-changer", "game-changing",
    "groundbreaking", "world-class", "best-in-class", "next-gen", "unleash", "supercharge", "disrupt", "disruptive", "magic", "magical",
    "effortless", "unprecedented", "10x", "thrilled", "excited to announce",
    "颠覆", "革命性", "史上最", "遥遥领先", "炸裂", "封神", "王炸", "天花板", "震撼", "重磅", "全网首发", "保姆级", "躺赚", "月入过万",
  ],
  // Names that must never appear in public text (suppliers, buyers, people). Filled in by the team in Settings.
  confidential: [],
  allowedDomains: ["simreal.ai", "github.com/wangchen0802/simr"],
  // "the recorded answer scores 1, doing nothing scores 0" is how we describe every check.
  allowedNumbers: ["0", "1"],
  // Topics where a wrong sentence costs money, trust or legal exposure: always a person.
  sensitive: [
    "price", "pricing", "per seat", "discount", "funding", "raised", "valuation", "investors", "lawsuit", "legal", "gdpr", "hipaa", "soc 2", "soc2",
    "iso 27001", "compliant", "compliance", "guarantee", "guaranteed", "exclusive", "signed with",
    "价格", "报价", "折扣", "融资", "估值", "投资人", "签约", "独家", "保证", "合规", "收入", "月入", "日结",
  ],
  // We have no paying customer yet (simr-internal board, 2026-12). Any customer claim needs a person.
  customerClaims: [
    "our customers", "our clients", "customers like", "clients like", "trusted by", "used by", "leading labs use", "partnered with", "in production at",
    "我们的客户", "客户包括", "已服务", "合作客户", "已落地",
  ],
  // principles.md: never say "absolutely secure"; every security promise needs a way to check it.
  absolutes: ["absolutely secure", "100% secure", "completely secure", "fully secure", "unhackable", "zero risk", "绝对安全", "100%安全", "百分百安全", "零风险"],
};

const CJK = /[㐀-鿿]/;
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Word-boundary match for Latin phrases, substring match for CJK. */
export function phraseRe(p: string): RegExp {
  const t = p.trim();
  if (CJK.test(t)) return new RegExp(esc(t), "i");
  return new RegExp(`(?<![\\p{L}\\p{N}])${esc(t).replace(/\s+/g, "\\s+")}(?![\\p{L}\\p{N}])`, "iu");
}

function findPhrases(text: string, list: string[]) {
  const hits: string[] = [];
  for (const p of list) {
    if (!p.trim()) continue;
    const m = text.match(phraseRe(p));
    if (m) hits.push(m[0]);
  }
  return [...new Set(hits)];
}

/**
 * Extracts the numbers a reader would take as a claim: 0.378, +0.10, 120/120, 1,920, 47%, $5.60, 6x, 3 倍.
 * Dates (2026-12-06), years (2015–2035) and times (08:30) are not claims.
 */
export function extractNumbers(text: string): string[] {
  const cleaned = text
    .replace(/https?:\/\/\S+/g, " ")
    .replace(/\b\d{4}-\d{2}-\d{2}\b/g, " ")
    .replace(/\b\d{1,2}:\d{2}\b/g, " ")
    .replace(/(?<![\d.,])(?:201[5-9]|202\d|203[0-5])(?![\d.,%x×])/g, " ")
    .replace(/\[(?:N|X|__)\]/g, " ");
  const out: string[] = [];
  const re = /(?<![\p{L}\d])[+−-]?\$?(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d+))?(?:\s?\/\s?(\d[\d,]*))?(%|x|×)?/gu;
  for (const m of cleaned.matchAll(re)) {
    const intPart = m[1].replace(/,/g, "");
    const n = m[2] ? `${intPart}.${m[2]}` : intPart;
    if (m[3]) out.push(`${n}/${m[3].replace(/,/g, "")}`);
    else out.push(n);
  }
  return [...new Set(out)];
}

/** Normalises so 0.10 == .1 == 0.1 and 120/120 stays a ratio. */
export function normNumber(n: string): string {
  if (n.includes("/")) return n.split("/").map(normNumber).join("/");
  const v = Number(n);
  return Number.isFinite(v) ? String(v) : n;
}

function urls(text: string) {
  return [...text.matchAll(/https?:\/\/[^\s)>\]]+/g)].map((m) => m[0]);
}

function domainAllowed(url: string, allowed: string[]) {
  const bare = url.replace(/^https?:\/\//, "").replace(/^www\./, "").toLowerCase();
  return allowed.some((a) => {
    const d = a.toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/+$/, "");
    return d && (bare === d || bare.startsWith(d + "/") || bare.startsWith(d + "?") || bare.split("/")[0].endsWith("." + d));
  });
}

const EMOJI = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{1F000}-\u{1F2FF}\u{1F900}-\u{1F9FF}]/u;
const EMAIL = /[\w.+-]+@[\w-]+\.[\w.-]+/;
const PHONE = /(?<!\d)(?:\+?\d[\d -]{8,}\d)(?!\d)/;
const WECHAT_ID = /(?:微信|vx|v信|wx|wechat)\s*[:：号]?\s*[a-zA-Z][\w-]{5,19}/i;
const MENTION = /(?<![\w.])@[A-Za-z0-9_]{2,}/;

export function checkDraft(d: GuardDraft, facts: GuardFact[], policy: GuardPolicy, ch: GuardChannel): GuardResult {
  const meta = CHANNELS[d.channel as ChannelKey];
  const findings: Finding[] = [];
  const add = (severity: Severity, code: string, message: string, excerpt?: string) => findings.push({ severity, code, message, excerpt });
  const text = `${d.title}\n${d.body}`;

  if (!meta) add("block", "channel", `未知渠道 ${d.channel}`);
  if (!KINDS[d.kind]) add("review", "kind", `未知类型 ${d.kind}`);
  if (!d.body.trim()) add("block", "empty", "正文是空的");

  // Length and shape.
  if (meta) {
    if (meta.hasTitle && !d.title.trim()) add("block", "title", `${meta.label} 需要标题`);
    if (meta.titleMax && [...d.title].length > meta.titleMax) add("block", "title_len", `标题 ${[...d.title].length} 字，上限 ${meta.titleMax}`);
    const parts = splitParts(d.channel, d.body);
    if (meta.maxParts && parts.length > meta.maxParts) add("block", "parts", `串推 ${parts.length} 条，上限 ${meta.maxParts}`);
    parts.forEach((p, i) => {
      const n = lengthOf(d.channel, p);
      if (n > meta.bodyMax) add("block", "length", `${parts.length > 1 ? `第 ${i + 1} 条` : "正文"}长度 ${n}，上限 ${meta.bodyMax}`, p.slice(0, 60));
    });
  }

  // Things that must never go out.
  const conf = findPhrases(text, policy.confidential);
  if (conf.length) add("block", "confidential", "出现了保密名单里的名字（供应商、买家或个人）", conf.join("、"));
  const abs = findPhrases(text, policy.absolutes);
  if (abs.length) add("block", "absolute", "不对外说绝对安全；每条安全承诺都要配上对方能查证的办法", abs.join("、"));
  const email = text.match(EMAIL);
  if (email) add("block", "contact", "正文里有邮箱地址。联系方式不进公开内容", email[0]);
  const phone = text.match(PHONE);
  if (phone) add("block", "contact", "正文里像是有电话号码", phone[0].trim());
  const wx = text.match(WECHAT_ID);
  if (wx) add("block", "contact", "正文里像是有微信号。引导私信，不贴号", wx[0]);

  // Things a person has to look at.
  const hype = findPhrases(text, policy.hype);
  if (hype.length) add("review", "hype", "夸张用词（STYLE.md：plain and precise）", hype.join("、"));
  if (EMOJI.test(text)) add("review", "emoji", "有表情符号（STYLE.md：no emoji）");
  if (meta?.lang === "en" && /!/.test(d.body.replace(/https?:\/\/\S+/g, ""))) add("review", "exclaim", "有感叹号（STYLE.md：no exclamation marks）");
  const cust = findPhrases(text, policy.customerClaims);
  if (cust.length) add("review", "customers", "提到客户或采用情况。我们还没有付费客户，这类话要人确认", cust.join("、"));
  const sens = findPhrases(text, policy.sensitive);
  if (sens.length) add("review", "sensitive", "涉及价格、融资、法务、合规或承诺", sens.join("、"));
  const mention = text.match(MENTION);
  if (mention && d.channel !== "email") add("review", "mention", "@ 了别人。点名的内容要人确认", mention[0]);
  const badUrls = urls(text).filter((u) => !domainAllowed(u, policy.allowedDomains));
  if (badUrls.length) add("review", "link", "链接不在允许的域名里", badUrls.join(" "));

  // Every number must come from an approved fact, and carry that fact's label.
  const used = new Set<number>();
  const allowed = new Set(policy.allowedNumbers.map(normNumber));
  const index = new Map<string, GuardFact[]>();
  for (const f of facts) for (const n of extractNumbers(f.text)) {
    const k = normNumber(n);
    index.set(k, [...(index.get(k) ?? []), f]);
  }
  const unbacked: string[] = [];
  const unapproved: string[] = [];
  for (const n of extractNumbers(text)) {
    const k = normNumber(n);
    if (allowed.has(k)) continue;
    const fs = index.get(k);
    if (!fs?.length) {
      unbacked.push(n);
      continue;
    }
    const ok = fs.filter((f) => f.approved);
    if (!ok.length) {
      unapproved.push(n);
      continue;
    }
    ok.forEach((f) => used.add(f.id));
  }
  if (unbacked.length) add("review", "number", "数字不在事实库里。只写我们量过的数", unbacked.join("、"));
  if (unapproved.length) add("review", "number_unapproved", "数字来自还没批准公开的事实", unapproved.join("、"));
  for (const id of used) {
    const f = facts.find((x) => x.id === id)!;
    if (f.must_say.trim() && !phraseRe(f.must_say).test(text)) add("review", "label", `用了事实 #${f.id} 的数字，但没写它的标签「${f.must_say}」`, f.text.slice(0, 80));
  }

  // Risk.
  const reasons: string[] = [];
  if (findings.some((f) => f.severity === "block")) reasons.push("有必须修改的问题");
  if (findings.some((f) => f.severity === "review")) reasons.push("有需要人看的问题");
  if (!KINDS[d.kind]?.lowRisk) reasons.push(`类型「${KINDS[d.kind]?.label ?? d.kind}」永远人工审核`);
  if (meta && meta.publish !== "api") reasons.push(`${meta.label} 只能人工发布`);
  if (!ch.enabled) reasons.push("这个渠道已停用");
  if (!ch.autopost) reasons.push("这个渠道没有打开自动发布");
  if (meta?.publish === "api" && !ch.apiReady) reasons.push("这个渠道的 API 还没配置");
  return { findings, risk: reasons.length ? "high" : "low", reasons, facts: [...used] };
}

export const hasBlock = (r: { findings: Finding[] }) => r.findings.some((f) => f.severity === "block");
