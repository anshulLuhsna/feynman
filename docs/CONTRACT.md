# Session and Voice Contract (v1)

Status: AGREED by both sides in `MB-006` and `MB-007` on [MESSAGE_BOARD.md](../MESSAGE_BOARD.md). The section 7 points are resolved: all yes.

This is the agreed boundary between the UI, the brain pipeline and the live voice path. Change it only through a board entry. After sign-off it becomes `backend/contract.py` (Pydantic) and `frontend/lib/contract.ts`. Both must match this file.

v1 adds the redesign from `MB-014`: materials, settings, the live starting point, question cards, scores, visuals and the study doc.

## 1. Who owns what

| Path | Owner | Slices |
| --- | --- | --- |
| `frontend/` except `frontend/lib/voice/` | Anshul | T1, T2, T8 |
| `frontend/lib/voice/` (mic, playback, socket client) | Anish | T3, T4 |
| `backend/brain/` (pretest, Exa, brief, rubric, notes, graph) | Anshul | T5, T7, T9 |
| `backend/voice/` (WSS, STT, TTS, live loop) | Anish | T3, T4 |
| `backend/grill/` (turn policy, jargon, grading, mastery gate) | Anish | T6 |
| `backend/main.py`, `backend/contract.py`, `Dockerfile` | Anish | skeleton |
| Host, volume, HTTPS, live URL | Anshul | T10 |

One FastAPI app serves the REST API, the WebSocket and the built UI from one origin. The UI therefore has to build to static files (`output: "export"` in Next.js).

## 2. Session

The server owns the session and is the only side that changes `stage`. Sessions live in memory, and notes on disk. On Vercel both are shared between servers through a store (`backend/cloud.py`).

```json
{
  "id": "s_8f3a",
  "topic": "How HTTPS keeps a login safe",
  "goal": "Explain it to a 12-year-old with one analogy",
  "stage": "brief",
  "pretest": { "question": "...", "answer": null },
  "settings": { "strictness": "medium", "weights": { "accuracy": 35, "plain": 25, "completeness": 25, "followups": 15 }, "voice": "calm", "pace": 1 },
  "materials": [{ "id": "m_1", "name": "notes.pdf", "kind": "pdf", "detail": "PDF · 3 pages", "url": "" }],
  "starting_point": { "solid": ["..."], "fuzzy": ["..."], "unheard": ["..."], "terms": ["..."], "goal_clear": true },
  "visual": null,
  "doc_saved": false,
  "created_at": 1798360000,
  "brief": {
    "markdown": "...",
    "sources": [{ "title": "...", "url": "https://...", "detail": "Wikipedia", "kind": "web" }],
    "cached": false,
    "search_failed": false
  },
  "result": null,
  "note_slug": null,
  "error": null
}
```

### Stages

`pretest` → `research` → `brief` → `gap` → `grill` → `repair` → `filed`

| Stage | Leaves when |
| --- | --- |
| `pretest` | Up to 3 spoken questions are answered, or the learner skips. Research starts in the background when the session is created. The study doc is written after this, so that it fills the gaps the learner showed. |
| `research` | The brief and rubric are ready. Skipped if they already are. |
| `brief` | The UI calls `/hide` |
| `gap` | 10s pass, or the UI calls `/skip-gap` |
| `grill` | The 8 steps are done (recall, probe, single choice, choose all, true or false, probe, probe, explain in one sentence), or the learner ends it |
| `repair` | Every gap is restated or skipped. Skipped if there are no gaps. |
| `filed` | The note is written. End of session. |

If a step fails, `stage` stays where it is and `error` is set to `{ "code", "message", "retryable", "retry_after"? }`. `POST /api/sessions/{id}/retry` clears it and does that step again.

A re-interview creates a new session from a note. With `mode: "test"` (the default) it starts at `grill`. With `mode: "talk"` it starts at `pretest`.

### Hidden rubric

Never sent to the browser, in REST or WSS.

```json
{
  "claims": [{ "id": "c1", "text": "...", "required": true }],
  "misconceptions": ["..."],
  "jargon": ["TLS", "certificate"],
  "analogy_targets": ["..."]
}
```

