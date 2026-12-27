import { tokenFrom } from "@/lib/server/crypto";
import { fromUnknown, readJson } from "@/lib/server/http";
import { bundle, requireSession } from "@/lib/server/session";

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    const body = await readJson<{ token?: string; id?: string }>(request);
    const session = requireSession(tokenFrom(request, body), body.id);
    return Response.json(bundle(session));
  } catch (error) {
    return fromUnknown(error);
  }
}

export async function GET(request: Request) {
  try {
    const session = requireSession(tokenFrom(request));
    return Response.json(bundle(session));
  } catch (error) {
    return fromUnknown(error);
  }
}
