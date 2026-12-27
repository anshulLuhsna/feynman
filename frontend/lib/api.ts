import type { GraphPayload, Note, Session } from "./contract";
import { isVercelApp } from "./mode";
import { loadToken, saveToken, tokenHeaders } from "./sessionToken";
import { loadStoredNotes, localGraph, localNote, saveStoredNote } from "./vaultStore";

export function apiBase(): string {
  if (typeof window === "undefined") return "";
  if (isVercelApp()) return "";
  if (window.location.port === "3000") return "http://localhost:8000";
  return "";
}

export function wsBase(): string {
  const http = apiBase() || (typeof window === "undefined" ? "http://localhost:8000" : window.location.origin);
  return http.replace(/^http/, "ws");
}

type SessionBundle = Session & { token?: string; session?: Session; note?: Note & { markdownFile?: string }; graph?: GraphPayload };

async function parse<T>(response: Response): Promise<T> {
  const data = await response.json();
  if (!response.ok) {
    const message = data?.error?.message || `Request failed (${response.status})`;
    throw new Error(message);
  }
  return data as T;
}

function remember(bundle: SessionBundle): Session {
  const session = (bundle.session && bundle.session.id ? bundle.session : bundle) as Session;
  if (bundle.token && session.id) saveToken(session.id, bundle.token);
  if (bundle.note) saveStoredNote(bundle.note);
  return session;
}

function vercelPath(path: string): string {
  return path.endsWith("/") ? path : `${path}/`;
}

async function vercelPost<T>(path: string, body: Record<string, unknown>, sessionId?: string): Promise<T> {
  return parse<T>(
    await fetch(vercelPath(path), {
      method: "POST",
      headers: { "Content-Type": "application/json", ...tokenHeaders(sessionId) },
      body: JSON.stringify({ ...body, token: sessionId ? loadToken(sessionId) : body.token, notes: loadStoredNotes() }),
    }),
  );
}

export async function createSession(body: {
  topic?: string;
  goal?: string;
  note_slug?: string;
  source_text?: string;
}): Promise<Session> {
  if (isVercelApp()) {
    const created = remember(await vercelPost<SessionBundle>("/api/sessions", body));
    if (!body.note_slug) return prepareSession(created.id, body.source_text);
    return created;
  }
  return parse<Session>(
    await fetch(`${apiBase()}/api/sessions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
  );
}

export async function prepareSession(id: string, sourceText?: string): Promise<Session> {
  return remember(await vercelPost<SessionBundle>(`/api/sessions/${id}/prepare`, { source_text: sourceText }, id));
}

export async function getSession(id: string): Promise<Session> {
  if (isVercelApp()) {
    return remember(await vercelPost<SessionBundle>("/api/sessions/read", { id }, id));
  }
  return parse<Session>(await fetch(`${apiBase()}/api/sessions/${id}`));
}

export async function hideBrief(id: string): Promise<Session> {
  if (isVercelApp()) return remember(await vercelPost<SessionBundle>(`/api/sessions/${id}/hide`, {}, id));
  return parse<Session>(await fetch(`${apiBase()}/api/sessions/${id}/hide`, { method: "POST" }));
}

export async function skipGap(id: string): Promise<Session> {
  if (isVercelApp()) return remember(await vercelPost<SessionBundle>(`/api/sessions/${id}/skip-gap`, {}, id));
  return parse<Session>(await fetch(`${apiBase()}/api/sessions/${id}/skip-gap`, { method: "POST" }));
}

export async function fileSession(id: string): Promise<Session> {
  if (isVercelApp()) return remember(await vercelPost<SessionBundle>(`/api/sessions/${id}/file`, {}, id));
  return parse<Session>(await fetch(`${apiBase()}/api/sessions/${id}/file`, { method: "POST" }));
}

export async function getNote(slug: string): Promise<Note> {
  if (isVercelApp()) {
    const local = localNote(slug);
    if (local) return local;
    return parse<Note>(
      await fetch(`/api/notes/${encodeURIComponent(slug)}/`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ notes: loadStoredNotes() }),
      }),
    );
  }
  return parse<Note>(await fetch(`${apiBase()}/api/notes/${encodeURIComponent(slug)}`));
}

export async function getGraph(): Promise<GraphPayload> {
  if (isVercelApp()) {
    try {
      return await parse<GraphPayload>(
        await fetch("/api/graph/", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ notes: loadStoredNotes() }),
        }),
      );
    } catch {
      return localGraph();
    }
  }
  return parse<GraphPayload>(await fetch(`${apiBase()}/api/graph`));
}

export async function health(): Promise<{ ok: boolean }> {
  return parse<{ ok: boolean }>(await fetch(`${apiBase()}/api/health`));
}
