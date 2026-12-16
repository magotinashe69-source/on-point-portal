// npm run check:kids-match — Match the pairs, the third Kids game.
//
// Three pictures down one side, their words down the other in a mixed order.
// The child taps a picture and then a word (or the word first) to join them.
// Three parts:
//
//   1. The rules on their own, no server: a right and a wrong match, the
//      stars, the mixed order (no word ever beside its own picture), the
//      built-in "Match with Leo 1" set, and each kind of mistake caught in a
//      teacher's activity.
//   2. A live server (npm run dev), over HTTP, with made-up people:
//        teachers Zanele (ECD A), Tafara (Stage 1), Musa (Form 1, no Kids class)
//        and administrator Rudo; pupils Amara (ECD A) and Kofi (ECD B).
//      The same class wall as the studio, for this kind. And a stored activity
//      of a kind the server does not know is never sent to a child.
//   3. A real browser: Amara plays "Match with Leo 1" — a wrong match comes
//      apart, a right one stays joined, a word is said when tapped, the stars —
//      and again in Portuguese; Zanele makes a matching activity in the
//      studio, previews it and saves it; Amara plays it; Zanele changes and
//      removes it.
//
// Everything it makes is removed at the end, even if it falls over.

import { eq, inArray } from "drizzle-orm";
import { en } from "../client/src/lib/i18n/en";
import {
  KIDS_SETS, MATCH_INSTRUCTION, MAX_STUDIO_ROUNDS, PAIRS_PER_ROUND,
  checkStudioActivity, isPossibleStars, markMatch, maxStars, mixedWordOrder, problemsWithSet,
  starsFor, studioActivityToSet, studioSetId, suggestedMatchPair,
  type KidsLanguage, type KidsPicture, type MatchSet, type StudioActivityDetails,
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
const MATCH_SET = KIDS_SETS.find((s): s is MatchSet => s.kind === "match");

type MatchDetails = Extract<StudioActivityDetails, { kind: "match" }>;

const pairsOf = (language: KidsLanguage, ...pictures: KidsPicture[]) =>
  ({ pairs: pictures.map((p) => suggestedMatchPair(p, language)) });

/** A complete, correct matching activity: one round of cat, dog and fish. */
function matchForm(overrides: Partial<MatchDetails> = {}): MatchDetails {
  const language = overrides.language ?? "en";
  return {
    kind: "match",
    form: "ECD A",
    subject: "ENGLISH",
    language,
    title: `Matching ${stamp}`,
    instruction: MATCH_INSTRUCTION[language],
    rounds: [pairsOf(language, "cat", "dog", "fish")],
    ...overrides,
  };
}

// ===========================================================================
function checkTheRules() {
  section("Marking: a right match and a wrong match");
  // Each word card carries the number of the pair it belongs to.
  check(markMatch(0, 0), "the cat joined to the word \"cat\" (pair 1 to pair 1) is RIGHT");
  check(!markMatch(0, 1) && !markMatch(2, 0), "the cat joined to \"dog\", or the fish to \"cat\", is WRONG");

  section("Stars, the same rule as the other games");
  check(starsFor([true, true, true, true]) === 4, "four rounds with no wrong match: 4 stars");
  check(starsFor([false, true, true, true]) === 3, "a wrong match in one round: 3 stars");
  check(starsFor([false, false, false, false]) === 1, "wrong matches in every round: still 1 star for finishing");

  section("The words are mixed, and never beside their own picture");
  let badOrders = 0;
  for (let i = 0; i < 2000; i++) {
    const order = mixedWordOrder(PAIRS_PER_ROUND);
    const isAllOfThem = [...order].sort().join(",") === "0,1,2";
    if (!isAllOfThem || order.some((pair, position) => pair === position)) badOrders++;
  }
  check(badOrders === 0, "2000 mixed orders: every word is there once, and none sits beside its own picture", `${badOrders} bad`);
  const edges = [mixedWordOrder(3, () => 0), mixedWordOrder(3, () => 0.9999)].map((o) => o.join(","));
  check(edges[0] !== edges[1] && edges.every((o) => o !== "0,1,2"), "both mixes of three can come up", edges.join(" and "));

  section("The built-in set, \"Match with Leo 1\"");
  const set = must(MATCH_SET, "the built-in matching set");
  check(set.id === "match-with-leo-1" && set.title.en === "Match with Leo 1" && set.title.pt === "Liga com o Leo 1",
    "it is there, in both languages");
  const problems = problemsWithSet(set);
  check(problems.length === 0, "it is playable and right in both languages", problems.join("; "));
  check(set.rounds.length === 4 && maxStars(set) === 4 && isPossibleStars(set, 4) && !isPossibleStars(set, 5),
    "four rounds, so up to four stars");
  check(set.rounds.every((r) => r.pairs.length === PAIRS_PER_ROUND), "three pairs in every round");
  const cat = set.rounds[0].pairs[0];
  check(cat.picture === "cat" && cat.word.en === "cat" && cat.word.pt === "gato", "the cat's word is \"cat\" / \"gato\"");

  // The checker must catch a broken set, or the pass above means nothing.
  const broken: MatchSet = JSON.parse(JSON.stringify(set));
  broken.rounds[0].pairs[1].word.en = "cat";             // two "cat" cards
  broken.rounds[1].pairs.pop();                           // two pairs
  broken.rounds[2].pairs[0].word.pt = broken.rounds[2].pairs[0].word.en; // English left in
  const found = problemsWithSet(broken);
  check(found.some((p) => p.includes("same en word twice")), "two pictures with the same word are caught", found.join("; "));
  check(found.some((p) => p.includes("2 pairs")), "a round without three pairs is caught");
  check(found.some((p) => p.includes("Portuguese word is the English one")), "an English word left in Portuguese is caught");

  section("A teacher's matching activity: the checker");
  const good = checkStudioActivity({ ...matchForm(), createdById: 99999, extra: "x" });
  check(good.ok && good.details.kind === "match", "a complete matching activity passes", JSON.stringify(!good.ok && good.problems));
  check(good.ok && !("createdById" in good.details) && !("extra" in good.details), "anything the form did not ask for is dropped");
  const spaced = checkStudioActivity(matchForm({ rounds: [{ pairs: [
    { picture: "cat", word: "  kitten " }, { picture: "dog", word: "dog" }, { picture: "fish", word: "fish" },
  ] }] }));
  check(spaced.ok && spaced.details.kind === "match" && spaced.details.rounds[0].pairs[0].word === "kitten",
    "a word the teacher changed is kept, with its spaces trimmed");

  const cat0 = suggestedMatchPair("cat", "en");
  const dog0 = suggestedMatchPair("dog", "en");
  const fish0 = suggestedMatchPair("fish", "en");
  const withPairs = (...pairs: unknown[]) => ({ rounds: [{ pairs }] }) as any;
  const mistakes: [string, any, string][] = [
    ["a kind that does not exist", { kind: "dance" }, "chooseKind"],
    ["no rounds", { rounds: [] }, "noRounds"],
    ["more than four rounds", { rounds: Array.from({ length: MAX_STUDIO_ROUNDS + 1 }, () => pairsOf("en", "cat", "dog", "fish")) }, "tooManyRounds"],
    ["a picture not in the library", withPairs({ picture: "lion", word: "lion" }, dog0, fish0), "noPicture"],
    ["a pair with no picture yet", withPairs({}, dog0, fish0), "noPicture"],
    ["only two pairs", withPairs(cat0, dog0), "wrongNumberOfPairs"],
    ["four pairs", withPairs(cat0, dog0, fish0, suggestedMatchPair("sun", "en")), "wrongNumberOfPairs"],
    ["the same picture twice", withPairs(cat0, { picture: "cat", word: "kitten" }, fish0), "samePictureTwice"],
    ["two words the same (\"Cat\" and \"cat\")", withPairs(cat0, { picture: "dog", word: "Cat" }, fish0), "sameWordTwice"],
    ["a picture with no word", withPairs(cat0, { picture: "dog", word: "  " }, fish0), "noWord"],
    ["a word too long", withPairs(cat0, { picture: "dog", word: "d".repeat(31) }, fish0), "wordTooLong"],
  ];
  for (const [what, change, code] of mistakes) {
    const result = checkStudioActivity({ ...matchForm(), ...change });
    check(!result.ok && result.problems.some((p) => p.code === code), `${what} is caught (${code})`,
      JSON.stringify(!result.ok && result.problems));
    check(typeof (en.kidsStudio.problems as Record<string, string>)[code] === "string", `the form has words for "${code}"`);
  }
  const where = checkStudioActivity({ ...matchForm(), rounds: [pairsOf("en", "cat", "dog", "fish"), withPairs(cat0, { picture: "dog", word: "" }, fish0).rounds[0]] });
  check(!where.ok && where.problems.some((p) => p.round === 2 && p.card === 2 && p.code === "noWord"),
    "a problem says which round and which picture", JSON.stringify(!where.ok && where.problems));

  const portuguese = suggestedMatchPair("dog", "pt");
  check(portuguese.word === "cão", "in Portuguese, picking the dog fills in \"cão\"");

  const asSet = studioActivityToSet(9, good.ok ? good.details : matchForm());
  check(asSet.kind === "match" && asSet.id === "teacher-9" && asSet.language === "en"
    && asSet.rounds[0].pairs[1].word.en === "dog" && maxStars(asSet) === 1,
    "a saved matching activity plays as a matching set in its own language, a star a round");
}

// ===========================================================================
async function main() {
  console.log(`\nOn Point Kids: Match the pairs (run ${stamp})\n`);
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
      studentId: `MATCH-${name.toUpperCase()}-${stamp}`, fullName: `${name} Match${stamp}`, gender: "Female", form,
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
  const STAFF_PASSWORD = `match-${stamp}`;
  async function makeTeacher(name: string, classes: string[], admin = false) {
    const email = `match-${name.toLowerCase()}-${stamp}@example.com`;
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
  section("Zanele makes a matching activity for her own class");

  const made = await zanele.session.post(STUDIO, matchForm());
  const activity = made.body?.activity;
  check(made.status === 200 && !!activity?.id, "Zanele saves a matching activity for ECD A", JSON.stringify(made.body));
  if (!activity?.id) {
    check(false, "the activity was created", "everything below needs it, so it is SKIPPED, not passing");
    return;
  }
  check(activity.kind === "match" && activity.rounds?.[0]?.pairs?.map((p: any) => `${p.picture}:${p.word}`).join(",") === "cat:cat,dog:dog,fish:fish",
    "it is stored as a matching activity: cat, dog and fish with their words", JSON.stringify(activity.rounds?.[0]));
  check(activity.createdById === zanele.id, "its author is Zanele, from her sign-in");
  const setId = studioSetId(activity.id);

  // =========================================================================
  section("The class wall, for matching activities");

  const notHers = await zanele.session.post(STUDIO, matchForm({ form: "ECD B", title: `Not hers ${stamp}` }));
  check(notHers.status === 403 && notHers.body?.code === "kidsActivityNotYourClass",
    "Zanele is REFUSED a matching activity for ECD B, which is not her class", `${notHers.status} ${notHers.body?.code}`);
  check((await db.select().from(kidsActivities).where(eq(kidsActivities.createdById, zanele.id))).every((r) => r.form === "ECD A"),
    "and nothing for ECD B was written");
  const musaTry = await musa.session.post(STUDIO, matchForm());
  check(musaTry.status === 403, "Musa (Form 1 only) cannot make one at all", String(musaTry.status));
  const moved = await zanele.session.put(`${STUDIO}/${activity.id}`, matchForm({ form: "ECD B" }));
  check(moved.status === 403 && (await storage.getKidsActivity(activity.id))?.form === "ECD A",
    "Zanele cannot move it into ECD B; it stays in ECD A", String(moved.status));
  const tEdit = await tafara.session.put(`${STUDIO}/${activity.id}`, matchForm({ form: "Stage 1", title: "Taken" }));
  const tRemove = await tafara.session.delete(`${STUDIO}/${activity.id}`);
  check(tEdit.status === 404 && tRemove.status === 404,
    "Tafara (Stage 1) changing or removing it is answered 404, as if it did not exist", `${tEdit.status} ${tRemove.status}`);
  const afterTafara = await storage.getKidsActivity(activity.id);
  check(afterTafara?.title === `Matching ${stamp}` && afterTafara?.kind === "match", "it reads back unchanged");
  const sneaky = checkStudioActivity(matchForm({ title: "Sneaky" }));
  const sneakyUpdate = sneaky.ok ? await storage.updateKidsActivity(activity.id, sneaky.details, ["ECD B"]) : "x";
  check(sneakyUpdate === undefined && (await storage.getKidsActivity(activity.id))?.title === `Matching ${stamp}`,
    "the database's own update refuses another class's list");
  const twoCats = await zanele.session.put(`${STUDIO}/${activity.id}`,
    matchForm({ rounds: [{ pairs: [suggestedMatchPair("cat", "en"), { picture: "cat", word: "kitten" }, suggestedMatchPair("fish", "en")] }] }));
  check(twoCats.status === 400 && twoCats.body?.problems?.some((p: any) => p.code === "samePictureTwice"),
    "the server refuses the same picture twice, saying why", JSON.stringify(twoCats.body?.problems));

  const forKofi = await rudo.session.post(STUDIO, matchForm({ form: "ECD B", language: "pt", title: `Ligar ${stamp}`,
    rounds: [pairsOf("pt", "sun", "moon", "star")] }));
  check(forKofi.status === 200 && forKofi.body?.activity?.kind === "match", "administrator Rudo makes a Portuguese one for ECD B",
    JSON.stringify(forKofi.body?.code));
  const kofiSetId = studioSetId(forKofi.body?.activity?.id ?? 0);
  const zEdit = await zanele.session.put(`${STUDIO}/${activity.id}`, matchForm({ title: `Matching changed ${stamp}` }));
  check(zEdit.status === 200 && zEdit.body?.activity?.title === `Matching changed ${stamp}`, "Zanele changes hers");

  // =========================================================================
  section("Only the right class's children are sent it");

  const amaraSets: any[] = (await amaraHttp.get("/api/kids/activities")).body?.activities ?? [];
  const amaraCopy = amaraSets.find((s) => s.id === setId);
  check(amaraCopy?.kind === "match" && amaraCopy?.rounds?.[0]?.pairs?.[1]?.word?.en === "dog",
    "Amara (ECD A) is sent it as a matching game", JSON.stringify(amaraCopy?.rounds?.[0]));
  check(!amaraSets.some((s) => s.id === kofiSetId), "she is not sent ECD B's");
  const kofiSets: any[] = (await kofiHttp.get("/api/kids/activities")).body?.activities ?? [];
  check(kofiSets.some((s) => s.id === kofiSetId && s.language === "pt" && s.rounds?.[0]?.pairs?.[0]?.word?.pt === "sol")
    && !kofiSets.some((s) => s.id === setId),
    "Kofi (ECD B) gets his class's, in Portuguese (\"sol\"), and not ECD A's");
  check((await kofiHttp.get(`/api/kids/activities/${setId}`)).status === 404, "Kofi asking for ECD A's by its id is 404");

  const finish = (sid: string, stars: unknown) => ({ setId: sid, stars, clientFinishId: `match-${stamp}-${Math.random().toString(36).slice(2, 10)}` });
  const starred = await amaraHttp.post("/api/kids/stars", finish(setId, 1));
  check(starred.status === 200 && starred.body?.bySet?.[setId] === 1, "Amara earns 1 star on it (one round)", JSON.stringify(starred.body));
  const tooMany = await amaraHttp.post("/api/kids/stars", finish(setId, 2));
  check(tooMany.status === 400 && tooMany.body?.code === "kidsImpossibleStars", "2 stars on a one-round activity is refused");
  const kofiStars = await kofiHttp.post("/api/kids/stars", finish(setId, 1));
  check(kofiStars.status === 400, "Kofi cannot save stars on ECD A's", String(kofiStars.status));

  // =========================================================================
  section("A stored activity of a kind the server does not know is never sent");

  const [unknown] = await db.insert(kidsActivities).values({
    form: "ECD A", subject: "ENGLISH", language: "en", kind: "dance",
    title: `Unknown ${stamp}`, instruction: "Dance.",
    rounds: [pairsOf("en", "cat", "dog", "fish")],
    createdById: zanele.id, createdAt: new Date(), updatedAt: new Date(),
  }).returning();
  check(unknown?.kind === "dance", "a row with the kind \"dance\" is in Amara's class");
  const listWithUnknown: any[] = (await amaraHttp.get("/api/kids/activities")).body?.activities ?? [];
  check(listWithUnknown.length > 0 && listWithUnknown.some((s) => s.id === setId) && !listWithUnknown.some((s) => s.id === studioSetId(unknown.id)),
    "Amara's list still comes, with it left out rather than played as the wrong game", `${listWithUnknown.length} sent`);
  check((await amaraHttp.get(`/api/kids/activities/${studioSetId(unknown.id)}`)).status === 404, "and asking for it by its id is 404");

  const removed = await zanele.session.delete(`${STUDIO}/${activity.id}`);
  check(removed.status === 200 && !(await storage.getKidsActivity(activity.id)), "Zanele removes her matching activity");
  const kept = await amaraHttp.get("/api/kids/stars");
  check(kept.body?.bySet?.[setId] === 1, "and Amara keeps the star she earned on it");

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
// fail with "database is locked" (see check-kids-studio).

/** Has the teacher's list got an activity with this title? Then its save is finished. */
async function listShowsTitle(page: Page, title: string): Promise<boolean> {
  return page.evaluate<boolean>(`return [...document.querySelectorAll('[data-testid^="text-studio-title-"]')].some((e) => e.innerText === ${JSON.stringify(title)})`);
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

const joinedCount = (page: Page) =>
  page.evaluate<number>(`return document.querySelectorAll('[data-testid^="kids-match-"][data-joined="true"]').length`);

/** Wait for a wrong match's wobble to end: the cards have come apart. */
async function apart(page: Page) {
  await page.waitFor(`return !document.querySelector('[data-wobbling="true"]')`, "the wrong pair to come apart");
}

/** Join every pair of the round on screen, right first time, picture then word. */
async function joinAll(page: Page, pairs: number) {
  for (let i = 0; i < pairs; i++) {
    await page.click(`kids-match-picture-${i}`);
    await page.click(`kids-match-word-${i}`);
  }
}

async function inTheBrowser(people: { zanele: { email: string }; amara: { fullName: string } }) {
  const set = must(MATCH_SET, "the built-in matching set");
  const childBrowser = await Browser.launch();
  onCleanup("the child's browser", () => childBrowser.close());
  const child = await childBrowser.newPage();
  await child.beforeEveryPage(FAKE_SPEECH);

  section("In a browser: Amara plays \"Match with Leo 1\"");
  await child.goto(`${BASE}/student/login`);
  await child.fill("input-fullname", people.amara.fullName);
  await child.fill("input-password", CHILD_PASSWORD);
  await child.click("button-login");
  check(await waitUntil(async () => (await child.url()) === "/kids", 20000), "Amara signs in to On Point Kids", await child.url());
  await child.click("kids-nav-lessons");
  await child.click(`kids-set-${set.id}`);
  await child.waitForTestId("kids-match-words");

  const r0 = set.rounds[0];
  const shownPictures = await child.evaluate<string[]>(`return [...document.querySelectorAll('[data-testid^="kids-match-picture-"]')].map((e) => e.dataset.picture)`);
  check(shownPictures.join(",") === r0.pairs.map((p) => p.picture).join(","), "round 1 shows the cat, the dog and the fish", shownPictures.join(","));
  const order = (await attr(child, "kids-match-words", "data-order")).split(",").map(Number);
  check(order.length === 3 && order.every((pair, position) => pair !== position), "the words are mixed: none beside its own picture", order.join(","));
  check(await attr(child, "kids-progress", "data-round") === "1" && await attr(child, "kids-progress", "data-rounds") === "4",
    "with the same progress bar: 1 of 4");
  await child.click("kids-listen");
  check((await lastSpoken(child))?.text === set.instruction.en, "Listen says the instruction", JSON.stringify(await lastSpoken(child)));

  // A word first: it is said aloud, for a child who cannot read it yet.
  await child.click("kids-match-word-1");
  const said = await lastSpoken(child);
  check(said?.text === "dog" && said.lang.startsWith("en"), "tapping the word \"dog\" says \"dog\"", JSON.stringify(said));
  check(await attr(child, "kids-match-word-1", "data-chosen") === "true", "and it is chosen, waiting for its picture");

  // ... then the WRONG picture: the cat.
  await child.click("kids-match-picture-0");
  check(await attr(child, "kids-match-picture-0", "data-joined") === "false" && await attr(child, "kids-match-word-1", "data-joined") === "false",
    "the cat and \"dog\": a WRONG match is not joined");
  check(await child.exists("kids-try-again") && await attr(child, "kids-leo", "data-mood") === "thinking",
    "a gentle \"Try again!\", and Leo is thinking");
  check((await lastSpoken(child))?.text === "Try again!", "and says so");
  await apart(child);
  check(await joinedCount(child) === 0 && await attr(child, "kids-match-word-1", "data-chosen") === "false",
    "the two cards come apart: nothing is joined or chosen");
  check(!(await child.exists("kids-next")), "there is no Next");

  // Now RIGHT: the cat and "cat".
  await child.click("kids-match-picture-0");
  check(await attr(child, "kids-match-picture-0", "data-chosen") === "true", "tapping the cat chooses it");
  await child.click("kids-match-word-0");
  check(await attr(child, "kids-match-picture-0", "data-joined") === "true" && await attr(child, "kids-match-word-0", "data-joined") === "true",
    "the cat and \"cat\": a RIGHT match stays joined");
  check(await attr(child, "kids-leo", "data-mood") === "cheer" && !(await child.exists("kids-try-again")), "Leo cheers, and the try again goes");
  check(!(await child.exists("kids-next")), "still no Next with two pictures left");
  await child.click("kids-match-picture-0");
  check(await attr(child, "kids-match-picture-0", "data-chosen") === "false", "a joined picture cannot be chosen again");
  await child.click("kids-match-picture-1");
  await child.click("kids-match-word-1");
  await child.click("kids-match-picture-2");
  await child.click("kids-match-word-2");
  check(await joinedCount(child) === 6 && await child.exists("kids-next"), "all three joined: Next appears");
  check((await lastSpoken(child))?.text === "Well done!", "and Leo says \"Well done!\"");
  await child.click("kids-next");

  // Rounds 2 to 4 with no wrong match: 3 stars (round 1 had one).
  for (let r = 1; r < set.rounds.length; r++) {
    await child.waitFor(`return document.querySelector('[data-testid="kids-progress"]')?.dataset.round === "${r + 1}"`, `round ${r + 1}`);
    await joinAll(child, set.rounds[r].pairs.length);
    await child.click("kids-next");
  }
  await child.waitForTestId("kids-finished");
  check(await attr(child, "kids-finished", "data-stars") === "3", "one wrong match in the game: she finishes with 3 stars",
    await attr(child, "kids-finished", "data-stars"));
  await child.click("kids-back-to-lessons");
  check(await waitUntil(async () => (await attr(child, `kids-set-stars-${set.id}`, "data-stars")) === "3", 10000),
    "her 3 stars are saved", await attr(child, `kids-set-stars-${set.id}`, "data-stars"));
  await child.reload();
  check(await waitUntil(async () => (await attr(child, `kids-set-stars-${set.id}`, "data-stars")) === "3", 10000),
    "and are still there after a reload");

  section("In a browser: the same game in Portuguese");
  await child.evaluate(`localStorage.setItem("onpoint-language", "pt")`);
  await child.goto(`${BASE}/kids/play/${set.id}`);
  await child.waitForTestId("kids-match-words");
  check(await attr(child, "kids-match-word-0", "data-word") === "gato" && await attr(child, "kids-match-word-1", "data-word") === "cão",
    "the words are \"gato\" and \"cão\"");
  await child.click("kids-match-word-0");
  const saidPt = await lastSpoken(child);
  check(saidPt?.text === "gato" && saidPt.lang.startsWith("pt"), "and \"gato\" is said in Portuguese", JSON.stringify(saidPt));
  await child.click("kids-match-picture-1");
  check(await child.exists("kids-try-again"), "a wrong match in Portuguese is a gentle try again too");
  await child.evaluate(`localStorage.setItem("onpoint-language", "en")`);

  section("In a browser: Zanele makes a matching activity in the studio");
  const teacherBrowser = await Browser.launch();
  onCleanup("the teacher's browser", () => teacherBrowser.close());
  const page = await teacherBrowser.newPage();
  await page.beforeEveryPage(FAKE_SPEECH);
  await page.goto(`${BASE}/teacher/login`);
  await page.fill("input-email", people.zanele.email);
  await page.fill("input-password", `match-${stamp}`);
  await page.click("button-login");
  check(await waitUntil(async () => (await page.url()) === "/teacher/dashboard", 20000), "Zanele signs in", await page.url());
  await page.goto(`${BASE}/teacher/kids-activities`);
  await page.waitForTestId("studio-form");
  await page.click("button-studio-kind-match");
  check(await waitUntil(() => page.exists("studio-match-slot-0-2"), 5000), "choosing Match the pairs shows a round of three empty pictures");
  check(!(await page.exists("input-studio-instruction")), "with no instruction box");
  await choose(page, "select-studio-class", "ECD A");
  await choose(page, "select-studio-subject", "ENGLISH");
  const title = `Pets ${stamp}`;
  await page.fill("input-studio-title", title);
  await page.click("studio-match-slot-0-0");
  await page.click("studio-picture-cat");
  check(await page.evaluate<string>(`return document.querySelector('[data-testid="input-studio-match-word-0-0"]')?.value`) === "cat",
    "picking the cat fills in \"cat\"");
  // The same picture twice is caught.
  await page.click("studio-match-slot-0-1");
  await page.click("studio-picture-cat");
  await page.click("studio-match-slot-0-2");
  await page.click("studio-picture-sun");
  await page.click("button-studio-save");
  check(await waitUntil(() => page.exists("studio-problem-samePictureTwice"), 5000), "the same picture twice is caught before saving");
  await page.click("studio-match-slot-0-1");
  await page.click("studio-picture-dog");
  await page.fill("input-studio-match-word-0-2", "sunshine");

  await page.click("button-studio-preview");
  await page.waitForTestId("kids-match-words");
  check(await attr(page, "kids-match-word-2", "data-word") === "sunshine", "the preview is the children's own screen, with her word");
  await page.click("kids-match-picture-0");
  await page.click("kids-match-word-2");
  check(await page.exists("kids-try-again"), "a wrong match is a try again in the preview too");
  await apart(page);
  await joinAll(page, 3);
  await page.click("kids-next");
  await page.waitForTestId("studio-preview-finished");
  check(await attr(page, "studio-preview-finished", "data-stars") === "1", "and it ends with 1 star");
  check((await db.select().from(kidsActivities).where(eq(kidsActivities.title, title))).length === 0, "the preview saved nothing");
  await page.click("button-studio-close-preview");
  await page.click("button-studio-save");
  check(await waitUntil(() => listShowsTitle(page, title), 10000), "Save puts it in her list");
  const [row] = await db.select().from(kidsActivities).where(eq(kidsActivities.title, title));
  if (!row) {
    check(false, "the saved activity was found", "the rest needs it, so it is SKIPPED, not passing");
    return;
  }
  const savedPairs = (row.rounds[0] as { pairs: { picture: string; word: string }[] }).pairs;
  check(row.kind === "match" && row.form === "ECD A" && savedPairs.map((p) => `${p.picture}:${p.word}`).join(",") === "cat:cat,dog:dog,sun:sunshine",
    "as a matching activity for ECD A: cat, dog and sun, with \"sunshine\"", JSON.stringify(row.rounds));
  check((await page.textOf(`studio-activity-${row.id}`)).includes(en.kidsStudio.kinds.match), "her list shows it as Match the pairs");

  section("In a browser: Amara plays it, then it changes and goes");
  const teacherSet = studioSetId(row.id);
  await child.goto(`${BASE}/kids/lessons`);
  check(await waitUntil(() => child.exists(`kids-set-${teacherSet}`), 10000), "Zanele's matching activity is on Amara's My lessons");
  await child.click(`kids-set-${teacherSet}`);
  await child.waitForTestId("kids-match-words");
  check(await attr(child, "kids-match-word-2", "data-word") === "sunshine", "she sees Zanele's words");
  await joinAll(child, 3);
  await child.click("kids-next");
  await child.waitForTestId("kids-finished");
  check(await attr(child, "kids-finished", "data-stars") === "1", "and earns a star");

  await page.click(`button-studio-edit-${row.id}`);
  check(await waitUntil(() => page.exists("studio-match-pair-0-2"), 5000), "Edit opens it as a matching activity");
  await page.fill("input-studio-match-word-0-2", "sun");
  await page.click("button-studio-save");
  check(await waitUntil(async () => !(await page.exists("button-studio-stop-editing")), 10000), "Zanele saves the change");
  check(((await storage.getKidsActivity(row.id))?.rounds[0] as { pairs: { word: string }[] } | undefined)?.pairs[2].word === "sun",
    "the word is now \"sun\"");
  await child.goto(`${BASE}/kids/play/${teacherSet}`);
  check(await waitUntil(async () => (await attr(child, "kids-match-word-2", "data-word")) === "sun", 10000), "and Amara sees \"sun\"");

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
