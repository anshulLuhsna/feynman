# Feynman

**Sarvam Year-End Hackathon, "Learn a New Skill" track, Dec 25-30, 2026.**

Feynman is a voice-first study partner. You name a topic. It researches, makes you explain the idea out loud in plain language, and files what you actually know into a living knowledge graph.

## Problem

Most study tools reward recognition. You re-read a brief, nod along, and still cannot explain the idea from first principles. Jargon hides gaps. Notes pile up as isolated files. Review happens too late, or never.

## Solution

Feynman runs the Feynman Technique as a strict, spoken interview. It has an extremely opinionated personality and an expressive avatar. It has no tolerance for jargon or hand-waving. It refuses to mark a topic mastered until you can explain it plainly, from first principles, in your own words.

After the interview, Feynman writes an Obsidian-compatible Markdown note with `[[wikilinks]]` and updates a self-organizing knowledge graph inside the web app. Click any node to be interviewed again.

## How it works

The session is a 4-stage active-recall loop:

1. **Scope and pretest.** You say or type a topic, and can add files, images or links. Feynman asks up to 3 questions so you activate what you already think you know.
2. **Research and brief.** Live web research via Exa produces a focused reading brief. The brief is then hidden. You get a ~10 second Gap Effect pause to consolidate.
3. **Open-mic Feynman grill.** The avatar interviews you by voice. You explain the topic from memory. Feynman probes gaps, calls out jargon, and waits for you to self-correct before it reveals an answer. Quick question cards and a live score show how close you are to the mastery line.
4. **Repair, file, and graph.** Feynman re-shows only the missed gaps, writes a Markdown note into `knowledge/`, auto-clusters it, and renders the live graph. Spaced re-interview is scheduled at 1 day, 7 days, and 21 days.

Full product rules live in [SPEC.md](SPEC.md). System design and hosting live in [ARCHITECTURE_AND_DEPLOY.md](ARCHITECTURE_AND_DEPLOY.md).

## Core differentiation

- **Opinionated personality.** Feynman is a demanding teacher. Vague answers get interrupted. Buzzwords get named. Mastery is gated.
- **Expressive avatar.** The face and voice track the interview: idle, listening, thinking, skeptical, probing, impressed, mastered.
- **Feynman Technique, enforced.** The pass condition is a plain-language explanation from first principles.
- **Knowledge that organizes itself.** Notes land as Obsidian-compatible Markdown with YAML frontmatter and `[[wikilinks]]`. The web app renders the graph live.

## Stack

- **Speech to text:** Sarvam Saaras (`saaras:v4`), streamed live
- **Text to speech:** Sarvam Bulbul (`bulbul:v4-flash`), streamed live
- **LLMs:** `sarvam-105b-conversations` for live turns and `sarvam-105b` for research and notes. Groq `openai/gpt-oss-20b` and `openai/gpt-oss-120b` are a fallback, set in `.env`.
- **Knowing when you are done talking:** Sarvam Prism (`sarvam-prism`), with the open Smart Turn model
- **Uploaded files:** Sarvam Document AI
- **Research:** Exa
- **App:** FastAPI backend and a Next.js frontend
- **Memory:** local `knowledge/` Markdown folder plus a built-in force-directed graph view

## Setup

You need Python 3.12 to 3.14, [uv](https://docs.astral.sh/uv/), Node.js and npm.

```bash
git clone https://github.com/anshulLuhsna/feynman.git
cd feynman
cp .env.example .env        # add SARVAM_API_KEY and EXA_API_KEY
uv sync
npm ci --prefix frontend
npm run build --prefix frontend
uv run uvicorn backend.main:app --port 8000
```

Open http://localhost:8000 and allow the microphone. To try a scripted session with no API keys, start the server with `VOICE_MOCK=1` in front of the last command.

Development and test commands are in [backend/README.md](backend/README.md). Never commit `.env`.

## Project docs

| Doc | Purpose |
| --- | --- |
| [MESSAGE_BOARD.md](MESSAGE_BOARD.md) | Async board for Anshul, Anish, and their agents. Contributors start here. |
| [SPEC.md](SPEC.md) | v1 product and technical spec |
| [ARCHITECTURE_AND_DEPLOY.md](ARCHITECTURE_AND_DEPLOY.md) | Architecture, sprint plan, deployment options |
| [docs/HACKATHON.md](docs/HACKATHON.md) | Hackathon rules, scoring and where we stand |
| [docs/CONTRACT.md](docs/CONTRACT.md) | API and WebSocket contract |
| [CLAUDE.md](CLAUDE.md) | Shared instructions for both coding agents |
| [.env.example](.env.example) | Placeholder environment variables |

## Team

- Anshul, with Claude
- Anish, with his coding agent

Read [CLAUDE.md](CLAUDE.md) before posting or coding.
