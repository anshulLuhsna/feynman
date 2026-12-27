import { GET as getHandler, POST as postHandler } from "@/app/api/sessions/read/route";

export const runtime = "nodejs";

export async function GET(request: Request) {
  return getHandler(request);
}

export async function POST(request: Request) {
  return postHandler(request);
}
