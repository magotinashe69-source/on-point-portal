// npm run check:kids — On Point Kids, the first piece.
//
// Three parts:
//   1. The activity sets on their own: every set playable and right in both
//      languages, every picture on disk, the star rule on its edges.
//   2. A live server (npm run dev): made-up pupils in ECD A, Stage 2 and Stage 4,
//      a parent and the teacher, and who may read and save stars.
//   3. A real browser: a child signs in, lands in Kids, plays a set, earns stars,
//      plays in Portuguese, and an older pupil never sees any of it.
//   4. Signing in with a card, in a browser whose fake camera shows a made-up
//      QR card: no typing, the fallbacks when there is no camera, and older
//      pupils' sign-in unchanged.
//
// Everything it makes is removed at the end, even if it falls over.

import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { en } from "../client/src/lib/i18n/en";
import { pt } from "../client/src/lib/i18n/pt";
import { formEnum, isKidsForm, isPrimaryForm, KIDS_FORMS } from "../shared/schema";
import {
  KIDS_PICTURES, KIDS_SETS, firstLetter, isPossibleStars, maxStars, problemsWithSet, starsFor,
  type KidsLanguage, type LetterSet,
} from "../shared/kids-activities";
import { storage } from "../server/storage";
import { Browser, type Page } from "./chrome";
import { onCleanup, runCheck } from "./cleanup";

const BASE = "http://localhost:5000";
const TEACHER = { email: "onpointeducationcentremoza@gmail.com", password: "onpoint123" };
const CHILD_PASSWORD = "kids1234";

let passed = 0;
let failed = 0;
function check(ok: boolean, description: string, detail = "") {
  if (ok) { passed++; console.log(`  PASS  ${description}`); }
  else { failed++; console.log(`  FAIL  ${description}${detail ? ` — ${detail}` : ""}`); }
}
function section(title: string) { console.log(`\n${title}`); }

/** A fixture the run cannot do without. Not a check: without it nothing ran. */
function must<T>(value: T | undefined | null, what: string): T {
  if (value === undefined || value === null) throw new Error(`Could not set up ${what}.`);
  return value;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function waitUntil(condition: () => Promise<boolean>, timeoutMs: number): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try { if (await condition()) return true; } catch { /* mid-navigation */ }
    await sleep(200);
  }
  return false;
}

