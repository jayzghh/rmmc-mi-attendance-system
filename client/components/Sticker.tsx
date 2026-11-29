/**
 * Hand-drawn "sticker" icons, made for this app (original artwork, no icon pack).
 * Ink outline + flat Campus Pop colors + a soft blob behind each one.
 */
import { INK, STATUS } from "@/lib/palette";

export type StickerName =
  | "chart" | "present" | "late" | "absent" | "risk" | "students" | "faculty" | "books"
  | "clipboard" | "monitor" | "reports" | "target" | "chat" | "shield" | "hourglass" | "building" | "people";

const K = INK;
const SW = 2.6;
const B = STATUS.present;
const L = STATUS.late;
const C = STATUS.absent;
const S = STATUS.excused;
const M = "#3fc6a3";

const BLOB: Record<StickerName, string> = {
  chart: "#e7eaff", present: "#e7eaff", late: "#efe8ff", absent: "#ffe7e3", risk: "#ffe7e3", students: "#e7eaff",
  faculty: "#e3f4fb", books: "#efe8ff", clipboard: "#e3f4fb", monitor: "#e7eaff", reports: "#e3f4fb", target: "#ffe7e3",
  chat: "#efe8ff", shield: "#e7eaff", hourglass: "#efe8ff", building: "#e3f4fb", people: "#e7eaff",
};

