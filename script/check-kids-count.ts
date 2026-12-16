// npm run check:kids-count — Count the objects, the second Kids game.
//
// The child sees the same picture several times, hears and reads "How many
// apples?", and taps a big number. Three parts:
//
//   1. The rules on their own, no server: right and wrong marking, the stars,
//      the built-in "Count with Leo 1" set, every picture's question in both
//      languages, and each kind of mistake caught in a teacher's activity.
//   2. A live server (npm run dev), over HTTP, with made-up people:
//        teachers Zanele (ECD A), Tafara (Stage 1), Musa (Form 1, no Kids class)
//        and administrator Rudo; pupils Amara (ECD A) and Kofi (ECD B).
//      The same class wall as the studio, for this kind: a teacher cannot make,
//      move, change or remove a counting activity outside their own classes.
//      And an activity saved before counting existed (no kind) is still Look
//      and say.
//   3. A real browser: Amara plays "Count with Leo 1" — the right number of
//      pictures, Listen, a wrong tap and a right one, the stars — and again in
//      Portuguese; Zanele makes a counting activity in the studio, previews it
//      and saves it; Amara plays it; Zanele changes and removes it.
//
// Everything it makes is removed at the end, even if it falls over.

import { eq, inArray } from "drizzle-orm";
import { en } from "../client/src/lib/i18n/en";
import {
  KIDS_PICTURES, KIDS_SETS, MAX_COUNT, MAX_STUDIO_ROUNDS, MIN_COUNT,
  checkStudioActivity, countQuestion, isPossibleStars, markCount, maxStars, problemsWithSet,
  starsFor, studioActivityToSet, studioSetId, suggestedCountRound, suggestedNumbers,
  type CountSet, type KidsPicture, type StudioActivityDetails,
} from "../shared/kids-activities";
import { db, ensureSchema, kidsActivities, teachers } from "../server/db";
import { storage } from "../server/storage";
import { Browser, type Page } from "./chrome";
import { onCleanup, runCheck } from "./cleanup";

const BASE = "http://localhost:5000";
// The development database's first teacher, an administrator, used only to add
// the made-up pupils the way a school would.
const SCHOOL_ADMIN = { email: "onpointeducationcentremoza@gmail.com", password: "onpoint123" };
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
const COUNT_SET = KIDS_SETS.find((s): s is CountSet => s.kind === "count");

type CountDetails = Extract<StudioActivityDetails, { kind: "count" }>;

/** A complete, correct counting activity: two rounds, as the form fills them in. */
function countForm(overrides: Partial<CountDetails> = {}): CountDetails {
  const language = overrides.language ?? "en";
  return {
    kind: "count",
    form: "ECD A",
    subject: "MATHS",
    language,
    title: `Counting ${stamp}`,
    instruction: "Count the pictures, then tap the number.",
    rounds: [suggestedCountRound("apple", 4, language), suggestedCountRound("cat", 2, language)],
    ...overrides,
  };
}

