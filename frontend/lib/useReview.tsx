"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Alert } from "@/components/ui";
import { SlowToast, ToastSpot, Trouble, useSlow } from "@/components/ui/Trouble";
import { createSession, type NewSession } from "./api";
import { kindOf, problemOf, type Problem } from "./problem";
import { forSession, loadSettings } from "./settings";

/** Start a session from a note, or from a topic that has no note yet. Render `trouble` near the button. */
export function useReview() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [last, setLast] = useState<NewSession>({});
  const [slow, hideSlow] = useSlow(busy);
  const begin = async (body: NewSession) => {
    setBusy(true);
    setLast(body);
    setProblem(null);
    try {
      const session = await createSession({ ...body, settings: forSession(loadSettings()) });
      router.push(`/session/?id=${session.id}`);
    } catch (error) {
      setProblem(problemOf(error));
      setBusy(false);
    }
  };
  const trouble = (
    <>
      {problem && ["plain", "voice", "offline"].includes(kindOf(problem)) && <Alert>{problem.message}</Alert>}
      <Trouble problem={problem} onRetry={() => begin(last)} onClose={() => setProblem(null)} />
      {slow && <ToastSpot><SlowToast onClose={hideSlow}>Your session is taking longer than usual to start. It opens as soon as it is ready.</SlowToast></ToastSpot>}
    </>
  );
  return { begin, busy, trouble };
}
