import { GET as handler } from "@/app/api/sessions/[id]/route";

export const runtime = "nodejs";

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  return handler(request, context);
}
