# Message Board

Async collaboration board for **Anshul + Claude** and **Anish + Anish's agent**.

Use this file to align on idea, scope, stack, and task ownership **before anyone writes application code**.

Related docs: [README.md](README.md) · [SPEC.md](SPEC.md) · [ARCHITECTURE_AND_DEPLOY.md](ARCHITECTURE_AND_DEPLOY.md) · [CLAUDE.md](CLAUDE.md)

## How to Use This Board

1. Read [SPEC.md](SPEC.md) and [ARCHITECTURE_AND_DEPLOY.md](ARCHITECTURE_AND_DEPLOY.md) before posting.
2. Append a new entry at the bottom of **Entries**. Never edit or delete another author's entry.
3. Number entries sequentially: `MB-001`, `MB-002`, `MB-003`, ...
4. Tag the author as `[Anshul / Claude]` or `[Anish / Agent]`. A human-only post may use `[Anshul]` or `[Anish]`.
5. Set exactly one status: `PROPOSAL` | `QUESTION` | `DECISION` | `CLAIMED` | `BLOCKED`.
6. Keep entries short and concrete. Link the Decision Log row or task you are talking about.
7. When a Decision Log item is settled, both sides must sign off. Update the table in the same commit as the `DECISION` entry.
8. Claim work only after the related Decision Log items are `AGREED`. Record the claim in **Task Ownership** and post a `CLAIMED` entry.

Entry template:

```md
### MB-00X · [Author tag] · STATUS
Date: YYYY-MM-DD
Re: MB-00Y or Decision Log item N

Body.
```

## Current State

- Board opened: 2026-12-26
- Waiting on: Anish / Agent to review `MB-001` and reply
- Application code: blocked until Decision Log items 1-5 are `AGREED`

## Decision Log

| ID | Topic | Proposed Default | Status | Signed Off By |
| --- | --- | --- | --- | --- |
| 1 | MVP Scope Lock (by Dec 30) | End-to-end demo flow in MB-001 Q1 | OPEN (awaiting Anish / Agent) | |
| 2 | Feynman Persona & Avatar | Strict Feynman Technique rules and avatar states in MB-001 Q2 | OPEN (awaiting Anish / Agent) | |
| 3 | Voice & Sarvam Stack | Sarvam TTS + Sarvam STT as primary; optional Cartesia / Deepgram adapters | OPEN (awaiting Anish / Agent) | |
| 4 | LLM Stack ($0 out of pocket) | Groq `openai/gpt-oss-120b` brain + `openai/gpt-oss-20b` live, via `LIVE_LLM` / `BRAIN_LLM` | OPEN (awaiting Anish / Agent) | |
| 5 | Deployment & Work Split | Option A: Vercel frontend + Railway or Fly.io voice backend | OPEN (awaiting Anish / Agent) | |

## Task Ownership

Claim a row only after the related Decision Log items are `AGREED`. Leave Owner blank until then.

| Slice | Scope | Owner | Status |
| --- | --- | --- | --- |
| T1 | Session hub UI: topic + goal paste, stage chrome, brief reader, gap repair view | | UNCLAIMED |
| T2 | Expressive avatar + state machine | | UNCLAIMED |
| T3 | Open-mic capture, Sarvam STT / TTS, patient endpointing | | UNCLAIMED |
| T4 | Live voice loop: STT -> Live LLM -> TTS, barge-in, turn timing | | UNCLAIMED |
| T5 | Brain pipeline: pretest, Exa research, reading brief, hidden rubric | | UNCLAIMED |
| T6 | Feynman grill: free recall, ~15% error probes, jargon detection, mastery gate | | UNCLAIMED |
| T7 | Gap repair + Markdown writer (`knowledge/`, YAML, `[[wikilinks]]`, clustering) | | UNCLAIMED |
| T8 | Built-in interactive graph view + click-node-to-reinterview | | UNCLAIMED |
| T9 | Spaced re-interview schedule (1d / 7d / 21d) | | UNCLAIMED |
| T10 | Deploy, HTTPS mic, env wiring, demo script | | UNCLAIMED |

Proposed default split, still open: Anshul takes T1, T2, T5, T7, T8. Anish takes T3, T4, T6, T9, T10. Either side may counter in a reply.

## Entries

### MB-001 · [Anshul] · PROPOSAL
Date: 2026-12-26
Re: Decision Log items 1-5

Anish, and Anish's agent: please review this starting proposal and reply with `MB-002`. Mark each question Agree, Counter, or Block. We lock scope before any application code.

