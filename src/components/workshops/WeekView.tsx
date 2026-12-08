"use client";

import { useEffect, useRef, useState } from "react";
import { DAY_SHORT, Session, staffChangeLabel } from "@/lib/workshops/types";
import { dutyText } from "@/lib/workshops/duties";
import { dayOf, fromMin as fmtMin, shortDate, toMin } from "@/lib/workshops/dates";
import { MapPin, Plus } from "lucide-react";
import { hueStyle } from "@/lib/workshops/colors";
import { LINEAR_STEP, layoutDay, linearRows } from "@/lib/workshops/lanes";
import { guestIdsOf } from "@/lib/workshops/transferCore";

export interface Row { id: string; label: string; hue?: number; match: (s: Session) => boolean; closedReason: (date: string) => string | undefined }

export type Mode = "program" | "staff" | "space";

export interface Common {
  sessions: Session[];
  warnings: Map<string, string[]>;
  nameOf: (id: string) => string;
  roomOf: (id?: string) => string | undefined;
  groupsOf: (ids: string[]) => string;
  hueOf: (s: Session) => number;   // colour of a session, by the viewer's "colour by" choice
  typeLabel: (s: Session) => string | undefined; // name of the type when it is not a plain workshop
  dim: (s: Session) => boolean;    // faded while another legend item is highlighted
  countOf: (s: Session) => number | undefined; // headcount of a session, when known
  absentOf?: (s: Session) => number | undefined; // participants marked absent in a session, when any
  peekNames: (s: Session) => string[];          // first names of the people attending, for the hover peek
  programTag?: (s: Session) => string | undefined; // short program name, when cards of several programs share a column
  showGroups?: boolean; // show group names on sessions even in program mode
  onOpen: (s: Session) => void;
  onHover?: (s: Session | null) => void;             // the card under the pointer (for Ctrl+C)
  groupHue?: (groupId: string) => number | undefined; // a group's own colour (lane headers, tags)
  jointOf?: (s: Session) => boolean;                  // a session shared by several groups of a program
  soft?: Map<string, string[]>;                       // soft warnings: worth a look, not an error
}

/** What changed about a session, in words — shown as a tooltip on one small mark instead of a coloured badge. */
function changeNote(s: Session): string {
  if (s.kind === "moved-away") return `הוזז ל-${shortDate(s.change!.newDate!)}`;
  if (s.kind === "moved-in") return `הוזז מ-${shortDate(s.origDate!)}`;
  if (s.kind === "extra") return "מפגש נוסף";
  const parts: string[] = [];
  if (s.change?.staffIds) { const l = staffChangeLabel(s); if (l) parts.push(l); }
  if (s.change?.newStart || s.change?.newEnd) parts.push("שעה שונתה");
  if (s.change?.locationId !== undefined) parts.push("מרחב שונה");
  const guests = guestIdsOf(s).length;
  if (guests) parts.push(`+${guests} משתתפים מסדנה שבוטלה`);
  return parts.join(", ");
}

/** What a session card says, shared by the card itself and the hover peek. */
function facts(s: Session, mode: Mode, c: Common, groups?: boolean) {
  const dead = s.kind === "cancelled" || s.kind === "moved-away";
  const room = c.roomOf(s.locationId);
  const staffOnly = s.audience === "staff";
  const staff = mode !== "staff" && !s.fixedBlock ? s.staffIds.map(c.nameOf).join(", ") : "";
  const grp = groups || mode !== "program" || c.showGroups ? c.groupsOf(s.groupIds) : "";
  return { dead, room, staff, staffOnly, grp, count: dead ? undefined : c.countOf(s), absent: dead ? undefined : c.absentOf?.(s), special: dead ? undefined : c.typeLabel(s), note: changeNote(s), warn: c.warnings.get(s.id), soft: dead ? undefined : c.soft?.get(s.id), joint: !dead && !!c.jointOf?.(s) };
}

/**
 * A session card. Its height follows its content (the grid row grows), so nothing is ever cut off.
 * Order of importance: name, then when/where, then who, then the note; small tags at the bottom.
 */
