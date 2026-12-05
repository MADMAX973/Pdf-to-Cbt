// Reads the number beside a question mark with Tesseract (OCR) running on this device.
// The engine is a separate download (docs/ocr/) used only when the user asks for the
// check; it is never used to read question text, only the small number beside a mark.
import {numberIn, numberToken} from '../markcheck.js';

let pending = null;
const here = path => new URL(path, document.baseURI).href;

function script(src) {
  return new Promise((resolve, reject) => {
    const tag = document.createElement('script');
    tag.src = src;
    tag.onload = resolve;
    tag.onerror = () => reject(Error('The OCR files could not be loaded. Connect to the internet once and try again.'));
    document.head.append(tag);
  });
}

// Smallest WebAssembly module that uses SIMD: tells which engine file this device can run.
const SIMD = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11]);

export function engine() {
  pending ||= (async () => {
    if (!window.Tesseract) await script(here('ocr/tesseract.min.js'));
    const worker = await window.Tesseract.createWorker('eng', 1, {
      workerPath: here('ocr/worker.min.js'),
      corePath: here(`ocr/tesseract-core-${WebAssembly.validate(SIMD) ? 'simd-' : ''}lstm.wasm.js`),
      langPath: here('ocr'),
      gzip: true,
      cacheMethod: 'none',
    });
    await worker.setParameters({tessedit_pageseg_mode: '6'});
    return worker;
  })().catch(x => { pending = null; throw x; });
  return pending;
}

export async function readCrop(canvas) {
  const worker = await engine();
  const {data} = await worker.recognize(canvas);
  return numberIn(data.text);
}

export async function closeEngine() {
  const job = pending;
  pending = null;
  try { await (await job)?.terminate(); } catch { /* nothing was running */ }
}

// Reads a tall strip of the left edge of a column and returns the numbers in it with their place in the strip.
export async function readStrip(canvas) {
  const worker = await engine();
  await worker.setParameters({tessedit_pageseg_mode: '11'});
  try {
    const {data} = await worker.recognize(canvas, {}, {blocks: true});
    const found = [];
    for (const block of data.blocks || []) for (const paragraph of block.paragraphs || []) for (const line of paragraph.lines || []) {
      for (const word of line.words || []) {
        const n = numberToken(word.text);
        if (n !== null) found.push({n, x: word.bbox.x0, y: word.bbox.y0});
      }
    }
    return found;
  } finally {
    await worker.setParameters({tessedit_pageseg_mode: '6'});
  }
}
