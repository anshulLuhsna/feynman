# Voice client

Handles the microphone, playback, turn-taking and reconnecting. It has no dependencies and no React in it.

```ts
import { VoiceClient, MicError } from "@/lib/voice";

const voice = new VoiceClient({
  sessionId,
  baseUrl: process.env.NEXT_PUBLIC_API_URL, // "http://localhost:8000" with `next dev`, unset in production
  onEvent: (e) => { if (e.type === "avatar") setAvatar(e.state); },
  onSpeaking: setCanInterrupt,
  onLevel: setMicLevel,
  onStatus: setStatus,
});

// From a click handler:
try {
  await voice.open();
  voice.start("pretest");
} catch (e) {
  if (e instanceof MicError) showMessage(e.message);
}
```

| When | Call |
| --- | --- |
| `pretest`, `grill` or `repair` begins | `start("pretest")`, `start("recall")` or `start("repair")` |
| Button: I'm done | `done()` |
| Button: Tap to interrupt | `interrupt()` |
| Button: Retry, after an `error` with `retryable: true` | `retry()` |
| Button: Skip, in the pretest or a gap | `skip()` |
| Button: End the grill | `end()` |
| Leaving the page | `close()` |

- Keep one client for the whole session. The mic is muted between phases.
- `playback.done`, half-duplex and reconnecting are automatic.
- In React, call `close()` in the effect cleanup and make a new client on mount.
- All messages are typed in `types.ts`.

Try it without the UI: `uv run python tools/voice-demo/serve.py`, then open http://localhost:4243.
