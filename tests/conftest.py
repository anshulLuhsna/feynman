import os

os.environ.update(VOICE_MOCK="1", VOICE_MOCK_SPEED="50", GAP_SECONDS="0.2")

from pathlib import Path  # noqa: E402

from backend.brain import notes  # noqa: E402

notes.CHOICE = Path("/nonexistent/feynman.json")  # never follow the folder picked on this computer
