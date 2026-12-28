"use client";

import { useId, useState } from "react";
import { HelpCircle } from "lucide-react";

const ITEMS: [string, string][] = [
  ["מי בתורנות?", "שני משתתפים מכל קבוצה, לכל ימי הפעילות של אותו שבוע. בכל שבוע שניים אחרים."],
  ["איך קובעים?", "המערכת מציעה את שני הבאים בתור. לוחצים ״אישור״, או בוחרים אחרים. כל אנשי הצוות, כולל מדריכים, יכולים לעדכן."],
  ["מי הבא בתור?", "קודם מי שעוד לא היה בתורנות, ואחריו מי שעבר הכי הרבה זמן מאז התורנות שלו. ליד כל שם רואים מתי הייתה התורנות האחרונה וכמה היו בסך הכול."],
  ["בחרתם מישהו שכבר היה?", "תופיע תזכורת עם שם הבא בתור. אפשר להמשיך בכל זאת."],
  ["תורן לא הגיע?", "מסמנים אותו כנעדר במסך הנוכחות, והמערכת מציעה מחליף לאותו יום. התורנות נרשמת למי שהחליף, ומי שנעדר שומר על מקומו בתור."],
  ["איפה רואים?", "השמות הפרטיים מופיעים בלוז של הקבוצה: ביומן, במסך הבית, בתמונה ובהודעה לשיתוף. לחיצה על השמות ביומן או במסך הבית פותחת את העדכון."],
];

/** The "?" next to where food duty is entered: explains how the rota works. */
export function FoodDutyHelp({ children }: { children?: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <div>
      <div className="flex items-center gap-1.5">
        <div className="min-w-0 flex-1">{children}</div>
        <button type="button" onClick={() => setOpen(o => !o)} aria-expanded={open} aria-controls={id} aria-label="איך עובדת תורנות האוכל?" title="איך זה עובד?"
          className="shrink-0 w-9 h-9 flex items-center justify-center rounded-full text-[var(--foreground)]/60 hover:bg-[var(--foreground)]/5">
          <HelpCircle className="w-5 h-5" />
        </button>
      </div>
      {open && (
        <dl id={id} className="mt-2 rounded-lg border border-[var(--border)] bg-[var(--card-bg)] p-3 space-y-2 text-[13px] leading-relaxed">
          {ITEMS.map(([q, a]) => <div key={q}><dt className="font-bold">{q}</dt><dd className="text-[var(--foreground)]/75">{a}</dd></div>)}
        </dl>
      )}
    </div>
  );
}
