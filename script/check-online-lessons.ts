// Online lessons, Brick 1: teachers put live Zoom / Google Meet lessons on the
// timetable for their own classes.
//
//   npm run check:online-lessons   (start the server first: npm run dev)
//
// Two halves, like check:bank. The first runs IN-PROCESS and needs no server:
// the table exists, and the link check accepts exactly the links it should and
// refuses the tricks. The second walks the real addresses over HTTP:
//
//   * nobody signed in gets nothing;
//   * a teacher adds, edits and cancels lessons for THEIR OWN classes only, and
//     is refused for anybody else's — a lesson in another class is "not found";
//   * a link that is not Zoom or Google Meet is refused with the clear message;
//   * cancelling keeps the lesson (marked cancelled) — nothing is ever deleted;
//   * a pupil gets nothing at all — learners see online lessons in Brick 2.
//
// Every person, class list and link here is made up. Everything it creates it
// removes at the end, even if it falls over part way (see script/cleanup.ts).
// Removing them is the TEST tidying up after itself; the app never deletes one.

import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { eq, inArray } from "drizzle-orm";
import { onCleanup, runCheck } from "./cleanup";
import { db, ensureSchema, onlineLessons, teachers } from "../server/db";
import { storage } from "../server/storage";
import { cleanMeetingLink, checkOnlineLesson, teacherClasses } from "../shared/online-lessons";

const BASE = "http://localhost:5000";

let passed = 0;
let failed = 0;
function check(ok: boolean, description: string, detail = "") {
  if (ok) { passed++; console.log(`  PASS  ${description}`); }
  else { failed++; console.log(`  FAIL  ${description}${detail ? ` — ${detail}` : ""}`); }
}
function section(title: string) { console.log(`\n${title}`); }

const stamp = Date.now().toString().slice(-6);
// A date safely in the future, so the lessons are "coming up" whatever day it is.
const NEXT_YEAR = new Date().getFullYear() + 1;
const DATE = `${NEXT_YEAR}-03-15`;

// Made-up meeting links. None of these is a real meeting.
const ZOOM = "https://zoom.us/j/1234567890";
const ZOOM_SUB = "https://us02web.zoom.us/j/9876543210?pwd=test";
const MEET = "https://meet.google.com/abc-defg-hij";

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
    let json: any = null;
    try { json = JSON.parse(await res.text()); } catch { /* not JSON */ }
    return { status: res.status, body: json };
  }
  get(p: string) { return this.request("GET", p); }
  post(p: string, b?: unknown) { return this.request("POST", p, b ?? {}); }
  put(p: string, b?: unknown) { return this.request("PUT", p, b ?? {}); }
  delete(p: string) { return this.request("DELETE", p); }
}

/** A complete, valid lesson form. Override one field to test it. */
function lessonForm(overrides: Record<string, unknown> = {}) {
  return { form: "Stage 4", subject: "MATHS", lessonDate: DATE, startTime: "09:30", meetingLink: ZOOM, ...overrides };
}

