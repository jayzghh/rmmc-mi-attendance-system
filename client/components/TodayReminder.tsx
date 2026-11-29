import { Link } from "react-router-dom";
import { CalendarClock } from "@/components/icons";
import type { PendingToday } from "@/lib/earlyWarning";
import { formatClock } from "@/lib/time-format";

/** Banner for instructors: classes that started today but nothing is recorded yet. */
export function TodayReminder({ items }: { items: PendingToday[] }) {
  if (items.length === 0) return null;
  return (
    <div role="status" className="mx-5 mt-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 sm:mx-8">
      <div className="flex items-start gap-3">
        <CalendarClock size={18} className="mt-0.5 shrink-0 text-amber-700" />
        <div className="text-xs text-amber-900">
          <p className="font-bold">Record today&apos;s attendance</p>
          <p className="mt-0.5">
            {items.map((item) => `${item.subjectCode}${item.set ? ` (Set ${item.set})` : ""} ${formatClock(item.startTime)}${item.endTime ? ` – ${formatClock(item.endTime)}` : ""}`).join(" · ")}
            {" "}has no attendance recorded yet.
          </p>
        </div>
      </div>
      <Link to="/instructor/attendance" className="rounded-lg bg-amber-600 px-3 py-2 text-[11px] font-bold text-white transition hover:bg-amber-700">
        Record now
      </Link>
    </div>
  );
}