function Card({ s, mode, c, groups, compact, tight }: { s: Session; mode: Mode; c: Common; groups?: boolean; compact?: boolean; tight?: boolean }) {
  const t = hueStyle(c.hueOf(s));
  const f = facts(s, mode, c, groups);
  const oneOff = s.kind === "extra" || s.kind === "moved-in";
  const showRoom = !!f.room && !f.dead && mode !== "space";
  const tag = c.programTag?.(s);
  const meta = [tag, f.staff ? (f.staffOnly ? `נוכחים: ${f.staff}` : f.staff) : "", f.joint ? "משותף" : f.grp].filter(Boolean).join(" · ");
  const hover = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [peek, setPeek] = useState<DOMRect | null>(null);
  const enter = (e: React.MouseEvent<HTMLElement>) => {
    const el = e.currentTarget;
    if (hover.current) clearTimeout(hover.current);
    hover.current = setTimeout(() => setPeek(el.getBoundingClientRect()), 280);
    c.onHover?.(s);
  };
  const leave = () => { if (hover.current) clearTimeout(hover.current); setPeek(null); c.onHover?.(null); };

  // Phone: every card the same shape (name, then one line of room / people / count). The rest is one tap away in the details.
  if (compact) {
    const flag = s.kind === "extra" ? "חד-פעמי" : s.kind === "moved-in" ? "הוזז" : "";
    const tagged = !f.joint && !f.dead && !!groups && s.groupIds.length === 1 && c.groupHue?.(s.groupIds[0]) !== undefined;
    const line = tagged || f.joint ? (f.staff ? (f.staffOnly ? `נוכחים: ${f.staff}` : f.staff) : "") : meta;
    return (
      <button onClick={() => c.onOpen(s)}
        aria-label={[`${s.start}–${s.end}`, s.workshopName, f.room && `מרחב ${f.room}`, f.staff, f.grp, f.count ? `${f.count} משתתפים${f.absent ? `, ${f.absent} חסרים` : ""}` : "", f.note, f.warn?.join(", ")].filter(Boolean).join(", ")}
        style={f.dead ? undefined : { backgroundColor: t.fill, color: t.ink, borderInlineStartColor: t.bar, borderInlineStartStyle: oneOff ? "dashed" : "solid" }}
        className={`flex flex-col justify-center w-full h-full min-h-[3.75rem] text-start rounded-md px-2.5 py-1.5 border-s-[3px] ${c.dim(s) ? "opacity-30" : ""} ${f.dead ? "bg-[var(--cal-ink)]/[0.04] text-[var(--cal-faint)] border-[var(--cal-line-day)]" : ""}`}>
        <span className="flex items-center gap-1.5 min-w-0">
          <span className={`flex-1 min-w-0 truncate text-[15px] font-bold leading-snug ${s.kind === "cancelled" ? "line-through" : ""}`}>{s.workshopName}</span>
          {f.warn && !f.dead && <span className="w-2 h-2 shrink-0 rounded-full bg-[var(--cal-now)]" aria-hidden />}
          {f.soft && !f.warn && <span className="w-2 h-2 shrink-0 rounded-full bg-[#e08a00]" aria-hidden />}
          {f.joint && <span className="shrink-0 px-1.5 rounded bg-white/90 text-[11px] font-semibold" style={{ color: t.ink }}>משותף</span>}
          {tagged && (
            <span className="shrink-0 inline-flex items-center gap-1 px-1.5 rounded bg-white/90 text-[11px] font-semibold text-[var(--cal-ink)]">
              <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: hueStyle(c.groupHue!(s.groupIds[0])!).bar }} />{c.groupsOf(s.groupIds)}
            </span>
          )}
          {s.kind === "cancelled" && <span className="shrink-0 text-xs font-bold text-[#b42318]">בוטל</span>}
          {flag && !f.dead && <span className="shrink-0 px-1.5 rounded bg-[#fff0c2] text-[11px] font-semibold text-[#6b4700]">{flag}</span>}
        </span>
        {!f.dead && (
          <span className="mt-0.5 flex items-center gap-1.5 min-w-0 text-xs">
            {showRoom && <span className="inline-flex items-center gap-1 shrink-0 max-w-[45%] px-1.5 rounded bg-white/80 font-bold" style={{ color: t.ink }}><MapPin className="w-3 h-3 shrink-0" /><span className="truncate">{f.room}</span></span>}
            {line && <span className="flex-1 min-w-0 truncate text-[var(--cal-muted)]">{line}</span>}
            {!line && <span className="flex-1" />}
            {f.count ? <span className="shrink-0 px-1.5 rounded bg-black/[0.06] tabular-nums font-semibold text-[var(--cal-muted)]">{f.count}{f.absent ? ` · ${f.absent} חסרים` : ""}</span> : null}
          </span>
        )}
      </button>
    );
  }

  // Desktop, Google Calendar style: name, then time · room. Who and the small tags appear only when the card is tall
  // enough to hold them (the wrapper is a size container); everything else is in the hover peek and the details.
  const tags = !f.dead && (f.special || oneOff || f.count);
  // Several groups in the column: a strip in the group's colour along the top tells whose card it is, even when the card is too narrow for its name.
  const gHue = groups && !f.dead && s.groupIds.length === 1 ? c.groupHue?.(s.groupIds[0]) : undefined;
  return (
    <>
      <button onClick={() => { leave(); c.onOpen(s); }} onMouseEnter={enter} onMouseLeave={leave} onPointerDown={leave}
        aria-label={[`${s.start}–${s.end}`, s.workshopName, f.room && `מרחב ${f.room}`, f.staff, f.grp, f.count ? `${f.count} משתתפים${f.absent ? `, ${f.absent} חסרים` : ""}` : "", f.note, f.warn?.join(", ")].filter(Boolean).join(", ")}
        style={f.dead ? undefined : { backgroundColor: t.fill, color: t.ink, borderInlineStartColor: t.bar, borderInlineStartStyle: oneOff ? "dashed" : "solid", boxShadow: gHue !== undefined ? `inset 0 3px 0 ${hueStyle(gHue).bar}` : undefined }}
        className={`block w-full h-full overflow-hidden text-start rounded-[6px] ring-1 ring-white ${tight ? "px-1.5 py-0 flex items-center" : "px-1 @[5rem]:px-2 py-1 flex flex-col justify-start"} border-s-[3px] @[5rem]:border-s-4 transition-[filter,opacity] hover:brightness-[0.96] focus-visible:outline-2 focus-visible:outline-[var(--accent)] ${c.dim(s) ? "opacity-30" : ""} ${f.dead ? "border border-dashed border-[var(--cal-line-day)] bg-white/70 text-[var(--cal-faint)]" : ""}`}>
        {tight ? (
          <span className="flex items-center gap-1.5 min-w-0 w-full text-[12px] leading-none">
            <span className={`truncate font-semibold ${s.kind === "cancelled" ? "line-through" : ""}`}>{s.workshopName}</span>
            <bdi dir="ltr" className="hidden @[6rem]:inline shrink-0 tabular-nums opacity-70">{s.start}</bdi>
            {f.warn && !f.dead && <span className="w-1.5 h-1.5 shrink-0 rounded-full bg-[var(--cal-now)]" />}
          </span>
        ) : <>
        <span className="flex items-start gap-1">
          <span className={`flex-1 min-w-0 text-[12px] @[6.5rem]:text-[13px] font-semibold leading-tight break-words line-clamp-3 @[8rem]:line-clamp-2 ${s.kind === "cancelled" ? "line-through" : ""}`}>{s.workshopName}</span>
          {f.warn && !f.dead && <span className="mt-1 w-2 h-2 shrink-0 rounded-full bg-[var(--cal-now)]" title={f.warn.join(", ")} />}
          {f.soft && !f.warn && <span className="mt-1 w-2 h-2 shrink-0 rounded-full bg-[#e08a00]" title={f.soft.join(", ")} />}
          {s.change && !s.change.published && <span className="mt-1 w-1.5 h-1.5 shrink-0 rounded-full bg-amber-500" title="שינוי שטרם פורסם" />}
        </span>
        <span className="block mt-0.5 truncate text-[11px] @[5rem]:text-[11.5px] leading-tight opacity-80">
          {s.kind === "cancelled" ? <span className="font-bold text-[#b42318]">בוטל · </span> : null}
          <bdi dir="ltr" className="tabular-nums">{s.start}<span className="hidden @[6.5rem]:inline">–{s.end}</span></bdi>
          {showRoom && <span className="hidden @[8rem]:inline"> · {f.room}</span>}
        </span>
        {meta && !f.dead && <span className="hidden [@container(min-height:60px)_and_(min-width:7rem)]:block mt-0.5 truncate text-[11.5px] leading-tight opacity-70">{meta}</span>}
        {s.note && !f.dead && <span className="hidden [@container(min-height:76px)_and_(min-width:8rem)]:block mt-0.5 truncate text-[11.5px] leading-tight italic opacity-70">{s.note}</span>}
        {tags && (
          <span className="hidden [@container(min-height:92px)_and_(min-width:9rem)]:flex mt-1 whitespace-nowrap flex-wrap items-center gap-1 text-[10.5px] font-semibold">
            {f.special && <span className="px-1.5 rounded bg-white/70">{f.special}</span>}
            {oneOff && <span className="px-1.5 rounded bg-[#fff0c2] text-[#6b4700]">{s.kind === "extra" ? "חד-פעמי" : "הוזז"}</span>}
            {f.count ? <span className="px-1.5 rounded bg-white/70 tabular-nums">{f.count} {f.staffOnly ? "בצוות" : "משתתפים"}{f.absent ? ` · ${f.absent} חסרים` : ""}</span> : null}
          </span>
        )}
        </>}
      </button>
      {peek && <Peek s={s} f={f} rect={peek} c={c} accent={t.bar} />}
    </>
  );
}

