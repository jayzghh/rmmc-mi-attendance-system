/**
 * Hand-drawn icon set for the sign-in screens. 24×24, 1.8 stroke, round caps.
 * Each one carries a small "spark" (the gold dot) as a nod to the Blue Phoenix.
 */
type IconProps = { size?: number; className?: string; spark?: boolean };

const base = (size: number) => ({
  width: size,
  height: size,
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.8,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
  "aria-hidden": true,
});

const Spark = ({ cx, cy }: { cx: number; cy: number }) => <circle cx={cx} cy={cy} r={1.6} fill="#e3b341" stroke="none" />;

/** Envelope folded like an ID sleeve. */
export function IconMail({ size = 18, className, spark = true }: IconProps) {
  return (
    <svg {...base(size)} className={className}>
      <rect x="3" y="5.5" width="18" height="13" rx="3.5" />
      <path d="M4 8l6.6 4.6a2.4 2.4 0 0 0 2.8 0L20 8" />
      {spark && <Spark cx={19.5} cy={5.5} />}
    </svg>
  );
}

/** Name tag: how people log in with a username. */
export function IconTag({ size = 18, className, spark = true }: IconProps) {
  return (
    <svg {...base(size)} className={className}>
      <path d="M4 7.5A2.5 2.5 0 0 1 6.5 5h11A2.5 2.5 0 0 1 20 7.5v9a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 16.5z" />
      <circle cx="9" cy="11" r="2" />
      <path d="M6.5 16c.6-1.4 1.5-2 2.5-2s1.9.6 2.5 2M14 10h3.5M14 13.5h2" />
      {spark && <Spark cx={20} cy={5} />}
    </svg>
  );
}

/** Padlock whose shackle is a half-open arc. */
export function IconLock({ size = 18, className, spark = true }: IconProps) {
  return (
    <svg {...base(size)} className={className}>
      <rect x="4.5" y="10" width="15" height="10" rx="3" />
      <path d="M8 10V7.5a4 4 0 0 1 7.6-1.7" />
      <path d="M12 14v2.2" />
      {spark && <Spark cx={17.6} cy={5.2} />}
    </svg>
  );
}

export function IconEye({ size = 18, className }: IconProps) {
  return (
    <svg {...base(size)} className={className}>
      <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" />
      <circle cx="12" cy="12" r="2.8" />
    </svg>
  );
}

export function IconEyeOff({ size = 18, className }: IconProps) {
  return (
    <svg {...base(size)} className={className}>
      <path d="M4 4l16 16" />
      <path d="M9.6 6A10.8 10.8 0 0 1 12 5.5C18 5.5 21.5 12 21.5 12a17 17 0 0 1-2.6 3.4M6.2 7.6A16.6 16.6 0 0 0 2.5 12S6 18.5 12 18.5a9.6 9.6 0 0 0 4-.9" />
      <path d="M10 10.2A2.8 2.8 0 0 0 13.8 14" />
    </svg>
  );
}

/** Arrow that ends in a check: "go in, you're marked present". */
export function IconEnter({ size = 18, className }: IconProps) {
  return (
    <svg {...base(size)} className={className}>
      <path d="M4 12h11" />
      <path d="M11 7.5L15.5 12 11 16.5" />
      <path d="M18.5 6.5v11" />
    </svg>
  );
}

/** Spark + plus: create something new. */
export function IconSparkPlus({ size = 18, className }: IconProps) {
  return (
    <svg {...base(size)} className={className}>
      <path d="M12 5v14M5 12h14" />
      <Spark cx={19} cy={5} />
    </svg>
  );
}

/** Shield with a tick, for "secure sign-in". */
export function IconShield({ size = 18, className }: IconProps) {
  return (
    <svg {...base(size)} className={className}>
      <path d="M12 3.5l7 2.6v5.4c0 4.3-2.9 7.6-7 9-4.1-1.4-7-4.7-7-9V6.1z" />
      <path d="M9 12.2l2.1 2.1L15.2 10" />
    </svg>
  );
}

/** Paper plane for "email sent". */
export function IconSent({ size = 18, className }: IconProps) {
  return (
    <svg {...base(size)} className={className}>
      <path d="M20.5 3.5L10 14" />
      <path d="M20.5 3.5l-6.5 17-4-6.5-6.5-4z" />
    </svg>
  );
}

export function IconBack({ size = 18, className }: IconProps) {
  return (
    <svg {...base(size)} className={className}>
      <path d="M19 12H6" />
      <path d="M10.5 7.5L6 12l4.5 4.5" />
    </svg>
  );
}

/** Official Google "G" (brand rules: keep its colours). */
export function GoogleMark({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" aria-hidden>
      <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
      <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
    </svg>
  );
}
