import type { MotionValue } from "framer-motion";
import { useEffect, useRef, useState } from "react";

/*
 * The hero photo, alive. A depth map of the real photo (made offline from
 * the picture itself, near = bright) lets a small WebGL shader move the
 * camera: the students turn slightly as the mouse moves, drift on their own
 * when nobody touches the page, and tilt as you scroll. On arrival the photo
 * is "printed" onto the sheet: newsprint halftone dots in school ink, swept
 * into full colour by a scan line. Scrolling away turns it back to print.
 *
 * Falls back to the plain <img> (no WebGL, reduced motion, or an error).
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
uniform vec2 uOffset;
uniform float uFocus;
uniform float uReveal;
uniform float uPrint;
uniform vec2 uRes;
uniform float uTime;
varying vec2 vUv;

void main() {
  // camera move: shift each pixel by its depth; a few refinement steps keep
  // edges attached to the right layer
  vec2 p = vUv;
  for (int i = 0; i < 6; i++) {
    float d = texture2D(uDepth, p).r;
    p = vUv + uOffset * (d - uFocus);
  }
  vec4 c = texture2D(uColor, clamp(p, 0.0, 1.0));
  float a = c.a;

  // newsprint halftone in school ink
  float lum = dot(c.rgb, vec3(0.299, 0.587, 0.114));
  float cell = 6.0;
  vec2 px = vUv * uRes;
  float s = 0.7071;
  vec2 g = mat2(s, -s, s, s) * px / cell;
  vec2 f = fract(g) - 0.5;
  float r = sqrt(clamp(1.0 - lum, 0.0, 1.0)) * 0.62;
  float aa = 1.2 / cell;
  float dotMask = smoothstep(r + aa, r - aa, length(f));
  vec3 ink = vec3(0.078, 0.102, 0.275);
  vec3 paper = vec3(0.945, 0.925, 0.875);
  vec3 printed = mix(paper, ink, dotMask);

  // diagonal scan that turns print into photo
  float edge = vUv.x * 0.32 + (1.0 - vUv.y) * 0.68;
  float front = uReveal * 1.3 - 0.15;
  float photo = 1.0 - smoothstep(front - 0.12, front, edge);
  photo *= (1.0 - uPrint);
  vec3 col = mix(printed, c.rgb, photo);
  float line = exp(-pow((edge - front + 0.06) * 32.0, 2.0)) * step(0.001, uReveal) * step(uReveal, 0.999);
  col += vec3(0.20, 0.35, 0.95) * line * 0.28;

  gl_FragColor = vec4(col * a, a);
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

type Props = {
  src: string;
  depth: string;
  alt: string;
  /** mouse position, -0.5 … 0.5 */
  mx: MotionValue<number>;
  my: MotionValue<number>;
  /** hero scroll progress 0 … 1 */
  p: MotionValue<number>;
  ready: boolean;
  still: boolean;
  /** skip the newsprint print-in (for a photo that sits on a photo) */
  printless?: boolean;
};

export default function LivePhoto({ src, depth, alt, mx, my, p, ready, still, printless = false }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [live, setLive] = useState(false);
  const readyRef = useRef(ready);
  readyRef.current = ready;

  useEffect(() => {
    if (still) return;
    const el = canvas.current;
    if (!el) return;
    let gl: WebGLRenderingContext | null = null;
    try {
      gl = el.getContext("webgl", { premultipliedAlpha: true, alpha: true, antialias: false });
    } catch {
      gl = null;
    }
    if (!gl) return;
    const g = gl;
    let raf = 0;
    let alive = true;
    const onScreen = () => {
      const r = el.getBoundingClientRect();
      return r.bottom > -100 && r.top < window.innerHeight + 100 && r.width > 0;
    };

    (async () => {
      const [img, dep] = await Promise.all([loadImage(src), loadImage(depth)]);
      if (!alive) return;
      const prog = g.createProgram();
      if (!prog) return;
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
        g.pixelStorei(g.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
        g.texImage2D(g.TEXTURE_2D, 0, g.RGBA, g.RGBA, g.UNSIGNED_BYTE, image);
        g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MIN_FILTER, g.LINEAR);
        g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MAG_FILTER, g.LINEAR);
        g.texParameteri(g.TEXTURE_2D, g.TEXTURE_WRAP_S, g.CLAMP_TO_EDGE);
        g.texParameteri(g.TEXTURE_2D, g.TEXTURE_WRAP_T, g.CLAMP_TO_EDGE);
      };
      tex(0, img);
      tex(1, dep);
      const u = (n: string) => g.getUniformLocation(prog, n);
      g.uniform1i(u("uColor"), 0);
      g.uniform1i(u("uDepth"), 1);
      const uOffset = u("uOffset"), uFocus = u("uFocus"), uReveal = u("uReveal"), uPrint = u("uPrint"), uRes = u("uRes"), uTime = u("uTime");
      g.uniform1f(uFocus, 0.55);
      g.enable(g.BLEND);
      g.blendFunc(g.ONE, g.ONE_MINUS_SRC_ALPHA);

      const size = () => {
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const w = Math.max(1, Math.round(el.clientWidth * dpr));
        const h = Math.max(1, Math.round(el.clientHeight * dpr));
        if (el.width !== w || el.height !== h) { el.width = w; el.height = h; }
        g.viewport(0, 0, w, h);
        g.uniform2f(uRes, w, h);
      };

      let reveal = 0, cx = 0, cy = 0, last = performance.now(), t = 0, wait = 0.55;
      const frame = (now: number) => {
        raf = requestAnimationFrame(frame);
        const dt = Math.min(0.05, (now - last) / 1000);
        last = now;
        if (document.hidden || !onScreen()) return;
        t += dt;
        size();
        if (printless) reveal = 1;
        else if (readyRef.current) {
          if (wait > 0) wait -= dt;
          else reveal = Math.min(1, reveal + dt / 1.6);
        }
        const sp = p.get();
        // idle orbit + mouse + scroll, eased
        const tx = Math.sin(t * 0.45) * 0.022 + mx.get() * 0.07;
        const ty = Math.cos(t * 0.33) * 0.012 + my.get() * 0.04 + sp * 0.05;
        const k = 1 - Math.exp(-dt * 4);
        cx += (tx - cx) * k;
        cy += (ty - cy) * k;
        g.uniform2f(uOffset, cx, cy);
        g.uniform1f(uReveal, reveal);
        g.uniform1f(uPrint, printless ? 0 : Math.min(1, Math.max(0, (sp - 0.6) / 0.35)) * 0.85);
        g.uniform1f(uTime, t);
        g.clearColor(0, 0, 0, 0);
        g.clear(g.COLOR_BUFFER_BIT);
        g.drawArrays(g.TRIANGLE_STRIP, 0, 4);
      };
      setLive(true);
      raf = requestAnimationFrame(frame);
    })().catch(() => setLive(false));

    return () => {
      alive = false;
      cancelAnimationFrame(raf);
    };
  }, [src, depth, mx, my, p, still, printless]);

  return (
    <span className={`h3-live${live ? " is-live" : ""}`}>
      <img src={src} alt={alt} />
      <canvas ref={canvas} aria-hidden="true" />
    </span>
  );
}
