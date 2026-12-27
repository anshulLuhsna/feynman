import { GET as handler } from "@/app/api/health/route";

export const runtime = "nodejs";

export async function GET() {
  return handler();
}
