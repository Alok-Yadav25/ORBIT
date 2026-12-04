import React from "react";

export function OrbitLogo({ className = "h-9 w-auto" }: { className?: string }) {
  return (
    <svg
      viewBox="128 118 766 522"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      role="img"
      aria-label="ORBIT"
    >
      <g
        stroke="currentColor"
        strokeWidth="13"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        {/* O circle */}
        <circle cx="222" cy="379" r="80" />

        {/* Upper orbital arc from O top-right rim stopping cleanly before i dot */}
        <path d="M 232.1 299.6 A 247.5 247.5 0 0 1 687.4 267.4" />

        {/* Lower orbital arc returning smoothly to O bottom-right rim */}
        <path d="M 687.4 490.6 A 247.5 247.5 0 0 1 232.1 458.4" />

        {/* R */}
        <path d="M 358 458.5 V 299.5 H 427 A 41 41 0 0 1 427 381.5 H 358" />
        <path d="M 426 381.5 L 467 458.5" />

        {/* B */}
        <path d="M 531 458.5 V 299.5 H 598 A 39 39 0 0 1 598 377.5 H 531" />
        <path d="M 598 377.5 H 599 A 40.5 40.5 0 0 1 599 458.5 H 531" />

        {/* i stem curving identically along the right orbital ring */}
        <path d="M 706.6 319.1 A 247.5 247.5 0 0 1 699.1 463.6" />

        {/* T */}
        <path d="M 752 299.5 H 879" />
        <path d="M 815.5 299.5 V 458.5" />
      </g>

      {/* Dot of i aligned directly on orbital ring path */}
      <circle cx="698.5" cy="292.7" r="7.2" fill="currentColor" />
    </svg>
  );
}
