"use client";

import React, { useEffect, useRef } from "react";
import * as echarts from "echarts";
import { useTheme } from "next-themes";
import { Download } from "lucide-react";

export function EChartBox({
  option,
  height = 320,
  title,
  exportName = "orbit-chart",
  className = "",
}: {
  option: echarts.EChartsOption;
  height?: number;
  title?: string;
  exportName?: string;
  className?: string;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<echarts.ECharts | null>(null);
  const { resolvedTheme } = useTheme();

  useEffect(() => {
    if (!containerRef.current) return;
    const chart = echarts.init(containerRef.current, resolvedTheme === "light" ? undefined : "dark", {
      renderer: "canvas",
    });
    chartRef.current = chart;
    const ro = new ResizeObserver(() => chart.resize());
    ro.observe(containerRef.current);

    return () => {
      ro.disconnect();
      chart.dispose();
      chartRef.current = null;
    };
  }, [resolvedTheme]);

  useEffect(() => {
    if (!chartRef.current) return;
    chartRef.current.setOption(
      {
        backgroundColor: "transparent",
        ...option,
      },
      { notMerge: true },
    );
  }, [option, resolvedTheme]);

  const handleExportPng = () => {
    if (!chartRef.current) return;
    const url = chartRef.current.getDataURL({
      type: "png",
      pixelRatio: 2,
      backgroundColor: resolvedTheme === "light" ? "#ffffff" : "#08101E",
    });
    const link = document.createElement("a");
    link.href = url;
    link.download = `${exportName}.png`;
    link.click();
  };

  return (
    <div className={`orbit-glass rounded-2xl p-4 ${className}`}>
      {title && (
        <div className="mb-3 flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-[var(--text-primary)]">{title}</h3>
          <button
            type="button"
            onClick={handleExportPng}
            title="Export chart as PNG"
            className="inline-flex items-center gap-1 rounded border border-[var(--border)] px-2 py-1 text-[11px] text-[var(--text-secondary)] hover:bg-[var(--surface-elevated)] hover:text-[var(--text-primary)] transition-colors"
          >
            <Download className="h-3 w-3" />
            <span>PNG</span>
          </button>
        </div>
      )}
      <div ref={containerRef} style={{ height }} className="w-full" />
    </div>
  );
}