// ===========================================================================
function checkTheRules() {
  section("Marking: right and wrong");
  const fourApples = { count: 4 };
  check(markCount(fourApples, 4), "four apples on the screen: tapping 4 is RIGHT");
  check(!markCount(fourApples, 3) && !markCount(fourApples, 5), "tapping 3 or 5 is WRONG");
  check(!markCount(fourApples, "4" as unknown as number), "and the text \"4\" is not taken for the number 4");

  section("Stars, the same rule as Look and say");
  check(starsFor([true, true, true, true]) === 4, "every round right at the first tap: 4 stars");
  check(starsFor([false, true, true, true]) === 3, "one round wrong at the first tap: 3 stars");
  check(starsFor([false, false, false, false]) === 1, "every round wrong at first: still 1 star for finishing");

  section("The built-in set, \"Count with Leo 1\"");
  const set = must(COUNT_SET, "the built-in counting set");
  check(set.id === "count-with-leo-1" && set.title.en === "Count with Leo 1" && set.title.pt === "Conta com o Leo 1",
    "it is there, in both languages");
  const problems = problemsWithSet(set);
  check(problems.length === 0, "it is playable and right in both languages", problems.join("; "));
  check(set.rounds.length === 4 && maxStars(set) === 4 && isPossibleStars(set, 4) && !isPossibleStars(set, 5),
    "four rounds, so up to four stars");
  check(set.rounds.every((r) => r.choices.includes(r.count) && r.count >= MIN_COUNT && r.count <= MAX_COUNT),
    "every round's right number is how many are shown, and is one of its buttons");
  check(new Set(set.rounds.map((r) => r.choices.indexOf(r.count))).size > 1, "the right button is not always in the same place");
  check(set.rounds[0].question.en === "How many apples?" && set.rounds[0].question.pt === "Quantas maçãs?",
    "round 1 asks \"How many apples?\" / \"Quantas maçãs?\"");

  // The checker must catch a broken set, or the pass above means nothing.
  const broken: CountSet = JSON.parse(JSON.stringify(set));
  broken.rounds[0].count = 11;
  broken.rounds[1].choices = [1, 2, 3];          // 5 ducks, and no 5 to tap
  broken.rounds[2].question.pt = broken.rounds[2].question.en;
  const found = problemsWithSet(broken);
  check(found.some((p) => p.includes("11 pictures")), "too many pictures is caught", found.join("; "));
  check(found.some((p) => p.includes("is not one of the buttons")), "a right number missing from the buttons is caught");
  check(found.some((p) => p.includes("Portuguese question is the English one")), "an English question left in Portuguese is caught");

  section("Every picture can be counted, in both languages");
  const missing = KIDS_PICTURES.filter((p) => !countQuestion(p, "en").startsWith("How many ")
    || !/^Quant[oa]s .+\?$/.test(countQuestion(p, "pt")) || countQuestion(p, "en") === countQuestion(p, "pt"));
  check(missing.length === 0, "all 16 library pictures have a counting question in English and in Portuguese",
    missing.join(", "));
  check(countQuestion("cat", "pt") === "Quantos gatos?" && countQuestion("star", "pt") === "Quantas estrelas?",
    "Portuguese says Quantos or Quantas to match the word");
  const badSuggestions: string[] = [];
  for (let n = MIN_COUNT; n <= MAX_COUNT; n++) {
    const numbers = suggestedNumbers(n);
    if (!numbers.includes(n) || new Set(numbers).size !== 3 || numbers.some((x) => x < MIN_COUNT || x > MAX_COUNT)) badSuggestions.push(String(n));
  }
  check(badSuggestions.length === 0, "for every count from 1 to 10 the form suggests 3 different buttons, 1 to 10, including it",
    badSuggestions.join(", "));

  section("A teacher's counting activity: the checker");
  const good = checkStudioActivity({ ...countForm(), createdById: 99999, extra: "x" });
  check(good.ok && good.details.kind === "count", "a complete counting activity passes", JSON.stringify(!good.ok && good.problems));
  check(good.ok && !("createdById" in good.details) && !("extra" in good.details), "anything the form did not ask for is dropped");
  const fromText = checkStudioActivity(countForm({ rounds: [{ picture: "egg", count: "3" as unknown as number, choices: ["2", "3", "4"] as unknown as number[], question: "  How many eggs?  " }] }));
  check(fromText.ok && fromText.details.kind === "count" && fromText.details.rounds[0].count === 3
    && fromText.details.rounds[0].choices.join(",") === "2,3,4" && fromText.details.rounds[0].question === "How many eggs?",
    "numbers typed as text are read as numbers, and spaces trimmed", JSON.stringify(fromText));

  const round0 = countForm().rounds[0];
  const withRound = (round: unknown) => ({ rounds: [round] }) as any;
  const mistakes: [string, any, string][] = [
    ["a kind that does not exist", { kind: "maths" }, "chooseKind"],
    ["no rounds", { rounds: [] }, "noRounds"],
    ["more than four rounds", { rounds: Array.from({ length: MAX_STUDIO_ROUNDS + 1 }, () => round0) }, "tooManyRounds"],
    ["a picture not in the library", withRound({ ...round0, picture: "lion" }), "noPicture"],
    ["0 pictures", withRound({ ...round0, count: 0, choices: [0, 1, 2] }), "countOutOfRange"],
    ["11 pictures", withRound({ ...round0, count: 11, choices: [10, 11, 12] }), "countOutOfRange"],
    ["2.5 pictures", withRound({ ...round0, count: 2.5 }), "countOutOfRange"],
    ["a right number that is not one of the buttons", withRound({ ...round0, count: 4, choices: [1, 2, 3] }), "countNotAChoice"],
    ["only one button", withRound({ ...round0, choices: [4] }), "wrongNumberOfNumbers"],
    ["a button with 11", withRound({ ...round0, choices: [4, 5, 11] }), "numberOutOfRange"],
    ["the same number twice", withRound({ ...round0, choices: [4, 4, 5] }), "sameNumberTwice"],
    ["no question", withRound({ ...round0, question: "  " }), "noQuestion"],
    ["a question too long", withRound({ ...round0, question: "x".repeat(101) }), "questionTooLong"],
  ];
  for (const [what, change, code] of mistakes) {
    const result = checkStudioActivity({ ...countForm(), ...change });
    check(!result.ok && result.problems.some((p) => p.code === code), `${what} is caught (${code})`,
      JSON.stringify(!result.ok && result.problems));
    check(typeof (en.kidsStudio.problems as Record<string, string>)[code] === "string", `the form has words for "${code}"`);
  }
  const where = checkStudioActivity({ ...countForm(), rounds: [round0, { ...round0, count: 4, choices: [1, 2, 3] }] });
  check(!where.ok && where.problems.some((p) => p.round === 2 && p.code === "countNotAChoice"), "a problem says which round");

  const asSet = studioActivityToSet(9, good.ok ? good.details : countForm());
  check(asSet.kind === "count" && asSet.id === "teacher-9" && asSet.language === "en" && asSet.rounds[0].count === 4
    && asSet.rounds[0].question.en === "How many apples?" && maxStars(asSet) === 2,
    "a saved counting activity plays as a counting set in its own language, a star a round");
}

