"use client";

import { useMemo, useRef, useState } from "react";
import Link from "next/link";
import { addDays, parseISO } from "date-fns";
import { CalendarDays, ChevronLeft, ChevronRight, Copy, Download, Printer, Send } from "lucide-react";
import { MiniCalendar } from "@/components/workshops/MiniCalendar";
import { RoleGuard } from "@/components/auth/RoleGuard";
import { PageSkeleton } from "@/components/ui/Skeleton";
import { groupHue, hueStyle } from "@/lib/workshops/colors";
import { firstNames, participantsOf } from "@/lib/workshops/people";
import { dayOf, shortDate, toISO, weekDates, weekStartOf } from "@/lib/workshops/dates";
import { DAY_FULL, Session, staffChangeLabel } from "@/lib/workshops/types";
import { useScheduleData } from "@/lib/workshops/useScheduleData";
import { dutyText, instructorsLine, isBreakfast } from "@/lib/workshops/duties";
import { btnGhost, btnPrimary, fieldCls } from "@/components/workshops/Dialog";

const readParam = (k: string) => { try { return new URLSearchParams(window.location.search).get(k) || ""; } catch { return ""; } };
const live = (s: Session) => s.kind !== "cancelled" && s.kind !== "moved-away";

// The card below uses inline styles only: html2canvas cannot read the modern colour functions Tailwind emits.
const INK = "#1f2937", SOFT = "#6b7280";
// The weekly board: a blue-framed card per day, staff in red-brown, spaces in green.
const BLUE = "#1e40af", BLUE_INK = "#1e3a8a", FRAME = "#93c5fd", ROW_LINE = "#dbe7f7", ROW_BG = "#f6f9fe", BAND_BG = "#eef3fb", QUIET_BG = "#f3f4f6";
const MINI_LINE = "#bfd4ee", STAFF_C = "#9a3412", ROOM_C = "#15803d", FOOT_BG = "#fff7ed", FOOT_LINE = "#fdba74";
const hm = (t: string) => t.replace(/^0/, "");

// Items that overlap in time share one row; their cards sit side by side in it.
type Row = { start: string; end: string; items: Session[] };
function rowsOf(list: Session[]): Row[] {
  const rows: Row[] = [];
  for (const s of [...list].sort((a, b) => a.start.localeCompare(b.start) || b.end.localeCompare(a.end))) {
    const last = rows[rows.length - 1];
    if (last && s.start < last.end) { last.items.push(s); if (s.end > last.end) last.end = s.end; }
    else rows.push({ start: s.start, end: s.end, items: [s] });
  }
  return rows;
}

