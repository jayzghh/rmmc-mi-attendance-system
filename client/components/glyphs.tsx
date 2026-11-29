/**
 * RMMC glyphs: the app's own icon set. Each icon is a line drawing with a
 * soft tinted shape set slightly off-center behind it ("ink stamp" look),
 * so they do not look like a stock icon pack. Size and colors are props.
 */
import type { CSSProperties, ReactNode } from "react";

type GlyphProps = { size?: number; color?: string; tint?: string; className?: string; style?: CSSProperties; title?: string };

function Glyph({ size = 24, color = "currentColor", tint, className, style, title, back, children }: GlyphProps & { back: ReactNode; children: ReactNode }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={className} style={style} role={title ? "img" : undefined} aria-hidden={title ? undefined : true} aria-label={title}>
      <g fill={tint ?? color} opacity={tint ? 1 : 0.16}>{back}</g>
      <g stroke={color} strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round">{children}</g>
    </svg>
  );
}

/** Calendar page with a ticked day. */
export const GlyphCalendar = (p: GlyphProps) => (
  <Glyph {...p} back={<rect x="5" y="7" width="16" height="14" rx="4" />}>
    <rect x="3" y="5" width="16" height="15" rx="3.5" />
    <path d="M3 10h16M8 3v4M14 3v4" />
    <path d="M7.5 14.5l2 2 3.5-4" />
  </Glyph>
);

/** Heartbeat line over a class card: monitoring. */
export const GlyphPulse = (p: GlyphProps) => (
  <Glyph {...p} back={<circle cx="14" cy="13" r="8" />}>
    <rect x="3" y="4" width="18" height="15" rx="3.5" />
    <path d="M6 12h3l1.6-3.5L13 15l1.6-3H18" />
  </Glyph>
);

/** Two heads and a roll list: students. */
export const GlyphRoll = (p: GlyphProps) => (
  <Glyph {...p} back={<rect x="10" y="9" width="12" height="12" rx="4" />}>
    <circle cx="8" cy="8" r="3" />
    <path d="M3 19c.6-3 2.6-4.6 5-4.6s4.4 1.6 5 4.6" />
    <path d="M15 8h6M15 12h6M17 16h4" />
  </Glyph>
);

/** Flag with a count notch: attendance risk. */
export const GlyphFlag = (p: GlyphProps) => (
  <Glyph {...p} back={<path d="M8 5h12l-3 4.5 3 4.5H8z" />}>
    <path d="M5 21V4" />
    <path d="M5 4h12.5l-3 4.5 3 4.5H5" />
    <path d="M9 8.5h3" />
  </Glyph>
);

/** Printed sheet: reports. */
export const GlyphSheet = (p: GlyphProps) => (
  <Glyph {...p} back={<rect x="8" y="6" width="13" height="16" rx="3" />}>
    <path d="M14 3H7a3 3 0 0 0-3 3v12a3 3 0 0 0 3 3h9a3 3 0 0 0 3-3V8z" />
    <path d="M14 3v5h5M8 12h7M8 16h5" />
  </Glyph>
);

/** Campus bell with a swing mark: notifications. */
export const GlyphBell = (p: GlyphProps) => (
  <Glyph {...p} back={<path d="M7 9a6 6 0 0 1 12 0v4l2 4H5l2-4z" />}>
    <path d="M6 16V10a6 6 0 0 1 12 0v6l1.5 2h-15z" />
    <path d="M10 21h4M12 4V2.5" />
    <path d="M20.5 6.5c.6 1 .9 2.2.9 3.5M3.5 6.5c-.6 1-.9 2.2-.9 3.5" />
  </Glyph>
);

/** Folded letter with a seal: mail. */
export const GlyphLetter = (p: GlyphProps) => (
  <Glyph {...p} back={<rect x="5" y="8" width="17" height="13" rx="3.5" />}>
    <rect x="2.5" y="5" width="18" height="14" rx="3" />
    <path d="M3 7l8.5 6L20 7" />
    <circle cx="17.5" cy="16" r="1.4" />
  </Glyph>
);

