/**
 * Pip lives on the sign-in / sign-up form itself.
 *
 * Every frame we read where the real buttons and fields are on screen
 * (getBoundingClientRect), so Pip stays glued to the layout while you scroll,
 * resize, or switch between Sign in and Create account:
 *   - at rest Pip strolls along the top of the Sign in / Create account switch,
 *   - focus a field and Pip ducks down and pops up behind its label, peeking
 *     over the box and watching your cursor as you type,
 *   - password field: covers its eyes,
 *   - hover the Google or Sign in button: points at it,
 *   - submitting: waits by the button thinking, cheers or droops after,
 *   - idle (calmly, now and then): strolls, waves, looks around, sways, naps,
 *   - click it for a tip, or drag it and drop it on any button or field.
 */
import { useEffect, useRef, useState } from "react";
import PipCanvas, { createMotion, type PipAction, type PipMood } from "@/components/auth/Companion3D";

export type PipStatus = "idle" | "scanning" | "present" | "denied" | "google";

type Props = {
  mood: PipMood;
  message: string;
  focused: string;
  status: PipStatus;
  mode: "login" | "signup";
  onPoke: () => void;
};

type Goal = { key: string; kind: "top" | "side" | "peek"; u?: number };
type Pt = { x: number; y: number };

const BOX_W = 120;
const BOX_H = 130;
const FEET_Y = 108; // feet sit this far from the top of the box
const CLIP_H = 112; // the box hides everything below the feet line (Pip "sinks" behind edges)
const PEEK_SINK = 42; // over a field, only Pip's head and shoulders show above the box
const HIDDEN_SINK = 100; // fully tucked away

const IDLE_LINES = {
  wave: ["Hi there! 👋", "Hello, classmate!", "Psst — I'm Pip."],
  dance: ["♪ Present, present! ♪", "Little attendance dance!", "♪ On time, every time ♪"],
  flip: ["Ta-da!", "Did you see that?", "Backflip! 10 points."],
  look: ["Hmm… where's everyone?", "Nice campus today."],
  visit: ["What does this one do?", "Ooh, a button.", "Just checking things."],
  wake: ["Huh? I'm up! I'm up!", "Oh! Welcome back."],
};
const pick = (a: string[]) => a[Math.floor(Math.random() * a.length)];
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

function elFor(key: string): HTMLElement | null {
  if (typeof document === "undefined") return null;
  if (key.startsWith("field:")) {
    // Use the whole visible field box (icon + input + eye button), not just the <input>.
    const input = document.querySelector<HTMLElement>(`input[name="${key.slice(6)}"]`);
    return (input?.closest(".rx-field") as HTMLElement | null) ?? input;
  }
  return document.querySelector<HTMLElement>(`[data-pip="${key}"]`);
}

function visible(r: DOMRect): boolean {
  return r.width > 0 && r.height > 0 && r.bottom > 40 && r.top < window.innerHeight - 20;
}

/** Screen point where Pip's feet should be for this goal, plus which way to face. */
function spotFor(goal: Goal, k: number): (Pt & { face: number }) | null {
  const el = elFor(goal.key);
  if (!el) return null;
  const r = el.getBoundingClientRect();
  if (!visible(r)) return null;
  if (goal.kind === "peek") {
    const label = el.closest("label")?.querySelector(".rx-label");
    let textRight = r.left;
    if (label) {
      const range = document.createRange();
      range.selectNodeContents(label);
      textRight = range.getBoundingClientRect().right;
    }
    const x = clamp(textRight + 44 * k, r.left + 40 * k, r.right - 40 * k);
    return { x, y: r.top, face: 0 };
  }
  if (goal.kind === "top") {
    let u = goal.u ?? 0.5;
    // Phones: the logo and Home link sit right above the switch, so keep to the middle.
    if (goal.key === "switch" && window.innerWidth < 640) u = 0.4 + (clamp(u, 0.1, 0.9) - 0.1) * 0.25;
    // Only stand on top if Pip's head still fits on screen; else stand beside it.
    if (r.top > 96 * k) return { x: r.left + clamp(u, 0.08, 0.92) * r.width, y: r.top, face: 0 };
  }
  const gap = 52 * k;
  if (window.innerWidth - r.right >= gap + 30 * k) return { x: r.right + gap, y: r.bottom, face: -1 };
  if (r.left >= gap + 30 * k) return { x: r.left - gap, y: r.bottom, face: 1 };
  // No room at the sides (phones): stand on top of it, between the label and
  // any link on the right ("Forgot it?").
  return { x: r.left + r.width * 0.6, y: r.top, face: 0 };
}

