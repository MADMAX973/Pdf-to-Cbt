// Compares the question-start marks of a scanned paper with the numbers an OCR
// pass read beside them. Plain functions: nothing here needs a browser.

// A question line starts like "47." or "47)", maybe after a few stray marks from the column
// divider ("| 47.", "ee 47,"). A number followed by a capital letter ("22 The bulk") also counts:
// OCR often drops the dot.
const NUMBER = /^.{0,8}?(?<![A-Za-z0-9])(\d{1,3})(?:\s*[.,):;]|\s+(?=[A-Z(]))/;

export function numberIn(text) {
  const first = String(text || '').split('\n').find(l => l.trim()) || '';
  const found = NUMBER.exec(first);
  return found ? Number(found[1]) : null;
}

export const keyOf = m => `${m.page}-${m.column}-${m.y}`;

// order: the marks in reading order. reads: Map of keyOf(mark) -> number or null
// (null: no number was found beside it). A mark that is not in `reads` has not been checked.
// A number is believed when a mark within two places of it has a number within 6 of it;
// a mark with no number, or one that does not fit its neighbours, is doubtful.
export function judge(order, reads) {
  const value = order.map(m => reads.has(keyOf(m)) ? reads.get(keyOf(m)) : undefined);
  const state = order.map((_, i) => {
    const v = value[i];
    if (v === undefined) return 'unchecked';
    if (v === null) return 'doubtful';
    const near = [];
    for (let j = Math.max(0, i - 2); j <= Math.min(order.length - 1, i + 2); j++) {
      if (j !== i && typeof value[j] === 'number') near.push(value[j]);
    }
    return !near.length || near.some(n => Math.abs(n - v) <= 6) ? 'ok' : 'doubtful';
  });
  const seen = new Map();
  order.forEach((m, i) => { if (state[i] === 'ok') seen.set(value[i], [...(seen.get(value[i]) || []), i]); });
  const top = Math.max(0, ...seen.keys());
  const missing = [];
  for (let n = 1; n <= top; n++) {
    if (seen.has(n)) continue;
    let below = n - 1, above = n + 1;
    while (below > 0 && !seen.has(below)) below--;
    while (above <= top && !seen.has(above)) above++;
    const from = below > 0 ? order[seen.get(below)[0]].page : 1;
    const to = above <= top ? order[seen.get(above)[0]].page : order.at(-1).page;
    missing.push({n, from, to});
  }
  // Where the printed numbers first stop matching the marks' own count: an extra or missing mark is just before.
  const off = order.findIndex((_, i) => state[i] === 'ok' && value[i] !== i + 1);
  return {
    state, value, missing, top,
    firstOff: off < 0 ? null : {at: off + 1, page: order[off].page, read: value[off]},
    confirmed: state.filter(s => s === 'ok').length,
    doubtful: state.filter(s => s === 'doubtful').length,
    twice: [...seen].filter(([, list]) => list.length > 1).map(([n]) => n),
  };
}

// The printed line between the two columns of a scanned page leans a little in many scans.
// page.mid is where it crosses the middle of the page, page.lean how far it moves sideways
// per unit of height (both as fractions of the page). Gives its x position at height y.
export const lineAt = (page, y) => page.mid + (page.lean || 0) * (y - 0.5);

// Two marks at the same spot (same page, column and height) are one mark.
export function withoutDuplicates(marks) {
  const kept = [];
  for (const m of [...marks].sort((a, b) => a.page - b.page || a.column - b.column || a.y - b.y)) {
    const last = kept.at(-1);
    if (!last || last.page !== m.page || last.column !== m.column || m.y - last.y >= 0.004) kept.push(m);
  }
  return kept;
}

// A number found by OCR in the thin strip along the left edge of a column. Question numbers
// are written "47." (or "47,", "47:", sometimes with the dot lost); option numbers "(1)" start with a bracket.
export function numberToken(text) {
  const found = /^[^\w(]{0,2}(\d{1,3})(?:[.,:;]|$)/.exec(String(text || '').trim());
  return found ? Number(found[1]) : null;
}

// Marks OCR suggests adding: numbers it read in the strips that no mark covers. Numbers always
// sit at about the same x in a column, so a candidate must sit where the numbers already
// confirmed on that page and column sit, and its value must fit between its neighbours.
// order/verdict: the marks and judge() of them; tokens: [{page, column, x, y, n}].
export function suggest(order, verdict, tokens) {
  const where = new Map();
  order.forEach((m, i) => {
    if (verdict.state[i] !== 'ok') return;
    const t = tokens.find(t => t.page === m.page && t.column === m.column && t.n === verdict.value[i] && Math.abs(t.y - m.y) < 0.012);
    if (t) where.set(`${m.page}-${m.column}`, [...(where.get(`${m.page}-${m.column}`) || []), t.x]);
  });
  const middle = list => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)];
  const sure = order.map((m, i) => ({page: m.page, column: m.column, y: m.y, n: verdict.value[i]})).filter((_, i) => verdict.state[i] === 'ok');
  const used = new Set(sure.map(m => m.n)), found = [];
  const before = (a, b) => a.page - b.page || a.column - b.column || a.y - b.y;
  for (const t of [...tokens].sort(before)) {
    const usual = where.get(`${t.page}-${t.column}`);
    if (!usual || usual.length < 2 || Math.abs(t.x - middle(usual)) > 0.015) continue;
    if (used.has(t.n) || t.n < 1 || t.n > verdict.top + 10) continue;
    if (order.some(m => m.page === t.page && m.column === t.column && Math.abs(m.y - t.y) < 0.012)) continue;
    const all = [...sure, ...found].sort(before);
    const prev = all.filter(m => before(m, t) < 0).at(-1), next = all.find(m => before(m, t) > 0);
    if ((prev && prev.n >= t.n) || (next && next.n <= t.n)) continue;
    found.push({page: t.page, column: t.column, y: Math.max(0, t.y - 0.003), n: t.n});
    used.add(t.n);
  }
  return found.sort(before);
}
