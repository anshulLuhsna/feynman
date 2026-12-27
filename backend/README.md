# Backend

```bash
uv sync
VOICE_MOCK=1 uv run uvicorn backend.main:app --reload --port 8000   # scripted session, no API keys
uv run uvicorn backend.main:app --reload --port 8000                # real Sarvam speech, needs SARVAM_API_KEY in .env
uv run pytest && node --test tests/
```

- `contract.py`: shared types and session store. Matches [docs/CONTRACT.md](../docs/CONTRACT.md).
- `main.py`: REST, the voice WebSocket and the built UI from `frontend/out`.
- `cloud.py`: shares sessions, uploads and notes between servers on Vercel. It does nothing anywhere else.
- `voice/engine.py`: runs a session over the WebSocket. `voice/sarvam.py` is real speech and `voice/mock.py` is scripted speech. `voice/turns.py` decides when the learner has finished, with `voice/smart_turn/` (how it sounds, a local model) and `voice/prism.py` (what it says, with Sarvam Prism).
- `grill/`: what Feynman asks next, gap repair, grading and the mastery gate. `real.py` uses the models and `script.py` is for mock mode.
- `stub_brain.py`: canned research, notes and graph.

**Adding the brain:** create `backend/brain/__init__.py` with the four functions in `stub_brain.py`: `prepare`, `file_note`, `read_note` and `graph`. It is picked up automatically when `VOICE_MOCK` is off. In `prepare`, fill the pretest question first, because the learner is waiting for it.

With `next dev`, call `http://localhost:8000` directly. CORS allows `http://localhost:3000`.

`VOICE_MOCK_SPEED=5` runs the scripted session five times faster.
