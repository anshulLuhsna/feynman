import type { Config } from "tailwindcss";
import frontend from "./frontend/tailwind.config";

const config: Config = {
  ...frontend,
  content: [
    "./app/**/*.{ts,tsx}",
    "./frontend/app/**/*.{ts,tsx}",
    "./frontend/components/**/*.{ts,tsx}",
    "./frontend/lib/**/*.{ts,tsx}",
  ],
};

export default config;
