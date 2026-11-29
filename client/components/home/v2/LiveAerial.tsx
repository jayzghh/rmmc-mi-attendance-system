import type { MotionValue } from "framer-motion";
import { useEffect, useRef, useState } from "react";

/*
 * The campus photo behind the hero, alive: it plays like drone footage.
 *
 * A depth map of the real photo (made offline from the picture itself,
 * near = bright) lets a small WebGL shader move the camera: a slow orbit
 * around the courtyard, so the near roofs slide against the far buildings
 * the way they do from a hovering drone. On top of that, soft cloud
 * shadows drift across the campus and the trees and the grass move a
 * little in the wind. The pointer and the page scroll nudge the camera too.
 *
 * It starts exactly on the still photo (no jump), and falls back to the
 * plain <img> with a slow CSS drift (no WebGL) or to the still photo
 * (reduced motion, or paused).
 */

const VERT = `
attribute vec2 aPos;
varying vec2 vUv;
void main() {
  vUv = vec2(aPos.x * 0.5 + 0.5, 0.5 - aPos.y * 0.5);
  gl_Position = vec4(aPos, 0.0, 1.0);
}`;

const FRAG = `
precision highp float;
uniform sampler2D uColor;
uniform sampler2D uDepth;
uniform vec2 uScale;   // object-fit: cover, as the <img> does it
uniform vec2 uShift;
uniform vec2 uOffset;  // camera move
uniform float uZoom;
uniform float uFocus;  // the depth that stays put (the courtyard)
uniform float uTime;
uniform float uLife;   // 0 = the still photo, 1 = clouds and wind fully on
varying vec2 vUv;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm(vec2 p) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 5; i++) { v += a * noise(p); p = p * 2.03 + vec2(1.7, 9.2); a *= 0.5; }
  return v;
}

void main() {
  vec2 base = (vUv - 0.5) / uZoom + 0.5;
  base = base * uScale + uShift;

  // camera move: shift each pixel by its depth; a few refinement steps keep
  // edges attached to the right layer
  vec2 p = base;
  for (int i = 0; i < 5; i++) {
    float d = texture2D(uDepth, p).r;
    p = base + uOffset * (d - uFocus);
  }
  float depth = texture2D(uDepth, p).r;

  // wind in the trees and the grass: green, leafy pixels sway a little
  vec3 c0 = texture2D(uColor, p).rgb;
  float leafy = smoothstep(0.015, 0.09, c0.g - max(c0.r, c0.b)) * uLife;
  vec2 gust = vec2(
    noise(p * vec2(180.0, 120.0) + uTime * vec2(1.3, 0.5)),
    noise(p * vec2(140.0, 190.0) - uTime * vec2(0.6, 1.1))
  ) - 0.5;
  float swell = 0.55 + 0.45 * noise(vec2(p.x * 3.0 - uTime * 0.35, p.y * 2.0));
  p += gust * leafy * swell * 0.0011;
  vec3 c = texture2D(uColor, clamp(p, 0.0, 1.0)).rgb;

  // cloud shadows drifting over the ground (flattened with distance, as
  // seen from above at an angle); none on the sky
  float squash = mix(0.45, 1.0, depth);
  vec2 g = vec2(p.x * 2.3, p.y * 3.2 / squash) + uTime * vec2(-0.028, 0.011);
  float n = fbm(g);
  float shade = smoothstep(0.52, 0.74, n) * smoothstep(0.04, 0.16, depth) * uLife;
  c *= mix(vec3(1.0), vec3(0.68, 0.72, 0.84), shade);
  c *= 1.0 + 0.035 * (1.0 - shade) * uLife;

  gl_FragColor = vec4(c, 1.0);
}`;

function compile(gl: WebGLRenderingContext, type: number, src: string): WebGLShader {
  const sh = gl.createShader(type);
  if (!sh) throw new Error("shader");
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh) || "compile");
  return sh;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((res, rej) => {
    const im = new Image();
    im.decoding = "async";
    im.onload = () => res(im);
    im.onerror = () => rej(new Error(src));
    im.src = src;
  });
}

/** "60% 58%" → [0.6, 0.58]; anything else → centre */
function objectPosition(el: HTMLImageElement): [number, number] {
  const parts = getComputedStyle(el).objectPosition.split(/\s+/);
  const pct = (s: string | undefined) => (s && s.endsWith("%") ? Number.parseFloat(s) / 100 : 0.5);
  return [pct(parts[0]), pct(parts[1])];
}

type Props = {
  src: string;
  srcSet: string;
  depth: string;
  /** mouse position, -0.5 … 0.5 */
  mx: MotionValue<number>;
  my: MotionValue<number>;
  /** hero scroll progress 0 … 1 */
  p: MotionValue<number>;
  /** reduced motion or paused: show the still photo */
  still: boolean;
};

