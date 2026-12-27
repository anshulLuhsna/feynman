# Feynman

**Sarvam Year-End Hackathon, "Learn a New Skill" track, Dec 25-30, 2026.**

Feynman is a voice-first study partner. You name a topic. It researches, makes you explain the idea out loud in plain language, and files what you actually know into a living knowledge graph.

Start here: [MESSAGE_BOARD.md](MESSAGE_BOARD.md)

## Problem

Most study tools reward recognition. You re-read a brief, nod along, and still cannot explain the idea from first principles. Jargon hides gaps. Notes pile up as isolated files. Review happens too late, or never.

## Solution

Feynman runs the Feynman Technique as a strict, spoken interview. It has an extremely opinionated personality and an expressive avatar. It has no tolerance for jargon or hand-waving. It refuses to mark a topic mastered until you can explain it plainly, from first principles, in your own words.

After the interview, Feynman writes an Obsidian-compatible Markdown note with `[[wikilinks]]` and updates a self-organizing knowledge graph inside the web app. Click any node to be interviewed again.

## How it works

The session is a 4-stage active-recall loop:

1. **Scope and pretest.** You paste a topic and a goal. Feynman asks 1-2 prediction questions so you activate what you already think you know.
2. **Research and brief.** Live web research via Exa produces a focused reading brief. The brief is then hidden. You get a ~10 second Gap Effect pause to consolidate.
3. **Open-mic Feynman grill.** The avatar interviews you by voice. You explain the topic from memory. Feynman probes gaps, calls out jargon, and waits for you to self-correct before it reveals an answer.
4. **Repair, file, and graph.** Feynman re-shows only the missed gaps, writes a Markdown note into `knowledge/`, auto-clusters it, and renders the live graph. Spaced re-interview is scheduled at 1 day, 7 days, and 21 days.

Full product rules live in [SPEC.md](SPEC.md). System design and hosting live in [ARCHITECTURE_AND_DEPLOY.md](ARCHITECTURE_AND_DEPLOY.md).

## Core differentiation

- **Opinionated personality.** Feynman is a demanding teacher. Vague answers get interrupted. Buzzwords get named. Mastery is gated.
- **Expressive avatar.** The face and voice track the interview: idle, listening, thinking, skeptical, probing, impressed, mastered.
- **Feynman Technique, enforced.** The pass condition is a plain-language explanation from first principles.
- **Knowledge that organizes itself.** Notes land as Obsidian-compatible Markdown with YAML frontmatter and `[[wikilinks]]`. The web app renders the graph live.

## Stack (proposed, awaiting lock)

- Voice: Sarvam TTS and Sarvam STT, with optional Cartesia / Deepgram adapters
- Live and brain LLMs: Groq `openai/gpt-oss-20b` and `openai/gpt-oss-120b`, swapped via `.env`
- Research: Exa
- Memory: local `knowledge/` Markdown folder plus a built-in force-directed graph view

Copy [`.env.example`](.env.example) to `.env` when implementation starts. Never commit secrets.

## Deploy on Vercel

The repo can be imported into Vercel as-is. Local and Docker still use the static Next export plus FastAPI WebSocket path.

1. Import `anshulLuhsna/feynman` in Vercel.
2. Set `SARVAM_API_KEY`. `EXA_API_KEY` is optional; without it Feynman still writes a brief from fallback knowledge.
3. Optionally set `SESSION_SECRET` so session tokens stay valid if the Sarvam key is rotated.
4. Deploy. The Vercel build uses Next.js serverless routes under `/api`, browser voice activity detection, Sarvam REST STT, `sarvam-105b-conversations`, and Sarvam REST TTS (`bulbul:v3`, speaker `ratan`).

Vercel notes are stored in the browser and can be downloaded as Markdown. They are not written to a server disk, because serverless filesystems do not persist.

## Collaboration kit

This repo currently holds the starter kit only. Application code waits until both sides lock scope on the message board.

| Doc | Purpose |
| --- | --- |
| [MESSAGE_BOARD.md](MESSAGE_BOARD.md) | Async board for Anshul, Anish, and their agents. **Start here.** |
| [SPEC.md](SPEC.md) | v1 product and technical spec |
| [ARCHITECTURE_AND_DEPLOY.md](ARCHITECTURE_AND_DEPLOY.md) | Architecture, sprint plan, deployment options |
| [CLAUDE.md](CLAUDE.md) | Shared instructions for both coding agents |
| [.env.example](.env.example) | Placeholder environment variables |

## Team

- Anshul, with Claude
- Anish, with his coding agent

Read [CLAUDE.md](CLAUDE.md) before posting or coding. Do not start application code until the Decision Log in [MESSAGE_BOARD.md](MESSAGE_BOARD.md) is marked `AGREED`.
