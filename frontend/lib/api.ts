import type { Folder, GraphPayload, Material, Note, Session, SessionSettings, Voice } from "./contract";

/** `next dev` runs on port 3000 and talks to the backend on 8000. Otherwise both share one origin. */
export function apiBase(): string {
  return typeof window !== "undefined" && window.location.port === "3000" ? "http://localhost:8000" : "";
}

async function check(response: Response): Promise<Response> {
  if (response.ok) return response;
  const data = await response.json().catch(() => null);
  if (response.status === 413 && !data?.error) throw new Error("That file is too big for this site. Add one under 4 MB.");
  throw new Error(data?.error?.message || `Request failed (${response.status})`);
}

async function call<T>(path: string, method = "GET", body?: object): Promise<T> {
  const form = body instanceof FormData;
  const response = await fetch(`${apiBase()}/api${path}`, {
    method,
    headers: body && !form ? { "Content-Type": "application/json" } : undefined,
    body: form ? body : body && JSON.stringify(body),
  });
  return (await check(response)).json();
}

const at = (id: string) => `/sessions/${encodeURIComponent(id)}`;

export type NewSession = {
  topic?: string;
  goal?: string;
  note_slug?: string;
  mode?: "talk" | "test";
  material_ids?: string[];
  settings?: SessionSettings;
};

export const createSession = (body: NewSession) => call<Session>("/sessions", "POST", body);
export const getSession = (id: string) => call<Session>(at(id));
export const hideBrief = (id: string) => call<Session>(`${at(id)}/hide`, "POST");
export const skipGap = (id: string) => call<Session>(`${at(id)}/skip-gap`, "POST");
export const fileSession = (id: string) => call<Session>(`${at(id)}/file`, "POST");
export const saveDoc = (id: string) => call<Session>(`${at(id)}/save-doc`, "POST");
export const getNote = (slug: string) => call<Note>(`/notes/${encodeURIComponent(slug)}`);
export const getGraph = () => call<GraphPayload>("/graph");
export const getFolder = () => call<Folder>("/knowledge");
export const setFolder = (path: string) => call<Folder>("/knowledge", "PUT", { path });
export const addLink = (url: string) => call<Material>("/links", "POST", { url });
export const exportUrl = () => `${apiBase()}/api/knowledge.zip`;

export function addFile(file: File): Promise<Material> {
  const body = new FormData();
  body.append("file", file);
  return call<Material>("/materials", "POST", body);
}

export async function getSpeech(text: string, voice: Voice, signal?: AbortSignal): Promise<Blob> {
  const response = await fetch(`${apiBase()}/api/speech`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text, voice }),
    signal,
  });
  return (await check(response)).blob();
}