// ===========================================================================
async function main() {
  console.log(`\nOn Point Kids: Count the objects (run ${stamp})\n`);
  await ensureSchema();
  checkTheRules();

  section("Setting up made-up people (needs npm run dev)");
  const school = new Session();
  const schoolLogin = await school.post("/api/auth/teacher/login", SCHOOL_ADMIN);
  check(!!schoolLogin.body?.success, "the server is answering and the school's administrator signs in",
    "nothing answering, or the sign-in failed — start it with \"npm run dev\"; the checks below are SKIPPED, not passing");
  if (!schoolLogin.body?.success) return;

  async function addPupil(name: string, form: string) {
    const reply = await school.post("/api/students", {
      studentId: `COUNT-${name.toUpperCase()}-${stamp}`, fullName: `${name} Count${stamp}`, gender: "Female", form,
    });
    const pupil = must(reply.body?.student, `the pupil ${name}`);
    // Removing a pupil removes their stars too.
    onCleanup(`pupil ${pupil.id}`, () => school.delete(`/api/students/${pupil.id}`));
    return pupil;
  }
  const amara = await addPupil("Amara", "ECD A");
  const kofi = await addPupil("Kofi", "ECD B");

  const teacherIds: number[] = [];
  // Registered FIRST so it runs LAST: the activities go before the accounts.
  onCleanup("the made-up teachers", async () => {
    if (teacherIds.length) await db.delete(teachers).where(inArray(teachers.id, teacherIds));
  });
  onCleanup("the activities the made-up teachers made", async () => {
    if (teacherIds.length) await db.delete(kidsActivities).where(inArray(kidsActivities.createdById, teacherIds));
  });
  const STAFF_PASSWORD = `count-${stamp}`;
  async function makeTeacher(name: string, classes: string[], admin = false) {
    const email = `count-${name.toLowerCase()}-${stamp}@example.com`;
    const row = await storage.createTeacher({
      fullName: `${name} Teacher ${stamp}`, email, password: STAFF_PASSWORD,
      role: "teacher", staffRole: admin ? "teacher_admin" : "teacher", approvalStatus: "approved",
    });
    teacherIds.push(row.id);
    if (classes.length) await storage.updateTeacherStaffDetails(row.id, { assignedClasses: classes });
    const session = new Session();
    must((await session.post("/api/auth/teacher/login", { email, password: STAFF_PASSWORD })).body?.success || null, `${name}'s sign-in`);
    return { id: row.id, email, session };
  }
  const zanele = await makeTeacher("Zanele", ["ECD A"]);
  const tafara = await makeTeacher("Tafara", ["Stage 1"]);
  const musa = await makeTeacher("Musa", ["Form 1"]);
  const rudo = await makeTeacher("Rudo", [], true);

  async function pupilSession(pupil: { fullName: string }) {
    const s = new Session();
    must((await s.post("/api/auth/student/login", { fullName: pupil.fullName, password: CHILD_PASSWORD })).body?.success || null, `${pupil.fullName}'s sign-in`);
    return s;
  }
  const amaraHttp = await pupilSession(amara);
  const kofiHttp = await pupilSession(kofi);

  const STUDIO = "/api/kids-studio/activities";

  // =========================================================================
  section("Zanele makes a counting activity for her own class");

  const made = await zanele.session.post(STUDIO, countForm());
  const activity = made.body?.activity;
  check(made.status === 200 && !!activity?.id, "Zanele saves a counting activity for ECD A", JSON.stringify(made.body));
  if (!activity?.id) {
    check(false, "the activity was created", "everything below needs it, so it is SKIPPED, not passing");
    return;
  }
  check(activity.kind === "count" && activity.rounds?.[0]?.count === 4 && activity.rounds?.[0]?.picture === "apple",
    "it is stored as a counting activity: four apples", JSON.stringify(activity.rounds?.[0]));
  check(activity.createdById === zanele.id, "its author is Zanele, from her sign-in");
  const setId = studioSetId(activity.id);

  // =========================================================================
  section("The class wall, for counting activities");

  const notHers = await zanele.session.post(STUDIO, countForm({ form: "ECD B", title: `Not hers ${stamp}` }));
  check(notHers.status === 403 && notHers.body?.code === "kidsActivityNotYourClass",
    "Zanele is REFUSED a counting activity for ECD B, which is not her class", `${notHers.status} ${notHers.body?.code}`);
  check((await db.select().from(kidsActivities).where(eq(kidsActivities.createdById, zanele.id))).every((r) => r.form === "ECD A"),
    "and nothing for ECD B was written");
  const musaTry = await musa.session.post(STUDIO, countForm());
  check(musaTry.status === 403, "Musa (Form 1 only) cannot make one at all", String(musaTry.status));
  const moved = await zanele.session.put(`${STUDIO}/${activity.id}`, countForm({ form: "ECD B" }));
  check(moved.status === 403 && (await storage.getKidsActivity(activity.id))?.form === "ECD A",
    "Zanele cannot move it into ECD B; it stays in ECD A", String(moved.status));
  const tEdit = await tafara.session.put(`${STUDIO}/${activity.id}`, countForm({ form: "Stage 1", title: "Taken" }));
  const tRemove = await tafara.session.delete(`${STUDIO}/${activity.id}`);
  check(tEdit.status === 404 && tRemove.status === 404,
    "Tafara (Stage 1) changing or removing it is answered 404, as if it did not exist", `${tEdit.status} ${tRemove.status}`);
  const afterTafara = await storage.getKidsActivity(activity.id);
  check(afterTafara?.title === `Counting ${stamp}` && afterTafara?.kind === "count", "it reads back unchanged");
  const sneaky = checkStudioActivity(countForm({ title: "Sneaky" }));
  const sneakyUpdate = sneaky.ok ? await storage.updateKidsActivity(activity.id, sneaky.details, ["ECD B"]) : "x";
  check(sneakyUpdate === undefined && (await storage.getKidsActivity(activity.id))?.title === `Counting ${stamp}`,
    "the database's own update refuses another class's list");
  const wrongRight = await zanele.session.put(`${STUDIO}/${activity.id}`,
    countForm({ rounds: [{ picture: "apple", count: 4, choices: [1, 2, 3], question: "How many apples?" }] }));
  check(wrongRight.status === 400 && wrongRight.body?.problems?.some((p: any) => p.code === "countNotAChoice"),
    "the server refuses a round whose right number is not a button, saying why", JSON.stringify(wrongRight.body?.problems));

  const forKofi = await rudo.session.post(STUDIO, countForm({ form: "ECD B", language: "pt", title: `Contar ${stamp}`,
    rounds: [suggestedCountRound("star", 5, "pt")] }));
  check(forKofi.status === 200 && forKofi.body?.activity?.kind === "count", "administrator Rudo makes a Portuguese one for ECD B",
    JSON.stringify(forKofi.body?.code));
  const kofiSetId = studioSetId(forKofi.body?.activity?.id ?? 0);
  const zEdit = await zanele.session.put(`${STUDIO}/${activity.id}`, countForm({ title: `Counting changed ${stamp}` }));
  check(zEdit.status === 200 && zEdit.body?.activity?.title === `Counting changed ${stamp}`, "Zanele changes hers");

  // =========================================================================
  section("Only the right class's children are sent it");

  const amaraSets: any[] = (await amaraHttp.get("/api/kids/activities")).body?.activities ?? [];
  const amaraCopy = amaraSets.find((s) => s.id === setId);
  check(amaraCopy?.kind === "count" && amaraCopy?.rounds?.[0]?.count === 4 && amaraCopy?.rounds?.[0]?.question?.en === "How many apples?",
    "Amara (ECD A) is sent it as a counting game", JSON.stringify(amaraCopy?.rounds?.[0]));
  check(!amaraSets.some((s) => s.id === kofiSetId), "she is not sent ECD B's");
  const kofiSets: any[] = (await kofiHttp.get("/api/kids/activities")).body?.activities ?? [];
  check(kofiSets.some((s) => s.id === kofiSetId && s.language === "pt") && !kofiSets.some((s) => s.id === setId),
    "Kofi (ECD B) gets his class's, in Portuguese, and not ECD A's");
  check((await kofiHttp.get(`/api/kids/activities/${setId}`)).status === 404, "Kofi asking for ECD A's by its id is 404");

  const finish = (sid: string, stars: unknown) => ({ setId: sid, stars, clientFinishId: `count-${stamp}-${Math.random().toString(36).slice(2, 10)}` });
  const starred = await amaraHttp.post("/api/kids/stars", finish(setId, 2));
  check(starred.status === 200 && starred.body?.bySet?.[setId] === 2, "Amara earns 2 stars on it (two rounds)", JSON.stringify(starred.body));
  const tooMany = await amaraHttp.post("/api/kids/stars", finish(setId, 3));
  check(tooMany.status === 400 && tooMany.body?.code === "kidsImpossibleStars", "3 stars on a two-round activity is refused");
  const kofiStars = await kofiHttp.post("/api/kids/stars", finish(setId, 1));
  check(kofiStars.status === 400, "Kofi cannot save stars on ECD A's", String(kofiStars.status));
  const builtIn = await amaraHttp.post("/api/kids/stars", finish("count-with-leo-1", 4));
  check(builtIn.status === 200 && builtIn.body?.bySet?.["count-with-leo-1"] === 4, "stars on the built-in counting set are saved too");

  // =========================================================================
  section("An activity saved before counting existed is still Look and say");

  const [older] = await db.insert(kidsActivities).values({
    form: "ECD A", subject: "ENGLISH", language: "en", kind: null,
    title: `Older ${stamp}`, instruction: "Say each word, then tap its first letter.",
    rounds: [{ cards: (["cat", "dog", "sun", "fish"] as KidsPicture[]).map((p) => ({ picture: p, word: p, choices: [p[0], "x", "z"], answer: p[0] })) }],
    createdById: zanele.id, createdAt: new Date(), updatedAt: new Date(),
  }).returning();
  check(older?.kind === null, "a row with no kind is in the table, as every row saved before counting is");
  const olderForAmara = ((await amaraHttp.get("/api/kids/activities")).body?.activities ?? []).find((s: any) => s.id === studioSetId(older.id));
  check(olderForAmara?.kind === "firstLetter" && olderForAmara?.rounds?.[0]?.cards?.length === 4,
    "Amara is sent it as Look and say, four cards a round", JSON.stringify(olderForAmara?.kind));
  const plainForm = { ...countForm(), kind: undefined, rounds: [{ cards: (["cat", "dog", "sun", "fish"] as KidsPicture[]).map((p) => ({ picture: p, word: p, choices: [p[0], "x", "z"], answer: p[0] })) }] };
  const noKind = await zanele.session.post(STUDIO, plainForm);
  check(noKind.status === 200 && noKind.body?.activity?.kind === "firstLetter",
    "a form that names no kind (as the studio did before) is saved as Look and say", JSON.stringify(noKind.body?.code));

  const removed = await zanele.session.delete(`${STUDIO}/${activity.id}`);
  check(removed.status === 200 && !(await storage.getKidsActivity(activity.id)), "Zanele removes her counting activity");
  const kept = await amaraHttp.get("/api/kids/stars");
  check(kept.body?.bySet?.[setId] === 2, "and Amara keeps the stars she earned on it");

  await inTheBrowser({ zanele, amara });
}

