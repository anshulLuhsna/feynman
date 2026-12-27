"use client";

import { useEffect } from "react";
import { Logo, Page } from "@/components/ui";
import { Choice, DialogCard } from "@/components/ui/Trouble";

/** A page that crashed. */
export default function Crash({ error, reset }: { error: Error; reset: () => void }) {
  useEffect(() => console.error(error), [error]);
  return (
    <Page>
      <main className="flex flex-1 flex-col items-center justify-center gap-8 px-6 py-10">
        <Logo size={40} />
        <div role="alert" className="flex w-full justify-center">
          <DialogCard
            tone="red" icon="server" title="Something broke on our side"
            text="It isn’t anything you did. Your session and everything you’ve said so far are saved, so you can pick up right where you stopped."
            actions={<>
              <Choice big onClick={() => window.location.assign("/")}>Go home</Choice>
              <Choice big look="primary" icon="refresh" onClick={reset}>Try again</Choice>
            </>}
          />
        </div>
      </main>
    </Page>
  );
}
