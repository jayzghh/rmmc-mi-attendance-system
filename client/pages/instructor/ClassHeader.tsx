import { useRef, useState } from "react";
import { ArrowsLeftRight, Buildings, CalendarBlank, Clock, UsersThree } from "@phosphor-icons/react";
import { SubjectMark, WeekStrip, hueFor } from "@/components/academy/ui";
import { cnLabel, timeRange } from "@/lib/time-format";
import type { ClassOffering } from "@/lib/class-offerings";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/**
 * Top of Take Attendance: which class this is (subject colour, code, name,
 * meeting days, time, room, students) and the date being recorded, shown as
 * a tear-off calendar leaf you can click to change.
 */
export default function ClassHeader({
  subject,
  load,
  term,
  section,
  students,
  date,
  today,
  onDate,
  onChangeClass,
}: {
  subject: { code: string; name: string; cn: string; room?: string; schedule?: string };
  load: ClassOffering | null;
  term: string;
  section: string;
  students: number;
  date: string;
  today: string;
  onDate: (date: string) => void;
  onChangeClass: () => void;
}) {
  const hue = hueFor(subject.code);
  const input = useRef<HTMLInputElement | null>(null);
  const [showInput, setShowInput] = useState(false);
  const [y, m, d] = (date || today).split("-").map(Number);
  const when = new Date(y, (m || 1) - 1, d || 1);
  const isToday = date === today;
  const openPicker = () => {
    const el = input.current;
    if (el && typeof (el as HTMLInputElement & { showPicker?: () => void }).showPicker === "function") {
      try {
        (el as HTMLInputElement & { showPicker: () => void }).showPicker();
        return;
      } catch {
        /* fall back to the visible field */
      }
    }
    setShowInput(true);
    window.setTimeout(() => input.current?.focus(), 0);
  };

  return (
    <header className="relative border-b border-[#f0ece7] px-5 pb-5 pt-4 sm:px-6" style={{ boxShadow: `inset 0 4px 0 ${hue.ink}` }}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button onClick={onChangeClass} className="btn btn-quiet btn-sm -ml-2">
          <ArrowsLeftRight size={15} weight="bold" /> Change class
        </button>
        <p className="text-xs text-[#8c877f]">
          {term}
          {section && <span className="ml-2 rounded-full bg-[#f3f0eb] px-2 py-0.5 font-semibold text-[#57534e]">{section}</span>}
        </p>
      </div>

      <div className="mt-3 flex flex-col gap-5 sm:flex-row sm:items-center">
        <div className="flex min-w-0 flex-1 items-start gap-4">
          <SubjectMark code={subject.code} size={60} />
          <div className="min-w-0">
            <p className="flex flex-wrap items-center gap-2 text-sm">
              <b style={{ color: hue.ink }}>{subject.code}</b>
              {subject.cn && <span className="rounded-md border border-[#e7e4de] px-1.5 py-0.5 text-xs font-semibold text-[#6f6a63]">{cnLabel(subject.cn)}</span>}
            </p>
            <h2 className="font-head mt-0.5 text-[26px] font-extrabold leading-[1.08] text-[#1b1f3b] sm:text-[32px]">{subject.name}</h2>
            <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-[13px] text-[#4b4a46]">
              {load?.day ? <WeekStrip day={load.day} hueKey={subject.code} /> : null}
              <span className="inline-flex items-center gap-1.5"><Clock size={15} className="text-[#a19c94]" />{load ? timeRange(load.startTime, load.endTime) : subject.schedule}</span>
              {subject.room && <span className="inline-flex items-center gap-1.5"><Buildings size={15} className="text-[#a19c94]" />{subject.room}</span>}
              <span className="inline-flex items-center gap-1.5"><UsersThree size={15} className="text-[#a19c94]" />{students} {students === 1 ? "student" : "students"}</span>
            </div>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-3 sm:flex-col sm:items-end">
          <button
            onClick={openPicker}
            className="group w-[118px] overflow-hidden rounded-2xl border border-[#e7e4de] bg-white text-center shadow-[0_10px_24px_-18px_rgba(27,31,59,.6)] transition hover:-translate-y-0.5 hover:shadow-[0_14px_28px_-16px_rgba(27,31,59,.55)]"
            aria-label={`Attendance date: ${DAYS[when.getDay()]}, ${MONTHS[when.getMonth()]} ${when.getDate()}, ${when.getFullYear()}. Change date`}
          >
            <span className="block py-1 text-xs font-semibold text-white" style={{ background: hue.ink }}>{MONTHS[when.getMonth()]} {when.getFullYear()}</span>
            <span className="font-head block pt-1 text-[40px] font-extrabold leading-none text-[#1b1f3b]">{when.getDate()}</span>
            <span className="block pb-2 text-xs font-semibold text-[#77736d]">{isToday ? "Today" : DAYS[when.getDay()]}</span>
          </button>
          <div className="flex items-center gap-1">
            <button onClick={openPicker} className="btn btn-quiet btn-sm"><CalendarBlank size={14} /> Change date</button>
            {!isToday && <button onClick={() => onDate(today)} className="btn btn-quiet btn-sm">Today</button>}
          </div>
          <input
            ref={input}
            type="date"
            value={date}
            max={today}
            onChange={(e) => {
              if (e.target.value) onDate(e.target.value);
              setShowInput(false);
            }}
            className={showInput ? "h-9 rounded-lg border border-[#e5ded5] px-2 text-sm" : "pointer-events-none absolute h-px w-px opacity-0"}
            aria-label="Attendance date"
            tabIndex={showInput ? 0 : -1}
          />
        </div>
      </div>
    </header>
  );
}
