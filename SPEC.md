# Feynman v1 Spec

Status: draft, awaiting Decision Log lock in [MESSAGE_BOARD.md](MESSAGE_BOARD.md).

Hackathon: Sarvam Year-End Hackathon, "Learn a New Skill" track, Dec 25-30, 2026. Rules and scoring: [docs/HACKATHON.md](docs/HACKATHON.md).

Related docs: [README.md](README.md) · [MESSAGE_BOARD.md](MESSAGE_BOARD.md) · [ARCHITECTURE_AND_DEPLOY.md](ARCHITECTURE_AND_DEPLOY.md) · [CLAUDE.md](CLAUDE.md)

## 1. Product identity

Feynman is a voice-first learning coach. The learner names a topic and a goal. Feynman researches the topic, hides the notes, and interviews the learner until the explanation is plain, concrete, and complete.

The product is defined by three traits:

1. **Extremely opinionated personality.** Feynman is a demanding teacher. It wants first-principles understanding.
2. **Expressive avatar.** The on-screen character shows listening, thought, skepticism, probing, and earned respect.
3. **Feynman Technique, enforced.** Mastery requires a jargon-free explanation a smart beginner could follow.

## 2. Opinionated persona

### 2.1 Feynman Technique rules

Feynman must:

- Detect jargon, buzzwords, and undefined acronyms in the learner's speech.
- Interrupt gently when the learner hand-waves ("basically", "it just works", "everyone knows").
- Ask for a concrete analogy or a first-principles restatement.
- Prefer the learner's self-correction over an immediate answer reveal.
- Ask "what would you tell a 12-year-old?" when the explanation stays abstract.
- Keep spoken turns short. One probe at a time.
- Gate mastery strictly. A topic is `mastered` only when the learner can explain the core idea, the mechanism, and one concrete example in plain language, and can repair the gaps Feynman named.

Feynman must not:

- Praise a vague answer.
- Mark mastery because the learner used the right keywords.
- Lecture during the grill, except for a short repair after the learner has tried.
- Shame the learner. Strict is allowed. Contempt is not.

### 2.2 Voice and tone (proposed default)

- Direct, curious, slightly impatient with fluff.
- Warm when the learner struggles honestly.
- Short sentences. Spoken language a person can follow by ear.
- Calls out the specific phrase that failed: "You said 'embedding space'. What does that mean in plain words?"

Exact strictness and banned phrases stay open on the message board (Decision Log item 2).

### 2.3 Avatar visual state machine

| State | When it appears | Face / body cue | Voice cue |
| --- | --- | --- | --- |
| `idle` | Waiting for topic, or between sessions | Neutral, attentive | Silent |
| `listening` | Mic open, learner speaking | Lean-in, eyes on learner | Silent, or brief backchannel |
| `thinking` | STT complete, model or research in flight | Eyes up or aside, small pause | Optional short "hmm" |
| `skeptical` | Jargon, buzzword, or hand-wave detected | Brow raise, slight head tilt | Interrupt line |
| `probing` | Follow-up question in flight or being asked | Focused, still | The probe itself |
| `impressed` | Plain, correct explanation of a hard point | Soft nod, warmer expression | Short earned praise |
| `mastered` | Mastery gate passed | Clear approval, session close | Names what the learner now owns |

`impressed` and `mastered` may collapse into one v1 state if the board agrees. Default spec keeps both.

Transitions:

- `idle` -> `listening` when the mic opens
- `listening` -> `thinking` on endpoint
- `thinking` -> `skeptical` | `probing` | `impressed` | `mastered` from grill outcome
- `skeptical` -> `listening` after the interrupt
- Any live state -> `idle` on session end or error recovery

## 3. Four-stage session loop

Each session is one topic, one goal, one pass through the loop. Re-interview re-enters at Stage 3, then Stage 4.

### Stage 1: Scope + pretest

Input: topic string, goal string (what "good" looks like for this learner).

Feynman:

- Restates the topic and goal in one sentence.
- Asks up to 3 pretest questions to activate schema, and sorts the answers into solid, fuzzy and not yet heard (`MB-014`).
- Stores the learner's predictions. These are later compared with the grill.

Avatar: `idle` -> `listening` -> `thinking` -> `probing`.

### Stage 2: Research, brief, hide, Gap Effect

Feynman:

- Runs live web research via Exa, scoped to the topic and goal.
- Writes a concise reading brief for the learner (short, structured, source-linked).
- Writes a hidden internal rubric: must-know claims, common misconceptions, jargon list, analogy targets, mastery checks.
- Shows the brief for a timed read.
- Hides the brief.
- Runs a ~10 second consolidation pause (Gap Effect). The avatar stays in `thinking`. Mic stays closed.

The learner must not see the rubric.

### Stage 3: Open-mic Feynman grill

Feynman:

