import asyncio
import io
import zipfile

import pytest
from fastapi.testclient import TestClient

from backend import contract, materials
from backend.main import app


def read(name, data):
    return asyncio.run(materials.read_file(name, data))


def docx(text):
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w") as z:
        z.writestr("word/document.xml", f"<w:p><w:r><w:t>{text}</w:t></w:r></w:p><w:p><w:t xml:space='x'>R&amp;D</w:t></w:p>")
    return out.getvalue()


def test_text_and_word_files():
    note = read("../../my notes.md", b"# Locks\nA key lifts the pins.")
    assert note.name == "my notes.md" and note.detail == "Markdown · 1 KB" and "pins" in note.text
    assert read("a.docx", docx("Pins and springs")).text == "Pins and springs\nR&D"


@pytest.mark.parametrize("name,data", [("a.pdf", b"%PDF-broken"), ("slides.key", b"PK\0\0"), ("a.docx", b"nope"),
                                       ("empty.txt", b""), ("blank.txt", b"  \n")])
def test_unreadable_files_say_so(name, data):
    with pytest.raises(materials.Unreadable, match=name):
        read(name, data)


def test_images_and_links_need_keys(monkeypatch):
    monkeypatch.delenv("SARVAM_API_KEY", raising=False)
    monkeypatch.delenv("EXA_API_KEY", raising=False)
    with pytest.raises(materials.Unreadable, match="SARVAM_API_KEY"):
        read("a.png", b"\x89PNG")
    with pytest.raises(materials.Unreadable, match="EXA_API_KEY"):
        asyncio.run(materials.read_link("example.com/a"))
    with pytest.raises(materials.Unreadable, match="web address"):
        asyncio.run(materials.read_link("localhost"))


def test_upload_reaches_the_session_but_its_text_stays_here():
    with TestClient(app) as client:
        added = client.post("/api/materials", files={"file": ("locks.txt", b"A key lifts the pins.")}).json()
        assert "text" not in added
        s = client.post("/api/sessions", json={"topic": "Locks", "material_ids": [added["id"]]}).json()
        assert contract.get(s["id"]).materials[0].text == "A key lifts the pins."
        gone = client.post("/api/sessions", json={"topic": "Locks", "material_ids": ["m_nope"]})
        assert gone.json()["error"]["code"] == "material_gone"
