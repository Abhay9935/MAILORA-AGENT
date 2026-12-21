"""Inspect one manually downloaded document locally. No model or network calls."""
import argparse
import collections
import io
import json
import os
from pathlib import Path
import re
import resource
import shutil
import subprocess
import sys
import tempfile
from xml.etree import ElementTree
import zipfile

MAX_INPUT = 8 * 1024 * 1024
MAX_OUTPUT = 16 * 1024 * 1024
MAX_TEXT = 200_000
PNG = b"\x89PNG\r\n\x1a\n"


def limits():
    for key, target in [(resource.RLIMIT_CPU, 12), (resource.RLIMIT_FSIZE, MAX_OUTPUT),
                        (resource.RLIMIT_CORE, 0)]:
        hard = resource.getrlimit(key)[1]
        cap = target if hard == resource.RLIM_INFINITY else min(hard, target)
        resource.setrlimit(key, (cap, cap))
    if sys.platform.startswith("linux"):
        resource.setrlimit(resource.RLIMIT_AS, (1024**3, 1024**3))


def native(program, args, data):
    # Pass bytes via stdin. No attachment name or document contents become arguments.
    executable = shutil.which(program, path="/usr/bin:/opt/homebrew/bin:/usr/local/bin")
    if not executable:
        raise ValueError(f"Install {program} before analyzing this format.")
    with tempfile.TemporaryDirectory() as root, tempfile.TemporaryFile() as out:
        try:
            subprocess.run(
                [executable, *args], input=data, cwd=root, stdout=out,
                stderr=subprocess.DEVNULL, timeout=18, check=True, preexec_fn=limits,
                env={"HOME": root, "TMPDIR": root, "OMP_THREAD_LIMIT": "1",
                     "PATH": "/usr/bin:/bin", "LANG": "C"},
            )
        except subprocess.SubprocessError:
            raise ValueError(f"{program} failed or exceeded its resource limit.") from None
        out.seek(0)
        return out.read(MAX_OUTPUT)


def ocr(data):
    if not data.startswith((PNG, b"\xff\xd8\xff")):
        raise ValueError("Expected PNG or JPEG input.")
    return native("tesseract", ["stdin", "stdout", "-l", "eng", "--psm", "6"], data).decode()


def docx(data):
    # Never extract a ZIP member to disk or follow relationships.
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        item = archive.getinfo("word/document.xml")
        if item.file_size > 2_000_000 or item.flag_bits & 1:
            raise ValueError("Large or encrypted document.")
        xml = archive.read(item).decode("utf-8-sig")
    if "<!" in xml or "\0" in xml:
        raise ValueError("Unsupported XML declarations.")
    root = ElementTree.fromstring(xml)
    ns = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
    parts = []
    for node in root.iter():
        if node.tag == ns + "p":
            parts.append("\n")
        if node.tag == ns + "t":
            parts.append(node.text or "")
    return "".join(parts)


def extract(path, force_ocr=False):
    if path.is_symlink() or not path.is_file():
        raise ValueError("Choose a regular file.")
    with path.open("rb") as handle:
        data = handle.read(MAX_INPUT + 1)
    if not data or len(data) > MAX_INPUT:
        raise ValueError("Expected a nonempty document up to 8 MiB.")
    suffix = path.suffix.lower()
    if suffix == ".pdf" and data.startswith(b"%PDF-"):
        if not force_ocr:
            text = native("pdftotext", ["-l", "20", "-enc", "UTF-8", "-", "-"], data).decode()
            if text.strip():
                return text, "PDF text, first 20 pages at most"
        pages = []
        for page in ("1", "2", "3"):
            try:
                image = native("pdftoppm", ["-f", page, "-l", page, "-singlefile",
                                             "-scale-to", "1800", "-png", "-"], data)
            except ValueError:
                if pages:
                    break
                raise
            pages.append(ocr(image))
        return "\n".join(pages), f"OCR of {len(pages)} PDF page(s)"
    if suffix in {".png", ".jpg", ".jpeg"}:
        return ocr(data), "Image OCR"
    if suffix == ".docx":
        return docx(data), "DOCX paragraphs"
    if suffix in {".txt", ".md", ".csv"} and b"\0" not in data:
        return data.decode("utf-8-sig"), "UTF-8 text"
    raise ValueError("Unsupported file type or invalid signature.")


def analyze(text, search=""):
    lines = [" ".join(s.split()) for s in re.split(r"\n+|(?<=[.!?])\s+", text[:MAX_TEXT]) if s.strip()]
    if not lines:
        raise ValueError("No readable text found.")
    words = [set(re.findall(r"\b\w{4,}\b", s.lower())) for s in lines]
    freq = collections.Counter(w for row in words for w in row)
    ranks = sorted(range(len(lines)), key=lambda i:
                   -sum(freq[w] for w in words[i]) / max(1, len(words[i]))**0.5)
    result = {
        "characters_truncated": len(text) > MAX_TEXT,
        "summary": [lines[i][:400] for i in sorted(ranks[:3])],
    }
    for label, pattern in [
        ("deadlines", r"\b(due|deadline|before|expires?|no later than|by (?:\d|mon|tue|wed|thu|fri|sat|sun|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec))"),
        ("requirements", r"\b(submit|must|require\w*|deliver\w*|attach|complete|assignment)\b"),
        ("billing", r"\b(invoice|receipt|subtotal|total|amount|paid|balance|tax|currency)\b"),
    ]:
        result[label] = [line[:400] for line in lines if re.search(pattern, line, re.I)][:20]
    if search:
        key = search.lower()
        matches = []
        for i, line in enumerate(lines, 1):
            start = line.lower().find(key)
            if start >= 0:
                matches.append({"segment": i, "excerpt": line[max(0, start-120):start+250]})
                if len(matches) == 20:
                    break
        result["matches"] = matches
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("file", type=Path)
    parser.add_argument("--search", default="")
    parser.add_argument("--ocr", action="store_true", help="Force OCR for a scanned PDF")
    args = parser.parse_args()
    try:
        text, source = extract(args.file, args.ocr)
        print(json.dumps({"source": source, **analyze(text, args.search)}, indent=2))
    except (UnicodeError, KeyError, OSError, ElementTree.ParseError, zipfile.BadZipFile,
            NotImplementedError, RuntimeError):
        parser.error("Unreadable file. Check docs/ai.md for supported formats.")
    except ValueError as exc:
        parser.error(str(exc))


if __name__ == "__main__":
    main()
