"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { createSession, type NewSession } from "./api";
import { forSession, loadSettings } from "./settings";

/** Start a session from a note, or from a topic that has no note yet. */
export function useReview() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const begin = async (body: NewSession) => {
    setBusy(true);
    setError("");
    try {
      const session = await createSession({ ...body, settings: forSession(loadSettings()) });
      router.push(`/session/?id=${session.id}`);
    } catch (problem) {
      setError((problem as Error).message);
      setBusy(false);
    }
  };
  return { begin, busy, error };
}
