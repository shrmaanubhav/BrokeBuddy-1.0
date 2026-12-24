// The web app's palette (web-app/src/**/*.css), so both feel like one product:
// near-black navy, translucent slate surfaces, blue → violet accents.
export const colors = {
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
};

/** The web's 135° brand gradient. */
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

/** Each category's icon (lucide name) and colour, from the web's Tailwind tones. */
export const categoryStyle = {
  DINING: { icon: "UtensilsCrossed", color: "#fb923c" },
  TRAVEL: { icon: "Plane", color: "#60a5fa" },
  SHOPPING: { icon: "ShoppingBag", color: "#f472b6" },
  BILLS: { icon: "ReceiptText", color: "#fbbf24" },
  SUBSCRIPTIONS: { icon: "Repeat", color: "#a78bfa" },
  OTHER: { icon: "CircleEllipsis", color: "#94a3b8" },
  INCOME: { icon: "ArrowDownLeft", color: "#34d399" },
};
