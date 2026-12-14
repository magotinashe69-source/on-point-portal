// Offline mode, driven in a real browser.
//
//   npm run check:offline:browser   (start the server first: npm run dev)
//
// npm run check:offline proves the SERVER keeps its half of the promise: the
// same work arriving twice is stored once. This proves the other half, which
// happens entirely on a child's phone and cannot be tested by sending requests
// to anything:
//
//   * a paper saved to the device just by opening it while there is signal
//   * answers kept as they are typed, through a reload and a returning signal
//   * answered with the network genuinely pulled out
//   * handed in, and kept — not refused, not lost
//   * sent on its own when the signal comes back, exactly once.
//
// Chrome's own network emulation is what makes it real: navigator.onLine really
// does go false and fetch() really does reject, which is the only way to
// exercise the paths a phone in a valley takes.
//
// The last section is the one that could not be produced any other way. A
// hand-in is held at the moment the SERVER HAS ALREADY STORED IT and the reply
// is still in the air, and the app is reloaded underneath it — the exact shape
// of a child closing the app on a bad connection. The work must not be thrown
// away (the school has not said anything yet), and when it is sent again it
// must not be stored twice.
//
// The service worker is NOT tested here: it is deliberately never registered in
// development. That is what check:offline:pwa is for.

import { OFFLINE_TEXT } from "../shared/offline";
import { Browser, type Page } from "./chrome";
import { onCleanup, runCheck } from "./cleanup";

const BASE = "http://localhost:5000";
const TEACHER = { email: "onpointeducationcentremoza@gmail.com", password: "onpoint123" };
const CHILD_PASSWORD = "offline123";

let passed = 0;
let failed = 0;
function check(ok: boolean, description: string, detail = "") {
  if (ok) { passed++; console.log(`  PASS  ${description}`); }
  else { failed++; console.log(`  FAIL  ${description}${detail ? ` — ${detail}` : ""}`); }
}
function section(title: string) { console.log(`\n${title}`); }

/**
 * A fixture that has to exist for the run to mean anything.
 *
 * Deliberately NOT a check: a pupil who could not be created is not a failed
 * check, it is a run that never happened, and counting it as one failure among
 * thirty passes would read like a small problem instead of a wasted run.
 */
function must<T>(value: T | undefined | null, what: string): T {
  if (value === undefined || value === null) throw new Error(`Could not set up ${what}.`);
  return value;
}

class Session {
  private cookie = "";
  async request(method: string, path: string, body?: unknown) {
    const res = await fetch(BASE + path, {
      method,
      headers: {
        ...(body ? { "Content-Type": "application/json" } : {}),
        ...(this.cookie ? { Cookie: this.cookie } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      redirect: "manual",
    });
    const setCookie = res.headers.get("set-cookie");
    if (setCookie) this.cookie = setCookie.split(";")[0];
    let json: any = null;
    try { json = JSON.parse(await res.text()); } catch { /* not JSON */ }
    return { status: res.status, body: json };
  }
  get(p: string) { return this.request("GET", p); }
  post(p: string, b?: unknown) { return this.request("POST", p, b); }
  delete(p: string) { return this.request("DELETE", p); }
}

const stamp = Date.now().toString().slice(-6);
const FORM = "Stage 3";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// --- Reading the device itself ---
//
// Straight out of IndexedDB rather than off the screen. What a page happens to
// be showing is a rendering question; what is on the device is the promise.

const OPEN_DEVICE_STORE = (store: string) => `
  return await new Promise((resolve, reject) => {
    const request = indexedDB.open("onpoint-offline");
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains("${store}")) { resolve([]); return; }
      const all = db.transaction("${store}", "readonly").objectStore("${store}").getAll();
      all.onsuccess = () => resolve(all.result);
      all.onerror = () => reject(all.error);
    };
  });
`;

function outbox(page: Page): Promise<any[]> {
  return page.evaluate<any[]>(OPEN_DEVICE_STORE("outbox"));
}

function savedPapers(page: Page): Promise<any[]> {
  return page.evaluate<any[]>(OPEN_DEVICE_STORE("papers"));
}

/**
 * A field that would be a CHILD'S RESULT, anywhere in what is on the device.
 *
 * Matched as whole field names rather than as text, and that distinction is the
 * entire point: a saved paper legitimately carries `maxScore` and `totalMarks`
 * — what a question is worth, which is part of the question. What it must never
 * carry is `totalScore` or `feedback` — what this child got, which goes stale
 * the moment a teacher changes a mark.
 */
const RESULT_FIELDS = new Set([
  "totalscore", "score", "percentage", "grade", "feedback", "iscorrect", "markedat", "mark",
]);
function holdsAResult(value: unknown, path = ""): string | null {
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      const found = holdsAResult(value[i], `${path}[${i}]`);
      if (found) return found;
    }
    return null;
  }
  if (value && typeof value === "object") {
    for (const [field, inner] of Object.entries(value)) {
      if (RESULT_FIELDS.has(field.toLowerCase())) return `${path}.${field}`;
      const found = holdsAResult(inner, `${path}.${field}`);
      if (found) return found;
    }
  }
  return null;
}

