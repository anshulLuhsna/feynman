import { GET as getHandler, POST as postHandler } from "@/app/api/notes/[slug]/route";

export const runtime = "nodejs";

export async function GET(request: Request, context: { params: Promise<{ slug: string }> }) {
  return getHandler(request, context);
}

export async function POST(request: Request, context: { params: Promise<{ slug: string }> }) {
  return postHandler(request, context);
}
