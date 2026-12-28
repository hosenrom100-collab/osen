"use client";

import type { CSSProperties, KeyboardEvent, MouseEvent, ReactNode } from "react";
import { DAY_FULL, Session } from "@/lib/workshops/types";
import { dayOf, shortDate } from "@/lib/workshops/dates";
import { FOOD_NOTE, FoodLine, joinNames } from "@/lib/workshops/foodDuty";
import { hm, rowsOf } from "@/lib/workshops/boardRows";

// The לוז board: a blue-framed card per day, a time column, parallel items as small cards side by side,
// staff in red-brown, spaces in green, the day's team in a footer. Kept deliberately plain.
// Inline styles only: the share page turns it into an image with html2canvas, which cannot read Tailwind's colours.
export const BOARD = {
  INK: "#1f2937", SOFT: "#6b7280", BLUE: "#1e40af", BLUE_INK: "#1e3a8a", FRAME: "#93c5fd", ROW_LINE: "#dbe7f7",
  ROW_BG: "#f6f9fe", BAND_BG: "#eef3fb", QUIET_BG: "#f3f4f6", MINI_LINE: "#bfd4ee", STAFF: "#9a3412", ROOM: "#15803d",
  FOOT_BG: "#fff7ed", FOOT_LINE: "#fdba74", PICK: "#2563eb",
  FOOD_BG: "#fef3c7", FOOD_LINE: "#f59e0b", FOOD_INK: "#78350f",
};
const C = BOARD;
// Print the blue headers and tinted rows as they are on screen (browsers drop backgrounds by default).
export const PRINT_EXACT: CSSProperties = { WebkitPrintColorAdjust: "exact", printColorAdjust: "exact" };
// A scroll box is never split across pages, so on paper the sideways scroll is turned off; "today" means nothing on paper.
const PRINT_CSS = `@media print {
  .lz-scroll { overflow: visible !important; }
  .lz-day { break-inside: avoid; page-break-inside: avoid; border: 1.5px solid ${BOARD.FRAME} !important; }
  .lz-today { display: none !important; }
  .lz-time { width: 70px !important; font-size: 13.5px !important; }
}`;

export interface BoardDay {
  date: string;
  sessions: Session[];
  closure?: { reason?: string } | null;
  /** Extra footer lines under the team (e.g. the duty instructor). */
  notes?: string[];
  /** Who is on food duty that day, per group: a strip under the day's header. */
  food?: FoodLine[];
  /** Staff ids on approved absence that day: not listed in the day's team. */
  away?: string[];
}

interface Props {
  days: BoardDay[];
  staff: { id: string; name: string }[];
  locations: { id: string; name: string }[];
  /** Group ids in order: in a row of parallel cards a group keeps its side. */
  groupOrder?: string[];
  /** Participant names to list on an item (the share page, when asked for). */
  namesOf?: (s: Session) => string[];
  /** Makes items clickable (the calendar opens the activity). */
  onOpen?: (s: Session, e: MouseEvent | KeyboardEvent) => void;
  /** The item under the pointer (the calendar copies it with Ctrl+C). */
  onHover?: (s: Session | null) => void;
  /** Which items open (default: all, when onOpen is given). */
  canOpen?: (s: Session) => boolean;
  selectedId?: string | null;
  /** Today's card gets a stronger frame. */
  today?: string;
  /** Click on a day's header (the calendar opens that day). */
  onDay?: (date: string) => void;
  /** Something to put at the end of a day's header (e.g. an add button). */
  dayAction?: (date: string) => ReactNode;
  /** Opens a group's food duty; also shows a prompt (never on paper) where nobody is set yet. */
  onFood?: (unitId: string, date: string) => void;
  /** Lets wide weeks scroll sideways on a computer instead of squeezing the days. */
  scroll?: boolean;
  empty?: string;
}