// ===========================================================================
// In a real browser.

/** The phone's voice, replaced by a recorder, so a check can read what was said. */
const FAKE_SPEECH = `
  window.__spoken = [];
  const fake = {
    speak(u) { window.__spoken.push({ text: u.text, lang: u.lang }); },
    cancel() {}, pause() {}, resume() {},
    getVoices() { return []; },
    addEventListener() {}, removeEventListener() {},
    speaking: false, pending: false, paused: false,
  };
  Object.defineProperty(window, "speechSynthesis", { value: fake, configurable: true });
`;

async function lastSpoken(page: Page): Promise<{ text: string; lang: string } | undefined> {
  return page.evaluate(`return (window.__spoken ?? []).at(-1)`);
}

async function attr(page: Page, testId: string, name: string): Promise<string> {
  return page.evaluate<string>(`return document.querySelector('[data-testid="${testId}"]')?.getAttribute("${name}") ?? ""`);
}

// Waiting for a save or a removal is done on the SCREEN, and the database is
// read once, afterwards. This script opens the same SQLite file as the server,
// and reading it over and over while the server writes can make that write
// fail with "database is locked" (SQLITE_BUSY): it did, once, on a removal.

/** Has the teacher's list got an activity with this title? Then its save is finished. */
async function listShowsTitle(page: Page, title: string): Promise<boolean> {
  return page.evaluate<boolean>(`return [...document.querySelectorAll('[data-testid^="text-studio-title-"]')].some((e) => e.innerText === ${JSON.stringify(title)})`);
}