function Art({ name }: { name: StickerName }) {
  const line = { stroke: K, strokeWidth: SW, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };
  switch (name) {
    case "chart":
      return (
        <>
          <rect x="13" y="15" width="38" height="33" rx="7" fill="#fff" {...line} />
          <rect x="19" y="32" width="7" height="10" rx="2" fill={C} {...line} />
          <rect x="28.5" y="26" width="7" height="16" rx="2" fill={L} {...line} />
          <rect x="38" y="21" width="7" height="21" rx="2" fill={B} {...line} />
          <path d="M48 9 l1.6 3.4 3.4 1.6 -3.4 1.6 -1.6 3.4 -1.6 -3.4 -3.4 -1.6 3.4 -1.6z" fill="#ffd36e" {...line} strokeWidth={1.8} />
        </>
      );
    case "present":
      return (
        <>
          <rect x="13" y="17" width="38" height="32" rx="7" fill="#fff" {...line} />
          <path d="M13 26 v-2 a7 7 0 0 1 7 -7 h24 a7 7 0 0 1 7 7 v2z" fill={B} {...line} />
          <path d="M23 13 v8 M41 13 v8" {...line} />
          <path d="M23 36 l6 6 l12 -12" fill="none" stroke={B} strokeWidth={4.2} strokeLinecap="round" strokeLinejoin="round" />
        </>
      );
    case "late":
      return (
        <>
          <path d="M8 30 h5 M6 37 h6 M9 44 h4" {...line} stroke={L} />
          <circle cx="21" cy="18" r="5.5" fill={L} {...line} />
          <circle cx="43" cy="18" r="5.5" fill={L} {...line} />
          <path d="M23 50 l-3 4 M41 50 l3 4" {...line} />
          <circle cx="32" cy="35" r="15" fill="#fff" {...line} />
          <path d="M32 26 v9 l6 4" fill="none" {...line} strokeWidth={3} />
          <circle cx="32" cy="35" r="1.8" fill={K} />
        </>
      );
    case "absent":
      return (
        <>
          <path d="M18 48 V30 a14 14 0 0 1 28 0 V48 l-4.7 -3.5 -4.6 3.5 -4.7 -3.5 -4.7 3.5 -4.6 -3.5z" fill="#fff" {...line} />
          <ellipse cx="27" cy="31" rx="2.3" ry="3.2" fill={K} />
          <ellipse cx="37" cy="31" rx="2.3" ry="3.2" fill={K} />
          <circle cx="23.5" cy="37" r="2.6" fill={C} opacity=".55" />
          <circle cx="40.5" cy="37" r="2.6" fill={C} opacity=".55" />
          <path d="M29.5 38.5 q2.5 2 5 0" fill="none" {...line} strokeWidth={2} />
          <path d="M47 12 h6 l-6 7 h6" fill="none" {...line} stroke={C} strokeWidth={2.2} />
        </>
      );
    case "risk":
      return (
        <>
          <path d="M28.6 12.5 a4 4 0 0 1 6.8 0 l17 29.5 a4 4 0 0 1 -3.4 6 h-34 a4 4 0 0 1 -3.4 -6z" fill={C} {...line} />
          <path d="M32 24 v11" stroke="#fff" strokeWidth={4.4} strokeLinecap="round" />
          <circle cx="32" cy="41.5" r="2.6" fill="#fff" />
        </>
      );
    case "students":
      return (
        <>
          <path d="M20 31 v9 c0 4 24 4 24 0 v-9" fill={B} {...line} />
          <path d="M8 26 L32 15 L56 26 L32 37z" fill={B} {...line} />
          <path d="M32 26 L47 31 v11" fill="none" {...line} />
          <circle cx="47" cy="44" r="3" fill={L} {...line} />
          <path d="M22 24 l10 -4" stroke="#fff" strokeWidth={2.2} strokeLinecap="round" opacity=".8" />
        </>
      );
    case "faculty":
      return (
        <>
          <rect x="9" y="13" width="40" height="28" rx="5" fill="#2f6f62" {...line} />
          <path d="M16 23 l4 -6 l4 6 M17.5 21 h5 M29 20 h6 M32 17 v6" fill="none" stroke="#fff" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
          <path d="M16 31 h22" stroke="#fff" strokeWidth={2} strokeLinecap="round" opacity=".6" />
          <path d="M22 41 l-4 10 M36 41 l4 10" {...line} />
          <circle cx="48" cy="45" r="8" fill={C} {...line} />
          <path d="M48 37 q1 -4 5 -5" fill="none" {...line} />
          <path d="M45 42 q-1 3 1 5" stroke="#fff" strokeWidth={1.8} strokeLinecap="round" fill="none" />
        </>
      );
    case "books":
      return (
        <>
          <rect x="12" y="38" width="40" height="10" rx="3" fill={C} {...line} />
          <rect x="16" y="27" width="36" height="11" rx="3" fill={L} {...line} />
          <rect x="11" y="16" width="38" height="11" rx="3" fill={B} {...line} />
          <path d="M17 21.5 h22 M21 32.5 h24 M17 43 h28" stroke="#fff" strokeWidth={2} strokeLinecap="round" opacity=".75" />
        </>
      );
    case "clipboard":
      return (
        <>
          <rect x="14" y="13" width="36" height="42" rx="6" fill={S} {...line} />
          <rect x="19" y="18" width="26" height="32" rx="3" fill="#fff" {...line} />
          <rect x="25" y="9" width="14" height="8" rx="3" fill="#fff" {...line} />
          <path d="M23 28 l2.5 2.5 l4 -4.5 M23 39 l2.5 2.5 l4 -4.5" fill="none" stroke={B} strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round" />
          <path d="M33 29 h7 M33 40 h7" {...line} strokeWidth={2.2} />
        </>
      );
    case "monitor":
      return (
        <>
          <path d="M40 40 l11 11" {...line} strokeWidth={6} />
          <path d="M40 40 l11 11" stroke={L} strokeWidth={2.6} strokeLinecap="round" />
          <circle cx="28" cy="28" r="15" fill="#fff" {...line} />
          <path d="M17 29 h5 l3 -6 l4 11 l3 -7 h7" fill="none" stroke={C} strokeWidth={2.8} strokeLinecap="round" strokeLinejoin="round" />
          <path d="M20 20 a11 11 0 0 1 6 -4" stroke={B} strokeWidth={2.2} strokeLinecap="round" fill="none" opacity=".6" />
        </>
      );
    case "reports":
      return (
        <>
          <rect x="18" y="9" width="28" height="16" rx="3" fill="#fff" {...line} />
          <rect x="9" y="22" width="46" height="20" rx="6" fill={S} {...line} />
          <circle cx="47" cy="30" r="2.4" fill={M} {...line} strokeWidth={1.8} />
          <path d="M18 37 h28 v17 h-28z" fill="#fff" {...line} />
          <path d="M23 43 h18 M23 48 h12" {...line} strokeWidth={2.2} />
        </>
      );
    case "target":
      return (
        <>
          <circle cx="30" cy="34" r="19" fill={C} {...line} />
          <circle cx="30" cy="34" r="12.5" fill="#fff" {...line} />
          <circle cx="30" cy="34" r="6" fill={C} {...line} />
          <path d="M31 33 L50 14" {...line} strokeWidth={3} />
          <path d="M50 14 l-1 -6 l7 -1 z" fill={B} {...line} strokeWidth={2} />
          <path d="M50 14 l6 1 l-1 -7" fill={B} {...line} strokeWidth={2} />
        </>
      );
    case "chat":
      return (
        <>
          <path d="M8 16 a6 6 0 0 1 6 -6 h22 a6 6 0 0 1 6 6 v12 a6 6 0 0 1 -6 6 h-14 l-8 7 v-7 a6 6 0 0 1 -6 -6z" fill={B} {...line} />
          <path d="M26 34 h12 a6 6 0 0 0 6 -6 v-4 h6 a6 6 0 0 1 6 6 v12 a6 6 0 0 1 -6 6 v7 l-8 -7 h-10 a6 6 0 0 1 -6 -6z" fill={L} {...line} />
          <circle cx="18" cy="22" r="2" fill="#fff" /><circle cx="25" cy="22" r="2" fill="#fff" /><circle cx="32" cy="22" r="2" fill="#fff" />
        </>
      );
    case "shield":
      return (
        <>
          <path d="M32 9 l18 6 v13 c0 13 -8 20 -18 25 c-10 -5 -18 -12 -18 -25 v-13z" fill={B} {...line} />
          <path d="M32 21 l3.2 6.4 7 1 -5.1 5 1.2 7 -6.3 -3.3 -6.3 3.3 1.2 -7 -5.1 -5 7 -1z" fill="#fff" {...line} strokeWidth={2} />
        </>
      );
    case "hourglass":
      return (
        <>
          <path d="M18 10 h28 M18 54 h28" {...line} strokeWidth={3.4} />
          <path d="M21 11 c0 12 8 15 11 21 c3 -6 11 -9 11 -21z" fill="#fff" {...line} />
          <path d="M21 53 c0 -12 8 -15 11 -21 c3 6 11 9 11 21z" fill="#fff" {...line} />
          <path d="M25 17 h14 c-1 5 -5 8 -7 11 c-2 -3 -6 -6 -7 -11z" fill={L} />
          <path d="M24 51 c1 -6 5 -9 8 -11 c3 2 7 5 8 11z" fill={L} />
        </>
      );
    case "building":
      return (
        <>
          <path d="M8 25 L32 11 L56 25z" fill={B} {...line} />
          <rect x="11" y="25" width="42" height="24" fill="#fff" {...line} />
          <path d="M18 30 v14 M27 30 v14 M37 30 v14 M46 30 v14" {...line} stroke={S} strokeWidth={3.2} />
          <path d="M7 50 h50" {...line} strokeWidth={3.2} />
          <circle cx="32" cy="20" r="2.4" fill="#fff" {...line} strokeWidth={1.8} />
        </>
      );
    case "people":
      return (
        <>
          <circle cx="41" cy="23" r="8" fill={L} {...line} />
          <path d="M28 50 c0 -9 6 -14 13 -14 s13 5 13 14z" fill={L} {...line} />
          <circle cx="24" cy="25" r="9" fill="#fff" {...line} />
          <path d="M9 52 c0 -10 7 -16 15 -16 s15 6 15 16z" fill={B} {...line} />
          <circle cx="21" cy="25" r="1.4" fill={K} /><circle cx="27" cy="25" r="1.4" fill={K} />
          <path d="M21.5 29 q2.5 2 5 0" fill="none" {...line} strokeWidth={1.8} />
        </>
      );
  }
}

export default function Sticker({ name, size = 52, className = "" }: { name: StickerName; size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" className={`sticker ${className}`} aria-hidden="true">
      <path d="M32 4 C48 3 60 13 60 30 C61 47 49 60 32 60 C15 61 4 49 4 32 C3 16 15 5 32 4z" fill={BLOB[name]} />
      <Art name={name} />
    </svg>
  );
}
