// Online lesson notes: a teacher attaches a notes link to a lesson, and a
// learner of that class opens it from the lesson card.
//
//   npm run check:lesson-notes   (start the server first: npm run dev)
//
// Two halves, like check:online-lessons. The first runs IN-PROCESS and needs
// no server: the column exists, and the link rule accepts exactly Google
// Drive, Google Docs and links ending in .pdf — and refuses the tricks. The
// second walks the real addresses over HTTP:
//
//   * nobody signed in can change notes;
//   * ANY teacher of the lesson's class can add, change and remove them — not
//     only the one who made the lesson — and a teacher of another class cannot;
//   * a bad link is refused with the clear message and changes nothing;
//   * a learner of the class sees the notes on the lesson card;
//   * a learner of ANOTHER class never sees the lesson or its notes;
//   * a cancelled lesson's notes cannot be changed.
//
// Every person and link here is made up. Everything it creates it removes at
// the end, even if it falls over part way (see script/cleanup.ts).

import { readFileSync } from "node:fs";
import path from "node:path";
import { inArray } from "drizzle-orm";
import { onCleanup, runCheck } from "./cleanup";
import { db, ensureSchema, onlineLessons, teachers } from "../server/db";
import { storage } from "../server/storage";
import { cleanNotesLink, schoolClock } from "../shared/online-lessons";

const BASE = "http://localhost:5000";

let passed = 0;
let failed = 0;
function check(ok: boolean, description: string, detail = "") {
  if (ok) { passed++; console.log(`  PASS  ${description}`); }
  else { failed++; console.log(`  FAIL  ${description}${detail ? ` — ${detail}` : ""}`); }
}
function section(title: string) { console.log(`\n${title}`); }

const stamp = Date.now().toString().slice(-6);

// Made-up links. None of these is a real file or meeting. Each carries the run
// stamp, so a check can search a reply for this run's links and nobody else's.
const DRIVE = `https://drive.google.com/file/d/FAKE-notes-${stamp}/view`;
const DOCS = `https://docs.google.com/document/d/FAKE-${stamp}/edit`;
const PDF = `https://example.org/notes/fractions-${stamp}.pdf`;
const FORM1_NOTES = `https://drive.google.com/file/d/FAKE-form1-${stamp}/view`;
const ZOOM = "https://zoom.us/j/1112223334";
const MEET = "https://meet.google.com/aaa-bbbb-ccc";