export function ScheduleBoard({ days, staff, locations, groupOrder = [], namesOf, onOpen, onHover, canOpen = () => true, selectedId, today, onDay, dayAction, onFood, scroll, empty = "אין פעילות מתוכננת." }: Props) {
  const roomOf = (id?: string) => (id ? locations.find(l => l.id === id)?.name || "" : "");
  const staffNames = (s: Session) => s.staffIds.map(id => staff.find(p => p.id === id)?.name || "").filter(Boolean).map(n => n.split(" ")[0]);
  const groupRank = (s: Session) => (s.groupIds.length === 1 ? groupOrder.indexOf(s.groupIds[0]) : -1);

  if (!days.some(d => d.sessions.length || d.closure)) {
    return <div style={{ padding: "24px 0", textAlign: "center", color: C.SOFT }}>{empty}</div>;
  }

  // Click/keyboard props for an item when the board is interactive.
  const act = (s: Session) => ({
    ...(onHover ? { onMouseEnter: () => onHover(s), onMouseLeave: () => onHover(null) } : {}),
    ...actOpen(s),
  });
  const actOpen = (s: Session) => onOpen && canOpen(s) ? {
    role: "button", tabIndex: 0, "aria-label": `${s.workshopName} ${hm(s.start)}–${hm(s.end)}`,
    onClick: (e: MouseEvent) => { e.stopPropagation(); onOpen(s, e); },
    onKeyDown: (e: KeyboardEvent) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onOpen(s, e); } },
  } : {};
  const picked = (s: Session): CSSProperties => (selectedId && selectedId === s.id ? { outline: `2px solid ${C.PICK}`, outlineOffset: -2 } : {});
  const pointer = (s: Session): CSSProperties => (onOpen && canOpen(s) ? { cursor: "pointer" } : {});

  // One activity: a full row, or (mini) a small card among parallel ones.
  const item = (s: Session, { mini = false, quiet = false }: { mini?: boolean; quiet?: boolean } = {}) => {
    const cancelled = s.kind === "cancelled";
    const room = roomOf(s.locationId);
    const who = s.fixedBlock ? "" : staffNames(s).join(" + ");
    const own = namesOf ? namesOf(s) : [];
    const name = <span style={{ textDecoration: cancelled ? "line-through" : "none" }}>{s.workshopName}</span>;
    if (mini) {
      return (
        <div key={s.id} {...act(s)} style={{ background: "#ffffff", border: `1px solid ${C.MINI_LINE}`, borderRadius: 7, padding: "4px 8px 6px", fontSize: 13, lineHeight: 1.4, opacity: cancelled ? 0.6 : 1, minWidth: 0, ...pointer(s), ...picked(s) }}>
          {/* A small card has no room for a tag: a cancelled one is struck through and faded. */}
          <div dir="ltr" style={{ fontSize: 11, color: C.SOFT, textAlign: "left", whiteSpace: "nowrap" }}>{hm(s.start)}–{hm(s.end)}</div>
          <div style={{ fontWeight: 800, fontSize: 14 }}>{name}</div>
          {who && <div style={{ color: C.STAFF }}>{who}</div>}
          {room && <div style={{ color: C.ROOM }}>{room}</div>}
          {s.note && <div style={{ color: C.SOFT }}>{s.note}</div>}
          {own.length > 0 && <div style={{ marginTop: 2 }}><span style={{ fontWeight: 700 }}>משתתפים ({own.length}): </span>{own.join(", ")}</div>}
        </div>
      );
    }
    return (
      <div style={{ lineHeight: 1.5, opacity: cancelled ? 0.6 : 1 }}>
        <span style={{ fontWeight: quiet ? 500 : 800, fontSize: 15, color: quiet ? C.SOFT : C.INK }}>{name}</span>
        {s.note && <span style={{ color: C.ROOM, fontSize: 14 }}> ({s.note})</span>}
        {cancelled && <span style={{ marginInlineStart: 6, fontSize: 11, fontWeight: 700, padding: "0 6px", borderRadius: 5, background: "#fde2e2", color: "#b42318", whiteSpace: "nowrap" }}>בוטל</span>}
        {(who || room) && (
          <div style={{ fontSize: 14 }}>
            {who && <span style={{ color: C.STAFF }}>{who}</span>}{who && room ? <span style={{ color: C.SOFT }}> · </span> : null}{room && <span style={{ color: C.ROOM }}>{room}</span>}
          </div>
        )}
        {own.length > 0 && <div style={{ fontSize: 13, marginTop: 2 }}><span style={{ fontWeight: 700 }}>משתתפים ({own.length}): </span>{own.join(", ")}</div>}
      </div>
    );
  };

  const n = days.length;
  const cols = n <= 1 ? "" : scroll ? "md:[grid-template-columns:var(--cols-scroll)]"
    : n === 2 ? "md:[grid-template-columns:var(--cols)]" : n === 3 ? "md:grid-cols-2 lg:[grid-template-columns:var(--cols)]" : "md:grid-cols-2 xl:[grid-template-columns:var(--cols)]";
  return (
    <div className={scroll && n > 1 ? "lz-scroll md:overflow-x-auto" : ""} style={PRINT_EXACT}>
      <style>{PRINT_CSS}</style>
      {/* On paper: up to three days a row (as on the printed לוז), a day never split across pages. */}
      <div className={`grid gap-3 items-start ${cols} print:[grid-template-columns:var(--cols-print)]`}
        style={{ "--cols": `repeat(${n}, minmax(0, 1fr))`, "--cols-scroll": `repeat(${n}, minmax(340px, 1fr))`, "--cols-print": `repeat(${Math.min(n, 3)}, minmax(0, 1fr))` } as CSSProperties}>
        {days.map(day => {
          const team = [...new Set(day.sessions.filter(s => s.kind !== "cancelled" && !s.fixedBlock)
            .flatMap(s => staffNames({ ...s, staffIds: s.staffIds.filter(id => !day.away?.includes(id)) })))];
          const food = day.closure ? [] : (day.food || []).filter(l => l.names.length || onFood);
          const foodSet = food.some(l => l.names.length);
          const notes = (day.notes || []).filter(Boolean);
          const isToday = today === day.date;
          return (
            <div key={day.date} data-date={day.date} className="lz-day" style={{ border: `${isToday ? 2.5 : 1.5}px solid ${isToday ? C.BLUE : C.FRAME}`, borderRadius: 10, overflow: "hidden", background: "#ffffff", breakInside: "avoid", color: C.INK }}>
              <div style={{ background: C.BLUE, color: "#ffffff", display: "flex", alignItems: "center", gap: 6, padding: "7px 10px" }}>
                <div onClick={onDay ? () => onDay(day.date) : undefined} role={onDay ? "button" : undefined} tabIndex={onDay ? 0 : undefined}
                  onKeyDown={onDay ? (e: KeyboardEvent) => { if (e.key === "Enter") onDay(day.date); } : undefined}
                  style={{ flex: 1, textAlign: "center", fontWeight: 700, fontSize: 18, cursor: onDay ? "pointer" : undefined }}>
                  יום {DAY_FULL[dayOf(day.date)]} • {shortDate(day.date)}{isToday && <span className="lz-today"> · היום</span>}
                </div>
                {dayAction?.(day.date)}
              </div>
              {food.length > 0 && (
                <div className={foodSet ? undefined : "no-print"} style={{ background: foodSet ? C.FOOD_BG : "#ffffff", borderBottom: `2px solid ${foodSet ? C.FOOD_LINE : C.ROW_LINE}`, padding: "8px 12px", lineHeight: 1.5 }}>
                  {food.map(l => {
                    const open = onFood && (() => onFood(l.unitId, day.date));
                    return (
                      <div key={l.unitId} className={l.names.length ? undefined : "no-print"} {...(open ? {
                        role: "button", tabIndex: 0, title: "עדכון תורני האוכל", onClick: open,
                        onKeyDown: (e: KeyboardEvent) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); open(); } },
                      } : {})} style={{ cursor: open ? "pointer" : undefined }}>
                        {l.names.length > 0
                          ? <><span style={{ fontSize: 14, color: C.FOOD_INK }}>🍽️ תורני האוכל{l.label ? ` · ${l.label}` : ""}: </span><span style={{ fontWeight: 800, fontSize: 17 }}>{joinNames(l.names)}</span></>
                          : <span style={{ fontSize: 13, color: C.SOFT, textDecoration: "underline" }}>קביעת תורני אוכל{l.label ? ` · ${l.label}` : ""}</span>}
                      </div>
                    );
                  })}
                  {foodSet && <div style={{ fontSize: 12.5, color: C.FOOD_INK, marginTop: 2 }}>{FOOD_NOTE}</div>}
                </div>
              )}
              {day.closure && <div style={{ padding: 12, background: C.QUIET_BG, fontWeight: 700 }}>{day.closure.reason || "אין פעילות"}</div>}
              {!day.closure && !day.sessions.length && <div style={{ padding: 12, color: C.SOFT, fontSize: 14 }}>אין פעילות</div>}
              {rowsOf(day.sessions).map((row, i) => {
                const one = row.items.length === 1 ? row.items[0] : undefined;
                const cards = one ? [] : [...row.items].sort((a, b) => groupRank(a) - groupRank(b) || a.start.localeCompare(b.start));
                const quiet = !!one?.band;
                // A meal / break / transport comes from the program's schedule settings, not from the activities.
                const fixedHint = one?.fixedBlock ? `${one.workshopName}: קבוע בהגדרות הלוז של התוכנית${onOpen && canOpen(one) ? " · לחיצה לעריכה" : ""}` : undefined;
                return (
                  <div key={i} {...(one ? act(one) : {})} title={fixedHint}
                    style={{ display: "flex", gap: 10, padding: "7px 10px", borderTop: i || day.closure ? `1px solid ${C.ROW_LINE}` : "none", background: one?.band ? (quiet ? C.QUIET_BG : C.BAND_BG) : cards.length ? C.ROW_BG : "#ffffff", ...(one ? { ...pointer(one), ...picked(one) } : {}) }}>
                    <div dir="ltr" className="lz-time" style={{ width: 86, flexShrink: 0, textAlign: "right", fontWeight: 700, fontSize: 15, color: C.BLUE_INK, lineHeight: 1.5, whiteSpace: "nowrap" }}>{hm(row.start)}–{hm(row.end)}</div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      {one && item(one, { quiet })}
                      {cards.length > 0 && (
                        <div style={{ display: "grid", gridTemplateColumns: `repeat(${Math.min(cards.length, 2)}, minmax(0, 1fr))`, gap: 6 }}>
                          {cards.map(s => item(s, { mini: true }))}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
              {(team.length > 0 || notes.length > 0) && (
                <div style={{ borderTop: `3px solid ${C.FOOT_LINE}`, background: C.FOOT_BG, padding: "8px 12px", fontSize: 14, lineHeight: 1.6 }}>
                  {team.length > 0 && <div><span style={{ fontWeight: 800, color: C.STAFF }}>צוות: </span>{team.join(", ")}</div>}
                  {notes.map((t, i) => <div key={i}>{t}</div>)}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** The board's heading: "לו״ז …" and the week, with the colour key. */
export function BoardHeading({ title, sub, legend = true }: { title: string; sub: string; legend?: boolean }) {
  return (
    <div style={{ padding: "0 4px 12px", ...PRINT_EXACT }}>
      <div style={{ fontSize: 26, fontWeight: 800, color: C.BLUE_INK, lineHeight: 1.2 }}>לו״ז {title}</div>
      <div style={{ fontSize: 14, color: C.SOFT, marginTop: 4 }}>
        {sub}{legend && <> · <span style={{ color: C.STAFF }}>צוות</span> · <span style={{ color: C.ROOM }}>מרחב</span></>}
      </div>
    </div>
  );
}
