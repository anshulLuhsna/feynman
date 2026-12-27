import type { Config } from "tailwindcss";

// Tokens from the design. Use these names, not raw colours. The values for each theme are in app/globals.css.
const config: Config = {
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}", "./lib/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        bg: "var(--bg)",
        card: "var(--card)",
        sand: "var(--sand)",
        line: "var(--line)",
        edge: "var(--edge)",
        ink: "var(--ink)",
        ink2: "var(--ink2)",
        mute: "var(--mute)",
        blue: { DEFAULT: "var(--blue)", hover: "var(--blue-hover)", deep: "var(--blue-deep)", tint: "var(--blue-tint)" },
        green: { DEFAULT: "var(--green)", text: "var(--green-text)", tint: "var(--green-tint)" },
        amber: { DEFAULT: "var(--amber)", text: "var(--amber-text)", tint: "var(--amber-tint)" },
        red: { DEFAULT: "var(--red)", text: "var(--red-text)", tint: "var(--red-tint)", stop: "var(--stop)" },
        info: { DEFAULT: "var(--info)", edge: "var(--info-edge)", tint: "var(--info-tint)" },
      },
      // Fills that differ from the text and border shade in the dark theme.
      backgroundColor: {
        edge: "var(--edge-fill)",
        blue: { DEFAULT: "var(--blue-fill)", hover: "var(--blue-hover-fill)" },
        green: { DEFAULT: "var(--green-fill)" },
        red: { DEFAULT: "var(--red-fill)" },
      },
      stroke: { line: "var(--line-art)" },
      accentColor: { blue: "#1F4FB8" }, // the same in both themes
      fontFamily: {
        display: ["Fraunces", '"Iowan Old Style"', "Georgia", "serif"],
        sans: ['"Noto Sans"', '"Noto Sans Devanagari"', "system-ui", "-apple-system", '"Segoe UI"', "sans-serif"],
        mono: ['"Noto Sans Mono"', "ui-monospace", "Menlo", "Consolas", "monospace"],
      },
      boxShadow: { pop: "0 1px 2px rgb(26 20 10 / 0.08), 0 8px 24px rgb(26 20 10 / 0.12)", soft: "0 1px 2px rgb(26 20 10 / 0.08), 0 2px 8px rgb(26 20 10 / 0.08)" },
    },
  },
  plugins: [],
};

export default config;