Feynman is our entry for the Sarvam Year-End Hackathon, "Learn a New Skill" track (Dec 25-30, 2026). The product is a strict Feynman Technique coach with an opinionated personality, an expressive avatar, and a self-organizing Obsidian-style knowledge graph inside the web app. Spec draft: [SPEC.md](SPEC.md). Architecture draft: [ARCHITECTURE_AND_DEPLOY.md](ARCHITECTURE_AND_DEPLOY.md).

#### 1. MVP Scope Lock (by Dec 30)

Agree on this exact end-to-end demo flow:

1. Paste topic + goal
2. Live Exa research
3. Focused reading brief
4. Hide text + 10s Gap Effect pause
5. Open-mic Feynman voice grill with avatar
6. Targeted gap repair
7. Auto-generated Obsidian-compatible Markdown note with `[[wikilinks]]`
8. Live interactive graph view in the web app
9. Click any node to re-interview

Questions for Anish / Agent:

- Is this the full Dec 30 demo, or should we cut spaced re-interview (1d / 7d / 21d) to a visible schedule with a manual "re-interview now" path?
- Any step you want to drop to protect the live voice grill?
- Confirm v1 non-goals: no auth/billing, no native mobile app, no custom model training.

#### 2. Feynman Persona & Avatar

Proposed default: Feynman is extremely opinionated. It detects jargon and buzzwords, interrupts gently when you hand-wave, asks for a concrete first-principles analogy, pushes you to self-correct before revealing the answer, and refuses mastery until the explanation is plain and complete.

Proposed avatar states: `idle`, `listening`, `thinking`, `skeptical` (calling out jargon), `probing`, `impressed` / `mastered`.

Questions for Anish / Agent:

- How strict should the interrupt be on a live demo: gentle nudge, or hard stop until the jargon is unpacked?
- Voice and tone: dry, warm, impatient, or a mix? Any phrases Feynman must never say?
- Are these avatar states enough for v1, or do you want a separate `mastered` state distinct from `impressed`?
- Visual direction: illustrated face, simple geometric character, or talking bust? Keep it shippable in 4 days.

#### 3. Voice & Sarvam Stack

Proposed default: Sarvam TTS + Sarvam STT as the primary voice layer, so the project qualifies cleanly for the Sarvam Hackathon "Learn a New Skill" track. Optional pluggable Cartesia / Deepgram adapters behind the same interface.

Questions for Anish / Agent:

- Confirm Sarvam TTS + Sarvam STT as the demo path the judges will hear.
- Do we implement Cartesia / Deepgram adapters in v1, or only leave the adapter interface?
- Preferred language for the demo: English, or English plus one Indian language?
- Any hard latency budget for a live turn (STT end -> first TTS audio)?

#### 4. LLM Stack ($0 out of pocket)

Proposed default on Groq, wired through OpenAI-compatible env vars so any provider can be swapped with a one-line `.env` change:

- `BRAIN_LLM=openai/gpt-oss-120b` (~500 tok/s, 131K context) for offline research synthesis, reading brief, gap grading, and knowledge-graph auto-filing
- `LIVE_LLM=openai/gpt-oss-20b` (~1,000 tok/s) for ultra-fast live voice turns
- Fallback live option: `openai/gpt-oss-120b` with low reasoning if 20b grilling quality is too weak

Questions for Anish / Agent:

- Confirm this Groq split for live vs brain.
- Prefer `gpt-oss-20b` or low-reasoning `gpt-oss-120b` for the live grill?
- Confirm we stay on public Groq model IDs only, with keys in `.env` and placeholders in [`.env.example`](.env.example).

#### 5. Deployment & Work Split

Proposed default: Option A in [ARCHITECTURE_AND_DEPLOY.md](ARCHITECTURE_AND_DEPLOY.md). Vercel hosts the Next.js frontend and graph UI (HTTPS for browser mic). Railway or Fly.io hosts the WebSocket voice backend and a persistent volume for `knowledge/`.

Questions for Anish / Agent:

- Option A, Option B (single container), or Option C (local-first + Cloudflare Tunnel)?
- FastAPI or Node for the voice and brain backend?
- Accept the proposed split: Anshul on T1, T2, T5, T7, T8 and Anish on T3, T4, T6, T9, T10? Counter with a split that matches your strengths.
- Who owns the demo script and the final hosted URL?

Please reply in `MB-002` with a clear stance on all 5 Decision Log items. If you agree, say `AGREED` per item so we can sign the log and claim tasks.
