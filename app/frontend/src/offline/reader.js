// Reads PDFs with PDF.js on this device: page previews, words, pictures and
// the question images.
import * as pdfjs from './vendor/pdf.min.mjs';
import {extractQuestions, groupLines, readKey} from './extractor.js';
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

const toBlob = (canvas, type, quality) => new Promise((resolve, reject) =>
  canvas.toBlob(b => b ? resolve(b) : reject(Error('Could not save an image (low memory?)')), type, quality));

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
  await page.render({canvas: sheet, viewport, background: '#ffffff'}).promise;
}

// Used on upload: one preview image per page.
export function previewPages(file, save) {
  return withDocument(file, async doc => {
    const pages = [], sheet = newCanvas(1, 1);
    for (let number = 1; number <= doc.numPages; number++) {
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
    for (let number = 1; number <= Math.min(lastPage || doc.numPages, doc.numPages); number++) {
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
    for (const number of [...parts.keys()].sort((a, b) => a - b)) {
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
    return result;
  });
}

// ---- scanned papers --------------------------------------------------------

const SCAN_WIDTH = 1600;

// Looks at each page picture and guesses where the questions start.
export function scanPaper(file, lastPage) {
  return withDocument(file, async doc => {
    const pages = [], sheet = newCanvas(1, 1);
    for (let number = 1; number <= Math.min(lastPage || doc.numPages, doc.numPages); number++) {
      const page = await doc.getPage(number);
      await renderPage(page, SCAN_WIDTH / page.getViewport({scale: 1}).width, sheet);
      const rgba = sheet.getContext('2d', {willReadFrequently: true}).getImageData(0, 0, sheet.width, sheet.height).data;
      const data = new Uint8Array(sheet.width * sheet.height);
      for (let i = 0; i < data.length; i++) data[i] = rgba[i * 4] * 0.299 + rgba[i * 4 + 1] * 0.587 + rgba[i * 4 + 2] * 0.114;
      pages.push(readPage({data, width: sheet.width, height: sheet.height}));
      page.cleanup();
    }
    sheet.width = sheet.height = 0;
    return proposeMarks(pages);
  });
}

// Cuts the checked marks into question images. Calls save(number, blobs) for each.
export function cutScan(file, scan, save) {
  return withDocument(file, async doc => {
    const cuts = cutQuestions(scan);
    const parts = new Map(), done = new Map();
    cuts.forEach((list, n) => list.forEach((part, i) => {
      if (!parts.has(part.page)) parts.set(part.page, []);
      parts.get(part.page).push({n, i, box: part.box, tilt: part.tilt});
    }));
    const sheet = newCanvas(1, 1), kept = [];
    for (const number of [...parts.keys()].sort((a, b) => a - b)) {
      const page = await doc.getPage(number);
      await renderPage(page, ZOOM * 1.4, sheet);
      for (const {n, i, box, tilt} of parts.get(number)) {
        const x0 = Math.round(box[0] * sheet.width), x1 = Math.round(box[2] * sheet.width);
        const y0 = Math.round(box[1] * sheet.height), y1 = Math.round(box[3] * sheet.height);
        // A crooked page: the top and bottom edges slope with the text lines.
        const rise = Math.round(tilt * (x1 - x0)), low = Math.min(0, rise), high = Math.max(0, rise);
        const crop = newCanvas(Math.max(1, x1 - x0), Math.max(1, y1 - y0 + high - low));
        const context = crop.getContext('2d', {willReadFrequently: true});
        context.fillStyle = '#fff';
        context.fillRect(0, 0, crop.width, crop.height);
        context.save();
        context.beginPath();
        const w = crop.width, top = -low, bottom = y1 - y0 - low;
        context.moveTo(0, top);
        context.lineTo(w, top + rise);
        context.lineTo(w, bottom + rise);
        context.lineTo(0, bottom);
        context.closePath();
        context.clip();
        context.drawImage(sheet, -x0, -(y0 + low));
        context.restore();
        if (!done.has(n)) done.set(n, []);
        done.get(n)[i] = {crop, page: number, box};
        if (done.get(n).filter(Boolean).length === cuts[n].length) {
          const blobs = [], segments = [];
          for (const {crop: c, page: pg, box: b} of done.get(n)) {
            const bottom = inkBottom(c);
            if (bottom === 0 && blobs.length) { c.width = c.height = 0; continue; }  // nothing there
            const trimmed = newCanvas(c.width, Math.min(c.height, bottom + MARGIN));
            trimmed.getContext('2d').drawImage(c, 0, 0);
            blobs.push(await toBlob(trimmed, 'image/png'));
            segments.push({page: pg, box: b});
            c.width = c.height = trimmed.width = trimmed.height = 0;
          }
          await save(n + 1, blobs, segments);
          kept.push(n);
          done.delete(n);
        }
      }
      page.cleanup();
    }
    sheet.width = sheet.height = 0;
    return cuts.length;
  });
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
