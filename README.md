# PDF to Mock Test

Turn a question-paper PDF into an on-screen mock test, free. Built for NEET, JEE and similar exam students.

No account, no AI, no ads, no paid plan. Your PDFs never leave your device.

**Use it in the browser (phone or PC):** https://ubaidsomehow.github.io/Question-paper-to-interactive-tests/

**Android app:** download the APK from the [latest release](https://github.com/ubaidsomehow/Question-paper-to-interactive-tests/releases/latest).

Each question is shown as a picture cut from your PDF, so diagrams and equations look exactly as in the paper.

## Get started

**In the browser**

1. Open the link above with internet on and wait for **✓ Works without internet**. After that it works offline.
2. Optional: in your browser menu choose **Add to Home screen** or **Install app**.

**On Android**

1. Open the [latest release](https://github.com/ubaidsomehow/Question-paper-to-interactive-tests/releases/latest) and download the `.apk` file.
2. Open it. If Android asks, allow installs from your browser.
3. Later versions are installed the same way, over the old one. Your saved papers stay.

## Using it

1. Upload a PDF and tap **Extract questions**. A page counter shows progress.
2. Check that the number of questions matches your paper and look through a few.
3. Optionally add the answer key.
4. Start a Practice or Exam test.

## What it does

- **Extract:** finds the questions, their subjects and options, including questions that run onto the next page.
- **Review:** mark questions for review, remove or restore them. Papers are saved.
- **Practice Mode:** your own pace, optional stopwatch or countdown, progress saved.
- **Exam Mode:** countdown that submits automatically. The clock keeps running if you leave.
- **Answer key (optional):** type it in, enter it quickly, or read a printed key from a PDF and confirm it.
- **Scoring:** +4 correct, −1 wrong, 0 unanswered. There is no score without an answer key. The app never guesses answers.

## What it can read

| | |
|---|---|
| One column, questions numbered `1)` | Yes |
| Two columns, questions numbered `1.` or `Q1` | Yes |
| Printed key with an `Answer Key` heading and `Q.` / `A.` rows | Yes |
| Printed key as a list such as `1. (2)` | Yes |
| Answer key in a separate PDF | Yes |
| Papers with no subject headings (you set the subjects) | Yes |
| Scanned or photographed papers | Partly, see below |

**Scanned papers (pictures of pages).** There is no text to read, so the app guesses where each question starts and shows red marks. Go through every page, tap beside a question number to add a missed mark and tap a mark to remove a wrong one. Question numbers follow the order of the marks, so one missed or extra mark shifts all the later ones. Scanned answer keys cannot be read; type the key in.

**Check marks with OCR (optional).** Below the page, this button reads the printed number beside each mark and shows what it found. Marks where no number could be read, or the number does not fit, turn orange; the page also says where the printed numbers first stop matching the marks (an extra or missing mark is just before that) and lists numbers it did not find. This is only a hint, because OCR can be wrong: an orange mark is often a real question. It takes a minute or two, runs on your device, and never reads question text. The website downloads about 10 MB the first time you use it, and keeps it for offline use; the Android app has it built in.

**Not supported:** options labelled `(A)`, and bonus or double-answer questions (those are left unscored). Options should be `(1)` to `(4)`. Subject headings read: Physics, Chemistry, Biology, Botany, Zoology. PDFs must be 100 MB or smaller.

If a paper has other material after its questions, set **Last question page** before extracting.

## Please check the results

The app has been tried on a limited number of papers. **Always compare the question count and a sample of questions with your paper, and a few answers with the printed key.** It cannot tell whether a separate key file belongs to a different test with the same number of questions. The extracted text can miss equations; the question pictures are what count.

## Your data and privacy

- PDFs, papers, answers and results stay on your device. Nothing is uploaded.
- They stay until you delete them. Clearing your browser's site data or the app's data removes them, and a phone very low on space may too. There is no backup or sync between devices or between the website and the app.
- Exam Mode uses your device's clock.
- Extracting a paper again deletes its answer key, tests and review marks.

## If something goes wrong

- Stuck on **Extracting** or loading: close and reopen the app, then try again. A large scanned PDF can take a few minutes; the page counter shows it is still working.
- Still stuck: clearing the site's or app's data fixes it, but this deletes your saved papers and results.
- Found a problem: [open an issue](https://github.com/ubaidsomehow/Question-paper-to-interactive-tests/issues) and say which paper type it was (do not attach copyrighted papers you cannot share).

For how the code is organised, see [app/README.md](app/README.md).
