import { tokenFrom } from "@/lib/server/crypto";
import { fromUnknown, readJson } from "@/lib/server/http";
import { bundle, requireSession, requireStage } from "@/lib/server/session";

export const runtime = "nodejs";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const body = await readJson<{ token?: string }>(request);
    const session = requireSession(tokenFrom(request, body), id);
    requireStage(session, "gap");
    session.stage = "grill";
    return Response.json(bundle(session));
  } catch (error) {
    return fromUnknown(error);
  }
}
