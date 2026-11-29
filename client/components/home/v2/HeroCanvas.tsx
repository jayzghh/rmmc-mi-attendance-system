import { Canvas, useFrame, useThree } from "@react-three/fiber";
import type { MotionValue } from "framer-motion";
import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { TextGeometry } from "three/examples/jsm/geometries/TextGeometry.js";
import { FontLoader, type Font } from "three/examples/jsm/loaders/FontLoader.js";

/*
 * WebGL backdrop for the hero (lazy-loaded):
 *  1. a full-screen shader — slow, domain-warped "silk" in the school's navy
 *     and blues, light rays behind the students, and a soft light that
 *     follows the mouse;
 *  2. three glass letters, P · L · A (Present, Late, Absent), set in the
 *     page's display font, refracting the backdrop;
 *  3. drifting dust for depth.
 * Everything reads the hero's scroll progress, so it rises and fades as the
 * hero is scrolled away.
 */

const BG_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.9999, 1.0);
}`;

const BG_FRAG = /* glsl */ `
precision highp float;
uniform float uTime;
uniform vec2 uRes;
uniform vec2 uMouse;
uniform float uScroll;
uniform float uIntro;
varying vec2 vUv;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
}
float fbm(vec2 p) {
  float v = 0.0, a = 0.5;
  mat2 m = mat2(1.6, 1.2, -1.2, 1.6);
  for (int i = 0; i < 5; i++) { v += a * noise(p); p = m * p; a *= 0.5; }
  return v;
}

