import type { NextConfig } from "next";

const onVercel = Boolean(process.env.VERCEL);

const nextConfig: NextConfig = {
  images: { unoptimized: true },
  trailingSlash: true,
  outputFileTracingRoot: __dirname,
  env: {
    NEXT_PUBLIC_FEYNMAN_HOST: onVercel ? "vercel" : "local",
  },
  ...(onVercel
    ? {}
    : {
        output: "export" as const,
      }),
};

export default nextConfig;
