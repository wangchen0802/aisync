import { test } from "node:test";
import assert from "node:assert/strict";
import { checkDraft, DEFAULT_POLICY, extractNumbers, normNumber, type GuardFact, type GuardPolicy } from "../lib/guard";
import { splitParts, weightedLength } from "../lib/channels";
import { nextSlot, zonedToUtc, localDate } from "../lib/schedule";

const facts: GuardFact[] = [
  { id: 1, text: "A harness lifted gpt-oss-120b by +0.10 strict score, from 0.378 to 0.478, on 120 held-out tasks.", label: "Measured, synthetic data", must_say: "synthetic", approved: true },
  { id: 2, text: "120 of 120 recorded answers pass across 1,920 trials.", label: "Measured", must_say: "", approved: true },
  { id: 3, text: "The full run cost about $5.60.", label: "Measured", must_say: "", approved: false },
];
const policy: GuardPolicy = { ...DEFAULT_POLICY, confidential: ["Acme Data", "张三"] };
const open = { enabled: true, autopost: true, apiReady: true };
const check = (body: string, o: Partial<{ channel: string; kind: string; title: string }> = {}, ch = open) =>
  checkDraft({ channel: o.channel ?? "x", kind: o.kind ?? "insight", title: o.title ?? "", body }, facts, policy, ch);
const codes = (r: ReturnType<typeof check>) => r.findings.map((f) => f.code);

test("a plain insight with no numbers on an autopost channel is low risk", () => {
  const r = check("Business work has no compiler. We build the checker from a company's own records.");
  assert.deepEqual(r.findings, []);
  assert.equal(r.risk, "low");
});

test("numbers must come from approved facts", () => {
  assert.ok(codes(check("We cut costs by 37% this week.")).includes("number"));
  assert.ok(codes(check("The run cost about $5.60.")).includes("number_unapproved"));
  const ok = check("On synthetic data, the harness took one open model from 0.378 to 0.478 on 120 held-out tasks.");
  assert.deepEqual(codes(ok), []);
  assert.ok(ok.facts.includes(1));
});

test("a fact's label must travel with its numbers", () => {
  const r = check("The harness took one open model from 0.378 to 0.478.");
  assert.ok(codes(r).includes("label"));
  assert.equal(r.risk, "high");
});

test("number extraction normalises and skips dates, years and times", () => {
  assert.deepEqual(extractNumbers("1,920 trials, +0.10, 120/120, $5.60, 47%"), ["1920", "0.10", "120/120", "5.60", "47"]);
  assert.deepEqual(extractNumbers("On 2026-12-06 at 08:30, since 2025"), []);
  assert.equal(normNumber("0.10"), normNumber("0.1"));
  assert.deepEqual(extractNumbers("gpt-oss-120b"), ["120"]);
});

test("confidential names, contacts and absolute security claims block", () => {
  assert.ok(codes(check("We just signed Acme Data.")).includes("confidential"));
  assert.ok(codes(check("感谢张三老师", { channel: "jike" })).includes("confidential"));
  assert.ok(codes(check("Write to founders@example.com")).includes("contact"));
  assert.ok(codes(check("加微信：simreal_ai2026 了解", { channel: "xhs", title: "招募" })).includes("contact"));
  const r = check("Your data is absolutely secure with us.");
  assert.ok(codes(r).includes("absolute"));
  assert.ok(r.findings.some((f) => f.severity === "block"));
});

test("voice: hype, emoji and exclamation marks need a person", () => {
  assert.ok(codes(check("A revolutionary way to build environments.")).includes("hype"));
  assert.ok(codes(check("Shipped today 🚀")).includes("emoji"));
  assert.ok(codes(check("Shipped today!")).includes("exclaim"));
  assert.ok(codes(check("史上最强的 AI 出题平台", { channel: "jike" })).includes("hype"));
  // Latin hype words match whole words only.
  assert.ok(codes(check("It feels magical.")).includes("hype"));
  assert.ok(!codes(check("We test robustness of graders.")).includes("hype"));
});

test("customer claims, sensitive topics, mentions and foreign links need a person", () => {
  assert.ok(codes(check("Trusted by leading teams.")).includes("customers"));
  assert.ok(codes(check("Our pricing is simple.")).includes("sensitive"));
  assert.ok(codes(check("Great thread by @someone on evals.")).includes("mention"));
  assert.ok(codes(check("Read more: https://example.com/post")).includes("link"));
  assert.deepEqual(codes(check("Read more: https://simreal.ai/blog/verifiers")), []);
  assert.deepEqual(codes(check("Code: https://github.com/wangchen0802/simr")), []);
});

