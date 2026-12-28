"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { db } from "@/lib/firebase/config";
import { collection, getDocs, query, where } from "firebase/firestore";
import { loadAbsences, loadPatients, loadRefs, PatientLite, Refs } from "./data";
import { AbsenceLite } from "./conflicts";
import { ActivityType, DEFAULT_TYPES, loadActivityTypes } from "./activityTypes";
import { Closure, SessionChange, Workshop } from "./types";
import { DailyDuty } from "./duties";
import { FoodDuty, weekOf } from "./foodDuty";
import { loadDuties } from "./foodDutyData";
import { buildSessions } from "./buildWeek";

/** Everything the schedule views need for a set of consecutive dates (a week, a month, or a single day). */
export function useScheduleData(dates: string[]) {
  const [refs, setRefs] = useState<Refs | null>(null);
  const [workshops, setWorkshops] = useState<Workshop[]>([]);
  const [changes, setChanges] = useState<SessionChange[]>([]);
  const [closures, setClosures] = useState<Closure[]>([]);
  const [absences, setAbsences] = useState<AbsenceLite[]>([]);
  const [patients, setPatients] = useState<PatientLite[]>([]);
  const [duties, setDuties] = useState<DailyDuty[]>([]);
  const [foodDuties, setFoodDuties] = useState<FoodDuty[]>([]);
  const [types, setTypes] = useState<ActivityType[]>(DEFAULT_TYPES);
  const [loading, setLoading] = useState(true);
  const first = dates[0], last = dates[dates.length - 1];

  const load = useCallback(async () => {
    const [r, wSnap, chSnap, clSnap, abs, pts, tps, dSnap, food] = await Promise.all([
      loadRefs(),
      getDocs(query(collection(db, "workshops"), where("endDate", ">=", first))),
      // array-contains-any takes at most 30 values: a month is read in chunks.
      Promise.all(Array.from({ length: Math.ceil(dates.length / 30) }, (_, i) => dates.slice(i * 30, i * 30 + 30))
        .map(chunk => getDocs(query(collection(db, "session_changes"), where("dates", "array-contains-any", chunk)))))
        .then(snaps => ({ docs: [...new Map(snaps.flatMap(s => s.docs).map(d => [d.id, d])).values()] })),
      getDocs(query(collection(db, "closures"), where("date", ">=", first), where("date", "<=", last))),
      loadAbsences(dates).catch(() => []),
      loadPatients(),
      loadActivityTypes(),
      getDocs(query(collection(db, "daily_duties"), where("date", ">=", first), where("date", "<=", last))).catch(() => null),
      loadDuties(weekOf(first), last).catch(() => []),
    ]);
    setFoodDuties(food);
    setTypes(tps);
    setRefs(r);
    setWorkshops(wSnap.docs.map(d => ({ id: d.id, ...d.data() } as Workshop)).filter(w => w.startDate <= last));
    setChanges(chSnap.docs.map(d => ({ id: d.id, ...d.data() } as SessionChange)));
    setClosures(clSnap.docs.map(d => ({ id: d.id, ...d.data() } as Closure)));
    setAbsences(abs);
    setPatients(pts);
    setDuties(dSnap ? dSnap.docs.map(d => ({ id: d.id, ...d.data() } as DailyDuty)) : []);
    setLoading(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [first, last]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- restores saved choices / loads external data once; nothing to derive during render
  useEffect(() => { load(); }, [load]);

  // Every session of the range: the one place the schedule is computed for the views.
  const sessions = useMemo(
    () => (refs ? buildSessions(dates, workshops, refs.programs, changes, closures, types) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [first, last, refs, workshops, changes, closures, types]);

  return { refs, types, workshops, changes, closures, absences, patients, duties, foodDuties, sessions, loading, reload: load };
}
