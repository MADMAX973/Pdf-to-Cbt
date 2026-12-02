// Scanned papers have no text to read, so question starts are guessed from the
// picture of the page: question numbers stick out to the left of the lines below
// them. The guesses are always shown to the user to check. No OCR.
// Images are {data: grey values, width, height}, about 1600 pixels wide.
// Positions returned are fractions of the page, so any picture size can use them.

// Dark compared with its surroundings, so shadows in photos do not count.
function inkOf({data, width, height}) {
  const sums = new Float64Array((width + 1) * (height + 1));
  for (let y = 0; y < height; y++) {
    let row = 0;
    for (let x = 0; x < width; x++) {
      row += data[y * width + x];
      sums[(y + 1) * (width + 1) + x + 1] = sums[y * (width + 1) + x + 1] + row;
    }
  }
  const ink = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    const y0 = Math.max(0, y - 20), y1 = Math.min(height, y + 21);
    for (let x = 0; x < width; x++) {
      const value = data[y * width + x];
      if (value >= 185) continue;
      const x0 = Math.max(0, x - 20), x1 = Math.min(width, x + 21);
      const sum = sums[y1 * (width + 1) + x1] - sums[y0 * (width + 1) + x1]
        - sums[y1 * (width + 1) + x0] + sums[y0 * (width + 1) + x0];
      if (value < sum / ((x1 - x0) * (y1 - y0)) - 18) ink[y * width + x] = 1;
    }
  }
  return ink;
}

// Boxes [x0, y0, x1, y1] around connected groups of marked pixels.
function blobs(mask, width, height) {
  const seen = new Uint8Array(mask.length), stack = new Int32Array(mask.length), boxes = [];
  for (let start = 0; start < mask.length; start++) {
    if (!mask[start] || seen[start]) continue;
    let top = 0, x0 = width, y0 = height, x1 = 0, y1 = 0;
    const pixels = [];
    stack[top++] = start;
    seen[start] = 1;
    while (top) {
      const p = stack[--top], x = p % width, y = (p - x) / width;
      pixels.push(p);
      if (x < x0) x0 = x;
      if (x >= x1) x1 = x + 1;
      if (y < y0) y0 = y;
      if (y >= y1) y1 = y + 1;
      for (const n of [x > 0 && p - 1, x < width - 1 && p + 1, y > 0 && p - width, y < height - 1 && p + width]) {
        if (n !== false && mask[n] && !seen[n]) { seen[n] = 1; stack[top++] = n; }
      }
    }
    boxes.push({box: [x0, y0, x1, y1], pixels});
  }
  return boxes;
}

// Rows holding a long, nearly level line, such as above "Space for Rough Work".
function ruleRows(ink, width, height) {
  const rows = [];
  for (let y = 0; y < height; y++) {
    let run = 0, long = 0;
    for (let x = 0; x <= width; x++) {
      let on = false;
      for (let d = -2; d <= 2 && !on && x < width; d++) on = ink[(y + d) * width + x] === 1;
      if (on) { run++; continue; }
      if (run >= width * 0.12) long += run;
      run = 0;
    }
    if (long > width * 0.5) rows.push(y);
  }
  return rows;
}

// The line between the two columns: its x position and how much of the height it covers.
function divider(ink, width, top, bottom) {
  let best = {x: width / 2, strength: 0};
  for (let x = Math.round(width * 0.35); x < width * 0.65; x++) {
    let run = 0, covered = 0;
    for (let y = top; y <= bottom; y++) {
      let on = false;
      for (let d = -3; d <= 3 && !on && y < bottom; d++) on = ink[y * width + x + d] === 1;
      if (on) { run++; continue; }
      if (run >= 80) covered += run;
      run = 0;
    }
    const strength = covered / Math.max(1, bottom - top);
    if (strength > best.strength) best = {x, strength};
  }
  return best;
}

