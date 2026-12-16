// npm run check:kids-studio — the Kids teacher studio.
//
// A teacher makes a "Look and say" activity for one Kids class by filling in a
// form, and the children of that class play it. Three parts:
//
//   1. The rules on their own, no server: every library picture fills in a
//      correct card in both languages, a good activity passes, and each kind of
//      mistake is caught.
//   2. A live server (npm run dev), over HTTP, with made-up people:
//        teachers Zanele (ECD A), Tafara (Stage 1), Musa (Form 1, no Kids class)
//        and administrator Rudo (no classes ticked); pupils Amara (ECD A) and
//        Kofi (ECD B); and Amara's parent.
//      Who may create, change and remove; that a teacher CANNOT make an
//      activity for a class that is not theirs; that only the right class's
//      children are sent it; stars; and that removing keeps the stars.
//   3. A real browser: Zanele builds an activity on the screen, previews it,
//      saves it; Amara plays it; Zanele changes it and removes it, and Amara's
//      screen follows each time.
//
// Everything it makes is removed at the end, even if it falls over.

import { eq, inArray } from "drizzle-orm";
import { en } from "../client/src/lib/i18n/en";
import { KIDS_FORMS } from "../shared/schema";
import {
  KIDS_PICTURES, KIDS_SETS, FIRST_LETTER_INSTRUCTION, MAX_STUDIO_ROUNDS,
  checkStudioActivity, isPossibleStars, letterCardProblems, maxStars, problemsWithSet,
  studioActivityToSet, studioIdFrom, studioSetId, suggestedCard,
  type KidsPicture, type StudioActivityDetails,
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

type LetterDetails = Extract<StudioActivityDetails, { kind: "firstLetter" }>;

/**
 * A complete, correct Look and say activity: one round of four pictures, as
 * the form fills it in. It sends NO kind on purpose, as the studio did before
 * counting existed: that must still be read as Look and say.
 */
function activityForm(overrides: Partial<Omit<LetterDetails, "kind">> = {}, pictures: KidsPicture[] = ["cat", "dog", "sun", "fish"]): Omit<LetterDetails, "kind"> {
  const language = overrides.language ?? "en";
  return {
    form: "ECD A",
    subject: "ENGLISH",
    language,
    title: `Animals ${stamp}`,
    instruction: FIRST_LETTER_INSTRUCTION[language],
    rounds: [{ cards: pictures.map((p) => suggestedCard(p, language)) }],
    ...overrides,
  };
}

// ===========================================================================
function checkTheRules() {
  section("The rules, with no server");

  // Every picture in the library gives a correct card in both languages, so a
  // teacher who only picks pictures always has an activity that can be saved.
  const brokenSuggestions = KIDS_PICTURES.flatMap((p) => (["en", "pt"] as const).flatMap((lang) => {
    const card = suggestedCard(p, lang);
    return letterCardProblems(card.word, card.choices, card.answer).map((code) => `${p}/${lang}: ${code}`);
  }));
  check(KIDS_PICTURES.length === 16 && brokenSuggestions.length === 0,
    "every library picture fills in a correct card (word, letters, right letter) in English and Portuguese",
    brokenSuggestions.join("; "));
  check(suggestedCard("bus", "pt").word === "autocarro" && suggestedCard("bus", "pt").answer === "a",
    "in Portuguese the bus is \"autocarro\", whose first letter is a");

  const good = checkStudioActivity({ ...activityForm(), createdById: 999999, id: 5, extra: "x" });
  check(good.ok, "a complete activity passes", JSON.stringify(!good.ok && good.problems));
  check(good.ok && !("createdById" in good.details) && !("id" in good.details) && !("extra" in good.details),
    "an author, an id or anything else the form did not ask for is dropped, not kept");
  const tidy = checkStudioActivity(activityForm({
    title: `  Spaced ${stamp}  `,
    rounds: [{ cards: [{ picture: "cat", word: " cat ", choices: ["C", " k ", "g"], answer: "C" }, ...activityForm().rounds[0].cards.slice(1)] }],
  }));
  check(tidy.ok && tidy.details.kind === "firstLetter" && tidy.details.title === `Spaced ${stamp}`
    && tidy.details.rounds[0].cards[0].choices.join("") === "ckg" && tidy.details.rounds[0].cards[0].answer === "c",
    "spaces are trimmed and letters made lower case before checking", JSON.stringify(tidy));

  const card0 = activityForm().rounds[0].cards[0];
  const otherCards = activityForm().rounds[0].cards.slice(1);
  const withCard = (card: unknown) => ({ rounds: [{ cards: [card, ...otherCards] }] }) as any;
  const mistakes: [string, any, string][] = [
    ["a class that is not a Kids class", { form: "Stage 4" }, "chooseClass"],
    ["no subject", { subject: "" }, "chooseSubject"],
    ["no language", { language: "fr" }, "chooseLanguage"],
    ["no title", { title: "  " }, "noTitle"],
    ["a title too long", { title: "x".repeat(61) }, "titleTooLong"],
    ["no instruction", { instruction: "" }, "noInstruction"],
    ["no rounds", { rounds: [] }, "noRounds"],
    ["more than four rounds", { rounds: Array.from({ length: MAX_STUDIO_ROUNDS + 1 }, () => activityForm().rounds[0]) }, "tooManyRounds"],
    ["three pictures, not four", { rounds: [{ cards: otherCards }] }, "notFourCards"],
    ["a picture not in the library", withCard({ ...card0, picture: "lion" }), "noPicture"],
    ["no word", withCard({ ...card0, word: "" }), "noWord"],
    ["a word too long", withCard({ ...card0, word: "c" + "a".repeat(30) }), "wordTooLong"],
    ["only one letter to choose", withCard({ ...card0, choices: ["c"] }), "wrongNumberOfChoices"],
    ["a choice that is not one letter", withCard({ ...card0, choices: ["c", "ab", "g"] }), "choiceNotALetter"],
    ["the same letter twice", withCard({ ...card0, choices: ["c", "c", "g"] }), "sameChoiceTwice"],
    ["a right letter that is not one of the choices", withCard({ ...card0, answer: "z" }), "answerNotAChoice"],
    ["a right letter that is not the word's first letter", withCard({ ...card0, answer: "g" }), "answerNotFirstLetter"],
  ];
  for (const [what, change, code] of mistakes) {
    const result = checkStudioActivity({ ...activityForm(), ...change });
    check(!result.ok && result.problems.some((p) => p.code === code), `${what} is caught (${code})`,
      JSON.stringify(!result.ok && result.problems));
  }
  const where = checkStudioActivity({ ...activityForm(), ...withCard({ ...card0, answer: "g" }) });
  check(!where.ok && where.problems.some((p) => p.round === 1 && p.card === 1),
    "a problem says which round and which picture, counting from 1");

  for (const code of Array.from(new Set(mistakes.map(([, , c]) => c)))) {
    check(typeof (en.kidsStudio.problems as Record<string, string>)[code] === "string",
      `the form has words for "${code}"`);
  }

  check(studioIdFrom(studioSetId(12)) === 12 && studioIdFrom("look-and-say-1") === null
    && studioIdFrom("teacher-0") === null && studioIdFrom("teacher-12x") === null,
    "\"teacher-12\" is read back as 12, and nothing else is taken for a teacher's activity");
  const asSet = studioActivityToSet(7, good.ok ? good.details : (activityForm() as StudioActivityDetails));
  check(asSet.id === "teacher-7" && asSet.language === "en" && asSet.rounds.length === 1
    && maxStars(asSet) === 1 && isPossibleStars(asSet, 1) && !isPossibleStars(asSet, 2),
    "a saved activity plays as a set in its own language, worth a star a round");
  check(KIDS_SETS.every((s) => problemsWithSet(s).length === 0), "the built-in sets still pass their own check");
}

// ===========================================================================
async function main() {
  console.log(`\nOn Point Kids: the teacher studio (run ${stamp})\n`);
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
      studentId: `STUDIO-${name.toUpperCase()}-${stamp}`, fullName: `${name} Studio${stamp}`, gender: "Female", form,
    });
    const pupil = must(reply.body?.student, `the pupil ${name}`);
    // Removing a pupil removes their stars too.
    onCleanup(`pupil ${pupil.id}`, () => school.delete(`/api/students/${pupil.id}`));
    return pupil;
  }
  const amara = await addPupil("Amara", "ECD A");
  const kofi = await addPupil("Kofi", "ECD B");

  const parentCreds = { fullName: "Studio Parent", username: `studioparent_${stamp}`, password: "parent123" };
  const parent = must((await school.post(`/api/students/${amara.id}/parent`, parentCreds)).body?.parent, "a parent");
  onCleanup("the parent", () => school.delete(`/api/parents/${parent.id}`));

  // Made-up staff, straight in the database, with their classes ticked.
  const teacherIds: number[] = [];
  // Registered FIRST so it runs LAST: the activities go before the accounts.
  onCleanup("the made-up teachers", async () => {
    if (teacherIds.length) await db.delete(teachers).where(inArray(teachers.id, teacherIds));
  });
  onCleanup("the activities the made-up teachers made", async () => {
    if (teacherIds.length) await db.delete(kidsActivities).where(inArray(kidsActivities.createdById, teacherIds));
  });
  const STAFF_PASSWORD = `studio-${stamp}`;
  async function makeTeacher(name: string, classes: string[], admin = false) {
    const email = `studio-${name.toLowerCase()}-${stamp}@example.com`;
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
  const parentHttp = new Session();
  must((await parentHttp.post("/api/auth/parent/login", { username: parentCreds.username, password: parentCreds.password })).body?.success || null, "the parent's sign-in");

  const STUDIO = "/api/kids-studio/activities";
  const rowsOf = async (teacherId: number) => db.select().from(kidsActivities).where(eq(kidsActivities.createdById, teacherId));

  // =========================================================================
  section("Nobody else gets into the studio");

  const nobody = new Session();
  for (const [method, path] of [["GET", STUDIO], ["POST", STUDIO], ["PUT", `${STUDIO}/1`], ["DELETE", `${STUDIO}/1`]] as const) {
    const reply = await nobody.request(method, path, method === "GET" || method === "DELETE" ? undefined : activityForm());
    check(reply.status === 401, `signed out, ${method} ${path} is refused with 401`, String(reply.status));
  }
  const pupilTry = await amaraHttp.post(STUDIO, activityForm());
  check(pupilTry.status === 401 || pupilTry.status === 403, "a pupil cannot create an activity", String(pupilTry.status));
  const parentTry = await parentHttp.post(STUDIO, activityForm());
  check(parentTry.status === 403, "a parent cannot create an activity", String(parentTry.status));
  check((await parentHttp.get(STUDIO)).status === 403, "or read the studio");

  // =========================================================================
  section("Zanele makes an activity for her own class");

  const zList = await zanele.session.get(STUDIO);
  check(zList.status === 200 && JSON.stringify(zList.body?.classes) === JSON.stringify(["ECD A"]),
    "Zanele's studio offers ECD A, her only Kids class", JSON.stringify(zList.body?.classes));

  const made = await zanele.session.post(STUDIO, { ...activityForm(), createdById: rudo.id });
  const activity = made.body?.activity;
  check(made.status === 200 && !!activity?.id, "Zanele saves an ECD A activity", JSON.stringify(made.body));
  if (!activity?.id) {
    check(false, "the activity was created", "everything below needs it, so it is SKIPPED, not passing");
    return;
  }
  check(activity.createdById === zanele.id, "its author is Zanele, from her sign-in — not the id the form sent",
    String(activity.createdById));
  check(activity.form === "ECD A" && activity.language === "en" && activity.rounds?.[0]?.cards?.length === 4,
    "the class, language and four cards are stored as given");
  const setId = studioSetId(activity.id);

  // =========================================================================
  section("A teacher cannot make or move an activity into a class that is not theirs");

  const notHers = await zanele.session.post(STUDIO, activityForm({ form: "ECD B", title: `Not hers ${stamp}` }));
  check(notHers.status === 403 && notHers.body?.code === "kidsActivityNotYourClass",
    "Zanele is REFUSED an activity for ECD B, which is not her class", `${notHers.status} ${notHers.body?.code}`);
  check((await rowsOf(zanele.id)).every((r) => r.form === "ECD A"), "and nothing for ECD B was written to the database");

  const musaTry = await musa.session.post(STUDIO, activityForm());
  check(musaTry.status === 403, "Musa (Form 1 only) cannot make a Kids activity at all", String(musaTry.status));
  check(JSON.stringify((await musa.session.get(STUDIO)).body?.classes) === "[]", "his studio offers no class");
  check((await rowsOf(musa.id)).length === 0, "and nothing of his was written");

  const moved = await zanele.session.put(`${STUDIO}/${activity.id}`, activityForm({ form: "ECD B" }));
  check(moved.status === 403, "Zanele cannot move her activity into ECD B", String(moved.status));
  check((await storage.getKidsActivity(activity.id))?.form === "ECD A", "it is still in ECD A");

  const broken = await zanele.session.post(STUDIO, { ...activityForm(), ...{ rounds: [{ cards: [{ ...suggestedCard("cat", "en"), answer: "g" }, ...activityForm().rounds[0].cards.slice(1)] }] } });
  check(broken.status === 400 && broken.body?.code === "kidsActivityInvalid"
    && broken.body?.problems?.some((p: any) => p.code === "answerNotFirstLetter"),
    "a wrong right letter is refused by the server too, saying what is wrong", JSON.stringify(broken.body));

  // =========================================================================
  section("Another class's teacher cannot see, change or remove it");

  const tList = await tafara.session.get(STUDIO);
  check(tList.status === 200 && !tList.body?.activities?.some((a: any) => a.id === activity.id),
    "Tafara (Stage 1) does not see Zanele's ECD A activity");
  const tEdit = await tafara.session.put(`${STUDIO}/${activity.id}`, activityForm({ form: "Stage 1", title: "Taken" }));
  check(tEdit.status === 404 && tEdit.body?.code === "kidsActivityNotFound",
    "Tafara changing it is answered 404, as if it did not exist", `${tEdit.status} ${tEdit.body?.code}`);
  const tRemove = await tafara.session.delete(`${STUDIO}/${activity.id}`);
  check(tRemove.status === 404, "Tafara removing it is answered 404", String(tRemove.status));
  const ghost = await zanele.session.put(`${STUDIO}/99999999`, activityForm());
  check(ghost.status === 404, "an activity that does not exist is the same 404", String(ghost.status));
  const afterTafara = await storage.getKidsActivity(activity.id);
  check(afterTafara?.title === `Animals ${stamp}` && afterTafara?.form === "ECD A", "the activity is read back unchanged");

  // Straight against the database: the class check is inside the write itself.
  const details = must(checkStudioActivity(activityForm({ title: "Sneaky" })), "details");
  const sneakyUpdate = details.ok ? await storage.updateKidsActivity(activity.id, details.details, ["ECD B"]) : "x";
  const sneakyDelete = await storage.deleteKidsActivity(activity.id, ["Stage 1"]);
  check(sneakyUpdate === undefined && sneakyDelete === false
    && (await storage.getKidsActivity(activity.id))?.title === `Animals ${stamp}`,
    "an update or delete given only another class's list changes nothing, in the database itself");

  // =========================================================================
  section("An administrator works in every Kids class");

  const rList = await rudo.session.get(STUDIO);
  check(JSON.stringify(rList.body?.classes) === JSON.stringify(KIDS_FORMS), "Rudo's studio offers all four Kids classes",
    JSON.stringify(rList.body?.classes));
  check(rList.body?.activities?.some((a: any) => a.id === activity.id), "and lists Zanele's activity");
  const forKofi = await rudo.session.post(STUDIO, activityForm({ form: "ECD B", title: `Shapes ${stamp}`, language: "pt" }, ["bus", "ball", "star", "tree"]));
  check(forKofi.status === 200 && forKofi.body?.activity?.form === "ECD B", "Rudo makes a Portuguese activity for ECD B",
    JSON.stringify(forKofi.body?.code));
  const kofiSetId = studioSetId(forKofi.body?.activity?.id ?? 0);
  const rEdit = await rudo.session.put(`${STUDIO}/${activity.id}`, activityForm({ title: `Animals by Rudo ${stamp}` }));
  check(rEdit.status === 200, "Rudo can change Zanele's activity", String(rEdit.status));
  const zEdit = await zanele.session.put(`${STUDIO}/${activity.id}`, activityForm({ title: `Animals changed ${stamp}` }));
  check(zEdit.status === 200 && zEdit.body?.activity?.title === `Animals changed ${stamp}`
    && zEdit.body?.activity?.createdById === zanele.id,
    "Zanele changes it again, and she is still its author", JSON.stringify(zEdit.body?.activity?.title));

  // =========================================================================
  section("Only the right class's children are sent it");

  const amaraList = await amaraHttp.get("/api/kids/activities");
  const amaraSets: any[] = amaraList.body?.activities ?? [];
  check(amaraList.status === 200 && amaraSets.some((s) => s.id === setId),
    "Amara (ECD A) is sent Zanele's activity", JSON.stringify(amaraSets.map((s) => s.id)));
  const amaraCopy = amaraSets.find((s) => s.id === setId);
  check(amaraCopy?.language === "en" && amaraCopy?.title?.en === `Animals changed ${stamp}`,
    "in its own language, with the latest title");
  check(!amaraSets.some((s) => s.id === kofiSetId), "she is NOT sent ECD B's activity");
  const kofiList = await kofiHttp.get("/api/kids/activities?form=ECD%20A");
  check(kofiList.body?.activities?.some((s: any) => s.id === kofiSetId) && !kofiList.body?.activities?.some((s: any) => s.id === setId),
    "Kofi (ECD B) gets his own class's, and not ECD A's even when he asks with ?form=ECD A");
  const kofiPeek = await kofiHttp.get(`/api/kids/activities/${setId}`);
  check(kofiPeek.status === 404, "Kofi asking for ECD A's activity by its id is answered 404", String(kofiPeek.status));
  check((await amaraHttp.get(`/api/kids/activities/${setId}`)).body?.activity?.id === setId, "Amara can open it by its id");
  check((await zanele.session.get("/api/kids/activities")).status === 403, "a teacher is not sent the children's list");
  check((await parentHttp.get("/api/kids/activities")).status === 403, "neither is a parent");

  // =========================================================================
  section("Stars on a teacher's activity");

  const finish = (sid: string, stars: unknown) => ({ setId: sid, stars, clientFinishId: `studio-${stamp}-${Math.random().toString(36).slice(2, 10)}` });
  const starred = await amaraHttp.post("/api/kids/stars", finish(setId, 1));
  check(starred.status === 200 && starred.body?.counted === true && starred.body?.bySet?.[setId] === 1,
    "Amara earns 1 star on it (one round, so one star at most)", JSON.stringify(starred.body));
  const tooMany = await amaraHttp.post("/api/kids/stars", finish(setId, 2));
  check(tooMany.status === 400 && tooMany.body?.code === "kidsImpossibleStars", "2 stars on a one-round activity is refused");
  const kofiStars = await kofiHttp.post("/api/kids/stars", finish(setId, 1));
  check(kofiStars.status === 400 && kofiStars.body?.code === "kidsUnknownSet",
    "Kofi cannot save stars on ECD A's activity", `${kofiStars.status} ${kofiStars.body?.code}`);
  const totalBefore = starred.body?.total as number;

  // =========================================================================
  section("Removing it");

  const removed = await zanele.session.delete(`${STUDIO}/${activity.id}`);
  check(removed.status === 200, "Zanele removes her activity", String(removed.status));
  check(!(await storage.getKidsActivity(activity.id)), "it is gone from the database");
  check(!(await amaraHttp.get("/api/kids/activities")).body?.activities?.some((s: any) => s.id === setId), "Amara is no longer sent it");
  check((await amaraHttp.get(`/api/kids/activities/${setId}`)).status === 404, "opening it by its id is 404");
  const keptStars = await amaraHttp.get("/api/kids/stars");
  check(keptStars.body?.total === totalBefore && keptStars.body?.bySet?.[setId] === 1,
    "Amara's stars from it are kept, so her total does not drop", JSON.stringify(keptStars.body));
  check((await zanele.session.delete(`${STUDIO}/${activity.id}`)).status === 404, "removing it again is 404");

  await inTheBrowser({ zanele, amara });
}