/** Hover card with everything about a session, untruncated (like Google Calendar's quick look). */
function Peek({ s, f, rect, c, accent }: { s: Session; f: ReturnType<typeof facts>; rect: DOMRect; c: Common; accent: string }) {
  const W = 288;
  const left = rect.left > W + 16 ? rect.left - W - 8 : Math.min(rect.right + 8, window.innerWidth - W - 8);
  const top = Math.min(Math.max(rect.top - 4, 8), window.innerHeight - 260);
  const names = c.peekNames(s);
  const rows: [string, string][] = [
    [f.staffOnly ? "נוכחים" : "מדריכים", s.staffIds.map(c.nameOf).join(", ")],
    ["קבוצות", c.groupsOf(s.groupIds)],
    ["מרחב", f.room || ""],
  ].filter(([, v]) => v) as [string, string][];
  return (
    <div role="tooltip" dir="rtl" className="fixed z-[80] pointer-events-none rounded-xl bg-white text-[var(--cal-ink)] border border-[var(--cal-frame)] shadow-[0_8px_28px_rgba(0,0,0,0.16)] p-3 text-start"
      style={{ left, top, width: W, borderInlineStart: `4px solid ${accent}` }}>
      <div className="text-[15px] font-bold leading-snug">{s.workshopName}</div>
      <div className="text-xs text-[var(--cal-muted)] tabular-nums mt-0.5">{s.date.split("-").reverse().slice(0, 2).join(".")} · <bdi dir="ltr">{s.start}–{s.end}</bdi>{f.special ? ` · ${f.special}` : ""}</div>
      <dl className="mt-2 space-y-1 text-[13px]">
        {rows.map(([k, v]) => <div key={k} className="flex gap-2"><dt className="w-14 shrink-0 text-[var(--cal-faint)]">{k}</dt><dd className="min-w-0 break-words">{v}</dd></div>)}
        {f.count ? <div className="flex gap-2"><dt className="w-14 shrink-0 text-[var(--cal-faint)]">{f.staffOnly ? "בצוות" : "משתתפים"}</dt><dd className="min-w-0 break-words">{f.count}{names.length ? ` · ${names.slice(0, 24).join(", ")}${names.length > 24 ? ` ועוד ${names.length - 24}` : ""}` : ""}</dd></div> : null}
        {s.note && <div className="flex gap-2"><dt className="w-14 shrink-0 text-[var(--cal-faint)]">הערה</dt><dd className="min-w-0 break-words">{s.note}</dd></div>}
        {f.note && <div className="flex gap-2"><dt className="w-14 shrink-0 text-[var(--cal-faint)]">שינוי</dt><dd>{f.note}</dd></div>}
      </dl>
      {f.soft && <ul className="mt-2 rounded-md bg-[#fff3dc] text-[#8a5a00] text-xs px-2 py-1.5 space-y-0.5">{f.soft.map(w => <li key={w}>{w}</li>)}</ul>}
      {f.warn && <ul className="mt-2 rounded-md bg-[#fde8e5] text-[#9b1c12] text-xs px-2 py-1.5 space-y-0.5">{f.warn.map(w => <li key={w}>{w}</li>)}</ul>}
    </div>
  );
}

/** Fixed daily entries (lunch, break, transport): a quiet hatched band, not a card. */
function BandCard({ s, c, groups, tight }: { s: Session; c: Common; groups?: boolean; tight?: boolean }) {
  const g = groups || c.showGroups ? c.groupsOf(s.groupIds) : "";
  const room = c.roomOf(s.locationId);
  const gHue = groups && s.groupIds.length === 1 ? c.groupHue?.(s.groupIds[0]) : undefined; // one group's meal among several groups: its strip
  return (
    <button onClick={() => c.onOpen(s)} style={gHue !== undefined ? { boxShadow: `inset 0 3px 0 ${hueStyle(gHue).bar}` } : undefined} title={`${s.start}–${s.end} ${s.workshopName}${g ? ` · ${g}` : ""}${room ? ` · ${room}` : ""}${s.duty ? ` · ${dutyText(s.duty)}` : ""}`}
      className={`flex flex-col ${tight ? "justify-center leading-tight py-0" : "justify-start"} w-full h-full overflow-hidden text-start rounded-md px-2.5 py-0.5 md:px-2 bg-[#f3f1ed] text-[var(--cal-muted)] text-xs md:text-[11px] ${c.dim(s) ? "opacity-30" : ""}`}>
      <span className={`flex ${tight ? "" : "flex-wrap"} items-center gap-x-1.5 min-w-0`}><span className="max-w-full truncate font-semibold">{s.workshopName}</span><bdi dir="ltr" className="shrink-0 tabular-nums">{s.start}–{s.end}</bdi></span>
      {!tight && (g || room) && <span className="block truncate">{[g, room].filter(Boolean).join(" · ")}</span>}
      {!tight && s.duty && <span className="block line-clamp-2 text-[var(--cal-ink)]/80">{dutyText(s.duty)}</span>}
    </button>
  );
}