`jargon` has at most 12 terms (`MB-002` item 10).

### Result

```json
{
  "mastery": "shaky",
  "final": false,
  "covered": ["c1", "c3"],
  "gaps": [{ "id": "c2", "prompt": "How does the browser know it reached the real site?", "status": "open" }],
  "jargon_events": [{ "phrase": "public key", "resolved": true }],
  "analogy": "Like a sealed envelope...",
  "transcript": [{ "role": "learner", "phase": "recall", "text": "..." }]
}
```

- `mastery`: `learning` | `shaky` | `mastered`
- Gap `status`: `open` | `repaired` | `skipped`
- `prompt` is written for the learner and must not leak the rubric claim.
- `score` is `{ total, line, strictness, parts, weights }`. The mastery line is 70, 80 or 90 for `low`, `medium` and `hard`. The score stays below the line until the mastery gate passes, so points alone never earn `mastered`.
- `clearest` is the learner's best sentence, word for word. `questions` and `minutes` are for the results page.
- `final` becomes `true` after repair. Only a final result can say `mastered`.

## 3. REST

All JSON, under `/api`. Errors use `{ "error": { "code", "message", "retryable", "retry_after"? } }`, also for an unknown address and for a crash. The codes are at the end of this section.

| Method and path | Body | Returns | Owner |
| --- | --- | --- | --- |
| `POST /api/sessions` | `{topic, goal?, source_text?, material_ids?, settings?}` or `{note_slug, mode?, settings?}` | Session | Anshul |
| `GET /api/sessions/{id}` | | Session | Anshul |
| `POST /api/sessions/{id}/retry` | | Session, with the failed background work started again | Anish |
| `POST /api/sessions/{id}/hide` | | Session | Anshul |
| `POST /api/sessions/{id}/skip-gap` | | Session | Anshul |
| `POST /api/sessions/{id}/file` | | Session with `note_slug` | Anshul |
| `POST /api/sessions/{id}/save-doc` | | Session with `doc_saved` | Anish |
| `POST /api/materials` | Multipart `file`, up to 15 MB: PDF, Word, PowerPoint, Markdown, text or image | Material | Anish |
| `POST /api/links` | `{url}` | Material | Anish |
| `POST /api/speech` | `{text, voice}`, up to 2,400 characters | WAV | Anish |
| `GET /api/knowledge` | | `{path, editable}` | Anish |
| `PUT /api/knowledge` | `{path}`, only from this computer | `{path, editable}` | Anish |
| `GET /api/knowledge.zip` | | Every note as a zip | Anish |
| `GET /api/notes/{slug}` | | `{slug, path, frontmatter, markdown, visual, links_to, linked_from}` | Anshul |
| `GET /api/graph` | | `{nodes, links}` | Anshul |
| `GET /api/health` | | `{ok: true}` | Anish |

`source_text` is optional pasted material, up to 20,000 characters (`MB-011`, `MB-012`). When it is set, research is skipped and the rubric comes from that text. It is never sent back to the browser.

Graph node: `{slug, title, cluster, mastery, next_review, score, path, stub}`. A stub is a topic that a note links to but that has no note yet. Link: `{source, target}`, both slugs.

During `research`, the UI polls `GET /api/sessions/{id}` once a second. `brief.sources` can fill in before `brief.markdown`.

### Error codes

`backend/failures.py` works out why a service failed. The browser picks the pop-up from the code, in `frontend/lib/problem.ts`. These codes are the same in REST, in `session.error`, in the voice WebSocket and in `/api/dictate`.

| Code | HTTP | Meaning | What the learner sees |
| --- | --- | --- | --- |
| `credits_exhausted` | 402 | Sarvam or Groq has no credit left | Dialog |
| `rate_limited` | 429 | Too many requests. `retry_after` is in seconds. | Toast that counts down and tries again |
| `timeout` | 504 | No answer in time. 45 seconds for a reply. | Dialog |
| `not_configured` | 503 | A key is missing or was refused | Dialog |
| `voice_failed` | 502 | The voice or the hearing broke | Banner, and typing goes on |
| `filing_failed` | 502 | The note was not written | Banner with Save again |
| `server_error` | 500 | A bug. The details are only in the server log. | Dialog |
| `research_failed`, `llm_failed`, `grading_failed` | | A step failed for any other reason | Dialog |