async function main() {
  console.log(`\nOnline lessons, Brick 1 (run ${stamp})\n`);
  await ensureSchema();

  // =======================================================================
  section("The table");
  // =======================================================================

  const rows = await db.select().from(onlineLessons).limit(1);
  check(Array.isArray(rows), "online_lessons exists after start-up");

  // =======================================================================
  section("Links that must be ACCEPTED");
  // =======================================================================

  for (const link of [ZOOM, ZOOM_SUB, MEET]) {
    check(cleanMeetingLink(link) !== null, `accepts ${link}`);
  }
  check(cleanMeetingLink(`  ${MEET}  `) === MEET, "trims spaces from the ends of a pasted link");

  // =======================================================================
  section("Links that must be REFUSED");
  // =======================================================================

  const refused: [string, string][] = [
    ["http://zoom.us/j/1", "plain http, not https"],
    ["https://zoom.us.example.com/j/1", "zoom.us is only the START of another site's name"],
    ["https://notzoom.us/j/1", "a different site that merely ends in zoom.us"],
    ["https://.zoom.us/j/1", "an empty sub-domain"],
    ["https://zoom.us@example.com/", "zoom.us as a user name, really going to example.com"],
    ["https://user:pw@zoom.us/j/1", "a name and password inside the link"],
    ["https://zoom.us:8443/j/1", "an unusual port"],
    ["https://meet.google.com.example.com/x", "meet.google.com is only the start of another site's name"],
    ["https://meet.google.co/x", "a look-alike of meet.google.com"],
    ["https://teams.microsoft.com/l/x", "a meeting site that is not Zoom or Meet"],
    ["https://example.com/?go=https://zoom.us/", "a Zoom link hidden inside another site's link"],
    ["https://example.com\\@zoom.us/", "a backslash trick that really goes to example.com"],
    ["javascript:alert(1)", "a script, not a link"],
    ["ftp://zoom.us/", "not a web link"],
    ["https://zoom.us/j/1 https://example.com", "two links pasted together"],
    ["", "an empty link"],
    ["   ", "a link that is only spaces"],
  ];
  for (const [link, why] of refused) {
    check(cleanMeetingLink(link) === null, `refuses ${JSON.stringify(link)} — ${why}`);
  }

  // =======================================================================
  section("The form check");
  // =======================================================================

  const good = checkOnlineLesson(lessonForm({ createdById: 999999, status: "cancelled" }));
  check(good.ok, "a complete form passes");
  check(good.ok && !("createdById" in good.lesson) && !("status" in good.lesson),
    "an author id and a status in the form are dropped, not kept");
  const problems: [Record<string, unknown>, string][] = [
    [{ form: "Stage 9" }, "chooseAClass"],
    [{ subject: "ASTROLOGY" }, "chooseALessonSubject"],
    [{ lessonDate: `${NEXT_YEAR}-02-30` }, "lessonDateInvalid"],
    [{ lessonDate: "15/03/2027" }, "lessonDateInvalid"],
    [{ startTime: "25:00" }, "lessonTimeInvalid"],
    [{ startTime: "9.30" }, "lessonTimeInvalid"],
    [{ meetingLink: "https://example.com/meeting" }, "meetingLinkNotAllowed"],
  ];
  for (const [change, code] of problems) {
    const result = checkOnlineLesson(lessonForm(change));
    check(!result.ok && result.problem === code, `${JSON.stringify(change)} is refused as ${code}`,
      JSON.stringify(result));
  }
  check(teacherClasses({ assignedClasses: null }).length === 0,
    "an account with no class list saved has NO classes (not every class)");
  check(teacherClasses({ assignedClasses: ["Form 1", "Stage 99", "Stage 4"] }).join("|") === "Stage 4|Form 1",
    "a teacher's classes are the school's own, in the school's order, and nothing else");

  // =======================================================================
  section("Nothing in the server can delete an online lesson");
  // =======================================================================

  const serverDir = path.resolve(process.cwd(), "server");
  const serverSource = readdirSync(serverDir)
    .filter((f) => f.endsWith(".ts"))
    .map((f) => readFileSync(path.join(serverDir, f), "utf8"))
    .join("\n");
  check(!/delete\(\s*onlineLessons\s*\)/.test(serverSource), "no database delete of online_lessons anywhere in server/");
  check(!/app\.delete\(\s*["'`]\/api\/online-lessons/.test(serverSource), "and no DELETE address for it");

  // =======================================================================
  // The HTTP half needs a running server.
  // =======================================================================

  const reachable = await fetch(BASE + "/").then((r) => r.ok).catch(() => false);
  check(reachable, "the server is answering",
    `nothing answering on ${BASE} — start it with "npm run dev"; the checks below are SKIPPED, not passing`);
  if (!reachable) return;

  // Made-up staff and a made-up pupil, created straight in the database.
  const createdTeacherIds: number[] = [];
  // Registered FIRST so it runs LAST: the lessons go before the accounts.
  onCleanup("the made-up teachers", async () => {
    if (createdTeacherIds.length) await db.delete(teachers).where(inArray(teachers.id, createdTeacherIds));
  });
  onCleanup("the lessons the made-up teachers created", async () => {
    if (createdTeacherIds.length) await db.delete(onlineLessons).where(inArray(onlineLessons.createdById, createdTeacherIds));
  });

  const PASSWORD = `lessons-${stamp}`;
  async function makeTeacher(name: string, classes: string[]) {
    const email = `online-${name.toLowerCase()}-${stamp}@example.com`;
    const row = await storage.createTeacher({
      fullName: `Test Teacher ${name} ${stamp}`, email, password: PASSWORD,
      role: "teacher", staffRole: "teacher", approvalStatus: "approved",
    });
    createdTeacherIds.push(row.id);
    if (classes.length) await storage.updateTeacherStaffDetails(row.id, { assignedClasses: classes });
    const session = new Session();
    const login = await session.post("/api/auth/teacher/login", { email, password: PASSWORD });
    check(login.body?.success === true, `made-up teacher ${name} signs in`, JSON.stringify(login.body?.code));
    return { id: row.id, session };
  }

  const alpha = await makeTeacher("Alpha", ["Stage 4"]);
  const beta = await makeTeacher("Beta", ["Form 1"]);
  const gamma = await makeTeacher("Gamma", []);

  const pupilRow = await storage.createStudent({
    studentId: `OLC-${stamp}`, fullName: `Lesson Check Pupil ${stamp}`, gender: "Female", form: "Stage 4",
  } as any);
  onCleanup(`pupil ${pupilRow.id}`, () => storage.deleteStudent(pupilRow.id));

  // =======================================================================
  section("Nobody signed in gets nothing");
  // =======================================================================

  const nobody = new Session();
  check((await nobody.get("/api/online-lessons")).status === 401, "reading online lessons is refused with 401");
  check((await nobody.post("/api/online-lessons", lessonForm())).status === 401, "adding one is refused with 401");

  // =======================================================================
  section("Adding a lesson");
  // =======================================================================

  const created = await alpha.session.post("/api/online-lessons", lessonForm({ createdById: beta.id, status: "cancelled" }));
  const lesson = created.body?.lesson;
  check(created.status === 200 && !!lesson?.id, "Alpha adds a Stage 4 lesson", JSON.stringify(created.body));
  if (!lesson?.id) {
    check(false, "the lesson was created", "everything below needs it, so it is SKIPPED, not passing");
    return;
  }
  check(lesson.status === "scheduled", "it is saved as scheduled, whatever status the form sent", lesson.status);
  check(lesson.createdById === alpha.id, "its author is Alpha, from the login — not the id the form sent",
    String(lesson.createdById));
  check(lesson.meetingLink === ZOOM && lesson.lessonDate === DATE && lesson.startTime === "09:30",
    "the class, date, time and link are stored as given", JSON.stringify(lesson));

  const subLink = await alpha.session.post("/api/online-lessons", lessonForm({ meetingLink: ZOOM_SUB, startTime: "11:00" }));
  check(subLink.status === 200, "a Zoom sub-domain link is accepted too", JSON.stringify(subLink.body?.code));
  const meet = await alpha.session.post("/api/online-lessons", lessonForm({ meetingLink: MEET, subject: "ENGLISH" }));
  check(meet.status === 200, "and a Google Meet link", JSON.stringify(meet.body?.code));

  const otherClass = await alpha.session.post("/api/online-lessons", lessonForm({ form: "Form 1" }));
  check(otherClass.status === 403 && otherClass.body?.code === "onlineLessonNotYourClass",
    "Alpha cannot add a lesson for Form 1, which is not Alpha's class", `${otherClass.status} ${otherClass.body?.code}`);

  const badLink = await alpha.session.post("/api/online-lessons", lessonForm({ meetingLink: "https://zoom.us.example.com/j/1" }));
  check(badLink.status === 400 && badLink.body?.code === "meetingLinkNotAllowed",
    "a link that is not Zoom or Meet is refused", `${badLink.status} ${badLink.body?.code}`);
  check(typeof badLink.body?.message === "string" && badLink.body.message.includes("https://meet.google.com/"),
    "with a clear message saying which links can be used", String(badLink.body?.message));

  for (const [change, code] of [
    [{ form: "Stage 9" }, "chooseAClass"],
    [{ subject: "ASTROLOGY" }, "chooseALessonSubject"],
    [{ lessonDate: "not a date" }, "lessonDateInvalid"],
    [{ startTime: "half past nine" }, "lessonTimeInvalid"],
  ] as const) {
    const r = await alpha.session.post("/api/online-lessons", lessonForm(change));
    check(r.status === 400 && r.body?.code === code, `the server refuses ${JSON.stringify(change)} as ${code}`,
      `${r.status} ${r.body?.code}`);
  }

  const gammaList = await gamma.session.get("/api/online-lessons");
  check(gammaList.status === 200 && Array.isArray(gammaList.body?.classes) && gammaList.body.classes.length === 0,
    "Gamma, with no classes, is told they have none", JSON.stringify(gammaList.body?.classes));
  const gammaAdd = await gamma.session.post("/api/online-lessons", lessonForm());
  check(gammaAdd.status === 403, "and cannot add a lesson", String(gammaAdd.status));

  // =======================================================================
  section("Each teacher sees only their own classes");
  // =======================================================================

  const alphaList = await alpha.session.get("/api/online-lessons");
  const alphaIds: number[] = (alphaList.body?.lessons ?? []).map((l: any) => l.id);
  check(alphaList.body?.classes?.join("|") === "Stage 4", "Alpha's classes are Stage 4 only",
    JSON.stringify(alphaList.body?.classes));
  check(alphaIds.includes(lesson.id), "Alpha's list has the lesson");
  check(alphaIds.length > 0 && (alphaList.body?.lessons ?? []).every((l: any) => l.form === "Stage 4"),
    "and every lesson in it is Stage 4");

  const betaList = await beta.session.get("/api/online-lessons");
  const betaLessons: any[] = betaList.body?.lessons ?? [];
  check(betaList.status === 200, "Beta can read their own list", String(betaList.status));
  check(!betaLessons.some((l) => l.id === lesson.id), "Beta's list does not include Alpha's Stage 4 lesson");

  // =======================================================================
  section("Beta cannot change or cancel Alpha's lesson");
  // =======================================================================

  const betaEdit = await beta.session.put(`/api/online-lessons/${lesson.id}`, lessonForm({ form: "Form 1", startTime: "13:00" }));
  check(betaEdit.status === 404, "Beta's edit is answered 'not found'", String(betaEdit.status));
  const betaCancel = await beta.session.post(`/api/online-lessons/${lesson.id}/cancel`);
  check(betaCancel.status === 404, "Beta's cancel is answered 'not found'", String(betaCancel.status));
  const afterBeta = await storage.getOnlineLesson(lesson.id);
  check(afterBeta?.status === "scheduled" && afterBeta.startTime === "09:30" && afterBeta.form === "Stage 4",
    "the lesson is read back from the database unchanged", JSON.stringify(afterBeta));
  const missing = await alpha.session.put("/api/online-lessons/999999999", lessonForm());
  check(missing.status === 404, "a lesson id that does not exist is 'not found' too", String(missing.status));

  // =======================================================================
  section("Editing");
  // =======================================================================

  const edit = await alpha.session.put(`/api/online-lessons/${lesson.id}`, lessonForm({ startTime: "10:15", meetingLink: MEET }));
  check(edit.status === 200 && edit.body?.lesson?.startTime === "10:15" && edit.body?.lesson?.meetingLink === MEET,
    "Alpha changes the time and the link", JSON.stringify(edit.body));
  const afterEdit = await storage.getOnlineLesson(lesson.id);
  check(afterEdit?.startTime === "10:15" && afterEdit.meetingLink === MEET, "and the change is saved");

  const move = await alpha.session.put(`/api/online-lessons/${lesson.id}`, lessonForm({ form: "Form 1", startTime: "10:15", meetingLink: MEET }));
  check(move.status === 403 && move.body?.code === "onlineLessonNotYourClass",
    "Alpha cannot move it to Form 1, which is not Alpha's class", `${move.status} ${move.body?.code}`);
  const badEdit = await alpha.session.put(`/api/online-lessons/${lesson.id}`, lessonForm({ startTime: "10:15", meetingLink: "http://zoom.us/j/1" }));
  check(badEdit.status === 400 && badEdit.body?.code === "meetingLinkNotAllowed",
    "an edit with a link that is not allowed is refused", `${badEdit.status} ${badEdit.body?.code}`);
  const afterBad = await storage.getOnlineLesson(lesson.id);
  check(afterBad?.form === "Stage 4" && afterBad.meetingLink === MEET, "and the lesson is unchanged by either",
    JSON.stringify(afterBad));

  // =======================================================================
  section("Cancelling keeps the lesson");
  // =======================================================================

  const cancel = await alpha.session.post(`/api/online-lessons/${lesson.id}/cancel`);
  check(cancel.status === 200 && cancel.body?.lesson?.status === "cancelled", "Alpha cancels the lesson",
    JSON.stringify(cancel.body));
  const afterCancel = await storage.getOnlineLesson(lesson.id);
  check(!!afterCancel, "it is still in the database");
  check(afterCancel?.status === "cancelled" && afterCancel.cancelledAt instanceof Date,
    "marked cancelled, with the time it was cancelled", JSON.stringify(afterCancel));
  const firstCancelledAt = afterCancel?.cancelledAt?.getTime();

  const again = await alpha.session.post(`/api/online-lessons/${lesson.id}/cancel`);
  const afterAgain = await storage.getOnlineLesson(lesson.id);
  check(again.status === 200 && afterAgain?.cancelledAt?.getTime() === firstCancelledAt,
    "cancelling a second time changes nothing", `${again.status}`);

  const editCancelled = await alpha.session.put(`/api/online-lessons/${lesson.id}`, lessonForm());
  check(editCancelled.status === 400 && editCancelled.body?.code === "onlineLessonCancelled",
    "a cancelled lesson cannot be edited", `${editCancelled.status} ${editCancelled.body?.code}`);
  check((await storage.getOnlineLesson(lesson.id))?.status === "cancelled", "and is still cancelled");

  const stillListed = await alpha.session.get("/api/online-lessons");
  check((stillListed.body?.lessons ?? []).some((l: any) => l.id === lesson.id && l.status === "cancelled"),
    "the cancelled lesson still shows in Alpha's list, marked cancelled");

  // =======================================================================
  section("Nothing is ever deleted");
  // =======================================================================

  const del = await alpha.session.delete(`/api/online-lessons/${lesson.id}`);
  check(del.body?.success !== true, "a DELETE request does not succeed", `${del.status}`);
  const afterDelete = await db.select().from(onlineLessons).where(eq(onlineLessons.id, lesson.id));
  check(afterDelete.length === 1, "and the lesson is still in the database");

  // =======================================================================
  // A pupil's own list is /api/student/online-lessons/today (Brick 2,
  // checked by check:online-lessons-learner). The TEACHER addresses stay shut.
  section("Pupils cannot use the teacher addresses");
  // =======================================================================

  const pupil = new Session();
  const pupilLogin = await pupil.post("/api/auth/student/login", { fullName: pupilRow.fullName, password: PASSWORD });
  check(pupilLogin.body?.success === true, "the made-up Stage 4 pupil signs in", JSON.stringify(pupilLogin.body?.code));
  const pupilRead = await pupil.get("/api/online-lessons");
  check(pupilRead.status === 401, "a pupil asking for online lessons is refused", String(pupilRead.status));
  check(!JSON.stringify(pupilRead.body ?? {}).includes("zoom.us") && !Array.isArray(pupilRead.body?.lessons),
    "and is sent no lesson and no link");
  const pupilAdd = await pupil.post("/api/online-lessons", lessonForm());
  check(pupilAdd.status === 401, "and cannot add one", String(pupilAdd.status));
  const pupilCancel = await pupil.post(`/api/online-lessons/${lesson.id}/cancel`);
  check(pupilCancel.status === 401, "or cancel one", String(pupilCancel.status));
}

void runCheck(main, () => {
  console.log(`\n${"=".repeat(60)}`);
  console.log(`  ${passed} passed, ${failed} failed`);
  console.log(`${"=".repeat(60)}\n`);
  return failed === 0;
});
