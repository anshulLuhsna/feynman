import { GET as getHandler, POST as postHandler } from "@/app/api/graph/route";

export const runtime = "nodejs";

export async function GET() {
  return getHandler();
}

export async function POST(request: Request) {
  return postHandler(request);
}
