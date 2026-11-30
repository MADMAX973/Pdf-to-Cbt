"""Find the questions in a question-paper PDF and save an image of each one.

Run from the backend folder:
    python -m app.extractor                 # newest uploaded paper
    python -m app.extractor some-paper.pdf

Tuned for one-column papers with questions written "1)" and options "(1)" to "(4)".
Images are the source of truth; extracted text can miss equations drawn as pictures.
"""
import json
import re
import sys
from collections import Counter
from pathlib import Path

from .trim import trim_question

QUESTION = re.compile(r"^(\d{1,3})\)")
OPTION = re.compile(r"^\(([1-4])\)")
SUBJECTS = {"PHYSICS", "CHEMISTRY", "BIOLOGY", "BOTANY", "ZOOLOGY"}
END_HEADINGS = {"ANSWER KEY", "ANSWER KEYS"}
ZOOM = 2.0  # crop resolution (2.0 = 144 dpi)

# A box is (x0, top, x1, bottom). A word is (x0, top, x1, bottom, text).
# An item is (page_index, box, kind, text).


def group_lines(words):
    """Group words into reading-order lines."""
    lines = []
    for w in sorted(words, key=lambda w: ((w[1] + w[3]) / 2, w[0])):
        if lines:
            top, bottom = lines[-1]["top"], lines[-1]["bottom"]
            if min(bottom, w[3]) - max(top, w[1]) > 0.5 * min(w[3] - w[1], bottom - top):
                lines[-1]["words"].append(w)
                lines[-1]["bottom"] = max(bottom, w[3])
                continue
        lines.append({"top": w[1], "bottom": w[3], "words": [w]})
    for line in lines:
        line["words"].sort(key=lambda w: w[0])
        line["text"] = " ".join(w[4] for w in line["words"])
    return lines


def left_column(markers):
    """The x position where most markers of one kind start."""
    common = Counter(round(m["box"][0]) for m in markers if m["box"][0] < 120)
    return common.most_common(1)[0][0] if common else None


def start_of(marker, items, floor):
    """Where a question or option begins: a tall equation or picture beside the
    marker can start higher than the marker itself. `floor` is the previous marker."""
    page, (_, top, _, bottom) = marker["page"], marker["box"]
    start = top
    for p, box, _, _ in items:
        if p == page and box[1] < bottom and box[3] > top:
            if (page, (box[1] + box[3]) / 2) > floor:
                start = min(start, box[1])
    return (page, start - 0.5)


def position(item):
    page, box = item[0], item[1]
    return (page, (box[1] + box[3]) / 2)


def text_of(items):
    by_page = {}
    for page, box, kind, text in items:
        if kind == "word":
            by_page.setdefault(page, []).append((*box, text))
    return " ".join(line["text"] for page in sorted(by_page) for line in group_lines(by_page[page]))


def build_questions(pages):
    """pages: [{"width", "height", "words", "pictures", "drawings"}]"""
    items, q_marks, o_marks, subject_at = [], [], [], []
    end = (len(pages), 0)
    scanned = []

    for p, page in enumerate(pages):
        if not page["words"]:
            scanned.append(p + 1)
        headings = []
        for line in group_lines(page["words"]):
            title = line["text"].strip().upper()
            if title in SUBJECTS:
                subject_at.append(((p, line["top"]), title.title()))
                headings.append((line["top"], line["bottom"]))
            elif title in END_HEADINGS and q_marks and end[0] == len(pages):
                end = (p, line["top"] - 1)

        def in_heading(box):
            return any(box[1] < b and box[3] > t for t, b in headings)

        for w in page["words"]:
            box = tuple(w[:4])
            if in_heading(box):
                continue
            items.append((p, box, "word", w[4]))
            for regex, marks in ((QUESTION, q_marks), (OPTION, o_marks)):
                match = regex.match(w[4])
                if match:
                    marks.append({"page": p, "box": box, "number": int(match.group(1))})
        page_area = page["width"] * page["height"]
        for kind in ("picture", "drawing"):
            for box in page[kind + "s"]:
                area = max(0, box[2] - box[0]) * max(0, box[3] - box[1])
                if area < 0.8 * page_area and not in_heading(box):
                    items.append((p, tuple(box), kind, ""))

    items = [i for i in items if position(i) < end]
    q_x, o_x = left_column(q_marks), None
    q_marks = [m for m in q_marks
               if q_x is not None and abs(m["box"][0] - q_x) <= 1
               and (m["page"], m["box"][1]) < end]
    o_marks = [m for m in o_marks if (m["page"], m["box"][1]) < end]
    o_x = left_column(o_marks)
    o_marks = [m for m in o_marks if o_x is not None and abs(m["box"][0] - o_x) <= 1]
    q_marks.sort(key=lambda m: (m["page"], m["box"][1]))
    if not q_marks:
        return {"questions": [], "scanned_pages": scanned}

    starts, floor = [], (-1, 0)
    for mark in q_marks:
        starts.append(start_of(mark, items, floor))
        floor = (mark["page"], mark["box"][3])
    starts.append(end)

    left = min(i[1][0] for i in items) - 6
    right = max(i[1][2] for i in items) + 6
    questions, previous = [], None

    for n, mark in enumerate(q_marks):
        lo, hi = starts[n], starts[n + 1]
        inside = [i for i in items if lo <= position(i) < hi]
        marks = sorted((m for m in o_marks if lo <= (m["page"], m["box"][1]) < hi),
                       key=lambda m: (m["page"], m["box"][1]))
        problems = []

        # Use the last (1)(2)(3)(4) run: tables above the options can repeat these labels.
        options, first_option = [], hi
        if [m["number"] for m in marks[-4:]] == [1, 2, 3, 4]:
            four = marks[-4:]
            floor = (mark["page"], mark["box"][3])
            option_starts = []
            for m in four:
                option_starts.append(start_of(m, inside, floor))
                floor = (m["page"], m["box"][3])
            option_starts.append(hi)
            first_option = option_starts[0]
            for k in range(4):
                part = [i for i in inside if option_starts[k] <= position(i) < option_starts[k + 1]]
                text = OPTION.sub("", text_of(part).replace(f"({k + 1})", "", 1)).strip()
                options.append({"label": k + 1, "text": text,
                                "has_picture": any(i[2] == "picture" for i in part)})
                if not text and not options[-1]["has_picture"]:
                    problems.append(f"option {k + 1} looks empty")
        else:
            problems.append("could not find options (1) to (4)")

        body = [i for i in inside if position(i) < first_option]
        marker_word = f"{mark['number']})"
        text = text_of(body).replace(marker_word, "", 1).strip()
        if not text and not any(i[2] == "picture" for i in body):
            problems.append("question text looks empty")

        number = mark["number"]
        if previous is not None and number not in (previous + 1, 1):
            problems.append(f"number jumps from {previous} to {number}")
        previous = number

        segments = []
        for p in sorted({i[0] for i in inside}):
            boxes = [i[1] for i in inside if i[0] == p]
            segments.append({"page": p + 1, "box": [
                round(max(0, left), 1),
                round(max(0, min(b[1] for b in boxes) - 4), 1),
                round(min(pages[p]["width"], right), 1),
                round(min(pages[p]["height"], max(b[3] for b in boxes) + 4), 1),
            ]})

        subject = "Unknown"
        for where, name in subject_at:
            if where <= (mark["page"], mark["box"][1]):
                subject = name

        questions.append({
            "id": n + 1,                  # position in the whole paper
            "printed_number": number,     # may restart in each subject
            "subject": subject,
            "text": text,
            "options": options,
            "has_picture": any(i[2] == "picture" for i in inside),
            "segments": segments,
            "needs_review": bool(problems),
            "problems": problems,
            "possible_duplicate_of": None,
        })

    # Flag, never delete. Picture questions are skipped: same words, different figures.
    seen = {}
    for q in questions:
        if q["has_picture"]:
            continue
        key = re.sub(r"\W+", "", (q["text"] + "".join(o["text"] for o in q["options"])).lower())
        if key in seen:
            q["possible_duplicate_of"] = seen[key]
            q["needs_review"] = True
            q["problems"].append(f"looks the same as question {seen[key]}")
        elif key:
            seen[key] = q["id"]

    return {"questions": questions, "scanned_pages": scanned}


