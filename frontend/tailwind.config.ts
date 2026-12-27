import type { Config } from "tailwindcss";

// Tokens from the design. Use these names, not raw colours.
const config: Config = {
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}", "./lib/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        bg: "#FFFBF5",
        card: "#FFFEFB",
        sand: "#F5EDE1",
        line: "#E3D9CB",
        edge: "#7A7368",
        ink: "#1A1A1A",
        ink2: "#3D3A35",
        mute: "#57534C",
        blue: { DEFAULT: "#1F4FB8", hover: "#153785", deep: "#163C8C", tint: "#E6EDFB" },
        green: { DEFAULT: "#0E5A2F", text: "#0B4A26", tint: "#E3F2E8" },
        amber: { DEFAULT: "#F2B33D", text: "#5C3B00", tint: "#FFF1D1" },
        red: { DEFAULT: "#C62828", text: "#8C1D18", tint: "#FBE7E5" },
        info: { DEFAULT: "#154566", tint: "#E4EFF7" },
      },
      fontFamily: {
        display: ["Fraunces", '"Iowan Old Style"', "Georgia", "serif"],
        sans: ['"Noto Sans"', '"Noto Sans Devanagari"', "system-ui", "-apple-system", '"Segoe UI"', "sans-serif"],
        mono: ['"Noto Sans Mono"', "ui-monospace", "Menlo", "Consolas", "monospace"],
      },
      boxShadow: { soft: "0 1px 2px rgb(26 20 10 / 0.08), 0 2px 8px rgb(26 20 10 / 0.08)" },
    },
  },
  plugins: [],
};

export default config;
