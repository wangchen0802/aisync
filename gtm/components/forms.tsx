"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, useTransition } from "react";
import {
  addMaterial, approvePost, archiveFact, archivePillar, checkText, draftIdea, draftOutreach, generateDrafts, ideaPrompt, importDrafts, importIdeas,
  markPostPublished, newPost, plannerPromptFor, publishPostNow, recheckPost, rejectPost, runPlanner, saveBrand, saveChannel, saveFact, savePillar,
  savePolicy, savePost, saveWebhooks, sendReport, setAutopilot, setFactApproved, setIdeaStatus, setMaterialUsed, setPaused, testNotify,
  unschedulePost, writerPromptFor, type Result,
} from "@/lib/actions";
import { CHANNELS, CHANNEL_KEYS, KINDS, lengthOf, splitParts, type ChannelKey } from "@/lib/channels";
import type { Finding } from "@/lib/guard";
import { ActionButton, CopyButton, Dialog, report, toast } from "@/components/client";
import { Icon } from "@/components/ui";

function useAct() {
  const [pending, start] = useTransition();
  const router = useRouter();
  const act = <T,>(fn: () => Promise<Result<T>>, after?: (r: Result<T>) => void) =>
    start(async () => {
      const r = await fn();
      report(r);
      after?.(r);
      router.refresh();
    });
  return { pending, act, router };
}

/* ───────── kill switch ───────── */

export function PauseButton({ paused, admin }: { paused: boolean; admin: boolean }) {
  if (paused)
    return admin ? (
      <ActionButton className="btn danger" action={() => setPaused(false)} confirm="恢复所有发布？">已暂停 · 恢复</ActionButton>
    ) : (
      <span className="btn danger" aria-disabled>已暂停所有发布</span>
    );
  return (
    <ActionButton className="btn" action={() => setPaused(true)} confirm="立即暂停所有发布（自动和人工）？" title="任何人都能按；恢复要管理员">
      <Icon name="pause" />暂停发布
    </ActionButton>
  );
}

/* ───────── findings ───────── */

export function Findings({ findings, reasons, risk }: { findings: Finding[]; reasons?: string[]; risk?: string }) {
  return (
    <div className="fd">
      {findings.length ? (
        <ul>
          {findings.map((f, i) => (
            <li key={i}>
              <span className={`sev ${f.severity}`}>{f.severity === "block" ? "必须改" : "需人看"}</span>
              <span>{f.message}{f.excerpt ? <> <code>{f.excerpt}</code></> : null}</span>
            </li>
          ))}
        </ul>
      ) : (
        <span className="muted" style={{ fontSize: 12.5 }}>审稿闸没有发现问题。</span>
      )}
      {risk ? (
        <div className="muted" style={{ fontSize: 12 }}>
          {risk === "low" ? <b style={{ color: "var(--green)" }}>低风险：可以自动发布</b> : <>需要人批准{reasons?.length ? `：${reasons.join("；")}` : ""}</>}
        </div>
      ) : null}
    </div>
  );
}

/* ───────── post editor ───────── */

type EditorPost = { id: number; channel: string; kind: string; title: string; body: string; status: string; scheduled_at: string | null; external_url: string | null };

function toLocalInput(iso: string | null) {
  if (!iso) return "";
  const d = new Date(iso);
  const off = d.getTimezoneOffset() * 60_000;
  return new Date(d.getTime() - off).toISOString().slice(0, 16);
}

