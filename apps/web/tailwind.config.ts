import type { Config } from "tailwindcss";

// Design tokens: deep navy brand, green for success and main positive actions, soft greys.
// Colours meet WCAG 2.2 AA on white (spec NFR-10).
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        brand: {
          DEFAULT: "#102A43",
          50: "#EEF4FB",
          100: "#E6EEF8",
          200: "#C9D8EA",
          600: "#1D4E89",
          700: "#163A63",
          800: "#102A43",
          900: "#0B1D2F",
        },
        action: { DEFAULT: "#2563EB", hover: "#1D4ED8" },
        success: { DEFAULT: "#15803D", soft: "#DCFCE7", ink: "#14532D" },
        warning: { DEFAULT: "#B45309", soft: "#FEF3C7", ink: "#78350F" },
        danger: { DEFAULT: "#B91C1C", soft: "#FEE2E2", ink: "#7F1D1D" },
        surface: {
          DEFAULT: "#FFFFFF",
          page: "#F8FAFC",
          muted: "#F1F5F9",
          line: "#E2E8F0",
          strong: "#CBD5E1",
        },
        ink: { DEFAULT: "#0F172A", soft: "#475569", faint: "#64748B" },
      },
      fontFamily: { sans: ['"Inter Variable"', "Inter", "Segoe UI", "Arial", "sans-serif"] },
      borderRadius: { lg: "12px", xl: "16px" },
      boxShadow: {
        card: "0 1px 2px rgba(15,23,42,0.06), 0 1px 3px rgba(15,23,42,0.04)",
        pop: "0 8px 24px rgba(15,23,42,0.12)",
      },
    },
  },
  plugins: [],
} satisfies Config;
