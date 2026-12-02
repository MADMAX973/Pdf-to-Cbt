# PDF to CBT

A free web app that turns question-paper PDFs into mock tests. No AI services, API keys or paid subscriptions.
Mainly for NEET JEE etc Exam Students
Each question is shown as an image cut from your PDF, so diagrams and equations look as they do in the paper.

##

| | Offline app |
|---|---|---|
| Open it | https://madmax973.github.io/Pdf-to-Cbt/ |   
| Needs a server | No |     
| Internet | Only for the first visit and updates |    
| Papers and results | In that browser, on that device |    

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
Turn question-paper PDFs into on-screen mock tests.

**Use it:** https://madmax973.github.io/Pdf-to-Cbt/ (phone or PC; works offline after the first visit).

The code is in [`app/`](app/); `docs/` is the built offline website/app. See the [README](app/README.md).

### Scanned papers (offline app)

If a PDF has no text, the app looks at each page picture and guesses where every question starts (a number sticking out at the left of the lines). It cannot be sure, so you go through the pages, tap to add or remove red marks, then cut. Pick "Left column only" when the right column is a translation. Questions are numbered in the order of the marks, so a missed or extra mark shifts the later numbers. Crooked photos are straightened at the cut edges. Subjects can be set by number range afterwards.
