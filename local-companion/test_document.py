import shutil
import zipfile

import pytest

from document import extract, analyze


def test_docx_and_search(tmp_path):
    path = tmp_path / "assignment.docx"
    with zipfile.ZipFile(path, "w") as z:
        z.writestr("word/document.xml", """
        <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
        <w:p><w:t>Submit the assignment by 2027-10-02.</w:t></w:p>
        <w:p><w:t>Invoice amount USD 12.00</w:t></w:p></w:document>""")
        z.writestr("../../unsafe", "Should not be extracted")
    text, _ = extract(path)
    report = analyze(text, "AMOUNT")
    assert report["deadlines"] == report["requirements"] == ["Submit the assignment by 2027-10-02."]
    assert report["matches"][0]["excerpt"] == report["billing"][0]


def test_reject_unsafe_input(tmp_path):
    path = tmp_path / "image.png"
    path.write_text("/etc/passwd")
    with pytest.raises(ValueError):
        extract(path)
    path = tmp_path / "unsafe.docx"
    with zipfile.ZipFile(path, "w") as z:
        z.writestr("word/document.xml", '<!DOCTYPE bad><bad/>')
    with pytest.raises(ValueError):
        extract(path)


def make_pdf(path):
    stream = b"BT /F1 28 Tf 40 680 Td (Deadline 2027-01-25) Tj ET"
    objects = [
        b"<< /Type /Catalog /Pages 2 0 R >>",
        b"<< /Type /Pages /Count 1 /Kids [3 0 R] >>",
        b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
        b"<< /Length %d >>\nstream\n" % len(stream) + stream + b"\nendstream",
    ]
    raw = b"%PDF-1.4\n"
    xref = b"xref\n0 6\n0000000000 65535 f \n"
    for i, obj in enumerate(objects, 1):
        xref += b"%010d 00000 n \n" % len(raw)
        raw += b"%d 0 obj\n" % i + obj + b"\nendobj\n"
    path.write_bytes(raw + xref + b"trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF" % len(raw))


@pytest.mark.parametrize("ocr", [False, True])
def test_pdf(tmp_path, ocr):
    for tool in (["pdftoppm", "tesseract"] if ocr else ["pdftotext"]):
        if not shutil.which(tool):
            pytest.skip(tool + " unavailable")
    path = tmp_path / "deadline.pdf"
    make_pdf(path)
    text, _ = extract(path, ocr)
    assert "2027-01-25" in analyze(text)["deadlines"][0]