async function main() {
  console.log(`\nOffline mode in a real browser (run ${stamp})\n`);

  // =======================================================================
  // A class, a paper, and a child — made over HTTP, because none of it is
  // what is being tested.
  // =======================================================================

  const teacher = new Session();
  const login = await teacher.post("/api/auth/teacher/login", TEACHER);
  if (!login.body?.success) {
    console.log("\n  Could not sign in as the teacher. Is the server running? (npm run dev)\n");
    failed++;
    return;
  }

  const pupil = must((await teacher.post("/api/students", {
    studentId: `OFFB-${stamp}`, fullName: `Browser Child ${stamp}`, gender: "Female", form: FORM,
  })).body?.student, "a pupil");
  onCleanup(`pupil ${pupil.id}`, () => teacher.delete(`/api/students/${pupil.id}`));

  const questions = [2, 3, 4, 5].map((n, i) => ({
    id: `q${i + 1}`, questionText: `What is ${n} + ${n}?`, maxScore: 1,
    type: "numeric", correctNumber: n * 2, tolerance: 0,
  }));
  const rightAnswers = questions.map((q) => String(q.correctNumber));

  async function makePaper(title: string) {
    const paper = must((await teacher.post("/api/assignments", {
      subject: "MATHS", topic: "Adding", form: FORM, title,
      instructions: "Answer all four.", dueDate: "2026-12-01", totalMarks: 4,
      createdById: 1, questions,
    })).body?.assignment, "a paper");
    onCleanup(`assignment ${paper.id}`, () => teacher.delete(`/api/assignments/${paper.id}`));
    return paper;
  }

  const paper = await makePaper(`Browser paper ${stamp}`);
  const second = await makePaper(`Browser paper two ${stamp}`);
  const third = await makePaper(`Browser paper three ${stamp}`);
  const fourth = await makePaper(`Browser paper four ${stamp}`);
  const fifth = await makePaper(`Browser paper five ${stamp}`);

  // A younger brother who shares the phone.
  const sibling = must((await teacher.post("/api/students", {
    studentId: `OFFB2-${stamp}`, fullName: `Sibling Child ${stamp}`, gender: "Male", form: FORM,
  })).body?.student, "a second pupil");
  onCleanup(`pupil ${sibling.id}`, () => teacher.delete(`/api/students/${sibling.id}`));

  // The child's first login sets their password, so this is also what puts one
  // on the account the browser is about to use.
  const child = new Session();
  must((await child.post("/api/auth/student/login", {
    fullName: pupil.fullName, password: CHILD_PASSWORD,
  })).body?.success || null, "the pupil's login");

  /** What the SCHOOL has, asked over HTTP — never through the browser. */
  async function submissionsAtSchool(assignmentId: number): Promise<any[]> {
    const res = await child.get(`/api/submissions?assignmentId=${assignmentId}&studentId=${pupil.id}`);
    return Array.isArray(res.body) ? res.body : [];
  }

  // Ask the dev server for the app once, before Chrome does.
  //
  // Vite compiles on the first request after a restart, and until it has, every
  // navigation is slow enough to look like a hang. Doing it here means the
  // waiting happens in one obvious place instead of surfacing as a mysterious
  // timeout somewhere in the middle of the checks.
  await warmUp();

  const browser = await Browser.launch();
  onCleanup("the browser", () => browser.close());

  const page = await browser.newPage();

  // =======================================================================
  section("A child signing in on their own phone");
  // =======================================================================

  await page.goto(`${BASE}/student/login`);
  check(await page.exists("input-fullname"), "the app opens in a real browser");

  await page.fill("input-fullname", pupil.fullName);
  await page.fill("input-password", CHILD_PASSWORD);
  await page.click("button-login");
  await page.waitFor(`return location.pathname === "/student/dashboard"`, "the dashboard to open");
  check(true, "the child is signed in and lands on their dashboard");

  // =======================================================================
  section("Saving a paper to the device, while there is still signal");
  // =======================================================================

  await page.goto(`${BASE}/student/submit/${paper.id}`);
  await page.waitForTestId("button-submit");
  check((await page.bodyText()).includes(paper.title), "the paper opens");

  await savedByOpening(page);
  check(true, "opening it is enough: the page says it is saved, with nothing tapped");
  check(await statusOf(page, "homework-status") === "notDone", "and its status is Not done",
    await statusOf(page, "homework-status"));

  const papers = await savedPapers(page);
  const savedPaper = papers.find((p) => p.key === `${pupil.id}:${paper.id}`);
  check(!!savedPaper, "the paper really is on the device, under this child's own key",
    `keys: ${papers.map((p) => p.key).join(", ") || "none"}`);

  check(savedPaper?.assignment?.questions?.length === 4,
    "the saved copy carries the questions", `${savedPaper?.assignment?.questions?.length} questions`);

  // A shared family phone gets one of these written to it. It must not be
  // carrying the answer key for a paper nobody has sat yet.
  const key = JSON.stringify(savedPaper?.assignment ?? {});
  check(!/correctNumber|correctOption|correctBool|acceptedAnswers|modelAnswer/.test(key),
    "and no answer key travelled with it");

  // =======================================================================
  section("The signal goes");
  // =======================================================================

  const networkPulledAt = Date.now();
  await browser.setOffline(true);

  await page.waitFor(`return navigator.onLine === false`, "the phone to notice the signal has gone");
  check(true, "the phone knows it has no signal");

  await page.waitForTestId("alert-offline-paper");
  check(true, "the paper says there is no internet instead of showing an error");

  check((await page.bodyText()).includes(OFFLINE_TEXT.markComesLater),
    "and says the mark will come later, so a missing score does not look broken");

  // =======================================================================
  section("Answering it anyway");
  // =======================================================================

  for (let i = 0; i < rightAnswers.length; i++) {
    await page.fill(`input-number-${i}`, rightAnswers[i]);
  }
  const typed = await page.evaluate<string[]>(`
    return Array.from(document.querySelectorAll('[data-testid^="input-number-"]')).map((el) => el.value);
  `);
  check(typed.join(",") === rightAnswers.join(","), "every answer can be typed with no signal",
    `got ${typed.join(",")}`);

  await waitUntil(async () => (await draftOf(page, pupil.id, paper.id)).join(",") === rightAnswers.join(","), 5000);
  check((await draftOf(page, pupil.id, paper.id)).join(",") === rightAnswers.join(","),
    "every answer is already on the phone, with nothing tapped", (await draftOf(page, pupil.id, paper.id)).join(","));

  await page.click("button-submit");
  await page.waitFor(`return location.pathname === "/student/dashboard"`, "the hand-in to be accepted");
  check(true, "handing in is accepted rather than refused");

  check((await page.bodyText()).includes(OFFLINE_TEXT.handedInOffline),
    "and the child is told their work is safe on the phone");

  check((await submissionsAtSchool(paper.id)).length === 0,
    "nothing reached the school — there is no submission");

  const waiting = await outbox(page);
  check(waiting.length === 1, "the work is waiting on the device", `${waiting.length} items`);

  const queued = waiting[0] ?? {};
  check(typeof queued.clientId === "string" && queued.clientId.length >= 8,
    "it carries a device id, which is what makes sending it twice harmless",
    String(queued.clientId));

  const completedAt = new Date(queued.completedAt ?? 0).getTime();
  check(completedAt >= networkPulledAt && completedAt <= Date.now(),
    "it is dated by the child's own clock, in the window they had no signal",
    `${queued.completedAt}`);

  check(holdsAResult(queued) === null,
    "and no mark is stored beside it", `found ${holdsAResult(queued)}`);

  await page.waitForTestId(`status-homework-${paper.id}`);
  check(await statusOf(page, `status-homework-${paper.id}`) === "onPhone",
    "on the home screen its status is Saved on this phone", await statusOf(page, `status-homework-${paper.id}`));

  await page.click(`row-homework-${paper.id}`);
  await page.waitForTestId("alert-waiting-to-send");
  const locked = await page.evaluate<boolean>(`
    return document.querySelector('[data-testid="button-submit"]').matches(":disabled")
      && document.querySelector('[data-testid="input-number-0"]').matches(":disabled");
  `);
  check(locked, "opened again it can be read but not changed or handed in a second time");
  check((await typedNumbers(page)).join(",") === rightAnswers.join(","), "and shows what was handed in");
  await page.evaluate(`history.back()`);
  await page.waitFor(`return location.pathname === "/student/dashboard"`, "the home screen again");

  await page.waitForTestId("sync-status");
  check(await page.exists("badge-offline"), "the dashboard says there is no internet");
  check((await page.textOf("text-sync-summary")).length > 0,
    "and says, in a sentence, that work is waiting to be sent",
    await page.textOf("text-sync-summary"));

  // =======================================================================
  section("The signal comes back");
  // =======================================================================

  // A deliberate few seconds still with no signal, so "when the child finished"
  // and "when it reached the school" are provably different numbers instead of
  // the same instant read twice.
  await sleep(3500);
  const reachedSchoolAt = Date.now();
  await browser.setOffline(false);

  await page.waitFor(`return navigator.onLine === true`, "the phone to notice the signal is back");

  // Nobody taps anything. The queue goes because the connection came back.
  const emptied = await waitUntil(async () => (await outbox(page)).length === 0, 20000);
  check(emptied, "the work goes on its own, with no tap");

  const arrived = await submissionsAtSchool(paper.id);
  check(arrived.length === 1, "the school has exactly one piece of work", `${arrived.length}`);

  const submissionId = arrived[0]?.id;

  // Stored to the second, so this is "the same moment", not "the same string".
  const storedAt = new Date(arrived[0]?.submittedAt ?? 0).getTime();
  const finishedAt = new Date(queued.completedAt).getTime();
  check(Math.abs(storedAt - finishedAt) < 1000,
    "dated when the CHILD finished, by the clock on their own phone",
    `${arrived[0]?.submittedAt} vs ${queued.completedAt}`);

  check(reachedSchoolAt - storedAt >= 2000,
    "and provably NOT when it arrived — it sat on the phone for seconds first",
    `${((reachedSchoolAt - storedAt) / 1000).toFixed(1)}s`);

  // /api/marks/:id answers with the mark spread across the top level, not
  // wrapped — the bare-shape trap CLAUDE.md warns about.
  const markBody = (await child.get(`/api/marks/${submissionId}`)).body;
  const mark = markBody?.mark ?? markBody;
  check(mark?.totalScore === 4, "and marked on arrival, like any other hand-in",
    `totalScore ${mark?.totalScore}`);

  check(await page.exists("text-sync-done"), "the child is told it reached their teacher");

  await page.waitForTestId(`status-homework-${paper.id}`);
  check(await waitUntil(async () => await statusOf(page, `status-homework-${paper.id}`) === "sent", 10000),
    "its status becomes Sent to school, with no reload", await statusOf(page, `status-homework-${paper.id}`));
  check(!(await savedPapers(page)).some((p) => p.assignmentId === paper.id),
    "and the homework is cleared off the phone");

  const deviceAfter = { outbox: await outbox(page), papers: await savedPapers(page) };
  check(holdsAResult(deviceAfter) === null,
    "and the device still holds no mark — a saved score would go stale",
    `found ${holdsAResult(deviceAfter)}`);

  // =======================================================================
  section("The reply that never arrived");
  // =======================================================================
  //
  // The dangerous case, and the only one that needs a browser held open at a
  // precise moment: the work REACHES the school, and the app is closed before
  // the reply gets back. Nothing on the phone knows it arrived.

  await page.goto(`${BASE}/student/submit/${second.id}`);
  await savedByOpening(page);

  await browser.setOffline(true);
  await page.waitFor(`return navigator.onLine === false`, "the signal to go again");
  await page.waitForTestId("alert-offline-paper");
  for (let i = 0; i < rightAnswers.length; i++) {
    await page.fill(`input-number-${i}`, rightAnswers[i]);
  }
  await page.click("button-submit");
  await page.waitFor(`return location.pathname === "/student/dashboard"`, "the second hand-in to be kept");

  const queuedAgain = await outbox(page);
  check(queuedAgain.length === 1, "a second piece of work is waiting on the device",
    `${queuedAgain.length} items`);

  // Catch the hand-in on its way back, after the server has answered it.
  const held: any[] = [];
  page.onRequestPaused((params) => { held.push(params); });
  await page.interceptRequests("*/api/submissions", "Response");

  await browser.setOffline(false);
  const caught = await waitUntil(async () => held.length > 0, 20000);
  check(caught, "the hand-in is caught on its way back, reply still in the air");

  check((await submissionsAtSchool(second.id)).length === 1,
    "the school has the work — but the phone has not been told yet");

  const midSend = await outbox(page);
  check(midSend.length === 1 && midSend[0]?.state === "sending",
    "the work is still on the device: nothing is thrown away before the school confirms it",
    `${midSend.length} items, state ${midSend[0]?.state}`);

  // The app is reloaded before it can hear the answer, and the interception is
  // lifted only once the page that was listening for it is already gone.
  const reloading = page.reload();
  await page.stopIntercepting();
  await reloading;

  const emptiedAfterReload = await waitUntil(async () => (await outbox(page)).length === 0, 25000);
  check(emptiedAfterReload, "the reopened app sends it again and the queue empties");

  const secondAtSchool = await submissionsAtSchool(second.id);
  check(secondAtSchool.length === 1,
    "and the school still has exactly ONE copy of it", `${secondAtSchool.length}`);
  check(secondAtSchool[0]?.clientSubmissionId === queuedAgain[0]?.clientId, "under the id it was first given");

  // =======================================================================
  section("Answers survive the app closing, and the signal coming back");
  // =======================================================================

  await page.goto(`${BASE}/student/submit/${third.id}`);
  await savedByOpening(page);
  await page.fill("input-number-0", "4");
  await page.fill("input-number-1", "6");
  await waitUntil(async () => (await draftOf(page, pupil.id, third.id))[1] === "6", 5000);

  // The school cannot be reached, though the phone believes it has a signal.
  let cutOff = await cutFromSchool(page);
  await page.reload();
  await page.waitForTestId("input-number-0");
  await waitUntil(async () => (await typedNumbers(page))[0] === "4", 10000);
  check((await typedNumbers(page)).join(",") === "4,6,,", "closed and reopened with no way to reach the school: the answers are back",
    (await typedNumbers(page)).join(","));

  await page.fill("input-number-2", "8");
  // At once, before the half second is up: the newest typing must survive too.
  await cutOff();
  await page.evaluate(`window.dispatchEvent(new Event("offline")); window.dispatchEvent(new Event("online"));`);
  const reloadedPaper = await waitUntil(async () => !(await page.exists("alert-offline-paper")), 10000);
  check(reloadedPaper, "the connection returns and the paper loads again from the school");
  await sleep(800);
  check((await typedNumbers(page)).join(",") === "4,6,8,", "and nothing the child typed is wiped",
    (await typedNumbers(page)).join(","));

  // =======================================================================
  section("The connection drops while handing in, before it reaches the school");
  // =======================================================================

  await page.fill("input-number-3", "10");
  let idOnPhone = (await savedPapers(page)).find((p) => p.assignmentId === third.id)?.clientId;
  cutOff = await cutFromSchool(page, "*/api/submissions");
  await page.click("button-submit");
  await page.waitFor(`return location.pathname === "/student/dashboard"`, "the dropped hand-in to be kept");
  check((await submissionsAtSchool(third.id)).length === 0, "nothing reached the school");
  const dropped = await outbox(page);
  check(dropped.length === 1 && dropped[0].assignmentId === third.id, "and the work is kept on the phone", `${dropped.length} items`);
  check(!!idOnPhone && dropped[0]?.clientId === idOnPhone, "under the id saved with the homework");

  // Somewhere other than the home screen when the connection comes back.
  await page.evaluate(`
    history.pushState(null, "", "/student/resources");
    window.dispatchEvent(new PopStateEvent("popstate"));
  `);
  await page.waitFor(`return location.pathname === "/student/resources"`, "another page to open");
  await cutOff();
  await page.evaluate(`window.dispatchEvent(new Event("online"))`);
  check(await waitUntil(async () => (await outbox(page)).length === 0, 20000), "it is sent from another page, with no tap");
  const thirdAtSchool = await submissionsAtSchool(third.id);
  check(thirdAtSchool.length === 1 && thirdAtSchool[0].clientSubmissionId === idOnPhone,
    "once, under that same id", `${thirdAtSchool.length} copies`);

  // =======================================================================
  section("Handed in ONLINE, and the app dies before the reply");
  // =======================================================================
  //
  // Not through the waiting list this time: an ordinary hand-in, with signal.

  await page.goto(`${BASE}/student/submit/${fourth.id}`);
  await savedByOpening(page);
  for (let i = 0; i < rightAnswers.length; i++) await page.fill(`input-number-${i}`, rightAnswers[i]);
  idOnPhone = (await savedPapers(page)).find((p) => p.assignmentId === fourth.id)?.clientId;

  held.length = 0;
  await page.interceptRequests("*/api/submissions", "Response");
  await page.click("button-submit");
  check(await waitUntil(async () => held.length > 0, 20000), "the reply is held in the air");
  check((await submissionsAtSchool(fourth.id)).length === 1, "the school already has it");
  const midAir = await outbox(page);
  check(midAir.length === 1 && midAir[0].state === "sending", "the phone wrote it down before sending", `${midAir.length} items`);

  const dying = page.reload();
  await page.stopIntercepting();
  await dying;
  check(await waitUntil(async () => (await outbox(page)).length === 0, 25000), "the reopened app settles it on its own");
  const fourthAtSchool = await submissionsAtSchool(fourth.id);
  check(fourthAtSchool.length === 1 && fourthAtSchool[0].clientSubmissionId === idOnPhone,
    "and there is still ONE copy, under the same id", `${fourthAtSchool.length} copies`);

  // =======================================================================
  section("Work that stopped can be tried again");
  // =======================================================================

  await page.goto(`${BASE}/student/submit/${fifth.id}`);
  await savedByOpening(page);
  for (let i = 0; i < rightAnswers.length; i++) await page.fill(`input-number-${i}`, rightAnswers[i]);
  await waitUntil(async () => (await draftOf(page, pupil.id, fifth.id))[3] === "10", 5000);
  check((await draftOf(page, pupil.id, fifth.id)).join(",") === rightAnswers.join(","), "a fifth paper is answered, not handed in");
  const fifthId = (await savedPapers(page)).find((p) => p.assignmentId === fifth.id)?.clientId;
  // Put straight on the device: eight real failures would take eight minutes.
  await page.evaluate(`
    await new Promise((resolve, reject) => {
      const request = indexedDB.open("onpoint-offline");
      request.onsuccess = () => {
        const tx = request.result.transaction("outbox", "readwrite");
        tx.objectStore("outbox").put({
          clientId: ${JSON.stringify(fifthId)}, studentId: ${pupil.id}, assignmentId: ${fifth.id},
          assignmentTitle: "Stuck", answers: ${JSON.stringify(questions.map((q) => ({ questionId: q.id, answerText: String(q.correctNumber) })))},
          completedAt: new Date().toISOString(), state: "blocked", attempts: 8, message: "The school's system had a problem.",
        });
        tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error);
      };
    });
  `);
  await page.goto(`${BASE}/student/dashboard`);
  await page.click("button-sync-details");
  await page.click(`button-try-again-${fifth.id}`);
  check(await waitUntil(async () => (await outbox(page)).length === 0, 20000), "Try again sends it");
  check((await submissionsAtSchool(fifth.id)).length === 1, "once");

  // =======================================================================
  section("The home screen asked for the list just before the work arrived");
  // =======================================================================
  //
  // The list of work is held on its way back until the waiting work has been
  // sent, so the answer that arrives is out of date.

  const racePaper = await makePaper(`Browser paper race ${stamp}`);
  await page.goto(`${BASE}/student/submit/${racePaper.id}`);
  await savedByOpening(page);
  for (let i = 0; i < rightAnswers.length; i++) await page.fill(`input-number-${i}`, rightAnswers[i]);
  const putBack = await cutFromSchool(page);
  await page.click("button-submit");
  await page.waitFor(`return location.pathname === "/student/dashboard"`, "the hand-in to be kept");
  // Out of the app, or this tab would send the work before the other one opens.
  await page.goto("about:blank");
  await putBack();

  const raceTab = await browser.newPage();
  const heldLists: string[] = [];
  raceTab.onRequestPaused((params) => { heldLists.push(params.requestId); });
  await raceTab.interceptRequests("*/api/submissions*studentId=*", "Response");
  await raceTab.goto(`${BASE}/student/dashboard`);
  check(await waitUntil(async () => (await outbox(raceTab)).length === 0 && heldLists.length > 1, 20000),
    "the work is sent while the first list is still on its way, and the list is asked for again", `${heldLists.length} requests`);
  await raceTab.stopIntercepting();
  check(await waitUntil(async () => (await statusOf(raceTab, `status-homework-${racePaper.id}`)) === "sent", 10000),
    "and the homework still reads Sent to school", await statusOf(raceTab, `status-homework-${racePaper.id}`));
  await page.goto(`${BASE}/student/dashboard`);

  // =======================================================================
  section("The phone's storage never answers");
  // =======================================================================
  //
  // Chrome can leave the store stuck behind a frozen page (see offline-db.ts).
  // Rare and down to timing, so here it is made to happen: opening the store
  // simply never gets a reply.

  const stuckPaper = await makePaper(`Browser paper stuck ${stamp}`);
  await page.evaluate(`
    window.__nudges = 0;
    const channel = new BroadcastChannel("onpoint-offline-opening");
    channel.onmessage = () => { window.__nudges++; };
  `);
  const stuckTab = await browser.newPage();
  await stuckTab.beforeEveryPage(`IDBFactory.prototype.open = function () { return {}; };`);
  await stuckTab.goto(`${BASE}/student/submit/${stuckPaper.id}`);
  await stuckTab.waitForTestId("input-number-0");
  const canType = () => stuckTab.evaluate<boolean>(`return !document.querySelector('[data-testid="input-number-0"]').matches(":disabled")`);
  check(!(await canType()), "the boxes are locked while the phone is being read, so nothing typed can be wiped");
  check(await waitUntil(canType, 8000), "and open once it gives up waiting, in seconds");
  for (let i = 0; i < rightAnswers.length; i++) await stuckTab.fill(`input-number-${i}`, rightAnswers[i]);
  await stuckTab.click("button-submit");
  check(await waitUntil(async () => (await page.evaluate<number>(`return window.__nudges`)) > 0, 5000),
    "a page kept waiting asks any frozen page to let go");
  const gotThrough = await waitUntil(async () => (await submissionsAtSchool(stuckPaper.id)).length > 0, 15000);
  check(gotThrough, "and handing in with a connection still works, rather than waiting for ever");
  check((await submissionsAtSchool(stuckPaper.id)).length === 1, "once");

  const stuckToo = await makePaper(`Browser paper stuck two ${stamp}`);
  await stuckTab.goto(`${BASE}/student/submit/${stuckToo.id}`);
  await stuckTab.waitForTestId("text-cannot-save");
  check(!(await stuckTab.exists("text-saved-offline")), "and the child is told this phone cannot save it, never that it is saved");

  // =======================================================================
  section("A shared phone");
  // =======================================================================

  // The first child leaves something half finished.
  const sixth = await makePaper(`Browser paper six ${stamp}`);
  await page.goto(`${BASE}/student/submit/${sixth.id}`);
  await savedByOpening(page);
  await page.fill("input-number-0", "4321");
  await waitUntil(async () => (await draftOf(page, pupil.id, sixth.id))[0] === "4321", 5000);
  check((await draftOf(page, pupil.id, sixth.id))[0] === "4321", "the first child's half-finished answer is on the phone");

  await page.goto(`${BASE}/student/dashboard`);
  await page.waitForTestId(`answers-kept-${sixth.id}`);
  check(await statusOf(page, `status-homework-${sixth.id}`) === "notDone", "half finished still reads Not done, with a note that the answers are kept");

  await page.click("button-logout");
  await page.waitFor(`return !localStorage.getItem("onpoint-student")`, "the first child to sign out");
  await sleep(500); // the three sign-outs are not waited for by the page
  await page.goto(`${BASE}/student/login`);
  await page.fill("input-fullname", sibling.fullName);
  await page.fill("input-password", CHILD_PASSWORD);
  await page.click("button-login");
  await page.waitFor(`return location.pathname === "/student/dashboard"`, "the brother's dashboard");
  await page.waitForTestId(`status-homework-${sixth.id}`);
  check(!(await page.exists(`answers-kept-${sixth.id}`)), "the brother's home screen says nothing about her answers");
  await page.click(`row-homework-${sixth.id}`);
  await savedByOpening(page);
  check((await typedNumbers(page)).join("") === "", "and the same homework opens blank for him", (await typedNumbers(page)).join(","));
  check((await draftOf(page, pupil.id, sixth.id))[0] === "4321", "while hers is untouched");
}

