// Reads PDFs with PDF.js on this device: page previews, words, pictures and
// the question images.
import * as pdfjs from './vendor/pdf.min.mjs';
import {extractQuestions, groupLines, readKey} from './extractor.js';
import {closeEngine, readCrop, readStrip} from './ocr.js';
import {lineAt} from '../markcheck.js';
import {cutQuestions, proposeMarks, readPage} from './scan.js';

pdfjs.GlobalWorkerOptions.workerSrc = new URL('./vendor/pdf.worker.min.mjs', import.meta.url).href;

const ZOOM = 2;         // question images
const PREVIEW = 1.5;    // whole-page previews
const MARGIN = 12;      // blank pixels kept right of the last mark
const MIN_WIDTH = 640;
const INK = 250;
const LABEL = /^\s*(\d{1,3})[.)](\s|$)/;
const OPS = pdfjs.OPS;

const multiply = (m, n) => [
  m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5],
];

function boxOf(matrix, x0, y0, x1, y1) {
  const points = [[x0, y0], [x1, y0], [x0, y1], [x1, y1]].map(([x, y]) =>
    [matrix[0] * x + matrix[2] * y + matrix[4], matrix[1] * x + matrix[3] * y + matrix[5]]);
  const xs = points.map(p => p[0]), ys = points.map(p => p[1]);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

// PDF.js returns runs of text; split them at spaces and join touching pieces.
function wordsFrom(content, viewport) {
  const pieces = [];
  let spaceBefore = true;
  for (const item of content.items) {
    if (item.str === undefined) continue;
    const t = multiply(viewport.transform, item.transform);
    const size = Math.hypot(t[2], t[3]);
    const length = item.str.length;
    for (const match of item.str.matchAll(/\S+|\s+/g)) {
      if (/^\s/.test(match[0])) { spaceBefore = true; continue; }
      const x0 = t[4] + item.width * match.index / length;
      const x1 = t[4] + item.width * (match.index + match[0].length) / length;
      pieces.push({text: match[0], spaceBefore, box: [x0, t[5] - 0.8 * size, x1, t[5] + 0.2 * size]});
      spaceBefore = false;
    }
    if (item.hasEOL) spaceBefore = true;
  }
  const words = [];
  for (const line of groupLines(pieces)) {
    let word = null;
    for (const p of line.words) {
      const gap = word ? p.box[0] - word.box[2] : Infinity;
      if (word && gap < 2 && gap > -4 && !p.spaceBefore) {
        word.text += p.text;
        word.box = [word.box[0], Math.min(word.box[1], p.box[1]), p.box[2], Math.max(word.box[3], p.box[3])];
      } else {
        word = {text: p.text, box: [...p.box]};
        words.push(word);
      }
    }
  }
  return words;
}

// Follows the drawing instructions to find where pictures and lines are.
function graphicsFrom(list, viewport) {
  const pictures = [], drawings = [], stack = [];
  let matrix = viewport.transform, fill = '#000000';
  const save = () => stack.push([matrix, fill]);
  const restore = () => { if (stack.length) [matrix, fill] = stack.pop(); };
  const images = [OPS.paintImageXObject, OPS.paintInlineImageXObject, OPS.paintImageMaskXObject];

  for (let i = 0; i < list.fnArray.length; i++) {
    const fn = list.fnArray[i], args = list.argsArray[i];
    if (fn === OPS.save) save();
    else if (fn === OPS.restore) restore();
    else if (fn === OPS.transform) matrix = multiply(matrix, args);
    else if (fn === OPS.paintFormXObjectBegin) { save(); if (args?.[0]) matrix = multiply(matrix, args[0]); }
    else if (fn === OPS.paintFormXObjectEnd) restore();
    else if (fn === OPS.setFillRGBColor) fill = String(args[0]).toLowerCase();
    else if (images.includes(fn)) pictures.push(boxOf(matrix, 0, 0, 1, 1));
    else if (fn === OPS.constructPath) {
      const [paint, , minMax] = args;
      if (!minMax || paint === OPS.endPath) continue;
      if ((paint === OPS.fill || paint === OPS.eoFill) && fill === '#ffffff') continue;
      drawings.push(boxOf(matrix, minMax[0], minMax[1], minMax[2], minMax[3]));
    }
  }
  return {pictures, drawings};
}

// The x position just after the right-most mark on a canvas.
function inkRight(canvas) {
  const {width, height} = canvas;
  const data = canvas.getContext('2d').getImageData(0, 0, width, height).data;
  for (let x = width - 1; x >= 0; x--) {
    for (let y = 0; y < height; y++) {
      const i = (y * width + x) * 4;
      if (data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114 < INK) return x + 1;
    }
  }
  return 0;
}

// Gives up with a message instead of waiting for ever (a phone short of memory can
// leave a drawing or a save unfinished without any error).
function within(seconds, promise, message) {
  let timer;
  const limit = new Promise((_, reject) => { timer = setTimeout(() => reject(Error(message)), seconds * 1000); });
  return Promise.race([promise, limit]).finally(() => clearTimeout(timer));
}

const toBlob = (canvas, type, quality) => within(30, new Promise((resolve, reject) =>
  canvas.toBlob(b => b ? resolve(b) : reject(Error('Could not save an image (low memory?)')), type, quality)),
  'Saving a page image took too long. The device may be low on memory.');

function newCanvas(width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

async function withDocument(file, work) {
  const task = pdfjs.getDocument({
    data: await file.arrayBuffer(),
    wasmUrl: new URL('./vendor/wasm/', import.meta.url).href,
    standardFontDataUrl: new URL('./vendor/standard_fonts/', import.meta.url).href,
  });
  try {
    return await work(await task.promise);
  } finally {
    await task.destroy();
  }
}

async function renderPage(page, scale, sheet) {
  const viewport = page.getViewport({scale});
  sheet.width = Math.ceil(viewport.width);
  sheet.height = Math.ceil(viewport.height);
  const job = page.render({canvas: sheet, viewport, background: '#ffffff'});
  try {
    await within(60, job.promise, 'Drawing a page took too long. The device may be low on memory.');
  } catch (x) {
    job.cancel();
    throw x;
  }
}

// Used on upload: one preview image per page.
export function previewPages(file, save) {
  return withDocument(file, async doc => {
    const pages = [], sheet = newCanvas(1, 1);
    for (let number = 1; number <= doc.numPages; number++) {
      say(`Page ${number} of ${doc.numPages}`);
      const page = await doc.getPage(number);
      await renderPage(page, PREVIEW, sheet);
      await save(number, await toBlob(sheet, 'image/jpeg', 0.85));
      const words = wordsFrom(await page.getTextContent(), page.getViewport({scale: 1}));
      pages.push({
        page_number: number,
        text_available: words.length > 0,
        detected_question_numbers: groupLines(words).map(l => l.text.match(LABEL))
          .filter(Boolean).map(m => Number(m[1])),
      });
      page.cleanup();
    }
    sheet.width = sheet.height = 0;
    say('');
    return pages;
  });
}

export function findAnswerTable(file) {
  return withDocument(file, async doc => {
    const pages = [];
    for (let number = 1; number <= doc.numPages; number++) {
      const page = await doc.getPage(number);
      pages.push({words: wordsFrom(await page.getTextContent(), page.getViewport({scale: 1}))});
      page.cleanup();
    }
    return readKey(pages);
  });
}

// Finds the questions and calls save(question, blobs) for each one.
export function extractPaper(file, lastPage, save) {
  return withDocument(file, async doc => {
    const pages = [];
    const total = Math.min(lastPage || doc.numPages, doc.numPages);
    for (let number = 1; number <= total; number++) {
      say(`Reading page ${number} of ${total}`);
      const page = await doc.getPage(number);
      const viewport = page.getViewport({scale: 1});
      pages.push({
        width: viewport.width,
        height: viewport.height,
        words: wordsFrom(await page.getTextContent(), viewport),
        ...graphicsFrom(await page.getOperatorList(), viewport),
      });
      page.cleanup();
    }
    const result = extractQuestions(pages);

    // Render one page at a time to keep memory low on a phone.
    const parts = new Map();     // page number -> [{q, part}]
    const canvases = new Map();  // question -> its cut-out parts
    for (const q of result.questions) {
      canvases.set(q, []);
      q.segments.forEach((segment, part) => {
        if (!parts.has(segment.page)) parts.set(segment.page, []);
        parts.get(segment.page).push({q, part});
      });
    }
    const sheet = newCanvas(1, 1);
    const withQuestions = [...parts.keys()].sort((a, b) => a - b);
    for (const number of withQuestions) {
      say(`Saving question images: page ${withQuestions.indexOf(number) + 1} of ${withQuestions.length}`);
      const page = await doc.getPage(number);
      await renderPage(page, ZOOM, sheet);
      for (const {q, part} of parts.get(number)) {
        const [x0, y0, x1, y1] = q.segments[part].box.map(v => v * ZOOM);
        const crop = newCanvas(Math.max(1, Math.round(x1 - x0)), Math.max(1, Math.round(y1 - y0)));
        crop.getContext('2d', {willReadFrequently: true}).drawImage(sheet, -Math.round(x0), -Math.round(y0));
        const mine = canvases.get(q);
        mine[part] = crop;
        // Once all parts exist, trim them to one shared width and compress.
        if (mine.filter(Boolean).length === q.segments.length) {
          const wanted = Math.max(MIN_WIDTH, Math.max(...mine.map(inkRight)) + MARGIN);
          const blobs = [];
          for (const canvas of mine) {
            const trimmed = newCanvas(Math.min(wanted, canvas.width), canvas.height);
            trimmed.getContext('2d').drawImage(canvas, 0, 0);
            blobs.push(await toBlob(trimmed, 'image/png'));
            canvas.width = canvas.height = 0;
            trimmed.width = trimmed.height = 0;
          }
          await save(q, blobs);
          canvases.delete(q);
        }
      }
      page.cleanup();
    }
    sheet.width = sheet.height = 0;
    say('');
    return result;
  });
}

// ---- scanned papers --------------------------------------------------------

const SCAN_WIDTH = 1600;

// Tells the screen how far a long job has got (shown as "Page 5 of 24").
function say(text) {
  try { window.dispatchEvent(new CustomEvent('pdf-progress', {detail: text})); } catch { /* not in a page */ }
}

// Looks at each page picture and guesses where the questions start.
export function scanPaper(file, lastPage) {
  return withDocument(file, async doc => {
    const pages = [], sheet = newCanvas(1, 1);
    const total = Math.min(lastPage || doc.numPages, doc.numPages);
    for (let number = 1; number <= total; number++) {
      say(`Looking at page ${number} of ${total}`);
      const page = await doc.getPage(number);
      await renderPage(page, SCAN_WIDTH / page.getViewport({scale: 1}).width, sheet);
      const rgba = sheet.getContext('2d', {willReadFrequently: true}).getImageData(0, 0, sheet.width, sheet.height).data;
      const data = new Uint8Array(sheet.width * sheet.height);
      for (let i = 0; i < data.length; i++) data[i] = rgba[i * 4] * 0.299 + rgba[i * 4 + 1] * 0.587 + rgba[i * 4 + 2] * 0.114;
      pages.push(readPage({data, width: sheet.width, height: sheet.height}));
      page.cleanup();
    }
    sheet.width = sheet.height = 0;
    say('');
    return proposeMarks(pages);
  });
}

// The small picture beside a mark, enlarged, for OCR. Two ways to cut it: a wide one made black and white
// (copes with the column divider and faint scans) and a tight grey one (for numbers the first misses).
function cropBesideMark(sheet, crop, scan, mark, tight) {
  const {width, height} = sheet, mid = lineAt(scan.pages[mark.page - 1], mark.y);
  const [from, to] = mark.column ? [mid, 1] : [0, mid];
  const left = tight ? 0 : 0.05, right = tight ? 0.20 : 0.30, below = tight ? 0.016 : 0.017;
  const x = Math.max(0, Math.floor((from - left) * width)), y = Math.max(0, Math.floor((mark.y - 0.003) * height));
  const w = Math.max(1, Math.floor((from + (to - from) * right) * width) - x), h = Math.max(1, Math.ceil((mark.y + below) * height) - y);
  const ZOOM_IN = 3, BORDER = 30;
  crop.width = w * ZOOM_IN + 2 * BORDER;
  crop.height = h * ZOOM_IN + 2 * BORDER;
  const g = crop.getContext('2d', {willReadFrequently: true});
  g.fillStyle = '#fff';
  g.fillRect(0, 0, crop.width, crop.height);
  g.imageSmoothingQuality = 'high';
  g.drawImage(sheet, x, y, w, h, BORDER, BORDER, w * ZOOM_IN, h * ZOOM_IN);
  if (!tight) {
    const picture = g.getImageData(BORDER, BORDER, w * ZOOM_IN, h * ZOOM_IN);
    const px = picture.data;
    for (let i = 0; i < px.length; i += 4) px[i] = px[i + 1] = px[i + 2] = px[i] > 140 ? 255 : 0;
    g.putImageData(picture, BORDER, BORDER);
  }
  return crop;
}

// The thin strip along the left edge of a column, where the question numbers are, enlarged and made black and white.
const STRIP_ZOOM = 3, STRIP_BORDER = 30;
function stripOf(sheet, strip, geometry, column) {
  const {width, height} = sheet;
  const reach = [lineAt(geometry, geometry.top), lineAt(geometry, geometry.bottom)];
  const from = column ? Math.min(...reach) + 0.004 : 0, to = column ? 1 : Math.max(...reach) - 0.004;
  const x = Math.floor(from * width), y = Math.floor(geometry.top * height);
  const w = Math.max(1, Math.ceil((from + (to - from) * 0.16) * width) - x), h = Math.max(1, Math.ceil(geometry.bottom * height) - y);
  strip.width = w * STRIP_ZOOM + 2 * STRIP_BORDER;
  strip.height = h * STRIP_ZOOM + 2 * STRIP_BORDER;
  const g = strip.getContext('2d', {willReadFrequently: true});
  g.fillStyle = '#fff';
  g.fillRect(0, 0, strip.width, strip.height);
  g.imageSmoothingQuality = 'high';
  g.drawImage(sheet, x, y, w, h, STRIP_BORDER, STRIP_BORDER, w * STRIP_ZOOM, h * STRIP_ZOOM);
  const picture = g.getImageData(STRIP_BORDER, STRIP_BORDER, w * STRIP_ZOOM, h * STRIP_ZOOM);
  const px = picture.data;
  for (let i = 0; i < px.length; i += 4) px[i] = px[i + 1] = px[i + 2] = px[i] > 150 ? 255 : 0;
  g.putImageData(picture, STRIP_BORDER, STRIP_BORDER);
  return {strip, to: p => ({x: from + (p.x - STRIP_BORDER) / STRIP_ZOOM / width, y: geometry.top + (p.y - STRIP_BORDER) / STRIP_ZOOM / height})};
}

// OCR check for scanned papers. Returns the number printed beside each given mark (null if none is
// read) and, when strips is true, every number OCR can read along the left edge of the columns
// ({page, column, x, y, n}); marks the detector missed show up there.
export function readMarkNumbers(file, scan, marks, strips) {
  return withDocument(file, async doc => {
    const sheet = newCanvas(1, 1), crop = newCanvas(1, 1), numbers = new Array(marks.length).fill(null), tokens = [];
    const pages = strips ? scan.pages.map((_, i) => i + 1) : [...new Set(marks.map(m => m.page))].sort((a, b) => a - b);
    const total = marks.length + (strips ? scan.pages.length * 2 : 0), tooLong = 'Reading a number took too long. Close other apps and try again.';
    let done = 0;
    try {
      say('Loading the OCR files…');
      for (const number of pages) {
        const page = await doc.getPage(number);
        await renderPage(page, SCAN_WIDTH / page.getViewport({scale: 1}).width, sheet);
        for (let i = 0; i < marks.length; i++) {
          if (marks[i].page !== number) continue;
          say(`Reading numbers: ${++done} of ${total}`);
          numbers[i] = await within(120, readCrop(cropBesideMark(sheet, crop, scan, marks[i], false)), tooLong);
          if (numbers[i] === null) numbers[i] = await within(120, readCrop(cropBesideMark(sheet, crop, scan, marks[i], true)), tooLong);
        }
        if (strips) {
          for (const column of [0, 1]) {
            say(`Reading numbers: ${++done} of ${total}`);
            const cut = stripOf(sheet, crop, scan.pages[number - 1], column);
            for (const t of await within(240, readStrip(cut.strip), tooLong)) tokens.push({page: number, column, n: t.n, ...cut.to(t)});
          }
        }
        page.cleanup();
      }
    } finally {
      sheet.width = sheet.height = crop.width = crop.height = 0;
      say('');
      await closeEngine();
    }
    return {numbers, tokens};
  });
}

// Cuts the checked marks into question images. Calls save(number, blobs) for each.
export function cutScan(file, scan, save) {
  return withDocument(file, async doc => {
    const cuts = cutQuestions(scan);
    const parts = new Map(), done = new Map();
    cuts.forEach((list, n) => list.forEach((part, i) => {
      if (!parts.has(part.page)) parts.set(part.page, []);
      parts.get(part.page).push({n, i, ...part});
    }));
    const sheet = newCanvas(1, 1);
    const numbers = [...parts.keys()].sort((a, b) => a - b);
    for (const number of numbers) {
      say(`Cutting page ${numbers.indexOf(number) + 1} of ${numbers.length}`);
      const page = await doc.getPage(number);
      await renderPage(page, ZOOM * 1.4, sheet);
      const {width, height} = sheet;
      const rgba = sheet.getContext('2d', {willReadFrequently: true}).getImageData(0, 0, width, height).data;
      const dark = new Uint8Array(width * height);
      for (let i = 0; i < dark.length; i++) dark[i] = rgba[i * 4] * 0.299 + rgba[i * 4 + 1] * 0.587 + rgba[i * 4 + 2] * 0.114 < 175 ? 1 : 0;
      // The printed line between the columns (it may lean); the cut keeps clear of it.
      const geometry = scan.pages[number - 1], gap = 0.004 * width;
      const lineX = y => lineAt(geometry, y / height) * width;
      const edgeOf = (column, y) => column ? [lineX(y) + gap, width] : [0, lineX(y) - gap];
      // The same line is used under one question and above the next, so they never overlap.
      const seams = new Map();
      const seamAt = (column, y) => {
        const key = column + '/' + y;
        if (!seams.has(key)) {
          const [from, to] = edgeOf(column, y * height);
          seams.set(key, findSeam(dark, width, height, Math.round(from), Math.round(to), Math.round(y * height)));
        }
        return seams.get(key);
      };
      for (const {n, i, box, column, seamTop, seamBottom} of parts.get(number)) {
        const y0 = Math.round(box[1] * height), y1 = Math.round(box[3] * height);
        const reach = [edgeOf(column, y0), edgeOf(column, y1)];
        const x0 = Math.round(Math.min(...reach.map(r => r[0]))), x1 = Math.round(Math.max(...reach.map(r => r[1])));
        const top = seamTop ? seamAt(column, box[1]) : null;
        const bottom = seamBottom ? seamAt(column, box[3]) : null;
        const lines = (edge, flat) => edge || [{x: x0, y: flat}, {x: x1, y: flat}];
        const upper = lines(top, y0), lower = lines(bottom, y1);
        const ys = [...upper, ...lower].map(p => p.y);
        const base = Math.min(...ys), crop = newCanvas(Math.max(1, x1 - x0), Math.max(1, Math.max(...ys) - base));
        const context = crop.getContext('2d', {willReadFrequently: true});
        context.fillStyle = '#fff';
        context.fillRect(0, 0, crop.width, crop.height);
        // First keep only what is on this column's side of the printed line, then cut between the question lines.
        const [a0, a1] = edgeOf(column, base), [b0, b1] = edgeOf(column, base + crop.height);
        context.beginPath();
        context.moveTo(a0 - x0, 0);
        context.lineTo(a1 - x0, 0);
        context.lineTo(b1 - x0, crop.height);
        context.lineTo(b0 - x0, crop.height);
        context.closePath();
        context.clip();
        context.beginPath();
        upper.forEach((p, k) => k ? context.lineTo(p.x - x0, p.y - base) : context.moveTo(p.x - x0, p.y - base));
        [...lower].reverse().forEach(p => context.lineTo(p.x - x0, p.y - base));
        context.closePath();
        context.clip();
        context.drawImage(sheet, -x0, -base);
        if (!done.has(n)) done.set(n, []);
        done.get(n)[i] = {crop, page: number, box};
        if (done.get(n).filter(Boolean).length === cuts[n].length) {
          const blobs = [], segments = [];
          for (const {crop: c, page: pg, box: b} of done.get(n)) {
            const ink = inkBottom(c);
            if (ink === 0 && blobs.length) { c.width = c.height = 0; continue; }  // nothing there
            const trimmed = newCanvas(c.width, Math.min(c.height, ink + MARGIN));
            trimmed.getContext('2d').drawImage(c, 0, 0);
            blobs.push(await toBlob(trimmed, 'image/png'));
            segments.push({page: pg, box: b});
            c.width = c.height = trimmed.width = trimmed.height = 0;
          }
          await save(n + 1, blobs, segments);
          done.delete(n);
        }
      }
      page.cleanup();
    }
    sheet.width = sheet.height = 0;
    say('');
    return cuts.length;
  });
}

// A line from left to right that stays in the white gap between lines of text,
// starting at height y0 on the left. Follows tilted or curved photographed pages.
// Returns [{x, y}] every few pixels.
export function findSeam(dark, width, height, x0, x1, y0) {
  const step = 4, reach = 45, rows = 2 * reach + 1, columns = Math.max(2, Math.floor((x1 - x0) / step));
  const cost = new Float32Array(columns * rows).fill(Infinity), from = new Int8Array(columns * rows);
  const ink = (c, row) => {
    const y = y0 - reach + row;
    if (y < 1 || y >= height - 1) return 5;
    let sum = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = 0; dx < step; dx++) sum += dark[(y + dy) * width + x0 + c * step + dx];
    return sum;
  };
  for (let row = reach - 3; row <= reach + 3; row++) cost[row] = ink(0, row) + Math.abs(row - reach) * 0.3;
  for (let c = 1; c < columns; c++) {
    for (let row = 0; row < rows; row++) {
      let best = Infinity, move = 0;
      for (let d = -1; d <= 1; d++) {
        const before = row + d;
        if (before < 0 || before >= rows) continue;
        const value = cost[(c - 1) * rows + before] + (d ? 0.15 : 0);
        if (value < best) { best = value; move = d; }
      }
      if (best < Infinity) { cost[c * rows + row] = best + ink(c, row); from[c * rows + row] = move; }
    }
  }
  let row = 0;
  for (let r = 1; r < rows; r++) if (cost[(columns - 1) * rows + r] < cost[(columns - 1) * rows + row]) row = r;
  const path = [];
  for (let c = columns - 1; c >= 0; c--) {
    path.push({x: x0 + c * step, y: y0 - reach + row});
    row += from[c * rows + row];
  }
  path.reverse();
  path.push({x: x1, y: path.at(-1).y});
  return path;
}

// The y position just below the lowest mark on a canvas.
function inkBottom(canvas) {
  const {width, height} = canvas;
  const data = canvas.getContext('2d').getImageData(0, 0, width, height).data;
  for (let y = height - 1; y >= 0; y--) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      if (data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114 < 200) return y + 1;
    }
  }
  return 0;
}
