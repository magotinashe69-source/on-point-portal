// npm run check:kids-trace — Trace the letter, the fourth Kids game.
//
// One big letter or number with a start dot and a faint guide; the child
// follows it with a finger or the mouse. Three parts:
//
//   1. The rules on their own, no server. checkTrace() is given made-up
//      lines: a good trace of EVERY one of the 36 shapes (wobbly, shifted,
//      lifted between strokes) must pass; a random scribble, colouring in the
//      whole box, half a shape, the wrong letter, a dot and nothing at all
//      must not. Also the instructions, the stars, the built-in set, the
//      shapes themselves and the studio's checks.
//   2. A live server (npm run dev), over HTTP, with made-up people:
//        teachers Zanele (ECD A), Tafara (Stage 1), Musa (Form 1, no Kids class)
//        and administrator Rudo; pupils Amara (ECD A) and Kofi (ECD B).
//      The same class wall as the studio, for this kind.
//   3. A real browser, drawing through Chrome's own input — the MOUSE, and a
//      FINGER (touch): Amara traces "Trace with Leo 1" (keep going, a
//      scribble wiped with try again, good traces, the stars), and in
//      Portuguese; Zanele makes a tracing activity in the studio, previews
//      it by drawing, saves it; Amara traces it; Zanele changes and removes it.
//
// Everything it makes is removed at the end, even if it falls over.

import { eq, inArray } from "drizzle-orm";
import { en } from "../client/src/lib/i18n/en";
import {
  KIDS_SETS, MAX_STUDIO_ROUNDS, TRACE_CHARACTERS, TRACE_INSTRUCTION,
  checkStudioActivity, checkTrace, isPossibleStars, maxStars, problemsWithSet, starsFor,
  studioActivityToSet, studioSetId, traceInstruction, traceShape,
  type StudioActivityDetails, type TraceCharacter, type TraceSet, type TraceStroke,
} from "../shared/kids-activities";
import { pointsAlong, type TracePoint } from "../shared/kids-trace-shapes";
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
const TRACE_SET = KIDS_SETS.find((s): s is TraceSet => s.kind === "trace");

type TraceDetails = Extract<StudioActivityDetails, { kind: "trace" }>;

/** A complete, correct tracing activity: "a", then "7". */
function traceForm(overrides: Partial<TraceDetails> = {}): TraceDetails {
  const language = overrides.language ?? "en";
  return {
    kind: "trace",
    form: "ECD A",
    subject: "ENGLISH",
    language,
    title: `Tracing ${stamp}`,
    instruction: TRACE_INSTRUCTION[language],
    rounds: [{ character: "a" }, { character: "7" }],
    ...overrides,
  };
}

// --- Made-up lines, as a child might draw them ---

