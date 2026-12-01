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

Both have the same screens and features. They do not share data.

## Offline app

1. Open the link with internet on and wait for **✓ Works without internet**.
2. Optional: in the browser menu, choose **Add to Home screen** or **Install app**.

Your PDFs are not uploaded anywhere. Papers and results stay until you delete them, but clearing the browser's site data removes them, a browser low on space may too, and there is no backup or sync between devices. Exam Mode uses your device's clock.

## What it does

- **Extract:** finds the questions, their subjects and options, including questions that continue onto another page.
- **Review:** mark questions for review, remove or restore them. Papers are saved.
- **Practice Mode:** your own pace, optional stopwatch or countdown, progress saved.
- **Exam Mode:** countdown that submits automatically. The clock keeps running if you leave.
- **Answer key (optional):** enter one by one, type it quickly, or read a printed table from the PDF and confirm it.
- **Scoring:** +4 correct, −1 wrong, 0 unanswered. No score without a key. The app never guesses answers.

## What it can read

| Supported | Not supported yet |
|---|---|
| PDFs with selectable text, up to 100 MB | Scanned or photographed papers (no OCR) |
| One-column layout | Two-column layouts |
| Questions numbered `1)`, options `(1)` to `(4)` | Other numbering styles, such as `1.` or `(A)` |
| Subject headings: Physics, Chemistry, Biology, Botany, Zoology | Bonus or multiple-answer questions |
| Printed key: an `Answer Key(s)` heading above `Q.` and `A.` rows | Other answer key layouts, or a key in a separate file |

It has been tried on a small number of papers from one publisher. **Always compare the question counts and a sample of questions with your paper.** The extracted text can miss equations; the images are what count.

Questions are taken to end at an `Answer Key(s)` heading. If a paper has other material after its questions, set **Last question page** before extracting.

## How to use

1. Upload a PDF, then tap **Extract questions**.
2. Check the counts and look through some questions.
3. Optionally add the answer key.
4. Start a Practice or Exam test.

Extracting a paper again deletes its answer key, tests and review marks.
Turn question-paper PDFs into on-screen mock tests.

**Use it:** https://madmax973.github.io/Pdf-to-Cbt/ (phone or PC; works offline after the first visit).

The code is in [`app/`](app/); `docs/` is the built offline website/app. See the [README](app/README.md).
