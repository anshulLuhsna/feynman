import { POST as handler } from "@/app/api/voice/turn/route";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(request: Request) {
  return handler(request);
}