/** A pretend random number, the same every run, so a failure can be repeated. */
function seeded(seed: number) {
  let s = seed;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

/** A good trace: along every stroke, wobbling gently by `wobble`, shifted by `shift`, the finger lifted between strokes. */
function goodTrace(character: TraceCharacter, wobble = 3, shift: TracePoint = [0, 0]): TraceStroke[] {
  return traceShape(character).map((stroke) =>
    pointsAlong([stroke], 2).map(([x, y], i) => [x + shift[0] + wobble * Math.sin(i / 5), y + shift[1] + wobble * Math.cos(i / 7)] as TracePoint));
}

/** A scribble: 60 random points anywhere in the box, joined up. */
function scribble(seed: number): TraceStroke[] {
  const random = seeded(seed);
  return [Array.from({ length: 60 }, () => [5 + random() * 90, 5 + random() * 90] as TracePoint)];
}

/** Colouring in the whole box, back and forth: it covers any shape by luck. */
function colouringIn(): TraceStroke[] {
  return [Array.from({ length: 13 }, (_, i) => {
    const y = 5 + i * 7.5;
    return (i % 2 ? [[95, y], [5, y]] : [[5, y], [95, y]]) as TracePoint[];
  }).flat()];
}

/** The first half of the shape only, as one line. */
function halfTrace(character: TraceCharacter): TraceStroke[] {
  const points = pointsAlong(traceShape(character), 2);
  return [points.slice(0, Math.floor(points.length / 2))];
}

// ===========================================================================
function checkTheRules() {
  section("The shapes: all 36, inside the box, each with a start");
  check(TRACE_CHARACTERS.length === 36 && TRACE_CHARACTERS.join("") === "abcdefghijklmnopqrstuvwxyz0123456789",
    "a to z and 0 to 9, in lower case");
  const outside = TRACE_CHARACTERS.filter((c) => {
    const shape = traceShape(c);
    return shape.length === 0 || shape.some((s) => s.length === 0) || shape.flat().some(([x, y]) => x < 9 || x > 91 || y < 9 || y > 91);
  });
  check(outside.length === 0, "every shape has strokes, and stays inside the box with room to spare", outside.join(","));

  section("A GOOD trace passes, for every shape");
  const goodFails = TRACE_CHARACTERS.filter((c) => checkTrace(c, goodTrace(c)).verdict !== "done");
  check(goodFails.length === 0, "a wobbly trace along all 36 shapes, lifting between strokes, passes", goodFails.join(","));
  const shiftedFails = TRACE_CHARACTERS.filter((c) => checkTrace(c, goodTrace(c, 3, [6, 5])).verdict !== "done");
  check(shiftedFails.length === 0, "and so does one drawn 8 units to the side of the line: it is generous", shiftedFails.join(","));
  const backwards = traceShape("o").map((s) => [...s].reverse());
  check(checkTrace("o", backwards).verdict === "done", "the wrong way round still counts: direction does not matter");
  const a = goodTrace("a");
  check(checkTrace("a", [a[1], a[0]]).verdict === "done", "and the strokes in either order");

  section("A random SCRIBBLE does not pass");
  const scribblePasses = TRACE_CHARACTERS.filter((c, i) => checkTrace(c, scribble(i + 1)).verdict !== "tryAgain");
  check(scribblePasses.length === 0, "60 random points over the box are a scribble on all 36 shapes: try again", scribblePasses.join(","));
  const colouringPasses = TRACE_CHARACTERS.filter((c) => checkTrace(c, colouringIn()).verdict !== "tryAgain");
  check(colouringPasses.length === 0, "colouring in the whole box covers every shape by luck, and is still try again", colouringPasses.join(","));
  const r = checkTrace("o", colouringIn());
  check(r.covered === 1 && r.verdict === "tryAgain", "(it really did cover all of the \"o\")", JSON.stringify(r));

  section("Not enough is not wrong: keep going");
  const halfPasses = TRACE_CHARACTERS.filter((c) => checkTrace(c, halfTrace(c)).verdict !== "keepGoing");
  check(halfPasses.length === 0, "half of any shape is \"keep going\", not done and not try again", halfPasses.join(","));
  const d = goodTrace("d");
  check(checkTrace("d", [d[0]]).verdict === "keepGoing", "a \"d\" with its circle and no stem is not done: every part counts");
  check(checkTrace("a", []).verdict === "keepGoing" && checkTrace("a", [[[50, 50]]]).verdict === "keepGoing",
    "nothing at all, or a single tap, is neither done nor told off");

  section("The wrong letter does not pass");
  const lOverO = checkTrace("o", goodTrace("l"));
  check(lOverO.verdict !== "done", "an \"l\" drawn over the \"o\" is not an \"o\"", JSON.stringify(lOverO));
  check(checkTrace("o", goodTrace("x")).verdict !== "done", "an \"x\" drawn over the \"o\" is not an \"o\"");
  check(checkTrace("d", goodTrace("b")).verdict !== "done", "a \"b\" drawn over the \"d\" is not a \"d\": the bowl is on the wrong side");
  check(checkTrace("h", goodTrace("n")).verdict !== "done", "an \"n\" drawn over the \"h\" is not an \"h\"");
  // On purpose NOT checked: shapes whose outlines nearly match. Generous enough
  // for a small finger means a "c" traced round an "o", a "3" over an "8" or a
  // "0" around an "8" counts. They were followed roughly, which is the aim.
  check(checkTrace("t", goodTrace("l")).verdict !== "done", "an \"l\" drawn over the \"t\" is not a \"t\": it has no crossbar");

  section("Instructions, stars and the built-in set");
  check(traceInstruction("a", "en") === "Trace the letter a." && traceInstruction("3", "en") === "Trace the number 3.",
    "\"Trace the letter a.\" and \"Trace the number 3.\"");
  check(traceInstruction("a", "pt") === "Segue a letra a com o dedo." && traceInstruction("3", "pt") === "Segue o número 3 com o dedo.",
    "\"Segue a letra a com o dedo.\" and \"Segue o número 3 com o dedo.\"");
  check(starsFor([true, true, true, true]) === 4 && starsFor([true, false, true, true]) === 3 && starsFor([false, false, false, false]) === 1,
    "stars: 4 with no try again, 3 with one, never fewer than 1");
  const set = must(TRACE_SET, "the built-in tracing set");
  check(set.id === "trace-with-leo-1" && set.title.en === "Trace with Leo 1" && set.title.pt === "Segue com o Leo 1",
    "\"Trace with Leo 1\" is there, in both languages");
  check(set.rounds.map((round) => round.character).join(",") === "c,o,a,1", "it traces c, o, a and 1");
  const problems = problemsWithSet(set);
  check(problems.length === 0, "it is playable and right in both languages", problems.join("; "));
  check(maxStars(set) === 4 && isPossibleStars(set, 4) && !isPossibleStars(set, 5), "up to four stars");
  const broken: TraceSet = JSON.parse(JSON.stringify(set));
  (broken.rounds[0] as { character: string }).character = "?";
  broken.rounds[1].instruction.pt = "Trace the letter o.";
  const found = problemsWithSet(broken);
  check(found.some((p) => p.includes("no shape")) && found.some((p) => p.includes("pt instruction")),
    "a broken copy is caught: a character with no shape, and an English instruction in Portuguese", found.join("; "));

  section("A teacher's tracing activity: the checker");
  const good = checkStudioActivity({ ...traceForm(), createdById: 99999, extra: "x" });
  check(good.ok && good.details.kind === "trace", "a complete tracing activity passes", JSON.stringify(!good.ok && good.problems));
  check(good.ok && !("createdById" in good.details) && !("extra" in good.details), "anything the form did not ask for is dropped");
  const capital = checkStudioActivity(traceForm({ rounds: [{ character: " A " as TraceCharacter }] }));
  check(capital.ok && capital.details.kind === "trace" && capital.details.rounds[0].character === "a", "\" A \" is read as \"a\"");
  const mistakes: [string, any, string][] = [
    ["a kind that does not exist", { kind: "paint" }, "chooseKind"],
    ["no rounds", { rounds: [] }, "noRounds"],
    ["more than four rounds", { rounds: Array.from({ length: MAX_STUDIO_ROUNDS + 1 }, () => ({ character: "a" })) }, "tooManyRounds"],
    ["no letter chosen", { rounds: [{ character: "" }] }, "noCharacter"],
    ["two letters at once", { rounds: [{ character: "ab" }] }, "noCharacter"],
    ["a sign with no shape", { rounds: [{ character: "?" }] }, "noCharacter"],
  ];
  for (const [what, change, code] of mistakes) {
    const result = checkStudioActivity({ ...traceForm(), ...change });
    check(!result.ok && result.problems.some((p) => p.code === code), `${what} is caught (${code})`,
      JSON.stringify(!result.ok && result.problems));
    check(typeof (en.kidsStudio.problems as Record<string, string>)[code] === "string", `the form has words for "${code}"`);
  }
  const where = checkStudioActivity({ ...traceForm(), rounds: [{ character: "a" }, { character: "" }] });
  check(!where.ok && where.problems.some((p) => p.round === 2 && p.code === "noCharacter"), "a problem says which round");
  const asSet = studioActivityToSet(9, good.ok ? good.details : traceForm());
  check(asSet.kind === "trace" && asSet.id === "teacher-9" && asSet.language === "en"
    && asSet.rounds[1].instruction.en === "Trace the number 7." && maxStars(asSet) === 2,
    "a saved tracing activity plays in its own language, its instruction made from the letter");
}

// ===========================================================================
async function main() {
  console.log(`\nOn Point Kids: Trace the letter (run ${stamp})\n`);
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
      studentId: `TRACE-${name.toUpperCase()}-${stamp}`, fullName: `${name} Trace${stamp}`, gender: "Female", form,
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
  const STAFF_PASSWORD = `trace-${stamp}`;
  async function makeTeacher(name: string, classes: string[], admin = false) {
    const email = `trace-${name.toLowerCase()}-${stamp}@example.com`;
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
  section("Zanele makes a tracing activity for her own class");

  const made = await zanele.session.post(STUDIO, traceForm());
  const activity = made.body?.activity;
  check(made.status === 200 && !!activity?.id, "Zanele saves a tracing activity for ECD A", JSON.stringify(made.body));
  if (!activity?.id) {
    check(false, "the activity was created", "everything below needs it, so it is SKIPPED, not passing");
    return;
  }
  check(activity.kind === "trace" && activity.rounds?.map((r: any) => r.character).join(",") === "a,7",
    "it is stored as a tracing activity: \"a\" then \"7\"", JSON.stringify(activity.rounds));
  check(activity.createdById === zanele.id, "its author is Zanele, from her sign-in");
  const setId = studioSetId(activity.id);

  // =========================================================================
  section("The class wall, for tracing activities");

  const notHers = await zanele.session.post(STUDIO, traceForm({ form: "ECD B", title: `Not hers ${stamp}` }));
  check(notHers.status === 403 && notHers.body?.code === "kidsActivityNotYourClass",
    "Zanele is REFUSED a tracing activity for ECD B, which is not her class", `${notHers.status} ${notHers.body?.code}`);
  check((await db.select().from(kidsActivities).where(eq(kidsActivities.createdById, zanele.id))).every((r) => r.form === "ECD A"),
    "and nothing for ECD B was written");
  const musaTry = await musa.session.post(STUDIO, traceForm());
  check(musaTry.status === 403, "Musa (Form 1 only) cannot make one at all", String(musaTry.status));
  const moved = await zanele.session.put(`${STUDIO}/${activity.id}`, traceForm({ form: "ECD B" }));
  check(moved.status === 403 && (await storage.getKidsActivity(activity.id))?.form === "ECD A",
    "Zanele cannot move it into ECD B; it stays in ECD A", String(moved.status));
  const tEdit = await tafara.session.put(`${STUDIO}/${activity.id}`, traceForm({ form: "Stage 1", title: "Taken" }));
  const tRemove = await tafara.session.delete(`${STUDIO}/${activity.id}`);
  check(tEdit.status === 404 && tRemove.status === 404,
    "Tafara (Stage 1) changing or removing it is answered 404, as if it did not exist", `${tEdit.status} ${tRemove.status}`);
  const afterTafara = await storage.getKidsActivity(activity.id);
  check(afterTafara?.title === `Tracing ${stamp}` && afterTafara?.kind === "trace", "it reads back unchanged");
  const sneaky = checkStudioActivity(traceForm({ title: "Sneaky" }));
  const sneakyUpdate = sneaky.ok ? await storage.updateKidsActivity(activity.id, sneaky.details, ["ECD B"]) : "x";
  check(sneakyUpdate === undefined && (await storage.getKidsActivity(activity.id))?.title === `Tracing ${stamp}`,
    "the database's own update refuses another class's list");
  const noLetter = await zanele.session.put(`${STUDIO}/${activity.id}`, traceForm({ rounds: [{ character: "" as TraceCharacter }] }));
  check(noLetter.status === 400 && noLetter.body?.problems?.some((p: any) => p.code === "noCharacter"),
    "the server refuses a round with no letter, saying why", JSON.stringify(noLetter.body?.problems));

  const forKofi = await rudo.session.post(STUDIO, traceForm({ form: "ECD B", language: "pt", title: `Seguir ${stamp}`,
    rounds: [{ character: "3" }] }));
  check(forKofi.status === 200 && forKofi.body?.activity?.kind === "trace", "administrator Rudo makes a Portuguese one for ECD B",
    JSON.stringify(forKofi.body?.code));
  const kofiSetId = studioSetId(forKofi.body?.activity?.id ?? 0);
  const zEdit = await zanele.session.put(`${STUDIO}/${activity.id}`, traceForm({ title: `Tracing changed ${stamp}` }));
  check(zEdit.status === 200 && zEdit.body?.activity?.title === `Tracing changed ${stamp}`, "Zanele changes hers");

  // =========================================================================
  section("Only the right class's children are sent it");

  const amaraSets: any[] = (await amaraHttp.get("/api/kids/activities")).body?.activities ?? [];
  const amaraCopy = amaraSets.find((s) => s.id === setId);
  check(amaraCopy?.kind === "trace" && amaraCopy?.rounds?.[0]?.instruction?.en === "Trace the letter a.",
    "Amara (ECD A) is sent it as a tracing game", JSON.stringify(amaraCopy?.rounds?.[0]));
  check(!amaraSets.some((s) => s.id === kofiSetId), "she is not sent ECD B's");
  const kofiSets: any[] = (await kofiHttp.get("/api/kids/activities")).body?.activities ?? [];
  check(kofiSets.some((s) => s.id === kofiSetId && s.rounds?.[0]?.instruction?.pt === "Segue o número 3 com o dedo.")
    && !kofiSets.some((s) => s.id === setId),
    "Kofi (ECD B) gets his class's, in Portuguese, and not ECD A's");
  check((await kofiHttp.get(`/api/kids/activities/${setId}`)).status === 404, "Kofi asking for ECD A's by its id is 404");

  const finish = (sid: string, stars: unknown) => ({ setId: sid, stars, clientFinishId: `trace-${stamp}-${Math.random().toString(36).slice(2, 10)}` });
  const starred = await amaraHttp.post("/api/kids/stars", finish(setId, 2));
  check(starred.status === 200 && starred.body?.bySet?.[setId] === 2, "Amara earns 2 stars on it (two rounds)", JSON.stringify(starred.body));
  const tooMany = await amaraHttp.post("/api/kids/stars", finish(setId, 3));
  check(tooMany.status === 400 && tooMany.body?.code === "kidsImpossibleStars", "3 stars on a two-round activity is refused");
  const kofiStars = await kofiHttp.post("/api/kids/stars", finish(setId, 1));
  check(kofiStars.status === 400, "Kofi cannot save stars on ECD A's", String(kofiStars.status));

  const removed = await zanele.session.delete(`${STUDIO}/${activity.id}`);
  check(removed.status === 200 && !(await storage.getKidsActivity(activity.id)), "Zanele removes her tracing activity");
  check((await amaraHttp.get("/api/kids/stars")).body?.bySet?.[setId] === 2, "and Amara keeps the stars she earned on it");

  await inTheBrowser({ zanele, amara });
}

// ===========================================================================
// In a real browser, drawing through Chrome's own input.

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

/** Where the drawing is on the screen, so the 100 x 100 box can be turned into screen points. */
async function padOnScreen(page: Page) {
  await page.evaluate(`document.querySelector('[data-testid="kids-trace-pad"]').scrollIntoView({ block: "center" })`);
  await sleep(150);
  const box = await page.evaluate<{ left: number; top: number; width: number; height: number }>(`
    const r = document.querySelector('[data-testid="kids-trace-pad"]').getBoundingClientRect();
    return { left: r.left, top: r.top, width: r.width, height: r.height };`);
  return ([x, y]: TracePoint) => ({ x: box.left + (x / 100) * box.width, y: box.top + (y / 100) * box.height });
}

/** Draw with the MOUSE: press, move along, release, for each stroke. */
async function drawWithMouse(page: Page, strokes: TraceStroke[]) {
  const toScreen = await padOnScreen(page);
  for (const stroke of strokes) {
    const points = stroke.map(toScreen);
    await page.command("Input.dispatchMouseEvent", { type: "mousePressed", ...points[0], button: "left", buttons: 1, clickCount: 1 });
    for (const p of points.slice(1)) await page.command("Input.dispatchMouseEvent", { type: "mouseMoved", ...p, button: "left", buttons: 1 });
    await page.command("Input.dispatchMouseEvent", { type: "mouseReleased", ...points[points.length - 1], button: "left", buttons: 0, clickCount: 1 });
  }
  await sleep(150);
}

/** Draw with a FINGER: touch, slide along, lift, for each stroke. */
async function drawWithFinger(page: Page, strokes: TraceStroke[]) {
  const toScreen = await padOnScreen(page);
  for (const stroke of strokes) {
    const points = stroke.map(toScreen);
    await page.command("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [points[0]] });
    for (const p of points.slice(1)) await page.command("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [p] });
    await page.command("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  }
  await sleep(150);
}

const roundIs = (page: Page, n: number) =>
  page.waitFor(`return document.querySelector('[data-testid="kids-progress"]')?.dataset.round === "${n}"`, `round ${n}`);

async function inTheBrowser(people: { zanele: { email: string }; amara: { fullName: string } }) {
  const set = must(TRACE_SET, "the built-in tracing set");
  const childBrowser = await Browser.launch();
  onCleanup("the child's browser", () => childBrowser.close());
  const child = await childBrowser.newPage();
  await child.beforeEveryPage(FAKE_SPEECH);
  // A phone-sized screen that can be touched.
  await child.command("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await child.command("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 1 });

  section("In a browser: Amara traces \"Trace with Leo 1\"");
  await child.goto(`${BASE}/student/login`);
  await child.fill("input-fullname", people.amara.fullName);
  await child.fill("input-password", CHILD_PASSWORD);
  await child.click("button-login");
  check(await waitUntil(async () => (await child.url()) === "/kids", 20000), "Amara signs in to On Point Kids", await child.url());
  await child.click("kids-nav-lessons");
  await child.waitForTestId(`kids-set-${set.id}`);
  check((await child.textOf(`kids-set-letter-${set.id}`)).trim() === "c", "its tile shows its first letter, \"c\", big");
  await child.click(`kids-set-${set.id}`);
  await child.waitForTestId("kids-trace-pad");

  check(await attr(child, "kids-trace-pad", "data-character") === "c" && await child.exists("kids-trace-start"),
    "round 1 shows the \"c\" with its start dot");
  check((await child.textOf("kids-trace-instruction")) === "Trace the letter c.", "\"Trace the letter c.\" is written above it");
  await child.click("kids-listen");
  check((await lastSpoken(child))?.text === "Trace the letter c.", "and Listen says it", JSON.stringify(await lastSpoken(child)));
  check(await attr(child, "kids-progress", "data-rounds") === "4", "with the same progress bar: 1 of 4");

  // With the MOUSE: half the "c", then lift.
  await drawWithMouse(child, halfTrace("c"));
  check(await child.exists("kids-keep-going") && await attr(child, "kids-trace-pad", "data-state") === "drawing",
    "MOUSE: half the \"c\" is \"Keep going!\", not done");
  check((await lastSpoken(child))?.text === "Keep going!" && Number(await attr(child, "kids-trace-pad", "data-lines")) > 0,
    "said aloud, and the line stays to carry on from");
  await child.click("kids-trace-clear");
  check(await attr(child, "kids-trace-pad", "data-lines") === "0", "Start again wipes the line");
  await drawWithMouse(child, goodTrace("c"));
  check(await attr(child, "kids-trace-pad", "data-state") === "done", "MOUSE: a good trace of the \"c\" is DONE",
    `covered ${await attr(child, "kids-trace-pad", "data-covered")}%`);
  check(await attr(child, "kids-leo", "data-mood") === "cheer" && (await lastSpoken(child))?.text === "Well done!",
    "Leo cheers and says \"Well done!\"");
  await child.click("kids-next");

  // With a FINGER: a scribble on the "o", then a good trace.
  await roundIs(child, 2);
  check(await attr(child, "kids-trace-pad", "data-character") === "o", "round 2 is the \"o\"");
  await drawWithFinger(child, scribble(42));
  check(await child.exists("kids-try-again") && await attr(child, "kids-leo", "data-mood") === "thinking",
    "FINGER: a random scribble gets a gentle \"Try again!\", and Leo is thinking");
  check(await attr(child, "kids-trace-pad", "data-lines") === "0" && await attr(child, "kids-trace-pad", "data-state") === "drawing",
    "the scribble is wiped, ready to start again");
  check(!(await child.exists("kids-next")), "and there is no Next");
  await drawWithFinger(child, goodTrace("o"));
  check(await attr(child, "kids-trace-pad", "data-state") === "done", "FINGER: a good trace of the \"o\" is DONE",
    `covered ${await attr(child, "kids-trace-pad", "data-covered")}%`);
  await child.click("kids-next");

  await roundIs(child, 3);
  await drawWithFinger(child, goodTrace("a"));
  check(await attr(child, "kids-trace-pad", "data-state") === "done", "FINGER: the \"a\", in two strokes, is done");
  await child.click("kids-next");
  await roundIs(child, 4);
  await drawWithMouse(child, goodTrace("1"));
  check(await attr(child, "kids-trace-pad", "data-state") === "done", "MOUSE: the \"1\" is done");
  await child.click("kids-next");
  await child.waitForTestId("kids-finished");
  check(await attr(child, "kids-finished", "data-stars") === "3", "one try again in the game: she finishes with 3 stars",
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
  await child.waitForTestId("kids-trace-instruction");
  check((await child.textOf("kids-trace-instruction")) === "Segue a letra c com o dedo.", "it reads \"Segue a letra c com o dedo.\"");
  await child.click("kids-listen");
  const saidPt = await lastSpoken(child);
  check(saidPt?.text === "Segue a letra c com o dedo." && saidPt.lang.startsWith("pt"), "and is said in Portuguese", JSON.stringify(saidPt));
  await drawWithFinger(child, halfTrace("c"));
  check((await child.textOf("kids-keep-going")) === "Continua!", "\"Keep going\" is \"Continua!\"");
  await child.evaluate(`localStorage.setItem("onpoint-language", "en")`);

  section("In a browser: Zanele makes a tracing activity in the studio");
  const teacherBrowser = await Browser.launch();
  onCleanup("the teacher's browser", () => teacherBrowser.close());
  const page = await teacherBrowser.newPage();
  await page.beforeEveryPage(FAKE_SPEECH);
  await page.command("Emulation.setDeviceMetricsOverride", { width: 1100, height: 1300, deviceScaleFactor: 1, mobile: false });
  await page.goto(`${BASE}/teacher/login`);
  await page.fill("input-email", people.zanele.email);
  await page.fill("input-password", `trace-${stamp}`);
  await page.click("button-login");
  check(await waitUntil(async () => (await page.url()) === "/teacher/dashboard", 20000), "Zanele signs in", await page.url());
  await page.goto(`${BASE}/teacher/kids-activities`);
  await page.waitForTestId("studio-form");
  await page.click("button-studio-kind-trace");
  check(await waitUntil(() => page.exists("button-studio-trace-0-a"), 5000), "choosing Trace the letter shows a-z and 0-9 to tap");
  check(!(await page.exists("input-studio-instruction")), "with no instruction box: it is made from the letter");
  await choose(page, "select-studio-class", "ECD A");
  await choose(page, "select-studio-subject", "ENGLISH");
  const title = `Letters ${stamp}`;
  await page.fill("input-studio-title", title);
  await page.click("button-studio-trace-0-b");
  check((await page.textOf("text-studio-trace-instruction-0")).includes("Trace the letter b."), "tapping \"b\" shows what the children hear");
  check(await page.exists("studio-trace-preview-0"), "and a small picture of its shape");
  // A second round with no letter is caught.
  await page.click("button-studio-add-round");
  await page.click("button-studio-save");
  check(await waitUntil(() => page.exists("studio-problem-noCharacter"), 5000), "a round with no letter chosen is caught before saving");
  await page.click("button-studio-remove-round-1");

  await page.click("button-studio-preview");
  await page.waitForTestId("kids-trace-pad");
  check(await attr(page, "kids-trace-pad", "data-character") === "b", "the preview is the children's own screen, with the \"b\"");
  await drawWithMouse(page, goodTrace("b"));
  check(await attr(page, "kids-trace-pad", "data-state") === "done", "tracing it with the mouse in the preview works");
  await page.click("kids-next");
  await page.waitForTestId("studio-preview-finished");
  check(await attr(page, "studio-preview-finished", "data-stars") === "1", "and ends with 1 star");
  check((await db.select().from(kidsActivities).where(eq(kidsActivities.title, title))).length === 0, "the preview saved nothing");
  await page.click("button-studio-close-preview");
  await page.click("button-studio-save");
  check(await waitUntil(() => listShowsTitle(page, title), 10000), "Save puts it in her list");
  const [row] = await db.select().from(kidsActivities).where(eq(kidsActivities.title, title));
  if (!row) {
    check(false, "the saved activity was found", "the rest needs it, so it is SKIPPED, not passing");
    return;
  }
  check(row.kind === "trace" && row.form === "ECD A" && JSON.stringify(row.rounds) === JSON.stringify([{ character: "b" }]),
    "as a tracing activity for ECD A: the \"b\"", JSON.stringify(row.rounds));
  check((await page.textOf(`studio-activity-${row.id}`)).includes(en.kidsStudio.kinds.trace), "her list shows it as Trace the letter");

  section("In a browser: Amara traces it, then it changes and goes");
  const teacherSet = studioSetId(row.id);
  await child.goto(`${BASE}/kids/lessons`);
  check(await waitUntil(() => child.exists(`kids-set-${teacherSet}`), 10000), "Zanele's tracing activity is on Amara's My lessons");
  await child.click(`kids-set-${teacherSet}`);
  await child.waitForTestId("kids-trace-pad");
  check(await attr(child, "kids-trace-pad", "data-character") === "b", "she traces Zanele's \"b\"");
  await drawWithFinger(child, goodTrace("b"));
  await child.click("kids-next");
  await child.waitForTestId("kids-finished");
  check(await attr(child, "kids-finished", "data-stars") === "1", "and earns a star");

  await page.click(`button-studio-edit-${row.id}`);
  check(await waitUntil(async () => (await attr(page, "studio-trace-round-0", "data-character")) === "b", 5000),
    "Edit opens it as a tracing activity, with the \"b\"");
  await page.click("button-studio-trace-0-d");
  await page.click("button-studio-save");
  check(await waitUntil(async () => !(await page.exists("button-studio-stop-editing")), 10000), "Zanele saves the change");
  check(JSON.stringify((await storage.getKidsActivity(row.id))?.rounds) === JSON.stringify([{ character: "d" }]), "it is now the \"d\"");
  await child.goto(`${BASE}/kids/play/${teacherSet}`);
  check(await waitUntil(async () => (await attr(child, "kids-trace-pad", "data-character")) === "d", 10000), "and Amara sees the \"d\"");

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
