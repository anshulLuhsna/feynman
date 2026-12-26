import type { GraphPayload, Note, Session } from "./contract";

export function apiBase(): string {
  if (typeof window === "undefined") return "";
  if (window.location.port === "3000") return "http://localhost:8000";
  return "";
}

export function wsBase(): string {
  const http = apiBase() || (typeof window === "undefined" ? "http://localhost:8000" : window.location.origin);
  return http.replace(/^http/, "ws");
}

async function parse<T>(response: Response): Promise<T> {
  const data = await response.json();
  if (!response.ok) {
    const message = data?.error?.message || `Request failed (${response.status})`;
    throw new Error(message);
  }
  return data as T;
}

export async function createSession(body: {
  topic?: string;
  goal?: string;
  note_slug?: string;
  source_text?: string;
}): Promise<Session> {
  return parse<Session>(
    await fetch(`${apiBase()}/api/sessions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
  );
}

export async function getSession(id: string): Promise<Session> {
  return parse<Session>(await fetch(`${apiBase()}/api/sessions/${id}`));
}

export async function hideBrief(id: string): Promise<Session> {
  return parse<Session>(await fetch(`${apiBase()}/api/sessions/${id}/hide`, { method: "POST" }));
}

export async function skipGap(id: string): Promise<Session> {
  return parse<Session>(await fetch(`${apiBase()}/api/sessions/${id}/skip-gap`, { method: "POST" }));
}

export async function fileSession(id: string): Promise<Session> {
  return parse<Session>(await fetch(`${apiBase()}/api/sessions/${id}/file`, { method: "POST" }));
}

export async function getNote(slug: string): Promise<Note> {
  return parse<Note>(await fetch(`${apiBase()}/api/notes/${encodeURIComponent(slug)}`));
}

export async function getGraph(): Promise<GraphPayload> {
  return parse<GraphPayload>(await fetch(`${apiBase()}/api/graph`));
}

export async function health(): Promise<{ ok: boolean }> {
  return parse<{ ok: boolean }>(await fetch(`${apiBase()}/api/health`));
}
