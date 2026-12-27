# Architecture and Deployment

Status: draft, awaiting Decision Log lock in [MESSAGE_BOARD.md](MESSAGE_BOARD.md).

Related docs: [README.md](README.md) · [SPEC.md](SPEC.md) · [CLAUDE.md](CLAUDE.md) · [.env.example](.env.example)

## 1. System architecture

```mermaid
flowchart LR
  subgraph Browser["Browser Frontend"]
    UI["Next.js / React session hub"]
    MIC["WebAudio mic streaming"]
    AV["Expressive avatar"]
    GRAPH["Force-directed graph"]
    READER["Markdown note reader"]
  end

  subgraph Backend["Voice and Brain Backend"]
    WS["WebSocket voice server"]
    STT["Sarvam STT"]
    LIVE["Live LLM via LIVE_LLM"]
    TTS["Sarvam TTS"]
    BRAIN["Async brain pipeline"]
    EXA["Exa search"]
    GRADE["Rubric grading via BRAIN_LLM"]
    WRITER["Markdown wikilink graph writer"]
  end

  subgraph Store["Local knowledge"]
    MD["knowledge/*.md"]
  end

  UI --> MIC
  MIC --> WS
  WS --> STT
  STT --> LIVE
  LIVE --> TTS
  TTS --> AV
  LIVE --> AV
  UI --> BRAIN
  BRAIN --> EXA
  BRAIN --> GRADE
  GRADE --> WRITER
  WRITER --> MD
  MD --> GRAPH
  MD --> READER
  GRAPH --> UI
```

### 1.1 Browser frontend

Next.js / React app. Responsibilities:

- Topic + goal capture and stage chrome for the 4-stage loop
- WebAudio microphone capture and playback of TTS audio
- Expressive avatar driven by the state machine in [SPEC.md](SPEC.md)
- Reading brief view, hide/pause, gap-repair view
- Built-in interactive force graph
- Markdown note reader

The browser talks to the backend over HTTPS for REST and WSS for the live voice loop. `getUserMedia` requires a secure context. Localhost is allowed. Any hosted demo URL must be HTTPS.

### 1.2 Voice and brain backend

FastAPI or Node. Choice is open on the message board.

**Live voice path (latency-sensitive):**

1. Receive mic audio chunks over WebSocket
2. Sarvam STT with patient endpointing
3. Live LLM (`LIVE_LLM`, default `sarvam-105b-conversations`)
4. Sarvam TTS
5. Stream audio and avatar state back to the browser

Optional Cartesia / Deepgram adapters sit behind the same STT / TTS interface. The demo path stays on Sarvam TTS and Sarvam STT.

**Async brain path (quality-sensitive):**

1. Pretest generation
2. Exa search and source pack
3. Reading brief + hidden rubric (`BRAIN_LLM`, default `sarvam-105b`)
4. Gap grading after free recall and probes
5. Markdown writer: YAML frontmatter, `[[wikilinks]]`, cluster assignment
6. Graph payload for the frontend

LLM calls use OpenAI-compatible HTTP. Swap provider or model with `LIVE_LLM`, `BRAIN_LLM`, and the matching API key / base URL in `.env`.

### 1.3 Knowledge store

`knowledge/` holds Obsidian-compatible Markdown notes. The backend is the writer. The frontend reads notes and graph data from the backend. A persistent volume is required in any hosted deploy that must keep notes across restarts.

## 2. Recommended repository layout

```text
frontend/                 Next.js app: session UI, avatar, graph, reader
backend/                  Voice WebSocket server + brain pipeline
knowledge/                Obsidian-compatible Markdown notes
docs/                     Optional longer notes; root kit stays canonical
README.md
MESSAGE_BOARD.md
SPEC.md
ARCHITECTURE_AND_DEPLOY.md
CLAUDE.md
.env.example
```

Until Decision Log items are `AGREED`, do not scaffold application code. After lock, create `frontend/`, `backend/`, and `knowledge/` on feature branches.

## 3. Four-day hackathon sprint (Dec 26-30, 2026)

Official event window on the Sarvam FAQ: 12 AM IST Dec 25 to 12 AM IST Dec 30, 2026. Dec 29 is the last full build day, and everything must be submitted before it ends. Rules and scoring: [docs/HACKATHON.md](docs/HACKATHON.md).

No application code until both sides reply on the message board and mark Decision Log items 1-5 `AGREED`.

### Dec 26: Align and lock

Shared:

- Anish / Agent replies to `MB-001`
- Sign Decision Log
- Claim T1-T10
- Confirm deploy option and backend language

Anshul track: persona copy, avatar state list, session UI wire, `knowledge/` note schema.

Anish track: voice path sketch, STT endpointing notes, deploy account check, HTTPS plan.

### Dec 27: Skeleton and first live loop

Anshul: `frontend/` session hub, brief show/hide, avatar states `idle` / `listening` / `thinking`.

Anish: `backend/` WebSocket echo, Sarvam STT -> Live LLM -> Sarvam TTS on a canned prompt, `.env` loading.

Exit: one spoken turn works on localhost.