/** Which of the three statuses a badge is showing. */
function statusOf(page: Page, testId: string): Promise<string> {
  return page.evaluate<string>(`return document.querySelector('[data-testid="${testId}"]')?.dataset.status ?? "no badge"`);
}

/** What is in the number boxes on the screen. */
function typedNumbers(page: Page): Promise<string[]> {
  return page.evaluate<string[]>(`
    return Array.from(document.querySelectorAll('[data-testid^="input-number-"]')).map((el) => el.value);
  `);
}

/** The answers kept on the phone for one child's paper. */
async function draftOf(page: Page, studentId: number, assignmentId: number): Promise<string[]> {
  const saved = (await savedPapers(page)).find((p) => p.key === `${studentId}:${assignmentId}`);
  return (saved?.draft ?? []).map((a: any) => a.answerText);
}

/**
 * Make requests to the school fail the way a dead connection does, while the
 * app's own files still load. Hands back the way to undo it.
 */
async function cutFromSchool(page: Page, pattern = "*/api/*"): Promise<() => Promise<void>> {
  let cut = true;
  page.onRequestPaused((params) => {
    if (cut) void page.failRequest(params.requestId);
  });
  await page.interceptRequests(pattern, "Request");
  return async () => { cut = false; await page.stopIntercepting(); };
}

