/**
 * "Campus Pop" palette — one place for every status / chart color in the admin and instructor areas.
 * Deliberately avoids stock traffic-light green / yellow / orange / red.
 */
export const INK = "#1d2148";
export const MUTED = "#6b7194";
export const GRID = "#eceef6";

export const STATUS = {
  present: "#4b5bdc", // blueberry
  late: "#9d7cf2", // lavender
  absent: "#ff7a6b", // coral
  excused: "#4fb2df", // sky
  waiting: "#b7bcd6", // fog
} as const;

/** Soft backgrounds that match each status. */
export const STATUS_TINT = {
  present: "#eef0ff",
  late: "#f4f0ff",
  absent: "#fff1ef",
  excused: "#ecf8fd",
  waiting: "#f1f2f8",
} as const;

/** Series order for multi-color charts (sets, subjects, pies). */
export const SERIES = ["#4b5bdc", "#ff7a6b", "#9d7cf2", "#4fb2df", "#3fc6a3", "#f58ac7", "#7d8cf0", "#ffb3a8"];

/** Rate → color: strong = blueberry, watch = lavender, low = coral, nothing yet = fog. */
export function rateColor(rate: number, hasData = true): string {
  if (!hasData) return STATUS.waiting;
  if (rate >= 80) return STATUS.present;
  if (rate >= 60) return STATUS.late;
  return STATUS.absent;
}

/** Shared recharts styling so every chart looks the same. */
export const CHART = {
  axisTick: { fontSize: 11, fill: MUTED, fontFamily: "Figtree, system-ui, sans-serif" },
  grid: { stroke: GRID, vertical: false },
  tooltip: {
    contentStyle: {
      borderRadius: 14,
      border: `2px solid ${INK}`,
      boxShadow: `0 4px 0 ${INK}`,
      fontSize: 12,
      fontFamily: "Figtree, system-ui, sans-serif",
      padding: "8px 12px",
    },
    cursor: { fill: "rgba(75,91,220,.06)", stroke: "#c4cbfd" },
  },
  legend: { iconType: "circle" as const, iconSize: 9, wrapperStyle: { fontSize: 12, fontFamily: "Figtree, system-ui, sans-serif", color: INK } },
};