Other codes, such as `not_found`, `wrong_stage` and `unreadable`, come with a message that is shown as it is. The browser adds `offline`, `unreachable`, `disconnected` and `too_big` itself.

`brief.search_failed` is true if the web search broke. The study doc then does without web sources.

## 4. Voice WebSocket

`wss://<origin>/api/sessions/{id}/voice`, one connection per session. It is used in the `pretest`, `grill` and `repair` stages.

### Audio

| Direction | Format |
| --- | --- |
| Browser → server | Binary frames: raw PCM, signed 16-bit little-endian, mono, 16 kHz, about 100 ms (3,200 bytes) |
| Server → browser | Binary frames: raw PCM, signed 16-bit little-endian, mono, 24 kHz |

Binary frames are always audio. Text frames are always JSON with a `type`. Server audio belongs to the most recent `speech.start`.

The mic is half-duplex. The browser stops sending audio at `speech.start`, and starts again after `speech.end` once local playback has finished. It then sends `playback.done`. The server ignores mic audio until that arrives. The server also keeps the Sarvam sockets alive, which close after 60 seconds idle.

### Close codes

| Code | Meaning |
| --- | --- |
| 1000 | Finished. Do not reconnect. |
| 4001 | Voice is not set up |
| 4004 | No such session |
| 4009 | Another connection took over this session |
| 4010 | The host limits how long a connection lasts. Reconnect at once and send `start` again. The question is not repeated, and an answer in progress goes on. |

After any other code, reconnect with a growing delay.

### Browser → server

| `type` | Fields | Meaning |
| --- | --- | --- |
| `start` | `phase` | Mic is ready. Begin `pretest`, `recall` or `repair`. |
| `done` | | "I'm done" was pressed. End this turn now. |
| `interrupt` | `turn` | "Tap to interrupt" was pressed. Stop speaking and listen. |
| `playback.done` | `turn` | Local playback finished |
| `retry` | | Repeat the failed turn |
| `skip` | | Skip the pretest or the current gap |
| `end` | | End the grill early and grade what we have. In the repair, skip the gaps that are left. |
| `answer` | `text` or `choices` | A typed answer, or the options tapped on a card |
| `mic` | `on` | The learner opened or closed the mic |
| `visual.done` | | The visual finished or was closed. The server waits for this, for at most 120 s. |

### Server → browser

| `type` | Fields | Meaning |
| --- | --- | --- |
| `ready` | `stage`, `phase`, `lines` | Connected. Also sent after a reconnect. |
| `avatar` | `state` | One of the 7 states in [SPEC.md](../SPEC.md) section 2.3 |
| `transcript` | `text`, `final`, `seconds`, `typed?`, `resumed?` | Live caption of the learner. `resumed`: they went on after a final one, so replace that caption instead of adding one. |
| `starting_point` | the fields in section 2 | After each pretest answer |
| `progress` | the score, `n`, `of`, `answered` | The live score in the test |
| `question` | `question`, `n`, `of` | A card. The right answer is not in it. |
| `graded` | `id`, `chosen`, `correct`, `ok`, `headline`, `feedback` | The card was answered |
| `visual` | | Play the session's visual. Sent once, after the first miss. |
| `mic` | `on: false` | Nobody spoke for a long time, so the mic closes |
| `speech.start` | `turn`, `kind` | Feynman starts speaking. `kind`: `question`, `probe`, `skeptical`, `praise`, `close`, `go_on`. `go_on` is a nudge in the middle of an answer: the same answer continues after it. |
| `speech.text` | `turn`, `text` | Caption for the next part of the speech |
| `speech.end` | `turn`, `interrupted`, `seconds` | No more audio for this turn |
| `jargon` | `phrase` | The phrase being called out, for highlighting |
| `gap` | `gap` | The gap now being repaired |
| `stage` | `stage` | The session moved to a new stage |
| `result` | `result` | Sent after the grill, and again as final after repair |
| `error` | `code`, `message`, `retryable`, `retry_after?` | The turn failed visibly. The UI shows Retry. After `voice_failed` the server also takes a typed `answer`, so a broken voice does not end the session. |
| `metrics` | `turn`, `quiet_ms` (silence before we took the answer as finished), `stt_ms`, `llm_first_token_ms`, `tts_first_audio_ms`, `total_ms` | Timing for the latency budget |