/** Clipboard with a tick: take attendance. */
export const GlyphClipboard = (p: GlyphProps) => (
  <Glyph {...p} back={<rect x="7" y="6" width="14" height="16" rx="4" />}>
    <rect x="4" y="4.5" width="15" height="17" rx="3" />
    <path d="M9 3h5v3H9z" />
    <path d="M8 13.5l2.2 2.2L15 11" />
  </Glyph>
);

/** All-present: three ticks. */
export const GlyphAllIn = (p: GlyphProps) => (
  <Glyph {...p} back={<circle cx="13" cy="13" r="8" />}>
    <path d="M3 8l2 2 3.5-4M3 15l2 2 3.5-4" />
    <path d="M12 9h9M12 16h9" />
  </Glyph>
);

/** Eraser: clear marks. */
export const GlyphEraser = (p: GlyphProps) => (
  <Glyph {...p} back={<path d="M9 9l7-7 6 6-7 7z" />}>
    <path d="M14 4l6 6-8.5 8.5H7L4 15.5z" />
    <path d="M9 9l6 6M7 18.5h13" />
  </Glyph>
);

/** Floppy-free save: a tray with a down tick. */
export const GlyphSave = (p: GlyphProps) => (
  <Glyph {...p} back={<rect x="6" y="10" width="15" height="11" rx="3.5" />}>
    <path d="M4 14v3a3 3 0 0 0 3 3h10a3 3 0 0 0 3-3v-3" />
    <path d="M12 3v11M8 10l4 4 4-4" />
  </Glyph>
);

/** Moon over a desk: no class today. */
export const GlyphNoClass = (p: GlyphProps) => (
  <Glyph {...p} back={<circle cx="14" cy="10" r="7" />}>
    <path d="M15.5 4.5a6 6 0 1 0 4 9 5 5 0 0 1-4-9z" />
    <path d="M3 20h18" />
  </Glyph>
);

/** Bar chart in a frame: summary. */
export const GlyphChart = (p: GlyphProps) => (
  <Glyph {...p} back={<rect x="7" y="7" width="14" height="14" rx="4" />}>
    <rect x="3" y="3" width="18" height="18" rx="4" />
    <path d="M8 16v-4M12 16V8M16 16v-6" />
  </Glyph>
);

/** Swap arrows inside a circle: change class. */
export const GlyphSwap = (p: GlyphProps) => (
  <Glyph {...p} back={<circle cx="13" cy="13" r="8" />}>
    <path d="M7 9h10l-3-3M17 15H7l3 3" />
  </Glyph>
);

/** Magnifier over a list: find. */
export const GlyphFind = (p: GlyphProps) => (
  <Glyph {...p} back={<circle cx="12" cy="12" r="7" />}>
    <circle cx="10.5" cy="10.5" r="6" />
    <path d="M15 15l5 5" />
  </Glyph>
);

/** Building with a door: department. */
export const GlyphBuilding = (p: GlyphProps) => (
  <Glyph {...p} back={<rect x="7" y="7" width="14" height="14" rx="3" />}>
    <path d="M4 21V6l8-3 8 3v15" />
    <path d="M10 21v-5h4v5M8 9h1M15 9h1M8 13h1M15 13h1" />
  </Glyph>
);

/** Trash can with a lid tab. */
export const GlyphBin = (p: GlyphProps) => (
  <Glyph {...p} back={<rect x="7" y="8" width="12" height="13" rx="3" />}>
    <path d="M4 7h16M9 7V4h6v3M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12" />
  </Glyph>
);

/** Pencil on a line: edit. */
export const GlyphEdit = (p: GlyphProps) => (
  <Glyph {...p} back={<path d="M9 15l9-9 3 3-9 9z" />}>
    <path d="M4 20h4L19 9l-4-4L4 16z" />
    <path d="M13.5 6.5l4 4" />
  </Glyph>
);