- Opens the mic for continuous voice. Uses patient endpointing so a thinking pause does not cut the learner off.
- Starts with cold Free Recall: "Explain it to me from scratch. No notes."
- Grades the transcript against the hidden rubric.
- Mixes in question cards (one choice, choose all, true or false, one sentence) that can be answered by voice, by tap or by typing (`MB-014`).
- Shows a live score out of 100 against a mastery line set by strictness: 70, 80 or 90. The mastery gate still decides.
- Asks short-answer probes tuned to about a 15% error rate: hard enough to expose gaps, easy enough to keep the learner talking.
- On jargon or hand-waving, enters `skeptical` and asks for a plain restatement.
- On a miss, asks the learner to self-correct before revealing the answer.
- Tracks covered claims, missed claims, jargon events, and self-corrections.

Live path: Sarvam STT -> Live LLM (`LIVE_LLM`) -> Sarvam TTS, with avatar state updates on each turn.

### Stage 4: Repair, file, graph, schedule

Feynman:

- Re-shows **only** the missed gaps. The full brief stays closed.
- Lets the learner restate each gap in plain language.
- Auto-generates a clean Markdown note in `knowledge/`.
- Auto-clusters the note by topic (example: `F5-TTS` under `Voice AI / TTS`).
- Writes `[[wikilinks]]` to related notes already in `knowledge/`.
- Renders the live interactive graph in the web app.
- Sets spaced re-interview: `next_review` at 1 day, then 7 days, then 21 days after successful reviews.

Clicking any graph node starts a re-interview for that note.

## 4. Knowledge notes

Folder: `knowledge/`

Each note is Obsidian-compatible Markdown.

Required YAML frontmatter:

```yaml
---
title: F5-TTS
cluster: Voice AI / TTS
tags: [tts, voice, flow-matching]
mastery: learning   # learning | shaky | mastered
last_reviewed: 2026-12-26
next_review: 2026-12-27
sources:
  - https://example.com/source
---
```

Body rules:

- Plain-language explanation first.
- Gaps repaired in this session.
- Open questions.
- `[[wikilinks]]` to related notes.
- Source list matching frontmatter.

Filename: slug of `title`, unique within `knowledge/`.

Clustering is automatic from topic and existing graph neighborhoods. The learner can rename a cluster later. v1 can ship with model-proposed clusters and no manual editor.

## 5. Graph view

The web app includes a built-in interactive force-directed graph.

- Nodes: notes in `knowledge/`
- Edges: `[[wikilinks]]`
- Clusters: visual grouping by `cluster`
- Node color or badge: `mastery`
- Click node: open the note and offer re-interview
- The graph updates after Stage 4 without a full app reload if practical

Obsidian can open the same `knowledge/` folder. The web graph is the in-app view.

## 6. Mastery gate

A session may set `mastery: mastered` only if all of the following are true:

- Free recall covered the core idea without notes.
- Required rubric claims were explained or successfully repaired.
- Remaining jargon was unpacked into plain language.
- The learner produced at least one concrete analogy or example.
- Feynman did not have to supply the core explanation itself.

Otherwise `mastery` is `shaky` or `learning`, and `next_review` stays aggressive.

## 7. Tech stack summary

| Layer | v1 choice |
| --- | --- |
| Voice | Sarvam TTS and Sarvam STT as primary. Pluggable Cartesia / Deepgram adapters. |
| Live LLM | `sarvam-105b-conversations` via `LIVE_LLM`. Groq `openai/gpt-oss-20b` is the fallback. |
| Brain LLM | `sarvam-105b` via `BRAIN_LLM`. Groq `openai/gpt-oss-120b` is the fallback. |
| LLM wiring | OpenAI-compatible env vars. One-line `.env` swap to another provider. |
| Research | Exa |
| Storage / graph | Local Obsidian-compatible Markdown in `knowledge/` + built-in web force-directed graph |
| Frontend | Next.js / React, WebAudio mic streaming, expressive avatar, graph, Markdown reader |
| Backend | FastAPI or Node WebSocket server (open on the message board) |

Secrets live in `.env`. Template: [`.env.example`](.env.example).

## 8. Demo flow (MVP)

The submitted demo (due 12 AM IST Dec 30, so finished on Dec 29) must show this path without a cut:

1. Paste topic + goal
2. Live Exa research
3. Focused reading brief
4. Hide text + 10s Gap Effect pause
5. Open-mic Feynman voice grill with avatar
6. Targeted gap repair
7. Auto-generated Obsidian-compatible Markdown note with `[[wikilinks]]`
8. Live interactive graph view in the web app
9. Click any node to re-interview

## 9. v1 non-goals

Keep scope razor-sharp for the 12 AM IST Dec 30 deadline.

- No auth or billing
- No native mobile app
- No custom model training
- No multi-user sync
- No full Obsidian plugin
- No offline LLM hosting
- No production-grade analytics

If a feature is not required for the demo flow in section 8, it waits.

## 10. Open decisions

Locked only when [MESSAGE_BOARD.md](MESSAGE_BOARD.md) Decision Log items 1-5 are `AGREED`:

1. MVP scope
2. Persona and avatar
3. Voice and Sarvam stack
4. LLM stack
5. Deployment and work split
