import { CHANNELS, KINDS, STATUS, type ChannelKey } from "@/lib/channels";
const PATHS: Record<string, string> = {
  home: '<path d="M2.5 7 8 2.5 13.5 7v6.5h-3.5V10h-4v3.5H2.5z"/>',
  feed: '<path d="M3 3.5h10M3 8h10M3 12.5h6"/>',
  trend: '<path d="M2 12 6 8l3 3 5-6"/><path d="M10.5 5H14v3.5"/>',
  brief: '<rect x="3" y="2.5" width="10" height="11" rx="1.5"/><path d="M5.5 5.5h5M5.5 8h5M5.5 10.5h3"/>',
  case: '<rect x="2.5" y="5" width="11" height="8" rx="1.5"/><path d="M6 5V3.5h4V5M2.5 8.5h11"/>',
  bulb: '<path d="M6 12h4M6.5 14h3M5 9.5a4 4 0 1 1 6 0c-.6.6-1 1.2-1 2H6c0-.8-.4-1.4-1-2z"/>',
  plug: '<path d="M6 2.5v3M10 2.5v3M4.5 5.5h7v2.5a3.5 3.5 0 0 1-7 0z"/><path d="M8 11.5v2"/>',
  gear: '<circle cx="8" cy="8" r="2"/><path d="M8 1.8v1.7M8 12.5v1.7M1.8 8h1.7M12.5 8h1.7M3.6 3.6l1.2 1.2M11.2 11.2l1.2 1.2M3.6 12.4l1.2-1.2M11.2 4.8l1.2-1.2"/>',
  alert: '<path d="M8 2.5 14 13H2z"/><path d="M8 6.5v3M8 11.2v.1"/>',
  copy: '<rect x="5" y="5" width="8.5" height="8.5" rx="1.5"/><path d="M3 10.5V3.5A1 1 0 0 1 4 2.5h6.5"/>',
  chev: '<path d="m6 4 4 4-4 4"/>',
  check: '<path d="m3.5 8.5 3 3 6-7"/>',
  arrow: '<path d="M3 8h10M9 4l4 4-4 4"/>',
  ext: '<path d="M9 2.5h4.5V7M13.5 2.5 7.5 8.5M11.5 9.5v3a1 1 0 0 1-1 1h-7a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1h3"/>',
  plus: '<path d="M8 3v10M3 8h10"/>',
  search: '<circle cx="7" cy="7" r="4.5"/><path d="m10.5 10.5 3 3"/>',
  x: '<path d="m4 4 8 8M12 4l-8 8"/>',
  out: '<path d="M6.5 2.5h-3a1 1 0 0 0-1 1v9a1 1 0 0 0 1 1h3M10.5 11l3-3-3-3M13.5 8H6"/>',
  trash: '<path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 8.5a1 1 0 0 0 1 1h3.8a1 1 0 0 0 1-1l.6-8.5"/>',
  edit: '<path d="M10.5 2.5 13.5 5.5 6 13H3v-3z"/>',
  star: '<path d="m8 2 1.8 3.8 4.2.5-3.1 2.9.8 4.1L8 11.3l-3.7 2 .8-4.1L2 6.3l4.2-.5z"/>',
  eyeoff: '<path d="M2.5 2.5l11 11M6.6 6.6a2 2 0 0 0 2.8 2.8M4.3 4.4C3 5.3 2 6.6 1.5 8c1.2 3 3.8 4.5 6.5 4.5 1.2 0 2.3-.3 3.3-.8M7 3.6c.3 0 .7-.1 1-.1 2.7 0 5.3 1.5 6.5 4.5-.3.8-.8 1.6-1.4 2.3"/>',
  play: '<path d="M5 3.5v9l7-4.5z"/>',
  bolt: '<path d="M9 1.5 3.5 9H8l-1 5.5L12.5 7H8z"/>',
  link: '<path d="M7 9a3 3 0 0 0 4.2 0l2-2a3 3 0 0 0-4.2-4.2l-.8.8M9 7a3 3 0 0 0-4.2 0l-2 2A3 3 0 0 0 7 13.2l.8-.8"/>',
  send: '<path d="M2.5 8 13.5 2.5 11 13.5 8 9z"/><path d="m8 9 5.5-6.5"/>',
  back: '<path d="M10 3.5 5.5 8l4.5 4.5"/>',
  layers: '<path d="m8 2.5 6 3-6 3-6-3z"/><path d="m2 8.5 6 3 6-3M2 11l6 3 6-3"/>',
  download: '<path d="M8 2.5v8M4.5 7 8 10.5 11.5 7M3 13.5h10"/>',
  shield: '<path d="M8 1.8 13 3.8v4c0 3-2.2 5.2-5 6.4-2.8-1.2-5-3.4-5-6.4v-4z"/>',
  pause: '<path d="M5.5 3.5v9M10.5 3.5v9"/>',
  cal: '<rect x="2.5" y="3.5" width="11" height="10" rx="1.5"/><path d="M2.5 6.5h11M5.5 2v3M10.5 2v3"/>',
  pen: '<path d="M10.5 2.5 13.5 5.5 6 13H3v-3z"/><path d="M9 4l3 3"/>',
  note: '<path d="M3 2.5h10v8l-3 3H3z"/><path d="M10 13.5v-3h3"/>',
};

