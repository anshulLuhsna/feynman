import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}", "./lib/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        paper: "#FAF9F5",
        stone: "#F3F1EA",
        card: "#FFFFFF",
        line: "#E6E2D8",
        ink: "#1F1E1D",
        mute: "#6E6A63",
        clay: "#D97757",
        "clay-deep": "#9A4E38",
        sage: "#6F7F62",
        sand: "#C4A574",
      },
      fontFamily: {
        display: ["Newsreader", "Georgia", "serif"],
        sans: ['"Source Sans 3"', "ui-sans-serif", "system-ui", "sans-serif"],
      },
      boxShadow: {
        paper: "0 1px 0 rgba(31, 30, 29, 0.03), 0 18px 40px rgba(31, 30, 29, 0.04)",
      },
      maxWidth: {
        measure: "42rem",
      },
    },
  },
  plugins: [],
};

export default config;