export function PostEditor({ post, findings, reasons, risk, apiReady, suggested }: { post: EditorPost; findings: Finding[]; reasons: string[]; risk: string; apiReady: boolean; suggested: string | null }) {
  const [channel, setChannel] = useState(post.channel);
  const [kind, setKind] = useState(post.kind);
  const [title, setTitle] = useState(post.title);
  const [body, setBody] = useState(post.body);
  const [live, setLive] = useState<{ findings: Finding[]; reasons: string[]; risk: string }>({ findings, reasons, risk });
  const [when, setWhen] = useState(toLocalInput(post.scheduled_at ?? suggested));
  const [url, setUrl] = useState(post.external_url ?? "");
  const { pending, act } = useAct();
  const meta = CHANNELS[channel as ChannelKey];
  const dirty = channel !== post.channel || kind !== post.kind || title !== post.title || body !== post.body;
  const closed = ["published", "rejected", "canceled"].includes(post.status);
  const parts = useMemo(() => splitParts(channel, body), [channel, body]);

  useEffect(() => {
    if (!dirty) return setLive({ findings, reasons, risk });
    const t = setTimeout(async () => {
      const r = await checkText({ channel, kind, title, body });
      if (r.ok && r.data) setLive(r.data);
    }, 450);
    return () => clearTimeout(t);
  }, [channel, kind, title, body, dirty, findings, reasons, risk]);

  const blocked = live.findings.some((f) => f.severity === "block");
  const save = () => act(() => savePost(post.id, { channel, kind, title, body }));
  const copyText = `${title ? title + "\n\n" : ""}${body}`;

  return (
    <div className="ed">
      <div className="box">
        <div className="pad stack">
          <div className="row">
            <select className="select sm" value={channel} onChange={(e) => setChannel(e.target.value)} disabled={closed}>
              {CHANNEL_KEYS.map((k) => <option key={k} value={k}>{CHANNELS[k].label}</option>)}
            </select>
            <select className="select sm" value={kind} onChange={(e) => setKind(e.target.value)} disabled={closed}>
              {Object.entries(KINDS).map(([k, v]) => <option key={k} value={k}>{v.label}{v.lowRisk ? "" : "（人审）"}</option>)}
            </select>
            <span className="grow" />
            <CopyButton text={copyText} label="复制全文" />
          </div>
          {meta?.hasTitle ? (
            <label className="field">
              <span>{channel === "email" ? "主题" : "标题"} <span className={`counter${meta.titleMax && [...title].length > meta.titleMax ? " over" : ""}`}>{[...title].length}/{meta.titleMax}</span></span>
              <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} disabled={closed} />
            </label>
          ) : null}
          <label className="field">
            <span>
              正文{meta?.thread ? "（串推：单独一行 --- 分隔）" : ""}{" "}
              {parts.map((p, i) => {
                const n = lengthOf(channel, p);
                return <span key={i} className={`counter${meta && n > meta.bodyMax ? " over" : ""}`}>{parts.length > 1 ? `#${i + 1} ` : ""}{n}/{meta?.bodyMax} </span>;
              })}
            </span>
            <textarea className="textarea body" value={body} onChange={(e) => setBody(e.target.value)} disabled={closed} />
          </label>
          {!closed ? (
            <div className="row">
              <button className="btn pri" disabled={pending || !dirty} onClick={save}>{pending ? <span className="spin" /> : null}保存并检查</button>
              {!dirty ? <button className="btn" disabled={pending} onClick={() => act(() => recheckPost(post.id))}>重新检查</button> : null}
              <span className="grow" />
              <ActionButton className="btn ghost danger" action={() => rejectPost(post.id)} confirm="拒绝这篇？">拒绝</ActionButton>
            </div>
          ) : null}
        </div>
      </div>
      <div className="stack">
        <div className="box">
          <div className="box-h"><h2><Icon name="shield" />审稿闸{dirty ? <span className="c">实时预览，未保存</span> : null}</h2></div>
          <div className="pad"><Findings findings={live.findings} reasons={live.reasons} risk={live.risk} /></div>
        </div>
        {!closed ? (
          <div className="box">
            <div className="box-h"><h2><Icon name="send" />发布</h2></div>
            <div className="pad stack" style={{ gap: 10 }}>
              {["review", "auto", "draft", "failed", "simulated"].includes(post.status) ? (
                <>
                  <label className="field">
                    <span>发布时间（你的本地时间）</span>
                    <input className="input" type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} />
                    <small>默认是这个渠道下一个空的时段。</small>
                  </label>
                  <button className="btn pri" disabled={pending || dirty || blocked} title={dirty ? "先保存" : blocked ? "先改掉必须改的问题" : ""}
                    onClick={() => act(() => approvePost(post.id, when ? new Date(when).toISOString() : null))}>
                    <Icon name="check" />批准{meta?.publish === "api" ? "并排期" : "（到点提醒手动发）"}
                  </button>
                  {post.status === "auto" ? (
                    <button className="btn" disabled={pending} onClick={() => act(() => unschedulePost(post.id))}>取消自动发布，转人工</button>
                  ) : null}
                </>
              ) : null}
              {post.status === "approved" ? (
                <>
                  {meta?.publish === "api" ? (
                    <>
                      <ActionButton className="btn pri" action={() => publishPostNow(post.id)} confirm={`现在就发到 ${meta.label}？`} pendingText="发布中…">
                        <Icon name="send" />立即发布
                      </ActionButton>
                      {!apiReady ? <div className="note warn">{meta.label} 的 API 还没配置，到点会发布失败。</div> : null}
                    </>
                  ) : (
                    <>
                      <div className="note">手动渠道：复制全文去 {meta?.label} 发，然后把链接贴在这里。</div>
                      <input className="input" placeholder="发布后的链接（可选）" value={url} onChange={(e) => setUrl(e.target.value)} />
                      <button className="btn pri" disabled={pending} onClick={() => act(() => markPostPublished(post.id, url))}><Icon name="check" />标记已发布</button>
                    </>
                  )}
                  <button className="btn" disabled={pending} onClick={() => act(() => unschedulePost(post.id))}>取消排期</button>
                </>
              ) : null}
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}

/* ───────── studio ───────── */

export function ChannelPicker({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  return (
    <div className="chk">
      {CHANNEL_KEYS.map((k) => (
        <label key={k}>
          <input type="checkbox" checked={value.includes(k)} onChange={(e) => onChange(e.target.checked ? [...value, k] : value.filter((x) => x !== k))} />
          {CHANNELS[k].label}
        </label>
      ))}
    </div>
  );
}

export function PasteDialog({ title, hint, onClose, onSubmit, onDone }: { title: string; hint: string; onClose: () => void; onSubmit: (json: string) => Promise<Result<unknown>>; onDone?: (r: Result<unknown>) => void }) {
  const [text, setText] = useState("");
  const { pending, act } = useAct();
  return (
    <Dialog title={title} onClose={onClose} wide footer={
      <>
        <button className="btn ghost" onClick={onClose}>取消</button>
        <button className="btn pri" disabled={pending || !text.trim()} onClick={() => act(() => onSubmit(text), (r) => { if (r.ok) { onClose(); onDone?.(r); } })}>{pending ? <span className="spin" /> : null}导入</button>
      </>
    }>
      <p className="muted" style={{ marginTop: 0 }}>{hint}</p>
      <textarea className="textarea" style={{ minHeight: 260, fontFamily: "var(--mono)", fontSize: 12 }} value={text} onChange={(e) => setText(e.target.value)} placeholder='{"drafts":[…]}' />
    </Dialog>
  );
}

export function Studio({ ai, initialBrief = "", initialChannels = ["x", "linkedin"] }: { ai: boolean; initialBrief?: string; initialChannels?: string[] }) {
  const [brief, setBrief] = useState(initialBrief);
  const [channels, setChannels] = useState<string[]>(initialChannels);
  const [paste, setPaste] = useState(false);
  const [manual, setManual] = useState<{ channel: string; kind: string; title: string; body: string } | null>(null);
  const { pending, act, router } = useAct();
  const open = (r: Result<number[]>) => {
    if (r.ok && r.data?.length === 1) router.push(`/posts/${r.data[0]}`);
    else if (r.ok) router.push("/queue");
  };
  return (
    <div className="stack">
      <div className="box">
        <div className="box-h"><h2><Icon name="bolt" />让 agent 写</h2></div>
        <div className="pad stack">
          <label className="field">
            <span>要讲什么</span>
            <textarea className="textarea" value={brief} onChange={(e) => setBrief(e.target.value)} placeholder="例：解释为什么每道题发出去之前要过三项检查（记录的答案得 1、什么都不做得 0、判分器和智能体分开跑），引用事实库里的 120/120 那条。" />
            <small>写一句想法、贴一段进展、或者贴一个链接加你的看法。数字只能用事实库里批准过的。</small>
          </label>
          <ChannelPicker value={channels} onChange={setChannels} />
          <div className="row">
            {ai ? (
              <button className="btn pri" disabled={pending || !brief.trim() || !channels.length} onClick={() => act(() => generateDrafts({ brief, channels }), open)}>
                {pending ? <span className="spin" /> : <Icon name="bolt" />}{pending ? "写稿中…" : `写 ${channels.length} 篇`}
              </button>
            ) : null}
            <CopyButton
              className={ai ? "btn" : "btn pri"}
              label="复制提示词到我的 Claude"
              done="已复制。在 Claude / ChatGPT 里粘贴，把它回复的 JSON 贴回来"
              text={async () => {
                const r = await writerPromptFor({ brief, channels });
                if (!r.ok) throw new Error(r.error);
                return r.data ?? "";
              }}
            />
            <button className="btn" onClick={() => setPaste(true)}>粘贴结果</button>
          </div>
          {!ai ? <div className="note">没有配置 ANTHROPIC_API_KEY：复制提示词，用你自己的 Claude / ChatGPT 订阅写，再把 JSON 粘贴回来。也可以在 设置 → 连接 Claude 里接 MCP，直接在 Claude 里说「写一篇发 X 的」。</div> : null}
        </div>
      </div>
      <div className="box">
        <div className="box-h">
          <h2><Icon name="pen" />自己写</h2>
          {!manual ? <button className="btn sm" onClick={() => setManual({ channel: "x", kind: "insight", title: "", body: "" })}>新建空白稿</button> : null}
        </div>
        {manual ? (
          <div className="pad stack">
            <div className="row">
              <select className="select sm" value={manual.channel} onChange={(e) => setManual({ ...manual, channel: e.target.value })}>
                {CHANNEL_KEYS.map((k) => <option key={k} value={k}>{CHANNELS[k].label}</option>)}
              </select>
              <select className="select sm" value={manual.kind} onChange={(e) => setManual({ ...manual, kind: e.target.value })}>
                {Object.entries(KINDS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
              </select>
            </div>
            {CHANNELS[manual.channel as ChannelKey].hasTitle ? <input className="input" placeholder="标题" value={manual.title} onChange={(e) => setManual({ ...manual, title: e.target.value })} /> : null}
            <textarea className="textarea" style={{ minHeight: 160 }} value={manual.body} onChange={(e) => setManual({ ...manual, body: e.target.value })} />
            <div className="row">
              <button className="btn pri" disabled={pending || !manual.body.trim()} onClick={() => act(() => newPost(manual), (r) => r.ok && router.push(`/posts/${r.data}`))}>创建并检查</button>
              <button className="btn ghost" onClick={() => setManual(null)}>取消</button>
            </div>
          </div>
        ) : null}
      </div>
      {paste ? (
        <PasteDialog title="粘贴 Claude / ChatGPT 的结果" hint="把它回复的整段 JSON 贴进来。每篇都会过审稿闸。" onClose={() => setPaste(false)} onSubmit={(json) => importDrafts({ json })} onDone={(r) => open(r as Result<number[]>)} />
      ) : null}
    </div>
  );
}

/* ───────── ideas ───────── */

export function PlannerBar({ ai }: { ai: boolean }) {
  const [paste, setPaste] = useState(false);
  const { pending, act } = useAct();
  return (
    <span className="row" style={{ gap: 6 }}>
      {ai ? (
        <button className="btn pri" disabled={pending} onClick={() => act(() => runPlanner(6))}>{pending ? <span className="spin" /> : <Icon name="bolt" />}{pending ? "选题中…" : "让 agent 出本周选题"}</button>
      ) : null}
      <CopyButton label="复制选题提示词" done="已复制。在 Claude 里粘贴，把 JSON 贴回来" text={async () => {
        const r = await plannerPromptFor(6);
        if (!r.ok) throw new Error(r.error);
        return r.data ?? "";
      }} />
      <button className="btn" onClick={() => setPaste(true)}>粘贴选题</button>
      {paste ? <PasteDialog title="粘贴选题" hint='把 Claude 回复的 {"ideas":[…]} 贴进来。' onClose={() => setPaste(false)} onSubmit={importIdeas} /> : null}
    </span>
  );
}

export function IdeaActions({ id, ai }: { id: number; ai: boolean }) {
  const { pending, act, router } = useAct();
  const [paste, setPaste] = useState(false);
  return (
    <span className="row" style={{ gap: 6 }}>
      {ai ? (
        <button className="btn sm pri" disabled={pending} onClick={() => act(() => draftIdea(id), (r) => r.ok && router.push("/queue"))}>{pending ? <span className="spin" /> : null}{pending ? "写稿中…" : "写稿"}</button>
      ) : null}
      <CopyButton label="提示词" text={async () => {
        const r = await ideaPrompt(id);
        if (!r.ok) throw new Error(r.error);
        return r.data ?? "";
      }} />
      {!ai ? <button className="btn sm" onClick={() => setPaste(true)}>粘贴稿子</button> : null}
      <ActionButton className="btn sm ghost" action={() => setIdeaStatus(id, "dropped")}>放弃</ActionButton>
      {paste ? <PasteDialog title="粘贴稿子" hint="把 Claude 回复的 JSON 贴进来。" onClose={() => setPaste(false)} onSubmit={(json) => importDrafts({ json, ideaId: id })} /> : null}
    </span>
  );
}

export function MaterialForm() {
  const [f, setF] = useState({ kind: "update", title: "", body: "", url: "" });
  const { pending, act } = useAct();
  return (
    <div className="pad stack" style={{ gap: 8 }}>
      <div className="row">
        <select className="select sm" value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}>
          <option value="update">产品进展</option>
          <option value="result">实测结果</option>
          <option value="event">活动</option>
          <option value="note">想法</option>
          <option value="link">链接</option>
        </select>
        <input className="input sm" style={{ flex: 1 }} placeholder="一句话标题" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} />
      </div>
      <textarea className="textarea" placeholder="内容。实测结果请写清楚在什么数据上量的；要公开引用的数字，记得同时加进事实库。" value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} />
      <div className="row">
        <input className="input sm" style={{ flex: 1 }} placeholder="链接（可选）" value={f.url} onChange={(e) => setF({ ...f, url: e.target.value })} />
        <button className="btn pri sm" disabled={pending} onClick={() => act(() => addMaterial(f), (r) => r.ok && setF({ kind: f.kind, title: "", body: "", url: "" }))}>加入素材</button>
      </div>
    </div>
  );
}

export function MaterialDone({ id }: { id: number }) {
  return <ActionButton className="btn sm ghost" action={() => setMaterialUsed(id, true)}>归档</ActionButton>;
}

export function OutreachButton({ signalId, ai }: { signalId: number; ai: boolean }) {
  const { pending, act, router } = useAct();
  if (!ai) return null;
  return (
    <button className="btn sm" disabled={pending} onClick={() => act(() => draftOutreach(signalId), (r) => r.ok && r.data?.[0] && router.push(`/posts/${r.data[0]}`))}>
      {pending ? <span className="spin" /> : <Icon name="send" />}写外联邮件
    </button>
  );
}

/* ───────── facts ───────── */

type FactRow = { id?: number; text: string; label: string; must_say: string; source: string };

export function FactForm({ fact, onDone }: { fact?: FactRow; onDone?: () => void }) {
  const [f, setF] = useState<FactRow>(fact ?? { text: "", label: "", must_say: "", source: "" });
  const { pending, act } = useAct();
  return (
    <div className="stack" style={{ gap: 8 }}>
      <textarea className="textarea" style={{ minHeight: 70 }} placeholder="一句完整的事实，带上数字。例：One command turned 120 records into 88 verified tasks in 48 seconds." value={f.text} onChange={(e) => setF({ ...f, text: e.target.value })} />
      <div className="form-grid">
        <label className="field"><span>标签</span><input className="input sm" placeholder="Measured, synthetic data" value={f.label} onChange={(e) => setF({ ...f, label: e.target.value })} /></label>
        <label className="field"><span>必须同时写出的词</span><input className="input sm" placeholder="synthetic" value={f.must_say} onChange={(e) => setF({ ...f, must_say: e.target.value })} /></label>
        <label className="field"><span>出处</span><input className="input sm" placeholder="simr-internal 路径或链接" value={f.source} onChange={(e) => setF({ ...f, source: e.target.value })} /></label>
      </div>
      <div className="row">
        <button className="btn pri sm" disabled={pending || !f.text.trim()} onClick={() => act(() => saveFact(f), (r) => { if (r.ok) { if (!fact) setF({ text: "", label: "", must_say: "", source: "" }); onDone?.(); } })}>{fact ? "保存（需重新批准）" : "加入事实库"}</button>
        {onDone ? <button className="btn ghost sm" onClick={onDone}>取消</button> : null}
      </div>
    </div>
  );
}

export function FactActions({ fact, approved, admin }: { fact: FactRow & { id: number }; approved: boolean; admin: boolean }) {
  const [edit, setEdit] = useState(false);
  return (
    <>
      <span className="row" style={{ gap: 6 }}>
        {admin ? (
          approved ? <ActionButton className="btn sm" action={() => setFactApproved(fact.id, false)}>撤回批准</ActionButton>
            : <ActionButton className="btn sm pri" action={() => setFactApproved(fact.id, true)} confirm="确认这条可以公开引用？"><Icon name="check" />批准</ActionButton>
        ) : null}
        <button className="btn sm ghost" onClick={() => setEdit(true)}>编辑</button>
        {admin ? <ActionButton className="btn sm ghost danger" action={() => archiveFact(fact.id)} confirm="归档后引用它的稿子会被拦下">归档</ActionButton> : null}
      </span>
      {edit ? <Dialog title={`编辑事实 #${fact.id}`} onClose={() => setEdit(false)} wide><FactForm fact={fact} onDone={() => setEdit(false)} /></Dialog> : null}
    </>
  );
}

/* ───────── channels ───────── */

type Chan = { key: string; enabled: boolean; autopost: boolean; daily_cap: number; min_gap_minutes: number; tz: string; slots: string[]; handle: string; notes: string };

export function ChannelForm({ ch, admin, apiReady }: { ch: Chan; admin: boolean; apiReady: boolean }) {
  const meta = CHANNELS[ch.key as ChannelKey];
  const [f, setF] = useState({ ...ch, slots: ch.slots.join(", ") });
  const { pending, act } = useAct();
  return (
    <div className="pad stack" style={{ gap: 10 }}>
      <div className="row">
        <label className="row" style={{ gap: 6 }}>
          <button type="button" className="sw" role="switch" aria-checked={f.enabled} disabled={!admin} onClick={() => setF({ ...f, enabled: !f.enabled })} />启用
        </label>
        {meta.publish === "api" ? (
          <label className="row" style={{ gap: 6 }} title={apiReady ? "" : "API 还没配置"}>
            <button type="button" className="sw" role="switch" aria-checked={f.autopost} disabled={!admin} onClick={() => setF({ ...f, autopost: !f.autopost })} />低风险自动发布
          </label>
        ) : <span className="muted" style={{ fontSize: 12 }}>只能人工发布：agent 写好、到点提醒、人去发</span>}
      </div>
      <div className="form-grid">
        <label className="field"><span>账号</span><input className="input sm" value={f.handle} placeholder={ch.key === "x" ? "@simreal_ai" : "账号名"} disabled={!admin} onChange={(e) => setF({ ...f, handle: e.target.value })} /></label>
        <label className="field"><span>时区</span><input className="input sm" value={f.tz} disabled={!admin} onChange={(e) => setF({ ...f, tz: e.target.value })} /></label>
        <label className="field"><span>发布时段</span><input className="input sm" value={f.slots} placeholder="08:30, 12:30" disabled={!admin} onChange={(e) => setF({ ...f, slots: e.target.value })} /></label>
        <label className="field"><span>每天最多</span><input className="input sm" type="number" min={1} value={f.daily_cap} disabled={!admin} onChange={(e) => setF({ ...f, daily_cap: Number(e.target.value) })} /></label>
        <label className="field"><span>最小间隔（分钟）</span><input className="input sm" type="number" min={0} value={f.min_gap_minutes} disabled={!admin} onChange={(e) => setF({ ...f, min_gap_minutes: Number(e.target.value) })} /></label>
      </div>
      <label className="field"><span>备注</span><input className="input sm" value={f.notes} disabled={!admin} onChange={(e) => setF({ ...f, notes: e.target.value })} /></label>
      {admin ? <div><button className="btn sm pri" disabled={pending} onClick={() => act(() => saveChannel(ch.key, f))}>保存</button></div> : null}
    </div>
  );
}

/* ───────── settings ───────── */

export function AutopilotControl({ mode, admin, cooloff }: { mode: string; admin: boolean; cooloff: number }) {
  const { pending, act } = useAct();
  const opts: [string, string, string][] = [
    ["off", "全人工", "所有稿子都等人批准"],
    ["dry_run", "演练", `低风险稿子照常排期，冷静期 ${cooloff} 分钟后只记录「本应发出」，不真发`],
    ["on", "自动驾驶", `低风险稿子冷静期 ${cooloff} 分钟后自动发出`],
  ];
  return (
    <div className="stack" style={{ gap: 8 }}>
      <div className="seg">
        {opts.map(([k, l]) => (
          <button key={k} aria-pressed={mode === k} disabled={!admin || pending} onClick={() => act(() => setAutopilot(k))}>{l}</button>
        ))}
      </div>
      <small className="muted">{opts.find((o) => o[0] === mode)?.[2]}</small>
    </div>
  );
}

export function BrandForm({ v }: { v: { voice: string; positioning: string; not_yet: string; cooloff_minutes: number; workspace_name: string } }) {
  const [f, setF] = useState(v);
  const { pending, act } = useAct();
  return (
    <div className="pad stack">
      <div className="form-grid">
        <label className="field"><span>工作区名称</span><input className="input sm" value={f.workspace_name} onChange={(e) => setF({ ...f, workspace_name: e.target.value })} /></label>
        <label className="field"><span>冷静期（分钟）</span><input className="input sm" type="number" min={30} value={f.cooloff_minutes} onChange={(e) => setF({ ...f, cooloff_minutes: Number(e.target.value) })} /><small>低风险稿子最早多久之后发出，期间可以取消</small></label>
      </div>
      <label className="field"><span>语气（来自 STYLE.md）</span><textarea className="textarea" style={{ minHeight: 140 }} value={f.voice} onChange={(e) => setF({ ...f, voice: e.target.value })} /></label>
      <label className="field"><span>定位</span><textarea className="textarea" style={{ minHeight: 200 }} value={f.positioning} onChange={(e) => setF({ ...f, positioning: e.target.value })} /></label>
      <label className="field"><span>绝不能说的话（我们还没有的东西）</span><textarea className="textarea" style={{ minHeight: 120 }} value={f.not_yet} onChange={(e) => setF({ ...f, not_yet: e.target.value })} /></label>
      <div><button className="btn pri sm" disabled={pending} onClick={() => act(() => saveBrand(f))}>保存</button></div>
    </div>
  );
}

const POLICY_FIELDS: [string, string, string][] = [
  ["confidential", "保密名单", "供应商、买家、合作方、个人的名字。出现就拦下，不能发。每行一个"],
  ["absolutes", "绝对化用语", "出现就拦下（不对外说绝对安全）"],
  ["customerClaims", "客户声明", "出现就转人工（我们还没有付费客户）"],
  ["sensitive", "敏感话题", "价格、融资、法务、合规、承诺：出现就转人工"],
  ["hype", "夸张用词", "出现就转人工"],
  ["allowedDomains", "允许的链接域名", "其他域名的链接转人工"],
  ["allowedNumbers", "不用入库的数字", "例如 24/7。其余数字必须来自事实库"],
];

export function PolicyForm({ policy }: { policy: Record<string, string[]> }) {
  const [f, setF] = useState<Record<string, string>>(Object.fromEntries(POLICY_FIELDS.map(([k]) => [k, (policy[k] ?? []).join("\n")])));
  const { pending, act } = useAct();
  return (
    <div className="pad stack">
      <div className="grid2">
        {POLICY_FIELDS.map(([k, l, h]) => (
          <label key={k} className="field">
            <span>{l}</span>
            <textarea className="textarea" style={{ minHeight: k === "hype" || k === "sensitive" ? 160 : 100, fontSize: 12.5 }} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} />
            <small>{h}</small>
          </label>
        ))}
      </div>
      <div><button className="btn pri sm" disabled={pending} onClick={() => act(() => savePolicy(f as never))}>保存审稿规则</button></div>
    </div>
  );
}

