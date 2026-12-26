#!/usr/bin/env python3
"""Read-only web view of MESSAGE_BOARD.md. Standard library only.

Run: python3 tools/board/board.py [--port 4242]
"""
import argparse
import html
import json
import os
import re
import subprocess
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

REPO = Path(__file__).resolve().parents[2]
BOARD = "MESSAGE_BOARD.md"
REMOTE_REF = "origin/main"
FETCH_EVERY = 60  # seconds
STATUSES = {"PROPOSAL", "QUESTION", "DECISION", "CLAIMED", "BLOCKED"}
NEEDS_REPLY = {"PROPOSAL", "QUESTION", "BLOCKED"}

ENTRY_RE = re.compile(r"^###\s+(MB-(\d+))\s+·\s+\[([^\]]+)\]\s+·\s+(\S+)\s*$")
LIST_RE = re.compile(r"^(\s*)([-*]|\d+\.)\s+(.*)$")


# ---------- Markdown ----------

def inline(text, base=""):
    """Render inline Markdown. Everything is escaped before tags are added."""
    stash = []

    def keep(markup):
        stash.append(markup)
        return f"\x00{len(stash) - 1}\x00"

    def link(m):
        label, url = m.groups()
        if not re.match(r"https?://", url):
            if ":" in url or url.startswith(("/", "#")) or not base:
                return label
            url = base + url
        return keep(f'<a href="{url}" target="_blank" rel="noopener noreferrer">') + label + keep("</a>")

    text = html.escape(text.replace("\x00", ""))
    text = re.sub(r"`([^`]+)`", lambda m: keep(f"<code>{m[1]}</code>"), text)
    text = re.sub(r"\[([^\]]+)\]\(([^)\s]+)\)", link, text)
    text = re.sub(r"\*\*(.+?)\*\*", r"<strong>\1</strong>", text)
    return re.sub(r"\x00(\d+)\x00", lambda m: stash[int(m[1])], text)


def cells(line):
    return [c.strip() for c in line.strip().strip("|").split("|")]


def is_table(lines, i):
    return (lines[i].lstrip().startswith("|") and i + 1 < len(lines)
            and re.match(r"^\s*\|[\s:|-]+\|\s*$", lines[i + 1]))


