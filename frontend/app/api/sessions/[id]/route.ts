import { tokenFrom } from "@/lib/server/crypto";
import { fromUnknown } from "@/lib/server/http";
import { bundle, requireSession } from "@/lib/server/session";

export const runtime = "nodejs";

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const session = requireSession(tokenFrom(request), id);
    return Response.json(bundle(session));
  } catch (error) {
    return fromUnknown(error);
  }
}