test("risk is high whenever the kind, channel or settings are not cleared for autoposting", () => {
  const body = "Business work has no compiler.";
  assert.equal(check(body, { kind: "launch" }).risk, "high");
  assert.equal(check(body, { kind: "recruit" }).risk, "high");
  assert.equal(check(body, {}, { ...open, autopost: false }).risk, "high");
  assert.equal(check(body, {}, { ...open, apiReady: false }).risk, "high");
  assert.equal(check(body, {}, { ...open, enabled: false }).risk, "high");
  assert.equal(check("业务工作没有编译器。", { channel: "jike" }).risk, "high", "manual channels never autopost");
  assert.equal(check(body, { channel: "email", kind: "outreach", title: "Hi" }).risk, "high");
});

test("length limits per channel, with X weighting", () => {
  assert.equal(weightedLength("abc"), 3);
  assert.equal(weightedLength("中文"), 4);
  assert.equal(weightedLength("see https://simreal.ai/a/very/long/path/that/is/long"), 4 + 23);
  assert.ok(codes(check("a".repeat(281))).includes("length"));
  assert.ok(codes(check("中".repeat(141))).includes("length"));
  assert.deepEqual(splitParts("x", "one\n---\ntwo\n ---\nthree"), ["one", "two", "three"]);
  assert.ok(codes(check(Array(7).fill("part").join("\n---\n"))).includes("parts"));
  assert.ok(codes(check("正文", { channel: "xhs", title: "这是一个非常非常非常非常非常非常长的小红书标题啊" })).includes("title_len"));
  assert.ok(codes(check("正文", { channel: "xhs", title: "" })).includes("title"));
});

test("slots: next free slot respects zone, cap and gap", () => {
  const rules = { tz: "America/Los_Angeles", slots: ["08:30", "12:30"], daily_cap: 2, min_gap_minutes: 180 };
  const at830 = zonedToUtc("2026-12-07", "08:30", rules.tz);
  assert.equal(at830.toISOString(), "2026-12-07T16:30:00.000Z");
  assert.equal(localDate(at830, rules.tz), "2026-12-07");
  const from = new Date("2026-12-07T10:00:00Z"); // 02:00 local
  assert.equal(nextSlot(from, rules, [])?.toISOString(), "2026-12-07T16:30:00.000Z");
  assert.equal(nextSlot(from, rules, [at830])?.toISOString(), "2026-12-07T20:30:00.000Z");
  const at1230 = zonedToUtc("2026-12-07", "12:30", rules.tz);
  assert.equal(nextSlot(from, rules, [at830, at1230])?.toISOString(), "2026-12-08T16:30:00.000Z");
  // Daylight saving: 08:30 in July is UTC-7.
  assert.equal(zonedToUtc("2026-07-01", "08:30", rules.tz).toISOString(), "2026-07-01T15:30:00.000Z");
  // Shanghai has no DST.
  assert.equal(zonedToUtc("2026-12-07", "20:30", "Asia/Shanghai").toISOString(), "2026-12-07T12:30:00.000Z");
  // No slots: earliest time, pushed past the gap.
  const free = { ...rules, slots: [] };
  assert.equal(nextSlot(from, free, [])?.toISOString(), from.toISOString());
  assert.equal(nextSlot(from, free, [new Date("2026-12-07T09:00:00Z")])?.toISOString(), "2026-12-07T12:00:00.000Z");
});

test("OAuth 1.0a signature matches X's documented example", async () => {
  const { oauth1Header } = await import("../lib/oauth");
  // https://developer.x.com/en/docs/authentication/oauth-1-0a/creating-a-signature (body params moved to the query).
  const h = oauth1Header(
    "POST",
    "https://api.twitter.com/1.1/statuses/update.json?include_entities=true&status=" + encodeURIComponent("Hello Ladies + Gentlemen, a signed OAuth request!"),
    { key: "xvz1evFS4wEEPTGEFPHBog", secret: "kAcSOqF21Fu85e7zjz7ZN2U4ZRhfV3WpwPAoE3Z7kBw", token: "370773112-GmHxMAgYyLbNEtIKZeRNFsMKPR9EyMZeS9weJAEb", tokenSecret: "LswwdoUaIvS8ltyTt5jkRh4J50vUPVVHtR2YPi5kE" },
    "kYjzVBB8Y0ZFabxSWbWovY3uYSQ2pTgmZeNu2VS4cg",
    "1318622958",
  );
  assert.match(h, /oauth_signature="hCtSmYh%2BiHYCEqBWrE7C7hYmtUk%3D"/);
});

test("LinkedIn little-text escaping", async () => {
  const { linkedinEscape } = await import("../lib/linkedin");
  assert.equal(linkedinEscape("Evals (and #harness) @ scale_up"), "Evals \\(and \\#harness\\) \\@ scale\\_up");
});
