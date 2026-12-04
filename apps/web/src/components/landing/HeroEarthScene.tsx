"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { Canvas, useFrame, useLoader } from "@react-three/fiber";
import * as THREE from "three";

/** Create a smooth radial bloom sprite so stars & orbital beacons render as crisp glowing points. */
function createRadialGlowTexture(): THREE.CanvasTexture | null {
  if (typeof document === "undefined") return null;
  const size = 64;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  const grad = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grad.addColorStop(0.0, "rgba(255, 255, 255, 1.0)");
  grad.addColorStop(0.28, "rgba(255, 252, 230, 0.85)");
  grad.addColorStop(0.65, "rgba(255, 248, 200, 0.22)");
  grad.addColorStop(1.0, "rgba(255, 255, 255, 0.0)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

/** Generate a seamless multi-layered Earth cloud swirl alpha texture matching sunlit atmospheric weather bands. */
function createCloudSwirlTexture(): THREE.CanvasTexture | null {
  if (typeof document === "undefined") return null;
  const w = 1024;
  const h = 512;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  ctx.clearRect(0, 0, w, h);

  // Deterministic pseudo-random generator soSSR/client stays deterministic cleanly
  let seed = 4219;
  const nextRand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  // Latitude cloud bands & cyclonic wisps (wrapped cleanly on X edges)
  for (let i = 0; i < 420; i++) {
    const x = nextRand() * w;
    const latBias = nextRand() < 0.65 ? (nextRand() - 0.5) * 0.72 : (nextRand() - 0.5) * 0.96;
    const y = (0.5 + latBias) * h;
    const rx = 24 + nextRand() * 96;
    const ry = 6 + nextRand() * 24;
    const tilt = (nextRand() - 0.5) * 0.65;
    const alpha = 0.05 + nextRand() * 0.14;

    const drawPatch = (px: number) => {
      ctx.save();
      ctx.translate(px, y);
      ctx.rotate(tilt);
      const grad = ctx.createRadialGradient(0, 0, 1, 0, 0, rx);
      grad.addColorStop(0, `rgba(255, 255, 255, ${alpha})`);
      grad.addColorStop(0.55, `rgba(241, 248, 255, ${alpha * 0.55})`);
      grad.addColorStop(1, "rgba(255, 255, 255, 0)");
      ctx.scale(1, ry / rx);
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(0, 0, rx, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    };

    drawPatch(x);
    if (x < rx) drawPatch(x + w);
    if (x > w - rx) drawPatch(x - w);
  }

  // Distinct crisp storm spirals mimicking synoptic weather systems
  const cyclones = [
    { x: 240, y: 175, r: 62 },
    { x: 640, y: 145, r: 54 },
    { x: 430, y: 345, r: 68 },
    { x: 860, y: 265, r: 58 },
  ];
  for (const c of cyclones) {
    for (let a = 0; a < 22; a++) {
      const ang = a * 0.42;
      const dist = (a / 22) * c.r;
      const px = c.x + Math.cos(ang) * dist;
      const py = c.y + Math.sin(ang) * dist * 0.68;
      const grad = ctx.createRadialGradient(px, py, 1, px, py, 18);
      grad.addColorStop(0, "rgba(255, 255, 255, 0.22)");
      grad.addColorStop(1, "rgba(255, 255, 255, 0)");
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(px, py, 18, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

/** Generate subtle soft cosmic nebula cloud texture for wide universe wings. */
function createNebulaSpriteTexture(innerColor: string, midColor: string): THREE.CanvasTexture | null {
  if (typeof document === "undefined") return null;
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  const grad = ctx.createRadialGradient(size / 2, size / 2, 4, size / 2, size / 2, size / 2);
  grad.addColorStop(0, innerColor);
  grad.addColorStop(0.42, midColor);
  grad.addColorStop(1, "rgba(0, 0, 0, 0)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

function ScrollChoreographedEarth({
  paused,
  scrollProgressRef,
}: {
  paused: boolean;
  scrollProgressRef: React.MutableRefObject<number>;
}) {
  const globeGroupRef = useRef<THREE.Group>(null);
  const earthSpinRef = useRef<THREE.Mesh>(null);
  const cloudSpinRef = useRef<THREE.Mesh>(null);
  const leoSwarmRef = useRef<THREE.Points>(null);
  const polarSwarmRef = useRef<THREE.Points>(null);
  const outerSwarmRef = useRef<THREE.Points>(null);
  const starFieldRef = useRef<THREE.Group>(null);

  const texture = useLoader(THREE.TextureLoader, "/textures/earth_natural_earth_2k.jpg");

  const { glowSprite, cloudTex, blueNebulaTex, mintNebulaTex } = useMemo(
    () => ({
      glowSprite: createRadialGlowTexture(),
      cloudTex: createCloudSwirlTexture(),
      blueNebulaTex: createNebulaSpriteTexture("rgba(59, 130, 246, 0.24)", "rgba(30, 64, 175, 0.08)"),
      mintNebulaTex: createNebulaSpriteTexture("rgba(45, 212, 191, 0.16)", "rgba(15, 118, 110, 0.06)"),
    }),
    [],
  );

  // Vivid atmospheric blue rim shader matching Image 1
  const atmosphereMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: {
          glowColor: { value: new THREE.Color("#5BB8FF") },
        },
        vertexShader: `
          varying vec3 vNormal;
          varying vec3 vViewPos;
          void main() {
            vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
            vNormal = normalize(normalMatrix * normal);
            vViewPos = -mvPos.xyz;
            gl_Position = projectionMatrix * mvPos;
          }
        `,
        fragmentShader: `
          uniform vec3 glowColor;
          varying vec3 vNormal;
          varying vec3 vViewPos;
          void main() {
            float fresnel = 1.0 - max(0.0, dot(vNormal, normalize(vViewPos)));
            float intensity = pow(fresnel, 3.1) * 0.95;
            gl_FragColor = vec4(glowColor, intensity);
          }
        `,
        blending: THREE.AdditiveBlending,
        side: THREE.BackSide,
        transparent: true,
        depthWrite: false,
      }),
    [],
  );

  // Panoramic deep-space stars (Milky Way plane + full hemisphere) + 1,900 golden satellite swarm points
  const {
    starPositions,
    starColors,
    brightStarPositions,
    brightStarColors,
    leoPositions,
    leoColors,
    polarPositions,
    polarColors,
    outerPositions,
    outerColors,
  } = useMemo(() => {
    let seed = 8821;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    const starPalette = [
      [1.0, 1.0, 1.0],
      [0.78, 0.9, 1.0],
      [0.86, 0.84, 1.0],
      [1.0, 0.95, 0.8],
    ];

    const starCount = 2100;
    const sPos = new Float32Array(starCount * 3);
    const sCol = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i++) {
      const r = 15 + rand() * 26;
      const theta = rand() * Math.PI * 2;
      // 45% clustered lightly toward a tilted galactic ribbon for depth
      const rawCos = rand() * 2 - 1;
      const cosPhi = rand() < 0.45 ? rawCos * 0.32 : rawCos;
      const sinPhi = Math.sqrt(Math.max(0, 1 - cosPhi * cosPhi));
      const x = r * sinPhi * Math.cos(theta);
      const yBand = r * cosPhi;
      const z = r * sinPhi * Math.sin(theta) - 7;
      // Tilt galactic plane 28 deg
      const y = yBand * 0.88 - x * 0.47 * 0.5;
      sPos[i * 3] = x;
      sPos[i * 3 + 1] = y;
      sPos[i * 3 + 2] = z;

      const tint = starPalette[i % starPalette.length];
      const lum = 0.55 + rand() * 0.45;
      sCol[i * 3] = tint[0] * lum;
      sCol[i * 3 + 1] = tint[1] * lum;
      sCol[i * 3 + 2] = tint[2] * lum;
    }

    const brightCount = 320;
    const bPos = new Float32Array(brightCount * 3);
    const bCol = new Float32Array(brightCount * 3);
    for (let i = 0; i < brightCount; i++) {
      const r = 13 + rand() * 22;
      const theta = rand() * Math.PI * 2;
      const cosPhi = rand() * 2 - 1;
      const sinPhi = Math.sqrt(Math.max(0, 1 - cosPhi * cosPhi));
      bPos[i * 3] = r * sinPhi * Math.cos(theta);
      bPos[i * 3 + 1] = r * cosPhi;
      bPos[i * 3 + 2] = r * sinPhi * Math.sin(theta) - 6;
      const tint = starPalette[i % starPalette.length];
      bCol[i * 3] = tint[0];
      bCol[i * 3 + 1] = tint[1];
      bCol[i * 3 + 2] = tint[2];
    }

    const goldPalette = [
      [0.99, 0.94, 0.54], // #FEF08A
      [0.99, 0.88, 0.28], // #FDE047
      [0.98, 0.8, 0.08],  // #FACC15
      [0.85, 0.98, 0.62], // #D9F99D warm chartreuse
    ];

    const buildShell = (count: number, minR: number, maxR: number, polarFocus: boolean) => {
      const pos = new Float32Array(count * 3);
      const col = new Float32Array(count * 3);
      for (let i = 0; i < count; i++) {
        const rad = minR + Math.pow(rand(), 1.35) * (maxR - minR);
        const theta = rand() * Math.PI * 2;
        let cosPhi = rand() * 2 - 1;
        if (polarFocus && rand() < 0.65) {
          cosPhi = (rand() < 0.5 ? 1 : -1) * (0.65 + rand() * 0.35);
        }
        const sinPhi = Math.sqrt(Math.max(0, 1 - cosPhi * cosPhi));
        pos[i * 3] = rad * sinPhi * Math.cos(theta);
        pos[i * 3 + 1] = rad * cosPhi;
        pos[i * 3 + 2] = rad * sinPhi * Math.sin(theta);

        const c = goldPalette[i % goldPalette.length];
        const b = 0.78 + rand() * 0.22;
        col[i * 3] = c[0] * b;
        col[i * 3 + 1] = c[1] * b;
        col[i * 3 + 2] = c[2] * b;
      }
      return { pos, col };
    };

    const leo = buildShell(1250, 2.07, 2.24, false);
    const polar = buildShell(420, 2.13, 2.38, true);
    const outer = buildShell(230, 2.42, 3.05, false);

    return {
      starPositions: sPos,
      starColors: sCol,
      brightStarPositions: bPos,
      brightStarColors: bCol,
      leoPositions: leo.pos,
      leoColors: leo.col,
      polarPositions: polar.pos,
      polarColors: polar.col,
      outerPositions: outer.pos,
      outerColors: outer.col,
    };
  }, []);

  useFrame((_, delta) => {
    const p = scrollProgressRef.current;

    // Choreograph Earth smoothly across scrolling sections:
    // p=0.00 (Hero): Upper radiant crescent & golden satellite crown cleanly visible below buttons
    // p=0.22..0.48 (Command HUD Showcase): Dead-center 100% full circular Earth flanked by Image 2 panels
    // p=0.68 (Features): Shifted left | p=0.84 (Precision): Shifted right | p=1.00 (CTA/Footer): Centered backdrop
    let tx = 0;
    let ty = -2.28;
    let tz = -0.35;
    let ts = 1.44;

    if (p < 0.2) {
      const k = p / 0.2;
      tx = THREE.MathUtils.lerp(0.0, 0.0, k);
      ty = THREE.MathUtils.lerp(-2.28, 0.02, k);
      tz = THREE.MathUtils.lerp(-0.35, -0.55, k);
      ts = THREE.MathUtils.lerp(1.44, 1.06, k);
    } else if (p < 0.48) {
      tx = 0.0;
      ty = 0.02;
      tz = -0.55;
      ts = 1.06;
    } else if (p < 0.72) {
      const k = (p - 0.48) / 0.24;
      tx = THREE.MathUtils.lerp(0.0, -1.32, k);
      ty = THREE.MathUtils.lerp(0.02, -0.08, k);
      tz = THREE.MathUtils.lerp(-0.55, -0.35, k);
      ts = THREE.MathUtils.lerp(1.06, 1.24, k);
    } else if (p < 0.88) {
      const k = (p - 0.72) / 0.16;
      tx = THREE.MathUtils.lerp(-1.32, 1.28, k);
      ty = THREE.MathUtils.lerp(-0.08, 0.04, k);
      tz = -0.35;
      ts = THREE.MathUtils.lerp(1.24, 1.18, k);
    } else {
      const k = (p - 0.88) / 0.12;
      tx = THREE.MathUtils.lerp(1.28, 0.04, k);
      ty = THREE.MathUtils.lerp(0.04, -0.18, k);
      tz = -0.35;
      ts = THREE.MathUtils.lerp(1.18, 1.12, k);
    }

    if (globeGroupRef.current) {
      const damp = paused ? 1 : Math.min(1, delta * 5.2);
      globeGroupRef.current.position.x = THREE.MathUtils.lerp(globeGroupRef.current.position.x, tx, damp);
      globeGroupRef.current.position.y = THREE.MathUtils.lerp(globeGroupRef.current.position.y, ty, damp);
      globeGroupRef.current.position.z = THREE.MathUtils.lerp(globeGroupRef.current.position.z, tz, damp);
      const curScale = globeGroupRef.current.scale.x;
      globeGroupRef.current.scale.setScalar(THREE.MathUtils.lerp(curScale, ts, damp));
    }

    if (!paused) {
      if (earthSpinRef.current) earthSpinRef.current.rotation.y += delta * 0.045;
      if (cloudSpinRef.current) cloudSpinRef.current.rotation.y += delta * 0.056;
      if (leoSwarmRef.current) leoSwarmRef.current.rotation.y += delta * 0.095;
      if (polarSwarmRef.current) polarSwarmRef.current.rotation.x += delta * 0.072;
      if (outerSwarmRef.current) outerSwarmRef.current.rotation.y -= delta * 0.042;
      if (starFieldRef.current) starFieldRef.current.rotation.y += delta * 0.004;
    }
  });

  return (
    <>
      <ambientLight intensity={0.34} color="#6898F0" />
      <directionalLight position={[4.2, 2.8, 5.2]} intensity={3.05} color="#FFFDF5" />
      <directionalLight position={[-4.5, 1.8, -3.2]} intensity={1.2} color="#2563EB" />

      {/* Deep Panoramic Universe: Multi-Color Starfield & Subtle Cosmic Nebula Clouds */}
      <group ref={starFieldRef}>
        <points>
          <bufferGeometry>
            <bufferAttribute attach="attributes-position" args={[starPositions, 3]} />
            <bufferAttribute attach="attributes-color" args={[starColors, 3]} />
          </bufferGeometry>
          <pointsMaterial
            size={0.075}
            map={glowSprite ?? undefined}
            vertexColors
            transparent
            opacity={0.85}
            depthWrite={false}
            blending={THREE.AdditiveBlending}
          />
        </points>

        <points>
          <bufferGeometry>
            <bufferAttribute attach="attributes-position" args={[brightStarPositions, 3]} />
            <bufferAttribute attach="attributes-color" args={[brightStarColors, 3]} />
          </bufferGeometry>
          <pointsMaterial
            size={0.145}
            map={glowSprite ?? undefined}
            vertexColors
            transparent
            opacity={0.95}
            depthWrite={false}
            blending={THREE.AdditiveBlending}
          />
        </points>

        {blueNebulaTex && (
          <>
            <mesh position={[-6.8, 2.2, -13]}>
              <planeGeometry args={[12, 9]} />
              <meshBasicMaterial map={blueNebulaTex} transparent opacity={0.62} blending={THREE.AdditiveBlending} depthWrite={false} />
            </mesh>
            <mesh position={[6.5, -2.0, -14]}>
              <planeGeometry args={[13, 10]} />
              <meshBasicMaterial map={blueNebulaTex} transparent opacity={0.55} blending={THREE.AdditiveBlending} depthWrite={false} />
            </mesh>
          </>
        )}
        {mintNebulaTex && (
          <>
            <mesh position={[5.6, 2.8, -12]}>
              <planeGeometry args={[9, 7]} />
              <meshBasicMaterial map={mintNebulaTex} transparent opacity={0.48} blending={THREE.AdditiveBlending} depthWrite={false} />
            </mesh>
            <mesh position={[-5.2, -2.5, -13]}>
              <planeGeometry args={[10, 8]} />
              <meshBasicMaterial map={mintNebulaTex} transparent opacity={0.42} blending={THREE.AdditiveBlending} depthWrite={false} />
            </mesh>
          </>
        )}
      </group>

      {/* Scroll-Choreographed Vivid Earth + Cloud Swirls + 1,900 Golden Satellite Swarm */}
      <group ref={globeGroupRef} position={[0, -2.28, -0.35]} scale={[1.44, 1.44, 1.44]} rotation={[0.26, -1.65, -0.06]}>
        {/* Surface Globe */}
        <mesh ref={earthSpinRef}>
          <sphereGeometry args={[2.0, 72, 72]} />
          <meshStandardMaterial map={texture} color="#F2F7FF" roughness={0.68} metalness={0.05} />
        </mesh>

        {/* Swirling White Cloud Layer */}
        {cloudTex && (
          <mesh ref={cloudSpinRef}>
            <sphereGeometry args={[2.024, 64, 64]} />
            <meshStandardMaterial
              map={cloudTex}
              transparent
              opacity={0.86}
              depthWrite={false}
              roughness={0.95}
            />
          </mesh>
        )}

        {/* Golden-Yellow Orbital Satellite & Debris Swarms */}
        <points ref={leoSwarmRef}>
          <bufferGeometry>
            <bufferAttribute attach="attributes-position" args={[leoPositions, 3]} />
            <bufferAttribute attach="attributes-color" args={[leoColors, 3]} />
          </bufferGeometry>
          <pointsMaterial
            size={0.062}
            map={glowSprite ?? undefined}
            vertexColors
            transparent
            opacity={0.98}
            depthWrite={false}
            blending={THREE.AdditiveBlending}
          />
        </points>

        <points ref={polarSwarmRef} rotation={[0.45, 0.3, 0.85]}>
          <bufferGeometry>
            <bufferAttribute attach="attributes-position" args={[polarPositions, 3]} />
            <bufferAttribute attach="attributes-color" args={[polarColors, 3]} />
          </bufferGeometry>
          <pointsMaterial
            size={0.058}
            map={glowSprite ?? undefined}
            vertexColors
            transparent
            opacity={0.95}
            depthWrite={false}
            blending={THREE.AdditiveBlending}
          />
        </points>

        <points ref={outerSwarmRef} rotation={[-0.3, 0.5, 0.2]}>
          <bufferGeometry>
            <bufferAttribute attach="attributes-position" args={[outerPositions, 3]} />
            <bufferAttribute attach="attributes-color" args={[outerColors, 3]} />
          </bufferGeometry>
          <pointsMaterial
            size={0.064}
            map={glowSprite ?? undefined}
            vertexColors
            transparent
            opacity={0.86}
            depthWrite={false}
            blending={THREE.AdditiveBlending}
          />
        </points>

        {/* Outer Atmospheric Azure Glow Halo */}
        <mesh scale={[1.13, 1.13, 1.13]} material={atmosphereMat}>
          <sphereGeometry args={[2.0, 48, 48]} />
        </mesh>
      </group>
    </>
  );
}

export function HeroEarthScene() {
  const [reducedMotion, setReducedMotion] = useState(false);
  const [fallback, setFallback] = useState(false);
  const scrollProgressRef = useRef(0);

  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    setReducedMotion(mq.matches);
    const onMq = (e: MediaQueryListEvent) => setReducedMotion(e.matches);
    mq.addEventListener("change", onMq);

    const onScroll = () => {
      const doc = document.documentElement;
      const maxScroll = Math.max(1, doc.scrollHeight - window.innerHeight);
      scrollProgressRef.current = Math.min(1, Math.max(0, window.scrollY / maxScroll));
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      mq.removeEventListener("change", onMq);
      window.removeEventListener("scroll", onScroll);
    };
  }, []);

  return (
    <div
      className="fixed inset-0 pointer-events-none z-0 overflow-hidden"
      style={{
        background:
          "radial-gradient(ellipse 110% 80% at 50% 50%, rgba(12, 34, 82, 0.28), rgba(2, 5, 16, 0.96) 72%), #01040E",
      }}
      aria-hidden="true"
    >
      {!fallback ? (
        <Canvas
          camera={{ position: [0, 0.05, 5.4], fov: 44 }}
          dpr={[1, 1.75]}
          frameloop={reducedMotion ? "demand" : "always"}
          onCreated={({ gl }) => {
            if (!gl) setFallback(true);
          }}
        >
          <ScrollChoreographedEarth paused={reducedMotion} scrollProgressRef={scrollProgressRef} />
        </Canvas>
      ) : null}
    </div>
  );
}
