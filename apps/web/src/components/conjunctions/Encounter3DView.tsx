"use client";

import React, { useMemo } from "react";
import { Canvas } from "@react-three/fiber";
import { Line, OrbitControls } from "@react-three/drei";
import * as THREE from "three";

interface EncounterPoint {
  t_offset_s: number;
  xyz_km: [number, number, number];
}

function EncounterContent({
  trackA,
  trackB,
  posATcaKm,
  posBTcaKm,
  covariance3SigmaAxesM,
  principalAxesRtn,
}: {
  trackA: EncounterPoint[];
  trackB: EncounterPoint[];
  posATcaKm: [number, number, number];
  posBTcaKm: [number, number, number];
  covariance3SigmaAxesM?: { sigma_minor_m: number; sigma_mid_m: number; sigma_major_m: number } | null;
  principalAxesRtn?: number[][] | null;
}) {
  const { ptsA, ptsB, tcaA, tcaB, ellipsoidScale, ellipsoidQuaternion } = useMemo(() => {
    const mid: [number, number, number] = [
      (posATcaKm[0] + posBTcaKm[0]) * 0.5,
      (posATcaKm[1] + posBTcaKm[1]) * 0.5,
      (posATcaKm[2] + posBTcaKm[2]) * 0.5,
    ];

    const allPts = [...trackA.map((p) => p.xyz_km), ...trackB.map((p) => p.xyz_km), posATcaKm, posBTcaKm];
    let maxSpan = 0.5;
    for (const p of allPts) {
      const dx = Math.abs(p[0] - mid[0]);
      const dy = Math.abs(p[1] - mid[1]);
      const dz = Math.abs(p[2] - mid[2]);
      maxSpan = Math.max(maxSpan, dx, dy, dz);
    }
    const scale = 3.2 / maxSpan;
    const norm = (p: [number, number, number]): [number, number, number] => [
      (p[0] - mid[0]) * scale,
      (p[2] - mid[2]) * scale,
      -(p[1] - mid[1]) * scale,
    ];

    let eScale: [number, number, number] | null = null;
    let eQuat: [number, number, number, number] = [0, 0, 0, 1];
    if (covariance3SigmaAxesM) {
      const minorKm = covariance3SigmaAxesM.sigma_minor_m / 1000.0;
      const midKm = covariance3SigmaAxesM.sigma_mid_m / 1000.0;
      const majorKm = covariance3SigmaAxesM.sigma_major_m / 1000.0;
      // Preserve true 3-axis aspect ratio while keeping small covariances inspectable in 3D view
      const minVisualFloor = 0.04;
      eScale = [
        Math.max(minVisualFloor, minorKm * scale),
        Math.max(minVisualFloor, midKm * scale),
        Math.max(minVisualFloor, majorKm * scale),
      ];

      if (principalAxesRtn && principalAxesRtn.length === 3) {
        // Transform eigenvector columns from [R, T, N] to Three.js [R, N, -T]
        const toSceneDir = (v: number[]) =>
          new THREE.Vector3(v[0] ?? 0, v[2] ?? 0, -(v[1] ?? 0)).normalize();
        const xAxis = toSceneDir(principalAxesRtn[0]);
        const yAxis = toSceneDir(principalAxesRtn[1]);
        const zAxis = toSceneDir(principalAxesRtn[2]);
        // Ensure right-handed orthonormal basis
        if (new THREE.Vector3().crossVectors(xAxis, yAxis).dot(zAxis) < 0) {
          zAxis.negate();
        }
        const basis = new THREE.Matrix4().makeBasis(xAxis, yAxis, zAxis);
        const q = new THREE.Quaternion().setFromRotationMatrix(basis);
        eQuat = [q.x, q.y, q.z, q.w];
      }
    }

    return {
      ptsA: trackA.map((p) => norm(p.xyz_km)),
      ptsB: trackB.map((p) => norm(p.xyz_km)),
      tcaA: norm(posATcaKm),
      tcaB: norm(posBTcaKm),
      ellipsoidScale: eScale,
      ellipsoidQuaternion: eQuat,
    };
  }, [trackA, trackB, posATcaKm, posBTcaKm, covariance3SigmaAxesM, principalAxesRtn]);

  return (
    <>
      <ambientLight intensity={0.8} />
      <gridHelper args={[6, 12, "#243149", "#151E30"]} position={[0, -2.2, 0]} />

      {ptsA.length >= 2 && <Line points={ptsA} color="#38BDF8" lineWidth={2.2} />}
      {ptsB.length >= 2 && <Line points={ptsB} color="#FBBF24" lineWidth={2.2} />}
      <Line points={[tcaA, tcaB]} color="#F43F5E" lineWidth={2} dashed dashSize={0.12} gapSize={0.08} />

      <mesh position={tcaA}>
        <sphereGeometry args={[0.1, 16, 16]} />
        <meshBasicMaterial color="#38BDF8" />
      </mesh>
      <mesh position={tcaB}>
        <sphereGeometry args={[0.1, 16, 16]} />
        <meshBasicMaterial color="#FBBF24" />
      </mesh>

      {ellipsoidScale && (
        <mesh position={tcaB} quaternion={ellipsoidQuaternion} scale={ellipsoidScale}>
          <sphereGeometry args={[1, 24, 24]} />
          <meshBasicMaterial color="#A78BFA" wireframe transparent opacity={0.45} />
        </mesh>
      )}

      <OrbitControls enableDamping dampingFactor={0.08} />
    </>
  );
}

export function Encounter3DView({
  objectAName,
  objectBName,
  trackA,
  trackB,
  posATcaKm,
  posBTcaKm,
  minSeparationKm,
  covariance3SigmaAxesM,
  principalAxesRtn,
}: {
  objectAName: string;
  objectBName: string;
  trackA: EncounterPoint[];
  trackB: EncounterPoint[];
  posATcaKm: [number, number, number];
  posBTcaKm: [number, number, number];
  minSeparationKm: number;
  covariance3SigmaAxesM?: { sigma_minor_m: number; sigma_mid_m: number; sigma_major_m: number } | null;
  principalAxesRtn?: number[][] | null;
}) {
  return (
    <div className="orbit-glass rounded-2xl p-3.5 space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="font-semibold text-[var(--text-primary)]">
          3D Encounter Geometry {covariance3SigmaAxesM ? "(with CDM 3σ Uncertainty Ellipsoid)" : "(±15 min TEME)"}
        </span>
        <span className="font-mono text-[11px] text-rose-400">
          TCA Miss: {minSeparationKm.toFixed(2)} km
        </span>
      </div>
      <div className="h-64 w-full rounded-xl overflow-hidden border border-[var(--border)] bg-[#05070C]">
        <Canvas camera={{ position: [3.2, 2.2, 3.8], fov: 45 }} dpr={[1, 1.5]} frameloop="demand">
          <EncounterContent
            trackA={trackA}
            trackB={trackB}
            posATcaKm={posATcaKm}
            posBTcaKm={posBTcaKm}
            covariance3SigmaAxesM={covariance3SigmaAxesM}
            principalAxesRtn={principalAxesRtn}
          />
        </Canvas>
      </div>
      <div className="flex flex-wrap gap-4 text-[10px] font-mono text-[var(--text-secondary)]">
        <span className="text-sky-400">● {objectAName}</span>
        <span className="text-amber-400">● {objectBName}</span>
        <span className="text-rose-400">--- Separation Vector</span>
        {covariance3SigmaAxesM && <span className="text-violet-400">◯ Oriented 3σ Covariance Ellipsoid (CDM)</span>}
      </div>
    </div>
  );
}
