// The test screens: starting a test, taking it, and the summary afterwards.
import React, {useEffect, useRef, useState} from 'react';
import {API, api, sendJson, subjectName} from './api.js';

const clock = seconds => {
  const s = Math.max(0, Math.round(seconds));
  const two = n => String(n).padStart(2, '0');
  return `${two(Math.floor(s / 3600))}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}`;
};
const modeName = mode => mode === 'exam' ? 'Exam' : 'Practice';

export function bySubject(questions) {
  const groups = [];
  questions.forEach((q, i) => {
    const name = subjectName(q);
    if (groups.at(-1)?.name !== name) groups.push({name, items: []});
    groups.at(-1).items.push({q, i});
  });
  return groups;
}

// Remembered on this device; works without storage too.
function savedZoom() {
  try {
    return localStorage.getItem('zoom') === '1';
  } catch {
    return false;
  }
}

export function QuestionImage({question}) {
  const [zoom, setZoomState] = useState(savedZoom);
  function setZoom(on) {
    setZoomState(on);
    try {
      localStorage.setItem('zoom', on ? '1' : '0');
    } catch { /* not essential */ }
  }
  return <>
    <div className="viewerHead">
      <b>{subjectName(question)} · Q{question.printed_number}</b>
      <small/>
      <button className="plain" onClick={() => setZoom(!zoom)}>{zoom ? 'Fit width' : 'Zoom in'}</button>
    </div>
    <div className="crops">
      <div className={zoom ? 'stack zoomed' : 'stack'}>
        {question.image_urls.map((url, i) =>
          <img key={url} src={API + url} alt={`Question ${question.printed_number}, part ${i + 1}`}/>)}
      </div>
    </div>
  </>;
}

// Shown on a saved paper: start, continue or look back at tests.
export function TestPanel({paperId, questions, keyVersion, onOpen, onAttempts}) {
  const kept = questions.filter(q => !q.removed);
  const subjects = [...new Set(kept.map(q => q.subject))];
  const [attempts, setAttempts] = useState(null);
  const [mode, setMode] = useState('practice');
  const [subject, setSubject] = useState('');
  const [timer, setTimer] = useState('off');
  const [minutes, setMinutes] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const total = kept.filter(q => !subject || q.subject === subject).length;
  const timed = mode === 'exam' || timer === 'countdown';
  const unfinished = attempts?.find(a => !a.submitted);

  async function load() {
    try {
      const rows = await api(`/api/papers/${paperId}/attempts`, undefined, 'Could not load tests');
      setAttempts(rows);
      onAttempts(rows);
    } catch (x) {
      setError(x.message);
    }
  }
  useEffect(() => { load(); }, [paperId, keyVersion]);

  async function start(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const attempt = await api(`/api/papers/${paperId}/attempts`, sendJson({
        mode,
        subject: subject || null,
        timer: mode === 'exam' ? 'countdown' : timer,
        minutes: timed ? Number(minutes || total) : null,
      }), 'Could not start the test');
      onOpen(attempt.attempt_id);
    } catch (x) {
      setError(x.message);
      setBusy(false);
      load();
    }
  }

  async function remove(a) {
    if (!window.confirm(a.submitted ? 'Delete this result?' : 'Discard this unfinished test?')) return;
    try {
      await api('/api/attempts/' + a.attempt_id, {method: 'DELETE'}, 'Could not delete');
    } catch (x) {
      setError(x.message);
    }
    load();
  }

  const label = a => `${modeName(a.mode)} · ${a.subject || 'All subjects'}`;

  return <section className="testPanel">
    <h3>Take a test</h3>
    {error && <div className="error">{error}</div>}
    {attempts && !unfinished && <form onSubmit={start}>
      <div className="choice">
        {['practice', 'exam'].map(m =>
          <button type="button" key={m} className={mode === m ? 'plain on' : 'plain'}
            onClick={() => setMode(m)}>{modeName(m)} Mode</button>)}
      </div>
      <p className="hint">{mode === 'exam'
        ? 'Countdown that submits automatically. The clock keeps running if you leave or refresh.'
        : 'Go at your own pace. Your progress is saved and the timer pauses when you leave.'}</p>
      <div className="fields">
        <label>Questions
          <select value={subject} onChange={e => setSubject(e.target.value)}>
            <option value="">All subjects ({kept.length})</option>
            {subjects.map(s => <option key={s} value={s}>
              {subjectName({subject: s})} ({kept.filter(q => q.subject === s).length})
            </option>)}
          </select>
        </label>
        {mode === 'practice' && <label>Timer
          <select value={timer} onChange={e => setTimer(e.target.value)}>
            <option value="off">Off</option>
            <option value="stopwatch">Stopwatch</option>
            <option value="countdown">Countdown (does not submit)</option>
          </select>
        </label>}
        {timed && <label>Minutes
          <input type="number" inputMode="numeric" min="1" max="600" value={minutes}
            placeholder={total} onChange={e => setMinutes(e.target.value)}/>
        </label>}
      </div>
      <button className="btn" disabled={busy || !total}>Start {modeName(mode).toLowerCase()} ({total} questions)</button>
    </form>}

    {attempts?.map(a => <div className="savedRow" key={a.attempt_id}>
      <button className="savedOpen" onClick={() => onOpen(a.attempt_id)}>
        <b>{a.submitted ? label(a) : 'Continue: ' + label(a)}</b>
        <small>
          {new Date(a.created_at * 1000).toLocaleString()} · {a.attempted} of {a.total} attempted
          {a.score && ` · score ${a.score.score} / ${a.score.max}`}
        </small>
      </button>
      <button className="plain danger" onClick={() => remove(a)}>{a.submitted ? 'Delete' : 'Discard'}</button>
    </div>)}
  </section>;
}