export default function LiveAerial({ src, srcSet, depth, mx, my, p, still }: Props) {
  const img = useRef<HTMLImageElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [live, setLive] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (still) {
      setLive(false);
      return;
    }
    const el = canvas.current;
    const photo = img.current;
    if (!el || !photo) return;
    let gl: WebGLRenderingContext | null = null;
    try {
      gl = el.getContext("webgl", { alpha: false, antialias: false, powerPreference: "low-power" });
    } catch {
      gl = null;
    }
    if (!gl) {
      setFailed(true);
      return;
    }
    const g = gl;
    let raf = 0;
    let alive = true;
    const onLost = (e: Event) => {
      e.preventDefault();
      cancelAnimationFrame(raf);
      setLive(false);
      setFailed(true);
    };
    el.addEventListener("webglcontextlost", onLost);
    const onScreen = () => {
      const r = el.getBoundingClientRect();
      return r.bottom > 0 && r.top < window.innerHeight && r.width > 0;
    };

    (async () => {
      // the same picture the browser chose for the <img> (small on phones)
      if (!photo.complete) await new Promise((res) => photo.addEventListener("load", res, { once: true }));
      const [color, dep] = await Promise.all([loadImage(photo.currentSrc || src), loadImage(depth)]);
      if (!alive) return;
      const prog = g.createProgram();
      if (!prog) throw new Error("program");
      g.attachShader(prog, compile(g, g.VERTEX_SHADER, VERT));
      g.attachShader(prog, compile(g, g.FRAGMENT_SHADER, FRAG));
      g.linkProgram(prog);
      if (!g.getProgramParameter(prog, g.LINK_STATUS)) throw new Error("link");
      g.useProgram(prog);
      const buf = g.createBuffer();
      g.bindBuffer(g.ARRAY_BUFFER, buf);
      g.bufferData(g.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), g.STATIC_DRAW);
      const loc = g.getAttribLocation(prog, "aPos");
      g.enableVertexAttribArray(loc);
      g.vertexAttribPointer(loc, 2, g.FLOAT, false, 0, 0);

      const tex = (unit: number, image: HTMLImageElement) => {
        const t = g.createTexture();
        g.activeTexture(g.TEXTURE0 + unit);
        g.bindTexture(g.TEXTURE_2D, t);
        g.texImage2D(g.TEXTURE_2D, 0, g.RGB, g.RGB, g.UNSIGNED_BYTE, image);
        g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MIN_FILTER, g.LINEAR);
        g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MAG_FILTER, g.LINEAR);
        g.texParameteri(g.TEXTURE_2D, g.TEXTURE_WRAP_S, g.CLAMP_TO_EDGE);
        g.texParameteri(g.TEXTURE_2D, g.TEXTURE_WRAP_T, g.CLAMP_TO_EDGE);
      };
      tex(0, color);
      tex(1, dep);
      const u = (n: string) => g.getUniformLocation(prog, n);
      g.uniform1i(u("uColor"), 0);
      g.uniform1i(u("uDepth"), 1);
      g.uniform1f(u("uFocus"), 0.5);
      const uScale = u("uScale"), uShift = u("uShift"), uOffset = u("uOffset"), uZoom = u("uZoom"), uTime = u("uTime"), uLife = u("uLife");
      const aspect = color.naturalWidth / color.naturalHeight;

      const size = () => {
        const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
        const w = Math.max(1, Math.round(el.clientWidth * dpr));
        const h = Math.max(1, Math.round(el.clientHeight * dpr));
        if (el.width !== w || el.height !== h) {
          el.width = w;
          el.height = h;
          g.viewport(0, 0, w, h);
          // object-fit: cover with the <img>'s own object-position
          const [px, py] = objectPosition(photo);
          const box = w / h;
          const sx = box > aspect ? 1 : box / aspect;
          const sy = box > aspect ? aspect / box : 1;
          g.uniform2f(uScale, sx, sy);
          g.uniform2f(uShift, (1 - sx) * px, (1 - sy) * py);
        }
      };

      const TAU = Math.PI * 2;
      let t = 0, cx = 0, cy = 0, last = performance.now(), shown = false;
      const frame = (now: number) => {
        raf = requestAnimationFrame(frame);
        const dt = Math.min(0.05, (now - last) / 1000);
        last = now;
        if (document.hidden || !onScreen()) return;
        t += dt;
        size();
        // a slow orbit, like a drone holding over the courtyard; it starts
        // from the still photo, so nothing jumps when the canvas appears
        const orbitX = Math.sin((t * TAU) / 34) * 0.05;
        const orbitY = Math.sin((t * TAU) / 51) * 0.022;
        const zoom = 1 + 0.045 * (0.5 - 0.5 * Math.cos((t * TAU) / 46));
        const tx = orbitX + mx.get() * 0.05;
        const ty = orbitY + my.get() * 0.025 - p.get() * 0.04;
        const k = 1 - Math.exp(-dt * 3);
        cx += (tx - cx) * k;
        cy += (ty - cy) * k;
        g.uniform2f(uOffset, cx, cy);
        g.uniform1f(uZoom, zoom);
        g.uniform1f(uTime, t);
        g.uniform1f(uLife, Math.min(1, t / 4));
        g.drawArrays(g.TRIANGLE_STRIP, 0, 4);
        if (!shown) {
          shown = true;
          setLive(true);
        }
      };
      raf = requestAnimationFrame(frame);
    })().catch((err: unknown) => {
      console.warn("Moving campus is off; showing the photo.", err);
      if (alive) {
        setLive(false);
        setFailed(true);
      }
    });

    return () => {
      alive = false;
      cancelAnimationFrame(raf);
      el.removeEventListener("webglcontextlost", onLost);
    };
  }, [src, depth, mx, my, p, still]);

  const mode = still ? "" : live ? " is-live" : failed ? " is-drift" : "";
  return (
    <span className={`h3-aerial${mode}`}>
      <img ref={img} src={src} srcSet={srcSet} sizes="100vw" alt="" decoding="async" />
      <canvas ref={canvas} aria-hidden="true" />
    </span>
  );
}
