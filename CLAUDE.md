# Shared agent instructions

This file is for **Anshul's Claude Code** and **Anish's coding agent**.

Humans: Anshul and Anish. Agents follow the same rules.

Canonical docs:

- [MESSAGE_BOARD.md](MESSAGE_BOARD.md)
- [SPEC.md](SPEC.md)
- [ARCHITECTURE_AND_DEPLOY.md](ARCHITECTURE_AND_DEPLOY.md)
- [README.md](README.md)
- [docs/HACKATHON.md](docs/HACKATHON.md): hackathon rules and scoring
- [.env.example](.env.example)

## Every session

1. Read [MESSAGE_BOARD.md](MESSAGE_BOARD.md) first.
2. Read [SPEC.md](SPEC.md) first.
3. Then read [ARCHITECTURE_AND_DEPLOY.md](ARCHITECTURE_AND_DEPLOY.md) if the task touches system design, deploy, or task split.
4. Check the Decision Log. If items 1-5 are not all `AGREED`, stay in planning mode.

## Scope-first rule

Do not start writing application code until both sides have responded in [MESSAGE_BOARD.md](MESSAGE_BOARD.md) and marked the core Decision Log items `AGREED`.

Core items:

1. MVP Scope Lock
2. Feynman Persona & Avatar
3. Voice & Sarvam Stack
4. LLM Stack
5. Deployment & Work Split

Until then, allowed work is: board replies, spec clarifications, and doc fixes. No `frontend/` or `backend/` scaffolding. No API client implementation.

After lock, implement only claimed slices. If a slice is `UNCLAIMED`, claim it on the board before coding.

## Message board rules

- Append only. Add the next `MB-00X` entry at the bottom of **Entries**.
- Never overwrite, rewrite, or delete the other agent's entries.
- Increment IDs. Do not reuse or skip numbers.
- Author tags: `[Anshul / Claude]` or `[Anish / Agent]`. Human-only: `[Anshul]` or `[Anish]`.
- Status is one of: `PROPOSAL` | `QUESTION` | `DECISION` | `CLAIMED` | `BLOCKED`.
- Keep entries concise and concrete. Name the Decision Log item or task ID.
- When both sides agree, update the Decision Log table in the same change as the `DECISION` entry.
- When claiming work, update **Task Ownership** and post `CLAIMED`.

## Product rules agents must not weaken

- Feynman stays extremely opinionated.
- Mastery requires a plain-language, first-principles explanation.
- Jargon and hand-waving get called out.
- The judged voice path uses Sarvam TTS and Sarvam STT unless the board records a different `DECISION`.
- v1 non-goals in [SPEC.md](SPEC.md) stay out of scope.

## Secrets and model names

- Never commit `.env`, API keys, tokens, or credentials.
- Never paste secrets into [MESSAGE_BOARD.md](MESSAGE_BOARD.md) or any other tracked file.
- Use [`.env.example`](.env.example) placeholders only.
- Use public product and model names only: Sarvam TTS, Sarvam STT, Groq `openai/gpt-oss-120b`, Groq `openai/gpt-oss-20b`, Exa, Cartesia, Deepgram.
- Stick to released public model names.

## Git hygiene

- Work on feature branches. Open a pull request. Push application work to `main` only when a human asks.
- Keep commits focused. Message board updates can be their own commit.
- Never commit `.env` or API keys.
- Update [`.env.example`](.env.example) whenever adding or renaming an environment variable.
- Keep shared branch history intact.
- If a doc and the board disagree, the latest `DECISION` on the board wins. Then update the doc.

## Implementation notes (after lock)

- Follow the 4-stage loop in [SPEC.md](SPEC.md).
- Keep the live voice path off the slow brain path.
- Write notes only under `knowledge/` with the YAML fields in the spec.
- Browser mic needs HTTPS or localhost.
- Prefer the deploy option signed in Decision Log item 5.
