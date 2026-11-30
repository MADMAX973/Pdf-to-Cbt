// Finds questions in a question paper. A port of backend/app/extractor.py and the
// table reader in answerkey.py; keep the rules in step with them.
// A box is [x0, top, x1, bottom] in PDF points from the top left of the page.

const QUESTION = /^(\d{1,3})\)/;
const OPTION = /^\(([1-4])\)/;
const SUBJECTS = ['PHYSICS', 'CHEMISTRY', 'BIOLOGY', 'BOTANY', 'ZOOLOGY'];
const END_HEADINGS = ['ANSWER KEY', 'ANSWER KEYS'];
const titleCase = s => s[0] + s.slice(1).toLowerCase();

// Positions are [page, y] pairs.
const before = (a, b) => a[0] < b[0] || (a[0] === b[0] && a[1] < b[1]);
const within = (p, lo, hi) => !before(p, lo) && before(p, hi);
const position = item => [item.page, (item.box[1] + item.box[3]) / 2];

// Group words into reading-order lines.
export function groupLines(words) {
  const sorted = [...words].sort((a, b) => (a.box[1] + a.box[3]) - (b.box[1] + b.box[3]) || a.box[0] - b.box[0]);
  const lines = [];
  for (const w of sorted) {
    const line = lines.at(-1);
    if (line) {
      const overlap = Math.min(line.bottom, w.box[3]) - Math.max(line.top, w.box[1]);
      if (overlap > 0.5 * Math.min(w.box[3] - w.box[1], line.bottom - line.top)) {
        line.words.push(w);
        line.bottom = Math.max(line.bottom, w.box[3]);
        continue;
      }
    }
    lines.push({top: w.box[1], bottom: w.box[3], words: [w]});
  }
  for (const line of lines) {
    line.words.sort((a, b) => a.box[0] - b.box[0]);
    line.text = line.words.map(w => w.text).join(' ');
  }
  return lines;
}

function leftColumn(marks) {
  const counts = new Map();
  for (const m of marks) {
    if (m.box[0] < 120) {
      const x = Math.round(m.box[0]);
      counts.set(x, (counts.get(x) || 0) + 1);
    }
  }
  let best = null;
  for (const [x, n] of counts) if (best === null || n > counts.get(best)) best = x;
  return best;
}

// A tall equation or picture beside a marker can start higher than the marker.
function startOf(marker, items, floor) {
  const {page, box: [, top, , bottom]} = marker;
  let start = top;
  for (const i of items) {
    if (i.page === page && i.box[1] < bottom && i.box[3] > top && before(floor, position(i))) {
      start = Math.min(start, i.box[1]);
    }
  }
  return [page, start - 0.5];
}

function textOf(items) {
  const pages = new Map();
  for (const i of items) {
    if (i.kind === 'word') {
      if (!pages.has(i.page)) pages.set(i.page, []);
      pages.get(i.page).push(i);
    }
  }
  return [...pages.keys()].sort((a, b) => a - b)
    .map(p => groupLines(pages.get(p)).map(l => l.text).join(' ')).join(' ');
}

