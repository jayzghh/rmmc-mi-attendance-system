import { Moon, Sun, SunHorizon } from "@phosphor-icons/react";
import { DAY_PART_LABEL, getDayPart, useNow } from "@/lib/daypart";

/** Ticking date + time chip for the dashboard banner (re-renders only itself every second). */
export function LiveClockChip({ showDate = true }: { showDate?: boolean }) {
  const now = useNow(1000);
  const part = getDayPart(now);
  const date = now.toLocaleDateString("en-PH", { weekday: "long", month: "long", day: "numeric", year: "numeric" });
  const time = now.toLocaleTimeString("en-PH", { hour: "numeric", minute: "2-digit", second: "2-digit" });
  const Icon = part === "morning" ? SunHorizon : part === "noon" ? Sun : Moon;
  return (
    <>
      {showDate && <span className="pro-chip">{date}</span>}
      <span className="pro-chip tabular-nums" aria-label={`${DAY_PART_LABEL[part]}, ${time}`}>
        <Icon size={14} weight="fill" className={part === "night" ? "text-[#c6b2ff]" : "text-[#ffd27a]"} />
        {DAY_PART_LABEL[part]} · {time}
      </span>
    </>
  );
}
