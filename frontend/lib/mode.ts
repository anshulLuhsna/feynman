export function isVercelApp(): boolean {
  return process.env.NEXT_PUBLIC_FEYNMAN_HOST === "vercel";
}
