// The answer key panel: one by one, quick entry, or read from the PDF.
import React, {useEffect, useState} from 'react';
import {OFFLINE, api, sendJson, subjectName} from './api.js';
import {QuestionImage, bySubject} from './test.jsx';

// Question numbers with an option shown under each.
function KeyGrid({questions, values, current, onPick}) {
  return bySubject(questions).map(group => <div key={group.items[0].q.id}>
    <h3>{group.name}</h3>
    <div className="numbers choices">
      {group.items.map(({q, i}) =>
        <button type="button" key={q.id} className={i === current ? 'here' : ''} onClick={() => onPick?.(i)}>
          {q.printed_number}<small>{values[q.id] || '–'}</small>
        </button>)}
    </div>
  </div>);
}

// "2 3 2 4" or "2324". Use x, - or 0 to skip a question.
function parseQuick(text) {
  if (/[^0-4xX\-\s,]/.test(text)) {
    throw Error('Use only the digits 1 to 4, and x to skip. Do not include question numbers.');
  }
  return [...text.replace(/[\s,]/g, '')].map(c => '1234'.includes(c) ? Number(c) : null);
}

export function KeyPanel({paperId, questions, unfinished, onSaved}) {
  const [key, setKey] = useState(null);
  const [open, setOpen] = useState(false);
  const [method, setMethod] = useState('one');
  const [index, setIndex] = useState(0);
  const [text, setText] = useState('');
  const [subject, setSubject] = useState('');
  const [proposal, setProposal] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const subjects = [...new Set(questions.map(q => q.subject))];
  const count = key ? Object.keys(key).length : 0;

  useEffect(() => {
    api(`/api/papers/${paperId}/key`, undefined, 'Could not load the key')
      .then(r => { setKey(r.key); onSaved(Object.keys(r.key).length, false); })
      .catch(x => setError(x.message));
  }, [paperId]);

  function toggle() {
    if (!open && (count || unfinished) &&
        !window.confirm(unfinished
          ? 'You have an unfinished test. The answer key shows correct answers. Open it anyway?'
          : 'This shows the correct answers. Open it?')) return;
    setOpen(!open);
  }

  function pickMethod(name) {
    setMethod(name);
    setProposal(null);
    setError('');
    setMessage('');
  }

  async function save(next, note) {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const saved = await api(`/api/papers/${paperId}/key`, sendJson({key: next}), 'Could not save the key');
      setKey(saved.key);
      setProposal(null);
      setMessage(note);
      onSaved(Object.keys(saved.key).length, true);
    } catch (x) {
      setError(x.message);
    } finally {
      setBusy(false);
    }
  }

  function choose(question, n) {
    const next = {...key};
    if (next[question.id] === n) delete next[question.id];
    else next[question.id] = n;
    save(next, '');
  }

  function checkQuick(e) {
    e.preventDefault();
    setError('');
    setMessage('');
    setProposal(null);
    try {
      const values = parseQuick(text);
      const target = questions.filter(q => !subject || q.subject === subject);
      if (!values.length) throw Error('Type the answers first.');
      if (values.length > target.length) {
        throw Error(`That is ${values.length} answers for ${target.length} questions.`);
      }
      const next = {...key};
      values.forEach((v, i) => {
        if (v) next[target[i].id] = v;
        else delete next[target[i].id];
      });
      setProposal({key: next, shown: target, note:
        `${values.length} of ${target.length} questions entered.` +
        (values.length < target.length ? ' Check that none were left out.' : '')});
    } catch (x) {
      setError(x.message);
    }
  }

  async function readPdf(file) {
    let options = {method: 'POST'};
    if (file) {
      const body = new FormData();
      body.append('file', file);
      options = {method: 'POST', body};
    }
    setBusy(true);
    setError('');
    setMessage('');
    setProposal(null);
    try {
      const found = await api(`/api/papers/${paperId}/key/read`, options, 'Could not read the key');
      setProposal({key: found.key, shown: questions, note:
        `Read ${Object.keys(found.key).length} of ${questions.length} answers from ${file ? file.name + ', ' : ''}PDF page ${found.pages.join(', ')}. ` +
        (found.unreadable.length ? `${found.unreadable.length} entries are not a single option (1 to 4) and will not be scored. ` : '') +
        'Compare a few from each subject with the printed key before confirming.'});
    } catch (x) {
      setError(x.message);
    } finally {
      setBusy(false);
    }
  }

  function confirmProposal() {
    if (count && !window.confirm('Replace the saved key with this one?')) return;
    save(proposal.key, 'Answer key saved.');
  }

  const question = questions[Math.min(index, questions.length - 1)];

  return <section className="testPanel">
    <button className="plain keyToggle" onClick={toggle} disabled={!key}>
      Answer key ({count} of {questions.length}) {open ? '▲' : '▼'}
    </button>
    {!open && error && <div className="error">{error}</div>}
    {open && <>
      <p className="hint">Optional. Without it, tests show your choices but no score. Questions left blank here are not scored.</p>
      <div className="choice">
        {[['one', 'One by one'], ['quick', 'Quick entry'], ['pdf', 'From PDF']].map(([name, label]) =>
          <button key={name} className={method === name ? 'plain on' : 'plain'} onClick={() => pickMethod(name)}>{label}</button>)}
      </div>
      {error && <div className="error">{error}</div>}
      {message && <p className="hint">{message}</p>}

      {method === 'one' && question && <>
        <QuestionImage key={question.id} question={question}/>
        <p className="hint">Tap the correct option. Tap it again to clear. Saved at once.</p>
        <div className="answers" role="group" aria-label="Correct option">
          {[1, 2, 3, 4].map(n =>
            <button key={n} className={key[question.id] === n ? 'chosen' : ''} aria-pressed={key[question.id] === n}
              disabled={busy} onClick={() => choose(question, n)}>{n}</button>)}
        </div>
        <div className="nav">
          <button className="btn" disabled={index === 0} onClick={() => setIndex(index - 1)}>Previous</button>
          <button className="btn" disabled={index >= questions.length - 1} onClick={() => setIndex(index + 1)}>Next</button>
        </div>
        <KeyGrid questions={questions} values={key} current={index} onPick={setIndex}/>
      </>}

      {method === 'quick' && <form onSubmit={checkQuick}>
        <div className="fields">
          <label>Answers for
            <select value={subject} onChange={e => { setSubject(e.target.value); setProposal(null); }}>
              <option value="">All questions ({questions.length})</option>
              {subjects.map(s => <option key={s} value={s}>
                {subjectName({subject: s})} ({questions.filter(q => q.subject === s).length})
              </option>)}
            </select>
          </label>
        </div>
        <textarea rows="5" value={text} placeholder="2 3 2 4 3 …  (in order; x skips one)"
          onChange={e => { setText(e.target.value); setProposal(null); }}/>
        <button className="btn">Check</button>
      </form>}

      {method === 'pdf' && <>
        <p className="hint">Copies a printed answer key. Nothing is saved until you confirm.</p>
        <div className="actions">
          <button className="btn" disabled={busy} onClick={() => readPdf()}>{busy ? 'Reading…' : 'Read key from this paper'}</button>
          {OFFLINE && <label className="btn">
            Choose answer key PDF
            <input type="file" accept="application/pdf,.pdf" disabled={busy}
              onChange={e => { const file = e.target.files?.[0]; e.target.value = ''; if (file) readPdf(file); }}/>
          </label>}
        </div>
      </>}

      {proposal && <>
        <p className="warning">{proposal.note}</p>
        <div className="actions">
          <button className="btn" disabled={busy} onClick={confirmProposal}>Confirm and save</button>
          <button className="plain" disabled={busy} onClick={() => setProposal(null)}>Cancel</button>
        </div>
        <KeyGrid questions={proposal.shown} values={proposal.key}/>
      </>}

      {count > 0 && <div className="actions">
        <button className="plain danger" disabled={busy} onClick={() => {
          if (window.confirm('Delete the whole answer key?')) save({}, 'Answer key deleted.');
        }}>Delete key</button>
      </div>}
    </>}
  </section>;
}