export function Icon({ name, className = "i", style }: { name: string; className?: string; style?: React.CSSProperties }) {
  return <svg className={className} viewBox="0 0 16 16" style={style} aria-hidden="true" dangerouslySetInnerHTML={{ __html: PATHS[name] ?? "" }} />;
}

export function LogoMark({ size = 26 }: { size?: number }) {
  return (
    <span className="logo gtm" style={{ width: size, height: size, borderRadius: size * 0.27 }}>
      <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path d="M5 16.5 10 11l3.5 3.5L19 8" stroke="var(--on-primary)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M15 8h4v4" stroke="var(--on-primary)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </span>
  );
}



export function ChannelBadge({ channel, label }: { channel: string; label?: string }) {
  const m = CHANNELS[channel as ChannelKey] ?? { label: channel, abbr: channel.slice(0, 2).toUpperCase(), color: "#71717a" };
  return (
    <span className="ch" title={m.label}>
      <i style={{ background: m.color, color: m.color === "#ffe411" ? "#0b0b0f" : "#fff" }}>{m.abbr}</i>
      {label ?? m.label}
    </span>
  );
}

export function StatusTag({ status }: { status: string }) {
  const s = STATUS[status] ?? { label: status, cls: "s-todo", help: "" };
  return <span className={`tag ${s.cls}`} title={s.help}>{s.label}</span>;
}

export function KindTag({ kind }: { kind: string }) {
  const k = KINDS[kind];
  return <span className={`kind ${k?.lowRisk ? "k-insight" : "k-task"}`} title={k?.help}>{k?.label ?? kind}</span>;
}

export function RiskTag({ risk }: { risk: string }) {
  return risk === "low" ? <span className="kind k-insight" title="审稿闸判定可以自动发布">低风险</span> : <span className="kind k-update" title="需要人批准">需人审</span>;
}

export function timeAgo(iso: string | null | undefined, now = Date.now()) {
  if (!iso) return "—";
  const s = (now - new Date(iso).getTime()) / 1000;
  const a = Math.abs(s);
  const w = a < 60 ? "刚刚" : a < 3600 ? `${Math.floor(a / 60)} 分钟` : a < 86400 ? `${Math.floor(a / 3600)} 小时` : `${Math.floor(a / 86400)} 天`;
  if (w === "刚刚") return w;
  return s >= 0 ? `${w}前` : `${w}后`;
}

export function Empty({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <div className="empty">
      <b>{title}</b>
      {children ? <p>{children}</p> : null}
    </div>
  );
}
