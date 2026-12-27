import { POST as handler } from "@/app/api/sessions/route";

export const runtime = "nodejs";
export const maxDuration = 30;

export async function POST(request: Request) {
  return handler(request);
}
