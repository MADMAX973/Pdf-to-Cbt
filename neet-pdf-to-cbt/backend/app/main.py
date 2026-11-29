from pathlib import Path
from threading import Lock
from uuid import uuid4
import json
import os
import re
import shutil
import time

import pymupdf
from fastapi import FastAPI, UploadFile, File, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from .answerkey import add_key_routes
from .attempts import add_attempt_routes
from .extractor import extract

BASE = Path(__file__).resolve().parents[1]
DATA = BASE / "data"
UPLOADS, RENDERS, PAPERS = DATA / "uploads", DATA / "renders", DATA / "papers"
for folder in (UPLOADS, RENDERS, PAPERS):
    folder.mkdir(parents=True, exist_ok=True)

MAX_PDF_BYTES = 100 * 1024 * 1024
PAPER_ID = re.compile(r"[0-9a-f]{12}")
# A line starting like "12." or "12)". Only a rough hint, not question extraction.
QUESTION_LABEL = re.compile(r"(?m)^\s*(\d{1,3})[.)]\s+")

app = FastAPI(title="PDF to CBT API", version="0.7.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173"],
    allow_credentials=True, allow_methods=["*"], allow_headers=["*"],
)
# Only rendered pages are public. Uploaded PDFs are not served.
app.mount("/files/renders", StaticFiles(directory=RENDERS), name="renders")


# One JSON file per paper in data/papers. The lock stops two quick taps
# from overwriting each other's changes.
LOCK = Lock()


def record_path(paper_id):
    return PAPERS / f"{paper_id}.json"


def load_record(paper_id):
    if not PAPER_ID.fullmatch(paper_id) or not record_path(paper_id).is_file():
        raise HTTPException(404, "Saved paper not found. Please upload it again.")
    return json.loads(record_path(paper_id).read_text(encoding="utf-8"))


def save_record(record):
    # Write to a temporary file first so a crash cannot leave half a file.
    path = record_path(record["paper_id"])
    temporary = path.with_suffix(".tmp")
    temporary.write_text(json.dumps(record, ensure_ascii=False), encoding="utf-8")
    os.replace(temporary, path)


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
        record = {"paper_id": paper_id, "filename": file.filename,
                  "uploaded_at": int(time.time()), "page_count": len(pages),
                  "pages": pages, "result": None}
        with LOCK:
            save_record(record)
        return record
    except Exception as exc:
        pdf_path.unlink(missing_ok=True)
        for image in RENDERS.glob(f"{paper_id}-page-*.png"):
            image.unlink(missing_ok=True)
        raise HTTPException(422, f"Could not process this PDF: {exc}")


@app.get("/api/papers")
def list_papers():
    papers = []
    for path in PAPERS.glob("*.json"):
        try:
            record = json.loads(path.read_text(encoding="utf-8"))
            questions = (record["result"] or {}).get("questions", [])
            kept = [q for q in questions if not q["removed"]]
            papers.append({
                "paper_id": record["paper_id"],
                "filename": record["filename"],
                "uploaded_at": record["uploaded_at"],
                "page_count": record["page_count"],
                "question_count": len(kept) if record["result"] else None,
                "review_count": sum(q["needs_review"] for q in kept),
            })
        except (OSError, ValueError, KeyError):
            continue  # skip a damaged file instead of breaking the list
    return sorted(papers, key=lambda p: p["uploaded_at"], reverse=True)


@app.get("/api/papers/{paper_id}")
def get_paper(paper_id: str):
    return load_record(paper_id)


@app.delete("/api/papers/{paper_id}")
def delete_paper(paper_id: str):
    with LOCK:
        load_record(paper_id)
        record_path(paper_id).unlink()
        (UPLOADS / f"{paper_id}.pdf").unlink(missing_ok=True)
        for image in RENDERS.glob(f"{paper_id}-page-*.png"):
            image.unlink(missing_ok=True)
        shutil.rmtree(RENDERS / f"{paper_id}-questions", ignore_errors=True)
        delete_attempts(paper_id)
    return {"deleted": paper_id}


# A plain "def" (not async) so a long extraction does not freeze other requests.
@app.post("/api/papers/{paper_id}/extract")
def extract_questions(paper_id: str, last_page: int | None = None):
    record = load_record(paper_id)
    pdf_path = UPLOADS / f"{paper_id}.pdf"
    if not pdf_path.is_file():
        raise HTTPException(404, "The PDF is missing. Please upload it again.")
    page_count = record["page_count"]
    if last_page is not None and not 1 <= last_page <= page_count:
        raise HTTPException(400, f"Last question page must be between 1 and {page_count}.")

    # Work in a temporary folder, so a failed run keeps the earlier results.
    folder = f"{paper_id}-questions"
    temporary = RENDERS / f"{folder}.tmp-{uuid4().hex[:6]}"
    try:
        try:
            result = extract(pdf_path, temporary, last_page)
        except Exception as exc:
            raise HTTPException(422, f"Could not extract questions: {exc}")

        # The version stops the browser showing old images after a second run.
        version = int(time.time() * 1000)
        for question in result["questions"]:
            question["image_urls"] = [f"/files/renders/{folder}/{name}?v={version}"
                                      for name in question["images"]]
            question["removed"] = False
            question["edited"] = False
        result["count"] = len(result["questions"])
        result["last_page"] = last_page

        # A run that finds nothing never replaces saved questions.
        if result["count"]:
            with LOCK:
                record = load_record(paper_id)  # it may have been deleted meanwhile
                shutil.rmtree(RENDERS / folder, ignore_errors=True)
                temporary.rename(RENDERS / folder)
                record["result"] = result
                save_record(record)
                delete_attempts(paper_id)  # old tests refer to the old questions
        return result
    finally:
        shutil.rmtree(temporary, ignore_errors=True)


class QuestionChange(BaseModel):
    needs_review: bool | None = None
    removed: bool | None = None


@app.patch("/api/papers/{paper_id}/questions/{question_id}")
def change_question(paper_id: str, question_id: int, change: QuestionChange):
    with LOCK:
        record = load_record(paper_id)
        for question in (record["result"] or {}).get("questions", []):
            if question["id"] == question_id:
                if change.needs_review is not None:
                    question["needs_review"] = change.needs_review
                if change.removed is not None:
                    question["removed"] = change.removed
                question["edited"] = True
                save_record(record)
                return question
    raise HTTPException(404, "Question not found.")


delete_attempts = add_attempt_routes(app, DATA, load_record)
add_key_routes(app, load_record, save_record, LOCK, UPLOADS)