// Word boxes in one column, made of letter-sized blobs.
function wordsIn(ink, width, lo, hi, top, bottom) {
  const w = hi - lo, h = bottom - top;
  if (w < 50 || h < 50) return [];
  const part = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) part.set(ink.subarray((y + top) * width + lo, (y + top) * width + hi), y * w);
  const joined = new Uint8Array(w * h);
  for (const {box: [x0, y0, x1, y1], pixels} of blobs(part, w, h)) {
    const bw = x1 - x0, bh = y1 - y0;
    if (bh < 4 || bh > 60 || bw > 90 || bw * bh < 20) continue;
    for (const p of pixels) {
      const x = p % w, row = p - x;
      for (let d = Math.max(0, x - 6); d <= Math.min(w - 1, x + 6); d++) joined[row + d] = 1;
    }
  }
  return blobs(joined, w, h).map(({box}) => [box[0] + lo, box[1] + top, box[2] + lo, box[3] + top])
    .filter(b => b[3] - b[1] >= 12 && b[3] - b[1] <= 60);
}

const median = values => [...values].sort((a, b) => a - b)[values.length >> 1];

// The left edge of the running text (it may lean in a crooked scan), and the
// words that stick out to the left of it.
function columnMarks(words, early = 0) {
  const middle = b => (b[1] + b[3]) / 2;
  const first = words.filter(b => !words.some(o => o !== b && o[0] < b[0] && o[1] - 2 <= middle(b) && middle(b) <= o[3] + 2));
  if (first.length < 4) return {marks: [], slope: 0};
  // The best line for each slope; most words on it first, then the straightest.
  const models = [];
  for (let s = -25; s <= 25; s++) {
    const slope = s / 500;
    const offsets = first.map(b => b[0] - slope * middle(b));
    let best = null;
    for (const value of offsets) {
      const near = offsets.filter(o => Math.abs(o - value) < 7);
      const centre = median(near);
      const spread = near.reduce((sum, o) => sum + Math.abs(o - centre), 0);
      if (!best || near.length > best.count || (near.length === best.count && spread < best.spread)) {
        best = {count: near.length, spread, slope, offset: centre};
      }
    }
    models.push(best);
  }
  models.sort((a, b) => b.count - a.count || a.spread - b.spread);
  // A question number has text after it on the same line.
  const followed = b => words.some(o => o !== b && o[0] > b[2] && o[0] - b[2] < 90 && o[1] < b[3] - 3 && o[3] > b[1] + 3);
  const marksFor = model => first.filter(b => {
    const out = model.slope * middle(b) + model.offset - b[0];
    return out >= 28 && out <= 110 && b[2] - b[0] >= 14 && b[2] - b[0] <= 75 && b[3] - b[1] >= 15 && followed(b);
  }).sort((a, b) => a[1] - b[1]);
  // Near the very top of the page a QR code or logo can stick out like a number.
  // There, a mark must be about as tall as the numbers further down the page.
  const keepSimilar = marks => {
    const rest = marks.filter(b => b[1] >= early);
    if (rest.length < 2) return rest;
    const typical = median(rest.map(b => b[3] - b[1]));
    return marks.filter(b => b[1] >= early || b[3] - b[1] <= typical * 1.35);
  };
  // Usually the left edge of the text. A page with hardly any marks (a cover page
  // whose instructions are set further in) may have another edge; try a few.
  const tried = [];
  let result = {marks: [], slope: 0};
  for (const model of models) {
    if (tried.length && (model.count < 3 || tried.some(t => Math.abs(t.offset - model.offset) < 15))) continue;
    if (tried.length >= 3) break;
    tried.push(model);
    const marks = keepSimilar(marksFor(model));
    if (marks.length > result.marks.length) result = {marks, slope: model.slope};
    if (result.marks.length >= 3) break;
  }
  return result;
}

// True if a rectangle's side rises from the left end of the line at height y
// (a box drawn around the instructions on a cover page).
function boxBottom(ink, width, y) {
  let x = 0;
  const on = (px, py) => { for (let d = -2; d <= 2; d++) if (ink[(py + d) * width + px]) return true; return false; };
  while (x < width && !on(x, y)) x++;
  let hits = 0;
  for (let up = 8; up <= 128; up += 2) {
    for (let d = 0; d <= 8; d++) if (ink[(y - up) * width + x + d]) { hits++; break; }
  }
  return hits > 48;
}

