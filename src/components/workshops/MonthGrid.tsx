"use client";

import { DAY_FULL, DAY_SHORT, Session } from "@/lib/workshops/types";
import { hueStyle } from "@/lib/workshops/colors";

/**
 * Month at a glance (as in Google Calendar): a row per week, each day lists its activities as one-line chips
 * in time order; "+N" when they do not fit. Clicking the day number opens that day; a chip opens the session.
 * Phones get dots instead of chips (the cells are too narrow for names).
 */
export function MonthGrid({ dates, month, today, sessions, hueOf, dim, onOpen, onDay, closedOf, maxChips = 4 }: {
  dates: string[]; month: string; today: string; sessions: Session[];
  hueOf: (s: Session) => number; dim: (s: Session) => boolean;
  onOpen: (s: Session) => void; onDay: (date: string) => void;
  closedOf?: (date: string) => string | undefined; maxChips?: number;
}) {
  const byDay = new Map<string, Session[]>();
  sessions.filter(s => !s.band && !s.fixedBlock).forEach(s => byDay.set(s.date, [...(byDay.get(s.date) || []), s]));
  byDay.forEach(list => list.sort((a, b) => a.start.localeCompare(b.start) || a.workshopName.localeCompare(b.workshopName, "he")));
  const weeks = Array.from({ length: Math.ceil(dates.length / 7) }, (_, i) => dates.slice(i * 7, i * 7 + 7));

  return (
    <div className="rounded-none md:rounded-[14px] border-y md:border border-[var(--cal-frame)] bg-[var(--cal-surface)] overflow-hidden">
      <div className="grid grid-cols-7 border-b border-[var(--cal-frame)] text-center text-xs font-semibold text-[var(--cal-muted)]">
        {weeks[0]?.map(d => <div key={d} className="py-1.5"><span className="md:hidden">{DAY_SHORT[new Date(`${d}T12:00:00`).getDay()]}</span><span className="hidden md:inline">{DAY_FULL[new Date(`${d}T12:00:00`).getDay()]}</span></div>)}
      </div>
      {weeks.map(week => (
        <div key={week[0]} className="grid grid-cols-7 border-b last:border-b-0 border-[var(--cal-line-day)]">
          {week.map(d => {
            const list = byDay.get(d) || [];
            const out = d.slice(0, 7) !== month;
            const closed = closedOf?.(d);
            const isToday = d === today;
            return (
              <div key={d} className={`min-h-[4.5rem] md:min-h-[7.5rem] border-s first:border-s-0 border-[var(--cal-line-day)] p-1 flex flex-col gap-0.5 ${out ? "bg-[var(--cal-ink)]/[0.025]" : ""}`}>
                <button onClick={() => onDay(d)} title="פתיחת היום" aria-label={`פתיחת ${d}`}
                  className={`self-center md:self-start w-7 h-7 rounded-full text-[13px] font-semibold tabular-nums hover:bg-[var(--cal-ink)]/[0.07] ${isToday ? "bg-[var(--cal-now)] text-white hover:bg-[var(--cal-now)]" : out ? "text-[var(--cal-faint)]" : "text-[var(--cal-ink)]"}`}>
                  {Number(d.slice(8))}
                </button>
                {closed && <span className="truncate text-[10.5px] text-[var(--cal-faint)] text-center md:text-start">{closed}</span>}
                {/* Desktop: chips */}
                <div className="hidden md:flex flex-col gap-0.5 min-w-0">
                  {list.slice(0, maxChips).map(s => {
                    const t = hueStyle(hueOf(s));
                    const gone = s.kind === "cancelled";
                    return (
                      <button key={s.id} onClick={() => onOpen(s)} title={`${s.start}–${s.end} ${s.workshopName}`}
                        className={`flex items-center gap-1 min-w-0 w-full rounded px-1 py-[1px] text-[11.5px] leading-tight text-start hover:brightness-95 ${dim(s) ? "opacity-30" : ""}`}
                        style={{ backgroundColor: t.fill, color: t.ink }}>
                        <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ backgroundColor: t.bar }} />
                        <span className="tabular-nums shrink-0 opacity-75">{s.start}</span>
                        <span className={`truncate font-semibold ${gone ? "line-through opacity-60" : ""}`}>{s.workshopName}</span>
                      </button>
                    );
                  })}
                  {list.length > maxChips && (
                    <button onClick={() => onDay(d)} className="text-start px-1 text-[11.5px] font-semibold text-[var(--cal-muted)] hover:underline">עוד {list.length - maxChips}</button>
                  )}
                </div>
                {/* Phone: dots */}
                {list.length > 0 && (
                  <button onClick={() => onDay(d)} aria-label={`${list.length} פעילויות`} className="md:hidden flex flex-wrap justify-center gap-0.5 px-0.5">
                    {list.slice(0, 6).map(s => <span key={s.id} className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: hueStyle(hueOf(s)).bar, opacity: s.kind === "cancelled" ? 0.3 : 1 }} />)}
                    {list.length > 6 && <span className="text-[9px] leading-none text-[var(--cal-muted)]">+</span>}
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