// pages: [{width, height, words: [{box, text}], pictures: [box], drawings: [box]}]
export function buildQuestions(pages) {
  let items = [], qMarks = [], oMarks = [], end = [pages.length, 0];
  const subjectAt = [], scanned = [];

  pages.forEach((page, p) => {
    if (!page.words.length) scanned.push(p + 1);
    const headings = [];
    for (const line of groupLines(page.words)) {
      const title = line.text.trim().toUpperCase();
      if (SUBJECTS.includes(title)) {
        subjectAt.push([[p, line.top], titleCase(title)]);
        headings.push([line.top, line.bottom]);
      } else if (END_HEADINGS.includes(title) && qMarks.length && end[0] === pages.length) {
        end = [p, line.top - 1];
      }
    }
    const inHeading = box => headings.some(([t, b]) => box[1] < b && box[3] > t);
    for (const w of page.words) {
      if (inHeading(w.box)) continue;
      items.push({page: p, box: w.box, kind: 'word', text: w.text});
      for (const [regex, marks] of [[QUESTION, qMarks], [OPTION, oMarks]]) {
        const match = w.text.match(regex);
        if (match) marks.push({page: p, box: w.box, number: Number(match[1])});
      }
    }
    const pageArea = page.width * page.height;
    for (const kind of ['picture', 'drawing']) {
      for (const box of page[kind + 's']) {
        const area = Math.max(0, box[2] - box[0]) * Math.max(0, box[3] - box[1]);
        if (area < 0.8 * pageArea && !inHeading(box)) items.push({page: p, box, kind, text: ''});
      }
    }
  });

  items = items.filter(i => before(position(i), end));
  const top = m => [m.page, m.box[1]];
  const qx = leftColumn(qMarks);
  qMarks = qMarks.filter(m => qx !== null && Math.abs(m.box[0] - qx) <= 1 && before(top(m), end));
  oMarks = oMarks.filter(m => before(top(m), end));
  const ox = leftColumn(oMarks);
  oMarks = oMarks.filter(m => ox !== null && Math.abs(m.box[0] - ox) <= 1);
  const byPlace = (a, b) => a.page - b.page || a.box[1] - b.box[1];
  qMarks.sort(byPlace);
  if (!qMarks.length) return {questions: [], scanned};

  const starts = [];
  let floor = [-1, 0];
  for (const m of qMarks) {
    starts.push(startOf(m, items, floor));
    floor = [m.page, m.box[3]];
  }
  starts.push(end);

  let left = Infinity, right = -Infinity;
  for (const i of items) {
    left = Math.min(left, i.box[0]);
    right = Math.max(right, i.box[2]);
  }
  left -= 6;
  right += 6;
  const round = v => Math.round(v * 10) / 10;
  let previous = null;

  const questions = qMarks.map((mark, n) => {
    const lo = starts[n], hi = starts[n + 1];
    const inside = items.filter(i => within(position(i), lo, hi));
    const marks = oMarks.filter(m => within(top(m), lo, hi)).sort(byPlace);
    const problems = [], options = [];
    let firstOption = hi;

    // Use the last (1)(2)(3)(4) run: tables above the options can repeat labels.
    const four = marks.slice(-4);
    if (four.length === 4 && four.every((m, k) => m.number === k + 1)) {
      let below = [mark.page, mark.box[3]];
      const optionStarts = four.map(m => {
        const start = startOf(m, inside, below);
        below = [m.page, m.box[3]];
        return start;
      });
      optionStarts.push(hi);
      firstOption = optionStarts[0];
      for (let k = 0; k < 4; k++) {
        const part = inside.filter(i => within(position(i), optionStarts[k], optionStarts[k + 1]));
        const text = textOf(part).replace(`(${k + 1})`, '').replace(OPTION, '').trim();
        const hasPicture = part.some(i => i.kind === 'picture');
        options.push({label: k + 1, text, hasPicture});
        if (!text && !hasPicture) problems.push(`option ${k + 1} looks empty`);
      }
    } else {
      problems.push('could not find options (1) to (4)');
    }

    const body = inside.filter(i => before(position(i), firstOption));
    const text = textOf(body).replace(`${mark.number})`, '').trim();
    if (!text && !body.some(i => i.kind === 'picture')) problems.push('question text looks empty');
    if (previous !== null && mark.number !== previous + 1 && mark.number !== 1) {
      problems.push(`number jumps from ${previous} to ${mark.number}`);
    }
    previous = mark.number;

    const segments = [...new Set(inside.map(i => i.page))].sort((a, b) => a - b).map(p => {
      const boxes = inside.filter(i => i.page === p).map(i => i.box);
      return {page: p + 1, box: [
        round(Math.max(0, left)),
        round(Math.max(0, Math.min(...boxes.map(b => b[1])) - 4)),
        round(Math.min(pages[p].width, right)),
        round(Math.min(pages[p].height, Math.max(...boxes.map(b => b[3])) + 4)),
      ]};
    });

    let subject = 'Unknown';
    for (const [where, name] of subjectAt) if (!before(top(mark), where)) subject = name;

    return {id: n + 1, printedNumber: mark.number, subject, text, options,
      hasPicture: inside.some(i => i.kind === 'picture'), segments, problems, duplicateOf: null};
  });

  // Flag, never delete. Picture questions are skipped: same words, different figures.
  const seen = new Map();
  for (const q of questions) {
    if (q.hasPicture) continue;
    const key = (q.text + q.options.map(o => o.text).join('')).replace(/[^\p{L}\p{N}_]+/gu, '').toLowerCase();
    if (seen.has(key)) {
      q.duplicateOf = seen.get(key);
      q.problems.push(`looks the same as question ${seen.get(key)}`);
    } else if (key) {
      seen.set(key, q.id);
    }
  }

  return {questions, scanned};
}

// Entries of a printed "Q." / "A." table, each answer matched by its position.
export function readKey(pages) {
  const entries = [];
  let started = false, numbers = null, subject = null;
  const used = [];
  for (const [index, page] of pages.entries()) {
    let found = false;
    for (const line of groupLines(page.words)) {
      const title = line.text.trim().toUpperCase();
      if (END_HEADINGS.includes(title)) { started = true; continue; }
      if (!started) continue;
      if (SUBJECTS.includes(title)) { subject = titleCase(title); continue; }
      const first = line.words[0].text.toUpperCase(), rest = line.words.slice(1);
      const centre = w => (w.box[0] + w.box[2]) / 2;
      if (['Q', 'Q.', 'QUE', 'QUE.', 'QUES', 'QUES.'].includes(first) && rest.length && rest.every(w => /^\d+$/.test(w.text))) {
        numbers = rest.map(w => ({x: centre(w), number: Number(w.text)}));
        found = true;
      } else if (['A', 'A.', 'ANS', 'ANS.'].includes(first) && numbers) {
        const cells = numbers.map(() => []);
        for (const w of rest) {
          let nearest = 0;
          numbers.forEach((n, i) => { if (Math.abs(n.x - centre(w)) < Math.abs(numbers[nearest].x - centre(w))) nearest = i; });
          cells[nearest].push(w.text);
        }
        numbers.forEach((n, i) => entries.push({number: n.number, subject, value: cells[i].join(' ')}));
        numbers = null;
        found = true;
      }
    }
    if (found) used.push(index + 1);
    else if (entries.length) break;
  }
  return {entries, used};
}