function SessionCard({ s, mode, c, groups, compact, tight }: { s: Session; mode: Mode; c: Common; groups?: boolean; compact?: boolean; tight?: boolean }) {
  return s.band ? <BandCard s={s} c={c} groups={groups} tight={tight} /> : <Card s={s} mode={mode} c={c} groups={groups} compact={compact} tight={tight} />;
}

function useNowMinutes() {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    const tick = () => { const d = new Date(); setNow(d.getHours() * 60 + d.getMinutes()); };
    tick();
    const t = setInterval(tick, 60000);
    return () => clearInterval(t);
  }, []);
  return now;
}

export interface Column {
  id: string;
  date?: string;                      // the day this column is (week view); dragging sideways moves a session here
  header: React.ReactNode;
  sub?: string;                       // closure / absence note under the header
  sessions: Session[];
  today?: boolean;
  hue?: number;                       // the colour of the frame this column is (a program or group in day view): tints it and marks its header
  showGroups?: boolean;               // name the group on each card even when the column holds one group
  onAdd?: (start?: string, end?: string) => void; // the clicked time (or the dragged range), rounded to 15 minutes
  onHeader?: () => void;              // clicking the header (week view: opens that day)
  lanes?: { id: string; label: string; hue?: number }[]; // a program's groups: each gets its own share of the day, under its own sub-header
}

export interface DragApi {
  can: (s: Session) => boolean;
  onDrop: (s: Session, to: { date: string; start: string; end: string }, copy?: boolean) => void;
  conflict: (s: Session, to: { date: string; start: string; end: string }) => string | undefined;
}

/** Text selection off while dragging. Returns the previous value. (Kept outside the component: it touches the page, not React state.) */
function setUserSelect(v: string): string { const prev = document.body.style.userSelect; document.body.style.userSelect = v; return prev; }
const STEP = 15;

interface DragState {
  s: Session; mode: "move" | "resize"; x0: number; y0: number; started: boolean;
  grab: number;          // minutes between the session start and the time under the pointer when grabbing
  x: number; y: number;
  to: { date: string; start: string; end: string; col: number } | null;
}

/**
 * The desktop timetable, laid out as Google Calendar does: one linear time axis shared by every column, each column
 * one track of equal width, and sessions that overlap in time sharing the width side by side (see packDay). Quiet
 * bands (breaks, meals) lie behind the cards across the whole column.
 */