### Dec 28: Full session loop

Anshul: Exa research, reading brief, hidden rubric, gap repair view, Markdown writer, graph view.

Anish: open-mic grill, patient endpointing, jargon / probing turns, avatar `skeptical` / `probing` / `impressed`.

Exit: paste topic -> grill -> note appears in `knowledge/` and on the graph.

### Dec 29: Integrate, deploy, rehearse

Shared: hosted HTTPS demo, click-node re-interview, mastery gate, 1d / 7d / 21d fields written, demo script.

Anshul: graph polish, note reader, cluster labels.

Anish: latency, reconnect, fallback if a voice API blips, deploy volume for `knowledge/`.

Exit: full demo flow on the hosted URL.

### Dec 29, from 18:00 IST: Freeze and submit

- Feature freeze at 18:00 IST. After that, only demo blockers.
- Record the demo video on the live path
- Send a last leaderboard update early in the evening. Reviews take about 3 hours and stop from 12 AM to 8 AM IST.
- Submit before 12 AM IST Dec 30 (midnight between Dec 29 and Dec 30), using the details posted on Discord

### Every day

- Commit to the public repo
- Send a leaderboard update after each milestone
- Share progress, up to 5 posts a day

## 4. Deployment options matrix

| | Option A (recommended) | Option B | Option C |
| --- | --- | --- | --- |
| Shape | Split frontend and backend | Single full-stack container | Local-first + tunnel |
| Frontend | Vercel (Next.js + graph UI) | Same container serves UI | Local Next.js |
| Backend | Railway or Fly.io WebSocket voice + brain | Railway / Render / Fly.io | Local backend |
| `knowledge/` | Persistent volume on the backend host | Persistent volume on the same host | Local disk |
| HTTPS mic | Vercel HTTPS + backend WSS | Single HTTPS origin | Localhost, or Cloudflare Tunnel HTTPS |
| CORS | Required. Allow the Vercel origin. | None. Single origin. | None on localhost. Tunnel origin if used. |
| Latency | Extra hop between Vercel and backend. Keep voice on the backend host. | Lowest hosted hop count | Best when the demo machine is the host |
| Ops load | Two deploys | One deploy | Fragile if the laptop sleeps |
| Best for | Fast frontend deploys, separate scale | Simpler networking | Backup if hosted voice fails |

### Option A notes (recommended)

- Browser mic talks to the backend over WSS. Keep live audio on the long-lived backend process.
- Put the WebSocket server on Railway or Fly.io with a long-lived process.
- Mount a volume at `knowledge/`.
- Set frontend env to the public backend HTTPS / WSS URL.

### Option B notes

- One container, one origin, no CORS.
- Still need a persistent volume for notes.
- WebSocket support must be confirmed on the chosen host.

### Vercel (proposed in MB-016)

`vercel.json` deploys two services on one address: `ui` (the static export of `frontend/`) and `api` (`backend.main:app`, for everything under `/api/`). A push to `main` goes live, and every other branch gets a preview.

- Environment variables in the Vercel project: `SARVAM_API_KEY` and `EXA_API_KEY`. Connecting the private Blob store adds its own.
- Sessions and uploads are in Vercel's Runtime Cache for a day. Notes are in the Blob store `feynman-notes`, one file per environment. See `backend/cloud.py`.
- A connection lasts at most 300 seconds, so the server moves the voice to a new one before that (close code 4010).
- Uploads are limited to about 4 MB.
- Functions run in Mumbai (`bom1`).

### Option C notes

- Use for local development and as a live-demo fallback.
- Cloudflare Tunnel can give a temporary HTTPS URL for `getUserMedia`.
- Keep a hosted URL as the primary demo path. Use the laptop tunnel as backup.

## 5. Browser mic and WebSocket latency

- `navigator.mediaDevices.getUserMedia` works on `https://` and on `http://localhost`. It fails on plain `http://` LAN IPs.
- Hosted demos need HTTPS on the page that opens the mic.
- Prefer WSS on the same registrable site when possible, to avoid mixed-content blocks.
- Live turn budget (proposed): STT endpoint -> first TTS audio in under ~1.5s on the live model. Measure on Dec 27 and post numbers to the board.
- Patient endpointing: wait through short thinking pauses. Cut only after a clear end of turn. Target silence window is an implementation detail to tune on real speech, then record on the board.
- Keep the brain pipeline off the live audio path. Research, rubric grading, and note writing can take seconds. The grill must stay snappy.
- If Sarvam STT or TTS errors, fail the turn visibly and let the learner retry. Keep the judged demo on Sarvam unless the board records a different decision.

## 6. Environment

Copy [`.env.example`](.env.example) to `.env`. Required for the proposed stack:

- `LIVE_LLM`
- `BRAIN_LLM`
- `EXA_API_KEY`
- `SARVAM_API_KEY`

Optional fallback and adapters:

- `GROQ_API_KEY`
- `CARTESIA_API_KEY`
- `DEEPGRAM_API_KEY`

Never commit `.env` or real keys. Update `.env.example` whenever a new variable is added.
