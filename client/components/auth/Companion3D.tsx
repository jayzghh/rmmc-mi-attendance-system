/**
 * Pip, the Blue Phoenix chick — the 3D model only.
 *
 * Where Pip stands on the page (walking, jumping between buttons and fields)
 * is decided by PipCompanion, which writes into the shared `motion` object
 * every frame. This file turns that into body language: hops, tucks while in
 * the air, squash on landing, head and pupils looking at a point, waving,
 * dancing, flips, sleeping, covering its eyes.
 */
import { useMemo, useRef } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import { ContactShadows } from "@react-three/drei";
import * as THREE from "three";

export type PipMood = "idle" | "watch" | "shy" | "peek" | "think" | "happy" | "sad";
export type PipAction = "none" | "wave" | "dance" | "flip" | "look" | "point" | "sleep" | "cheer";

/** Written by the layout controller, read by the model each frame. */
export type PipMotion = {
  walking: boolean;
  /** 0 on the ground, 0..1 progress while jumping. */
  air: number;
  /** -1 = facing left, 1 = facing right, 0 = toward you. */
  facing: number;
  /** Where to look, -1..1 relative to Pip's head (x right, y up). */
  lookX: number;
  lookY: number;
  /** 1 right after landing, fades to 0 (squash). */
  land: number;
  action: PipAction;
  /** Seconds since the action started. */
  actionT: number;
  dragging: boolean;
};

export function createMotion(): PipMotion {
  return { walking: false, air: 0, facing: 0, lookX: 0, lookY: 0, land: 0, action: "none", actionT: 0, dragging: false };
}

const BLUE = "#2a6fd6";
const DEEP = "#123f82";
const SKY = "#e4f0ff";
const GOLD = "#f2b632";
const FLAME = "#ff8a3d";

const damp = THREE.MathUtils.damp;

