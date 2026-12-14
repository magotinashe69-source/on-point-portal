// Online lessons, Brick 2: a learner sees TODAY's lessons for their own class
// on their home screen, with a Join button that works only around the start.
//
//   npm run check:online-lessons-learner   (start the server first: npm run dev)
//
// Two halves, like check:online-lessons. The first runs IN-PROCESS with a fixed
// clock and needs no server: the 10-minutes-before / 60-minutes-after window,
// and the school clock (UTC+2). The second walks the real address over HTTP
// with lessons made for today:
//
//   * nobody signed in gets nothing;
//   * a pupil sees only their OWN class's lessons — a pupil of another class
//     never sees the lesson or its link, even with ?form= in the address;
//   * only today's lessons, never a cancelled one, never one that has ended;
//   * the link is sent only once the lesson is open;
//   * a teacher and a deactivated pupil are refused.
//
// Every person and link here is made up. Everything it creates it removes at
// the end, even if it falls over part way (see script/cleanup.ts).

import { readFileSync } from "node:fs";
import path from "node:path";
import { inArray } from "drizzle-orm";
import { onCleanup, runCheck } from "./cleanup";
import { db, ensureSchema, onlineLessons, teachers } from "../server/db";
import { storage } from "../server/storage";
import {
  lessonJoinState, schoolClock, JOIN_OPENS_MINUTES_BEFORE, LESSON_LENGTH_MINUTES,
} from "../shared/online-lessons";

const BASE = "http://localhost:5000";

let passed = 0;
let failed = 0;
function check(ok: boolean, description: string, detail = "") {
  if (ok) { passed++; console.log(`  PASS  ${description}`); }
  else { failed++; console.log(`  FAIL  ${description}${detail ? ` — ${detail}` : ""}`); }
}
function section(title: string) { console.log(`\n${title}`); }

const stamp = Date.now().toString().slice(-6);

// Made-up meeting links. None of these is a real meeting. Each lesson gets its
// own, so a check can search a reply for one lesson's link and nobody else's.
const LINK_OPEN = `https://zoom.us/j/1112223334?pwd=s4open${stamp}`;
const LINK_UPCOMING = `https://meet.google.com/aaa-bbbb-ccc?s4up=${stamp}`;
const LINK_ENDED = `https://zoom.us/j/1112223335?pwd=s4ended${stamp}`;
const LINK_CANCELLED = `https://zoom.us/j/1112223336?pwd=s4cancelled${stamp}`;
const LINK_TOMORROW = `https://zoom.us/j/1112223337?pwd=s4tomorrow${stamp}`;
const LINK_FORM1 = `https://us02web.zoom.us/j/5556667778?pwd=f1open${stamp}`;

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
}

