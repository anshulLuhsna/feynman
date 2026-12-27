import { fromUnknown, readJson } from "@/lib/server/http";
import { graphFrom } from "@/lib/server/notes";
import type { NoteRecord } from "@/lib/server/types";

export const runtime = "nodejs";

export async function GET() {
  return Response.json(graphFrom());
}

export async function POST(request: Request) {
  try {
    const body = await readJson<{ notes?: NoteRecord[] }>(request);
    return Response.json(graphFrom(body.notes || []));
  } catch (error) {
    return fromUnknown(error);
  }
}
