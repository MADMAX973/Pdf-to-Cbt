# PDF to CBT

Free web app that turns NEET question-paper PDFs into mock tests. No AI services or API keys.

## Status
Working: PDF upload, page rendering and preview.
Not built yet: question extraction, OCR, review/editing, Practice Mode, Exam Mode, scoring.

## Run
Backend (terminal 1):

    cd backend
    pip install -r requirements.txt
    python -m uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload

Frontend (terminal 2):

    cd frontend
    npm install
    npm run dev -- --host 0.0.0.0

Uploaded PDFs and page images are stored in `backend/data/` (not committed).