/** Opening a paper is what saves it. Wait until the page says it has. */
async function savedByOpening(page: Page): Promise<void> {
  await page.waitForTestId("button-submit");
  await page.waitForTestId("text-saved-offline");
}

/**
 * Wait for the dev server to be ready to serve the app quickly.
 *
 * Asks for the page and the client entry until both come back, then once more
 * to confirm it is warm rather than merely awake.
 */
async function warmUp(): Promise<void> {
  const started = Date.now();
  for (const path of ["/", "/src/main.tsx", "/"]) {
    const deadline = Date.now() + 90000;
    while (Date.now() < deadline) {
      try {
        const res = await fetch(BASE + path);
        if (res.ok) { await res.text(); break; }
      } catch { /* still starting */ }
      await sleep(500);
    }
  }
  const took = Date.now() - started;
  if (took > 3000) console.log(`  (waited ${(took / 1000).toFixed(1)}s for the dev server to warm up)
`);
}

/** Poll until true, or give up. Used where the app acts on its own. */
async function waitUntil(condition: () => Promise<boolean>, timeoutMs: number): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try { if (await condition()) return true; } catch { /* mid-navigation */ }
    await sleep(200);
  }
  return false;
}

void runCheck(main, () => {
  console.log(`\n${"=".repeat(60)}`);
  console.log(`  ${passed} passed, ${failed} failed`);
  console.log(`${"=".repeat(60)}\n`);
  return failed === 0;
});