export function Attempt({attemptId, onExit}) {
  const [attempt, setAttempt] = useState(null);
  const [error, setError] = useState('');

  async function load() {
    setError('');
    try {
      setAttempt(await api('/api/attempts/' + attemptId, undefined, 'Could not open the test'));
    } catch (x) {
      setAttempt(null);
      setError(x.message);
    }
  }
  useEffect(() => { load(); }, [attemptId]);

  if (!attempt) return <div className="testPanel">
    {error ? <div className="error">{error}</div> : <p>Opening the test…</p>}
    <button className="plain" onClick={() => onExit(null)}>← All papers</button>
  </div>;
  return attempt.submitted_at
    ? <Summary attempt={attempt} onExit={() => onExit(attempt.paper_id)}/>
    : <Running attempt={attempt} onSubmitted={setAttempt} onReload={load}
        onExit={() => onExit(attempt.paper_id)}/>;
}

function Running({attempt, onSubmitted, onReload, onExit}) {
  const {questions, mode} = attempt;
  const exam = mode === 'exam';
  const first = questions[attempt.current].id;
  const [state, setState] = useState(() => ({
    answers: attempt.answers,
    marked: attempt.marked,
    visited: [...new Set([...attempt.visited, first])],
    current: attempt.current,
  }));
  const [elapsed, setElapsed] = useState(attempt.elapsed);
  const [left, setLeft] = useState(attempt.remaining);
  const [saveError, setSaveError] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);

  // Refs hold the newest values for timers and background saves.
  const latest = useRef({});
  const spent = useRef(attempt.elapsed);
  const queue = useRef(Promise.resolve());
  const dirty = useRef(false);
  const finished = useRef(false);
  const top = useRef(null);
  // The exam end uses the time left reported by the server, not the device date.
  const endsAt = useRef(exam ? Date.now() + attempt.remaining * 1000 : null);
  latest.current = state;

  const body = () => ({...latest.current, elapsed: Math.round(spent.current)});

  // Saves run one after another so an older one can never arrive last.
  function save(keepalive = false) {
    queue.current = queue.current.then(async () => {
      if (finished.current) return;
      dirty.current = false;
      try {
        await api(`/api/attempts/${attempt.attempt_id}/progress`,
          {...sendJson(body()), keepalive}, 'Could not save');
        setSaveError('');
      } catch (x) {
        if (x.status === 409 || x.status === 404) {
          finished.current = true;
          onReload();
        } else {
          dirty.current = true;
          setSaveError('Not saved yet. Retrying…');
        }
      }
    });
    return queue.current;
  }

  async function submit() {
    if (finished.current) return;
    setBusy(true);
    try {
      await queue.current;
      const done = await api(`/api/attempts/${attempt.attempt_id}/submit`, sendJson(body()), 'Could not submit');
      finished.current = true;
      onSubmitted(done);
    } catch (x) {
      setSaveError('Could not submit: ' + x.message);
      setBusy(false);
    }
  }

  async function exit() {
    setBusy(true);
    await save();
    if (!dirty.current || window.confirm('Your last changes are not saved. Leave anyway?')) onExit();
    else setBusy(false);
  }

  useEffect(() => { dirty.current = true; save(); }, [state]);

  useEffect(() => {
    let last = Date.now(), ticks = 0, autoTry = 0;
    const tick = () => {
      const now = Date.now();
      if (document.visibilityState === 'visible') spent.current += Math.min(now - last, 2000) / 1000;
      last = now;
      setElapsed(spent.current);
      if (exam) {
        const remaining = (endsAt.current - now) / 1000;
        setLeft(remaining);
        if (remaining <= 0 && !finished.current && now - autoTry > 5000) {
          autoTry = now;
          submit();
        }
      }
      ticks += 1;
      if (ticks % 10 === 0 && (dirty.current || !exam)) save();
    };
    const hidden = () => {
      if (document.visibilityState === 'hidden') save(true);
      else last = Date.now();
    };
    const timer = setInterval(tick, 1000);
    document.addEventListener('visibilitychange', hidden);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', hidden);
    };
  }, []);

  const timeUp = exam && left <= 0;
  const question = questions[state.current];
  const answer = state.answers[question.id];
  const isMarked = state.marked.includes(question.id);

  function go(i, scroll) {
    if (i < 0 || i >= questions.length) return;
    setState(s => ({...s, current: i, visited: [...new Set([...s.visited, questions[i].id])]}));
    if (scroll) top.current.scrollIntoView({block: 'start'});
  }
  function choose(n) {
    if (timeUp) return;
    setState(s => {
      const answers = {...s.answers};
      if (answers[question.id] === n) delete answers[question.id];
      else answers[question.id] = n;
      return {...s, answers};
    });
  }
  function mark() {
    if (timeUp) return;
    setState(s => ({...s, marked: s.marked.includes(question.id)
      ? s.marked.filter(id => id !== question.id) : [...s.marked, question.id]}));
  }

  useEffect(() => {
    const key = e => {
      if (confirming || busy || e.ctrlKey || e.metaKey || e.altKey) return;
      if (['1', '2', '3', '4'].includes(e.key)) choose(Number(e.key));
      else if (e.key === 'ArrowRight') go(state.current + 1);
      else if (e.key === 'ArrowLeft') go(state.current - 1);
      else if (e.key.toLowerCase() === 'm') mark();
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  });

  const status = q => {
    if (state.marked.includes(q.id)) return state.answers[q.id] ? 'marked answered' : 'marked';
    if (state.answers[q.id]) return 'answered';
    return state.visited.includes(q.id) ? 'skipped' : '';
  };
  const answered = Object.keys(state.answers).length;
  const seen = questions.filter(q => state.visited.includes(q.id) && !state.answers[q.id]).length;

  const countdownLeft = exam ? left
    : attempt.timer === 'countdown' ? attempt.minutes * 60 - elapsed : null;
  const timeText = countdownLeft !== null ? clock(Math.ceil(countdownLeft))
    : attempt.timer === 'stopwatch' ? clock(Math.floor(elapsed)) : null;

  return <div className="test" ref={top}>
    <div className="testBar">
      <div><b>{modeName(mode)} Mode</b><small>{answered} of {questions.length} answered</small></div>
      {timeText && <span className={countdownLeft !== null && countdownLeft < 300 ? 'time low' : 'time'}>{timeText}</span>}
      <button className="plain" disabled={busy} onClick={exit}>{exam ? 'Exit' : 'Save and exit'}</button>
      <button className="btn" disabled={busy} onClick={() => setConfirming(true)}>Submit</button>
    </div>
    {!exam && attempt.timer === 'countdown' && countdownLeft <= 0 &&
      <p className="warning">Time's up. You can keep going, or submit when you are ready.</p>}
    {timeUp && <p className="warning">Time's up. Submitting your saved answers…</p>}
    {saveError && <div className="error">{saveError}</div>}

    <div className="testBody">
      <div className="viewer">
        <QuestionImage key={question.id} question={question}/>
        <div className="answers" role="group" aria-label="Your answer">
          {[1, 2, 3, 4].map(n =>
            <button key={n} className={answer === n ? 'chosen' : ''} aria-pressed={answer === n}
              disabled={busy || timeUp} onClick={() => choose(n)}>{n}</button>)}
        </div>
        <button className={isMarked ? 'plain markButton on' : 'plain markButton'} disabled={busy || timeUp} onClick={mark}>
          {isMarked ? 'Marked for review (tap to unmark)' : 'Mark for review'}
        </button>
        <div className="nav">
          <button className="btn" disabled={state.current === 0} onClick={() => go(state.current - 1)}>Previous</button>
          <button className="btn" disabled={state.current === questions.length - 1} onClick={() => go(state.current + 1)}>Next</button>
        </div>
      </div>

      <div className="palette">
        <div className="legend">
          <span className="answered">Answered {answered}</span>
          <span className="skipped">Not answered {seen}</span>
          <span>Not visited {questions.length - state.visited.length}</span>
          <span className="marked">Marked {state.marked.length}</span>
        </div>
        {bySubject(questions).map(group => <div key={group.items[0].q.id}>
          <h3>{group.name}</h3>
          <div className="numbers">
            {group.items.map(({q, i}) =>
              <button key={q.id} className={`${status(q)} ${i === state.current ? 'here' : ''}`}
                onClick={() => go(i, true)}>{q.printed_number}</button>)}
          </div>
        </div>)}
      </div>
    </div>

    {confirming && <div className="overlay">
      <div className="dialog" role="dialog" aria-label="Submit test">
        <h3>Submit the test?</h3>
        <p>Answered: {answered}<br/>Unanswered: {questions.length - answered}<br/>
          Marked for review: {state.marked.length}</p>
        <p>You cannot change answers after submitting.</p>
        <div className="nav">
          <button className="plain" disabled={busy} onClick={() => setConfirming(false)}>Go back</button>
          <button className="btn" disabled={busy} onClick={submit}>Yes, submit</button>
        </div>
      </div>
    </div>}
  </div>;
}

function Summary({attempt, onExit}) {
  const {questions, answers, marked, key, score} = attempt;
  const result = q => !key[q.id] ? '' : !answers[q.id] ? 'blank' : answers[q.id] === key[q.id] ? 'right' : 'wrong';
  const [open, setOpen] = useState(null);
  const answered = Object.keys(answers).length;
  const shown = open === null ? null : questions[open];
  const image = useRef(null);
  useEffect(() => { image.current?.scrollIntoView({block: 'start'}); }, [open]);

  return <div className="test">
    <button className="plain back" onClick={onExit}>← Back to paper</button>
    <div className="summary">
      <b>{modeName(attempt.mode)} test submitted</b>
      <small>{attempt.filename} · {attempt.subject || 'All subjects'}</small>
      {score && <p className="score">{score.score} <small>out of {score.max}</small></p>}
      <div className="chips">
        {score && <>
          <span>Correct: {score.correct} (+{4 * score.correct})</span>
          <span>Wrong: {score.wrong} (−{score.wrong})</span>
          <span>Unanswered with a key: {score.unanswered} (0)</span>
          {score.unscored > 0 && <span>Not scored, no key: {score.unscored}</span>}
        </>}
        <span>Total: {questions.length}</span>
        <span>Attempted: {answered}</span>
        <span>Unanswered: {questions.length - answered}</span>
        <span>Marked for review: {marked.length}</span>
        <span>Time taken: {clock(attempt.elapsed)}</span>
      </div>
      <small>{score
        ? 'Marking: +4 correct, −1 wrong, 0 unanswered. The score is only as accurate as the saved answer key.'
        : 'No score is shown because there is no answer key. Your answers are saved: add a key on the paper page, then open this result again.'}</small>
    </div>

    {shown && <div className="viewer" ref={image}>
      <QuestionImage key={shown.id} question={shown}/>
      <p><b>Your answer: {answers[shown.id] || 'not answered'}
        {score && ` · Correct answer: ${key[shown.id] || 'not in key'}`}</b></p>
      <button className="plain" onClick={() => setOpen(null)}>Close</button>
    </div>}

    <div className="palette">
      <p className="hint">Your selected option is shown under each question number. Tap one to see the question.
        {score && ' Green is correct, red is wrong, white was not answered or has no key.'}</p>
      {bySubject(questions).map(group => <div key={group.items[0].q.id}>
        <h3>{group.name}</h3>
        <div className="numbers choices">
          {group.items.map(({q, i}) =>
            <button key={q.id} className={`${result(q)} ${i === open ? 'here' : ''}`} onClick={() => setOpen(i)}>
              {q.printed_number}<small>{answers[q.id] || '–'}</small>
            </button>)}
        </div>
      </div>)}
    </div>
  </div>;
}