def read_pages(doc, last_page=None):
    pages = []
    for number in range(min(last_page or doc.page_count, doc.page_count)):
        page = doc[number]
        drawings = [tuple(d["rect"]) for d in page.get_drawings()
                    if not (d["type"] == "f" and d.get("fill") == (1.0, 1.0, 1.0))]
        pages.append({
            "width": page.rect.width,
            "height": page.rect.height,
            "words": [tuple(w[:5]) for w in page.get_text("words")],
            "pictures": [tuple(i["bbox"]) for i in page.get_image_info()],
            "drawings": drawings,
        })
    return pages


def extract(pdf_path, out_dir, last_page=None):
    """Write questions.json and one PNG per question part into out_dir.

    Pages after last_page are ignored. An "Answer Key" heading still ends the
    questions if it comes earlier.
    """
    import pymupdf

    out_dir = Path(out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    with pymupdf.open(pdf_path) as doc:
        result = build_questions(read_pages(doc, last_page))
        for q in result["questions"]:
            q["images"] = []
            for part, segment in enumerate(q["segments"], start=1):
                name = f"q{q['id']:03d}-{part}.png"
                pix = doc[segment["page"] - 1].get_pixmap(
                    matrix=pymupdf.Matrix(ZOOM, ZOOM),
                    clip=pymupdf.Rect(segment["box"]), alpha=False)
                pix.save(out_dir / name)
                q["images"].append(name)
            trim_question([out_dir / name for name in q["images"]])
    (out_dir / "questions.json").write_text(
        json.dumps(result, ensure_ascii=False, indent=1), encoding="utf-8")
    return result


def report(result):
    questions = result["questions"]
    flagged = [q for q in questions if q["needs_review"]]
    print(f"Questions found : {len(questions)}")
    for subject, count in Counter(q["subject"] for q in questions).items():
        print(f"  {subject:<12}: {count}")
    print(f"With pictures   : {sum(q['has_picture'] for q in questions)}")
    print(f"Across 2+ pages : {sum(len(q['segments']) > 1 for q in questions)}")
    print(f"Need review     : {len(flagged)}")
    for q in flagged[:15]:
        print(f"  #{q['id']} ({q['subject']} {q['printed_number']}): {'; '.join(q['problems'])}")
    if result["scanned_pages"]:
        print(f"Pages with no text (need OCR, not supported yet): {result['scanned_pages']}")


def main():
    data = Path(__file__).resolve().parents[1] / "data"
    if len(sys.argv) > 1:
        pdf = Path(sys.argv[1])
    else:
        uploads = sorted((data / "uploads").glob("*.pdf"), key=lambda f: f.stat().st_mtime)
        if not uploads:
            sys.exit("No uploaded paper found. Upload one in the app first.")
        pdf = uploads[-1]
    out_dir = data / "extract-test"
    for old in out_dir.glob("q*.png"):
        old.unlink()
    print(f"Reading {pdf.name}")
    report(extract(pdf, out_dir))
    print(f"Images saved in {out_dir}")


if __name__ == "__main__":
    main()
