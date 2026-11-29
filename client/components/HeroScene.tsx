import { motion, useMotionValue, useReducedMotion, useSpring, useTransform } from "framer-motion";
import { useEffect, useMemo, useState } from "react";
import type { DayPart } from "@/lib/daypart";

/**
 * Banner background for the admin and instructor pages.
 * 1) If /images/campus.jpg exists it is used as a photo (slow zoom).
 * 2) Otherwise an illustrated campus is drawn in layers that drift with the mouse.
 *    The sky, light and windows follow the time of day (morning, noon, night).
 */
type Theme = {
  sky: [string, string, string, string];
  glow: [string, string, string];
  sun: { x: number; y: number; r: number; color: string };
  haze: string; hill1: string; hill2: string;
  hall: string; roof: string; roof2: string; col: string; trim: string; trim2: string;
  winOn: string; winOff: string; litRatio: number;
  ground: [string, string]; tree: string; tree2: string; path: string;
  stars: number; cloud: string; cloudOpacity: number;
};
const THEMES: Record<DayPart, Theme> = {
  morning: {
    sky: ["#3b4fa8", "#7d8fe0", "#f3b6a0", "#ffd9a8"],
    glow: ["#fff1d2", "#ffc590", "#ffb07a"],
    sun: { x: 1380, y: 330, r: 56, color: "#fff0d0" },
    haze: "#fbe2d4", hill1: "#5a68b8", hill2: "#45539e",
    hall: "#3a4794", roof: "#34408a", roof2: "#4553a6", col: "#5765b8", trim: "#46549f", trim2: "#3c4995",
    winOn: "#ffe4b8", winOff: "#6f7dc9", litRatio: 0.15,
    ground: ["#3b4c7e", "#2a375f"], tree: "#2e3d74", tree2: "#27346a", path: "#56649e",
    stars: 0, cloud: "#ffe9e2", cloudOpacity: 0.85,
  },
  noon: {
    sky: ["#1f63c8", "#3f8be0", "#7fbcf0", "#c9e6fb"],
    glow: ["#ffffff", "#fff6c9", "#ffe9a0"],
    sun: { x: 1260, y: 110, r: 50, color: "#fffbe6" },
    haze: "#ffffff", hill1: "#3c74b8", hill2: "#2f64a6",
    hall: "#2c4f94", roof: "#27478a", roof2: "#3460a8", col: "#4c76c0", trim: "#33599f", trim2: "#2b4f92",
    winOn: "#d8ecff", winOff: "#5f8fd4", litRatio: 0,
    ground: ["#2e5a7a", "#1f4260"], tree: "#245070", tree2: "#1d4462", path: "#5d86ad",
    stars: 0, cloud: "#ffffff", cloudOpacity: 0.95,
  },
  night: {
    sky: ["#050a1c", "#0d1a48", "#1c2f73", "#2d3f86"],
    glow: ["#f4f1ff", "#c9d2ff", "#8fa0ff"],
    sun: { x: 1380, y: 130, r: 40, color: "#f4f1ff" },
    haze: "#9aa8e6", hill1: "#13214f", hill2: "#0e1a42",
    hall: "#0a1332", roof: "#0b1536", roof2: "#101c45", col: "#17265a", trim: "#101c45", trim2: "#0d1840",
    winOn: "#ffd9a0", winOff: "#16275c", litRatio: 0.8,
    ground: ["#0d1838", "#060b1c"], tree: "#080f26", tree2: "#070d22", path: "#101c45",
    stars: 70, cloud: "#7f8fd0", cloudOpacity: 0.35,
  },
};
const fillT = (c: string) => ({ fill: c, transition: "fill 2.4s ease" });

