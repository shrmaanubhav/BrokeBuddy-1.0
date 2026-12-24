// The web app's palette (web-app/src/**/*.css), so both feel like one product:
// near-black navy, slate surfaces, blue → violet accents. The web has no light
// theme; the light one keeps its brand colours on white, with deeper tones for
// text, links and icons so they stay readable (WCAG AA) on light surfaces.
const dark = {
  background: "#070b14",
  surface: "#0f172a",
  surfaceRaised: "#16213a",
  border: "rgba(148, 163, 184, 0.16)",
  borderStrong: "rgba(148, 163, 184, 0.28)",
  text: "#f8fafc",
  textSoft: "#cbd5e1",
  muted: "#94a3b8",
  faint: "#64748b",
  primary: "#3b82f6",
  primaryText: "#ffffff",
  primarySoft: "rgba(59, 130, 246, 0.16)",
  accent: "#60a5fa",
  violet: "#8b5cf6",
  error: "#f87171",
  errorSoft: "rgba(248, 113, 113, 0.14)",
  success: "#34d399",
  successSoft: "rgba(52, 211, 153, 0.14)",
  warning: "#fbbf24",
  warningSoft: "rgba(251, 191, 36, 0.14)",
  // Behind the hero card's stats, and the backdrop of skeletons.
  scrim: "rgba(7, 11, 20, 0.22)",
};

const light = {
  background: "#f3f6fb",
  surface: "#ffffff",
  surfaceRaised: "#eaf0f8",
  border: "rgba(15, 23, 42, 0.09)",
  borderStrong: "rgba(15, 23, 42, 0.18)",
  text: "#0f172a",
  textSoft: "#334155",
  muted: "#64748b",
  faint: "#94a3b8",
  primary: "#3b82f6",
  primaryText: "#ffffff",
  primarySoft: "rgba(59, 130, 246, 0.12)",
  accent: "#2563eb",
  violet: "#7c3aed",
  error: "#dc2626",
  errorSoft: "rgba(220, 38, 38, 0.09)",
  success: "#059669",
  successSoft: "rgba(5, 150, 105, 0.10)",
  warning: "#d97706",
  warningSoft: "rgba(217, 119, 6, 0.10)",
  scrim: "rgba(7, 11, 20, 0.16)",
};

export const palettes = { dark, light };

/** The web's 135° brand gradient (the same in both themes). */
export const gradients = {
  brand: ["#3b82f6", "#8b5cf6"],
  brandSoft: ["rgba(59, 130, 246, 0.28)", "rgba(139, 92, 246, 0.28)"],
  bar: ["#60a5fa", "#8b5cf6"],
};

/** Plus Jakarta Sans, the web's font (android/app/src/main/assets/fonts). */
export const font = {
  regular: "PlusJakartaSans-Regular",
  medium: "PlusJakartaSans-Medium",
  semibold: "PlusJakartaSans-SemiBold",
  bold: "PlusJakartaSans-Bold",
  extrabold: "PlusJakartaSans-ExtraBold",
};

export const spacing = { xs: 4, sm: 8, md: 16, lg: 24, xl: 32 };
export const radius = { sm: 8, md: 12, lg: 18, xl: 24, pill: 999 };

const CATEGORY_ICONS = {
  DINING: "UtensilsCrossed",
  TRAVEL: "Plane",
  SHOPPING: "ShoppingBag",
  BILLS: "ReceiptText",
  SUBSCRIPTIONS: "Repeat",
  OTHER: "CircleEllipsis",
  INCOME: "ArrowDownLeft",
};
// Tailwind 400s on dark, 600s on light.
const CATEGORY_COLORS = {
  dark: { DINING: "#fb923c", TRAVEL: "#60a5fa", SHOPPING: "#f472b6", BILLS: "#fbbf24", SUBSCRIPTIONS: "#a78bfa", OTHER: "#94a3b8", INCOME: "#34d399" },
  light: { DINING: "#ea580c", TRAVEL: "#2563eb", SHOPPING: "#db2777", BILLS: "#d97706", SUBSCRIPTIONS: "#7c3aed", OTHER: "#64748b", INCOME: "#059669" },
};

/** Each category's icon (lucide name) and colour, per theme. */
export const categoryStyles = Object.fromEntries(
  Object.entries(CATEGORY_COLORS).map(([scheme, colorsFor]) => [
    scheme,
    Object.fromEntries(Object.entries(CATEGORY_ICONS).map(([key, icon]) => [key, { icon, color: colorsFor[key] }])),
  ]),
);
