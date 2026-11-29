"""Answer keys: saving them, reading a printed key from the PDF, and scoring.

Answers only ever come from the user or from a table printed in the PDF.
Nothing here works out or guesses an answer.
"""
import re

import pymupdf
from fastapi import HTTPException
from pydantic import BaseModel

from .extractor import END_HEADINGS, SUBJECTS, group_lines

QUESTION_ROW = {"Q", "Q.", "QUE", "QUE.", "QUES", "QUES."}
ANSWER_ROW = {"A", "A.", "ANS", "ANS."}


def read_key_rows(pages):
    """pages: one list of words per PDF page, word = (x0, top, x1, bottom, text).

    Reads tables made of a "Q." row above an "A." row, after an "Answer Key"
    heading. Each answer is matched to the number above it by position, so an
    empty cell cannot shift the others. Returns (entries, pages_used).
    """
    entries, used = [], []
    started, subject, numbers = False, None, None
    for page_number, words in enumerate(pages, start=1):
        found_here = False
        for line in group_lines(words):
            title = line["text"].strip().upper()
            if title in END_HEADINGS:
                started = True
                continue
            if not started:
                continue
            if title in SUBJECTS:
                subject = title.title()
                continue
            first, rest = line["words"][0][4].upper(), line["words"][1:]
            if first in QUESTION_ROW and rest and all(w[4].isdigit() for w in rest):
                numbers = [((w[0] + w[2]) / 2, int(w[4])) for w in rest]
                found_here = True
            elif first in ANSWER_ROW and numbers:
                cells = {}
                for w in rest:
                    centre = (w[0] + w[2]) / 2
                    nearest = min(range(len(numbers)), key=lambda i: abs(numbers[i][0] - centre))
                    cells.setdefault(nearest, []).append(w[4])
                for i, (_, number) in enumerate(numbers):
                    value = " ".join(cells.get(i, []))
                    entries.append({"number": number, "subject": subject, "value": value})
                numbers = None
                found_here = True
        if found_here:
            used.append(page_number)
        elif entries:
            break  # the table has ended; solutions usually follow
    return entries, used


def match_key(entries, questions):
    """Pair printed key entries with extracted questions, or refuse.

    A wrong pairing would give a wrong score, so anything unclear is rejected.
    """
    if not entries:
        raise ValueError('No answer key table was found. It needs an "Answer Key" heading '
                         'above rows of "Q." and "A.".')
    if len(entries) != len(questions):
        raise ValueError(f"The printed key lists {len(entries)} answers but {len(questions)} "
                         "questions were extracted, so they cannot be matched safely. "
                         "Extract the whole paper, or enter the key yourself.")
    numbers = [e["number"] for e in entries]
    same_numbers = numbers == [q["printed_number"] for q in questions]
    if not same_numbers and numbers != list(range(1, len(questions) + 1)):
        raise ValueError("The numbering in the printed key does not line up with the "
                         "extracted questions. Enter the key yourself.")
    for entry, question in zip(entries, questions):
        if entry["subject"] and question["subject"] != "Unknown" and entry["subject"] != question["subject"]:
            raise ValueError("The subjects in the printed key do not line up with the "
                             "extracted questions. Enter the key yourself.")
    key, unreadable = {}, []
    for entry, question in zip(entries, questions):
        value = entry["value"].strip("() .")
        if value in ("1", "2", "3", "4"):
            key[str(question["id"])] = int(value)
        else:
            unreadable.append({"id": question["id"], "printed": entry["value"]})
    return key, unreadable


def score(attempt, key):
    """+4 correct, -1 wrong, 0 unanswered. Questions without a key are not scored."""
    marks = {"correct": 0, "wrong": 0, "unanswered": 0, "unscored": 0}
    for question_id in attempt["question_ids"]:
        right = key.get(str(question_id))
        chosen = attempt["answers"].get(str(question_id))
        if right is None:
            marks["unscored"] += 1
        elif chosen is None:
            marks["unanswered"] += 1
        elif chosen == right:
            marks["correct"] += 1
        else:
            marks["wrong"] += 1
    keyed = len(attempt["question_ids"]) - marks["unscored"]
    if not keyed:
        return None
    return {**marks, "score": 4 * marks["correct"] - marks["wrong"], "max": 4 * keyed}


class Key(BaseModel):
    key: dict[str, int]  # question id -> correct option 1 to 4


def add_key_routes(app, load_paper, save_paper, lock, uploads):
    def questions_of(record):
        questions = (record["result"] or {}).get("questions", [])
        if not questions:
            raise HTTPException(400, "Extract the questions first.")
        return questions

    @app.get("/api/papers/{paper_id}/key")
    def get_key(paper_id: str):
        return {"key": (load_paper(paper_id)["result"] or {}).get("key", {})}

    @app.post("/api/papers/{paper_id}/key")
    def save_key(paper_id: str, new: Key):
        with lock:
            record = load_paper(paper_id)
            ids = {str(q["id"]) for q in questions_of(record)}
            if any(k not in ids or v not in (1, 2, 3, 4) for k, v in new.key.items()):
                raise HTTPException(400, "The key has an unknown question or option.")
            record["result"]["key"] = new.key
            save_paper(record)
        return {"key": new.key}

    # Only proposes a key. The user checks it and then saves it.
    @app.post("/api/papers/{paper_id}/key/read")
    def read_key(paper_id: str):
        record = load_paper(paper_id)
        questions = questions_of(record)
        pdf_path = uploads / f"{paper_id}.pdf"
        if not pdf_path.is_file():
            raise HTTPException(404, "The PDF is missing. Please upload it again.")
        with pymupdf.open(pdf_path) as doc:
            entries, pages = read_key_rows(
                [tuple(w[:5]) for w in page.get_text("words")] for page in doc)
        try:
            key, unreadable = match_key(entries, questions)
        except ValueError as exc:
            raise HTTPException(422, str(exc))
        return {"key": key, "unreadable": unreadable, "pages": pages}
