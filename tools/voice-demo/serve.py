#!/usr/bin/env python3
"""Test page for frontend/lib/voice, on the real backend.

Run: uv run python tools/voice-demo/serve.py [--port 4243]

By default Feynman plays your own recording back, so you can check the
microphone and playback. --mock plays the scripted session instead.
--sarvam uses real speech and the real grill, on the built-in HTTPS topic. It needs
SARVAM_API_KEY in .env and spends credits.
"""
import argparse
import array
import asyncio
import os
import subprocess
import sys
from pathlib import Path

ECHO_HELP = ("Press Start and allow the microphone. After the tone, speak for up to 5 seconds. "
             "You should then hear yourself.")
HERE = Path(__file__).resolve().parent
REPO = HERE.parents[1]
sys.path.insert(0, str(REPO))
os.environ["VOICE_MOCK"] = "0" if "--sarvam" in sys.argv else "1"

import uvicorn  # noqa: E402
from fastapi.responses import HTMLResponse, Response  # noqa: E402

from backend import main  # noqa: E402
from backend.voice.mock import MockSpeech  # noqa: E402
from backend.voice.turns import Heard  # noqa: E402


def to_24k(pcm: bytes) -> bytes:
    """16 kHz to 24 kHz by linear interpolation. Good enough for a mic check."""
    a = array.array("h", pcm)
    out = array.array("h")
    for i in range(len(a) * 3 // 2 - 2):
        at = i * 2 / 3
        j = int(at)
        out.append(int(a[j] + (a[j + 1] - a[j]) * (at - j)))
    return out.tobytes()


class EchoSpeech(MockSpeech):
    """Records for up to 5 seconds, then plays the recording back as the next turn."""

    recording = b""

    async def speak(self, text):
        if not self.recording:
            async for chunk in super().speak("Go ahead"):
                yield chunk
            return
        pcm, self.recording = to_24k(self.recording), b""
        for i in range(0, len(pcm), 9601):  # an odd size, to test split samples
            yield pcm[i:i + 9601]

    async def listen(self, phase, audio, done):
        frames = []
        while len(frames) < 50 and not done.is_set():
            try:
                frames.append(await asyncio.wait_for(audio.get(), 0.25))
            except asyncio.TimeoutError:
                continue
            yield Heard("words", f"Recording: {len(frames) / 10:.1f}s")
        self.recording = b"".join(frames)
        yield Heard("end", f"Recorded {len(frames) / 10:.1f}s. Playing it back next.")


@main.app.get("/", include_in_schema=False)
def page():
    html = (HERE / "index.html").read_text()
    if "--sarvam" in sys.argv:
        html = html.replace(ECHO_HELP, "Press Start and allow the microphone. Feynman asks a question, and you answer out "
                            "loud. The topic is how HTTPS keeps a login safe.")
    return HTMLResponse(html)


@main.app.get("/voice.js", include_in_schema=False)
def script():
    # Node removes the types, so the page runs the same file the UI will import.
    code = "process.stdout.write(require('module').stripTypeScriptTypes(require('fs').readFileSync(process.argv[1],'utf8')))"
    js = subprocess.run(["node", "--no-warnings", "-e", code, str(REPO / "frontend/lib/voice/index.ts")],
                        capture_output=True, text=True, check=True).stdout
    return Response(js, media_type="text/javascript", headers={"Cache-Control": "no-store"})


# The built UI also answers at "/", so this page has to come first.
main.app.router.routes.sort(key=lambda route: getattr(route, "endpoint", None) not in (page, script))


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description="Voice client test page")
    ap.add_argument("--port", type=int, default=4243)
    ap.add_argument("--mock", action="store_true", help="play the scripted session")
    ap.add_argument("--sarvam", action="store_true", help="use real speech and the real grill")
    args = ap.parse_args()
    if args.sarvam:
        main.brain = main.stub_brain  # a fixed topic and rubric, and no notes written to disk
    if not (args.mock or args.sarvam):
        main.make_speech = EchoSpeech
    print(f"Voice test page: http://localhost:{args.port}  (Ctrl+C to stop)", flush=True)
    uvicorn.run(main.app, host="127.0.0.1", port=args.port, log_level="warning")