void main() {
  float aspect = uRes.x / uRes.y;
  vec2 p = (vUv - 0.5) * vec2(aspect, 1.0);
  float t = uTime * 0.035;

  vec2 q = vec2(fbm(p * 1.3 + vec2(t, -t)), fbm(p * 1.3 + vec2(5.2, 1.3) - t));
  vec2 r = vec2(fbm(p * 1.5 + 1.9 * q + vec2(1.7, 9.2) + t * 1.4), fbm(p * 1.5 + 1.9 * q + vec2(8.3, 2.8) - t));
  float f = fbm(p * 1.1 + 1.7 * r - vec2(0.0, uScroll * 0.6));

  vec3 deep  = vec3(0.035, 0.045, 0.235);
  vec3 navy  = vec3(0.070, 0.098, 0.470);
  vec3 royal = vec3(0.180, 0.270, 0.930);
  vec3 sky   = vec3(0.227, 0.627, 1.000);

  vec3 col = mix(deep, navy, smoothstep(0.10, 0.70, f));
  col = mix(col, royal, smoothstep(0.45, 0.90, f) * 0.75 * (0.55 + 0.45 * r.x));

  // thin silk ridges riding the warp
  float ridge = pow(1.0 - abs(fract(f * 3.5 + r.y * 0.8 + t * 1.5) - 0.5) * 2.0, 10.0);
  col += sky * ridge * 0.22 * smoothstep(0.3, 0.9, f);

  // light rays fanning from behind the students
  vec2 o = vec2(aspect * 0.22, -0.62);
  vec2 d = p - o;
  float ang = atan(d.y, d.x);
  float rays = pow(0.5 + 0.5 * sin(ang * 13.0 + sin(t * 9.0) * 0.6), 9.0) + 0.6 * pow(0.5 + 0.5 * sin(ang * 7.0 - t * 5.0), 12.0);
  float fall = smoothstep(1.45, 0.05, length(d));
  col += mix(royal, sky, 0.5) * rays * fall * 0.34;
  col += sky * pow(fall, 3.0) * 0.38;

  // soft light that follows the pointer
  vec2 m = (uMouse - 0.5) * vec2(aspect, 1.0);
  float ml = exp(-dot(p - m, p - m) * 3.2);
  col += sky * ml * 0.16;

  // vignette, scroll fade and intro fade-in
  float vig = smoothstep(1.35, 0.25, length(p * vec2(0.85, 1.05)));
  col *= mix(0.7, 1.0, vig);
  col *= mix(1.0, 0.55, uScroll);
  col = mix(deep * 0.6, col, uIntro);

  // fine grain so gradients never band
  col += (hash(vUv * uRes + uTime) - 0.5) * 0.018;
  gl_FragColor = vec4(col, 1.0);
}`;

const DUST_VERT = /* glsl */ `
uniform float uTime;
uniform float uPixel;
attribute float aSeed;
varying float vAlpha;
void main() {
  vec3 p = position;
  p.y = mod(p.y + uTime * (0.05 + aSeed * 0.08) + 4.0, 8.0) - 4.0;
  p.x += sin(uTime * 0.3 + aSeed * 30.0) * 0.12;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = (1.4 + aSeed * 3.2) * uPixel * (6.0 / -mv.z);
  vAlpha = 0.25 + 0.55 * aSeed;
}`;

const DUST_FRAG = /* glsl */ `
varying float vAlpha;
void main() {
  float d = length(gl_PointCoord - 0.5);
  float a = smoothstep(0.5, 0.0, d);
  gl_FragColor = vec4(0.72, 0.85, 1.0, a * vAlpha);
}`;

type Shared = {
  p: MotionValue<number>;
  mouse: React.MutableRefObject<{ x: number; y: number }>;
  ready: boolean;
  wide: boolean;
};

function Backdrop({ p, mouse, ready }: Shared) {
  const { size } = useThree();
  const intro = useRef(0);
  const uniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uRes: { value: new THREE.Vector2(1, 1) },
      uMouse: { value: new THREE.Vector2(0.62, 0.55) },
      uScroll: { value: 0 },
      uIntro: { value: 0 },
    }),
    [],
  );
  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 0.05);
    const u = uniforms;
    u.uTime.value += dt;
    u.uRes.value.set(size.width, size.height);
    const k = 1 - Math.exp(-dt * 3);
    u.uMouse.value.x += (mouse.current.x - u.uMouse.value.x) * k;
    u.uMouse.value.y += (mouse.current.y - u.uMouse.value.y) * k;
    u.uScroll.value = p.get();
    intro.current += ((ready ? 1 : 0) - intro.current) * (1 - Math.exp(-dt * 2.2));
    u.uIntro.value = intro.current;
  });
  return (
    <mesh frustumCulled={false} renderOrder={-10}>
      <planeGeometry args={[2, 2]} />
      <shaderMaterial vertexShader={BG_VERT} fragmentShader={BG_FRAG} uniforms={uniforms} depthWrite={false} depthTest={false} toneMapped={false} />
    </mesh>
  );
}

function Dust({ count }: { count: number }) {
  const { gl } = useThree();
  const geo = useMemo(() => {
    const g = new THREE.BufferGeometry();
    const pos = new Float32Array(count * 3);
    const seed = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      pos[i * 3] = (Math.random() - 0.5) * 12;
      pos[i * 3 + 1] = (Math.random() - 0.5) * 8;
      pos[i * 3 + 2] = -6 + Math.random() * 7;
      seed[i] = Math.random();
    }
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    g.setAttribute("aSeed", new THREE.BufferAttribute(seed, 1));
    return g;
  }, [count]);
  const uniforms = useMemo(() => ({ uTime: { value: 0 }, uPixel: { value: gl.getPixelRatio() } }), [gl]);
  useFrame((_, dt) => {
    uniforms.uTime.value += Math.min(dt, 0.05);
  });
  return (
    <points geometry={geo} frustumCulled={false}>
      <shaderMaterial vertexShader={DUST_VERT} fragmentShader={DUST_FRAG} uniforms={uniforms} transparent depthWrite={false} blending={THREE.AdditiveBlending} />
    </points>
  );
}

// Placed in screen terms (nx, ny: -1…1 of the visible area at that depth) so
// they stay in the free spaces on any screen: P between the headline and
// the student, A beside his head, L under the buttons. Colours follow the
// app: green, amber, red.
const LETTERS = [
  { ch: "P", tint: "#2fd17f", nx: 0.02, ny: 0.56, z: 0.6, size: 0.95, rot: [0.25, -0.5, 0.12], phase: 0 },
  { ch: "L", tint: "#f5b52a", nx: -0.3, ny: -0.8, z: 0.9, size: 1.0, rot: [-0.2, 0.55, -0.12], phase: 2.1 },
  { ch: "A", tint: "#ff5a63", nx: 0.88, ny: 0.6, z: -0.5, size: 0.8, rot: [0.3, 0.6, 0.18], phase: 4.2 },
] as const;
const AT = new THREE.Vector3();

function Letter({ font, l, p, mouse, ready, index }: { font: Font; l: (typeof LETTERS)[number]; index: number } & Shared) {
  const ref = useRef<THREE.Mesh>(null);
  const grow = useRef(0);
  const growV = useRef(0);
  const geo = useMemo(() => {
    const g = new TextGeometry(l.ch, {
      font,
      size: l.size,
      depth: l.size * 0.32,
      curveSegments: 10,
      bevelEnabled: true,
      bevelThickness: l.size * 0.06,
      bevelSize: l.size * 0.035,
      bevelSegments: 6,
    });
    g.center();
    return g;
  }, [font, l]);
  const mat = useMemo(
    () =>
      // tinted glass with a strong clear coat: bright edges from the studio
      // light, the colour of the status inside, the silk refracted behind
      new THREE.MeshPhysicalMaterial({
        color: new THREE.Color(l.tint),
        metalness: 0.25,
        roughness: 0.12,
        transmission: 0.55,
        thickness: l.size * 0.8,
        ior: 1.5,
        dispersion: 0.25,
        clearcoat: 1,
        clearcoatRoughness: 0.05,
        attenuationColor: new THREE.Color(l.tint),
        attenuationDistance: l.size * 0.9,
        iridescence: 0.45,
        iridescenceIOR: 1.35,
        emissive: new THREE.Color(l.tint),
        emissiveIntensity: 0.12,
        envMapIntensity: 1.6,
      }),
    [l],
  );
  useEffect(() => () => { geo.dispose(); mat.dispose(); }, [geo, mat]);

  const delay = useRef(0.35 + index * 0.22);
  useFrame((state, rawDt) => {
    const m = ref.current;
    if (!m) return;
    const dt = Math.min(rawDt, 0.05);
    const t = state.clock.elapsedTime;
    const s = p.get();
    // time-based spring with a little overshoot, staggered per letter
    if (ready && delay.current > 0) delay.current -= dt;
    const target = ready && delay.current <= 0 ? 1 : 0;
    growV.current += (target - grow.current) * 38 * dt;
    growV.current *= Math.exp(-6.5 * dt);
    grow.current += growV.current * dt;
    const g = grow.current;
    const vp = state.viewport.getCurrentViewport(state.camera, AT.set(0, 0, l.z));
    const mx = mouse.current.x - 0.5;
    const my = mouse.current.y - 0.5;
    m.position.set(
      vp.width * 0.5 * l.nx + mx * (0.35 + index * 0.12),
      vp.height * 0.5 * l.ny + Math.sin(t * 0.7 + l.phase) * 0.12 + my * 0.25 + s * (2.2 + index * 0.6) - (1 - g) * 1.2,
      l.z,
    );
    m.rotation.set(
      l.rot[0] + Math.sin(t * 0.5 + l.phase) * 0.12 - my * 0.5 + s * 1.4,
      l.rot[1] + Math.sin(t * 0.35 + l.phase) * 0.35 + mx * 0.7,
      l.rot[2] + s * 0.6 * (index % 2 ? -1 : 1),
    );
    m.scale.setScalar(Math.max(0.0001, g));
  });
  return <mesh ref={ref} geometry={geo} material={mat} />;
}

function Studio() {
  const { gl, scene } = useThree();
  useEffect(() => {
    const pmrem = new THREE.PMREMGenerator(gl);
    const env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = env;
    return () => {
      scene.environment = null;
      env.dispose();
      pmrem.dispose();
    };
  }, [gl, scene]);
  return (
    <>
      <directionalLight position={[3, 5, 4]} intensity={2.4} color="#eef3ff" />
      <directionalLight position={[-4, 2, 2]} intensity={1.2} color="#7fb8ff" />
      <pointLight position={[-3, -1, 3]} intensity={22} color="#3aa0ff" distance={12} />
    </>
  );
}

let fontPromise: Promise<Font> | null = null;
function loadFont(): Promise<Font> {
  if (!fontPromise) {
    fontPromise = fetch("/home/bricolage-pla.typeface.json")
      .then((r) => {
        if (!r.ok) throw new Error("font");
        return r.json();
      })
      .then((json) => new FontLoader().parse(json));
  }
  return fontPromise;
}

export default function HeroCanvas({ p, ready, active, still }: { p: MotionValue<number>; ready: boolean; active: boolean; still: boolean }) {
  const mouse = useRef({ x: 0.62, y: 0.55 });
  const [font, setFont] = useState<Font | null>(null);
  const [wide, setWide] = useState(true);

  useEffect(() => {
    let alive = true;
    loadFont().then((f) => alive && setFont(f)).catch(() => {});
    const onMove = (e: PointerEvent) => {
      mouse.current.x = e.clientX / window.innerWidth;
      mouse.current.y = 1 - e.clientY / window.innerHeight;
    };
    const onResize = () => setWide(window.innerWidth >= 860);
    onResize();
    window.addEventListener("pointermove", onMove, { passive: true });
    window.addEventListener("resize", onResize);
    return () => {
      alive = false;
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("resize", onResize);
    };
  }, []);

  const shared: Shared = { p, mouse, ready: ready || still, wide };
  return (
    <Canvas
      className="h2-hero-canvas"
      dpr={[1, 1.6]}
      frameloop={still ? "demand" : active ? "always" : "never"}
      camera={{ position: [0, 0, 10], fov: 30, near: 0.1, far: 50 }}
      gl={{ antialias: true, alpha: false, powerPreference: "high-performance" }}
      aria-hidden="true"
    >
      <Backdrop {...shared} />
      <Dust count={wide ? 420 : 160} />
      <Studio />
      {font && wide && LETTERS.map((l, i) => <Letter key={l.ch} font={font} l={l} index={i} {...shared} />)}
    </Canvas>
  );
}