/** Where the text cursor is inside a focused input, so Pip watches you type. */
let measureCtx: CanvasRenderingContext2D | null = null;
function caretPoint(input: HTMLInputElement): Pt {
  const r = input.getBoundingClientRect();
  const cs = getComputedStyle(input);
  measureCtx = measureCtx ?? document.createElement("canvas").getContext("2d");
  const n = input.selectionStart ?? input.value.length;
  const text = input.type === "password" ? "•".repeat(n) : input.value.slice(0, n);
  let w = 0;
  if (measureCtx) {
    measureCtx.font = cs.font || `${cs.fontSize} ${cs.fontFamily}`;
    w = measureCtx.measureText(text).width;
  }
  const left = r.left + parseFloat(cs.paddingLeft || "0") + parseFloat(cs.borderLeftWidth || "0");
  return { x: clamp(left + w - input.scrollLeft, r.left, r.right - 8), y: r.top + r.height / 2 };
}

export default function PipCompanion({ mood, message, focused, status, mode, onPoke }: Props) {
  const boxRef = useRef<HTMLDivElement>(null);
  const hitRef = useRef<HTMLDivElement>(null);
  const bubbleRef = useRef<HTMLDivElement>(null);
  const [motion] = useState(createMotion);
  const [bubble, setBubble] = useState<{ text: string; n: number } | null>(null);
  const [moodOverride, setMoodOverride] = useState<PipMood | null>(null);

  // Live inputs for the animation loop (no re-render needed).
  const props = useRef({ mood, focused, status, mode });
  props.current = { mood, focused, status, mode };

  const sim = useRef({
    x: -999,
    y: -999,
    goalKey: "",
    jump: null as null | { from: Pt; t: number; dur: number; h: number },
    homeU: mode === "login" ? 0.25 : 0.75,
    nextIdle: 3 + Math.random() * 3,
    actionLeft: 0,
    visit: null as null | { key: string; left: number },
    drop: null as null | { goal: Goal; left: number },
    hover: "",
    pointer: { x: 0, y: 0, at: 0 },
    lastActive: performance.now(),
    sleeping: false,
    drag: null as null | { sx: number; sy: number; moved: boolean; id: number },
    reduce: false,
    /** Right edge of the element Pip stands beside (keeps the bubble off it). */
    keepRightOf: 0,
    /** How far Pip is tucked down behind the edge it stands on (box px). */
    sink: HIDDEN_SINK,
    /** Pop transition: sink out of the old spot, pop up at the new one. */
    pop: null as null | { phase: "out" | "in"; t: number; from: number },
  });

  const say = (text: string) => setBubble((b) => ({ text, n: (b?.n ?? 0) + 1 }));

  // Contextual lines from the form (focus, errors, success…).
  const lastMsg = useRef("");
  useEffect(() => {
    if (message && message !== lastMsg.current) {
      lastMsg.current = message;
      say(message);
    }
  }, [message]);

  // Hide the bubble after a while, unless something important is going on.
  useEffect(() => {
    if (!bubble) return;
    const sticky = mood === "shy" || mood === "peek" || mood === "think" || mood === "sad" || mood === "happy" || moodOverride === "idle";
    if (sticky) return;
    const id = window.setTimeout(() => setBubble(null), 4600);
    return () => window.clearTimeout(id);
  }, [bubble, mood, moodOverride]);

  // Switching Sign in / Create account: hop over the active tab.
  useEffect(() => {
    const s = sim.current;
    s.homeU = mode === "login" ? 0.25 : 0.75;
    s.goalKey = ""; // forces a jump
  }, [mode]);

  // Pointer, keyboard, hover tracking.
  useEffect(() => {
    const s = sim.current;
    s.reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    let hoverTimer = 0;
    const wake = () => {
      s.lastActive = performance.now();
      if (s.sleeping) {
        s.sleeping = false;
        motion.action = "none";
        setMoodOverride(null);
        say(pick(IDLE_LINES.wake));
        hopInPlace(22, 0.4);
      }
    };
    const onMove = (e: PointerEvent) => {
      s.pointer = { x: e.clientX, y: e.clientY, at: performance.now() };
      wake();
    };
    const onOver = (e: PointerEvent) => {
      const el = (e.target as HTMLElement | null)?.closest?.("[data-pip]") as HTMLElement | null;
      const key = el?.dataset.pip ?? "";
      window.clearTimeout(hoverTimer);
      if (key === "google" || key === "submit") hoverTimer = window.setTimeout(() => (s.hover = key), 280);
      else hoverTimer = window.setTimeout(() => (s.hover = ""), 450);
    };
    window.addEventListener("pointermove", onMove, { passive: true });
    window.addEventListener("keydown", wake);
    window.addEventListener("scroll", wake, { passive: true });
    document.addEventListener("pointerover", onOver);
    return () => {
      window.clearTimeout(hoverTimer);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("keydown", wake);
      window.removeEventListener("scroll", wake);
      document.removeEventListener("pointerover", onOver);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const hopInPlace = (h: number, dur: number) => {
    const s = sim.current;
    if (s.reduce || s.x < -900) return;
    s.jump = { from: { x: s.x, y: s.y }, t: 0, dur, h };
  };

  const startAction = (a: PipAction, seconds: number) => {
    motion.action = a;
    motion.actionT = 0;
    sim.current.actionLeft = seconds;
  };

  // The animation loop.
  useEffect(() => {
    const s = sim.current;
    let raf = 0;
    let last = performance.now();

    const chooseGoal = (): Goal => {
      const p = props.current;
      if (p.status === "present" || p.status === "denied" || p.status === "scanning") return { key: "submit", kind: "side" };
      if (p.status === "google") return { key: "google", kind: "side" };
      if (p.focused) return { key: `field:${p.focused}`, kind: "peek" };
      if (s.drop) return s.drop.goal;
      if (s.visit) return { key: s.visit.key, kind: "side" };
      return { key: "switch", kind: "top", u: s.homeU };
    };

    const idleTick = (dt: number, goal: Goal) => {
      const p = props.current;
      const calm = p.status === "idle" && !p.focused && p.mood === "idle" && !s.drag?.moved;
      if (!calm || s.reduce) { s.nextIdle = Math.max(s.nextIdle, 2.5); return; }
      // Nap after 25 s with nothing happening.
      if (!s.sleeping && performance.now() - s.lastActive > 25000 && goal.key === "switch" && !s.jump) {
        s.sleeping = true;
        motion.action = "sleep";
        s.actionLeft = Infinity;
        setMoodOverride("idle");
        say("Zzz…");
        return;
      }
      if (s.sleeping || s.actionLeft > 0 || s.jump) return;
      s.nextIdle -= dt;
      if (s.nextIdle > 0) return;
      s.nextIdle = 9 + Math.random() * 7;
      const roll = Math.random();
      if (roll < 0.4) {
        s.homeU = 0.15 + Math.random() * 0.7; // short calm stroll
      } else if (roll < 0.65) {
        startAction("wave", 1.6);
        say(pick(IDLE_LINES.wave));
      } else if (roll < 0.85) {
        startAction("look", 2.4);
        if (Math.random() < 0.4) say(pick(IDLE_LINES.look));
      } else {
        startAction("dance", 2);
        say(pick(IDLE_LINES.dance));
      }
    };

    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      const dt = Math.min((now - last) / 1000, 0.05);
      last = now;
      const k = window.innerWidth < 640 ? 0.68 : 1;

      // Timers.
      if (s.actionLeft > 0 && s.actionLeft !== Infinity) {
        s.actionLeft -= dt;
        motion.actionT += dt;
        if (s.actionLeft <= 0 && motion.action !== "sleep") motion.action = "none";
      } else if (motion.action === "sleep") motion.actionT += dt;
      if (s.visit && (s.visit.left -= dt) <= 0) s.visit = null;
      if (s.drop && (s.drop.left -= dt) <= 0) s.drop = null;
      motion.land = Math.max(0, motion.land - dt * 4);

      const goal = chooseGoal();
      if (props.current.status !== "idle" || props.current.focused) {
        // Something real is happening: drop the idle antics.
        s.visit = null;
        if (motion.action === "wave" || motion.action === "dance" || motion.action === "look") { motion.action = "none"; s.actionLeft = 0; }
      }
      idleTick(dt, goal);
      if (s.hover && !props.current.focused && props.current.status === "idle" && !s.sleeping) motion.action = "point";
      else if (motion.action === "point") motion.action = "none";
      if (props.current.status === "present") motion.action = "cheer";
      else if (motion.action === "cheer") motion.action = "none";

      // Target spot (fallbacks: home, then bottom-right corner of the screen).
      let spot = spotFor(goal, k);
      let key = goal.key;
      if (!spot) { spot = spotFor({ key: "switch", kind: "top", u: s.homeU }, k); key = "switch"; }
      if (!spot) { spot = { x: window.innerWidth - 64 * k, y: window.innerHeight - 8, face: 0 }; key = "corner"; }

      if (s.x < -900) { s.x = spot.x; s.y = spot.y; s.goalKey = key; s.pop = { phase: "in", t: 0, from: HIDDEN_SINK }; }
      {
        const el = goal.kind === "side" && spot.face === -1 && key === goal.key ? elFor(key) : null;
        const r = el?.getBoundingClientRect();
        s.keepRightOf = r && spot.x > r.right ? r.right : 0;
      }

      if (s.drag?.moved) {
        // Being carried: follow the pointer (held by the head).
        motion.dragging = true;
        s.sink = 0;
        s.pop = null;
        motion.walking = false;
        motion.air = 0;
        s.x += (s.pointer.x - s.x) * Math.min(1, dt * 18);
        s.y += (s.pointer.y + 70 * k - s.y) * Math.min(1, dt * 18);
        motion.facing = clamp((s.pointer.x - s.x) / 30, -1, 1);
      } else {
        motion.dragging = false;
        const dx = spot.x - s.x;
        const sinkTarget = goal.kind === "peek" && key === goal.key ? PEEK_SINK : 0;
        if (key !== s.goalKey && !s.pop) {
          // Moving somewhere else: duck down out of sight, then pop up there.
          s.jump = null;
          s.pop = { phase: "out", t: 0, from: s.sink };
        }
        if (s.pop) {
          const p = s.pop;
          motion.walking = false;
          if (p.phase === "out") {
            p.t = Math.min(1, p.t + dt / (s.reduce ? 0.01 : 0.16));
            s.sink = p.from + (HIDDEN_SINK - p.from) * p.t * p.t;
            motion.air = 0;
            if (p.t >= 1) {
              s.x = spot.x;
              s.y = spot.y;
              s.goalKey = key;
              s.pop = { phase: "in", t: 0, from: HIDDEN_SINK };
            }
          } else {
            p.t = Math.min(1, p.t + dt / (s.reduce ? 0.01 : 0.34));
            // ease-out-back: a little overshoot so it "pops"
            const c = 1.9;
            const e = 1 + (c + 1) * Math.pow(p.t - 1, 3) + c * Math.pow(p.t - 1, 2);
            s.sink = HIDDEN_SINK + (sinkTarget - HIDDEN_SINK) * e;
            s.x = spot.x;
            s.y = spot.y;
            motion.air = p.t < 1 ? 0.3 : 0; // little wing flutter while popping up
            motion.facing = spot.face;
            if (p.t >= 1) { s.pop = null; motion.air = 0; s.sink = sinkTarget; }
          }
        } else if (s.jump) {
          // Small hop in place (poke, waking up).
          const j = s.jump;
          j.t = Math.min(1, j.t + dt / j.dur);
          s.x = spot.x;
          s.y = spot.y - j.h * 4 * j.t * (1 - j.t);
          motion.air = j.t;
          if (j.t >= 1) { s.jump = null; motion.air = 0; motion.land = 1; }
        } else {
          motion.air = 0;
          s.sink += (sinkTarget - s.sink) * Math.min(1, dt * 10);
          s.y = spot.y; // stay glued to the element while scrolling
          if (Math.abs(dx) > 2.5 && !s.reduce && Math.abs(dx) < 400) {
            const speed = 90 * k;
            s.x += Math.sign(dx) * Math.min(Math.abs(dx), speed * dt);
            motion.walking = true;
            motion.facing = Math.sign(dx);
          } else {
            s.x = spot.x;
            motion.walking = false;
            motion.facing = spot.face;
          }
        }
      }

      // What Pip looks at: your text cursor, the hovered button, or your pointer.
      const headX = s.x;
      const headY = s.y - (72 - s.sink) * k;
      let look: Pt | null = null;
      const active = document.activeElement as HTMLInputElement | null;
      if (props.current.focused && active?.tagName === "INPUT") look = caretPoint(active);
      else if (s.hover) { const el = elFor(s.hover); if (el) { const r = el.getBoundingClientRect(); look = { x: r.left + r.width / 2, y: r.top + r.height / 2 }; } }
      else if (now - s.pointer.at < 4000) look = s.pointer;
      if (motion.dragging) look = { x: s.x, y: s.y + 200 };
      motion.lookX = look ? clamp((look.x - headX) / 260, -1, 1) : 0;
      motion.lookY = look ? clamp(-(look.y - headY) / 260, -1, 1) : 0;

      // Place the box and the bubble.
      const box = boxRef.current;
      if (box) {
        box.style.transform = `translate3d(${(s.x - BOX_W / 2).toFixed(1)}px, ${(s.y - FEET_Y).toFixed(1)}px, 0) scale(${k})`;
        const inner = box.firstElementChild as HTMLElement | null;
        if (inner) inner.style.transform = `translateY(${s.sink.toFixed(1)}px)`;
        box.style.visibility = s.sink > HIDDEN_SINK - 4 ? "hidden" : "visible";
      }
      const hit = hitRef.current;
      if (hit) hit.style.pointerEvents = props.current.focused ? "none" : "auto";
      const b = bubbleRef.current;
      if (b) {
        const inner = b.firstElementChild as HTMLElement | null;
        const room = s.keepRightOf ? window.innerWidth - 10 - (s.keepRightOf + 6) : 0;
        const squeeze = s.keepRightOf > 0 && room >= 110 && !s.jump;
        if (inner) inner.style.maxWidth = squeeze ? `${Math.min(210, room)}px` : "";
        const w = b.offsetWidth || 160;
        const h = b.offsetHeight || 48;
        const above = s.y - (FEET_Y - 14 - s.sink) * k;
        const peeking = s.sink > 10;
        if (!peeking && above - h > 8) {
          // Room above the head: classic speech bubble.
          const minC = squeeze ? s.keepRightOf + 6 + w / 2 : w / 2 + 8;
          const cx = clamp(s.x, minC, Math.max(minC, window.innerWidth - w / 2 - 8));
          b.dataset.side = "top";
          b.style.transform = `translate3d(${(cx - w / 2).toFixed(1)}px, ${(above - h).toFixed(1)}px, 0)`;
          b.style.setProperty("--arrow", `${clamp(s.x - cx + w / 2, 16, w - 16).toFixed(0)}px`);
        } else {
          // Near the top of the screen: talk from the side instead.
          const leftRoom = s.x - 46 * k - w;
          const rightFits = s.x + 46 * k + w < window.innerWidth - 8;
          const onLeft = peeking ? !rightFits && leftRoom > 8 : leftRoom > 8;
          const bx = onLeft ? leftRoom : s.x + 46 * k;
          const headMid = s.y - (62 - s.sink) * k;
          const by = clamp(headMid - h / 2, 8, window.innerHeight - h - 8);
          b.dataset.side = onLeft ? "left" : "right";
          b.style.transform = `translate3d(${bx.toFixed(1)}px, ${by.toFixed(1)}px, 0)`;
          b.style.setProperty("--arrow", `${clamp(headMid - by, 14, h - 14).toFixed(0)}px`);
        }
      }
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [motion]);

  // Click = tip + hop. Drag = carry Pip and drop it on any button or field.
  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const s = sim.current;
    s.drag = { sx: e.clientX, sy: e.clientY, moved: false, id: e.pointerId };
    s.pointer = { x: e.clientX, y: e.clientY, at: performance.now() };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const s = sim.current;
    if (!s.drag) return;
    if (!s.drag.moved && Math.hypot(e.clientX - s.drag.sx, e.clientY - s.drag.sy) > 6) {
      s.drag.moved = true;
      s.jump = null;
      s.sleeping = false;
      motion.action = "none";
      setMoodOverride(null);
      say("Wheee!");
    }
  };
  const onPointerUp = () => {
    const s = sim.current;
    const d = s.drag;
    s.drag = null;
    if (!d) return;
    if (!d.moved) {
      onPoke();
      hopInPlace(24, 0.45);
      return;
    }
    // Drop: land on the nearest button or field.
    const k = window.innerWidth < 640 ? 0.68 : 1;
    const keys = ["google", "submit", ...Array.from(document.querySelectorAll<HTMLInputElement>("form input[name]")).map((i) => `field:${i.name}`)];
    let best: { goal: Goal; d: number } | null = null;
    const sw = elFor("switch")?.getBoundingClientRect();
    if (sw && visible(sw)) {
      const u = clamp((s.x - sw.left) / sw.width, 0.1, 0.9);
      best = { goal: { key: "switch", kind: "top", u }, d: Math.hypot(s.x - (sw.left + u * sw.width), s.y - sw.top) };
    }
    for (const key of keys) {
      const goal: Goal = { key, kind: key.startsWith("field:") ? "peek" : "side" };
      const p = spotFor(goal, k);
      if (!p) continue;
      const dist = Math.hypot(s.x - p.x, s.y - p.y);
      if (!best || dist < best.d) best = { goal, d: dist };
    }
    if (best) {
      if (best.goal.key === "switch") { s.homeU = best.goal.u ?? 0.5; s.drop = null; }
      else s.drop = { goal: best.goal, left: 7 };
    }
    s.goalKey = ""; // fall to the new spot
    s.lastActive = performance.now();
    say(pick(["Nice throw!", "Safe landing!", "I like it here."]));
  };

  const shownMood = moodOverride ?? mood;

  return (
    <>
      <div ref={boxRef} className="pip-box" aria-hidden>
        <div className="pip-inner">
        <PipCanvas mood={shownMood} motion={motion} />
        <div
          ref={hitRef}
          className="pip-hit"
          title="Pip — click me, or drag me around"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
        />
        </div>
      </div>
      <div ref={bubbleRef} className="pip-bubble-wrap" role="status" aria-live="polite">
        {bubble && <div key={bubble.n} className="pip-bubble">{bubble.text}</div>}
      </div>
    </>
  );
}
