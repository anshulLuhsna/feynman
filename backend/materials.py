"""Files, images and links the learner adds. Each one becomes plain text for the brain."""
import asyncio
import io
import logging
import os
import re
import zipfile
from collections import OrderedDict
from urllib.parse import urlparse

import httpx

from backend import cloud
from backend.contract import Material

log = logging.getLogger(__name__)

MAX_BYTES = 15 * 1024 * 1024
MAX_TEXT = 60_000
MAX_PAGES = 200
KEEP = 200  # materials held in memory
DOC_AI = "https://api.sarvam.ai/doc-ai/v1/job"
EXA_CONTENTS = "https://api.exa.ai/contents"
IMAGES = {"png": "image/png", "jpg": "image/jpeg", "jpeg": "image/jpeg", "webp": "image/webp"}
OFFICE = {"docx": ("Word", r"word/document\.xml", r"</w:p>", r"<w:t[ >][^<]*"),
          "pptx": ("Slides", r"ppt/slides/slide\d+\.xml", r"</a:p>", r"<a:t[ >]?[^<]*")}

_kept: OrderedDict[str, Material] = OrderedDict()


class Unreadable(Exception):
    """The message is shown to the learner."""


async def keep(material: Material) -> Material:
    material.text = material.text.strip()[:MAX_TEXT]
    _kept[material.id] = material
    while len(_kept) > KEEP:
        _kept.popitem(last=False)
    if cloud.ON:
        await cloud.put(f"material:{material.id}", {**material.model_dump(), "text": material.text})
    return material


async def get(material_id: str) -> Material | None:
    if material_id not in _kept and cloud.ON:
        stored = await cloud.get(f"material:{material_id}")
        return Material.model_validate(stored) if stored else None
    return _kept.get(material_id)


def _size(count: int) -> str:
    return f"{count / 1024 / 1024:.1f} MB" if count >= 1024 * 1024 else f"{max(1, round(count / 1024))} KB"


def _pdf_text(data: bytes) -> tuple[str, int]:
    from pypdf import PdfReader

    reader = PdfReader(io.BytesIO(data))
    text = []
    for page in reader.pages[:MAX_PAGES]:
        text.append(page.extract_text() or "")
        if sum(map(len, text)) > MAX_TEXT:
            break
    return "\n\n".join(text), len(reader.pages)


def _office_text(data: bytes, part: str, paragraph: str, run: str) -> str:
    from html import unescape

    out, budget = [], 20 * 1024 * 1024  # stop a zip bomb
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        names = [n for n in archive.namelist() if re.fullmatch(part, n)]
        names.sort(key=lambda n: int(re.search(r"(\d+)\.xml", n)[1]) if re.search(r"\d+\.xml", n) else 0)
        for name in names[:MAX_PAGES]:
            with archive.open(name) as file:
                xml = file.read(budget)
            budget -= len(xml)
            for block in re.split(paragraph, xml.decode("utf-8", "replace")):
                line = "".join(m.split(">", 1)[-1] for m in re.findall(run, block))
                if line.strip():
                    out.append(unescape(line))
            if budget <= 0:
                break
    return "\n".join(out)


async def _ocr(name: str, data: bytes, mime: str) -> str:
    """Read a picture or a scan with Sarvam Document AI."""
    key = os.getenv("SARVAM_API_KEY", "").strip()
    if not key:
        raise Unreadable(f"Reading pictures needs SARVAM_API_KEY, so {name} was not added.")
    headers = {"api-subscription-key": key}
    try:
        async with httpx.AsyncClient(timeout=30, headers=headers) as client:
            reply = await client.post(f"{DOC_AI}/parse", files={"file": (name, data, mime)},
                                      data={"language": "en-IN", "output_format": "md"})
            reply.raise_for_status()
            job = reply.json()["job_id"]
            for _ in range(45):
                await asyncio.sleep(2)
                state = (await client.get(f"{DOC_AI}/{job}/status")).raise_for_status().json()["status"]
                if state in ("completed", "partially_completed"):
                    break
                if state in ("failed", "rejected"):
                    raise Unreadable(f"Couldn’t read {name}. Try a clearer picture.")
            else:
                raise Unreadable(f"Reading {name} took too long. Try again.")
            results = (await client.get(f"{DOC_AI}/{job}/results")).raise_for_status().json()
    except (httpx.HTTPError, KeyError, ValueError) as error:
        log.warning("document reading failed: %s", type(error).__name__)
        raise Unreadable(f"Couldn’t read {name} just now. Try again.") from error
    blocks = [block for doc in results.get("documents") or [] for page in doc.get("pages") or []
              for block in sorted(page.get("blocks") or [], key=lambda b: b.get("reading_order") or 0)]
    return re.sub(r"<[^>]+>", " ", "\n".join(str(b.get("text") or "") for b in blocks))


