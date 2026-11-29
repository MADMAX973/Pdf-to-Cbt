from pathlib import Path
from uuid import uuid4
import re
import shutil
import time

import pymupdf
from fastapi import FastAPI, UploadFile, File, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

from .extractor import extract

BASE = Path(__file__).resolve().parents[1]
DATA = BASE / "data"
UPLOADS, RENDERS = DATA / "uploads", DATA / "renders"
for folder in (UPLOADS, RENDERS):
    folder.mkdir(parents=True, exist_ok=True)

MAX_PDF_BYTES = 100 * 1024 * 1024
PAPER_ID = re.compile(r"[0-9a-f]{12}")
# A line starting like "12." or "12)". Only a rough hint, not question extraction.
QUESTION_LABEL = re.compile(r"(?m)^\s*(\d{1,3})[.)]\s+")

app = FastAPI(title="PDF to CBT API", version="0.4.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173"],
    allow_credentials=True, allow_methods=["*"], allow_headers=["*"],
)
# Only rendered pages are public. Uploaded PDFs are not served.
app.mount("/files/renders", StaticFiles(directory=RENDERS), name="renders")


@app.get("/api/health")
def health():
    return {"status": "ok"}


@app.post("/api/papers")
async def upload_paper(file: UploadFile = File(...)):
    if not file.filename or not file.filename.lower().endswith(".pdf"):
        raise HTTPException(400, "Please upload a PDF file.")
    raw = await file.read()
    if len(raw) > MAX_PDF_BYTES:
        raise HTTPException(413, "PDF exceeds the 100 MB limit.")
    if not raw.startswith(b"%PDF"):
        raise HTTPException(400, "The uploaded file does not appear to be a valid PDF.")

    paper_id = uuid4().hex[:12]
    pdf_path = UPLOADS / f"{paper_id}.pdf"
    pdf_path.write_bytes(raw)
    try:
        pages = []
        with pymupdf.open(pdf_path) as doc:
            for number, page in enumerate(doc, start=1):
                pix = page.get_pixmap(matrix=pymupdf.Matrix(1.5, 1.5), alpha=False)
                name = f"{paper_id}-page-{number}.png"
                pix.save(RENDERS / name)
                text = page.get_text("text")
                pages.append({
                    "page_number": number,
                    "image_url": f"/files/renders/{name}",
                    "text_available": bool(text.strip()),
                    "detected_question_numbers": [int(n) for n in QUESTION_LABEL.findall(text)],
                })
        if not pages:
            raise ValueError("The PDF has no pages.")
        return {"paper_id": paper_id, "filename": file.filename,
                "page_count": len(pages), "pages": pages}
    except Exception as exc:
        pdf_path.unlink(missing_ok=True)
        for image in RENDERS.glob(f"{paper_id}-page-*.png"):
            image.unlink(missing_ok=True)
        raise HTTPException(422, f"Could not process this PDF: {exc}")


# A plain "def" (not async) so a long extraction does not freeze other requests.
@app.post("/api/papers/{paper_id}/extract")
def extract_questions(paper_id: str, last_page: int | None = None):
    pdf_path = UPLOADS / f"{paper_id}.pdf"
    if not PAPER_ID.fullmatch(paper_id) or not pdf_path.is_file():
        raise HTTPException(404, "Paper not found. Please upload it again.")
    with pymupdf.open(pdf_path) as doc:
        page_count = doc.page_count
    if last_page is not None and not 1 <= last_page <= page_count:
        raise HTTPException(400, f"Last question page must be between 1 and {page_count}.")

    # Each paper has its own folder, replaced on every run.
    folder = f"{paper_id}-questions"
    out_dir = RENDERS / folder
    shutil.rmtree(out_dir, ignore_errors=True)
    try:
        result = extract(pdf_path, out_dir, last_page)
    except Exception as exc:
        shutil.rmtree(out_dir, ignore_errors=True)
        raise HTTPException(422, f"Could not extract questions: {exc}")

    # The version stops the browser showing old images after a second run.
    version = int(time.time() * 1000)
    for question in result["questions"]:
        question["image_urls"] = [f"/files/renders/{folder}/{name}?v={version}"
                                  for name in question["images"]]
    return {"paper_id": paper_id, "count": len(result["questions"]), **result}