export function TimeGrid({ columns, mode, laneMin, corner, drag: dragApi, hourPx = 60, ...c }: Common & {
  columns: Column[]; mode: Mode; groupName: (id: string) => string; laneMin: number; corner?: string; drag?: DragApi;
  hourPx?: number;                    // height of one hour (zoom); 0 = fit the day to the screen height
}) {
  const now = useNowMinutes();
  const gridRef = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<DragState | null>(null);
  const dragRef = useRef<DragState | null>(null);
  const justDragged = useRef(false);
  const all = columns.flatMap(col => col.sessions);
  const { times } = linearRows(all);
  const t0 = times[0];
  // Fit: the day fills the height of the window below the grid's top (as when the whole day fits on screen in Google
  // Calendar), never so tight that a 15-minute break cannot hold a line, never sprawling.
  const [fitPx, setFitPx] = useState(72);
  const hours = (times[times.length - 1] - t0) / 60;
  useEffect(() => {
    if (hourPx) return;
    const measure = () => {
      const g = gridRef.current;
      if (!g) return;
      const top = g.getBoundingClientRect().top + window.scrollY;
      const head = g.querySelector<HTMLElement>("[data-col]")?.offsetHeight ?? 60;
      setFitPx(Math.round(Math.min(150, Math.max(72, (window.innerHeight - top - head - 24) / hours))));
    };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [hourPx, hours]);
  const PX_PER_MIN = (hourPx || fitPx) / 60;
  const rowPx = PX_PER_MIN * LINEAR_STEP;
  const HDR = 1;
  // Google layout: each column is one track; quiet bands (breaks, meals) lie behind, everything else is packed.
  // A band lies behind the whole column only when it is for everyone in it; a band of one group (its own lunch time)
  // is packed beside the other group's activities, so it does not look as if it were for all.
  // With group lanes (a program's groups in week view), each group has its own share of the day, as in the day view.
  // Lane widths: the same on every day of the week, by how many cards a group has side by side at most (damped), so
  // a group with three workshops at once gets more room than a group with one, and the days still line up.
  const laneW = (() => {
    const first = columns.map(col => layoutDay(col.sessions, col.lanes?.map(l => l.id)).laneCols);
    const n = Math.max(0, ...first.map(c => c.length));
    return Array.from({ length: n }, (_, i) => 1 + (Math.max(1, ...first.map(c => c[i] ?? 1)) - 1) * 0.4);
  })();
  const layouts = columns.map(col => layoutDay(col.sessions, col.lanes?.map(l => l.id), laneW));
  const laneFrom = (i: number) => laneW.slice(0, i).reduce((a, b) => a + b, 0) / laneW.reduce((a, b) => a + b, 0);
  // Mark the group on cards when one track holds sessions of several groups (lanes already say whose they are).
  const mixed = columns.map(col => !col.lanes?.length && (col.showGroups || new Set(col.sessions.filter(s => !s.band && s.groupIds.length === 1).map(s => s.groupIds[0])).size > 1));
  const hasLanes = columns.some(col => (col.lanes?.length ?? 0) > 1);

  const cols = `2.75rem repeat(${columns.length}, minmax(${laneMin}rem, 1fr))`;
  const rows = `auto repeat(${times.length - 1}, ${rowPx}px)`;

  // Pointer → clock time (rows are linear: one every 5 minutes).
  const timeAt = (y: number): number | null => {
    const first = gridRef.current?.querySelector<HTMLElement>("[data-trow='0']")?.getBoundingClientRect();
    return first ? t0 + (y - first.top) / PX_PER_MIN : null;
  };
  const colAt = (x: number): number => {
    const heads = [...(gridRef.current?.querySelectorAll<HTMLElement>("[data-col]") || [])];
    let best = 0, bestD = Infinity;
    heads.forEach((h, i) => {
      const r = h.getBoundingClientRect();
      const d = x < r.left ? r.left - x : x > r.right ? x - r.right : 0;
      if (d < bestD) { bestD = d; best = Number(h.dataset.col ?? i); }
    });
    return best;
  };
  const snap = (m: number) => Math.round(m / STEP) * STEP;
  const computeTo = (st: DragState, x: number, y: number): DragState["to"] => {
    const tp = timeAt(y);
    if (tp === null) return null;
    const dur = toMin(st.s.end) - toMin(st.s.start);
    const origin = Math.max(columns.findIndex(col => col.sessions.some(z => z.id === st.s.id)), 0);
    if (st.mode === "resize") {
      const start = toMin(st.s.start);
      const end = Math.min(1440, Math.max(start + STEP, snap(tp)));
      return { date: st.s.date, start: fmtMin(start), end: fmtMin(end === 1440 ? 1439 : end), col: origin };
    }
    const start = Math.min(1439 - dur, Math.max(0, snap(tp - st.grab)));
    const col = columns.some(col => col.date) ? colAt(x) : origin;
    return { date: columns[col]?.date ?? st.s.date, start: fmtMin(start), end: fmtMin(start + dur), col };
  };
  // The drag listeners live outside React's render, so they read the latest functions through refs kept up to date after each render.
  const computeRef = useRef(computeTo);
  const dropRef = useRef(dragApi?.onDrop);
  useEffect(() => { computeRef.current = computeTo; dropRef.current = dragApi?.onDrop; });

  const startDrag = (e: React.PointerEvent, s: Session, m: "move" | "resize") => {
    if (!dragApi?.can(s) || e.button !== 0) return;
    e.stopPropagation();
    const tp = timeAt(e.clientY) ?? toMin(s.start);
    const st: DragState = { s, mode: m, x0: e.clientX, y0: e.clientY, started: false, grab: tp - toMin(s.start), x: e.clientX, y: e.clientY, to: null };
    dragRef.current = st;
    setDrag(st);
  };

  // Drag on empty space to mark the time of a new event (as in Google Calendar); a plain click takes an hour.
  const [sel, setSel] = useState<{ col: number; a: number; b: number; moved: boolean } | null>(null);
  const selRef = useRef(sel);
  const startSel = (e: React.PointerEvent, k: number) => {
    if (e.button !== 0 || !columns[k]?.onAdd) return;
    const tp = timeAt(e.clientY);
    if (tp === null) return;
    const a = Math.floor(tp / STEP) * STEP;
    const st = { col: k, a, b: a + STEP, moved: false };
    selRef.current = st; setSel(st);
  };
  const selecting = sel !== null;
  const timeAtRef = useRef(timeAt);
  const columnsRef = useRef(columns);
  useEffect(() => { timeAtRef.current = timeAt; columnsRef.current = columns; });
  useEffect(() => {
    if (!selecting) return;
    const move = (e: PointerEvent) => {
      const st = selRef.current; const tp = timeAtRef.current(e.clientY);
      if (!st || tp === null) return;
      const b = Math.max(st.a + STEP, Math.ceil(tp / STEP) * STEP);
      if (b === st.b) return;
      const next = { ...st, b: Math.min(b, 1440), moved: true };
      selRef.current = next; setSel(next);
    };
    const up = () => {
      const st = selRef.current; selRef.current = null; setSel(null);
      if (!st) return;
      const add = columnsRef.current[st.col]?.onAdd;
      add?.(fmtMin(Math.min(1380, Math.max(0, st.a))), st.moved ? fmtMin(Math.min(1439, st.b)) : undefined);
    };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") { selRef.current = null; setSel(null); } };
    window.addEventListener("pointermove", move); window.addEventListener("pointerup", up); window.addEventListener("keydown", key);
    const prevSelect = setUserSelect("none");
    return () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); window.removeEventListener("keydown", key); setUserSelect(prevSelect); };
  }, [selecting]);

  const dragging = drag !== null;
  useEffect(() => {
    if (!dragging) return;
    const move = (e: PointerEvent) => {
      const st = dragRef.current;
      if (!st || (!st.started && Math.hypot(e.clientX - st.x0, e.clientY - st.y0) < 5)) return;
      const next = { ...st, started: true, x: e.clientX, y: e.clientY, to: computeRef.current(st, e.clientX, e.clientY) };
      dragRef.current = next; setDrag(next);
    };
    const end = (cancel: boolean, copy = false) => {
      const st = dragRef.current;
      dragRef.current = null; setDrag(null);
      if (!st?.started) return;
      justDragged.current = true;
      setTimeout(() => { justDragged.current = false; }, 60);
      const to = st.to;
      if (!cancel && to && (to.date !== st.s.date || to.start !== st.s.start || to.end !== st.s.end)) dropRef.current?.(st.s, { date: to.date, start: to.start, end: to.end }, copy && st.mode === "move");
    };
    const up = (e: PointerEvent) => end(false, e.ctrlKey || e.altKey);
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") end(true); };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("keydown", key);
    const prevSelect = setUserSelect("none");
    return () => {
      window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); window.removeEventListener("keydown", key);
      setUserSelect(prevSelect);
    };
  }, [dragging]);

  const top = (t: string) => (toMin(t) - t0) * PX_PER_MIN;
  const MIN_PX = 20; // a short item still holds one readable line; it may overlap the next item a little (as in Google Calendar)
  const height = (s: { start: string; end: string }) => Math.max((toMin(s.end) - toMin(s.start)) * PX_PER_MIN - 1, MIN_PX);
  const hasSub = columns.some(col => col.sub);
  const nowTop = now !== null && now >= t0 && now <= times[times.length - 1] ? (now - t0) * PX_PER_MIN : null;
  const GAP = 2; // px between side-by-side cards
  // On opening (once), bring the current time into view when it is on screen but below the fold, as Google Calendar does.
  const nowRef = useRef<HTMLDivElement>(null);
  const scrolled = useRef(false);
  useEffect(() => {
    const el = nowRef.current;
    if (scrolled.current || !el) return;
    scrolled.current = true;
    const r = el.getBoundingClientRect();
    if (r.top > window.innerHeight * 0.75 || r.top < 0) window.scrollBy({ top: r.top - window.innerHeight / 3, behavior: "smooth" });
  });

  return (
    <div className="hidden md:block lg:overflow-clip overflow-x-auto rounded-[14px] border border-[var(--cal-frame)] bg-[var(--cal-surface)]">
      <div ref={gridRef} className="grid min-w-max lg:min-w-0 relative" style={{ gridTemplateColumns: cols, gridTemplateRows: rows }}>
        {/* Invisible row anchor: where the first time row is, for pointer → time. */}
        <div data-trow={0} className="pointer-events-none" style={{ gridRow: HDR + 1, gridColumn: 1 }} />

        {/* Hour lines (solid) and half-hour lines (dotted) across all days; a tick joins them to the gutter. */}
        {times.slice(0, -1).map((t, i) => t % 30 === 0 && (
          <div key={`l${t}`} className={`pointer-events-none border-t ${t % 60 === 0 ? "border-[var(--cal-line-hour)]" : "border-dotted border-[var(--cal-line-day)]"}`} style={{ gridRow: HDR + 1 + i, gridColumn: "2 / -1" }} />
        ))}
        {times.slice(0, -1).map((t, i) => t % 60 === 0 && (
          <div key={`t${t}`} className="relative" style={{ gridRow: HDR + 1 + i, gridColumn: 1 }}>
            <span className={`absolute inset-x-0 top-0 ${i === 0 ? "translate-y-0.5" : "-translate-y-1/2"} text-center tabular-nums leading-none bg-[var(--cal-surface)] py-0.5 text-xs font-semibold text-[var(--cal-muted)]`}>{fmtMin(t)}</span>
          </div>
        ))}
        {columns.some(col => col.today) && nowTop !== null && (
          <div className="relative z-10 pointer-events-none" style={{ gridRow: `${HDR + 1} / -1`, gridColumn: 1 }}>
            <span className="absolute inset-x-0.5 -translate-y-1/2 text-center text-[10px] font-bold leading-none tabular-nums rounded bg-[var(--cal-now)] text-white py-0.5" style={{ top: nowTop }}>{fmtMin(now!)}</span>
          </div>
        )}

        <div className="sticky top-[3.25rem] z-20 bg-[var(--cal-surface)] border-b border-[var(--cal-frame)] flex items-end justify-center pb-1.5 text-[11px] font-semibold text-[var(--cal-faint)]"
          style={{ gridRow: 1, gridColumn: 1 }}>{corner}</div>
        {columns.map((col, k) => {
          const c1 = k + 2;
          const lay = layouts[k];
          const lanes = col.lanes && col.lanes.length > 1 ? col.lanes : null;
          return (
            <div key={col.id} className="contents">
              <div className="pointer-events-none border-s border-[var(--cal-line-day)]" style={{ gridRow: "1 / -1", gridColumn: c1 }} />
              {/* Header: neutral, as in Google Calendar; a frame (program / group) is marked by a thin line in its colour. */}
              <div data-col={k} className="sticky top-[3.25rem] z-20 bg-[var(--cal-surface)] px-2 pt-2 pb-2 text-center text-[var(--cal-ink)] border-b border-[var(--cal-frame)]"
                style={{ gridRow: 1, gridColumn: c1, ...(col.hue !== undefined ? { boxShadow: `inset 0 3px 0 hsl(${col.hue} 45% 56%)` } : {}) }}>
                {col.onHeader ? <button onClick={col.onHeader} title="פתיחת היום" className="rounded-lg px-2 -mx-2 hover:bg-[var(--cal-ink)]/[0.05] focus-visible:outline-2 focus-visible:outline-[var(--accent)]">{col.header}</button> : col.header}
                {hasSub && <div className="mt-1 min-h-[1.25rem]">{col.sub && <span className="inline-block max-w-full truncate px-2 rounded-full text-[11px] font-medium bg-[var(--cal-ink)]/[0.05] text-[var(--cal-muted)]">{col.sub}</span>}</div>}
                {hasLanes && (
                  <div className="mt-2 -mx-2 -mb-2 flex border-t border-[var(--cal-line-day)]">
                    {lanes?.map((l, i) => (
                      <span key={l.id} style={{ flexGrow: laneW[i] ?? 1, flexBasis: 0, ...(l.hue !== undefined ? { boxShadow: `inset 0 2px 0 ${hueStyle(l.hue).bar}` } : {}) }} className={`min-w-0 truncate px-1 pt-1 pb-1 text-[11.5px] font-semibold text-[var(--cal-muted)] ${i ? "border-s border-dashed border-[var(--cal-line-day)]" : ""}`}
                        title={l.label}>{l.label}</span>
                    ))}
                  </div>
                )}
              </div>

              {/* The day's body: empty space creates, cards sit on top at their time. */}
              <div className="relative" style={{ gridRow: `${HDR + 1} / -1`, gridColumn: c1 }}>
                {col.onAdd && (
                  <button onPointerDown={e => startSel(e, k)} onKeyDown={e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); col.onAdd?.(); } }}
                    aria-label="הוסף מפגש חד-פעמי" title="לחיצה על שעה ריקה יוצרת אירוע; גרירה בוחרת את משך הזמן"
                    className="absolute inset-0 cursor-cell hover:bg-[var(--cal-ink)]/[0.02] focus-visible:outline-2 focus-visible:outline-[var(--accent)]" />
                )}
                {/* Breaks and meals: a quiet band behind the cards, the full width of the day. */}
                {/* Lanes: a dashed line between groups. */}
                {lanes?.slice(1).map((l, i) => (
                  <div key={l.id} className="absolute inset-y-0 border-s border-dashed border-[var(--cal-line-day)] pointer-events-none" style={{ insetInlineStart: `${laneFrom(i + 1) * 100}%` }} />
                ))}
                {lay.back.map(s => (
                  <div key={s.id} className="absolute inset-x-0.5 z-[1] [container-type:size]" style={{ top: top(s.start), height: height(s) }}>
                    <SessionCard s={s} mode={mode} c={c} groups={mixed[k]} tight={(toMin(s.end) - toMin(s.start)) * PX_PER_MIN < 40} />
                  </div>
                ))}
                {lay.cards.map(({ s, key, left, width }) => {
                  const w = width * 100, start = left * 100;
                  return (
                    <div key={key} onPointerDown={e => startDrag(e, s, "move")}
                      onClickCapture={e => { if (justDragged.current) { e.stopPropagation(); e.preventDefault(); } }}
                      className={`group absolute z-[2] hover:z-[18] focus-within:z-[18] min-w-0 [container-type:size] ${dragApi?.can(s) ? "cursor-grab active:cursor-grabbing" : ""} ${drag?.started && drag.s.id === s.id ? "opacity-40" : ""}`}
                      style={{ top: top(s.start), height: height(s), insetInlineStart: `calc(${start}% + ${GAP}px)`, width: `calc(${w}% - ${GAP * 2}px)` }}>
                      <SessionCard s={s} mode={mode} c={c} groups={mixed[k]} tight={(toMin(s.end) - toMin(s.start)) * PX_PER_MIN < 40} />
                      {dragApi?.can(s) && (
                        <div onPointerDown={e => { e.stopPropagation(); startDrag(e, s, "resize"); }} title="גרור לשינוי משך"
                          className="absolute inset-x-3 bottom-0.5 h-1.5 rounded-full bg-black/30 cursor-ns-resize opacity-0 group-hover:opacity-100 z-[2]" />
                      )}
                    </div>
                  );
                })}
                {col.today && nowTop !== null && (
                  <div ref={nowRef} className="absolute inset-x-0 z-10 pointer-events-none flex items-center" style={{ top: nowTop }}>
                    <span className="w-2 h-2 -ms-1 rounded-full bg-[var(--cal-now)]" /><span className="flex-1 border-t-[1.5px] border-[var(--cal-now)]" />
                  </div>
                )}
                {sel && sel.col === k && (
                  <div className="absolute inset-x-0.5 z-[6] pointer-events-none rounded-md bg-[var(--btn)] text-white text-xs font-semibold px-2 py-1 shadow-md tabular-nums"
                    style={{ top: (sel.a - t0) * PX_PER_MIN, height: Math.max((sel.b - sel.a) * PX_PER_MIN, rowPx * 3) }}>
                    <span>אירוע חדש</span> <bdi dir="ltr">{fmtMin(sel.a)}–{fmtMin(Math.min(sel.b, 1439))}</bdi>
                  </div>
                )}
                {drag?.started && drag.to && drag.to.col === k && (
                  <div className="absolute inset-x-0.5 z-[6] pointer-events-none rounded-md border-2 border-dashed border-[var(--accent)] bg-[var(--accent-soft)]"
                    style={{ top: top(drag.to.start), height: height(drag.to) }} />
                )}
              </div>
            </div>
          );
        })}
      </div>
      {drag?.started && drag.to && (() => {
        const warn = dragApi?.conflict(drag.s, drag.to);
        const d = drag.to.date;
        return (
          <div className="fixed z-[60] pointer-events-none px-3 py-2 rounded-lg bg-[#243e58] text-white text-xs shadow-[0_8px_24px_rgba(0,0,0,0.3)] max-w-[16rem]" style={{ left: drag.x + 14, top: drag.y + 14 }} dir="rtl">
            <div className="font-bold text-[13px]">{drag.s.workshopName}</div>
            <div className="tabular-nums mt-0.5">{d !== drag.s.date ? `${shortDate(d)} · ` : ""}<bdi dir="ltr">{drag.to.start}–{drag.to.end}</bdi></div>
            {warn && <div className="mt-1 text-[#ffb4a8] font-semibold">{warn}</div>}
            {drag.mode === "move" && <div className="mt-1 opacity-70">Ctrl להעתקה</div>}
          </div>
        );
      })()}
    </div>
  );
}

