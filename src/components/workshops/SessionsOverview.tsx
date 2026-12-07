"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { ChevronDown } from "lucide-react";
import { format, parseISO } from "date-fns";
import { he } from "date-fns/locale";
import { DAY_SHORT, Session } from "@/lib/workshops/types";
import { dayOf, shortDate } from "@/lib/workshops/dates";

const kindLabel = (s: Session) =>
  s.kind === "cancelled" ? "בוטל" : s.kind === "moved-away" ? "הוזז" : s.kind === "moved-in" ? "הוזז לכאן" : s.kind === "extra" ? "נוסף" : s.change ? "שונה" : "";
const gone = (s: Session) => s.kind === "cancelled" || s.kind === "moved-away";

/**
 * A workshop's sessions without the endless list: a summary line, the next few sessions, and only the
 * sessions that differ from the weekly pattern. The full list is one click away, folded by month.
 * Every row opens that day in the calendar, where it is edited.
 */
export function SessionsOverview({ sessions, today, nameOf, roomName, note }: {
  sessions: Session[]; today: string; nameOf: (id: string) => string; roomName: (id?: string) => string | undefined; note?: React.ReactNode;
}) {
  const [showAll, setShowAll] = useState(false);
  const [openMonths, setOpenMonths] = useState<Set<string>>(() => new Set([today.slice(0, 7)]));
  const live = sessions.filter(s => !gone(s));
  const past = live.filter(s => s.date < today).length;
  const upcoming = sessions.filter(s => s.date >= today && !gone(s));
  const exceptions = sessions.filter(s => s.date >= today && (s.kind !== "normal" || s.change));
  const shown = new Set(upcoming.slice(0, 4).map(s => s.id));
  const laterExceptions = exceptions.filter(s => !shown.has(s.id)); // each session appears once
  const months = useMemo(() => {
    const m = new Map<string, Session[]>();
    sessions.forEach(s => { const k = s.date.slice(0, 7); m.set(k, [...(m.get(k) || []), s]); });
    return [...m.entries()];
  }, [sessions]);

  const Row = ({ s }: { s: Session }) => (
    <li>
      <Link href={`/schedule?date=${s.date}&view=day&program=${s.programId}`} title="פתיחה ביומן"
        className={`py-1.5 px-1 -mx-1 rounded flex gap-3 tabular-nums hover:bg-[var(--foreground)]/[0.04] ${gone(s) ? "text-[var(--foreground)]/40" : ""}`}>
        <span className={`w-24 shrink-0 ${gone(s) ? "line-through" : ""}`}>יום {DAY_SHORT[dayOf(s.date)]} {shortDate(s.date)}</span>
        <span className={`w-24 shrink-0 ${gone(s) ? "line-through" : ""}`}><bdi dir="ltr">{s.start}–{s.end}</bdi></span>
        <span className="flex-1 min-w-0 truncate">{s.staffIds.map(nameOf).join(", ")}{roomName(s.locationId) ? ` · ${roomName(s.locationId)}` : ""}</span>
        {kindLabel(s) && <span className="text-xs px-1.5 rounded bg-amber-100 text-amber-800 h-fit">{kindLabel(s)}</span>}
      </Link>
    </li>
  );

  if (sessions.length === 0) return (
    <p className="text-sm text-[var(--foreground)]/50">אין מפגשים. בדוק שהסדנה פעילה, שיש לה מפגשים שבועיים ושהימים תואמים לימי הפעילות של התוכנית.</p>
  );
  return (
    <div className="space-y-4 text-sm">
      <p className="text-[var(--foreground)]/70">
        <span className="font-semibold text-[var(--foreground)] tabular-nums">{live.length}</span> מפגשים בסך הכול ·{" "}
        <span className="tabular-nums">{past}</span> עברו · <span className="tabular-nums">{upcoming.length}</span> קדימה
        {exceptions.length > 0 && <> · <span className="text-amber-700 tabular-nums">{exceptions.length} שינויים קרובים</span></>}
      </p>
      {note}
      {upcoming.length > 0 && (
        <div>
          <h3 className="text-xs font-bold text-[var(--foreground)]/55 mb-1">המפגשים הקרובים</h3>
          <ul className="divide-y divide-[var(--border-subtle)]">{upcoming.slice(0, 4).map(s => <Row key={s.id} s={s} />)}</ul>
        </div>
      )}
      {laterExceptions.length > 0 && (
        <div>
          <h3 className="text-xs font-bold text-[var(--foreground)]/55 mb-1">שינויים נוספים מהקבוע</h3>
          <ul className="divide-y divide-[var(--border-subtle)]">{laterExceptions.map(s => <Row key={s.id} s={s} />)}</ul>
        </div>
      )}
      <button onClick={() => setShowAll(v => !v)} className="text-xs font-semibold underline text-[var(--foreground)]/65">
        {showAll ? "הסתר את רשימת כל המפגשים" : `כל ${sessions.length} המפגשים לפי חודש`}
      </button>
      {showAll && (
        <div className="border border-[var(--border)] rounded-xl divide-y divide-[var(--border)]">
          {months.map(([m, list]) => {
            const open = openMonths.has(m);
            return (
              <div key={m}>
                <button onClick={() => setOpenMonths(o => { const n = new Set(o); if (n.has(m)) n.delete(m); else n.add(m); return n; })} aria-expanded={open}
                  className="w-full flex items-center gap-2 px-3 py-2 text-right hover:bg-[var(--foreground)]/[0.03]">
                  <ChevronDown className={`w-4 h-4 transition-transform ${open ? "" : "rotate-90"}`} />
                  <span className="font-semibold">{format(parseISO(`${m}-01`), "LLLL yyyy", { locale: he })}</span>
                  <span className="text-xs text-[var(--foreground)]/50 tabular-nums">{list.filter(s => !gone(s)).length} מפגשים</span>
                  {list.some(s => s.kind !== "normal" || s.change) && <span className="text-xs text-amber-700">· יש שינויים</span>}
                </button>
                {open && <ul className="px-3 pb-2 divide-y divide-[var(--border-subtle)]">{list.map(s => <Row key={s.id} s={s} />)}</ul>}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
