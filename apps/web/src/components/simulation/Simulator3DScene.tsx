"use client";

import React, { useEffect, useMemo, useRef } from "react";
import { Canvas, useFrame, useLoader } from "@react-three/fiber";
import { Line, OrbitControls } from "@react-three/drei";
import * as THREE from "three";

const R_EARTH_KM = 6378.137;

export interface SimOrbitSample {
  step: number;
  t_min: number;
  eci_km: [number, number, number];
  vel_km_s: [number, number, number];
  speed_km_s: number;
  altitude_km: number;
}

function OrbitSceneContent({
  samples,
  compareSamples,
  speedMultiplier,
  inclinationDeg,
  raanDeg,
  isPlaying,
}: {
  samples: SimOrbitSample[];
  compareSamples?: SimOrbitSample[];
  speedMultiplier: number;
  inclinationDeg: number;
  raanDeg: number;
  isPlaying: boolean;
}) {
  const texture = useLoader(THREE.TextureLoader, "/textures/earth_natural_earth_2k.jpg");
  const satRef = useRef<THREE.Mesh>(null);
  const phaseRef = useRef(0);

  const toScene = (v: [number, number, number]): [number, number, number] => [
    v[0] / R_EARTH_KM,
    v[2] / R_EARTH_KM,
    -v[1] / R_EARTH_KM,
  ];

  const orbitPts = useMemo(() => samples.map((s) => toScene(s.eci_km)), [samples]);
  const comparePts = useMemo(
    () => (compareSamples ? compareSamples.map((s) => toScene(s.eci_km)) : []),
    [compareSamples],
  );

  const eqRing = useMemo(() => {
    const pts: Array<[number, number, number]> = [];
    for (let i = 0; i <= 72; i++) {
      const a = (i / 72) * Math.PI * 2;
      pts.push([Math.cos(a) * 1.03, 0, Math.sin(a) * 1.03]);
    }
    return pts;
  }, []);

  const arrowHelper = useMemo(
    () => new THREE.ArrowHelper(new THREE.Vector3(0, 0, 1), new THREE.Vector3(), 0.7, 0x34d399),
    [],
  );

  const posLineObject = useMemo(() => {
    const geom = new THREE.BufferGeometry();
    const positions = new Float32Array([0, 0, 0, 1, 0, 0]);
    geom.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    return new THREE.Line(geom, new THREE.LineBasicMaterial({ color: "#9D7BFF" }));
  }, []);

  const tmpDir = useMemo(() => new THREE.Vector3(), []);

  useEffect(() => {
    return () => {
      posLineObject.geometry.dispose();
      (posLineObject.material as THREE.Material).dispose();
      arrowHelper.dispose();
    };
  }, [posLineObject, arrowHelper]);

  useFrame((_, delta) => {
    if (!samples.length) return;
    if (isPlaying) {
      phaseRef.current = (phaseRef.current + delta * 0.12 * speedMultiplier) % 1.0;
    }
    const idx = Math.min(samples.length - 1, Math.floor(phaseRef.current * samples.length));
    const s = samples[idx];
    const [sx, sy, sz] = toScene(s.eci_km);
    if (satRef.current) {
      satRef.current.position.set(sx, sy, sz);
    }
    const [vx, vy, vz] = toScene(s.vel_km_s);
    tmpDir.set(vx, vy, vz);
    if (tmpDir.lengthSq() > 0) {
      arrowHelper.position.set(sx, sy, sz);
      arrowHelper.setDirection(tmpDir.normalize());
      arrowHelper.setLength(Math.min(1.2, Math.max(0.35, s.speed_km_s * 0.08)));
    }
    const posAttr = posLineObject.geometry.getAttribute("position") as THREE.BufferAttribute;
    posAttr.setXYZ(1, sx, sy, sz);
    posAttr.needsUpdate = true;
  });

  const planeEuler = useMemo(() => {
    const qRaan = new THREE.Quaternion().setFromAxisAngle(
      new THREE.Vector3(0, 1, 0),
      THREE.MathUtils.degToRad(raanDeg),
    );
    const qInc = new THREE.Quaternion().setFromAxisAngle(
      new THREE.Vector3(1, 0, 0),
      THREE.MathUtils.degToRad(inclinationDeg),
    );
    return new THREE.Euler().setFromQuaternion(qRaan.multiply(qInc));
  }, [inclinationDeg, raanDeg]);

  return (
    <>
      <ambientLight intensity={0.6} />
      <directionalLight position={[8, 4, 6]} intensity={2.0} />

      <mesh>
        <sphereGeometry args={[1, 40, 40]} />
        <meshStandardMaterial map={texture} roughness={0.8} />
      </mesh>

      <Line points={eqRing} color="#475569" lineWidth={1} dashed dashSize={0.08} gapSize={0.05} />

      <mesh rotation={[planeEuler.x + Math.PI / 2, planeEuler.y, planeEuler.z]}>
        <ringGeometry args={[1.02, 2.2, 48]} />
        <meshBasicMaterial color="#397BFF" transparent opacity={0.07} side={THREE.DoubleSide} />
      </mesh>

      {orbitPts.length > 1 && <Line points={orbitPts} color="#22D3EE" lineWidth={2} />}
      {comparePts.length > 1 && <Line points={comparePts} color="#FBBF24" lineWidth={1.8} dashed />}

      <primitive object={posLineObject} />
      <primitive object={arrowHelper} />

      <mesh ref={satRef}>
        <sphereGeometry args={[0.07, 16, 16]} />
        <meshBasicMaterial color="#22D3EE" />
      </mesh>

      <OrbitControls enableDamping dampingFactor={0.08} minDistance={1.8} maxDistance={24} />
    </>
  );
}

export function Simulator3DScene({
  samples,
  compareSamples,
  speedMultiplier = 1,
  inclinationDeg,
  raanDeg,
  isPlaying,
}: {
  samples: SimOrbitSample[];
  compareSamples?: SimOrbitSample[];
  speedMultiplier?: number;
  inclinationDeg: number;
  raanDeg: number;
  isPlaying: boolean;
}) {
  return (
    <div className="relative w-full h-[420px] rounded-xl overflow-hidden border border-[var(--border)] bg-[#05070D]">
      <Canvas
        camera={{ position: [2.8, 2.1, 3.6], fov: 45 }}
        dpr={[1, 1.5]}
        frameloop={isPlaying ? "always" : "demand"}
      >
        <OrbitSceneContent
          samples={samples}
          compareSamples={compareSamples}
          speedMultiplier={speedMultiplier}
          inclinationDeg={inclinationDeg}
          raanDeg={raanDeg}
          isPlaying={isPlaying}
        />
      </Canvas>
      <div className="pointer-events-none absolute top-3 left-3 flex flex-wrap gap-2 text-[10px] font-mono">
        <span className="rounded border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 text-amber-300">
          HYPOTHETICAL TWO-BODY SIMULATION
        </span>
        <span className="rounded border border-slate-700 bg-[#0D1424]/85 px-2 py-0.5 text-cyan-300">
          Cyan: Orbit · Violet: r⃗ · Emerald: v⃗
        </span>
      </div>
    </div>
  );
}
