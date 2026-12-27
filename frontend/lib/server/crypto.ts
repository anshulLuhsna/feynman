import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import type { InternalSession } from "./types";

function secretKey(): Buffer {
  const secret =
    process.env.SESSION_SECRET?.trim() ||
    process.env.SARVAM_API_KEY?.trim() ||
    "feynman-dev-session-secret";
  return createHash("sha256").update(secret).digest();
}

export function sealSession(session: InternalSession): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", secretKey(), iv);
  const payload = Buffer.from(JSON.stringify(session), "utf8");
  const encrypted = Buffer.concat([cipher.update(payload), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, encrypted]).toString("base64url");
}

export function openSession(token: string | null | undefined): InternalSession {
  if (!token) {
    throw Object.assign(new Error("That session does not exist. Start again."), { status: 404, code: "not_found" });
  }
  try {
    const raw = Buffer.from(token, "base64url");
    const iv = raw.subarray(0, 12);
    const tag = raw.subarray(12, 28);
    const encrypted = raw.subarray(28);
    const decipher = createDecipheriv("aes-256-gcm", secretKey(), iv);
    decipher.setAuthTag(tag);
    const json = Buffer.concat([decipher.update(encrypted), decipher.final()]).toString("utf8");
    return JSON.parse(json) as InternalSession;
  } catch {
    throw Object.assign(new Error("That session could not be read. Start again."), { status: 404, code: "not_found" });
  }
}

export function tokenFrom(request: Request, body?: { token?: string } | null): string | null {
  return (
    body?.token ||
    request.headers.get("x-feynman-session") ||
    new URL(request.url).searchParams.get("token")
  );
}