function Pip({ mood, motion }: { mood: PipMood; motion: PipMotion }) {
  const root = useRef<THREE.Group>(null);
  const body = useRef<THREE.Group>(null);
  const spin = useRef<THREE.Group>(null);
  const head = useRef<THREE.Group>(null);
  const wingL = useRef<THREE.Group>(null);
  const wingR = useRef<THREE.Group>(null);
  const footL = useRef<THREE.Mesh>(null);
  const footR = useRef<THREE.Mesh>(null);
  const pupilL = useRef<THREE.Mesh>(null);
  const pupilR = useRef<THREE.Mesh>(null);
  const lidL = useRef<THREE.Mesh>(null);
  const lidR = useRef<THREE.Mesh>(null);
  const crest = useRef<THREE.Group>(null);
  const blink = useRef(3);

  const mats = useMemo(
    () => ({
      blue: new THREE.MeshStandardMaterial({ color: BLUE, roughness: 0.42, metalness: 0.04 }),
      deep: new THREE.MeshStandardMaterial({ color: DEEP, roughness: 0.5 }),
      belly: new THREE.MeshStandardMaterial({ color: SKY, roughness: 0.55, emissive: SKY, emissiveIntensity: 0.12 }),
      white: new THREE.MeshStandardMaterial({ color: "#ffffff", roughness: 0.2 }),
      pupil: new THREE.MeshStandardMaterial({ color: "#0b1530", roughness: 0.2 }),
      gold: new THREE.MeshStandardMaterial({ color: GOLD, roughness: 0.35, emissive: GOLD, emissiveIntensity: 0.15 }),
      flame: new THREE.MeshStandardMaterial({ color: FLAME, roughness: 0.4, emissive: FLAME, emissiveIntensity: 0.3 }),
      cheek: new THREE.MeshStandardMaterial({ color: "#ff9fb0", roughness: 0.8, transparent: true, opacity: 0.75 }),
    }),
    [],
  );

  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 0.05);
    const m = motion;
    const t = performance.now() / 1000;
    if (!root.current || !body.current || !head.current) return;
    const act = m.action;
    const at = m.actionT;
    const sleeping = act === "sleep";
    const happy = mood === "happy" || act === "cheer";
    const inAir = m.air > 0 || m.dragging;

    // Turn: toward the walking/jumping direction, else mostly toward you.
    const moving = m.walking || inAir;
    const wantYaw = moving ? m.facing * 1.0 : m.facing * 0.35 + m.lookX * 0.25;
    root.current.rotation.y = damp(root.current.rotation.y, wantYaw, 8, dt);

    // Body bob / hop / dance.
    let y = 0;
    if (m.walking) y = Math.abs(Math.sin(t * 7)) * 0.03;
    if (happy && !inAir) y = Math.abs(Math.sin(t * 4)) * 0.1;
    if (act === "dance") y = 0;
    if (mood === "sad") y = -0.05;
    if (sleeping) y = -0.04;
    body.current.position.y = damp(body.current.position.y, y, 16, dt);

    // Squash and stretch: stretch going up, squash on landing.
    let sy = 1 + Math.sin(t * 1.4) * 0.01; // gentle breathing
    if (m.walking) sy = 1 + Math.sin(t * 7) * 0.015;
    if (inAir && !m.dragging) sy = m.air < 0.5 ? 1.04 : 0.99;
    if (m.dragging) sy = 1.18;
    sy -= m.land * 0.08;
    if (sleeping) sy = 1 + Math.sin(t * 1.6) * 0.03;
    const s0 = body.current.scale.y;
    const sNow = damp(s0, sy, 18, dt);
    body.current.scale.set(1 / Math.sqrt(sNow), sNow, 1 / Math.sqrt(sNow));

    // Spins and flips.
    {
      const r = body.current.rotation.y % (Math.PI * 2);
      body.current.rotation.y = damp(r > Math.PI ? r - Math.PI * 2 : r, 0, 6, dt);
    }
    if (spin.current) {
      if (act === "flip") spin.current.rotation.x = -Math.min(1, at / 0.7) * Math.PI * 2;
      else spin.current.rotation.x = damp(spin.current.rotation.x % (Math.PI * 2), 0, 10, dt);
    }
    body.current.rotation.z = m.dragging ? Math.sin(t * 4) * 0.12 : damp(body.current.rotation.z, act === "dance" ? Math.sin(at * 4) * 0.12 : 0, 10, dt);

    // Head.
    let hx = m.lookX * 0.55;
    let hy = m.lookY * 0.45;
    if (act === "look") hx = Math.sin(at * 1.6) * 0.6;
    if (mood === "shy") { hx = 0; hy = -0.2; }
    if (mood === "sad") { hy = -0.4; hx += Math.sin(t * 5) * 0.12; }
    if (sleeping) { hx = 0; hy = -0.55; }
    head.current.rotation.y = damp(head.current.rotation.y, hx, 9, dt);
    head.current.rotation.x = damp(head.current.rotation.x, -hy, 9, dt);
    head.current.rotation.z = damp(
      head.current.rotation.z,
      mood === "think" ? Math.sin(t * 1.5) * 0.12 : mood === "peek" ? 0.16 : sleeping ? 0.25 : act === "wave" ? 0.12 : 0,
      6,
      dt,
    );

    // Pupils.
    for (const p of [pupilL.current, pupilR.current]) {
      if (!p) continue;
      p.position.x = damp(p.position.x, THREE.MathUtils.clamp(m.lookX, -1, 1) * 0.04, 12, dt);
      p.position.y = damp(p.position.y, THREE.MathUtils.clamp(m.lookY, -1, 1) * 0.035, 12, dt);
    }

    // Blink (eyes shut while asleep, happy squint).
    blink.current -= dt;
    const blinking = blink.current < 0.12;
    if (blink.current < 0) blink.current = 2.4 + Math.random() * 3;
    const lidScale = blinking || happy || sleeping ? 0.16 : 0.02;
    for (const lid of [lidL.current, lidR.current]) {
      if (!lid) continue;
      lid.scale.y = damp(lid.scale.y, lidScale, 30, dt);
      lid.visible = lid.scale.y > 0.04;
    }

    // Wings.
    const flapping = inAir || happy;
    const flap = flapping ? Math.sin(t * 10) * 0.35 : 0;
    const wing = (g: THREE.Group | null, side: -1 | 1) => {
      if (!g) return;
      const cover = mood === "shy" || (mood === "peek" && side === -1);
      // "right" here is Pip's own right wing (side 1).
      const waving = act === "wave" && side === 1;
      const pointing = act === "point" && side === (m.facing >= 0 ? 1 : -1);
      let px = side * 0.6, py = 0.85, pz = 0.05, rz = side * -(0.25 + flap);
      if (cover) { px = side * 0.2; py = 1.02; pz = 0.58; rz = side * 2.6; }
      else if (waving) { py = 0.95; rz = side * (2.3 + Math.sin(at * 8) * 0.3); }
      else if (pointing) { py = 0.95; rz = side * 1.6; }
      else if (sleeping) rz = side * -0.08;
      g.position.x = damp(g.position.x, px, 10, dt);
      g.position.y = damp(g.position.y, py, 10, dt);
      g.position.z = damp(g.position.z, pz, 10, dt);
      g.rotation.z = damp(g.rotation.z, rz, cover || waving ? 10 : 14, dt);
    };
    wing(wingL.current, -1);
    wing(wingR.current, 1);

    // Feet tuck in the air, step while walking.
    const step = m.walking ? Math.sin(t * 7) * 0.04 : 0;
    if (footL.current) { footL.current.position.y = damp(footL.current.position.y, inAir ? 0.16 : 0.04 + Math.max(0, step), 14, dt); }
    if (footR.current) { footR.current.position.y = damp(footR.current.position.y, inAir ? 0.16 : 0.04 + Math.max(0, -step), 14, dt); }

    // Crest flickers; spins while thinking.
    if (crest.current) {
      crest.current.scale.y = 1 + Math.sin(t * 4) * 0.04 + (happy ? 0.1 : 0);
      crest.current.rotation.y = mood === "think" ? crest.current.rotation.y + dt * 2 : damp(crest.current.rotation.y, 0, 4, dt);
    }
  });

  return (
    <group ref={root}>
      <group ref={body}>
       <group ref={spin} position={[0, 0.8, 0]}>
       <group position={[0, -0.8, 0]}>
        {/* Body */}
        <mesh material={mats.blue} position={[0, 0.72, 0]} scale={[0.82, 0.88, 0.78]}>
          <sphereGeometry args={[0.8, 48, 48]} />
        </mesh>
        <mesh material={mats.belly} position={[0, 0.6, 0.32]} scale={[0.6, 0.62, 0.5]}>
          <sphereGeometry args={[0.8, 40, 40]} />
        </mesh>
        {/* Feet */}
        <mesh ref={footL} material={mats.gold} position={[-0.22, 0.04, 0.18]} scale={[0.16, 0.06, 0.24]}>
          <sphereGeometry args={[1, 20, 20]} />
        </mesh>
        <mesh ref={footR} material={mats.gold} position={[0.22, 0.04, 0.18]} scale={[0.16, 0.06, 0.24]}>
          <sphereGeometry args={[1, 20, 20]} />
        </mesh>
        {/* Tail flame */}
        <group position={[0, 0.55, -0.62]} rotation={[-1.1, 0, 0]}>
          <mesh material={mats.flame} position={[0, 0.22, 0]}>
            <coneGeometry args={[0.14, 0.5, 20]} />
          </mesh>
          <mesh material={mats.gold} position={[0.14, 0.12, 0]} rotation={[0, 0, -0.5]}>
            <coneGeometry args={[0.09, 0.34, 16]} />
          </mesh>
          <mesh material={mats.gold} position={[-0.14, 0.12, 0]} rotation={[0, 0, 0.5]}>
            <coneGeometry args={[0.09, 0.34, 16]} />
          </mesh>
        </group>
        {/* Wings (pivot at the shoulder) */}
        <group ref={wingL} position={[-0.6, 0.85, 0.05]}>
          <mesh material={mats.deep} position={[-0.12, -0.18, 0]} scale={[0.16, 0.36, 0.3]}>
            <sphereGeometry args={[1, 24, 24]} />
          </mesh>
        </group>
        <group ref={wingR} position={[0.6, 0.85, 0.05]}>
          <mesh material={mats.deep} position={[0.12, -0.18, 0]} scale={[0.16, 0.36, 0.3]}>
            <sphereGeometry args={[1, 24, 24]} />
          </mesh>
        </group>
        {/* Head */}
        <group ref={head} position={[0, 1.18, 0.05]}>
          <mesh material={mats.blue} scale={[0.62, 0.56, 0.58]}>
            <sphereGeometry args={[0.8, 48, 48]} />
          </mesh>
          <group ref={crest} position={[0, 0.42, -0.02]}>
            <mesh material={mats.flame} position={[0, 0.12, 0]}>
              <coneGeometry args={[0.09, 0.32, 16]} />
            </mesh>
            <mesh material={mats.gold} position={[-0.1, 0.06, 0.02]} rotation={[0, 0, 0.45]}>
              <coneGeometry args={[0.07, 0.24, 16]} />
            </mesh>
            <mesh material={mats.gold} position={[0.1, 0.06, 0.02]} rotation={[0, 0, -0.45]}>
              <coneGeometry args={[0.07, 0.24, 16]} />
            </mesh>
          </group>
          {([-1, 1] as const).map((side) => (
            <group key={side} position={[side * 0.19, 0.06, 0.38]}>
              <mesh material={mats.white} scale={[0.13, 0.15, 0.08]}>
                <sphereGeometry args={[1, 24, 24]} />
              </mesh>
              <mesh ref={side < 0 ? pupilL : pupilR} material={mats.pupil} position={[0, 0, 0.06]} scale={[0.065, 0.08, 0.04]}>
                <sphereGeometry args={[1, 20, 20]} />
              </mesh>
              <mesh material={mats.white} position={[0.025, 0.035, 0.1]} scale={0.02}>
                <sphereGeometry args={[1, 10, 10]} />
              </mesh>
              <mesh ref={side < 0 ? lidL : lidR} material={mats.blue} position={[0, 0.02, 0.03]} scale={[0.14, 0.02, 0.09]}>
                <sphereGeometry args={[1, 20, 20]} />
              </mesh>
            </group>
          ))}
          {[-0.3, 0.3].map((x) => (
            <mesh key={x} material={mats.cheek} position={[x, -0.1, 0.33]} scale={[0.07, 0.04, 0.02]}>
              <sphereGeometry args={[1, 16, 16]} />
            </mesh>
          ))}
          <mesh material={mats.gold} position={[0, -0.08, 0.47]} rotation={[Math.PI / 2, 0, 0]}>
            <coneGeometry args={[0.08, 0.18, 20]} />
          </mesh>
        </group>
       </group>
       </group>
      </group>
    </group>
  );
}

/**
 * The little canvas Pip lives in. Feet sit 22px above the bottom edge of a
 * 120×130 box, centered — PipCompanion places the box so the feet land
 * exactly on a button or field edge.
 */
export default function PipCanvas({ mood, motion }: { mood: PipMood; motion: PipMotion }) {
  return (
    <Canvas dpr={[1, 1.5]} camera={{ position: [0, 0, 5.6], fov: 30 }} gl={{ antialias: true, alpha: true }} style={{ pointerEvents: "none" }}>
      <ambientLight intensity={0.85} />
      <directionalLight position={[3, 5, 4]} intensity={1.35} />
      <directionalLight position={[-4, 2, -2]} intensity={0.5} color="#9cc8ff" />
      {/* The camera looks at the origin, so lift the ground 1 unit below it. */}
      <group position={[0, -1, 0]}>
        <Pip mood={mood} motion={motion} />
        <ContactShadows position={[0, 0, 0]} opacity={0.32} scale={2.4} blur={2} far={1.2} />
      </group>
    </Canvas>
  );
}
