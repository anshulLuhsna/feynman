import { ApiError, problemFrom, problemOf } from "./problem";
import type { Folder, GraphPayload, Material, Note, Session, SessionSettings, Voice } from "./contract";

/** `next dev` runs on port 3000 and talks to the backend on 8000. Otherwise both share one origin. */
export function apiBase(): string {
  return typeof window !== "undefined" && window.location.port === "3000" ? "http://localhost:8000" : "";
}

const PATIENCE = 45_000; // after this, say that it did not answer
const READING = 120_000; // scans are read page by page, and a note is written by a model

async function request(path: string, init: RequestInit = {}, patience = PATIENCE): Promise<Response> {
  const once = async () => {
    let response: Response;
    try {
      response = await fetch(`${apiBase()}/api${path}`, { ...init, signal: AbortSignal.timeout(patience) });
    } catch (error) {
      if ((error as Error).name === "TimeoutError") throw new ApiError(problemFrom(504, null));
      if (!navigator.onLine) throw new ApiError({ code: "offline", message: "You are offline. Try again when you are connected.", retryable: true });
      throw new ApiError({ code: "unreachable", message: "Feynman could not be reached. Try again.", retryable: true });
    }
    if (response.ok) return response;
    throw new ApiError(problemFrom(response.status, await response.json().catch(() => null), response.headers.get("retry-after")));
  };
  try {
    return await once();
  } catch (error) {
    // Reading is safe to repeat, so try once more before bothering anyone.
    if (init.method && init.method !== "GET" || !["server_error", "unreachable"].includes(problemOf(error).code)) throw error;
    await new Promise((resolve) => setTimeout(resolve, 600));
    return once();
  }
}

/** The body can also stop halfway, or not be ours. */
async function body<T>(read: Promise<T>): Promise<T> {
  try {
    return await read;
  } catch (error) {
    throw new ApiError((error as Error).name === "TimeoutError" ? problemFrom(504, null) : problemFrom(502, null));
  }
}

async function call<T>(path: string, method = "GET", data?: object, patience?: number): Promise<T> {
  const form = data instanceof FormData;
  const response = await request(path, {
    method,
    headers: data && !form ? { "Content-Type": "application/json" } : undefined,
    body: form ? data : data && JSON.stringify(data),
  }, patience);
  return body<T>(response.json());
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
/** Do the background work that failed once more. */
export const retrySession = (id: string) => call<Session>(`${at(id)}/retry`, "POST");
export const hideBrief = (id: string) => call<Session>(`${at(id)}/hide`, "POST");
export const skipGap = (id: string) => call<Session>(`${at(id)}/skip-gap`, "POST");
export const fileSession = (id: string) => call<Session>(`${at(id)}/file`, "POST", undefined, READING);
export const saveDoc = (id: string) => call<Session>(`${at(id)}/save-doc`, "POST");
export const getNote = (slug: string) => call<Note>(`/notes/${encodeURIComponent(slug)}`);
export const getGraph = () => call<GraphPayload>("/graph");
export const getFolder = () => call<Folder>("/knowledge");
export const setFolder = (path: string) => call<Folder>("/knowledge", "PUT", { path });
export const addLink = (url: string) => call<Material>("/links", "POST", { url });
export const getExport = async () => body((await request("/knowledge.zip")).blob());

export function addFile(file: File): Promise<Material> {
  const form = new FormData();
  form.append("file", file);
  return call<Material>("/materials", "POST", form, READING);
}

export async function getSpeech(text: string, voice: Voice): Promise<Blob> {
  const response = await request("/speech", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text, voice }),
  });
  return body(response.blob());
}