// Where the questions end: the first long line low on the page that is not the
// bottom of a box. Later parts of the page (page number, "Space for rough work")
// are left out.
function bodyEnd(ink, width, height) {
  const lines = [];
  for (const y of ruleRows(ink, width, height).filter(y => y > height * 0.45)) {
    if (!lines.length || y - lines.at(-1).at(-1) > 6) lines.push([y]); else lines.at(-1).push(y);
  }
  const free = lines.find(l => !boxBottom(ink, width, l[0]));
  return free ? free[0] : Math.round(height * 0.93);
}

// Everything needed from one page.
export function readPage(image) {
  const {width, height} = image;
  const ink = inkOf(image);
  const top = Math.round(height * 0.04);
  const bottom = bodyEnd(ink, width, height);
  const middle = divider(ink, width, top, bottom);
  const columns = [[0, Math.round(middle.x) - 8], [Math.round(middle.x) + 8, width - 20]].map(([lo, hi]) => {
    const words = wordsIn(ink, width, lo, hi, top, bottom - 6);
    const {marks, slope} = columnMarks(words, Math.round(height * 0.075));
    return {
      slope,
      marks: marks.map(b => b[1] / height),
      lines: [...new Set(words.map(b => b[1]))].sort((a, b) => a - b).map(y => y / height),
    };
  });
  return {top: top / height, bottom: bottom / height, mid: middle.x / width, strength: middle.strength, columns};
}

// A translation printed beside the English starts its questions at the same heights.
export function guessColumns(pages) {
  let left = 0, right = 0, together = 0;
  for (const page of pages) {
    const [a, b] = page.columns.map(c => c.marks);
    left += a.length;
    right += b.length;
    together += a.filter(y => b.some(o => Math.abs(o - y) < 0.012)).length;
  }
  return together > 0.6 * Math.max(left, right) ? 'left' : 'two';
}

// Pages whose divider is hard to see (figures break it) use the usual one.
export function proposeMarks(pages) {
  const strong = pages.filter(p => p.strength > 0.5);
  const usual = strong.length ? median(strong.map(p => p.mid)) : 0.5;
  const columns = guessColumns(strong.length ? strong : pages);
  const marks = [];
  pages.forEach((page, index) => {
    for (let column = 0; column < 2; column++) {
      for (const y of page.columns[column].marks) marks.push({page: index + 1, column, y});
    }
  });
  return {
    columns, marks,
    pages: pages.map(p => ({
      top: p.top, bottom: p.bottom,
      mid: p.strength < 0.5 || Math.abs(p.mid - usual) > 0.08 ? usual : p.mid,
      lines: p.columns.map(c => c.lines),
    })),
  };
}

// Turns checked marks into the parts of the page that make up each question.
// A question runs to the next mark, if need be into the following column.
// Boxes are fractions [x0, top, x1, bottom].
export function cutQuestions(scan) {
  const {columns, pages} = scan;
  const used = columns === 'two' ? [0, 1] : [0];
  const order = mark => (mark.page - 1) * used.length + mark.column;
  const marks = scan.marks.filter(m => used.includes(m.column))
    .sort((a, b) => order(a) - order(b) || a.y - b.y);
  // Edges at a mark follow the gap between lines (see the reader); others are level.
  const box = (index, y0, y1) => {
    const page = pages[Math.floor(index / used.length)], column = index % used.length;
    const [x0, x1] = column ? [page.mid + 0.004, 1] : [0, page.mid - 0.004];
    return {page: Math.floor(index / used.length) + 1, column, seamTop: y0 !== null, seamBottom: y1 !== null,
      box: [x0, y0 ?? page.top, x1, y1 ?? page.bottom]};
  };
  const above = y => y - 0.006;
  return marks.map((mark, n) => {
    const here = order(mark), next = marks[n + 1], there = next ? order(next) : null;
    if (there === here) return [box(here, above(mark.y), above(next.y))];
    const parts = [box(here, above(mark.y), null)];
    // The rest is only kept if the next column really continues this question.
    if (there === here + 1 && above(next.y) - pages[Math.floor(there / used.length)].top > 0.03) {
      parts.push(box(there, null, above(next.y)));
    }
    return parts;
  }).filter(parts => parts[0].box[3] - parts[0].box[1] > 0.01);
}