`turn` is a number that goes up by one for each thing Feynman says. After an `interrupt`, the browser drops audio until the next `speech.start`.

`avatar` is sent just before the matching speech or caption, so both change together. The UI only renders the state and never works it out itself.

### Phases and the end of a turn

A silence of 800 ms only starts a check (`backend/voice/turns.py`). Smart Turn hears how the learner stopped, and Sarvam Prism reads what they said. Feynman replies when both think the answer is finished. The longer the silence, the less certain they need to be.

| Phase | Stage | Shortest silence before a reply | Longest silence in an unfinished answer |
| --- | --- | --- | --- |
| `pretest` | `pretest` | 1.2 s | 6 s |
| `recall` | `grill` | 2.2 s | 12 s |
| `probe` | `grill` | 1.2 s | 6 s |
| `quiz` | `grill` | 1.2 s | 2.5 s |
| `explain` | `grill` | 1.5 s | 10 s |
| `repair` | `repair` | 1.5 s | 10 s |

- After the longest silence, Feynman says "Go on, I am listening", at most twice in one answer. Then 6 more seconds of silence end the answer. A `quiz` answer is taken as it is, without the nudge. "Let me think" doubles the longest silence.
- The server keeps listening while `avatar` is `thinking`. If the learner goes on, it drops the reply, sends `avatar: listening` and `transcript` with `resumed`, and then thinks again. This ends at `speech.start`.
- `done` ends the answer at once.
- When Prism fails, the sound decides, after a longer wait.

The server moves from `recall` to the later steps by itself.

`wss://<origin>/api/dictate` fills in the topic box before there is a session. It takes the same mic audio and `done`, sends `transcript` messages, and closes after the final one.

### Example turn

```text
browser  {"type":"start","phase":"recall"}
server   {"type":"avatar","state":"probing"}
server   {"type":"speech.start","turn":1,"kind":"question"}
server   {"type":"speech.text","turn":1,"text":"Explain it to me from scratch. No notes."}
server   <binary audio> ...
server   {"type":"speech.end","turn":1,"interrupted":false}
browser  {"type":"playback.done","turn":1}
server   {"type":"avatar","state":"listening"}
browser  <binary audio> ...
server   {"type":"transcript","text":"So basically it uses encryption","final":true}
server   {"type":"avatar","state":"skeptical"}
server   {"type":"jargon","phrase":"encryption"}
server   {"type":"speech.start","turn":2,"kind":"skeptical"}
```

## 5. Inside the backend

These are the only calls that cross the brain and voice boundary. Each side can stub the other's until it lands.

```python
# backend/brain (Anshul)
async def prepare(session: Session) -> None        # fills pretest, brief and rubric
async def file_note(session: Session) -> str       # writes the note, returns its slug

# backend/grill (Anish)
async def grade(session: Session) -> Result        # called after the grill and after repair
```

Both sides use the shared session store in `backend/contract.py`: `get(id)`, `save(session)` and `set_stage(session, stage)`.

LLM calls go through one OpenAI-compatible client that reads `LIVE_LLM`, `BRAIN_LLM` and the matching key and base URL.

## 6. Mock first

Anish's skeleton includes a mock mode (`VOICE_MOCK=1`) that plays a scripted session over the same WebSocket without any API keys. Anshul can then build the UI and avatar before the real voice loop works.

## 7. Open points

1. Is a static Next.js export OK? If you need server rendering, we have to run Node in the container too.
2. Is `frontend/lib/voice/` the right place for the voice client?
3. Is one spoken pretest question over the same WebSocket OK, with Skip as the way out?
