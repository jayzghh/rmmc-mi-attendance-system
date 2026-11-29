import { motion, useReducedMotion } from "framer-motion";
import { useEffect, useId, useState } from "react";
import type { DayPart } from "@/lib/daypart";

/**
 * Hoot, the RMMC-MI campus owl. Original mascot drawn in SVG.
 * Morning: graduation cap + coffee. Noon: cap + sunglasses. Night: nightcap + sleepy eyes.
 */
export type OwlMood = "normal" | "happy";

const C = {
  body: "#4b5bdc",
  bodyDark: "#3a48c0",
  belly: "#eef0ff",
  feather: "#c9cffb",
  eye: "#ffffff",
  ink: "#1d2148",
  beak: "#ffb23f",
  beakDark: "#e8951c",
  cheek: "#ff8fa3",
  coral: "#ff7a6b",
  violet: "#9d7cf2",
};

export default function Owl({
  part,
  talking = false,
  waving = false,
  mood = "normal",
  look = { x: 0, y: 0 },
  bounceKey = 0,
  size = 150,
}: {
  part: DayPart;
  talking?: boolean;
  waving?: boolean;
  mood?: OwlMood;
  look?: { x: number; y: number };
  bounceKey?: number;
  size?: number;
}) {
  const reduce = useReducedMotion();
  const uid = useId().replace(/:/g, "");
  const [blink, setBlink] = useState(false);

  // Random blinking.
  useEffect(() => {
    if (reduce) return;
    let t: number;
    const loop = () => {
      t = window.setTimeout(() => {
        setBlink(true);
        window.setTimeout(() => setBlink(false), 140);
        loop();
      }, 2200 + Math.random() * 3800);
    };
    loop();
    return () => window.clearTimeout(t);
  }, [reduce]);

  const night = part === "night";
  const shades = part === "noon" && mood !== "happy";
  const lid = blink ? 1 : night ? 0.42 : 0;
  const px = Math.max(-1, Math.min(1, look.x)) * 7;
  const py = Math.max(-1, Math.min(1, look.y)) * 6;

  const eye = (cx: number, side: "l" | "r") => (
    <g key={side}>
      <circle cx={cx} cy={104} r={29} fill={C.eye} stroke={C.bodyDark} strokeWidth={5} />
      {mood === "happy" ? (
        <path d={`M${cx - 14} ${110} Q${cx} ${92} ${cx + 14} ${110}`} fill="none" stroke={C.ink} strokeWidth={6} strokeLinecap="round" />
      ) : (
        <g clipPath={`url(#${uid}-eye-${side})`}>
          <motion.g animate={{ x: px, y: py }} transition={{ type: "spring", stiffness: 160, damping: 16 }}>
            <circle cx={cx} cy={106} r={14} fill={C.ink} />
            <circle cx={cx + 5} cy={100} r={4.5} fill="#fff" />
            <circle cx={cx - 4} cy={111} r={2} fill="#fff" opacity={0.7} />
          </motion.g>
          <motion.rect
            x={cx - 32} y={72} width={64} height={66} fill={C.body}
            style={{ originY: 0, transformBox: "fill-box" }}
            initial={false}
            animate={{ scaleY: lid }}
            transition={{ duration: blink ? 0.06 : 0.5 }}
          />
        </g>
      )}
    </g>
  );

  return (
    <motion.svg
      viewBox="0 0 200 232"
      width={size}
      height={(size * 232) / 200}
      style={{ overflow: "visible" }}
      animate={reduce ? undefined : { y: [0, -5, 0] }}
      transition={{ duration: 3.2, repeat: Infinity, ease: "easeInOut" }}
      aria-hidden="true"
    >
      <defs>
        <clipPath id={`${uid}-eye-l`}><circle cx={72} cy={104} r={26.5} /></clipPath>
        <clipPath id={`${uid}-eye-r`}><circle cx={128} cy={104} r={26.5} /></clipPath>
        <radialGradient id={`${uid}-body`} cx=".35" cy=".3" r=".8">
          <stop offset="0" stopColor="#6573ef" />
          <stop offset="1" stopColor={C.body} />
        </radialGradient>
      </defs>

      <ellipse cx={100} cy={224} rx={52} ry={6} fill="#000" opacity={0.22} />

      <motion.g
        key={bounceKey}
        style={{ originX: "100px", originY: "220px" }}
        initial={bounceKey ? { y: 0, scaleY: 1 } : false}
        animate={bounceKey && !reduce ? { y: [0, -28, 0, -6, 0], scaleY: [1, 1.04, 0.9, 1.02, 1], scaleX: [1, 0.97, 1.08, 0.99, 1] } : undefined}
        transition={{ duration: 0.7, ease: "easeOut" }}
      >
        {/* feet */}
        <g fill={C.beak}>
          <ellipse cx={80} cy={214} rx={13} ry={6} />
          <ellipse cx={120} cy={214} rx={13} ry={6} />
        </g>

        {/* left wing (holds mug in the morning) */}
        <motion.ellipse
          cx={34} cy={150} rx={20} ry={46} fill={C.bodyDark}
          style={{ originX: "46px", originY: "112px" }}
          animate={{ rotate: part === "morning" ? -18 : 12 }}
        />

        {/* body */}
        <path d="M100 30 C 156 30 172 86 172 140 C 172 196 140 214 100 214 C 60 214 28 196 28 140 C 28 86 44 30 100 30 Z" fill={`url(#${uid}-body)`} />
        {/* ear tufts */}
        <path d="M46 70 L40 30 L76 54 Z" fill={C.body} />
        <path d="M154 70 L160 30 L124 54 Z" fill={C.body} />
        {/* belly */}
        <ellipse cx={100} cy={164} rx={46} ry={46} fill={C.belly} />
        <g fill="none" stroke={C.feather} strokeWidth={3} strokeLinecap="round">
          <path d="M82 150 q6 7 12 0" /><path d="M106 150 q6 7 12 0" />
          <path d="M70 168 q6 7 12 0" /><path d="M94 168 q6 7 12 0" /><path d="M118 168 q6 7 12 0" />
          <path d="M82 186 q6 7 12 0" /><path d="M106 186 q6 7 12 0" />
        </g>

        {/* right wing: waves */}
        <motion.ellipse
          cx={166} cy={150} rx={20} ry={46} fill={C.bodyDark}
          style={{ originX: "154px", originY: "112px" }}
          animate={waving && !reduce ? { rotate: [12, -130, -95, -130, -95, 12] } : { rotate: 12 }}
          transition={waving ? { duration: 1.6, ease: "easeInOut" } : { duration: 0.4 }}
        />

        {/* face */}
        {eye(72, "l")}
        {eye(128, "r")}
        <ellipse cx={46} cy={134} rx={10} ry={6} fill={C.cheek} opacity={mood === "happy" ? 0.85 : 0.5} />
        <ellipse cx={154} cy={134} rx={10} ry={6} fill={C.cheek} opacity={mood === "happy" ? 0.85 : 0.5} />

        {/* beak: lower part opens while talking */}
        <motion.path
          d="M92 128 L108 128 L100 140 Z" fill={C.beakDark}
          animate={talking && !reduce ? { y: [0, 6, 1, 5, 0] } : { y: 0 }}
          transition={talking ? { duration: 0.45, repeat: Infinity } : { duration: 0.2 }}
        />
        <path d="M88 118 L112 118 L100 134 Z" fill={C.beak} />

        {/* noon: sunglasses */}
        {shades && (
          <motion.g initial={{ y: -40, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ type: "spring", stiffness: 200, damping: 14 }}>
            <rect x={42} y={88} width={56} height={34} rx={14} fill={C.ink} />
            <rect x={102} y={88} width={56} height={34} rx={14} fill={C.ink} />
            <rect x={94} y={98} width={12} height={5} fill={C.ink} />
            <path d="M52 96 L66 96" stroke="#fff" strokeWidth={4} strokeLinecap="round" opacity={0.6} />
            <path d="M112 96 L126 96" stroke="#fff" strokeWidth={4} strokeLinecap="round" opacity={0.6} />
          </motion.g>
        )}

        {/* hats */}
        {night ? (
          <g>
            <path d="M58 52 C 70 18 128 10 150 40 C 168 62 176 30 186 50" fill="none" stroke="none" />
            <path d="M54 56 Q 100 30 146 56 L 150 62 Q 100 44 50 62 Z" fill="#fff" />
            <path d="M58 54 Q 92 -6 150 10 Q 178 22 182 56 Q 160 30 140 50 Q 100 38 58 54 Z" fill={C.violet} />
            <circle cx={184} cy={60} r={9} fill="#fff" />
            <path d="M104 26 l3 6 6 1 -4.5 4 1 6 -5.5 -3 -5.5 3 1 -6 -4.5 -4 6 -1 z" fill="#ffe27a" />
          </g>
        ) : (
          <g>
            <path d="M66 50 Q100 36 134 50 L134 60 Q100 48 66 60 Z" fill={C.ink} />
            <path d="M100 14 L160 38 L100 60 L40 38 Z" fill={C.ink} />
            <path d="M100 18 L152 38 L100 56 L48 38 Z" fill="#2b3170" />
            <circle cx={100} cy={37} r={4} fill={C.coral} />
            <motion.g
              style={{ originX: "100px", originY: "37px" }}
              animate={reduce ? undefined : { rotate: [0, 8, -4, 0] }}
              transition={{ duration: 2.6, repeat: Infinity, ease: "easeInOut" }}
            >
              <path d="M100 37 L144 46 L144 70" fill="none" stroke={C.coral} strokeWidth={3} />
              <rect x={139} y={66} width={10} height={14} rx={3} fill={C.coral} />
            </motion.g>
          </g>
        )}

        {/* morning: coffee mug */}
        {part === "morning" && (
          <g>
            <rect x={6} y={168} width={30} height={30} rx={6} fill="#fff" stroke={C.ink} strokeWidth={3} />
            <path d="M36 176 q12 0 12 9 q0 9 -12 9" fill="none" stroke={C.ink} strokeWidth={3} />
            <rect x={10} y={174} width={22} height={6} rx={3} fill={C.coral} />
            {!reduce && [0, 1].map((i) => (
              <motion.path
                key={i}
                d={`M${15 + i * 9} 162 q-5 -8 0 -16 q5 -8 0 -16`}
                fill="none" stroke="#fff" strokeWidth={3} strokeLinecap="round"
                animate={{ opacity: [0, 0.9, 0], y: [4, -6, -14] }}
                transition={{ duration: 2.4, repeat: Infinity, delay: i * 1.1 }}
              />
            ))}
          </g>
        )}
      </motion.g>

      {/* night: floating Zzz while idle */}
      {night && !talking && !reduce && (
        <g fontFamily="var(--f-display, sans-serif)" fontWeight={800} fill="#c6b2ff">
          {[0, 1, 2].map((i) => (
            <motion.text
              key={i} x={170} y={40} fontSize={14 + i * 5}
              animate={{ opacity: [0, 1, 0], x: [170, 182 + i * 6, 190 + i * 10], y: [40, 20 - i * 8, 0 - i * 14] }}
              transition={{ duration: 3, repeat: Infinity, delay: i * 0.9 }}
            >z</motion.text>
          ))}
        </g>
      )}
    </motion.svg>
  );
}