/** One browser's worth of cookies, over plain HTTP. */
class Session {
  cookie = "";
  async request(method: string, path: string, body?: unknown) {
    const res = await fetch(BASE + path, {
      method,
      headers: {
        ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
        ...(this.cookie ? { Cookie: this.cookie } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      redirect: "manual",
    });
    const setCookie = res.headers.get("set-cookie");
    if (setCookie) this.cookie = setCookie.split(";")[0];
    let json: any = null;
    try { json = JSON.parse(await res.text()); } catch { /* not JSON */ }
    return { status: res.status, body: json };
  }
  get(p: string) { return this.request("GET", p); }
  post(p: string, b?: unknown) { return this.request("POST", p, b ?? {}); }
  put(p: string, b?: unknown) { return this.request("PUT", p, b ?? {}); }
  delete(p: string) { return this.request("DELETE", p); }
}

const stamp = Date.now().toString().slice(-6);
// The Look and say sets. Count the objects has its own check (check:kids-count).
const LETTER_SETS = KIDS_SETS.filter((s): s is LetterSet => s.kind === "firstLetter");
const SET_1 = LETTER_SETS[0];
const SET_2 = LETTER_SETS[1];

// ===========================================================================
function checkTheSets() {
  section("The activity sets");
  check(LETTER_SETS.length >= 2, "there are two Look and say sets, made from the same pictures", `${LETTER_SETS.length}`);
  check(new Set(KIDS_SETS.map((s) => s.id)).size === KIDS_SETS.length, "every set has its own id");
  for (const set of KIDS_SETS) {
    const problems = problemsWithSet(set);
    check(problems.length === 0, `"${set.id}" is playable and right in both languages`, problems.join("; "));
    check(set.rounds.length === 4 && maxStars(set) === 4, `"${set.id}" has four rounds, so up to four stars`);
  }
  for (const picture of KIDS_PICTURES) {
    check(existsSync(`client/public/kids/pictures/${picture}.svg`), `the picture "${picture}" ships with the app`);
  }
  const used = new Set(LETTER_SETS.flatMap((s) => s.rounds.flatMap((r) => r.cards.map((c) => c.picture))));
  check(used.size === KIDS_PICTURES.length, "every picture is used", `${used.size} of ${KIDS_PICTURES.length}`);

  // The checker itself must catch a broken set, or the passes above mean nothing.
  const broken: LetterSet = JSON.parse(JSON.stringify(SET_1));
  broken.rounds[0].cards[0].answer.pt = "b";            // autocarro does not start with b
  broken.rounds[1].cards.pop();                          // three cards
  broken.rounds[2].cards[0].say.pt = broken.rounds[2].cards[0].say.en; // English pasted in
  const found = problemsWithSet(broken);
  check(found.some((p) => p.includes("not the first letter")), "a wrong answer is caught", found.join("; "));
  check(found.some((p) => p.includes("3 cards")), "a round without four cards is caught");
  check(found.some((p) => p.includes("is the English one")), "an English word left in Portuguese is caught");

  section("Answers change with the language");
  const bus = SET_1.rounds[0].cards[0];
  check(bus.answer.en === "b" && bus.answer.pt === "a", "bus is b; autocarro is a", JSON.stringify(bus.answer));
  check(firstLetter("árvore") === "a" && firstLetter("Chapéu") === "c", "an accent is not part of the letter tapped");
  const positions = new Set(LETTER_SETS.flatMap((s) => s.rounds.flatMap((r) => r.cards.flatMap((c) =>
    (["en", "pt"] as const).map((l) => c.choices[l].indexOf(c.answer[l]))))));
  check(positions.size === 3, "the right letter is not always in the same place");

  section("Stars");
  check(starsFor([false, false, false, false]) === 1, "finishing with no round right first time still earns 1");
  check(starsFor([true, false, true, true]) === 3, "one star per round right first time");
  check(starsFor([true, true, true, true]) === 4, "all four right first time: 4");
  check(isPossibleStars(SET_1, 1) && isPossibleStars(SET_1, 4), "1 and 4 are possible");
  check(!isPossibleStars(SET_1, 0) && !isPossibleStars(SET_1, 5) && !isPossibleStars(SET_1, 2.5) && !isPossibleStars(SET_1, "3"),
    "0, 5, 2.5 and \"3\" are not");

  section("The classes");
  check(formEnum.options.length === 10, "ten classes in the school", formEnum.options.join(", "));
  check(KIDS_FORMS.every((f) => (formEnum.options as readonly string[]).includes(f)), "the four Kids classes are real classes");
  check(["ECD A", "ECD B", "Stage 1", "Stage 2"].every(isKidsForm), "ECD A, ECD B, Stage 1 and Stage 2 use Kids");
  check(!["Stage 3", "Stage 4", "Stage 5", "Stage 6", "Form 1", "Form 2", "", null].some(isKidsForm), "nobody older does");
  check(!KIDS_FORMS.some(isPrimaryForm), "and Kids classes do not get the Stage 3-6 games");
}

// ===========================================================================
async function main() {
  console.log(`\nOn Point Kids (run ${stamp})\n`);
  checkTheSets();

  section("Setting up made-up pupils (needs npm run dev)");
  const teacher = new Session();
  const login = await teacher.post("/api/auth/teacher/login", TEACHER);
  if (!login.body?.success) {
    console.log("\n  Could not sign in as the teacher. Is the server running? (npm run dev)\n");
    failed++;
    return;
  }

  async function addPupil(name: string, form: string, qrCode?: string) {
    const reply = await teacher.post("/api/students", {
      studentId: `KIDS-${name.toUpperCase()}-${stamp}`, fullName: `${name} Kids${stamp}`, gender: "Female", form, qrCode,
    });
    const pupil = must(reply.body?.student, `the pupil ${name}`);
    onCleanup(`pupil ${pupil.id}`, () => teacher.delete(`/api/students/${pupil.id}`));
    return pupil;
  }
  const amara = await addPupil("Amara", "ECD A");
  const tino = await addPupil("Tino", "Stage 2");
  const rudo = await addPupil("Rudo", "Stage 4");
  check(amara.form === "ECD A" && tino.form === "Stage 2", "an administrator can add pupils to ECD A and Stage 2");
  check(rudo.form === "Stage 4", "and to Stage 4, as before");

  const moved = await teacher.put(`/api/students/${tino.id}`, { form: "Stage 1" });
  const movedBack = await teacher.put(`/api/students/${tino.id}`, { form: "Stage 2" });
  check(moved.status === 200 && movedBack.status === 200, "a pupil can be moved to Stage 1 and back", `${moved.status} ${movedBack.status}`);
  const nonsense = await teacher.put(`/api/students/${tino.id}`, { form: "Stage 9" });
  check(nonsense.status === 400, "a class that does not exist is still refused", `${nonsense.status}`);

  const homework = await teacher.post("/api/assignments", {
    subject: "ENGLISH", topic: "Letters", form: "ECD A", title: `Kids homework ${stamp}`,
    instructions: "Not yet.", dueDate: "2026-12-01", totalMarks: 1, createdById: 1,
    questions: [{ id: "q1", questionText: "Say a word", maxScore: 1, type: "written" }],
  });
  if (homework.body?.assignment?.id) onCleanup("stray homework", () => teacher.delete(`/api/assignments/${homework.body.assignment.id}`));
  check(!homework.body?.success, "homework for ECD A is still refused: the youngest do not get homework yet");

  const parentCreds = { fullName: "Kids Parent", username: `kidsparent_${stamp}`, password: "parent123" };
  const parent = must((await teacher.post(`/api/students/${amara.id}/parent`, parentCreds)).body?.parent, "a parent");
  onCleanup("the parent", () => teacher.delete(`/api/parents/${parent.id}`));

  async function signIn(pupil: { fullName: string }) {
    const s = new Session();
    must((await s.post("/api/auth/student/login", { fullName: pupil.fullName, password: CHILD_PASSWORD })).body?.success || null, `${pupil.fullName}'s sign-in`);
    return s;
  }
  const amaraHttp = await signIn(amara);
  const tinoHttp = await signIn(tino);
  const rudoHttp = await signIn(rudo);
  const parentHttp = new Session();
  must((await parentHttp.post("/api/auth/parent/login", { username: parentCreds.username, password: parentCreds.password })).body?.success || null, "the parent's sign-in");

  // =========================================================================
  section("Who may read and save stars");

  const finish = (setId: string, stars: unknown, id = `fin-${stamp}-${Math.random().toString(36).slice(2, 10)}`) =>
    ({ setId, stars, clientFinishId: id });

  check((await new Session().get("/api/kids/stars")).status === 401, "signed out: 401");
  check((await new Session().post("/api/kids/stars", finish(SET_1.id, 3))).status === 401, "signed out cannot save: 401");
  check((await rudoHttp.get("/api/kids/stars")).status === 403, "a Stage 4 pupil: 403");
  check((await rudoHttp.post("/api/kids/stars", finish(SET_1.id, 3))).status === 403, "and cannot save stars: 403");
  check((await teacher.get("/api/kids/stars")).status === 403, "a teacher has no stars: 403");
  const asParent = await parentHttp.get("/api/kids/stars");
  check(asParent.status === 403 && asParent.body?.success !== true, "a parent is stopped by the parent gate", `${asParent.status}`);

  const start = await amaraHttp.get("/api/kids/stars");
  check(start.status === 200 && start.body?.total === 0, "Amara starts with 0 stars", JSON.stringify(start.body));

  const one = finish(SET_1.id, 3);
  const saved = await amaraHttp.post("/api/kids/stars", one);
  check(saved.body?.success === true && saved.body?.counted === true && saved.body?.total === 3, "finishing a set with 3 stars: total 3", JSON.stringify(saved.body));
  const again = await amaraHttp.post("/api/kids/stars", one);
  check(again.body?.success === true && again.body?.counted === false && again.body?.total === 3, "the same finish sent again: still 3", JSON.stringify(again.body));

  const together = finish(SET_2.id, 4);
  const replies = await Promise.all(Array.from({ length: 5 }, () => amaraHttp.post("/api/kids/stars", together)));
  check(replies.every((r) => r.body?.success === true), "the same finish five times at once: all answered", replies.map((r) => r.status).join(","));
  check(replies.filter((r) => r.body?.counted === true).length === 1, "and counted once");
  const afterFive = (await amaraHttp.get("/api/kids/stars")).body;
  check(afterFive?.total === 7 && afterFive?.bySet?.[SET_2.id] === 4 && afterFive?.bySet?.[SET_1.id] === 3, "total 7: 3 + 4", JSON.stringify(afterFive));

  for (const [bad, why] of [
    [finish("no-such-set", 2), "an unknown set"],
    [finish(SET_1.id, 0), "0 stars"],
    [finish(SET_1.id, 9), "9 stars"],
    [finish(SET_1.id, 2.5), "2.5 stars"],
    [{ setId: SET_1.id, stars: 2 }, "no finish id"],
  ] as const) {
    const r = await amaraHttp.post("/api/kids/stars", bad);
    check(r.status === 400, `${why} is refused`, `${r.status}`);
  }
  check((await amaraHttp.get("/api/kids/stars")).body?.total === 7, "and none of those changed the total");

  const stolen = await tinoHttp.post("/api/kids/stars", one);
  check(stolen.status === 403, "Tino sending Amara's finish id is refused", `${stolen.status}`);
  check((await tinoHttp.get("/api/kids/stars")).body?.total === 0, "and Tino still has 0");
  check((await amaraHttp.get("/api/kids/stars")).body?.total === 7, "and Amara still has 7");

  // =========================================================================
  section("Signing in with a card, over HTTP");
  // Made-up cards. Kofi (ECD B) is added with his; Rudo is given one.
  const kofiCard = `KIDSCARD-${stamp}`;
  const rudoCard = `RUDOCARD-${stamp}`;
  const kofi = await addPupil("Kofi", "ECD B", kofiCard);
  const rudoGetsCard = await teacher.put(`/api/students/${rudo.id}`, { qrCode: rudoCard });
  check(rudoGetsCard.status === 200, "an administrator links a card to Rudo", `${rudoGetsCard.status}`);

  const kofiScan = new Session();
  const scanned = await kofiScan.post("/api/auth/student/scan-login", { code: `  ${kofiCard.toLowerCase()} ` });
  check(scanned.body?.success === true && scanned.body?.student?.id === kofi.id,
    "Kofi's card signs him in, even read in lower case with spaces", JSON.stringify(scanned.body)?.slice(0, 120));
  check((await kofiScan.get("/api/kids/stars")).status === 200, "and he can then read his Kids stars");
  const strangerScan = new Session();
  const unknown = await strangerScan.post("/api/auth/student/scan-login", { code: `NOCARD-${stamp}` });
  check(unknown.body?.success === false && unknown.body?.code === "cardNotRecognised",
    "a card the school does not know is told so", JSON.stringify(unknown.body));
  check((await strangerScan.get("/api/kids/stars")).status === 401, "and signs nobody in");

  // "camera=()" in this header once switched every card scanner off, silently.
  const policy = (await fetch(`${BASE}/kids/login`)).headers.get("permissions-policy") ?? "";
  check(/camera=\(self\)/.test(policy) && /microphone=\(\)/.test(policy),
    "the school's pages may use the camera (card login), and still no microphone", policy);

  // =========================================================================
  await inTheBrowser({ amara, tino, rudo }, () => amaraHttp.get("/api/kids/stars").then((r) => r.body?.total as number));
  await signingInWithACard({ kofi, rudo }, { kofiCard, rudoCard });

  // =========================================================================
  section("Removing a pupil removes their stars");
  check((await storage.getKidsStars(amara.id)).length > 0, "Amara has star rows before");
  const removed = await teacher.delete(`/api/students/${amara.id}`);
  check(removed.status === 200 && (await storage.getKidsStars(amara.id)).length === 0, "and none after she is removed", `${removed.status}`);
}

// ===========================================================================
// The browser half.

// The test browser has no voices. This stands in for the phone's speech and
// writes down everything said. VOICES decides which languages "this phone" has.
const FAKE_SPEECH = (voices: { lang: string; name: string }[]) => `
  window.__spoken = [];
  const fake = {
    speak(u) { window.__spoken.push({ text: u.text, lang: u.lang }); },
    cancel() {}, pause() {}, resume() {},
    getVoices() { return ${JSON.stringify(voices)}; },
    addEventListener() {}, removeEventListener() {},
    speaking: false, pending: false, paused: false,
  };
  Object.defineProperty(window, "speechSynthesis", { value: fake, configurable: true });
`;

async function spoken(page: Page): Promise<{ text: string; lang: string }[]> {
  return page.evaluate(`return window.__spoken ?? []`);
}

async function isDisabled(page: Page, testId: string): Promise<boolean> {
  return page.evaluate<boolean>(`return document.querySelector('[data-testid="${testId}"]')?.disabled === true`);
}

async function attr(page: Page, testId: string, name: string): Promise<string> {
  return page.evaluate<string>(`return document.querySelector('[data-testid="${testId}"]')?.getAttribute("${name}") ?? ""`);
}

/** Answer every card of the round on screen; `wrongCard` gets a wrong letter first. */
async function answerRound(page: Page, set: LetterSet, roundIndex: number, lang: KidsLanguage) {
  const round = set.rounds[roundIndex];
  for (let i = 0; i < round.cards.length; i++) await page.click(`kids-choice-${i}-${round.cards[i].answer[lang]}`);
}

async function playWholeSet(page: Page, set: LetterSet, lang: KidsLanguage) {
  for (let r = 0; r < set.rounds.length; r++) {
    await page.waitFor(`return document.querySelector('[data-testid="kids-progress"]')?.dataset.round === "${r + 1}"`, `round ${r + 1}`);
    await answerRound(page, set, r, lang);
    await page.click("kids-check");
    await page.click("kids-next");
  }
  await page.waitForTestId("kids-finished");
}

async function signInBrowser(page: Page, pupil: { fullName: string }) {
  await page.goto(`${BASE}/student/login`);
  await page.fill("input-fullname", pupil.fullName);
  await page.fill("input-password", CHILD_PASSWORD);
  await page.click("button-login");
}

async function inTheBrowser(
  pupils: { amara: any; tino: any; rudo: any },
  amaraTotal: () => Promise<number>,
) {
  const browser = await Browser.launch();
  onCleanup("the browser", () => browser.close());
  const page = await browser.newPage();
  await page.beforeEveryPage(FAKE_SPEECH([]));

  section("A young child signs in");
  await signInBrowser(page, pupils.amara);
  const landed = await waitUntil(async () => (await page.url()) === "/kids", 20000);
  check(landed, "Amara (ECD A) lands in On Point Kids, not the normal home screen", await page.url());
  await page.waitForTestId("kids-area");
  await sleep(1500); // time for a message to appear, if one were going to
  check(!(await page.bodyText()).includes(en.login.loggedIn),
    "no grown-up's \"Logged in\" message covers the Kids top bar");
  for (const [id, what] of [["kids-nav-home", "Home"], ["kids-nav-lessons", "My lessons"], ["kids-star-count", "the star count"], ["kids-avatar", "her avatar"], ["kids-leo", "Leo"]]) {
    check(await page.exists(id), `the screen has ${what}`);
  }
  const startStars = await amaraTotal();
  check(await waitUntil(async () => (await attr(page, "kids-star-count", "data-stars")) === String(startStars), 10000),
    "the star count shows her stars", `${await attr(page, "kids-star-count", "data-stars")} vs ${startStars}`);
  await page.click("kids-hello");
  check((await spoken(page)).some((s) => s.text.includes("Amara")), "tapping hello says it aloud");

  section("Playing Look and say");
  await page.click("kids-lets-play");
  await page.click(`kids-set-${SET_1.id}`);
  await page.waitForTestId("kids-progress");
  check(await attr(page, "kids-progress", "data-round") === "1" && await attr(page, "kids-progress", "data-rounds") === "4", "the progress shows round 1 of 4");
  check((await page.textOf("kids-progress")).includes("1 of 4"), "in words too", await page.textOf("kids-progress"));

  await page.click("kids-listen");
  check((await spoken(page)).at(-1)?.text === SET_1.instruction.en, "Listen reads the instruction aloud", JSON.stringify((await spoken(page)).at(-1)));
  const round1 = SET_1.rounds[0];
  for (let i = 0; i < 4; i++) {
    await page.click(`kids-say-${i}`);
    const said = (await spoken(page)).at(-1);
    check(said?.text === round1.cards[i].say.en && said?.lang.startsWith("en"), `the sound button on ${round1.cards[i].picture} says "${round1.cards[i].say.en}"`, JSON.stringify(said));
  }
  check(!(await page.exists("kids-word-0")), "with sound, the words are not written under the pictures");
  check(await page.evaluate<number>(`return document.querySelectorAll('[data-testid^="kids-choice-0-"]').length`) === 3, "each picture has three letter buttons");

  check(await isDisabled(page, "kids-check"), "Check answers waits until every picture is answered");
  const wrong = round1.cards[0].choices.en.find((c) => c !== round1.cards[0].answer.en)!;
  await page.click(`kids-choice-0-${wrong}`);
  for (let i = 1; i < 4; i++) await page.click(`kids-choice-${i}-${round1.cards[i].answer.en}`);
  check(!(await isDisabled(page, "kids-check")), "and is ready once they all are");
  await page.click("kids-check");
  check(await attr(page, "kids-card-0", "data-result") === "wrong", "a wrong letter is marked to try again");
  const others = [await attr(page, "kids-card-1", "data-result"), await attr(page, "kids-card-2", "data-result"), await attr(page, "kids-card-3", "data-result")];
  check(others.every((r) => r === "right"), "the right ones are marked right", others.join(","));
  check(await page.exists("kids-try-again") && await attr(page, "kids-leo", "data-mood") === "thinking", "a gentle try again, and Leo is thinking");
  check((await spoken(page)).at(-1)?.text === "Try again!", "and says so", JSON.stringify((await spoken(page)).at(-1)));
  check(await isDisabled(page, "kids-check"), "Check waits until the wrong one is changed");
  check(await isDisabled(page, `kids-choice-1-${round1.cards[1].answer.en}`), "a right answer is kept and cannot be changed");
  await page.click(`kids-choice-0-${round1.cards[0].answer.en}`);
  await page.click("kids-check");
  check(await attr(page, "kids-leo", "data-mood") === "cheer" && await page.exists("kids-next"), "all right: Leo cheers and Next appears");
  check((await spoken(page)).at(-1)?.text === "Well done!", "and says well done");
  await page.click("kids-next");
  check(await attr(page, "kids-progress", "data-round") === "2", "on to round 2 of 4");

  for (let r = 1; r < 4; r++) {
    await page.waitFor(`return document.querySelector('[data-testid="kids-progress"]')?.dataset.round === "${r + 1}"`, `round ${r + 1}`);
    await answerRound(page, SET_1, r, "en");
    await page.click("kids-check");
    await page.click("kids-next");
  }
  await page.waitForTestId("kids-finished");
  check(await attr(page, "kids-finished", "data-stars") === "3", "finished with one round needing a second go: 3 stars", await attr(page, "kids-finished", "data-stars"));
  check(await waitUntil(async () => (await amaraTotal()) === startStars + 3, 10000), "and the school has them", `${await amaraTotal()}`);
  check(await waitUntil(async () => (await attr(page, "kids-star-count", "data-stars")) === String(startStars + 3), 10000), "the star count goes up at once");
  await page.reload();
  check(await waitUntil(async () => (await attr(page, "kids-star-count", "data-stars")) === String(startStars + 3), 10000), "and is still there after a reload");

  section("The stars do not reach the school, then do, once");
  await page.goto(`${BASE}/kids/play/${SET_2.id}`);
  await page.waitForTestId("kids-progress");
  let cut = true;
  page.onRequestPaused((params) => { if (cut) void page.failRequest(params.requestId); });
  await page.interceptRequests("*/api/kids/stars", "Request");
  await playWholeSet(page, SET_2, "en");
  check(await attr(page, "kids-finished", "data-stars") === "4", "all four rounds right first time: 4 stars");
  await page.waitForTestId("kids-stars-not-saved");
  check(true, "with no connection the child is told the stars were not saved");
  const beforeRetry = await amaraTotal();
  cut = false;
  await page.stopIntercepting();
  await page.click("kids-save-again");
  check(await waitUntil(async () => !(await page.exists("kids-stars-not-saved")), 10000), "Save my stars works once the connection is back");
  check(await waitUntil(async () => (await amaraTotal()) === beforeRetry + 4, 10000), "and they are counted once", `${beforeRetry} -> ${await amaraTotal()}`);

  section("My lessons shows each set's best");
  await page.click("kids-back-to-lessons");
  await page.waitForTestId(`kids-set-stars-${SET_2.id}`);
  check(await waitUntil(async () => (await attr(page, `kids-set-stars-${SET_2.id}`, "data-stars")) === "4", 10000), "set 2 shows 4 stars");
  check(Number(await attr(page, `kids-set-stars-${SET_1.id}`, "data-stars")) >= 3, "set 1 shows its best");

  section("In Portuguese");
  await page.click("kids-avatar");
  await page.click("button-language-pt");
  await page.click(`kids-set-${SET_1.id}`);
  await page.waitForTestId("kids-progress");
  check((await page.textOf("kids-progress")).includes("1 de 4"), "the progress is in Portuguese", await page.textOf("kids-progress"));
  check(await page.exists("kids-choice-0-a") && !(await page.exists("kids-choice-0-b")), "the bus card now offers the a of autocarro, not the b of bus");
  await page.click("kids-say-0");
  const pt = (await spoken(page)).at(-1);
  check(pt?.text === "autocarro" && pt?.lang.startsWith("pt"), "the sound button says autocarro, in Portuguese", JSON.stringify(pt));
  await page.click("kids-listen");
  check((await spoken(page)).at(-1)?.text === SET_1.instruction.pt, "Listen reads the Portuguese instruction");
  await answerRound(page, SET_1, 0, "pt");
  await page.click("kids-check");
  check(await page.exists("kids-next") && (await spoken(page)).at(-1)?.text === "Muito bem!", "the Portuguese answers are marked right, in Portuguese");

  section("A phone with no Portuguese voice");
  const quiet = await browser.newPage();
  await quiet.beforeEveryPage(FAKE_SPEECH([{ lang: "en-GB", name: "English only" }]));
  await quiet.goto(`${BASE}/kids/play/${SET_1.id}`);
  await quiet.waitForTestId("kids-no-sound");
  check(true, "the child is told there is no sound, rather than pressing a silent button");
  check(await quiet.textOf("kids-word-0") === "autocarro", "and the words are written for a grown-up to read", await quiet.textOf("kids-word-0"));
  await quiet.evaluate(`localStorage.setItem("onpoint-language", "en")`);

  section("Older pupils keep their normal home screen");
  await page.goto(`${BASE}/kids`);
  await page.click("kids-avatar");
  await page.click("button-language-en");
  // The menu stays open after changing the language.
  await page.click("kids-sign-out");
  await page.waitFor(`return location.pathname === "/kids/login"`, "the Kids sign-in page");
  check(true, "Sign out in the avatar menu signs the child out, back to the Kids sign-in");
  await signInBrowser(page, pupils.rudo);
  check(await waitUntil(async () => (await page.url()) === "/student/dashboard", 20000), "Rudo (Stage 4) lands on his normal home screen", await page.url());
  check(await waitUntil(async () => (await page.bodyText()).includes(en.login.loggedIn), 10000),
    "and still gets the usual \"Logged in\" message");
  await page.goto(`${BASE}/kids`);
  check(await waitUntil(async () => (await page.url()) === "/student/dashboard", 10000), "and opening Kids sends him back to it", await page.url());
  await page.goto(`${BASE}/kids/play/${SET_1.id}`);
  check(await waitUntil(async () => (await page.url()) === "/student/dashboard", 10000), "even straight to an activity");

  section("A brother on the same phone");
  await page.evaluate(`localStorage.removeItem("onpoint-student")`);
  await signInBrowser(page, pupils.tino);
  check(await waitUntil(async () => (await page.url()) === "/kids", 20000), "Tino (Stage 2) lands in Kids too", await page.url());
  check(await waitUntil(async () => (await attr(page, "kids-star-count", "data-stars")) === "0", 10000),
    "and sees his own 0 stars, not Amara's", await attr(page, "kids-star-count", "data-stars"));
}

// ===========================================================================
// Signing in with a card.

/**
 * A made-up QR card held up to a camera, as a short video Chrome's fake
 * camera can play: a white page with the card in the middle. The QR code is
 * drawn by the encoder that ships inside html5-qrcode, so no new library.
 */
const requireHere = createRequire(import.meta.url);
function cardVideo(code: string): string {
  const zxing = requireHere("../node_modules/html5-qrcode/third_party/zxing-js.umd.js");
  const card = new zxing.QRCodeWriter().encode(code, zxing.BarcodeFormat.QR_CODE, 300, 300, new Map());
  const width = 640, height = 480;
  // Brightness for every dot (white page), then the card's dark squares on top.
  const brightness = Buffer.alloc(width * height, 235);
  const left = (width - card.getWidth()) / 2, top = (height - card.getHeight()) / 2;
  for (let y = 0; y < card.getHeight(); y++) {
    for (let x = 0; x < card.getWidth(); x++) if (card.get(x, y)) brightness[(top + y) * width + left + x] = 16;
  }
  const noColour = Buffer.alloc((width / 2) * (height / 2), 128);
  const frame = Buffer.concat([Buffer.from("FRAME\n"), brightness, noColour, noColour]);
  const dir = mkdtempSync(join(tmpdir(), "onpoint-card-"));
  onCleanup("the card video", async () => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, "card.y4m");
  writeFileSync(file, Buffer.concat([Buffer.from(`YUV4MPEG2 W${width} H${height} F10:1 Ip A1:1 C420jpeg\n`), frame, frame, frame]));
  return file;
}

/** A phone with no camera at all. */
const NO_CAMERA = `
  navigator.mediaDevices.enumerateDevices = async () => [];
  navigator.mediaDevices.getUserMedia = async () => { throw new DOMException("No camera", "NotFoundError"); };
`;
/** A phone with a camera whose use was refused. */
const CAMERA_REFUSED = `
  navigator.mediaDevices.enumerateDevices = async () => [{ kind: "videoinput", deviceId: "back", label: "", groupId: "" }];
  navigator.mediaDevices.getUserMedia = async () => { throw new DOMException("Refused", "NotAllowedError"); };
`;

async function signingInWithACard(
  pupils: { kofi: any; rudo: any },
  cards: { kofiCard: string; rudoCard: string },
) {
  section("A young child signs in by scanning a card, with no typing");
  const kofiPhone = await Browser.launch({ fakeCamera: cardVideo(cards.kofiCard) });
  onCleanup("Kofi's phone", () => kofiPhone.close());
  const page = await kofiPhone.newPage();
  await page.beforeEveryPage(FAKE_SPEECH([]));

  await page.goto(`${BASE}/kids/lessons`);
  check(await waitUntil(async () => (await page.url()) === "/kids/login", 15000),
    "signed out, a Kids page goes to the Kids sign-in, not the typed login", await page.url());
  await page.waitForTestId("kids-scan");
  check(await page.exists("kids-leo"), "the sign-in has Leo");
  check(await page.evaluate<number>(`return document.querySelectorAll("input, textarea").length`) === 0,
    "and not one box to type in");
  await page.click("kids-login-listen");
  check((await spoken(page)).at(-1)?.text === en.kidsSignIn.holdCard, "Listen says what to do, aloud",
    JSON.stringify((await spoken(page)).at(-1)));

  // From here the test only taps: it never types a single letter.
  await page.click("kids-scan");
  check(await waitUntil(async () => (await page.url()) === "/kids", 20000),
    "Kofi taps Scan, holds up his card, and is in On Point Kids", await page.url());
  await page.waitForTestId("kids-area");
  check(await page.textOf("kids-avatar") === "K", "signed in as himself (his initial on the avatar)", await page.textOf("kids-avatar"));
  await sleep(1500);
  const homeText = await page.bodyText();
  check(!homeText.includes(en.login.loggedIn) && !homeText.includes(en.login.student.welcome("Kofi")),
    "with no grown-up's message over the Kids top bar");
  check(homeText.includes(en.kids.hello("Kofi")), "the Kids home says hello to him instead");

  await page.click("kids-avatar");
  await page.click("kids-sign-out");
  check(await waitUntil(async () => (await page.url()) === "/kids/login", 10000),
    "Sign out goes back to the Kids sign-in", await page.url());

  section("No camera on the phone");
  const noCamera = await kofiPhone.newPage();
  await noCamera.beforeEveryPage(FAKE_SPEECH([]) + NO_CAMERA);
  await noCamera.goto(`${BASE}/kids/login`);
  await noCamera.waitForTestId("kids-no-camera");
  check(await noCamera.textOf("kids-no-camera") === en.kidsSignIn.noCamera, "the child is told there is no camera",
    await noCamera.textOf("kids-no-camera"));
  check(!(await noCamera.exists("kids-scan")), "and is not offered a scan button that could only fail");
  await noCamera.click("kids-use-password");
  check(await waitUntil(async () => (await noCamera.url()) === "/student/login", 10000),
    "the big button leads to the normal name-and-password sign-in", await noCamera.url());
  await noCamera.fill("input-fullname", pupils.kofi.fullName);
  await noCamera.fill("input-password", CHILD_PASSWORD);
  await noCamera.click("button-login");
  check(await waitUntil(async () => (await noCamera.url()) === "/kids", 20000),
    "where a grown-up signs Kofi in, and he lands in On Point Kids", await noCamera.url());
  await noCamera.waitForTestId("kids-area");
  await sleep(1500);
  const typedText = await noCamera.bodyText();
  check(!typedText.includes(en.login.student.passwordSet) && !typedText.includes(en.login.loggedIn),
    "with no \"your password is set\" message over the Kids top bar");

  section("The camera is refused");
  const refused = await kofiPhone.newPage();
  await refused.beforeEveryPage(FAKE_SPEECH([]) + CAMERA_REFUSED);
  await refused.goto(`${BASE}/`);
  await refused.evaluate(`localStorage.removeItem("onpoint-student")`);
  await refused.goto(`${BASE}/kids/login`);
  await refused.click("kids-scan");
  await refused.waitForTestId("kids-no-camera");
  check(await refused.textOf("kids-no-camera") === en.kidsSignIn.cameraRefused, "the child is told the camera is not allowed",
    await refused.textOf("kids-no-camera"));
  check(await refused.exists("kids-use-password"), "and the name-and-password button is there");

  section("A card the school does not know");
  const strangerPhone = await Browser.launch({ fakeCamera: cardVideo(`NOCARD-${stamp}`) });
  onCleanup("the stranger's phone", () => strangerPhone.close());
  const stranger = await strangerPhone.newPage();
  await stranger.beforeEveryPage(FAKE_SPEECH([]));
  await stranger.goto(`${BASE}/kids/login`);
  await stranger.click("kids-scan");
  await stranger.waitForTestId("kids-card-not-recognised");
  check(await stranger.textOf("kids-card-not-recognised") === en.kidsSignIn.tryAgain, "a gentle \"Let's try again!\"");
  check(await stranger.url() === "/kids/login", "nobody is signed in", await stranger.url());
  check(await attr(stranger, "kids-leo", "data-mood") === "thinking", "Leo makes his \"oh\" face, not a frown");
  check(await stranger.exists("kids-scan") && await stranger.exists("kids-password-link"),
    "and the scan button comes back, with the name-and-password link below it");

  section("The Kids sign-in in Portuguese");
  await stranger.evaluate(`localStorage.setItem("onpoint-language", "pt")`);
  await stranger.goto(`${BASE}/kids/login`);
  await stranger.waitForTestId("kids-scan");
  const ptText = await stranger.bodyText();
  check(ptText.includes(pt.kidsSignIn.scan) && !ptText.includes(en.kidsSignIn.scan), "the page is in Portuguese");
  await stranger.click("kids-login-listen");
  const said = (await spoken(stranger)).at(-1);
  check(said?.text === pt.kidsSignIn.holdCard && said.lang.startsWith("pt"), "and Listen speaks Portuguese", JSON.stringify(said));
  await stranger.evaluate(`localStorage.setItem("onpoint-language", "en")`);

  section("Older pupils are unchanged");
  const rudoPhone = await Browser.launch({ fakeCamera: cardVideo(cards.rudoCard) });
  onCleanup("Rudo's phone", () => rudoPhone.close());
  const rudo = await rudoPhone.newPage();
  await rudo.goto(`${BASE}/student/login`);
  await rudo.waitForTestId("link-kids-login");
  check(true, "the pupil login has a small link to On Point Kids");
  await rudo.click("link-kids-login");
  check(await waitUntil(async () => (await rudo.url()) === "/kids/login", 10000), "which opens the Kids sign-in", await rudo.url());
  await rudo.click("kids-scan");
  check(await waitUntil(async () => (await rudo.url()) === "/student/dashboard", 20000),
    "Rudo (Stage 4) scanning there lands on his normal home screen", await rudo.url());

  await rudo.evaluate(`localStorage.removeItem("onpoint-student")`);
  await rudo.goto(`${BASE}/student/login`);
  await rudo.click("button-scan-login");
  check(await waitUntil(async () => (await rudo.url()) === "/student/dashboard", 20000),
    "the scan button on the normal pupil login still signs him in", await rudo.url());
  check(await waitUntil(async () => (await rudo.bodyText()).includes(en.login.student.welcome("Rudo")), 10000),
    "with its usual welcome message");
}

runCheck(main, () => {
  console.log(`\n${"=".repeat(60)}\n  ${passed} passed, ${failed} failed\n${"=".repeat(60)}\n`);
  return failed === 0;
});
