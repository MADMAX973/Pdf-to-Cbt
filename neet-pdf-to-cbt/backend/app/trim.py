"""Cut the blank space off the right of question images, so text looks larger
on a phone. Only blank (white) columns are removed.

New extractions do this automatically. For papers extracted earlier, run once
from the backend folder:
    python -m app.trim
"""
import os
import re
from pathlib import Path

from PIL import Image

MARGIN = 12       # blank pixels kept after the last mark
MIN_WIDTH = 640   # so that very short questions are not blown up
INK = 250         # greyscale values below this count as a mark


def ink_right(image):
    """The x position just after the right-most mark."""
    box = image.convert("L").point(lambda v: 255 if v < INK else 0).getbbox()
    return box[2] if box else 0


def trim_question(paths):
    """Trim the parts of one question to a shared width. True if anything changed."""
    images = []
    for path in paths:
        with Image.open(path) as image:
            images.append(image.convert("RGB"))
    width = max(MIN_WIDTH, max(ink_right(i) for i in images) + MARGIN)
    changed = False
    for path, image in zip(paths, images):
        if image.width <= width:
            continue
        temporary = path.with_name(path.name + ".tmp")
        image.crop((0, 0, width, image.height)).save(temporary, format="PNG")
        os.replace(temporary, path)
        changed = True
    return changed


def trim_folder(folder):
    questions = {}
    for path in sorted(folder.glob("q*.png")):
        match = re.fullmatch(r"(q\d+)-\d+\.png", path.name)
        if match:
            questions.setdefault(match.group(1), []).append(path)
    return sum(trim_question(paths) for paths in questions.values()), len(questions)


def main():
    renders = Path(__file__).resolve().parents[1] / "data" / "renders"
    folders = sorted(renders.glob("*-questions"))
    if not folders:
        print("No extracted papers found.")
    for folder in folders:
        changed, total = trim_folder(folder)
        print(f"{folder.name}: trimmed {changed} of {total} questions")


if __name__ == "__main__":
    main()