export default function DaySharePage() {
  const [date, setDate] = useState(() => readParam("date") || toISO(new Date()));
  const [programId, setProgramId] = useState(() => readParam("program"));
  const [groupId, setGroupId] = useState(() => readParam("group"));
  const [withNames, setWithNames] = useState(true);
  const [withStaffEvents, setWithStaffEvents] = useState(false); // team-only events stay out of what is shared with participants
  const [range, setRange] = useState<"day" | "week">(() => (readParam("range") === "week" ? "week" : "day"));
  const [calOpen, setCalOpen] = useState(false);
  const [toast, setToast] = useState("");
  const cardRef = useRef<HTMLDivElement>(null);
  const sharing = useRef(false); // one image per tap, even if the button is pressed twice
  // A day, or the Sunday-to-Saturday week that contains it.
  const dates = useMemo(() => (range === "day" ? [date] : weekDates(weekStartOf(parseISO(date)))), [date, range]);
  const { refs, workshops, closures, patients, duties, sessions: built, loading } = useScheduleData(dates);

  const program = refs?.programs.find(p => p.id === programId);
  const programGroups = useMemo(() => refs?.groups.filter(g => g.programId === programId) || [], [refs, programId]);
  const group = programGroups.find(g => g.id === groupId);

  const sessions = useMemo(() => {
    if (!refs) return [];
    let list = built;
    if (programId) list = list.filter(s => s.programId === programId);
    // Keep whole-program entries plus those of the chosen group.
    if (groupId) list = list.filter(s => s.groupIds.length === 0 || s.groupIds.includes(groupId));
    return list;
  }, [refs, built, programId, groupId]);

  const closureOf = (d: string) => closures.find(c => c.date === d && (c.programIds.length === 0 || !programId || c.programIds.includes(programId)));
  // One block per day; in a week, days with nothing to show are left out.
  const byDay = dates
    .map(d => ({ date: d, closure: closureOf(d), list: sessions.filter(s => s.date === d && s.kind !== "moved-away") }))
    .filter(x => range === "day" || x.list.length > 0 || x.closure);

  const roomOf = (id?: string) => refs?.locations.find(l => l.id === id)?.name || "";
  const staffOf = (s: Session) => s.staffIds.map(id => refs?.staff.find(p => p.id === id)?.name || "").filter(Boolean).map(n => n.split(" ")[0]).join(", ");
  const groupsOf = (s: Session) => s.groupIds.map(id => refs?.groups.find(g => g.id === id)?.name || "").filter(Boolean).join(", ");
  const wById = useMemo(() => new Map(workshops.map(w => [w.id, w])), [workshops]);

  // A workshop with its own hand-picked participants lists them on its own line; the rest share one list.
  const customOf = (s: Session) => !!wById.get(s.workshopId)?.participantIds?.length;
  const ownNames = (s: Session) => (customOf(s) && live(s) && !s.fixedBlock ? firstNames(participantsOf(s, wById.get(s.workshopId), patients)) : []);

  // Participants of the day, by group (first names only).
  const attendees = useMemo(() => {
    const seen = new Map<string, (typeof patients)[number]>();
    sessions.filter(s => live(s) && !s.fixedBlock && !customOf(s)).forEach(s => participantsOf(s, wById.get(s.workshopId), patients).forEach(p => seen.set(p.id, p)));
    const all = [...seen.values()];
    if (!programGroups.length || group) return [{ label: group?.name || "", names: firstNames(all) }].filter(x => x.names.length);
    const out = programGroups.map(g => ({ label: g.name, names: firstNames(all.filter(p => p.groupIds.includes(g.id))) })).filter(x => x.names.length);
    const loose = all.filter(p => !p.groupIds.some(id => programGroups.some(g => g.id === id)));
    if (loose.length) out.push({ label: "", names: firstNames(loose) });
    return out;
  }, [sessions, patients, wById, programGroups, group]);
  const total = attendees.reduce((n, g) => n + g.names.length, 0);

  const title = [program?.name || "כל התוכניות", group?.name].filter(Boolean).join(" · ");
  const instructorsOf = (d: string) => (refs ? instructorsLine(program ? [program] : refs.programs, d, duties, refs.staff) : undefined);
  const dayName = (d: string) => `יום ${DAY_FULL[dayOf(d)]} ${shortDate(d)}`;
  const dayTitle = range === "day" ? dayName(date) : `שבוע ${shortDate(dates[0])} – ${shortDate(dates[6])}`;

  const changeText = (s: Session) =>
    s.kind === "cancelled" ? "בוטל" : s.kind === "moved-away" ? `הוזז ל-${shortDate(s.change!.newDate!)}` : s.kind === "moved-in" ? "הוזז אלינו" :
    s.kind === "extra" ? "מפגש נוסף" : s.change?.newStart || s.change?.newEnd ? "שעה שונתה" : s.change?.staffIds ? staffChangeLabel(s) : "";

  // One text per audience: participants get what/when/where, staff also see who leads it.
  const byGroup = !group && programGroups.length > 1;
  const buildText = (forStaff: boolean) => {
    const lines = [`*${title}*`, dayTitle, ""];
    byDay.forEach((day, i) => {
      if (range === "week") lines.push(`${i ? "\n" : ""}*${dayName(day.date)}*`);
      if (day.closure) lines.push(day.closure.reason || "אין פעילות");
      else if (instructorsOf(day.date)) lines.push(instructorsOf(day.date)!);
      const shown = day.list.filter(s => forStaff || withStaffEvents || s.audience !== "staff");
      const line = (s: Session, perGroup: boolean) => {
        const shared = perGroup && !s.band && s.groupIds.length !== 1;
        const extra = [forStaff && !s.fixedBlock ? staffOf(s) : "", roomOf(s.locationId), !group && !perGroup ? groupsOf(s) : ""].filter(Boolean).join(" · ");
        const ch = changeText(s);
        lines.push(`${s.start}–${s.end}  ${s.workshopName}${shared ? " (משותף)" : ""}${extra ? ` (${extra})` : ""}${ch ? ` — *${ch}*` : ""}`);
        if (s.duty) lines.push(`   ${dutyText(s.duty)}`);
        const own = withNames ? ownNames(s) : [];
        if (own.length) lines.push(`   משתתפים (${own.length}): ${own.join(", ")}`);
      };
      // Several groups, none picked: a separate schedule for each group (they rarely share), shared items in each.
      if (byGroup) {
        programGroups.forEach(g => {
          const mine = shown.filter(s => s.groupIds.length !== 1 || s.groupIds[0] === g.id);
          if (!mine.length) return;
          lines.push(`_${g.name}_`);
          mine.forEach(s => line(s, true));
        });
      } else shown.forEach(s => line(s, false));
    });
    if (withNames && total) {
      lines.push("", `*משתתפים (${total})*`);
      attendees.forEach(g => lines.push(`${g.label ? `${g.label}: ` : ""}${g.names.join(", ")}`));
    }
    return lines.join("\n");
  };

  const say = (m: string) => { setToast(m); setTimeout(() => setToast(""), 3500); };
  const copy = async (text: string) => { try { await navigator.clipboard.writeText(text); return true; } catch { return false; } };

  // WhatsApp cannot post into a chosen group from a link, so: copy, then open the group and paste.
  const shareTo = async (forStaff: boolean) => {
    const url = forStaff ? program?.staffGroupUrl : program?.participantsGroupUrl;
    const ok = await copy(buildText(forStaff));
    if (url) window.open(url, "_blank", "noopener");
    say(ok ? (url ? "ההודעה הועתקה. הדבק אותה בקבוצה שנפתחה." : "ההודעה הועתקה. לא הוגדר קישור לקבוצה בהגדרות הלוז של התוכנית.") : "לא הצלחתי להעתיק. סמן והעתק ידנית.");
  };

  const shareImage = async () => {
    if (!cardRef.current || sharing.current) return;
    sharing.current = true;
    try {
    const { default: html2canvas } = await import("html2canvas");
    const canvas = await html2canvas(cardRef.current, { scale: 2, backgroundColor: "#ffffff" });
    const blob: Blob | null = await new Promise(r => canvas.toBlob(r, "image/png"));
    if (!blob) return say("יצירת התמונה נכשלה.");
    const file = new File([blob], `לוז-${range === "week" ? "שבוע-" : ""}${date}.png`, { type: "image/png" });
    if (navigator.canShare?.({ files: [file] })) {
      try { await navigator.share({ files: [file] }); return; }
      catch (e) { if ((e as Error)?.name === "AbortError") return; /* cancelled: do not also download a second copy */ }
    }
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = file.name; a.click();
    URL.revokeObjectURL(a.href);
    say("התמונה נשמרה. אפשר לשלוח אותה בוואטסאפ.");
    } finally { sharing.current = false; }
  };

  if (loading || !refs) return <PageSkeleton />;

  const staffNames = (s: Session) => s.staffIds.map(id => refs?.staff.find(p => p.id === id)?.name || "").filter(Boolean).map(n => n.split(" ")[0]);
  // A group keeps its side in a row of parallel cards.
  const groupRank = (s: Session) => (s.groupIds.length === 1 ? programGroups.findIndex(g => g.id === s.groupIds[0]) : -1);
  const year = dates[0]?.slice(0, 4) || "";
  const headTitle = range === "day" ? `${dayName(date)}.${year}`
    : byDay.length ? `שבוע ${shortDate(byDay[0].date)}–${shortDate(byDay[byDay.length - 1].date)}.${year}` : dayTitle;

  // One activity: a full row, or (mini) a small card among parallel ones.
  const item = (s: Session, { mini = false, quiet = false }: { mini?: boolean; quiet?: boolean }) => {
    const cancelled = s.kind === "cancelled";
    const ch = changeText(s);
    const room = roomOf(s.locationId);
    const staff = s.fixedBlock ? "" : staffNames(s).join(" + ");
    const g = !group && s.groupIds.length === 1 && !s.band ? refs?.groups.find(x => x.id === s.groupIds[0]) : undefined;
    const gInk = g && refs ? hueStyle(groupHue(g.id, refs.groups, refs.programs) ?? 0).ink : SOFT;
    const own = withNames ? ownNames(s) : [];
    const badge = ch && <span style={{ marginInlineStart: 6, fontSize: 11, fontWeight: 700, padding: "0 6px", borderRadius: 5, background: cancelled ? "#fde2e2" : "#fff0c2", color: cancelled ? "#b42318" : "#8a5a00", whiteSpace: "nowrap" }}>{ch}</span>;
    const name = <span style={{ textDecoration: cancelled ? "line-through" : "none" }}>{s.workshopName}</span>;
    if (mini) {
      return (
        <div key={s.id} style={{ background: "#ffffff", border: `1px solid ${MINI_LINE}`, borderRadius: 7, padding: "4px 8px 6px", fontSize: 13, lineHeight: 1.4, opacity: cancelled ? 0.6 : 1, minWidth: 0 }}>
          <div dir="ltr" style={{ fontSize: 11, color: SOFT, textAlign: "left" }}>{hm(s.start)}–{hm(s.end)}</div>
          <div style={{ fontWeight: 800, fontSize: 14 }}>{name}{badge}</div>
          {g && <div style={{ fontSize: 11, fontWeight: 700, color: gInk }}>{g.name}</div>}
          {staff && <div style={{ color: STAFF_C }}>{staff}</div>}
          {room && <div style={{ color: ROOM_C }}>{room}</div>}
          {s.note && <div style={{ color: SOFT }}>{s.note}</div>}
          {own.length > 0 && <div style={{ marginTop: 2 }}><span style={{ fontWeight: 700 }}>משתתפים ({own.length}): </span>{own.join(", ")}</div>}
        </div>
      );
    }
    return (
      <div style={{ lineHeight: 1.5, opacity: cancelled ? 0.6 : 1 }}>
        <span style={{ fontWeight: quiet ? 500 : 800, fontSize: 15, color: quiet ? SOFT : INK }}>{name}</span>
        {s.note && <span style={{ color: ROOM_C, fontSize: 14 }}> ({s.note})</span>}
        {g && <span style={{ fontSize: 12, fontWeight: 700, color: gInk }}> · {g.name}</span>}
        {badge}
        {(staff || room) && (
          <div style={{ fontSize: 14 }}>
            {staff && <span style={{ color: STAFF_C }}>{staff}</span>}{staff && room ? <span style={{ color: SOFT }}> · </span> : null}{room && <span style={{ color: ROOM_C }}>{room}</span>}
          </div>
        )}
        {s.duty && <div style={{ fontSize: 14, fontWeight: 600 }}>{dutyText(s.duty)}</div>}
        {own.length > 0 && <div style={{ fontSize: 13, marginTop: 2 }}><span style={{ fontWeight: 700 }}>משתתפים ({own.length}): </span>{own.join(", ")}</div>}
      </div>
    );
  };



  const step = (dir: number) => setDate(toISO(addDays(new Date(`${date}T12:00:00`), dir * (range === "week" ? 7 : 1))));

  return (
    <RoleGuard allowedRoles={["admin", "manager", "instructor", "social_worker", "employee", "logistics"]} redirectTo="/">
      <style>{`@media print { aside, nav, .no-print { display: none !important; } @page { size: A4 ${range === "week" ? "landscape" : "portrait"}; margin: 10mm; } }`}</style>
      <div dir="rtl" className="min-h-screen bg-[#f3f4f1] text-[#1f2937] pb-24 md:pb-8">
        <div className="no-print bg-white border-b border-[#E5E7E0] px-3 py-2 flex flex-wrap items-center gap-2">
          <Link href="/schedule" className="text-sm underline ml-1">חזרה ליומן</Link>
          <select className={`${fieldCls} !w-auto !py-1.5`} value={programId} onChange={e => { setProgramId(e.target.value); setGroupId(""); }} aria-label="תוכנית">
            <option value="">כל התוכניות</option>
            {refs.programs.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          {programGroups.length > 1 && (
            <select className={`${fieldCls} !w-auto !py-1.5`} value={groupId} onChange={e => setGroupId(e.target.value)} aria-label="קבוצה">
              <option value="">כל הקבוצות</option>
              {programGroups.map(g => <option key={g.id} value={g.id}>{g.name}</option>)}
            </select>
          )}
          <div className="flex border border-[var(--border)] rounded-lg overflow-hidden" role="group" aria-label="טווח">
            {([["day", "יום"], ["week", "שבוע"]] as const).map(([k, l]) => (
              <button key={k} onClick={() => setRange(k)} aria-pressed={range === k}
                className={`px-3 py-1.5 text-sm ${range === k ? "bg-[var(--btn)] text-white font-bold" : "text-[#1f2937]/70 hover:bg-black/5"}`}>{l}</button>
            ))}
          </div>
          <div className="flex items-center relative">
            <button onClick={() => step(-1)} aria-label="הקודם" className="p-1.5 rounded-md hover:bg-black/5"><ChevronRight className="w-4 h-4" /></button>
            <button onClick={() => setCalOpen(o => !o)} aria-expanded={calOpen} aria-label="בחירה מלוח שנה"
              className="flex items-center gap-1.5 text-sm font-bold min-w-[9rem] justify-center px-2 py-1.5 rounded-md hover:bg-black/5">
              <CalendarDays className="w-4 h-4 opacity-60" />{dayTitle}
            </button>
            <button onClick={() => step(1)} aria-label="הבא" className="p-1.5 rounded-md hover:bg-black/5"><ChevronLeft className="w-4 h-4" /></button>
            {calOpen && (
              <>
                <div className="fixed inset-0 z-40" onClick={() => setCalOpen(false)} />
                <div className="absolute top-full mt-1 right-0 z-50">
                  <MiniCalendar value={date} range={range} onPick={iso => { setDate(iso); setCalOpen(false); }} />
                </div>
              </>
            )}
          </div>
          <label className="flex items-center gap-1.5 text-sm cursor-pointer"><input type="checkbox" checked={withNames} onChange={e => setWithNames(e.target.checked)} /> עם שמות משתתפים</label>
          <label className="flex items-center gap-1.5 text-sm cursor-pointer"><input type="checkbox" checked={withStaffEvents} onChange={e => setWithStaffEvents(e.target.checked)} /> כולל אירועי צוות</label>
        </div>

        <div className={`${range === "week" ? "max-w-[1400px]" : "max-w-md"} mx-auto px-3 pt-4`}>
          {/* The shareable card — inline styles only (layout classes are fine, colours are not). */}
          <div ref={cardRef} style={{ background: "#ffffff", borderRadius: 14, padding: "16px 14px 18px", color: INK }}>
            <div style={{ padding: "0 4px 12px" }}>
              <div style={{ fontSize: 26, fontWeight: 800, color: BLUE_INK, lineHeight: 1.2 }}>לו״ז {title}</div>
              <div style={{ fontSize: 14, color: SOFT, marginTop: 4 }}>
                {headTitle} · <span style={{ color: STAFF_C }}>צוות</span> · <span style={{ color: ROOM_C }}>מרחב</span>
              </div>
            </div>
            {byDay.every(d => d.list.filter(s => withStaffEvents || s.audience !== "staff").length === 0 && !d.closure) ? (
              <div style={{ padding: "24px 0", textAlign: "center", color: SOFT }}>אין פעילות מתוכננת {range === "week" ? "בשבוע זה" : "ליום זה"}.</div>
            ) : (
              <div className={`grid gap-3 items-start ${byDay.length <= 1 ? "" : byDay.length === 2 ? "md:[grid-template-columns:var(--cols)]" : byDay.length === 3 ? "md:grid-cols-2 lg:[grid-template-columns:var(--cols)]" : "md:grid-cols-2 xl:[grid-template-columns:var(--cols)]"} print:[grid-template-columns:var(--cols)]`}
                style={{ "--cols": `repeat(${byDay.length}, minmax(0, 1fr))` } as React.CSSProperties}>
                {byDay.map(day => {
                  const shown = day.list.filter(s => withStaffEvents || s.audience !== "staff");
                  const team = [...new Set(shown.filter(s => s.kind !== "cancelled" && !s.fixedBlock).flatMap(s => staffNames(s)))];
                  const duty = !day.closure ? instructorsOf(day.date) : undefined;
                  return (
                    <div key={day.date} style={{ border: `1.5px solid ${FRAME}`, borderRadius: 10, overflow: "hidden", background: "#ffffff", breakInside: "avoid" }}>
                      <div style={{ background: BLUE, color: "#ffffff", textAlign: "center", fontWeight: 700, fontSize: 18, padding: "7px 10px" }}>
                        יום {DAY_FULL[dayOf(day.date)]} • {shortDate(day.date)}
                      </div>
                      {day.closure && <div style={{ padding: "12px", background: QUIET_BG, fontWeight: 700 }}>{day.closure.reason || "אין פעילות"}</div>}
                      {!day.closure && !shown.length && <div style={{ padding: "12px", color: SOFT, fontSize: 14 }}>אין פעילות</div>}
                      {rowsOf(shown).map((row, i) => {
                        const labels = row.items.length > 1 ? row.items.filter(s => s.band) : [];
                        const cards = row.items.length > 1 ? row.items.filter(s => !s.band).sort((a, b) => groupRank(a) - groupRank(b) || a.start.localeCompare(b.start)) : [];
                        const one = row.items.length === 1 ? row.items[0] : undefined;
                        const quiet = !!one?.band && !one.duty && !isBreakfast(one);
                        return (
                          <div key={i} style={{ display: "flex", gap: 10, padding: "7px 10px", borderTop: i || day.closure ? `1px solid ${ROW_LINE}` : "none", background: one?.band ? (quiet ? QUIET_BG : BAND_BG) : cards.length ? ROW_BG : "#ffffff" }}>
                            <div dir="ltr" style={{ width: 86, flexShrink: 0, textAlign: "right", fontWeight: 700, fontSize: 15, color: BLUE_INK, lineHeight: 1.5, whiteSpace: "nowrap" }}>{hm(row.start)}–{hm(row.end)}</div>
                            <div style={{ flex: 1, minWidth: 0 }}>
                              {one && item(one, { quiet })}
                              {labels.map(s => (
                                <div key={s.id} style={{ color: ROOM_C, fontSize: 14, lineHeight: 1.5 }}>
                                  {s.workshopName}{s.note ? ` (${s.note})` : ""}{roomOf(s.locationId) ? ` · ${roomOf(s.locationId)}` : ""}
                                  {s.duty && <div style={{ color: INK, fontWeight: 600 }}>{dutyText(s.duty)}</div>}
                                </div>
                              ))}
                              {cards.length > 0 && (
                                <div style={{ display: "grid", gridTemplateColumns: `repeat(${Math.min(cards.length, 2)}, minmax(0, 1fr))`, gap: 6, marginTop: labels.length ? 4 : 0 }}>
                                  {cards.map(s => item(s, { mini: true }))}
                                </div>
                              )}
                            </div>
                          </div>
                        );
                      })}
                      {(team.length > 0 || duty) && (
                        <div style={{ borderTop: `3px solid ${FOOT_LINE}`, background: FOOT_BG, padding: "8px 12px", fontSize: 14, lineHeight: 1.6 }}>
                          {team.length > 0 && <div><span style={{ fontWeight: 800, color: STAFF_C }}>צוות: </span>{team.join(", ")}</div>}
                          {duty && <div style={{ fontWeight: 600 }}>{duty}</div>}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
            {withNames && total > 0 && (
              <div style={{ padding: "4px 6px 0", marginTop: 12 }}>
                <div style={{ fontWeight: 800, fontSize: 14, margin: "8px 0 6px", color: BLUE_INK }}>משתתפים ({total})</div>
                {attendees.map((g, i) => (
                  <div key={i} style={{ fontSize: 14, lineHeight: 1.6, marginBottom: 4 }}>
                    {g.label && <span style={{ fontWeight: 700 }}>{g.label}: </span>}{g.names.join(", ")}
                  </div>
                ))}
              </div>
            )}
          </div>
          </div>

          <div className="no-print max-w-md mx-auto px-3">
          <div className="no-print mt-4 grid grid-cols-2 gap-2">
            <button onClick={() => shareTo(false)} className={`${btnPrimary} flex items-center justify-center gap-1.5`}><Send className="w-4 h-4" />לקבוצת המשתתפים</button>
            <button onClick={() => shareTo(true)} className={`${btnPrimary} flex items-center justify-center gap-1.5`}><Send className="w-4 h-4" />לקבוצת הצוות</button>
            <button onClick={shareImage} className={`${btnGhost} flex items-center justify-center gap-1.5`}><Download className="w-4 h-4" />שתף כתמונה</button>
            <button onClick={async () => say((await copy(buildText(false))) ? "הטקסט הועתק." : "לא הצלחתי להעתיק.")} className={`${btnGhost} flex items-center justify-center gap-1.5`}><Copy className="w-4 h-4" />העתק טקסט</button>
            <button onClick={() => window.print()} className={`${btnGhost} flex items-center justify-center gap-1.5 col-span-2`}><Printer className="w-4 h-4" />הדפסה</button>
          </div>
          {program && !program.participantsGroupUrl && !program.staffGroupUrl && (
            <p className="no-print text-xs text-[#6b7280] mt-3">כדי שהכפתורים יפתחו את קבוצות הקהילה, מגדירים את הקישורים ביומן: תפריט ⋯ ← הגדרות לוז.</p>
          )}
          {toast && <p role="status" className="no-print fixed bottom-20 md:bottom-6 inset-x-0 mx-auto w-fit max-w-[90vw] bg-[#1f2937] text-white text-sm px-4 py-2 rounded-md">{toast}</p>}
        </div>
      </div>
    </RoleGuard>
  );
}
