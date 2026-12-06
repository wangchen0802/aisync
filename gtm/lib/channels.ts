/** Channel and post-kind metadata. Pure: safe for client components and tests. */

export type ChannelKey = "x" | "linkedin" | "xhs" | "wechat" | "jike" | "newsletter" | "email";

export type ChannelMeta = {
  key: ChannelKey;
  label: string;
  abbr: string;
  color: string;
  lang: "en" | "zh";
  /** api: the app can publish it; manual: the app prepares a package and a person posts it. */
  publish: "api" | "manual";
  audience: string;
  hasTitle: boolean;
  titleMax?: number;
  /** Max length of one part (X: weighted, see weightedLength). */
  bodyMax: number;
  /** X threads: parts separated by a line holding only "---". */
  thread?: boolean;
  maxParts?: number;
  playbook: string;
  defaults: { tz: string; slots: string[]; daily_cap: number; min_gap_minutes: number };
};

export const CHANNELS: Record<ChannelKey, ChannelMeta> = {
  x: {
    key: "x", label: "X", abbr: "X", color: "#0b0b0f", lang: "en", publish: "api", hasTitle: false, bodyMax: 280, thread: true, maxParts: 6,
    audience: "AI lab 的研究员、post-training / RL 负责人、AI 创始人和投资人",
    playbook:
      "English. One idea per post. First line carries the whole point; no warm-up. A thread only when the idea needs steps or evidence: 2–6 parts, separated by a line with only ---, no '1/5' numbering (the publisher adds nothing). No hashtags, no emoji, no exclamation marks. At most one link, in the last part. Never tag people or companies.",
    defaults: { tz: "America/Los_Angeles", slots: ["08:30", "12:30"], daily_cap: 2, min_gap_minutes: 180 },
  },
  linkedin: {
    key: "linkedin", label: "LinkedIn", abbr: "in", color: "#0a66c2", lang: "en", publish: "api", hasTitle: false, bodyMax: 3000,
    audience: "企业 AI / 数据负责人、AI lab 的数据采购、量化和金融 AI 团队",
    playbook:
      "English. 120–250 words. Hook in the first two lines (that is all the feed shows). Short paragraphs, one blank line between them. Plain claims with their label (synthetic, measured, peer). End with one concrete question or one link, not both. No hashtag walls (at most 2 at the very end), no emoji, no 'I'm thrilled to announce'.",
    defaults: { tz: "America/New_York", slots: ["09:00"], daily_cap: 1, min_gap_minutes: 720 },
  },
  xhs: {
    key: "xhs", label: "小红书", abbr: "红", color: "#ff2442", lang: "zh", publish: "manual", hasTitle: true, titleMax: 20, bodyMax: 1000,
    audience: "国内的行业专家、数据供应商、想接 AI 出题 / 标注项目的人（供给侧招募为主）",
    playbook:
      "中文。标题 ≤20 字，说清对读者有什么用（例：'会 CAD 的工程师，可以给 AI 出题赚钱'）。正文 300–600 字，口语、具体：做什么、要什么背景、怎么报名、报酬怎么算（只写已定的）。分 3–5 段，每段一件事。结尾 3–5 个话题标签（#AI训练数据 这种）。不用夸张词，不承诺收入，不放微信号和手机号（引导私信）。",
    defaults: { tz: "Asia/Shanghai", slots: ["12:00", "20:30"], daily_cap: 1, min_gap_minutes: 600 },
  },
  wechat: {
    key: "wechat", label: "公众号", abbr: "公", color: "#07c160", lang: "zh", publish: "manual", hasTitle: true, titleMax: 64, bodyMax: 20000,
    audience: "国内企业的 AI / 数字化负责人、合作伙伴、潜在专家",
    playbook:
      "中文长文，1,500–3,000 字，Markdown。标题直接说结论。开头一段讲清读者为什么要看。小标题分节。每个数字后面写它是怎么量的、在什么数据上（合成数据 / 公开数据）。结尾一段：我们在找什么样的合作方 / 专家，怎么联系（只写公开渠道）。",
    defaults: { tz: "Asia/Shanghai", slots: ["08:00"], daily_cap: 1, min_gap_minutes: 1440 },
  },
  jike: {
    key: "jike", label: "即刻", abbr: "即", color: "#ffe411", lang: "zh", publish: "manual", hasTitle: false, bodyMax: 1000,
    audience: "国内 AI 创业者、产品经理、开发者",
    playbook: "中文，100–300 字，像创始人的工作笔记：今天做了什么、学到了什么、量到了什么。可以有观点，但数字要有出处。不用标签墙，不用表情。",
    defaults: { tz: "Asia/Shanghai", slots: ["21:00"], daily_cap: 1, min_gap_minutes: 720 },
  },
  newsletter: {
    key: "newsletter", label: "Newsletter", abbr: "NL", color: "#6e56cf", lang: "en", publish: "manual", hasTitle: true, titleMax: 90, bodyMax: 12000,
    audience: "订阅者：设计伙伴、投资人、关注我们的 lab 和企业",
    playbook:
      "English, Markdown. Subject line states the main result. Sections: What we shipped, What we measured (each number with its label), What we learned, What we are looking for. 400–900 words. One call to action at the end.",
    defaults: { tz: "America/Los_Angeles", slots: ["07:00"], daily_cap: 1, min_gap_minutes: 1440 },
  },
  email: {
    key: "email", label: "冷邮件", abbr: "@", color: "#ad5700", lang: "en", publish: "manual", hasTitle: true, titleMax: 80, bodyMax: 1200,
    audience: "单个具名联系人：lab 的数据 / RL 负责人、企业 AI 负责人",
    playbook:
      "English. Subject ≤ 8 words, specific to them. Body ≤ 120 words: one line on why them (cite the public signal), one line on what we do, one measured result with its label, one low-effort ask (a 20-minute call or a reply). No attachments, no pricing, no 'hope this finds you well'. Sign as the sender; leave [Name] if unknown. Never invent a person, a title or an email address.",
    defaults: { tz: "America/Los_Angeles", slots: ["08:00"], daily_cap: 20, min_gap_minutes: 0 },
  },
};

