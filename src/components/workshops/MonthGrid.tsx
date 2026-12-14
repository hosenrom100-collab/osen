"use client";

import { DAY_FULL, DAY_SHORT, Session } from "@/lib/workshops/types";
import { BOARD as C, PRINT_EXACT } from "@/components/workshops/ScheduleBoard";
import { hm } from "@/lib/workshops/boardRows";

/**
 * The month in the לוז style: a blue-framed table, a row per week, each day listing its activities in time order
 * (blue time, plain title); "עוד N" when they do not fit. Clicking a day opens its לוז; an activity opens the session.
 * Phones get plain dots instead of names (the cells are too narrow).
 */
export function MonthGrid({ dates, month, today, sessions, onOpen, onDay, closedOf, maxChips = 4 }: {
  dates: string[]; month: string; today: string; sessions: Session[];
  onOpen: (s: Session) => void; onDay: (date: string) => void;
  closedOf?: (date: string) => string | undefined; maxChips?: number;
}) {
  const byDay = new Map<string, Session[]>();
  sessions.filter(s => !s.band && !s.fixedBlock).forEach(s => byDay.set(s.date, [...(byDay.get(s.date) || []), s]));
  byDay.forEach(list => list.sort((a, b) => a.start.localeCompare(b.start) || a.workshopName.localeCompare(b.workshopName, "he")));
  const weeks = Array.from({ length: Math.ceil(dates.length / 7) }, (_, i) => dates.slice(i * 7, i * 7 + 7));
  const dayIdx = (d: string) => new Date(`${d}T12:00:00`).getDay();

  return (
    <div className="mx-3 md:mx-0" style={{ border: `1.5px solid ${C.FRAME}`, borderRadius: 10, overflow: "hidden", background: "#ffffff", color: C.INK, ...PRINT_EXACT }}>
      {/* "Today" means nothing on paper. */}
      <style>{`@media print { .lz-mtoday { outline: none !important; } .lz-mtoday-num { background: transparent !important; color: ${C.BLUE_INK} !important; } }`}</style>
      <div className="grid grid-cols-7" style={{ background: C.BLUE, color: "#ffffff" }}>
        {weeks[0]?.map(d => (
          <div key={d} className="text-center text-sm md:text-base font-bold py-1.5">
            <span className="md:hidden">{DAY_SHORT[dayIdx(d)]}</span><span className="hidden md:inline">{DAY_FULL[dayIdx(d)]}</span>
          </div>
        ))}
      </div>
      {weeks.map((week, wi) => (
        <div key={week[0]} className="grid grid-cols-7" style={{ borderTop: wi ? `1px solid ${C.ROW_LINE}` : "none" }}>
          {week.map((d, di) => {
            const list = byDay.get(d) || [];
            const out = d.slice(0, 7) !== month;
            const closed = closedOf?.(d);
            const isToday = d === today;
            return (
              <div key={d} className={`min-h-[4.5rem] md:min-h-[7.5rem] print:min-h-[5.6rem] p-1 flex flex-col gap-0.5 min-w-0 ${isToday ? "lz-mtoday" : ""}`}
                style={{ borderInlineStart: di ? `1px solid ${C.ROW_LINE}` : "none", background: out ? C.QUIET_BG : "#ffffff", outline: isToday ? `2px solid ${C.BLUE}` : undefined, outlineOffset: -2 }}>
                <button onClick={() => onDay(d)} title="פתיחת היום" aria-label={`פתיחת ${d}`}
                  className={`self-center md:self-start min-w-7 h-7 px-1.5 rounded-md text-[13px] font-bold tabular-nums hover:brightness-95 ${isToday ? "lz-mtoday-num" : ""}`}
                  style={isToday ? { background: C.BLUE, color: "#ffffff" } : { color: out ? C.SOFT : C.BLUE_INK }}>
                  {Number(d.slice(8))}
                </button>
                {closed && <span className="truncate text-[11px] text-center md:text-start px-1 rounded" style={{ background: C.QUIET_BG, color: C.SOFT }}>{closed}</span>}
                {/* Computer: time and name */}
                <div className="hidden md:flex flex-col min-w-0">
                  {list.slice(0, maxChips).map(s => {
                    const gone = s.kind === "cancelled";
                    return (
                      <button key={s.id} onClick={() => onOpen(s)} title={`${hm(s.start)}–${hm(s.end)} ${s.workshopName}`}
                        className="flex items-baseline gap-1 min-w-0 w-full rounded px-1 py-[1px] text-[12px] leading-snug text-start hover:bg-black/[0.04]"
                        style={{ opacity: gone ? 0.55 : 1 }}>
                        <span dir="ltr" className="tabular-nums shrink-0 font-bold" style={{ color: C.BLUE_INK }}>{hm(s.start)}</span>
                        <span className="truncate font-semibold" style={{ textDecoration: gone ? "line-through" : "none" }}>{s.workshopName}</span>
                      </button>
                    );
                  })}
                  {list.length > maxChips && (
                    <button onClick={() => onDay(d)} className="text-start px-1 text-[12px] font-semibold hover:underline" style={{ color: C.SOFT }}>עוד {list.length - maxChips}</button>
                  )}
                </div>
                {/* Phone: dots */}
                {list.length > 0 && (
                  <button onClick={() => onDay(d)} aria-label={`${list.length} פעילויות`} className="md:hidden flex flex-wrap justify-center gap-0.5 px-0.5">
                    {list.slice(0, 6).map(s => <span key={s.id} className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: C.BLUE, opacity: s.kind === "cancelled" ? 0.3 : 1 }} />)}
                    {list.length > 6 && <span className="text-[9px] leading-none" style={{ color: C.SOFT }}>+</span>}
                  </button>
                )}
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}
