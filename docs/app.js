const $ = id => document.getElementById(id);
let questions = [], current = 0, urls = [];

// Offline support. The page works online even if this fails.
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js')
    .then(() => navigator.serviceWorker.ready)
    .then(() => { $('offline').textContent = '✓ Ready to work without internet.'; })
    .catch(() => { $('offline').textContent = 'Offline use could not be set up in this browser.'; });
} else {
  $('offline').textContent = 'This browser cannot work offline.';
}

function element(tag, text, parent) {
  const node = document.createElement(tag);
  node.textContent = text;
  parent.append(node);
  return node;
}

function show(i) {
  current = i;
  const q = questions[i];
  urls.forEach(URL.revokeObjectURL);
  urls = q.images.map(blob => URL.createObjectURL(blob));
  $('title').textContent = `${q.subject === 'Unknown' ? 'No subject' : q.subject} · Q${q.printedNumber} (${i + 1} of ${questions.length})`;
  $('note').textContent = q.problems.length ? 'Check this one: ' + q.problems.join('; ') : '';
  $('stack').replaceChildren(...urls.map(url => {
    const image = new Image();
    image.src = url;
    image.alt = 'Question image';
    return image;
  }));
  $('previous').disabled = i === 0;
  $('next').disabled = i === questions.length - 1;
  document.querySelectorAll('.grid button').forEach((b, n) => b.classList.toggle('here', n === i));
}

$('previous').onclick = () => show(current - 1);
$('next').onclick = () => show(current + 1);
$('zoom').onclick = () => {
  const on = $('stack').classList.toggle('zoomed');
  $('zoom').textContent = on ? 'Fit width' : 'Zoom in';
};

function showResult(result, seconds) {
  questions = result.questions;
  const summary = $('summary');
  summary.replaceChildren();
  summary.hidden = false;
  element('h1', `${questions.length} questions found`, summary);
  const totals = {};
  questions.forEach(q => totals[q.subject] = (totals[q.subject] || 0) + 1);
  for (const [name, n] of Object.entries(totals)) element('div', `${name === 'Unknown' ? 'No subject' : name}: ${n}`, summary);
  element('div', `Need review: ${questions.filter(q => q.problems.length).length}`, summary);
  const usable = result.answers.filter(a => ['1', '2', '3', '4'].includes(a.value)).length;
  element('div', `Answers in a printed key: ${usable}`, summary);
  if (result.scanned.length) element('div', `Pages with no text (scanned, not supported): ${result.scanned.length}`, summary);
  element('b', `Time taken: ${seconds.toFixed(0)} seconds for ${result.pageCount} pages`, summary);

  $('viewer').hidden = $('numbers').hidden = !questions.length;
  const numbers = $('numbers');
  numbers.replaceChildren();
  let grid, subject;
  questions.forEach((q, i) => {
    if (q.subject !== subject) {
      subject = q.subject;
      element('h3', subject === 'Unknown' ? 'No subject' : subject, numbers);
      grid = element('div', '', numbers);
      grid.className = 'grid';
    }
    const button = element('button', q.printedNumber, grid);
    if (q.problems.length) button.className = 'flag';
    button.onclick = () => { show(i); $('viewer').scrollIntoView(); };
  });
  if (questions.length) show(0);
}

$('file').onchange = async event => {
  const file = event.target.files[0];
  if (!file) return;
  event.target.value = '';
  $('file').disabled = true;
  $('error').textContent = '';
  $('summary').hidden = $('viewer').hidden = $('numbers').hidden = true;
  const started = performance.now();
  try {
    // Loaded here so an old browser shows an error instead of a dead button.
    const {readPaper} = await import('./reader.js');
    const result = await readPaper(file, text => { $('status').textContent = text; });
    showResult(result, (performance.now() - started) / 1000);
    $('status').textContent = `Finished: ${file.name}`;
  } catch (x) {
    $('status').textContent = '';
    $('error').textContent = 'Could not read this PDF: ' + x.message;
    console.error(x);
  } finally {
    $('file').disabled = false;
  }
};
