import { POST as handler } from "@/app/api/sessions/[id]/skip-gap/route";

export const runtime = "nodejs";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  return handler(request, context);
}
