"""Test attempts: Practice Mode and Exam Mode.

One JSON file per attempt in data/attempts. The server owns the exam clock, so
refreshing, leaving or changing the device clock does not add time.
Answers are only marked after submitting, and only if the paper has a key.
"""
import json
import os
import re
import time
from threading import Lock
from uuid import uuid4

from fastapi import HTTPException
from pydantic import BaseModel

from .answerkey import score

ID = re.compile(r"[0-9a-f]{12}")
GRACE = 15  # seconds allowed for the automatic submit to arrive


class NewAttempt(BaseModel):
    mode: str                    # "practice" or "exam"
    subject: str | None = None   # None means all subjects
    timer: str = "off"           # practice only: "off", "stopwatch", "countdown"
    minutes: int | None = None


class Progress(BaseModel):
    answers: dict[str, int]      # question id -> option 1 to 4
    marked: list[int]
    visited: list[int]
    current: int                 # position in the test, from 0
    elapsed: int                 # seconds spent (used by practice)


def add_attempt_routes(app, data_dir, load_paper):
    """Add the routes and return a function that deletes a paper's attempts."""
    folder = data_dir / "attempts"
    folder.mkdir(parents=True, exist_ok=True)
    lock = Lock()

    def save(attempt):
        path = folder / f"{attempt['attempt_id']}.json"
        temporary = path.with_suffix(".tmp")
        temporary.write_text(json.dumps(attempt, ensure_ascii=False), encoding="utf-8")
        os.replace(temporary, path)

    def finish(attempt, when):
        attempt["submitted_at"] = when
        if attempt["mode"] == "exam":
            attempt["elapsed"] = int(when - attempt["created_at"])
        save(attempt)

    def expired(attempt, grace=0):
        return (attempt["mode"] == "exam" and not attempt["submitted_at"]
                and time.time() >= attempt["deadline"] + grace)

    def load(attempt_id):
        path = folder / f"{attempt_id}.json"
        if not ID.fullmatch(attempt_id) or not path.is_file():
            raise HTTPException(404, "Test not found. It may have been deleted.")
        return json.loads(path.read_text(encoding="utf-8"))

    def key_of(paper_id):
        try:
            return (load_paper(paper_id)["result"] or {}).get("key", {})
        except HTTPException:
            return {}

    def view(attempt):
        """What the browser receives, with the time left worked out here."""
        remaining = None
        if attempt["mode"] == "exam" and not attempt["submitted_at"]:
            remaining = max(0, attempt["deadline"] - time.time())
        # The key leaves the server only once the test has been submitted.
        key = key_of(attempt["paper_id"]) if attempt["submitted_at"] else {}
        return {**attempt, "remaining": remaining,
                "key": {str(i): key[str(i)] for i in attempt["question_ids"] if str(i) in key},
                "score": score(attempt, key)}

    def of_paper(paper_id):
        for path in folder.glob("*.json"):
            try:
                attempt = json.loads(path.read_text(encoding="utf-8"))
                if attempt["paper_id"] == paper_id:
                    yield attempt
            except (OSError, ValueError, KeyError):
                continue  # skip a damaged file

    def apply(attempt, progress):
        ids = set(attempt["question_ids"])
        attempt["answers"] = {k: v for k, v in progress.answers.items()
                              if k.isdigit() and int(k) in ids and 1 <= v <= 4}
        attempt["marked"] = [i for i in progress.marked if i in ids]
        attempt["visited"] = [i for i in progress.visited if i in ids]
        attempt["current"] = min(max(progress.current, 0), len(ids) - 1)
        if attempt["mode"] == "practice":
            attempt["elapsed"] = max(attempt["elapsed"], progress.elapsed)

    def delete_for_paper(paper_id):
        with lock:
            for attempt in list(of_paper(paper_id)):
                (folder / f"{attempt['attempt_id']}.json").unlink(missing_ok=True)

    @app.post("/api/papers/{paper_id}/attempts")
    def start(paper_id: str, new: NewAttempt):
        paper = load_paper(paper_id)
        if new.mode not in ("practice", "exam") or new.timer not in ("off", "stopwatch", "countdown"):
            raise HTTPException(400, "Unknown test setting.")
        timed = new.mode == "exam" or new.timer == "countdown"
        if timed and not (new.minutes and 1 <= new.minutes <= 600):
            raise HTTPException(400, "Enter the time in minutes (1 to 600).")
        questions = [
            {k: q[k] for k in ("id", "printed_number", "subject", "image_urls")}
            for q in (paper["result"] or {}).get("questions", [])
            if not q["removed"] and new.subject in (None, q["subject"])
        ]
        if not questions:
            raise HTTPException(400, "There are no questions to test. Extract the paper first.")
        with lock:
            if any(not a["submitted_at"] and not expired(a) for a in of_paper(paper_id)):
                raise HTTPException(409, "Finish or discard the unfinished test first.")
            now = time.time()
            attempt = {
                "attempt_id": uuid4().hex[:12],
                "paper_id": paper_id,
                "filename": paper["filename"],
                "mode": new.mode,
                "subject": new.subject,
                "timer": "countdown" if new.mode == "exam" else new.timer,
                "minutes": new.minutes if timed else None,
                "created_at": now,
                "deadline": now + new.minutes * 60 if new.mode == "exam" else None,
                "submitted_at": None,
                "questions": questions,
                "question_ids": [q["id"] for q in questions],
                "answers": {}, "marked": [], "visited": [], "current": 0, "elapsed": 0,
            }
            save(attempt)
        return view(attempt)

    @app.get("/api/papers/{paper_id}/attempts")
    def list_attempts(paper_id: str):
        key = key_of(load_paper(paper_id)["paper_id"])
        rows = []
        with lock:
            for a in list(of_paper(paper_id)):
                if expired(a):
                    finish(a, a["deadline"])
                rows.append({
                    "attempt_id": a["attempt_id"], "mode": a["mode"], "subject": a["subject"],
                    "created_at": a["created_at"], "submitted": bool(a["submitted_at"]),
                    "attempted": len(a["answers"]), "total": len(a["question_ids"]),
                    "score": score(a, key) if a["submitted_at"] else None,
                })
        return sorted(rows, key=lambda r: r["created_at"], reverse=True)

    @app.get("/api/attempts/{attempt_id}")
    def get_attempt(attempt_id: str):
        with lock:
            attempt = load(attempt_id)
            if expired(attempt):
                finish(attempt, attempt["deadline"])
        return view(attempt)

    @app.post("/api/attempts/{attempt_id}/progress")
    def save_progress(attempt_id: str, progress: Progress):
        with lock:
            attempt = load(attempt_id)
            if expired(attempt, GRACE):
                finish(attempt, attempt["deadline"])
            if attempt["submitted_at"]:
                raise HTTPException(409, "This test has already been submitted.")
            apply(attempt, progress)
            save(attempt)
        return {"saved": True}

    @app.post("/api/attempts/{attempt_id}/submit")
    def submit(attempt_id: str, progress: Progress):
        with lock:
            attempt = load(attempt_id)
            if not attempt["submitted_at"]:
                if expired(attempt, GRACE):
                    finish(attempt, attempt["deadline"])  # keep what was saved in time
                else:
                    apply(attempt, progress)
                    now = time.time()
                    finish(attempt, min(now, attempt["deadline"] or now))
        return view(attempt)

    @app.delete("/api/attempts/{attempt_id}")
    def discard(attempt_id: str):
        with lock:
            load(attempt_id)
            (folder / f"{attempt_id}.json").unlink()
        return {"deleted": attempt_id}

    return delete_for_paper
