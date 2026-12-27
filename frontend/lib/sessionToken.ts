const PREFIX = "feynman.token.";

export function saveToken(sessionId: string, token: string): void {
  if (typeof window === "undefined") return;
  window.sessionStorage.setItem(PREFIX + sessionId, token);
}

export function loadToken(sessionId: string): string | null {
  if (typeof window === "undefined") return null;
  return window.sessionStorage.getItem(PREFIX + sessionId);
}

export function tokenHeaders(sessionId?: string): Record<string, string> {
  const headers: Record<string, string> = {};
  if (!sessionId) return headers;
  const token = loadToken(sessionId);
  if (token) headers["x-feynman-session"] = token;
  return headers;
}
