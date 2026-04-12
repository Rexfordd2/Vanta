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
        // Vanta brand palette — source of truth in src/config/brand.ts
        // These mirror BRAND_COLORS for Tailwind usage
        vanta: {
          black: "#0A0A0A",
          obsidian: "#111111",
          charcoal: "#1C1C1C",
          steel: "#2A2A2A",
          iron: "#3D3D3D",
          smoke: "#6B6B6B",
          ash: "#A3A3A3",
          ghost: "#E5E5E5",
          white: "#F5F5F5",
        },
        signal: {
          red: "#E63946",
          amber: "#F4A261",
          green: "#2A9D8F",
          blue: "#457B9D",
        },
      },
      fontFamily: {
        sans: ["var(--font-sans)", "system-ui", "sans-serif"],
        mono: ["var(--font-mono)", "monospace"],
      },
      borderRadius: {
        lg: "var(--radius)",
        md: "calc(var(--radius) - 2px)",
        sm: "calc(var(--radius) - 4px)",
      },
    },
  },
  plugins: [],
};

export default config;
