// Reads a PDF with PDF.js: words, pictures and line drawings, then cuts out an
// image of each question. Everything happens on this device.
import * as pdfjs from './vendor/pdf.min.mjs';
import {buildQuestions, groupLines, readKey} from './extractor.js';

pdfjs.GlobalWorkerOptions.workerSrc = new URL('./vendor/pdf.worker.min.mjs', import.meta.url).href;

const ZOOM = 2;
const MARGIN = 12;     // blank pixels kept right of the last mark
const MIN_WIDTH = 640;
const INK = 250;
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
  const unpainted = [OPS.endPath];
  const filledOnly = [OPS.fill, OPS.eoFill];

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
      if (!minMax || unpainted.includes(paint)) continue;
      if (filledOnly.includes(paint) && fill === '#ffffff') continue;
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

const toBlob = canvas => new Promise((resolve, reject) =>
  canvas.toBlob(b => b ? resolve(b) : reject(Error('Could not save an image (low memory?)')), 'image/png'));

function newCanvas(width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

export async function readPaper(file, progress) {
  const task = pdfjs.getDocument({
    data: await file.arrayBuffer(),
    wasmUrl: new URL('./vendor/wasm/', import.meta.url).href,
    standardFontDataUrl: new URL('./vendor/standard_fonts/', import.meta.url).href,
  });
  const doc = await task.promise;
  try {
    const pages = [];
    for (let number = 1; number <= doc.numPages; number++) {
      progress(`Reading page ${number} of ${doc.numPages}`);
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
    const result = buildQuestions(pages);
    result.answers = readKey(pages);
    result.pageCount = doc.numPages;

    // Render one page at a time to keep memory low on a phone.
    const parts = new Map();   // page number -> [{question, part}]
    for (const q of result.questions) {
      q.canvases = [];
      q.segments.forEach((segment, part) => {
        if (!parts.has(segment.page)) parts.set(segment.page, []);
        parts.get(segment.page).push({q, part});
      });
    }
    let done = 0;
    const sheet = newCanvas(1, 1);
    for (const number of [...parts.keys()].sort((a, b) => a - b)) {
      progress(`Making images: ${done} of ${result.questions.length} questions`);
      const page = await doc.getPage(number);
      const viewport = page.getViewport({scale: ZOOM});
      sheet.width = Math.ceil(viewport.width);
      sheet.height = Math.ceil(viewport.height);
      await page.render({canvas: sheet, viewport, background: '#ffffff'}).promise;
      for (const {q, part} of parts.get(number)) {
        const [x0, y0, x1, y1] = q.segments[part].box.map(v => v * ZOOM);
        const crop = newCanvas(Math.max(1, Math.round(x1 - x0)), Math.max(1, Math.round(y1 - y0)));
        crop.getContext('2d', {willReadFrequently: true}).drawImage(sheet, -Math.round(x0), -Math.round(y0));
        q.canvases[part] = crop;
        // Once all parts exist, trim them to one shared width and compress.
        if (q.canvases.filter(Boolean).length === q.segments.length) {
          const wanted = Math.max(MIN_WIDTH, Math.max(...q.canvases.map(inkRight)) + MARGIN);
          q.images = [];
          for (const canvas of q.canvases) {
            const trimmed = newCanvas(Math.min(wanted, canvas.width), canvas.height);
            trimmed.getContext('2d').drawImage(canvas, 0, 0);
            q.images.push(await toBlob(trimmed));
            canvas.width = canvas.height = 0;
            trimmed.width = trimmed.height = 0;
          }
          delete q.canvases;
          done++;
        }
      }
      page.cleanup();
    }
    return result;
  } finally {
    await task.destroy();
  }
}