export const CHANNEL_KEYS = Object.keys(CHANNELS) as ChannelKey[];
export const isChannel = (k: string): k is ChannelKey => k in CHANNELS;

/** Post kinds. Only kinds with lowRisk=true can ever be published without a person approving them. */
export const KINDS: Record<string, { label: string; help: string; lowRisk: boolean }> = {
  insight: { label: "观点", help: "教育性内容、方法论、我们怎么想问题。不点名、不带未入库的数字", lowRisk: true },
  update: { label: "进展", help: "Build in public：做成了什么、量到了什么。数字必须来自事实库", lowRisk: true },
  repost: { label: "改写分发", help: "把已经发过的内容改写到另一个渠道", lowRisk: true },
  launch: { label: "发布", help: "新产品、新版本、新页面上线", lowRisk: false },
  news: { label: "行业评论", help: "评论别人的新闻、论文、发布（会点名别的公司）", lowRisk: false },
  recruit: { label: "招募", help: "招专家、招供应商、招设计伙伴（涉及报酬和承诺）", lowRisk: false },
  event: { label: "活动", help: "比赛、线下活动、直播", lowRisk: false },
  reply: { label: "回复", help: "回复别人的帖子或评论", lowRisk: false },
  outreach: { label: "外联", help: "冷邮件、私信。永远人工发送", lowRisk: false },
};

export const STATUS: Record<string, { label: string; cls: string; help: string }> = {
  draft: { label: "需修改", cls: "s-conflict", help: "审稿闸发现了必须改的问题" },
  review: { label: "待审", cls: "s-open", help: "等人批准" },
  auto: { label: "冷静期", cls: "s-discussing", help: "低风险，自动排期；冷静期内可以取消" },
  approved: { label: "已排期", cls: "s-doing", help: "已批准，等到时间发出（手动渠道等人发）" },
  published: { label: "已发布", cls: "s-done", help: "" },
  simulated: { label: "演练", cls: "s-superseded", help: "演练模式：本应在这个时间自动发出，实际没发" },
  failed: { label: "发布失败", cls: "s-conflict", help: "" },
  rejected: { label: "已拒绝", cls: "s-superseded", help: "" },
  canceled: { label: "已取消", cls: "s-superseded", help: "" },
};

export const THREAD_SEP = /\n[ \t]*---[ \t]*\n/;

export function splitParts(channel: string, body: string): string[] {
  const parts = CHANNELS[channel as ChannelKey]?.thread ? body.split(THREAD_SEP) : [body];
  return parts.map((p) => p.trim()).filter(Boolean);
}

const CJK_WIDE = /[ᄀ-ᅟ⺀-꓏가-힣豈-﫿︰-﹏＀-｠￠-￦]/;

/** X counts URLs as 23 and CJK characters as 2. Good enough to stay under the limit. */
export function weightedLength(text: string): number {
  let n = 0;
  const noUrls = text.replace(/https?:\/\/\S+/g, () => {
    n += 23;
    return "";
  });
  for (const ch of noUrls) n += CJK_WIDE.test(ch) ? 2 : 1;
  return n;
}

export const lengthOf = (channel: string, text: string) => (channel === "x" ? weightedLength(text) : [...text].length);
