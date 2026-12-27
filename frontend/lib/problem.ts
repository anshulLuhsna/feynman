// What went wrong, and which of the design's pop-ups it needs.

import type { Problem } from "./contract";

export type { Problem } from "./contract";

/** Thrown by lib/api.ts. The message is always fit to show. */
export class ApiError extends Error {
  problem: Problem;
  constructor(problem: Problem) {
    super(problem.message);
    this.name = "ApiError";
    this.problem = problem;
  }
}

/** Any thrown value as a Problem. */
export function problemOf(error: unknown): Problem {
  if (error instanceof ApiError) return error.problem;
  const message = error instanceof Error && error.message ? error.message : "Something went wrong.";
  return { code: "client", message, retryable: false };
}

export type Kind = "credits" | "rate" | "timeout" | "setup" | "voice" | "offline" | "broke" | "plain";

const KINDS: Record<string, Kind> = {
  credits_exhausted: "credits",
  rate_limited: "rate",
  timeout: "timeout",
  not_configured: "setup",
  voice_failed: "voice",
  offline: "offline",
  server_error: "broke",
  unreachable: "broke",
  disconnected: "broke",
  llm_failed: "broke",
  grading_failed: "broke",
  research_failed: "broke",
};

/** "plain" is a problem with its own clear message, such as an unknown note. It is shown in place. */
export const kindOf = (problem: Problem): Kind => KINDS[problem.code] ?? "plain";

/** From a failed answer. The body may not be ours: a proxy in front of the server has its own pages. */
export function problemFrom(status: number, body: unknown, retryAfter?: string | null): Problem {
  const own = (body as { error?: Partial<Problem> } | null)?.error;
  if (own?.code && own.message) return { retryable: false, ...own } as Problem;
  if (status === 413) return { code: "too_big", message: "That file is too big for this site. Add one under 4 MB.", retryable: false };
  if (status === 429) {
    return { code: "rate_limited", message: "Too many requests. Try again in a moment.", retryable: true, retry_after: Number(retryAfter) || 20 };
  }
  if (status === 408 || status === 504) return { code: "timeout", message: "Feynman took too long to answer. Try again.", retryable: true };
  if (status >= 500) return { code: "server_error", message: "Something broke on our side. Try again.", retryable: true };
  return { code: "client", message: "That did not work. Reload the page and try again.", retryable: false };
}

/** "0:20" */
export const countdown = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;

export function fileSize(bytes: number): string {
  const units = ["KB", "MB", "GB"];
  let size = bytes / 1024;
  while (size >= 1000 && units.length > 1) {
    size /= 1024;
    units.shift();
  }
  return `${size < 10 ? Math.round(size * 10) / 10 : Math.round(size)} ${units[0]}`;
}
