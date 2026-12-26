import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}", "./lib/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        ink: "#14110e",
        board: "#1c1814",
        chalk: "#f3ead7",
        dust: "#cbbfa8",
        amber: "#e2b657",
        clay: "#c4622d",
        moss: "#8aa37a",
        rust: "#b5523a",
      },
      fontFamily: {
        display: ["Fraunces", "Georgia", "serif"],
        sans: ["Figtree", "ui-sans-serif", "system-ui", "sans-serif"],
      },
      boxShadow: {
        chalk: "0 0 0 1px rgba(226,182,87,0.18), 0 24px 60px rgba(0,0,0,0.35)",
      },
    },
  },
  plugins: [],
};

export default config;