export function WebhookForm({ v, admin }: { v: { feishu: string; slack: string; wecom: string }; admin: boolean }) {
  const [f, setF] = useState(v);
  const { pending, act } = useAct();
  return (
    <div className="pad stack" style={{ gap: 8 }}>
      {([["feishu", "Lark / 飞书群机器人"], ["slack", "Slack Incoming Webhook"], ["wecom", "企业微信群机器人"]] as const).map(([k, l]) => (
        <label key={k} className="field"><span>{l}</span><input className="input sm" value={f[k]} disabled={!admin} placeholder="https://…" onChange={(e) => setF({ ...f, [k]: e.target.value })} /></label>
      ))}
      <div className="row">
        {admin ? <button className="btn pri sm" disabled={pending} onClick={() => act(() => saveWebhooks(f))}>保存</button> : null}
        <ActionButton className="btn sm" action={testNotify}>发测试消息</ActionButton>
        <ActionButton className="btn sm" action={sendReport}>现在发周报</ActionButton>
      </div>
    </div>
  );
}

export function PillarForm({ p, onDone }: { p?: { key: string; label: string; audience: string; description: string; channels: string[] }; onDone?: () => void }) {
  const [f, setF] = useState(p ?? { key: "", label: "", audience: "", description: "", channels: ["x"] });
  const { pending, act } = useAct();
  return (
    <div className="stack" style={{ gap: 8 }}>
      <div className="form-grid">
        <label className="field"><span>key</span><input className="input sm" value={f.key} disabled={Boolean(p)} onChange={(e) => setF({ ...f, key: e.target.value })} /></label>
        <label className="field"><span>名称</span><input className="input sm" value={f.label} onChange={(e) => setF({ ...f, label: e.target.value })} /></label>
        <label className="field"><span>读者</span><input className="input sm" value={f.audience} onChange={(e) => setF({ ...f, audience: e.target.value })} /></label>
      </div>
      <textarea className="textarea" style={{ minHeight: 70 }} placeholder="讲什么、不讲什么" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} />
      <ChannelPicker value={f.channels} onChange={(channels) => setF({ ...f, channels })} />
      <div className="row">
        <button className="btn pri sm" disabled={pending} onClick={() => act(() => savePillar(f), (r) => r.ok && onDone?.())}>保存</button>
        {p ? <ActionButton className="btn sm ghost danger" action={() => archivePillar(p.key)} confirm="归档这个支柱？">归档</ActionButton> : null}
      </div>
    </div>
  );
}

export function PillarEdit({ p }: { p: { key: string; label: string; audience: string; description: string; channels: string[] } }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button className="btn sm ghost" onClick={() => setOpen(true)}>编辑</button>
      {open ? <Dialog title={`支柱：${p.label}`} onClose={() => setOpen(false)} wide><PillarForm p={p} onDone={() => setOpen(false)} /></Dialog> : null}
    </>
  );
}

export function ToastOnMount({ text }: { text: string }) {
  useEffect(() => toast(text), [text]);
  return null;
}