def render(lines, base=""):
    """Render the Markdown subset the board uses."""
    out, i = [], 0
    while i < len(lines):
        line = lines[i]
        if not line.strip():
            i += 1
        elif line.lstrip().startswith("```"):
            code = []
            i += 1
            while i < len(lines) and not lines[i].lstrip().startswith("```"):
                code.append(lines[i])
                i += 1
            i += 1
            out.append(f"<pre><code>{html.escape(chr(10).join(code))}</code></pre>")
        elif re.match(r"^#{1,6}\s", line):
            out.append(f"<h4>{inline(line.lstrip('#').strip(), base)}</h4>")
            i += 1
        elif is_table(lines, i):
            head = "".join(f"<th>{inline(c, base)}</th>" for c in cells(line))
            i += 2
            rows = []
            while i < len(lines) and lines[i].lstrip().startswith("|"):
                rows.append("<tr>" + "".join(f"<td>{inline(c, base)}</td>" for c in cells(lines[i])) + "</tr>")
                i += 1
            out.append(f'<div class="scroll"><table><tr>{head}</tr>{"".join(rows)}</table></div>')
        elif LIST_RE.match(line):
            items = []
            tag = "ol" if LIST_RE.match(line)[2][0].isdigit() else "ul"
            while i < len(lines) and lines[i].strip():
                m = LIST_RE.match(lines[i])
                if m:
                    if not m[1] and ("ol" if m[2][0].isdigit() else "ul") != tag:
                        break
                    items.append([len(m[1]) // 2, m[3]])
                elif lines[i].startswith(" "):
                    items[-1][1] += " " + lines[i].strip()
                else:
                    break
                i += 1
            body = "".join(f'<li style="margin-left:{d * 1.2}em">{inline(t, base)}</li>' for d, t in items)
            out.append(f"<{tag}>{body}</{tag}>")
        else:
            para = [line.strip()]
            i += 1
            while (i < len(lines) and lines[i].strip() and not is_table(lines, i)
                   and not re.match(r"^\s*(#{1,6}\s|```)", lines[i]) and not LIST_RE.match(lines[i])):
                para.append(lines[i].strip())
                i += 1
            out.append(f"<p>{inline(' '.join(para), base)}</p>")
    return "".join(out)


# ---------- Board ----------

def split_blocks(lines, prefix):
    """Split on headings starting with prefix, ignoring fenced code."""
    blocks, fenced = [], False
    for line in lines:
        if line.lstrip().startswith("```"):
            fenced = not fenced
        if not fenced and line.startswith(prefix):
            blocks.append((line, []))
        elif blocks:
            blocks[-1][1].append(line)
    return blocks


def table_rows(lines):
    for i in range(len(lines)):
        if is_table(lines, i):
            head = cells(lines[i])
            rows = []
            for line in lines[i + 2:]:
                if not line.lstrip().startswith("|"):
                    break
                row = cells(line)
                rows.append(dict(zip(head, row + [""] * (len(head) - len(row)))))
            return rows
    return []


def side(author):
    """'Anish / Agent' and 'Anish' are the same side."""
    return author.split("/")[0].strip()


def parse(text, base=""):
    sections = {h[3:].strip(): body for h, body in split_blocks(text.splitlines(), "## ")}
    warnings = [f'Section "{s}" was not found.'
                for s in ("Current State", "Decision Log", "Task Ownership", "Entries") if s not in sections]

    entries = []
    for heading, body in split_blocks(sections.get("Entries", []), "### "):
        m = ENTRY_RE.match(heading)
        if not m:
            warnings.append(f"Entry heading does not match the template: {heading[4:]}")
            entries.append({"id": heading[4:].strip(), "author": "Unknown", "side": "Unknown",
                            "status": "UNKNOWN", "date": "", "re": "", "html": render(body, base)})
            continue
        mid, number, author, status = m.groups()
        meta, rest = {"Date": "", "Re": ""}, list(body)
        while rest:
            mm = re.match(r"^(Date|Re):\s*(.*)$", rest[0])
            if not mm and rest[0].strip():
                break
            if mm:
                meta[mm[1]] = mm[2].strip()
            rest.pop(0)
        if status not in STATUSES:
            warnings.append(f"{mid} has an unknown status: {status}")
        expected = len(entries) + 1
        if int(number) != expected:
            warnings.append(f"{mid} is out of sequence. Expected MB-{expected:03d}.")
        entries.append({"id": mid, "author": author, "side": side(author), "status": status,
                        "date": meta["Date"], "re": meta["Re"], "html": render(rest, base)})

    # Open until a later entry from the other side names it on its Re: line.
    for i, e in enumerate(entries):
        answered = any(o["side"] != e["side"] and e["id"] in re.findall(r"MB-\d+", o["re"])
                       for o in entries[i + 1:])
        e["needsReply"] = e["status"] in NEEDS_REPLY and not answered

    decisions = [{"id": r.get("ID", ""), "topic": r.get("Topic", ""),
                  "html": inline(r.get("Proposed Default", ""), base), "status": r.get("Status", ""),
                  "signed": r.get("Signed Off By", ""),
                  "agreed": bool(re.match(r"AGREED\b", r.get("Status", "")))}
                 for r in table_rows(sections.get("Decision Log", []))]
    tasks = [{"id": r.get("Slice", ""), "html": inline(r.get("Scope", ""), base),
              "owner": r.get("Owner", ""), "status": r.get("Status", "")}
             for r in table_rows(sections.get("Task Ownership", []))]
    return {"stateHtml": render(sections.get("Current State", []), base), "decisions": decisions,
            "tasks": tasks, "entries": entries, "warnings": warnings}


# ---------- Sources ----------

# Fail instead of prompting for a password in the terminal.
GIT_ENV = {"GIT_SSH_COMMAND": "ssh -o BatchMode=yes", **os.environ, "GIT_TERMINAL_PROMPT": "0"}

def git(*args, timeout=20):
    return subprocess.run(["git", "-C", str(REPO), *args], capture_output=True, text=True,
                          encoding="utf-8", timeout=timeout, check=True,
                          stdin=subprocess.DEVNULL, env=GIT_ENV).stdout


def link_base():
    try:
        url = git("remote", "get-url", "origin").strip()
    except (subprocess.SubprocessError, OSError):
        return ""
    m = re.search(r"github\.com[:/]([\w.-]+/[\w.-]+?)(?:\.git)?/?$", url)
    return f"https://github.com/{m[1]}/blob/main/" if m else ""


_fetch = {"tried": 0.0, "error": ""}
_fetch_lock = threading.Lock()


def read_remote():
    with _fetch_lock:
        if time.time() - _fetch["tried"] > FETCH_EVERY:
            try:
                git("fetch", "--quiet", "origin", "main")
                _fetch["error"] = ""
            except (subprocess.SubprocessError, OSError):
                _fetch["error"] = "Could not fetch from origin. Showing the last fetched copy."
            _fetch["tried"] = time.time()
        return git("show", f"{REMOTE_REF}:{BOARD}"), _fetch["error"]


def load(source, base):
    error = ""
    if source == "remote":
        text, error = read_remote()
    else:
        text = (REPO / BOARD).read_text(encoding="utf-8")
    data = parse(text, base)
    if error:
        data["warnings"].insert(0, error)
    return data


class Handler(BaseHTTPRequestHandler):
    base = ""

    def do_GET(self):
        url = urlsplit(self.path)
        if url.path == "/":
            self.reply(200, "text/html", (Path(__file__).parent / "index.html").read_bytes())
        elif url.path == "/api/board":
            source = parse_qs(url.query).get("source", ["local"])[0]
            try:
                code, data = 200, load(source, self.base)
            except (OSError, UnicodeError, subprocess.SubprocessError) as e:
                code, data = 500, {"error": f"Could not read the board: {e}"}
            self.reply(code, "application/json", json.dumps(data).encode())
        else:
            self.reply(404, "text/plain", b"Not found")

    def reply(self, code, kind, body):
        self.send_response(code)
        self.send_header("Content-Type", f"{kind}; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *args):
        pass


def main():
    ap = argparse.ArgumentParser(description="Read-only web view of MESSAGE_BOARD.md")
    ap.add_argument("--port", type=int, default=4242)
    args = ap.parse_args()
    Handler.base = link_base()
    server = ThreadingHTTPServer(("127.0.0.1", args.port), Handler)
    print(f"Message board: http://localhost:{args.port}  (Ctrl+C to stop)", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