/** Phones: one day at a time, everything in chronological order. */
export function DayAgenda({ dates, days, mode, today, selected, setSelected, globalClosure, dayNote, canEdit, onAdd, groupChips, groupPicked, onPickGroup, ...c }: Common & {
  dates: string[]; days: number[]; mode: Mode; today: string; rows?: unknown;
  selected: string; setSelected: (d: string) => void; globalClosure: (date: string) => string | undefined; dayNote?: (date: string) => string | undefined;
  canEdit: boolean; onAdd: (date: string) => void;
  groupChips?: { id: string; label: string; hue?: number }[]; groupPicked?: string; onPickGroup?: (id: string) => void;
}) {
  const cols = days.map(d => dates[d]);
  const [touchX, setTouchX] = useState<number | null>(null);
  // Days run right-to-left, so swiping left goes to the next day.
  const onTouchEnd = (x: number) => {
    if (touchX === null || Math.abs(x - touchX) < 60) return;
    const i = cols.indexOf(selected) + (x < touchX ? 1 : -1);
    if (i >= 0 && i < cols.length) setSelected(cols[i]);
    setTouchX(null);
  };
  const list = c.sessions.filter(s => s.date === selected).sort((a, b) => a.start.localeCompare(b.start) || a.end.localeCompare(b.end));
  const closure = globalClosure(selected);
  const now = useNowMinutes();
  const isToday = selected === today;
  const toM = toMin;
  const period = (t: string) => (toM(t) < 720 ? "בוקר" : toM(t) < 900 ? "צהריים" : "אחר הצהריים");
  // Consecutive sessions that run into each other (fixed meals/breaks stay on their own line).
  const bundles: Session[][] = [];
  let bundleEnd = "";
  for (const s of list) {
    const last = bundles[bundles.length - 1];
    if (last && !s.band && !last[0].band && s.start < bundleEnd) { last.push(s); if (s.end > bundleEnd) bundleEnd = s.end; }
    else { bundles.push([s]); bundleEnd = s.end; }
  }
  return (
    <div className="md:hidden" onTouchStart={e => setTouchX(e.touches[0].clientX)} onTouchEnd={e => onTouchEnd(e.changedTouches[0].clientX)}>
      {/* Day strip: weekday over a big date; today in a filled circle, the picked day in a soft pill. */}
      <div className="flex border-b border-[var(--cal-frame)] overflow-x-auto bg-white">
        {cols.map(date => {
          const on = selected === date, td = date === today;
          return (
            <button key={date} onClick={() => setSelected(date)} aria-pressed={on} aria-label={`יום ${DAY_SHORT[dayOf(date)]} ${shortDate(date)}`}
              className="flex-1 min-w-14 py-2 flex flex-col items-center gap-1">
              <span className={`text-xs font-medium ${on ? "text-[var(--cal-ink)]" : "text-[var(--cal-muted)]"}`}>{DAY_SHORT[dayOf(date)]}</span>
              <span className={`inline-flex items-center justify-center w-9 h-9 rounded-full text-base font-bold tabular-nums ${td ? "bg-[var(--accent)] text-white" : on ? "bg-[var(--cal-ink)]/[0.09] text-[var(--cal-ink)]" : "text-[var(--cal-ink)]"}`}>{date.slice(8).replace(/^0/, "")}</span>
            </button>
          );
        })}
      </div>
      {groupChips && onPickGroup && (
        <div className="flex gap-1.5 px-3 pt-2.5 overflow-x-auto" role="group" aria-label="קבוצה">
          {[{ id: "", label: "כל הקבוצות", hue: undefined as number | undefined }, ...groupChips].map(g => {
            const on = (groupPicked || "") === g.id;
            return (
              <button key={g.id || "all"} onClick={() => onPickGroup(g.id)} aria-pressed={on}
                className={`shrink-0 h-8 px-3 rounded-full text-sm font-semibold border flex items-center gap-1.5 ${on ? "bg-[var(--cal-ink)] text-white border-[var(--cal-ink)]" : "bg-white text-[var(--cal-muted)] border-[var(--cal-frame)]"}`}>
                {g.hue !== undefined && <span className="w-2 h-2 rounded-full" style={{ backgroundColor: hueStyle(g.hue).bar }} />}{g.label}
              </button>
            );
          })}
        </div>
      )}
      {closure && <p className="mx-3 mt-3 px-3 py-2.5 text-sm font-medium text-[var(--cal-muted)] bg-[var(--cal-ink)]/[0.05] rounded-lg">{closure}</p>}
      {!closure && dayNote?.(selected) && <p className="mx-3 mt-3 px-3 py-2 text-sm font-medium text-[var(--cal-ink)] bg-[var(--cal-ink)]/[0.05] rounded-lg">{dayNote(selected)}</p>}
      <ul className="px-3 py-2">
        {bundles.map((b, bi) => {
          const first = b[0];
          const head = bi === 0 || period(bundles[bi - 1][0].start) !== period(first.start);
          const row = (s: Session) => {
            const done = isToday && now !== null && now >= toM(s.end);
            const live = isToday && now !== null && now >= toM(s.start) && now < toM(s.end);
            return (
              <div key={s.id} className="flex gap-2 items-stretch mb-1.5">
                <span dir="ltr" className={`w-12 shrink-0 pt-1.5 text-center tabular-nums leading-tight ${done ? "text-[var(--cal-faint)]" : "text-[var(--cal-ink)]"}`}>
                  <span className="block text-sm font-bold">{s.start}</span>
                  <span className="block text-xs font-medium text-[var(--cal-faint)]">{s.end}</span>
                  {live && <span className="mt-1 inline-block rounded bg-[var(--cal-now)] px-1 text-[10px] font-bold text-white">עכשיו</span>}
                </span>
                <div className={`flex-1 min-w-0 ${live ? "rounded-md ring-2 ring-[var(--cal-now)]/60" : ""}`}><SessionCard s={s} mode={mode} c={c} groups compact /></div>
              </div>
            );
          };
          const from = b.reduce((m, s) => (s.start < m ? s.start : m), b[0].start), to = b.reduce((m, s) => (s.end > m ? s.end : m), b[0].end);
          return (
            <li key={first.id}>
              {head && <div className="text-[11px] font-semibold text-[var(--cal-faint)] pt-3 pb-1.5 px-1">{period(first.start)}</div>}
              {b.length === 1 ? row(first) : (
                // Things that run at the same time are kept together, with a line that says so.
                <div className="mb-1.5 border-s-2 border-[var(--cal-ink)]/25 ps-2 -ms-1">
                  <div className="text-[11px] font-semibold text-[var(--cal-muted)] pb-1 tabular-nums"><span dir="ltr">{from}–{to}</span> · במקביל</div>
                  {b.map(row)}
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {list.length === 0 && !closure && <p className="px-4 py-10 text-sm text-center text-[var(--foreground)]/50">אין מפגשים ביום זה.</p>}
      {canEdit && (
        <div className="px-4 py-3">
          <button onClick={() => onAdd(selected)} className="flex items-center gap-1.5 text-sm font-bold text-[var(--accent)]"><Plus className="w-4 h-4" /> הוסף מפגש חד-פעמי ליום זה</button>
        </div>
      )}
    </div>
  );
}