async function inputValue(page: Page, testId: string): Promise<string> {
  return page.evaluate<string>(`return document.querySelector('[data-testid="${testId}"]')?.value ?? ""`);
}

async function picturesShown(page: Page): Promise<number> {
  return page.evaluate<number>(`return document.querySelectorAll('[data-testid^="kids-count-picture-"]').length`);
}

/** Pick an option in one of the form's drop-down lists, through its hidden ordinary <select>. */
async function choose(page: Page, triggerTestId: string, value: string) {
  await page.waitForTestId(triggerTestId);
  await page.evaluate(`
    const trigger = document.querySelector('[data-testid="${triggerTestId}"]');
    const select = trigger.parentElement.querySelector('select');
    if (!select) throw new Error('no hidden select beside ${triggerTestId}');
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set.call(select, ${JSON.stringify(value)});
    select.dispatchEvent(new Event("change", { bubbles: true }));
  `);
  await page.waitFor(`return document.querySelector('[data-testid="${triggerTestId}"]')?.innerText.trim() !== "${en.kidsStudio.choose}"`,
    `${value} chosen in ${triggerTestId}`);
}

/** Play a counting set on screen. `wrongFirst` lists the rounds (from 0) answered wrong before right. */
async function playCountSet(page: Page, set: CountSet, wrongFirst: number[]) {
  for (let r = 0; r < set.rounds.length; r++) {
    const round = set.rounds[r];
    await page.waitFor(`return document.querySelector('[data-testid="kids-progress"]')?.dataset.round === "${r + 1}"`, `round ${r + 1}`);
    if (wrongFirst.includes(r)) await page.click(`kids-number-${round.choices.find((n) => n !== round.count)}`);
    await page.click(`kids-number-${round.count}`);
    await page.click("kids-next");
  }
  await page.waitForTestId("kids-finished");
}

