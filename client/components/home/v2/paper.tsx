import type { CSSProperties, ReactNode } from "react";

/*
 * Analog pieces for the home page: rubber-stamp ink, pen scribbles, a
 * sticky note with tape, a binder clip. All drawn in SVG/CSS here, so
 * nothing is a stock icon.
 */

/** Shared SVG filters. Render once per page. */
export function InkDefs() {
  return (
    <svg className="h2-defs" aria-hidden="true" focusable="false">
      {/* rubber stamp: rough edges + small gaps where the ink did not take */}
      <filter id="h3-ink" x="-8%" y="-8%" width="116%" height="116%">
        <feTurbulence type="fractalNoise" baseFrequency="0.045" numOctaves="2" seed="4" result="warp" />
        <feDisplacementMap in="SourceGraphic" in2="warp" scale="3.5" xChannelSelector="R" yChannelSelector="G" result="rough" />
        <feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="1" seed="11" result="grain" />
        <feColorMatrix in="grain" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 -7 4.35" result="holes" />
        <feComposite in="rough" in2="holes" operator="in" />
      </filter>
      {/* ballpoint pen: slightly wobbly line */}
      <filter id="h3-pen" x="-5%" y="-5%" width="110%" height="110%">
        <feTurbulence type="fractalNoise" baseFrequency="0.02" numOctaves="1" seed="2" result="w" />
        <feDisplacementMap in="SourceGraphic" in2="w" scale="2.2" xChannelSelector="R" yChannelSelector="G" />
      </filter>
      {/* gentler wobble for small icons */}
      <filter id="h3-pen-s" x="-10%" y="-10%" width="120%" height="120%">
        <feTurbulence type="fractalNoise" baseFrequency="0.09" numOctaves="1" seed="5" result="w" />
        <feDisplacementMap in="SourceGraphic" in2="w" scale="0.7" xChannelSelector="R" yChannelSelector="G" />
      </filter>
      {/* directional blur used while a row slides sideways */}
      <filter id="h2-hblur" x="-5%" y="-5%" width="110%" height="110%">
        <feGaussianBlur id="h2-hblur-k" stdDeviation="0 0" />
      </filter>
    </svg>
  );
}

export type Tone = "p" | "l" | "a" | "ink";

/** A rectangular rubber stamp, e.g. PRESENT. */
export function Stamp({ text, tone, className, style, sub }: { text: string; tone: Tone; className?: string; style?: CSSProperties; sub?: string }) {
  const w = Math.max(200, text.length * 35 + 96);
  const h = sub ? 132 : 112;
  return (
    <svg className={`h3-stamp is-${tone} ${className ?? ""}`} style={style} viewBox={`0 0 ${w} ${h}`} aria-hidden="true">
      <g filter="url(#h3-ink)">
        <rect x="4" y="4" width={w - 8} height={h - 8} rx="12" fill="none" stroke="currentColor" strokeWidth="7" />
        <rect x="15" y="15" width={w - 30} height={h - 30} rx="6" fill="none" stroke="currentColor" strokeWidth="2.5" />
        <text x={w / 2} y={sub ? 74 : 76} textAnchor="middle" className="h3-stamp-text">{text}</text>
        {sub && <text x={w / 2} y={104} textAnchor="middle" className="h3-stamp-sub">{sub}</text>}
      </g>
    </svg>
  );
}

/** A small round stamp with one letter (P, L or A). */
export function DotStamp({ letter, tone, style, className }: { letter: string; tone: Tone; style?: CSSProperties; className?: string }) {
  return (
    <svg className={`h3-dot-stamp is-${tone} ${className ?? ""}`} style={style} viewBox="0 0 100 100" aria-hidden="true">
      <g filter="url(#h3-ink)">
        <circle cx="50" cy="50" r="44" fill="none" stroke="currentColor" strokeWidth="6" />
        <circle cx="50" cy="50" r="35" fill="none" stroke="currentColor" strokeWidth="2" />
        <text x="50" y="66" textAnchor="middle" className="h3-dot-letter">{letter}</text>
      </g>
    </svg>
  );
}

/** A yellow sticky note held by a strip of tape. */
export function StickyNote({ children, className, style }: { children: ReactNode; className?: string; style?: CSSProperties }) {
  return (
    <div className={`h3-note ${className ?? ""}`} style={style}>
      <span className="h3-tape" aria-hidden="true" />
      {children}
    </div>
  );
}

/** Steel binder clip, drawn flat. */
export function BinderClip({ className, style }: { className?: string; style?: CSSProperties }) {
  return (
    <svg className={`h3-clip ${className ?? ""}`} style={style} viewBox="0 0 160 120" aria-hidden="true">
      <path d="M44 66 L58 10 Q60 4 66 6 L70 8" fill="none" stroke="#9aa0ab" strokeWidth="5" strokeLinecap="round" />
      <path d="M116 66 L102 10 Q100 4 94 6 L90 8" fill="none" stroke="#9aa0ab" strokeWidth="5" strokeLinecap="round" />
      <path d="M18 62 L142 62 L134 112 L26 112 Z" fill="#17181d" />
      <path d="M26 66 L134 66" stroke="#4a4d57" strokeWidth="3" />
      <path d="M30 104 L130 104" stroke="#2a2c33" strokeWidth="2" />
    </svg>
  );
}