export default function HeroScene({ className = "", part = "night" }: { className?: string; part?: DayPart }) {
  const T = THEMES[part];
  const reduce = useReducedMotion();
  const [photo, setPhoto] = useState<"loading" | "yes" | "no">("loading");
  useEffect(() => {
    const img = new Image();
    img.onload = () => setPhoto("yes");
    img.onerror = () => setPhoto("no");
    img.src = "/images/campus.jpg";
  }, []);

  const mx = useMotionValue(0);
  const sx = useSpring(mx, { stiffness: 40, damping: 18 });
  const far = useTransform(sx, (v) => v * -6);
  const mid = useTransform(sx, (v) => v * -14);
  const near = useTransform(sx, (v) => v * -26);
  const onMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (reduce) return;
    const r = e.currentTarget.getBoundingClientRect();
    mx.set(((e.clientX - r.left) / r.width - 0.5) * 2);
  };

  const columns = useMemo(() => Array.from({ length: 8 }, (_, i) => 640 + i * 46), []);
  const windows = useMemo(() => {
    const out: Array<{ x: number; y: number; on: boolean }> = [];
    for (let row = 0; row < 2; row++) for (let i = 0; i < 12; i++) out.push({ x: 560 + i * 40, y: 400 + row * 44, on: (i * 7 + row * 3) % 5 !== 0 });
    return out;
  }, []);

  return (
    <div className={`absolute inset-0 overflow-hidden ${className}`} onMouseMove={onMove} aria-hidden="true">
      {photo === "yes" && (
        <motion.img
          src="/images/campus.jpg"
          alt=""
          className="absolute inset-0 h-full w-full object-cover"
          initial={{ scale: 1.08 }}
          animate={{ scale: 1 }}
          transition={{ duration: 18, ease: "linear", repeat: Infinity, repeatType: "reverse" }}
        />
      )}
      {photo === "yes" && (
        <div
          className="absolute inset-0"
          style={{
            transition: "background 2.4s",
            background: part === "morning" ? "linear-gradient(180deg, rgba(255,170,120,.28), rgba(255,210,150,.12))" : part === "noon" ? "linear-gradient(180deg, rgba(120,190,255,.18), rgba(255,255,255,0))" : "linear-gradient(180deg, rgba(6,10,40,.55), rgba(10,20,70,.35))",
          }}
        />
      )}
      {photo === "no" && (
        <svg viewBox="0 0 1600 640" preserveAspectRatio="xMidYMid slice" className="absolute inset-0 h-full w-full">
          <defs>
            <linearGradient id="hs-sky" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor={T.sky[0]} />
              <stop offset=".45" stopColor={T.sky[1]} />
              <stop offset=".78" stopColor={T.sky[2]} />
              <stop offset="1" stopColor={T.sky[3]} />
            </linearGradient>
            <radialGradient id="hs-sun" cx=".5" cy=".5" r=".5">
              <stop offset="0" stopColor={T.glow[0]} stopOpacity="1" />
              <stop offset=".35" stopColor={T.glow[1]} stopOpacity=".5" />
              <stop offset="1" stopColor={T.glow[2]} stopOpacity="0" />
            </radialGradient>
            <linearGradient id="hs-ground" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor={T.ground[0]} />
              <stop offset="1" stopColor={T.ground[1]} />
            </linearGradient>
            <filter id="hs-blur"><feGaussianBlur stdDeviation="14" /></filter>
            <filter id="hs-soft"><feGaussianBlur stdDeviation="3" /></filter>
          </defs>
          <rect width="1600" height="640" fill="url(#hs-sky)" />

          {/* stars (night) */}
          {Array.from({ length: T.stars }, (_, i) => (
            <circle
              key={i} cx={(i * 197) % 1600} cy={(i * 83) % 330} r={(i % 3) * 0.6 + 0.7} fill="#fff"
              className={reduce ? undefined : "hs-twinkle"}
              style={{ animationDelay: `${(i % 9) * 0.45}s`, opacity: 0.25 + (i % 4) * 0.18 }}
            />
          ))}
          {part === "night" && !reduce && (
            <motion.line
              x1="200" y1="60" x2="290" y2="100" stroke="#fff" strokeWidth="2" strokeLinecap="round"
              initial={{ pathLength: 0, opacity: 0 }}
              animate={{ pathLength: [0, 1, 1], opacity: [0, 1, 0], x: [0, 220, 260], y: [0, 90, 110] }}
              transition={{ duration: 2.2, repeat: Infinity, repeatDelay: 9 }}
            />
          )}

          {/* sun or moon */}
          <motion.g initial={false} animate={{ x: 0, y: 0 }}>
            <circle cx={T.sun.x} cy={T.sun.y} r={T.sun.r * 4.6} fill="url(#hs-sun)" opacity={part === "night" ? 0.35 : 1} />
            <motion.circle
              cx={T.sun.x} cy={T.sun.y} r={T.sun.r} fill={T.sun.color}
              style={{ originX: `${T.sun.x}px`, originY: `${T.sun.y}px` }}
              animate={reduce || part === "night" ? undefined : { scale: [1, 1.07, 1] }}
              transition={{ duration: 4, repeat: Infinity, ease: "easeInOut" }}
            />
            {part === "night" && <circle cx={T.sun.x + 16} cy={T.sun.y - 10} r={T.sun.r * 0.92} fill="#0a1538" />}
          </motion.g>

          {/* drifting clouds */}
          <g opacity={T.cloudOpacity} style={{ transition: "opacity 2.4s" }}>
            {[
              { y: 110, s: 1, d: 70, o: 0 },
              { y: 190, s: 0.75, d: 95, o: -35 },
              { y: 70, s: 0.6, d: 120, o: -70 },
            ].map((c, i) => (
              <g
                key={i}
                className={reduce ? undefined : "hs-cloud"}
                style={{ animationDuration: `${c.d}s`, animationDelay: `${c.o * 1.4}s`, transform: reduce ? `translateX(${300 + i * 450}px)` : undefined }}
              >
                <g transform={`translate(0 ${c.y}) scale(${c.s})`} filter="url(#hs-soft)" style={fillT(T.cloud)}>
                  <ellipse cx="0" cy="20" rx="120" ry="28" />
                  <ellipse cx="-40" cy="4" rx="50" ry="34" />
                  <ellipse cx="30" cy="-6" rx="60" ry="42" />
                  <ellipse cx="80" cy="12" rx="44" ry="26" />
                </g>
              </g>
            ))}
          </g>

          {/* morning birds */}
          {part === "morning" && !reduce && [0, 1, 2].map((i) => (
            <motion.path
              key={i}
              d="M0 0 q8 -8 16 0 q8 -8 16 0"
              fill="none" stroke="#3b3f6e" strokeWidth="3" strokeLinecap="round"
              initial={{ x: -60, y: 160 + i * 26 }}
              animate={{ x: [-60, 1700], y: [160 + i * 26, 120 + i * 30, 170 + i * 20] }}
              transition={{ duration: 26 + i * 4, repeat: Infinity, ease: "linear", delay: i * 2.5 }}
            />
          ))}

          <motion.g style={{ x: far }}>
            <g filter="url(#hs-blur)" opacity=".45" style={fillT(T.haze)}>
              <ellipse cx="300" cy="300" rx="220" ry="20" />
              <ellipse cx="820" cy="330" rx="180" ry="16" />
            </g>
            <path d="M-100 470 C 200 400 380 440 640 420 S 1100 380 1700 450 L1700 640 L-100 640Z" style={fillT(T.hill1)} opacity=".9" />
          </motion.g>
          <motion.g style={{ x: mid }}>
            <path d="M-100 500 C 250 450 520 490 800 470 S 1250 440 1700 490 L1700 640 L-100 640Z" style={fillT(T.hill2)} />
            <g transform="translate(300 0)">
            {/* main hall */}
            <rect x="520" y="396" width="560" height="120" style={fillT(T.hall)} />
            <polygon points="560,396 800,318 1040,396" style={fillT(T.roof)} />
            <polygon points="600,396 800,336 1000,396" style={fillT(T.roof2)} />
            <rect x="770" y="262" width="60" height="58" style={fillT(T.hall)} />
            <path d="M770 262 Q800 222 830 262Z" style={fillT(T.roof)} />
            <rect x="798" y="196" width="4" height="40" style={fillT(T.hall)} />
            <motion.polygon
              points="802,198 836,208 802,218" fill="#e5d3ae" opacity=".95"
              style={{ originX: "802px", originY: "208px" }}
              animate={reduce ? undefined : { scaleX: [1, 0.86, 1.04, 1], skewY: [0, 4, -3, 0] }}
              transition={{ duration: 2.8, repeat: Infinity, ease: "easeInOut" }}
            />
            {columns.map((x) => (
              <rect key={x} x={x} y="404" width="14" height="112" style={fillT(T.col)} />
            ))}
            <rect x="500" y="510" width="600" height="14" style={fillT(T.trim)} />
            <rect x="480" y="522" width="640" height="12" style={fillT(T.trim2)} />
            {windows.map((w, i) => {
              const on = ((i * 37) % 100) / 100 < T.litRatio;
              return <rect key={i} x={w.x + 40} y={w.y + 16} width="14" height="26" style={fillT(on ? T.winOn : T.winOff)} opacity={on ? 0.9 : 0.85} />;
            })}
            {/* wings */}
            <rect x="260" y="440" width="260" height="76" style={fillT(T.hall)} />
            <rect x="1080" y="440" width="260" height="76" style={fillT(T.hall)} />
            {Array.from({ length: 6 }, (_, i) => (
              <g key={i}>
                <rect x={290 + i * 38} y="466" width="12" height="24" style={fillT(((i * 53) % 100) / 100 < T.litRatio ? T.winOn : T.winOff)} opacity=".85" />
                <rect x={1110 + i * 38} y="466" width="12" height="24" style={fillT(((i * 71 + 13) % 100) / 100 < T.litRatio ? T.winOn : T.winOff)} opacity=".85" />
              </g>
            ))}
            </g>
          </motion.g>
          <motion.g style={{ x: near }}>
            <rect y="520" width="1600" height="120" fill="url(#hs-ground)" />
            {[ [120, 500, 70], [210, 520, 52], [1400, 505, 74], [1490, 525, 50], [60, 530, 40], [1550, 530, 44] ].map(([x, y, r], i) => (
              <motion.g
                key={i}
                style={{ originX: `${x}px`, originY: `${y + 40}px` }}
                animate={reduce ? undefined : { rotate: [0, i % 2 ? 1.2 : -1.2, 0] }}
                transition={{ duration: 4 + i * 0.5, repeat: Infinity, ease: "easeInOut" }}
              >
                <rect x={x - 4} y={y} width="8" height="40" style={fillT(T.tree2)} />
                <circle cx={x} cy={y - 6} r={r} style={fillT(T.tree)} />
                <circle cx={x - r * 0.4} cy={y + 8} r={r * 0.7} style={fillT(T.tree2)} />
              </motion.g>
            ))}
            <path d="M700 640 L760 520 L840 520 L900 640Z" style={fillT(T.path)} opacity=".85" />
          </motion.g>
        </svg>
      )}
    </div>
  );
}