/** 870 → "14:30". */
function hhmm(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

/** "2027-03-15" plus one day → "2027-03-16". */
function nextDay(date: string): string {
  return new Date(Date.parse(date + "T00:00:00Z") + 86_400_000).toISOString().slice(0, 10);
}

async function main() {
  console.log(`\nOnline lessons, Brick 2 — the learner's side (run ${stamp})\n`);
  await ensureSchema();

  // =======================================================================
  section("The Join window, with a fixed clock: 2027-03-15 at 14:00");
  // =======================================================================

  check(JOIN_OPENS_MINUTES_BEFORE === 10 && LESSON_LENGTH_MINUTES === 60,
    "the window is 10 minutes before to 60 minutes after the start",
    `${JOIN_OPENS_MINUTES_BEFORE} / ${LESSON_LENGTH_MINUTES}`);

  const two = { date: "2027-03-15", minutes: 14 * 60 };
  const at = (startTime: string, lessonDate = "2027-03-15") => lessonJoinState({ lessonDate, startTime }, two);
  check(at("14:10") === "open", "a 14:10 lesson is open at 14:00 (exactly 10 minutes before)", at("14:10"));
  check(at("14:11") === "upcoming", "a 14:11 lesson is not open yet — start time only", at("14:11"));
  check(at("23:00") === "upcoming", "a lesson tonight is upcoming", at("23:00"));
  check(at("14:00") === "open", "a lesson starting now is open", at("14:00"));
  check(at("13:01") === "open", "a lesson that started 59 minutes ago is still open", at("13:01"));
  check(at("13:00") === "ended", "a lesson that started 60 minutes ago has ended", at("13:00"));
  check(at("08:00") === "ended", "this morning's lesson has ended", at("08:00"));
  check(at("14:05", "2027-03-16") === "notToday", "tomorrow's lesson is not today", at("14:05", "2027-03-16"));
  check(at("14:05", "2027-03-14") === "notToday", "yesterday's lesson is not today", at("14:05", "2027-03-14"));

  const lateUtc = schoolClock(Date.UTC(2027, 2, 15, 22, 30));
  check(lateUtc.date === "2027-03-16" && lateUtc.minutes === 30,
    "22:30 UTC on 15 March is 00:30 on 16 March at the school (UTC+2)", JSON.stringify(lateUtc));
  const noonUtc = schoolClock(Date.UTC(2027, 2, 15, 12, 0));
  check(noonUtc.date === "2027-03-15" && noonUtc.minutes === 14 * 60,
    "12:00 UTC is 14:00 at the school", JSON.stringify(noonUtc));

  // =======================================================================
  section("The route, read from the source");
  // =======================================================================

  const routes = readFileSync(path.resolve(process.cwd(), "server/routes.ts"), "utf8");
  const start = routes.indexOf('app.get("/api/student/online-lessons/today"');
  check(start > 0, "the route exists");
  const body = start > 0 ? routes.slice(start, routes.indexOf("\n  });", start)) : "";
  check(body.includes("requireTeacherOrStudent(req, res)"), "it checks the login first, by name");
  check(!/req\.query/.test(body), "it never reads anything from the address (so no ?form=)");
  check(!/req\.body/.test(body), "or from the request body");
  check(/storage\.getStudent\(studentId\)/.test(body) && body.includes("student.form"),
    "the class comes from the pupil's own database row");

  // =======================================================================
  // The HTTP half needs a running server.
  // =======================================================================

  const reachable = await fetch(BASE + "/").then((r) => r.ok).catch(() => false);
  check(reachable, "the server is answering",
    `nothing answering on ${BASE} — start it with "npm run dev"; the checks below are NOT RUN, so this run fails`);
  if (!reachable) return;

  // The lessons below are made for TODAY, at times worked out from now. Near
  // midnight there is no room for "70 minutes ago" or "in 40 minutes" on the
  // same day, so the run refuses to pretend — it FAILS and says why.
  const now = schoolClock(Date.now());
  const roomToday = now.minutes >= 90 && now.minutes <= 22 * 60 + 30;
  check(roomToday, "there is room today for lessons 70 minutes ago and 40 minutes ahead",
    `it is ${hhmm(now.minutes)} at the school; run again between 01:30 and 22:30 — the checks below are NOT RUN, so this run fails`);
  if (!roomToday) return;

  const TODAY = now.date;
  const TOMORROW = nextDay(TODAY);
  const OPEN_TIME = hhmm(now.minutes + 5);       // opened 5 minutes ago
  const UPCOMING_TIME = hhmm(now.minutes + 40);  // opens in 30 minutes
  const ENDED_TIME = hhmm(now.minutes - 70);     // ended 10 minutes ago

  // Made-up staff and pupils, created straight in the database.
  const createdTeacherIds: number[] = [];
  // Registered FIRST so it runs LAST: the lessons go before the accounts.
  onCleanup("the made-up teachers", async () => {
    if (createdTeacherIds.length) await db.delete(teachers).where(inArray(teachers.id, createdTeacherIds));
  });
  onCleanup("the lessons the made-up teachers created", async () => {
    if (createdTeacherIds.length) await db.delete(onlineLessons).where(inArray(onlineLessons.createdById, createdTeacherIds));
  });

  const PASSWORD = `learner-${stamp}`;
  async function makeTeacher(name: string, classes: string[]) {
    const email = `learner-${name.toLowerCase()}-${stamp}@example.com`;
    const row = await storage.createTeacher({
      fullName: `Test Teacher ${name} ${stamp}`, email, password: PASSWORD,
      role: "teacher", staffRole: "teacher", approvalStatus: "approved",
    });
    createdTeacherIds.push(row.id);
    await storage.updateTeacherStaffDetails(row.id, { assignedClasses: classes });
    const session = new Session();
    const login = await session.post("/api/auth/teacher/login", { email, password: PASSWORD });
    check(login.body?.success === true, `made-up teacher ${name} signs in`, JSON.stringify(login.body?.code));
    return { id: row.id, session };
  }

  async function makePupil(name: string, form: string) {
    const row = await storage.createStudent({
      studentId: `OLL-${name}-${stamp}`, fullName: `Test ${name} ${stamp}`, gender: "Female", form,
    } as any);
    onCleanup(`pupil ${name} (${row.id})`, () => storage.deleteStudent(row.id));
    const session = new Session();
    // A pupil's first sign-in: the password they type becomes theirs.
    const login = await session.post("/api/auth/student/login", { fullName: row.fullName, password: PASSWORD });
    check(login.body?.success === true, `made-up pupil ${name} (${form}) signs in`, JSON.stringify(login.body?.code));
    return { id: row.id, session };
  }

  const alpha = await makeTeacher("Alpha", ["Stage 4"]);
  const beta = await makeTeacher("Beta", ["Form 1"]);
  const kuda = await makePupil("Kuda", "Stage 4");
  const rufaro = await makePupil("Rufaro", "Form 1");

  /** Add a lesson through the real teacher address and return its id. */
  async function addLesson(
    who: { session: Session }, label: string,
    form: string, lessonDate: string, startTime: string, meetingLink: string,
  ): Promise<number> {
    const r = await who.session.post("/api/online-lessons", { form, subject: "MATHS", lessonDate, startTime, meetingLink });
    const id = r.body?.lesson?.id;
    check(r.status === 200 && typeof id === "number", `set-up: ${label}`, `${r.status} ${JSON.stringify(r.body?.code)}`);
    return id;
  }

  const openId = await addLesson(alpha, `a Stage 4 lesson today at ${OPEN_TIME} (open)`, "Stage 4", TODAY, OPEN_TIME, LINK_OPEN);
  const upcomingId = await addLesson(alpha, `a Stage 4 lesson today at ${UPCOMING_TIME} (not open yet)`, "Stage 4", TODAY, UPCOMING_TIME, LINK_UPCOMING);
  const endedId = await addLesson(alpha, `a Stage 4 lesson today at ${ENDED_TIME} (ended)`, "Stage 4", TODAY, ENDED_TIME, LINK_ENDED);
  const cancelledId = await addLesson(alpha, `a Stage 4 lesson today at ${OPEN_TIME}, to be cancelled`, "Stage 4", TODAY, OPEN_TIME, LINK_CANCELLED);
  const tomorrowId = await addLesson(alpha, `a Stage 4 lesson TOMORROW at ${OPEN_TIME}`, "Stage 4", TOMORROW, OPEN_TIME, LINK_TOMORROW);
  const form1Id = await addLesson(beta, `a Form 1 lesson today at ${OPEN_TIME} (open)`, "Form 1", TODAY, OPEN_TIME, LINK_FORM1);
  const cancel = await alpha.session.post(`/api/online-lessons/${cancelledId}/cancel`);
  check(cancel.body?.lesson?.status === "cancelled", "set-up: the cancelled lesson is cancelled");

  const allMade = [openId, upcomingId, endedId, cancelledId, tomorrowId, form1Id];
  check(allMade.every((id) => typeof id === "number"),
    "every lesson was made", "the checks below would look at nothing, so they are NOT RUN and this run fails");
  if (!allMade.every((id) => typeof id === "number")) return;

  const ADDRESS = "/api/student/online-lessons/today";

  // =======================================================================
  section("Nobody signed in gets nothing");
  // =======================================================================

  const nobody = await new Session().get(ADDRESS);
  check(nobody.status === 401, "a signed-out caller is refused with 401", String(nobody.status));
  check(!nobody.text.includes("zoom.us") && !nobody.text.includes("meet.google.com"), "and is sent no link");

  // =======================================================================
  section("Kuda (Stage 4) sees today's Stage 4 lessons");
  // =======================================================================

  const kudaRead = await kuda.session.get(ADDRESS);
  const kudaLessons: any[] = Array.isArray(kudaRead.body?.lessons) ? kudaRead.body.lessons : [];
  check(kudaRead.status === 200 && Array.isArray(kudaRead.body?.lessons), "Kuda's list loads", `${kudaRead.status}`);
  const kudaIds = kudaLessons.map((l) => l.id);
  const open = kudaLessons.find((l) => l.id === openId);
  const upcoming = kudaLessons.find((l) => l.id === upcomingId);

  check(open?.state === "open" && open.meetingLink === LINK_OPEN,
    `the ${OPEN_TIME} lesson is open, with its link`, JSON.stringify(open));
  check(open?.subject === "MATHS" && open.startTime === OPEN_TIME, "with its subject and start time", JSON.stringify(open));
  check(upcoming?.state === "upcoming" && upcoming.startTime === UPCOMING_TIME,
    `the ${UPCOMING_TIME} lesson is shown with its start time`, JSON.stringify(upcoming));
  check(!!upcoming && !("meetingLink" in upcoming) && !kudaRead.text.includes(LINK_UPCOMING),
    "but its link is NOT sent before it opens");
  check(!kudaIds.includes(endedId) && !kudaRead.text.includes(LINK_ENDED),
    "the lesson that ended 10 minutes ago has dropped off");
  check(!kudaIds.includes(cancelledId) && !kudaRead.text.includes(LINK_CANCELLED),
    "the cancelled lesson is never shown");
  check(!kudaIds.includes(tomorrowId) && !kudaRead.text.includes(LINK_TOMORROW),
    "tomorrow's lesson is not shown today");
  // notesLink is allowed too: the teacher's notes (see check:lesson-notes).
  check(kudaLessons.every((l) => Object.keys(l).every((k) => ["id", "subject", "startTime", "state", "meetingLink", "notesLink"].includes(k))),
    "each lesson carries only what the card shows (no class, author or status)",
    JSON.stringify(kudaLessons[0] ?? {}));

  // =======================================================================
  section("A learner of ANOTHER class does not see the lesson");
  // =======================================================================

  check(!kudaIds.includes(form1Id), "Kuda (Stage 4) does not get the Form 1 lesson");
  check(!kudaRead.text.includes(LINK_FORM1), "and the Form 1 link appears nowhere in Kuda's reply");

  const kudaTrick = await kuda.session.get(`${ADDRESS}?form=Form%201`);
  const trickIds = (kudaTrick.body?.lessons ?? []).map((l: any) => l.id);
  check(kudaTrick.status === 200 && !trickIds.includes(form1Id) && !kudaTrick.text.includes(LINK_FORM1),
    "putting ?form=Form 1 in the address changes nothing", JSON.stringify(trickIds));
  check(trickIds.includes(openId), "Kuda still gets Stage 4 — the address was simply ignored", JSON.stringify(trickIds));

  const rufaroRead = await rufaro.session.get(ADDRESS);
  const rufaroIds = (rufaroRead.body?.lessons ?? []).map((l: any) => l.id);
  check(rufaroRead.status === 200 && rufaroIds.includes(form1Id), "Rufaro (Form 1) sees the Form 1 lesson",
    JSON.stringify(rufaroIds));
  check(![openId, upcomingId, endedId, cancelledId, tomorrowId].some((id) => rufaroIds.includes(id)),
    "Rufaro gets none of the Stage 4 lessons");
  check(![LINK_OPEN, LINK_UPCOMING, LINK_ENDED, LINK_CANCELLED, LINK_TOMORROW].some((l) => rufaroRead.text.includes(l)),
    "and no Stage 4 link appears anywhere in Rufaro's reply");

  // =======================================================================
  section("Only pupils, and only active ones");
  // =======================================================================

  const teacherRead = await alpha.session.get(ADDRESS);
  check(teacherRead.status === 403, "a teacher is refused with 403 — this list is for pupils", String(teacherRead.status));
  check(!teacherRead.text.includes(LINK_OPEN), "and is sent no link");

  const brick1 = await kuda.session.get("/api/online-lessons");
  check(brick1.status === 401, "a pupil still cannot use the teacher's online-lessons address", String(brick1.status));

  await storage.updateStudent(kuda.id, { active: false } as any);
  const inactive = await kuda.session.get(ADDRESS);
  check(inactive.status === 401 && !inactive.text.includes(LINK_OPEN),
    "a deactivated pupil is refused on the very next request", String(inactive.status));
}

void runCheck(main, () => {
  console.log(`\n${"=".repeat(60)}`);
  console.log(`  ${passed} passed, ${failed} failed`);
  console.log(`${"=".repeat(60)}\n`);
  return failed === 0;
});