// ===========================================================================
// In a real browser.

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

/**
 * Pick an option in one of the form's drop-down lists. Inside a form, the
 * list keeps a hidden ordinary <select> in step with it (for the browser's
 * own form filling); changing that is how this picks, without the pointer
 * gestures the visible list waits for.
 */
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

async function inTheBrowser(people: { zanele: { email: string }; amara: { fullName: string } }) {
  const teacherBrowser = await Browser.launch();
  onCleanup("the teacher's browser", () => teacherBrowser.close());
  const childBrowser = await Browser.launch();
  onCleanup("the child's browser", () => childBrowser.close());
  const page = await teacherBrowser.newPage();
  const child = await childBrowser.newPage();

  section("In a browser: Zanele builds an activity on the screen");
  await page.goto(`${BASE}/teacher/login`);
  await page.fill("input-email", people.zanele.email);
  await page.fill("input-password", `studio-${stamp}`);
  await page.click("button-login");
  check(await waitUntil(async () => (await page.url()) === "/teacher/dashboard", 20000), "Zanele signs in", await page.url());
  await page.click("link-kids-studio");
  check(await waitUntil(async () => (await page.url()) === "/teacher/kids-activities", 10000),
    "Create a Kids activity on her dashboard opens the studio", await page.url());
  await page.waitForTestId("studio-form");
  check((await page.bodyText()).includes(en.kidsStudio.title), "the studio says what it is");

  await choose(page, "select-studio-class", "ECD A");
  await choose(page, "select-studio-subject", "ENGLISH");
  await page.fill("input-studio-title", `Farm ${stamp}`);
  check(await inputValue(page, "input-studio-instruction") === FIRST_LETTER_INSTRUCTION.en,
    "the instruction is filled in for her");

  const pictures: KidsPicture[] = ["duck", "egg", "hat", "moon"];
  for (let c = 0; c < 3; c++) {
    await page.click(`studio-slot-0-${c}`);
    await page.click(`studio-picture-${pictures[c]}`);
  }
  check(await inputValue(page, "input-studio-word-0-0") === "duck", "choosing the duck fills in its word");
  check(await attr(page, "button-studio-right-0-0-d", "aria-pressed") === "true", "and marks d as the right letter");

  // Saving with a picture missing is caught on the screen, before sending.
  await page.click("button-studio-save");
  await page.waitForTestId("studio-problems");
  check(await page.exists("studio-problem-noPicture") && (await page.bodyText()).includes(en.kidsStudio.where(1, 4)),
    "saving with three pictures says round 1, picture 4 needs a picture");
  check(await attr(page, "studio-slot-0-3", "data-problem") === "yes", "and marks that box");
  await page.click("studio-slot-0-3");
  await page.click(`studio-picture-${pictures[3]}`);

  // A Portuguese activity: changing the language fills the words in again.
  await page.click("button-studio-language-pt");
  check(await waitUntil(async () => (await inputValue(page, "input-studio-word-0-0")) === "pato", 5000),
    "switching the activity to Portuguese turns the duck into \"pato\"", await inputValue(page, "input-studio-word-0-0"));
  check(await inputValue(page, "input-studio-instruction") === FIRST_LETTER_INSTRUCTION.pt, "and the instruction too");
  await page.click("button-studio-language-en");
  check(await waitUntil(async () => (await inputValue(page, "input-studio-word-0-0")) === "duck", 5000), "and back to English");

  // A wrong right letter is caught.
  await page.click("button-studio-right-0-1-a");
  await page.click("button-studio-save");
  check(await waitUntil(() => page.exists("studio-problem-answerNotFirstLetter"), 5000),
    "marking a as the right letter of \"egg\" is caught: it must be the first letter");
  await page.click("button-studio-right-0-1-e");

  section("In a browser: the preview");
  await page.click("button-studio-preview");
  await page.waitForTestId("studio-preview");
  await page.waitForTestId("kids-progress");
  check(await attr(page, "kids-progress", "data-rounds") === "1", "the preview is the children's own screen, one round");
  check(await attr(page, "kids-card-0", "data-picture") === "duck", "with her pictures");
  for (let c = 0; c < 4; c++) await page.click(`kids-choice-${c}-${suggestedCard(pictures[c], "en").answer}`);
  await page.click("kids-check");
  await page.click("kids-next");
  await page.waitForTestId("studio-preview-finished");
  check(await attr(page, "studio-preview-finished", "data-stars") === "1", "playing it through ends with 1 star");
  const zaneleRows = await db.select().from(kidsActivities).where(eq(kidsActivities.title, `Farm ${stamp}`));
  check(zaneleRows.length === 0, "the preview saved nothing");
  await page.click("button-studio-close-preview");

  section("In a browser: saving it, and a child playing it");
  await page.click("button-studio-save");
  check(await waitUntil(() => listShowsTitle(page, `Farm ${stamp}`), 10000), "Save puts it in her list");
  const [row] = await db.select().from(kidsActivities).where(eq(kidsActivities.title, `Farm ${stamp}`));
  if (!row) {
    check(false, "the saved activity was found", "the rest of the browser walk needs it, so it is SKIPPED, not passing");
    return;
  }
  check(row.form === "ECD A" && row.subject === "ENGLISH" && row.language === "en"
    && (row.rounds as LetterDetails["rounds"])[0].cards.map((c) => `${c.picture}:${c.answer}`).join(",") === "duck:d,egg:e,hat:h,moon:m",
    "with the class, subject, language, pictures and right letters she chose", JSON.stringify(row.rounds));
  check(await page.exists(`studio-activity-${row.id}`), "it is in her list under its own id");
  check(!(await page.exists("studio-problems")), "and the form is empty again for the next one");

  const teacherSet = studioSetId(row.id);
  await child.goto(`${BASE}/student/login`);
  await child.fill("input-fullname", people.amara.fullName);
  await child.fill("input-password", CHILD_PASSWORD);
  await child.click("button-login");
  check(await waitUntil(async () => (await child.url()) === "/kids", 20000), "Amara signs in to On Point Kids", await child.url());
  await child.click("kids-nav-lessons");
  check(await waitUntil(() => child.exists(`kids-set-${teacherSet}`), 10000), "Zanele's activity is on Amara's My lessons");
  check((await child.textOf(`kids-set-${teacherSet}`)).includes(`Farm ${stamp}`), "with its title");
  await child.click(`kids-set-${teacherSet}`);
  await child.waitForTestId("kids-progress");
  check(await attr(child, "kids-card-1", "data-picture") === "egg", "she plays it: Zanele's pictures");
  for (let c = 0; c < 4; c++) await child.click(`kids-choice-${c}-${suggestedCard(pictures[c], "en").answer}`);
  await child.click("kids-check");
  await child.click("kids-next");
  await child.waitForTestId("kids-finished");
  check(await attr(child, "kids-finished", "data-stars") === "1", "and finishes it with a star");

  section("In a browser: changing and removing it");
  await page.click(`button-studio-edit-${row.id}`);
  check(await waitUntil(async () => (await inputValue(page, "input-studio-title")) === `Farm ${stamp}`, 5000),
    "Edit fills the form with the saved activity");
  await page.fill("input-studio-title", `Farm changed ${stamp}`);
  await page.click("button-studio-save");
  check(await waitUntil(() => listShowsTitle(page, `Farm changed ${stamp}`), 10000), "Save changes shows the new title in her list");
  check((await storage.getKidsActivity(row.id))?.title === `Farm changed ${stamp}`, "and stores it");
  await child.click("kids-back-to-lessons");
  check(await waitUntil(async () => (await child.textOf(`kids-set-${teacherSet}`)).includes(`Farm changed ${stamp}`), 10000),
    "Amara's My lessons shows the new title, without signing in again");

  await page.click(`button-studio-remove-${row.id}`);
  await page.click("button-studio-confirm-remove");
  check(await waitUntil(async () => !(await page.exists(`studio-activity-${row.id}`)), 10000), "Remove takes it out of her list");
  check(!(await storage.getKidsActivity(row.id)), "and out of the database");
  await child.click("kids-nav-home");
  await child.click("kids-nav-lessons");
  await child.waitForTestId(`kids-set-${KIDS_SETS[0].id}`);
  check(await waitUntil(async () => !(await child.exists(`kids-set-${teacherSet}`)), 10000),
    "it is gone from Amara's My lessons");
  await child.goto(`${BASE}/kids/play/${teacherSet}`);
  check(await waitUntil(async () => (await child.url()) === "/kids/lessons", 10000),
    "opening its old address takes her back to My lessons", await child.url());
}

runCheck(main, () => {
  console.log(`\n${"=".repeat(60)}\n  ${passed} passed, ${failed} failed\n${"=".repeat(60)}\n`);
  return failed === 0;
});
