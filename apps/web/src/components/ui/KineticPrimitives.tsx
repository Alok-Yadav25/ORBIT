"use client";

import React, { useEffect, useRef, useState } from "react";
import { motion, useInView } from "motion/react";

/** Masked smooth film-style slide-up text reveal with custom cubic-bezier easing. */
export function KineticMaskLine({
  children,
  delay = 0,
  className = "",
}: {
  children: React.ReactNode;
  delay?: number;
  className?: string;
}) {
  return (
    <span className={`block overflow-hidden ${className}`}>
      <motion.span
        className="block"
        initial={{ y: "105%", opacity: 0.01 }}
        animate={{ y: "0%", opacity: 1 }}
        transition={{ duration: 0.72, delay, ease: [0.22, 1, 0.36, 1] }}
      >
        {children}
      </motion.span>
    </span>
  );
}

/** Mouse-tracking cursor spotlight frosted obsidian glass surface. */
export function SpotlightCard({
  children,
  className = "",
  spotlightColor = "rgba(56, 189, 248, 0.12)",
}: {
  children: React.ReactNode;
  className?: string;
  spotlightColor?: string;
}) {
  const cardRef = useRef<HTMLDivElement>(null);

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const el = cardRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    el.style.setProperty("--spot-x", `${e.clientX - rect.left}px`);
    el.style.setProperty("--spot-y", `${e.clientY - rect.top}px`);
  };

  return (
    <div
      ref={cardRef}
      onMouseMove={handleMouseMove}
      className={`group/spot relative overflow-hidden orbit-glass ${className}`}
    >
      <div
        className="pointer-events-none absolute -inset-px opacity-0 transition-opacity duration-300 group-hover/spot:opacity-100"
        style={{
          background: `radial-gradient(380px circle at var(--spot-x, 50%) var(--spot-y, 50%), ${spotlightColor}, transparent 68%)`,
        }}
        aria-hidden="true"
      />
      <div className="relative z-10 h-full">{children}</div>
    </div>
  );
}

/** Viewport-triggered easing numeric counter with tabular alignment. */
export function AnimatedCounter({
  value,
  fallback = "—",
}: {
  value: number | null | undefined;
  fallback?: string;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  const inView = useInView(ref, { once: true, amount: 0.35 });
  const [display, setDisplay] = useState<string>(fallback);

  useEffect(() => {
    if (typeof value !== "number" || !Number.isFinite(value)) {
      setDisplay(fallback);
      return;
    }

    const mq = typeof window !== "undefined" ? window.matchMedia("(prefers-reduced-motion: reduce)") : null;
    if (!inView || mq?.matches) {
      setDisplay(value.toLocaleString());
      return;
    }

    let raf = 0;
    const duration = 950;
    const start = performance.now();

    const frame = (now: number) => {
      const progress = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      const current = Math.round(value * eased);
      setDisplay(current.toLocaleString());
      if (progress < 1) {
        raf = requestAnimationFrame(frame);
      } else {
        setDisplay(value.toLocaleString());
      }
    };

    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [value, inView, fallback]);

  return (
    <span ref={ref} className="tabular-nums">
      {display}
    </span>
  );
}