/** Hand-drawn pen loop, drawn on when `on` is true. */
export function PenLoop({ on, className, style }: { on: boolean; className?: string; style?: CSSProperties }) {
  return (
    <svg className={`h3-penloop${on ? " is-on" : ""} ${className ?? ""}`} style={style} viewBox="0 0 300 180" aria-hidden="true">
      <path
        filter="url(#h3-pen)"
        pathLength={1}
        d="M196 26 C120 6 30 30 22 86 C14 142 120 170 196 152 C266 136 292 92 264 54 C246 30 200 18 150 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="3.2"
        strokeLinecap="round"
      />
    </svg>
  );
}

/** Hand-drawn arrow. */
export function PenArrow({ on, className, style, flip }: { on: boolean; className?: string; style?: CSSProperties; flip?: boolean }) {
  return (
    <svg className={`h3-penarrow${on ? " is-on" : ""} ${className ?? ""}`} style={{ ...style, transform: flip ? "scaleX(-1)" : undefined }} viewBox="0 0 160 90" aria-hidden="true">
      <g filter="url(#h3-pen)" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
        <path pathLength={1} d="M8 74 C40 20 92 10 146 30" />
        <path pathLength={1} className="h3-penarrow-head" d="M124 14 L148 31 L126 48" />
      </g>
    </svg>
  );
}

/*
 * Hand-drawn icon set: one pen weight, round ends, a slight wobble from the
 * pen filter. Drawn for this page only.
 */
const ICONS: Record<string, string[]> = {
  clipboard: ["M7 4.5h-1.6a1.4 1.4 0 0 0-1.4 1.4v14.2a1.4 1.4 0 0 0 1.4 1.4h13.2a1.4 1.4 0 0 0 1.4-1.4V5.9a1.4 1.4 0 0 0-1.4-1.4H17", "M8.2 3h7.6v3.2H8.2z", "M8 11.5l2 2 4.5-4.5", "M8 17h8"],
  folder: ["M3 7.2V18a1.6 1.6 0 0 0 1.6 1.6h14.8A1.6 1.6 0 0 0 21 18V9.2a1.6 1.6 0 0 0-1.6-1.6h-7.2L10.4 5H4.6A1.6 1.6 0 0 0 3 6.6z", "M3 10.4h18", "M7 14h5"],
  school: ["M3 20.5h18", "M4.5 20.5V10h15v10.5", "M3 10L12 4l9 6", "M8 13v4.5", "M12 13v4.5", "M16 13v4.5", "M12 7.4v.2"],
  idcard: ["M3.5 7h17a1 1 0 0 1 1 1v10.5a1 1 0 0 1-1 1h-17a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1z", "M10 4.5h4V7h-4z", "M5.5 10.5h4.5v5.5H5.5z", "M13 11.5h5", "M13 14.5h3.5"],
  printer: ["M6.5 9V3.8h11V9", "M6.5 17.5H4.4A1.4 1.4 0 0 1 3 16.1v-5.7A1.4 1.4 0 0 1 4.4 9h15.2a1.4 1.4 0 0 1 1.4 1.4v5.7a1.4 1.4 0 0 1-1.4 1.4h-2.1", "M6.5 14h11v6.5h-11z", "M17.2 11.6h.2"],
  sheet: ["M4 4h16v16H4z", "M4 9h16", "M4 14.5h16", "M9.5 4v16"],
  send: ["M21 3.5L10.5 13.5", "M21 3.5l-6.5 17-4-7-7-4z"],
  calendar: ["M4 6h16v14H4z", "M4 10.5h16", "M8.5 3.5V8", "M15.5 3.5V8", "M8 14h2", "M12 14h2", "M8 17h2"],
  stamp: ["M9.5 3.8h5a1 1 0 0 1 1 1c0 2.7-1.8 3.7-1.8 6.2h-3.4c0-2.5-1.8-3.5-1.8-6.2a1 1 0 0 1 1-1z", "M5 11h14a1 1 0 0 1 1 1v3H4v-3a1 1 0 0 1 1-1z", "M5.5 18.5h13"],
  search: ["M10.5 4a6.5 6.5 0 1 1 0 13 6.5 6.5 0 0 1 0-13z", "M15.5 15.5L20.5 20.5"],
};
export type IconName = keyof typeof ICONS;

export function Icon({ name, className, size = 24 }: { name: IconName; className?: string; size?: number }) {
  return (
    <svg className={`h3-icon ${className ?? ""}`} width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <g filter="url(#h3-pen-s)" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
        {ICONS[name].map((d, i) => <path key={i} d={d} />)}
      </g>
    </svg>
  );
}
