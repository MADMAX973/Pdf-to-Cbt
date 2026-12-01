"""Cut the blank space off the right of question images, so text looks larger
on a phone. Only blank (white) columns are removed.
"""
import os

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