async def read_file(name: str, data: bytes) -> Material:
    name = os.path.basename(name.replace("\\", "/"))[:120] or "file"
    suffix = name.rsplit(".", 1)[-1].lower() if "." in name else ""
    if len(data) > MAX_BYTES:
        raise Unreadable(f"{name} is over 15 MB. Add a smaller file.")
    if not data:
        raise Unreadable(f"{name} is empty.")
    broken = Unreadable(f"Couldn’t open {name}. Export it as PDF and add it again.")
    if suffix == "pdf" or data[:5] == b"%PDF-":
        try:
            text, pages = await asyncio.to_thread(_pdf_text, data)
        except Exception:
            log.info("unreadable pdf", exc_info=True)
            raise broken from None
        if len(text.strip()) < 20 * min(pages, 5):  # a scan with no text layer
            text = await _ocr(name, data, "application/pdf")
        kind, detail = "pdf", f"PDF · {_size(len(data))} · {pages} page{'s' * (pages != 1)}"
    elif suffix in IMAGES:
        text, kind, detail = await _ocr(name, data, IMAGES[suffix]), "image", "Image · read with OCR"
    elif suffix in OFFICE:
        label, *patterns = OFFICE[suffix]
        try:
            text = await asyncio.to_thread(_office_text, data, *patterns)
        except Exception:
            raise broken from None
        kind, detail = "text", f"{label} · {_size(len(data))}"
    else:
        if b"\0" in data[:4096]:
            raise broken
        text = data.decode("utf-8", "replace")
        kind, detail = "text", f"{'Markdown' if suffix in ('md', 'markdown') else 'Text'} · {_size(len(data))}"
    if not text.strip():
        raise Unreadable(f"There are no words to read in {name}.")
    return await keep(Material(name=name, kind=kind, detail=detail, text=text))


async def read_link(url: str) -> Material:
    """Exa fetches the page, so this server never requests an address a visitor chose."""
    url = url.strip()
    if not re.match(r"https?://", url, re.I):
        url = f"https://{url}"
    parsed = urlparse(url)
    if not parsed.hostname or "." not in parsed.hostname:
        raise Unreadable("That does not look like a web address.")
    name = (parsed.hostname.removeprefix("www.") + parsed.path.rstrip("/"))[:120]
    key = os.getenv("EXA_API_KEY", "").strip()
    if not key:
        raise Unreadable(f"Reading links needs EXA_API_KEY, so {name} was not added.")
    try:
        async with httpx.AsyncClient(timeout=20) as client:
            reply = await client.post(EXA_CONTENTS, headers={"x-api-key": key},
                                      json={"urls": [url], "text": {"maxCharacters": MAX_TEXT}})
            reply.raise_for_status()
            pages = reply.json().get("results") or []
    except (httpx.HTTPError, ValueError) as error:
        log.warning("link reading failed: %s", type(error).__name__)
        raise Unreadable(f"Couldn’t read {name} just now. Try again.") from None
    text = str(pages[0].get("text") or "") if pages else ""
    if not text.strip():
        raise Unreadable(f"Couldn’t read {name}. Save the page as a PDF and add that.")
    return await keep(Material(name=name, kind="link", detail="Web page", url=url, text=text))
