import type { Config } from "tailwindcss";

const config: Config = {
  darkMode: ["class"],
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/modules/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        // Literal Vanta ramps — parity with BRAND_COLORS / design-tokens literals
        vanta: {
          black: "#0A0A0A",
          obsidian: "#111111",
          charcoal: "#1C1C1C",
          steel: "#2A2A2A",
          iron: "#3D3D3D",
          smoke: "#8A8A8A",
          ash: "#A3A3A3",
          ghost: "#E5E5E5",
          white: "#F5F5F5",
          // Live Beat accents: cyan for on time, gold for streaks.
          cyan: "#38D6E8",
          gold: "#D4AF37",
          // Rep Analysis overlay: right-side skeleton lines and joint markers.
          lime: "#C6F432",
        },
        signal: {
          red: "#E63946",
          // Button fill: white text on signal red is only 4.16:1.
          "red-fill": "#D62F3C",
          amber: "#F4A261",
          green: "#2A9D8F",
          // Lightened from #457B9D so small labels reach 4.5:1 on dark surfaces.
          blue: "#528DB2",
          verified: "var(--vanta-verified)",
          stable: "var(--vanta-stable)",
          feature: "var(--vanta-feature)",
        },
        // Semantic facade — aligns with CSS variables in design-tokens.css
        fg: {
          DEFAULT: "var(--vanta-fg)",
          muted: "var(--vanta-fg-muted)",
          subtle: "var(--vanta-fg-subtle)",
        },
        canvas: "var(--vanta-canvas)",
        raised: "var(--vanta-raised)",
        depth: "var(--vanta-depth)",
        edge: {
          DEFAULT: "var(--vanta-edge)",
          strong: "var(--vanta-edge-strong)",
        },
      },
      fontFamily: {
        sans: ["var(--font-sans)", "system-ui", "sans-serif"],
        /** Condensed display — page titles, marketing headlines */
        display: [
          "var(--font-display)",
          "var(--font-sans)",
          "system-ui",
          "sans-serif",
        ],
        mono: ["var(--font-mono)", "monospace"],
      },
      borderRadius: {
        xs: "var(--radius-xs)",
        sm: "var(--radius-sm)",
        DEFAULT: "var(--radius-sm)",
        md: "var(--radius-md)",
        lg: "var(--radius-lg)",
      },
      boxShadow: {
        "vanta-sm": "var(--shadow-depth-sm)",
        "vanta-md": "var(--shadow-depth-md)",
        "vanta-inset": "var(--shadow-inset-subtle)",
      },
      spacing: {
        section: "var(--space-section)",
        "section-sm": "var(--space-section-sm)",
        "section-lg": "var(--space-section-lg)",
      },
      maxWidth: {
        content: "var(--content-max)",
      },
      transitionDuration: {
        vanta: "220ms",
        "vanta-fast": "150ms",
      },
      transitionTimingFunction: {
        vanta: "cubic-bezier(0.25, 0.46, 0.45, 0.94)",
      },
      keyframes: {
        "vanta-reveal": {
          "0%": { opacity: "0", transform: "translateY(4px)" },
          "100%": { opacity: "1", transform: "translateY(0)" },
        },
        "vanta-progress": {
          "0%": { transform: "translateX(-100%)" },
          "100%": { transform: "translateX(0)" },
        },
        "arena-record-burst": {
          "0%": { opacity: "0", transform: "scale(0.88)" },
          "14%": { opacity: "1", transform: "scale(1.05)" },
          "24%": { transform: "scale(1)" },
          "78%": { opacity: "1" },
          "100%": { opacity: "0", transform: "scale(1)" },
        },
        "vanta-signal": {
          "0%, 100%": { opacity: "0.45" },
          "50%": { opacity: "1" },
        },
      },
      animation: {
        "vanta-reveal": "vanta-reveal 320ms cubic-bezier(0.25, 0.46, 0.45, 1) forwards",
        "vanta-progress": "vanta-progress 720ms cubic-bezier(0.25, 0.46, 0.45, 0.94) infinite",
        "arena-record-burst": "arena-record-burst 1.8s ease-out both",
        "vanta-signal": "vanta-signal 900ms ease-in-out 1",
      },
    },
  },
  plugins: [],
};

export default config;
