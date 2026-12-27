import { POST as handler } from "@/app/api/sessions/[id]/prepare/route";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  return handler(request, context);
}