async function inTheBrowser(people: { zanele: { email: string }; amara: { fullName: string } }) {
  const set = must(COUNT_SET, "the built-in counting set");
  const childBrowser = await Browser.launch();
  onCleanup("the child's browser", () => childBrowser.close());
  const child = await childBrowser.newPage();
  await child.beforeEveryPage(FAKE_SPEECH);

  section("In a browser: Amara plays \"Count with Leo 1\"");
  await child.goto(`${BASE}/student/login`);
  await child.fill("input-fullname", people.amara.fullName);
  await child.fill("input-password", CHILD_PASSWORD);
  await child.click("button-login");
  check(await waitUntil(async () => (await child.url()) === "/kids", 20000), "Amara signs in to On Point Kids", await child.url());
  await child.click("kids-nav-lessons");
  await child.click(`kids-set-${set.id}`);
  await child.waitForTestId("kids-count-pictures");

  const r0 = set.rounds[0];
  check(await picturesShown(child) === r0.count && await attr(child, "kids-count-pictures", "data-picture") === r0.picture,
    `round 1 shows exactly ${r0.count} ${r0.picture}s`, String(await picturesShown(child)));
  check(await attr(child, "kids-progress", "data-round") === "1" && await attr(child, "kids-progress", "data-rounds") === "4",
    "with the same progress bar: 1 of 4");
  check((await child.textOf("kids-count-question")) === "How many apples?", "the question is written on the screen");
  await child.click("kids-listen");
  const said = await lastSpoken(child);
  check(said?.text === "How many apples?" && said.lang.startsWith("en"), "Listen says \"How many apples?\"", JSON.stringify(said));
  for (const n of r0.choices) check(await child.exists(`kids-number-${n}`), `there is a big ${n} button`);

  const wrongNumber = r0.choices.find((n) => n !== r0.count)!;
  await child.click(`kids-number-${wrongNumber}`);
  check(await attr(child, `kids-number-${wrongNumber}`, "data-result") === "wrong", `tapping ${wrongNumber} is marked wrong`);
  check(await child.exists("kids-try-again") && await attr(child, "kids-leo", "data-mood") === "thinking",
    "a gentle \"Try again!\", and Leo is thinking");
  check((await lastSpoken(child))?.text === "Try again!", "and says so");
  check(!(await child.exists("kids-next")), "there is no Next until the right number is tapped");
  await child.click(`kids-number-${r0.count}`);
  check(await attr(child, `kids-number-${r0.count}`, "data-result") === "right", `tapping ${r0.count} is marked right`);
  check(await attr(child, "kids-leo", "data-mood") === "cheer" && (await lastSpoken(child))?.text === "Well done!",
    "Leo cheers and says \"Well done!\"");
  await child.click("kids-next");

  // Rounds 2 to 4 right at the first tap: 3 stars (round 1 was wrong first).
  for (let r = 1; r < set.rounds.length; r++) {
    const round = set.rounds[r];
    await child.waitFor(`return document.querySelector('[data-testid="kids-progress"]')?.dataset.round === "${r + 1}"`, `round ${r + 1}`);
    check(await picturesShown(child) === round.count, `round ${r + 1} shows ${round.count} ${round.picture}s`);
    await child.click(`kids-number-${round.count}`);
    await child.click("kids-next");
  }
  await child.waitForTestId("kids-finished");
  check(await attr(child, "kids-finished", "data-stars") === "3", "one round wrong at first: she finishes with 3 stars",
    await attr(child, "kids-finished", "data-stars"));
  await child.click("kids-back-to-lessons");
  check(await waitUntil(async () => (await attr(child, `kids-set-stars-${set.id}`, "data-stars")) === "4", 10000),
    "her best on this set stays 4, saved earlier; the new 3 is counted in her total",
    await attr(child, `kids-set-stars-${set.id}`, "data-stars"));
  await child.reload();
  check(await waitUntil(() => child.exists(`kids-set-${set.id}`), 10000), "after a reload the set is still there");

  section("In a browser: the same game in Portuguese");
  await child.evaluate(`localStorage.setItem("onpoint-language", "pt")`);
  await child.goto(`${BASE}/kids/play/${set.id}`);
  await child.waitForTestId("kids-count-question");
  check((await child.textOf("kids-count-question")) === "Quantas maçãs?", "the question reads \"Quantas maçãs?\"");
  await child.click("kids-listen");
  const saidPt = await lastSpoken(child);
  check(saidPt?.text === "Quantas maçãs?" && saidPt.lang.startsWith("pt"), "and is said in Portuguese", JSON.stringify(saidPt));
  await child.evaluate(`localStorage.setItem("onpoint-language", "en")`);

  section("In a browser: Zanele makes a counting activity in the studio");
  const teacherBrowser = await Browser.launch();
  onCleanup("the teacher's browser", () => teacherBrowser.close());
  const page = await teacherBrowser.newPage();
  await page.beforeEveryPage(FAKE_SPEECH);
  await page.goto(`${BASE}/teacher/login`);
  await page.fill("input-email", people.zanele.email);
  await page.fill("input-password", `count-${stamp}`);
  await page.click("button-login");
  check(await waitUntil(async () => (await page.url()) === "/teacher/dashboard", 20000), "Zanele signs in", await page.url());
  await page.goto(`${BASE}/teacher/kids-activities`);
  await page.waitForTestId("studio-form");
  await page.click("button-studio-kind-count");
  check(await waitUntil(() => page.exists("studio-count-slot-0"), 5000), "choosing Count the objects shows a counting round");
  check(!(await page.exists("input-studio-instruction")), "with no instruction box: each round asks its own question");
  await choose(page, "select-studio-class", "ECD A");
  await choose(page, "select-studio-subject", "MATHS");
  await page.fill("input-studio-title", `Apples ${stamp}`);
  await page.click("studio-count-slot-0");
  await page.click("studio-picture-apple");
  check(await inputValue(page, "input-studio-question-0") === "How many apples?", "picking the apple fills in \"How many apples?\"");
  await page.click("button-studio-count-0-4");
  check(await attr(page, "studio-count-preview-0", "data-count") === "4", "tapping 4 shows four apples in the form");
  const boxes = [0, 1, 2].map(async (i) => inputValue(page, `input-studio-number-0-${i}`));
  const numbers = await Promise.all(boxes);
  check(numbers.includes("4") && new Set(numbers).size === 3, "and fills the number buttons in around 4", numbers.join(","));

  // Taking 4 off the buttons is caught: the right number must be one of them.
  const fourAt = numbers.indexOf("4");
  await page.fill(`input-studio-number-0-${fourAt}`, "9");
  await page.click("button-studio-save");
  check(await waitUntil(() => page.exists("studio-problem-countNotAChoice"), 5000),
    "taking 4 off the buttons is caught: the right number must be one of them");
  await page.fill(`input-studio-number-0-${fourAt}`, "4");

  await page.click("button-studio-preview");
  await page.waitForTestId("kids-count-pictures");
  check(await picturesShown(page) === 4, "the preview is the children's own screen, with four apples");
  const wrongInPreview = numbers.map(Number).find((n) => n !== 4)!;
  await page.click(`kids-number-${wrongInPreview}`);
  check(await attr(page, `kids-number-${wrongInPreview}`, "data-result") === "wrong", "a wrong number is marked wrong in the preview too");
  await page.click("kids-number-4");
  await page.click("kids-next");
  await page.waitForTestId("studio-preview-finished");
  check(await attr(page, "studio-preview-finished", "data-stars") === "1", "and it ends with 1 star");
  check((await db.select().from(kidsActivities).where(eq(kidsActivities.title, `Apples ${stamp}`))).length === 0, "the preview saved nothing");
  await page.click("button-studio-close-preview");
  await page.click("button-studio-save");
  check(await waitUntil(() => listShowsTitle(page, `Apples ${stamp}`), 10000), "Save puts it in her list");
  const [row] = await db.select().from(kidsActivities).where(eq(kidsActivities.title, `Apples ${stamp}`));
  if (!row) {
    check(false, "the saved activity was found", "the rest needs it, so it is SKIPPED, not passing");
    return;
  }
  const savedRound = row.rounds[0] as { picture: string; count: number; choices: number[] };
  check(row.kind === "count" && row.form === "ECD A" && savedRound.picture === "apple" && savedRound.count === 4 && savedRound.choices.includes(4),
    "as a counting activity for ECD A: four apples, with 4 among the buttons", JSON.stringify(row.rounds));
  check(await waitUntil(async () => (await page.textOf(`studio-activity-${row.id}`)).includes(en.kidsStudio.kinds.count), 10000),
    "her list shows it as Count the objects");

  section("In a browser: Amara plays it, then it changes and goes");
  const teacherSet = studioSetId(row.id);
  await child.goto(`${BASE}/kids/lessons`);
  check(await waitUntil(() => child.exists(`kids-set-${teacherSet}`), 10000), "Zanele's counting activity is on Amara's My lessons");
  await child.click(`kids-set-${teacherSet}`);
  await child.waitForTestId("kids-count-pictures");
  check(await picturesShown(child) === 4, "she sees four apples");
  await child.click("kids-number-4");
  await child.click("kids-next");
  await child.waitForTestId("kids-finished");
  check(await attr(child, "kids-finished", "data-stars") === "1", "and earns a star");

  await page.click(`button-studio-edit-${row.id}`);
  check(await waitUntil(() => page.exists("studio-count-round-0"), 5000), "Edit opens it as a counting activity");
  await page.click("button-studio-count-0-6");
  await page.click("button-studio-save");
  // Saved changes close the form's editing mode.
  check(await waitUntil(async () => !(await page.exists("button-studio-stop-editing")), 10000), "Zanele saves the change");
  check(((await storage.getKidsActivity(row.id))?.rounds[0] as { count: number } | undefined)?.count === 6, "it is now six apples");
  await child.goto(`${BASE}/kids/play/${teacherSet}`);
  check(await waitUntil(async () => (await picturesShown(child)) === 6, 10000), "Amara now sees six apples", String(await picturesShown(child)));

  await page.click(`button-studio-remove-${row.id}`);
  await page.click("button-studio-confirm-remove");
  check(await waitUntil(async () => !(await page.exists(`studio-activity-${row.id}`)), 10000), "Zanele removes it from her list");
  check(!(await storage.getKidsActivity(row.id)), "and from the database");
  await child.goto(`${BASE}/kids/lessons`);
  await child.waitForTestId(`kids-set-${set.id}`);
  check(await waitUntil(async () => !(await child.exists(`kids-set-${teacherSet}`)), 10000), "it is gone from Amara's My lessons");
}

runCheck(main, () => {
  console.log(`\n${"=".repeat(60)}\n  ${passed} passed, ${failed} failed\n${"=".repeat(60)}\n`);
  return failed === 0;
});
