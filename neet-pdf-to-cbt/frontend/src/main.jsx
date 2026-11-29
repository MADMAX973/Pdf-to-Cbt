import React, {useState} from 'react';
import {createRoot} from 'react-dom/client';
import {Upload, FileText, CheckCircle2, AlertCircle, BookOpen} from 'lucide-react';
import './style.css';

// Empty: requests go through the Vite proxy (see vite.config.js).
const API = '';

function pageHint(page) {
  const labels = page.detected_question_numbers.length;
  if (labels) return `${labels} possible labels`;
  return page.text_available ? 'Text found' : 'Scanned/image page';
}

function App() {
  const [paper, setPaper] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [idx, setIdx] = useState(0);

  async function upload(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    setPaper(null);
    setBusy(true);
    const data = new FormData();
    data.append('file', file);
    try {
      const response = await fetch(API + '/api/papers', {method: 'POST', body: data});
      const body = await response.text();
      let result;
      try {
        result = JSON.parse(body);
      } catch {
        throw Error(`The backend did not answer properly (HTTP ${response.status}). Is it running?`);
      }
      if (!response.ok) throw Error(result.detail || 'Upload failed');
      setIdx(0);
      setPaper(result);
    } catch (x) {
      setError(x.message);
    } finally {
      setBusy(false);
      e.target.value = '';
    }
  }

  const page = paper?.pages[idx];

  return <main className="shell">
    <header>
      <div className="brand">
        <div className="logo"><BookOpen/></div>
        <div><b>PDF to CBT</b><small>Question paper to mock test</small></div>
      </div>
      <span className="pill">FREE</span>
    </header>

    <section className="hero">
      <p className="eyebrow">YOUR QUESTION BANK WORKSPACE</p>
      <h1>Turn NEET PDFs into<br/><span>practice tests.</span></h1>
      <p>Upload a paper and inspect its pages. Question extraction and tests are being built next.</p>
    </section>

    <section className="upload">
      <div className="uploadIcon"><Upload/></div>
      <div className="uploadText"><b>Upload question paper</b><small>PDF only · Maximum 100 MB</small></div>
      <label className="btn">
        {busy ? 'Processing…' : 'Choose PDF'}
        <input type="file" accept="application/pdf,.pdf" onChange={upload} disabled={busy}/>
      </label>
    </section>

    {error && <div className="error"><AlertCircle size={17}/>{error}</div>}
    {busy && <p className="notice">Rendering PDF pages…</p>}

    {paper && <>
      <div className="paperHead">
        <div>
          <p className="eyebrow">UPLOADED PAPER</p>
          <h2><FileText size={19}/> {paper.filename}</h2>
          <small>{paper.page_count} pages · ID {paper.paper_id}</small>
        </div>
        <span className="ok"><CheckCircle2 size={16}/> Processed</span>
      </div>
      <div className="workspace">
        <aside>
          <h3>Pages ({paper.page_count})</h3>
          {paper.pages.map((p, i) =>
            <button className={idx === i ? 'page active' : 'page'} key={p.page_number} onClick={() => setIdx(i)}>
              Page {p.page_number}<small>{pageHint(p)}</small>
            </button>)}
        </aside>
        <section className="preview">
          <div className="previewHead"><b>Page {page.page_number}</b></div>
          <img src={API + page.image_url} alt={'PDF page ' + page.page_number}/>
        </section>
      </div>
    </>}

    {!paper && !busy && <div className="steps">
      <div><b>01</b><strong>Upload PDF</strong><small>Import a NEET paper</small></div>
      <div><b>02</b><strong>Verify questions</strong><small>Extract and correct</small></div>
      <div><b>03</b><strong>Take CBT</strong><small>Practice or exam mode</small></div>
    </div>}
    <footer>Always check extracted questions against the original paper.</footer>
  </main>;
}

createRoot(document.getElementById('root')).render(<App/>);
