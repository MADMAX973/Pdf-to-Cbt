# PDF to CBT

A free web app that turns question-paper PDFs into mock tests. No AI services, API keys or paid subscriptions.

Each question is shown as an image cut from your PDF, so diagrams and equations look as they do in the paper.

## Two versions

| | Offline app | Codespace app |
|---|---|---|
| Open it | https://madmax973.github.io/Pdf-to-Cbt/ | Run it yourself (below) |
| Needs a server | No | Yes |
| Internet | Only for the first visit and updates | Always, in Codespaces |
| Papers and results | In that browser, on that device | In `backend/data/` |

Both have the same test screens. The offline app reads more paper formats (see below). They do not share data.

## Offline app

1. Open the link with internet on and wait for **✓ Works without internet**.
2. Optional: in the browser menu, choose **Add to Home screen** or **Install app**.

Your PDFs are not uploaded anywhere. Papers and results stay until you delete them, but clearing the browser's site data removes them, a browser low on space may too, and there is no backup or sync between devices. Exam Mode uses your device's clock.

## What it does

- **Extract:** finds the questions, their subjects and options, including questions that continue onto another page.
- **Review:** mark questions for review, remove or restore them. Papers are saved.
- **Practice Mode:** your own pace, optional stopwatch or countdown, progress saved.
- **Exam Mode:** countdown that submits automatically. The clock keeps running if you leave.
- **Answer key (optional):** enter one by one, type it quickly, or read a printed key from a PDF and confirm it.
- **Scoring:** +4 correct, −1 wrong, 0 unanswered. No score without a key. The app never guesses answers.

## What it can read

The offline app works out the layout by itself. There is nothing to choose.

| | Offline app | Codespace app |
|---|---|---|
| One column, questions numbered `1)` | Yes | Yes |
| Two columns, questions numbered `1.` | Yes | No |
| Printed key: `Answer Key(s)` heading above `Q.` and `A.` rows | Yes | Yes |
| Printed key: a list such as `1. (2)` | Yes | No |
| Answer key in a separate PDF | Yes | No |
| Setting subjects when a paper has no subject headings | Yes | No |
| Scanned or photographed pages (you check where each question starts) | Yes | No |

Neither version reads text from pictures (no OCR), so a scanned answer key must be typed in, and questions cut from a scan have no extracted text or options. Neither supports options labelled `(A)`, or bonus and double answers (those questions are left unscored). PDFs need selectable text and must be 100 MB or smaller. Options are `(1)` to `(4)`. Subject headings read: Physics, Chemistry, Biology, Botany, Zoology.

It has been tried on a small number of papers. **Always compare the question counts and a sample of questions with your paper, and a few answers with the printed key.** The app cannot tell if a separate key file belongs to a different test with the same number of questions. The extracted text can miss equations; the images are what count.

Questions are taken to end at an answer key or solutions heading. If a paper has other material after its questions, set **Last question page** before extracting.

## How to use

1. Upload a PDF, then tap **Extract questions**.
2. Check the counts and look through some questions.
3. Optionally add the answer key.
4. Start a Practice or Exam test.

Extracting a paper again deletes its answer key, tests and review marks.

## Run the Codespace app

Needs Python 3.10 or newer, and Node.js 20.19+ or 22.12+. In GitHub Codespaces, use two terminals.

**First time only**

    cd /workspaces/Pdf-to-Cbt/app/backend && pip install -r requirements.txt
    cd /workspaces/Pdf-to-Cbt/app/frontend && npm install

**Terminal 1: backend**

    cd /workspaces/Pdf-to-Cbt/app/backend && python -m uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload

**Terminal 2: frontend**

    cd /workspaces/Pdf-to-Cbt/app/frontend && npm run dev -- --host 0.0.0.0

Open port **5173** from the **Ports** tab.

**To restart both**, run this first, then the two commands above:

    pkill -f "uvicorn app.main:app"; pkill -f vite

## Codespace app: your data

Uploaded PDFs, question images, answer keys and results are stored in `backend/data/`. This folder is **not** saved to GitHub, so it is lost if the Codespace is deleted.

**Back up** (then download `data-backup.zip` from the file list):

    cd /workspaces/Pdf-to-Cbt && rm -f data-backup.zip && zip -qr data-backup.zip app/backend/data

**Restore** (after uploading `data-backup.zip` to the same folder):

    cd /workspaces/Pdf-to-Cbt && unzip -o data-backup.zip

## Privacy

The Codespace app has **no login**. Keep the Codespaces port **Private**. Anyone who can open the app can see, change and delete everything in it. It is not ready to be put on a public website.

Do not add question papers or backups to this repository.

## Code

| File | Purpose |
|---|---|
| `backend/app/main.py` | Upload, saved papers, extraction, review |
| `backend/app/extractor.py` | Finds questions in a PDF |
| `backend/app/trim.py` | Trims blank space from question images |
| `backend/app/attempts.py` | Practice and Exam Mode |
| `backend/app/answerkey.py` | Answer keys and scoring |
| `frontend/src/main.jsx` | Papers and question review |
| `frontend/src/test.jsx` | Test screens and results |
| `frontend/src/key.jsx` | Answer key screen |
| `frontend/src/offline/` | Stands in for the backend in the offline app |
| `frontend/build-offline.mjs` | Builds the offline app into `docs/` |

## Changing the offline app

The screens are shared, but the offline app only changes when it is rebuilt and `docs/` is pushed:

    cd /workspaces/Pdf-to-Cbt/app/frontend && npm install && npm install --no-save esbuild && node build-offline.mjs

The extraction, test and scoring rules exist twice (Python in `backend/app/`, JavaScript in `src/offline/`). A change to a rule both versions have must be made in both. Two-column papers, list-style keys, separate key files and subjects by range exist only in `src/offline/`.

### Scanned papers (offline app)

If a PDF has no text, the app looks at each page picture and guesses where every question starts (a number sticking out at the left of the lines). It cannot be sure, so you go through the pages, tap to add or remove red marks, then cut. Pick "Left column only" when the right column is a translation. Questions are numbered in the order of the marks, so a missed or extra mark shifts the later numbers. Crooked photos are straightened at the cut edges. Subjects can be set by number range afterwards.
