export function apiError(status: number, code: string, message: string, retryable = false): Response {
  return Response.json({ error: { code, message, retryable } }, { status });
}

export function fromUnknown(error: unknown): Response {
  const err = error as { status?: number; code?: string; message?: string; retryable?: boolean };
  if (err?.status && err?.code) {
    return apiError(err.status, err.code, err.message || "Request failed", Boolean(err.retryable));
  }
  console.error(error);
  return apiError(500, "server_error", "Something went wrong. Try again.", true);
}

export async function readJson<T>(request: Request): Promise<T> {
  try {
    return (await request.json()) as T;
  } catch {
    return {} as T;
  }
}