/** One browser's worth of cookies, over plain HTTP. */
class Session {
  cookie = "";
  async request(method: string, p: string, body?: unknown) {
    const res = await fetch(BASE + p, {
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
    const text = await res.text();
    let json: any = null;
    try { json = JSON.parse(text); } catch { /* not JSON */ }
    return { status: res.status, body: json, text };
  }
  get(p: string) { return this.request("GET", p); }
  post(p: string, b?: unknown) { return this.request("POST", p, b ?? {}); }
  put(p: string, b?: unknown) { return this.request("PUT", p, b ?? {}); }
}

/** 870 → "14:30". */
function hhmm(minutes: number): string {
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
}

async function main() {
  console.log(`\nOnline lesson notes (run ${stamp})\n`);
  await ensureSchema();

  // =======================================================================
  section("The column");
  // =======================================================================

  const rows = await db.select({ notesLink: onlineLessons.notesLink }).from(onlineLessons).limit(1);
  check(Array.isArray(rows), "online_lessons has a notes_link column after start-up");

  // =======================================================================
  section("Notes links that must be ACCEPTED");
  // =======================================================================

  const accepted: [string, string][] = [
    [DRIVE, "a Google Drive link"],
    [DOCS, "a Google Docs link"],
    [PDF, "a link ending in .pdf"],
    ["https://example.org/notes/FRACTIONS.PDF", "a .PDF in capitals"],
    ["https://example.org/notes/fractions.pdf?dl=1", "a .pdf link with something after the ?"],
    ["https://docs.google.com/presentation/d/FAKE-slides/edit", "Google Slides"],
    ["https://docs.google.com/spreadsheets/d/FAKE-sheet/edit", "Google Sheets"],
    ["https://docs.google.com/document/u/1/d/FAKE-doc/edit", "a Google Doc opened from a second account"],
    ["https://drive.google.com/drive/folders/FAKE-folder", "a Google Drive folder"],
    ["https://drive.google.com/open?id=FAKE-old", "an older Google Drive share link"],
  ];
  for (const [link, why] of accepted) {
    check(cleanNotesLink(link) !== null, `accepts ${why}: ${link}`);
  }
  check(cleanNotesLink(`  ${DRIVE}  `) === DRIVE, "trims spaces from the ends of a pasted link");

  // =======================================================================
  section("Notes links that must be REFUSED");
  // =======================================================================

  const refused: [unknown, string][] = [
    ["http://drive.google.com/file/d/x/view", "plain http, not https"],
    ["https://drive.google.com.evil.example/x", "drive.google.com is only the START of another site's name"],
    ["https://evil.example/drive.google.com/x", "drive.google.com only in the path of another site"],
    ["https://example.org/notes.pdf.exe", "ends in .exe, not .pdf"],
    ["https://example.org/view?file=notes.pdf", ".pdf only after the ?, not in the path"],
    ["https://example.org/notes#notes.pdf", ".pdf only after the #"],
    ["https://www.dropbox.com/s/abc/notes", "another file site, and not a PDF"],
    ["https://user:pw@drive.google.com/x", "a name and password inside the link"],
    ["https://drive.google.com@evil.example/x.pdf", "drive.google.com as a user name, really going elsewhere"],
    ["https://drive.google.com:8443/x", "an unusual port"],
    ["https://localhost/n.pdf", "a PDF on this machine"],
    ["https://localhost./n.pdf", "a PDF on this machine, with a dot after the name"],
    ["https://foo.localhost./x.pdf", "a PDF on a name inside this machine, with a dot after it"],
    ["https://drive.google.com./file/d/x/view", "Google Drive with a dot after the name"],
    ["https://docs.google.com/url?q=https://evil.example/login", "Google's 'go to another website' address"],
    ["https://drive.google.com/url?q=https://evil.example/", "the same, on Google Drive"],
    ["https://docs.google.com/forms/d/FAKE/viewform", "a Google Form, which can ask for details"],
    ["https://docs.google.com/document/../url?q=https://evil.example/", "a /../ that really leads to /url"],
    ["https://drive.google.com/openx", "a path that only STARTS like /open"],
    ["https://drive.google.com/file/..%2F..%2Furl?q=https://evil.example", "an encoded ../ hidden inside a Drive file path"],
    ["https://docs.google.com/document/..%2furl?q=https://evil.example", "the same in small letters, on Docs"],
    ["https://drive.google.com/file/%2E%2E/x", "encoded dots in a Drive path"],
    ["https://docs.google.com/document/d/x%5C..%5Curl", "encoded backslashes in a Docs path"],
    ["https://docs.google.com/", "Google Docs with no document at all"],
    ["https://127.0.0.1/n.pdf", "a PDF on a bare IP address"],
    ["https://[::1]/n.pdf", "a PDF on a bare IPv6 address"],
    ["javascript:alert(1)", "a script, not a link"],
    ["ftp://example.org/n.pdf", "not a web link"],
    [`${DRIVE} ${PDF}`, "two links pasted together"],
    [`https://example.org/${"a".repeat(480)}.pdf`, "longer than 500 characters"],
    ["", "an empty link"],
    ["   ", "a link that is only spaces"],
    [42, "a number, not a link"],
  ];
  for (const [link, why] of refused) {
    const shown = typeof link === "string" && link.length > 60 ? `${link.slice(0, 40)}…` : JSON.stringify(link);
    check(cleanNotesLink(link) === null, `refuses ${shown} — ${why}`);
  }

  // =======================================================================
  section("The route, read from the source");
  // =======================================================================

  const routes = readFileSync(path.resolve(process.cwd(), "server/routes.ts"), "utf8");
  const start = routes.indexOf('app.put("/api/online-lessons/:id/notes"');
  check(start > 0, "the notes route exists");
  const body = start > 0 ? routes.slice(start, routes.indexOf("\n  });", start)) : "";
  check(body.includes("requireTeacher(req, res)"), "it checks the teacher's login first, by name");
  check(body.includes("ownOnlineLesson(req, res, me.classes)"), "it uses the same class rule as editing a lesson");
  check(!/app\.delete\(\s*["'`]\/api\/online-lessons/.test(routes), "there is still no DELETE address for online lessons");

  // =======================================================================
  // The HTTP half needs a running server.
  // =======================================================================

  const reachable = await fetch(BASE + "/").then((r) => r.ok).catch(() => false);
  check(reachable, "the server is answering",
    `nothing answering on ${BASE} — start it with "npm run dev"; the checks below are NOT RUN, so this run fails`);
  if (!reachable) return;

  // The lessons are made for TODAY, so they are on the learner's card: one open
  // now and one opening in 15 minutes. Near midnight there is no room for that.
  const now = schoolClock(Date.now());
  const roomToday = now.minutes <= 23 * 60 + 30;
  check(roomToday, "there is room today for a lesson 15 minutes from now",
    `it is ${hhmm(now.minutes)} at the school; run again after midnight — the checks below are NOT RUN, so this run fails`);
  if (!roomToday) return;
  const TODAY = now.date;
  const OPEN_TIME = hhmm(now.minutes);          // starting now: open
  const UPCOMING_TIME = hhmm(now.minutes + 15); // opens in 5 minutes

  const createdTeacherIds: number[] = [];
  // Registered FIRST so it runs LAST: the lessons go before the accounts.
  onCleanup("the made-up teachers", async () => {
    if (createdTeacherIds.length) await db.delete(teachers).where(inArray(teachers.id, createdTeacherIds));
  });
  onCleanup("the lessons the made-up teachers created", async () => {
    if (createdTeacherIds.length) await db.delete(onlineLessons).where(inArray(onlineLessons.createdById, createdTeacherIds));
  });

  const PASSWORD = `notes-${stamp}`;
  async function makeTeacher(name: string, classes: string[]) {
    const email = `notes-${name.toLowerCase()}-${stamp}@example.com`;
    const row = await storage.createTeacher({
      fullName: `Test Teacher ${name} ${stamp}`, email, password: PASSWORD,
      role: "teacher", staffRole: "teacher", approvalStatus: "approved",
    });
    createdTeacherIds.push(row.id);
    await storage.updateTeacherStaffDetails(row.id, { assignedClasses: classes });
    const session = new Session();
    const login = await session.post("/api/auth/teacher/login", { email, password: PASSWORD });
    check(login.body?.success === true, `made-up teacher ${name} (${classes.join(", ")}) signs in`, JSON.stringify(login.body?.code));
    return { id: row.id, session };
  }

  async function makePupil(name: string, form: string) {
    const row = await storage.createStudent({
      studentId: `OLN-${name}-${stamp}`, fullName: `Test ${name} ${stamp}`, gender: "Female", form,
    } as any);
    onCleanup(`pupil ${name} (${row.id})`, () => storage.deleteStudent(row.id));
    const session = new Session();
    // A pupil's first sign-in: the password they type becomes theirs.
    const login = await session.post("/api/auth/student/login", { fullName: row.fullName, password: PASSWORD });
    check(login.body?.success === true, `made-up pupil ${name} (${form}) signs in`, JSON.stringify(login.body?.code));
    return { id: row.id, session };
  }

  const alpha = await makeTeacher("Alpha", ["Stage 4"]);
  const delta = await makeTeacher("Delta", ["Stage 4"]);
  const beta = await makeTeacher("Beta", ["Form 1"]);
  const kuda = await makePupil("Kuda", "Stage 4");
  const rufaro = await makePupil("Rufaro", "Form 1");

  async function addLesson(who: { session: Session }, label: string, form: string, startTime: string, meetingLink: string) {
    const r = await who.session.post("/api/online-lessons", { form, subject: "MATHS", lessonDate: TODAY, startTime, meetingLink });
    const id = r.body?.lesson?.id;
    check(r.status === 200 && typeof id === "number", `set-up: ${label}`, `${r.status} ${JSON.stringify(r.body?.code)}`);
    return id as number;
  }

  const upcomingId = await addLesson(alpha, `Alpha's Stage 4 lesson today at ${UPCOMING_TIME} (not open yet)`, "Stage 4", UPCOMING_TIME, MEET);
  const openId = await addLesson(alpha, `Alpha's Stage 4 lesson today at ${OPEN_TIME} (open)`, "Stage 4", OPEN_TIME, ZOOM);
  const form1Id = await addLesson(beta, `Beta's Form 1 lesson today at ${OPEN_TIME} (open)`, "Form 1", OPEN_TIME, ZOOM);
  const allMade = [upcomingId, openId, form1Id].every((id) => typeof id === "number");
  check(allMade, "every lesson was made", "the checks below would look at nothing, so they are NOT RUN and this run fails");
  if (!allMade) return;

  const notesOf = async (id: number) => (await storage.getOnlineLesson(id))?.notesLink ?? null;
  const notesAddress = (id: number) => `/api/online-lessons/${id}/notes`;
  const TODAY_ADDRESS = "/api/student/online-lessons/today";

  // =======================================================================
  section("Nobody signed in can change notes");
  // =======================================================================

  const nobody = await new Session().put(notesAddress(upcomingId), { notesLink: DRIVE });
  check(nobody.status === 401, "a signed-out caller is refused with 401", String(nobody.status));
  check((await notesOf(upcomingId)) === null, "and the lesson still has no notes");

  // =======================================================================
  section("A teacher of the class adds, changes and removes notes");
  // =======================================================================

  const add = await alpha.session.put(notesAddress(upcomingId), { notesLink: `  ${DRIVE}  ` });
  check(add.status === 200 && add.body?.lesson?.notesLink === DRIVE, "Alpha adds a Google Drive link (spaces trimmed)",
    JSON.stringify(add.body));
  check((await notesOf(upcomingId)) === DRIVE, "and it is saved in the database");
  const alphaList = await alpha.session.get("/api/online-lessons");
  check((alphaList.body?.lessons ?? []).some((l: any) => l.id === upcomingId && l.notesLink === DRIVE),
    "and shows in Alpha's list of lessons");

  const toDocs = await alpha.session.put(notesAddress(upcomingId), { notesLink: DOCS });
  check(toDocs.status === 200 && (await notesOf(upcomingId)) === DOCS, "Alpha changes it to a Google Docs link",
    `${toDocs.status}`);

  const byDelta = await delta.session.put(notesAddress(upcomingId), { notesLink: PDF });
  check(byDelta.status === 200 && (await notesOf(upcomingId)) === PDF,
    "Delta — another Stage 4 teacher, who did not make the lesson — changes it to a PDF link", `${byDelta.status}`);

  const edit = await alpha.session.put(`/api/online-lessons/${upcomingId}`, {
    form: "Stage 4", subject: "ENGLISH", lessonDate: TODAY, startTime: UPCOMING_TIME, meetingLink: MEET,
  });
  check(edit.status === 200 && (await notesOf(upcomingId)) === PDF,
    "changing the lesson itself (its subject) keeps the notes", `${edit.status}`);

  await alpha.session.put(notesAddress(openId), { notesLink: DOCS });
  await beta.session.put(notesAddress(form1Id), { notesLink: FORM1_NOTES });
  check((await notesOf(openId)) === DOCS && (await notesOf(form1Id)) === FORM1_NOTES,
    "set-up: notes on the open Stage 4 lesson and on Beta's Form 1 lesson");

  // =======================================================================
  section("A bad link is refused, with a clear message, and changes nothing");
  // =======================================================================

  for (const bad of [
    "https://www.dropbox.com/s/abc/notes",
    "https://example.org/notes.pdf.exe",
    "http://drive.google.com/file/d/x/view",
    "javascript:alert(1)",
  ]) {
    const r = await alpha.session.put(notesAddress(upcomingId), { notesLink: bad });
    check(r.status === 400 && r.body?.code === "notesLinkNotAllowed", `${bad} is refused as notesLinkNotAllowed`,
      `${r.status} ${r.body?.code}`);
  }
  const badReply = await alpha.session.put(notesAddress(upcomingId), { notesLink: "https://www.dropbox.com/s/abc/notes" });
  check(typeof badReply.body?.message === "string" && badReply.body.message.includes("Google Drive")
    && badReply.body.message.includes(".pdf"),
    "the message says which links can be used", String(badReply.body?.message));
  const missing = await alpha.session.put(notesAddress(upcomingId), {});
  check(missing.status === 400, "a request with no notesLink at all is refused too (only null removes)", String(missing.status));
  check((await notesOf(upcomingId)) === PDF, "the saved notes link is unchanged after all of them");

  // =======================================================================
  section("Only teachers of the class can change notes");
  // =======================================================================

  const byBeta = await beta.session.put(notesAddress(upcomingId), { notesLink: FORM1_NOTES });
  check(byBeta.status === 404, "Beta (Form 1) is answered 'not found' for Alpha's Stage 4 lesson", String(byBeta.status));
  const byPupil = await kuda.session.put(notesAddress(upcomingId), { notesLink: DRIVE });
  check(byPupil.status === 401, "a pupil cannot change notes", String(byPupil.status));
  check((await notesOf(upcomingId)) === PDF, "and the notes are unchanged");

  // =======================================================================
  section("Kuda (Stage 4) sees the notes on the lesson card");
  // =======================================================================

  const kudaRead = await kuda.session.get(TODAY_ADDRESS);
  const kudaLessons: any[] = Array.isArray(kudaRead.body?.lessons) ? kudaRead.body.lessons : [];
  check(kudaRead.status === 200 && Array.isArray(kudaRead.body?.lessons), "Kuda's list loads", String(kudaRead.status));
  const kudaUpcoming = kudaLessons.find((l) => l.id === upcomingId);
  const kudaOpen = kudaLessons.find((l) => l.id === openId);
  check(kudaUpcoming?.state === "upcoming" && kudaUpcoming.notesLink === PDF,
    "the lesson that has not opened yet shows its notes", JSON.stringify(kudaUpcoming));
  check(!!kudaUpcoming && !("meetingLink" in kudaUpcoming),
    "but still no meeting link before it opens");
  check(kudaOpen?.state === "open" && kudaOpen.notesLink === DOCS && kudaOpen.meetingLink === ZOOM,
    "the open lesson shows both Join and its notes", JSON.stringify(kudaOpen));

  // =======================================================================
  section("A learner of ANOTHER class cannot see the notes");
  // =======================================================================

  check(!kudaLessons.some((l) => l.id === form1Id) && !kudaRead.text.includes(FORM1_NOTES),
    "Kuda (Stage 4) gets neither the Form 1 lesson nor its notes link");

  const rufaroRead = await rufaro.session.get(TODAY_ADDRESS);
  const rufaroLessons: any[] = rufaroRead.body?.lessons ?? [];
  check(rufaroRead.status === 200 && rufaroLessons.some((l) => l.id === form1Id && l.notesLink === FORM1_NOTES),
    "Rufaro (Form 1) sees the Form 1 lesson and its notes", JSON.stringify(rufaroLessons.map((l) => l.id)));
  check(!rufaroLessons.some((l) => l.id === upcomingId || l.id === openId),
    "Rufaro gets none of the Stage 4 lessons");
  check(![PDF, DOCS, DRIVE].some((link) => rufaroRead.text.includes(link)),
    "and no Stage 4 notes link appears anywhere in Rufaro's reply");

  const rufaroTrick = await rufaro.session.get(`${TODAY_ADDRESS}?form=Stage%204`);
  check(rufaroTrick.status === 200 && ![PDF, DOCS].some((link) => rufaroTrick.text.includes(link))
    && !(rufaroTrick.body?.lessons ?? []).some((l: any) => l.id === upcomingId || l.id === openId),
    "putting ?form=Stage 4 in the address changes nothing");

  // =======================================================================
  section("Removing notes");
  // =======================================================================

  const remove = await alpha.session.put(notesAddress(upcomingId), { notesLink: null });
  check(remove.status === 200 && remove.body?.lesson?.notesLink === null, "Alpha removes the notes",
    JSON.stringify(remove.body?.lesson?.notesLink));
  check((await notesOf(upcomingId)) === null, "and they are gone from the database");
  const afterRemove = await kuda.session.get(TODAY_ADDRESS);
  const removedCard = (afterRemove.body?.lessons ?? []).find((l: any) => l.id === upcomingId);
  check(!!removedCard && !("notesLink" in removedCard) && !afterRemove.text.includes(PDF),
    "Kuda's card for that lesson now has no notes, so no Notes button", JSON.stringify(removedCard));

  // =======================================================================
  section("A cancelled lesson's notes cannot be changed");
  // =======================================================================

  const cancel = await alpha.session.post(`/api/online-lessons/${openId}/cancel`);
  check(cancel.body?.lesson?.status === "cancelled", "set-up: Alpha cancels the open lesson");
  const onCancelled = await alpha.session.put(notesAddress(openId), { notesLink: PDF });
  check(onCancelled.status === 400 && onCancelled.body?.code === "onlineLessonCancelled",
    "changing its notes is refused", `${onCancelled.status} ${onCancelled.body?.code}`);
  check((await notesOf(openId)) === DOCS, "and its notes are unchanged");
  const afterCancel = await kuda.session.get(TODAY_ADDRESS);
  // A failed request has no lessons either, so prove it LOADED before reading
  // "not there" as a pass (CLAUDE.md: a skipped check looks like a passed one).
  check(afterCancel.status === 200 && Array.isArray(afterCancel.body?.lessons),
    "Kuda's list loads after the cancel", `${afterCancel.status} — the check below would pass on nothing`);
  check(!(afterCancel.body?.lessons ?? []).some((l: any) => l.id === openId) && !afterCancel.text.includes(DOCS),
    "and it is gone from Kuda's card, notes and all");

  // =======================================================================
  section("A lesson moved to another class between the look and the write");
  // =======================================================================
  // Two teachers at once can't be timed over HTTP, so this asks the database
  // directly: the write is given the classes of a teacher who does NOT teach
  // the lesson's class (as if it had just been moved away), and must change
  // nothing. Both writes — the notes and the lesson itself — keep the class
  // check inside the update.

  const before = await storage.getOnlineLesson(upcomingId);
  check(before?.form === "Stage 4" && before.status === "scheduled", "set-up: the Stage 4 lesson is still scheduled",
    JSON.stringify(before));
  const movedNotes = await storage.setOnlineLessonNotes(upcomingId, DRIVE, ["Form 1"]);
  check(movedNotes === undefined && (await notesOf(upcomingId)) === null,
    "notes from a Form 1-only teacher do not land on the Stage 4 lesson", JSON.stringify(movedNotes));
  const movedEdit = await storage.updateOnlineLesson(upcomingId, {
    form: "Form 1", subject: "MATHS", lessonDate: TODAY, startTime: UPCOMING_TIME, meetingLink: ZOOM,
  }, ["Form 1"]);
  const afterMovedEdit = await storage.getOnlineLesson(upcomingId);
  check(movedEdit === undefined && afterMovedEdit?.form === "Stage 4" && afterMovedEdit.meetingLink === MEET,
    "and a Form 1-only teacher cannot edit it into Form 1 either", JSON.stringify(afterMovedEdit));
  const noClasses = await storage.setOnlineLessonNotes(upcomingId, DRIVE, []);
  check(noClasses === undefined && (await notesOf(upcomingId)) === null,
    "a teacher with no classes changes nothing");
  const rightClass = await storage.setOnlineLessonNotes(upcomingId, DRIVE, ["Stage 4"]);
  check(rightClass?.notesLink === DRIVE, "while a Stage 4 teacher's write still works", JSON.stringify(rightClass?.notesLink));
}

void runCheck(main, () => {
  console.log(`\n${"=".repeat(60)}`);
  console.log(`  ${passed} passed, ${failed} failed`);
  console.log(`${"=".repeat(60)}\n`);
  return failed === 0;
});
