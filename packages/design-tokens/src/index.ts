export const ORBIT_COLORS = {
  dark: {
    background: "#05070D",
    surface: "#0D1424",
    surfaceElevated: "#19243A",
    border: "#243149",
    primary: "#397BFF",
    cyan: "#22D3EE",
    violet: "#9D7BFF",
    success: "#34D399",
    warning: "#FBBF24",
    danger: "#FF5B6E",
    textPrimary: "#F1F5F9",
    textSecondary: "#94A3B8",
  },
  light: {
    background: "#F4F7FC",
    surface: "#FFFFFF",
    surfaceElevated: "#EBF1FA",
    border: "#CBD5E1",
    primary: "#2563EB",
    cyan: "#0891B2",
    violet: "#7C3AED",
    success: "#059669",
    warning: "#D97706",
    danger: "#E11D48",
    textPrimary: "#0F172A",
    textSecondary: "#475569",
  },
} as const;

export type ColorPaletteMode = "golden-swarm" | "standard" | "deuteranopia" | "high-contrast";

export const OBJECT_CLASSIFICATION_COLORS: Record<
  ColorPaletteMode,
  Record<
    "ACTIVE_PAYLOAD" | "INACTIVE_PAYLOAD" | "SPACE_STATION" | "ROCKET_BODY" | "DEBRIS" | "UNKNOWN" | "SELECTED",
    { hex: string; label: string }
  >
> = {
  "golden-swarm": {
    ACTIVE_PAYLOAD: { hex: "#FDE047", label: "Sunlit Gold" },
    INACTIVE_PAYLOAD: { hex: "#FDE68A", label: "Warm Ivory" },
    SPACE_STATION: { hex: "#22D3EE", label: "Ion Cyan" },
    ROCKET_BODY: { hex: "#FB923C", label: "Booster Amber" },
    DEBRIS: { hex: "#FACC15", label: "Golden Debris" },
    UNKNOWN: { hex: "#D9F99D", label: "Lime Starlight" },
    SELECTED: { hex: "#38BDF8", label: "Celestial Cyan" },
  },
  standard: {
    ACTIVE_PAYLOAD: { hex: "#397BFF", label: "Orbital Blue" },
    INACTIVE_PAYLOAD: { hex: "#94A3B8", label: "Moon Dust" },
    SPACE_STATION: { hex: "#34D399", label: "Aurora Green" },
    ROCKET_BODY: { hex: "#FBBF24", label: "Solar Amber" },
    DEBRIS: { hex: "#FF5B6E", label: "Signal Red" },
    UNKNOWN: { hex: "#64748B", label: "Neutral Gray" },
    SELECTED: { hex: "#22D3EE", label: "Ion Cyan" },
  },
  deuteranopia: {
    ACTIVE_PAYLOAD: { hex: "#3B82F6", label: "Okabe Blue" },
    INACTIVE_PAYLOAD: { hex: "#A8A29E", label: "Warm Slate" },
    SPACE_STATION: { hex: "#22D3EE", label: "Sky Cyan" },
    ROCKET_BODY: { hex: "#F59E0B", label: "Amber Gold" },
    DEBRIS: { hex: "#EA580C", label: "Vermilion" },
    UNKNOWN: { hex: "#71717A", label: "Zinc" },
    SELECTED: { hex: "#FACC15", label: "Highlight Yellow" },
  },
  "high-contrast": {
    ACTIVE_PAYLOAD: { hex: "#60A5FA", label: "Bright Blue" },
    INACTIVE_PAYLOAD: { hex: "#E2E8F0", label: "Silver" },
    SPACE_STATION: { hex: "#4ADE80", label: "Neon Emerald" },
    ROCKET_BODY: { hex: "#FCD34D", label: "Bright Gold" },
    DEBRIS: { hex: "#FB7185", label: "Bright Rose" },
    UNKNOWN: { hex: "#94A3B8", label: "Slate" },
    SELECTED: { hex: "#22D3EE", label: "Ion Cyan" },
  },
};
