// Online lessons (Brick 1): a teacher puts a live Zoom or Google Meet lesson
// on the timetable for one of their own classes.
//
// Everything here is pure — no database, no request — so the server checks what
// arrives with it and the teacher's screen checks the form with it before
// sending. Both sides therefore refuse exactly the same things.
//
// Brick 2: a learner sees TODAY's lessons for their own class on their home
// screen, with a Join button that works only around the start time. The rules
// for that window are at the bottom of this file.

import { formEnum, subjectEnum } from "./schema";
import type { ServerMessageCode } from "./server-messages";

/**
 * A lesson is either on the timetable or cancelled. Cancelling never deletes
 * the lesson: the row stays, so there is always a record of what was planned.
 */
export const ONLINE_LESSON_STATUSES = ["scheduled", "cancelled"] as const;
export type OnlineLessonStatus = (typeof ONLINE_LESSON_STATUSES)[number];

/** Longer than any real meeting link, short enough that nobody stores an essay. */
export const MAX_MEETING_LINK_LENGTH = 500;

// "zoom.us" itself, or any name ending in ".zoom.us" with a real label before
// it (us02web.zoom.us). A bare ".zoom.us" has no label and is refused.
const ZOOM_SUB_DOMAIN = /^([a-z0-9-]+\.)+zoom\.us$/;

/**
 * The meeting link, cleaned up, if it is one we accept — otherwise null.
 *
 * Accepted: https://zoom.us/…, https://<something>.zoom.us/… (such as
 * https://us02web.zoom.us/…) and https://meet.google.com/…. Nothing else.
 *
 * The link is read with the URL reader built into Node and every browser rather
 * than by comparing the start of the text. Comparing text is what lets tricks
 * through: "https://zoom.us.evil.example/" starts with "https://zoom.us", and
 * "https://zoom.us@evil.example/" actually goes to evil.example. Reading the
 * real site name out of the link closes both.
 *
 * What comes back is the link as the URL reader wrote it out, so what is stored
 * is exactly what was checked.
 */
export function cleanMeetingLink(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const text = raw.trim();
  if (text === "" || text.length > MAX_MEETING_LINK_LENGTH) return null;
  // A space inside a link is a paste gone wrong, never part of a real link.
  if (/\s/.test(text)) return null;
  // Must literally begin with https:// — no http, no javascript:, no ftp.
  if (!/^https:\/\//i.test(text)) return null;

  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return null;
  }

  if (url.protocol !== "https:") return null;
  // A name or password inside the link ("https://someone@…") is a classic way
  // to make a link look like it goes somewhere it does not.
  if (url.username || url.password) return null;
  // Zoom and Meet never need an unusual port number.
  if (url.port) return null;

  const site = url.hostname; // already lower case
  const allowed = site === "zoom.us" || ZOOM_SUB_DOMAIN.test(site) || site === "meet.google.com";
  return allowed ? url.href : null;
}

/** True for a link a teacher is allowed to save. */
export function isAllowedMeetingLink(raw: unknown): boolean {
  return cleanMeetingLink(raw) !== null;
}

// ─── Notes links ─────────────────────────────────────────────────────────────

/** Longer than any real notes link, short enough that nobody stores an essay. */
export const MAX_NOTES_LINK_LENGTH = 500;

/**
 * The two Google sites a notes link may point at, and the parts of each site
 * that hold a file. Only these parts: the rest of each site includes Google's
 * own "go to another website" address (/url?q=...), which would send a pupil
 * to any page at all with no .pdf in sight, and Google Forms, which can ask
 * pupils for their details.
 */
const NOTES_GOOGLE_PATHS: Record<string, string[]> = {
  // A file (/file/d/...), a folder (/drive/folders/...), or an older share
  // link (exactly /open, as in /open?id=...).
  "drive.google.com": ["/file/", "/drive/", "/open"],
  // A document, a set of slides, or a spreadsheet.
  "docs.google.com": ["/document/", "/presentation/", "/spreadsheets/"],
};

/**
 * The notes link, cleaned up, if it is one we accept — otherwise null.
 *
 * Accepted:
 *   * a Google Drive link — the site is exactly drive.google.com, and it is a
 *     file, a folder or a share link;
 *   * a Google Docs link  — the site is exactly docs.google.com, and it is a
 *     document, slides or a spreadsheet;
 *   * a PDF on any other site — the link's PATH ends in .pdf (capitals are
 *     fine). Only the path counts, not anything after ? or #, so
 *     ".../notes.pdf?dl=1" is a PDF but ".../view?file=notes.pdf" is not.
 *
 * What the PDF rule does NOT promise, on purpose (the school chose "any link
 * ending in .pdf"): it is a check of the LINK, not of the file. Any website is
 * allowed, and nothing opens the link to see that it really is a PDF — a page
 * at ".../login.pdf" that is really a sign-in form gets through. Teachers are
 * trusted with this; a learner only ever sees links from their own class's
 * teachers.
 *
 * Read with the URL reader, exactly like cleanMeetingLink() above, so the same
 * tricks fail: a look-alike site, a "name@" in front of the site, http, a
 * script. The names "localhost" and "*.localhost", and a bare IP address
 * written out in the link (127.0.0.1, [::1]), are refused for a PDF too. That
 * is a check of what is WRITTEN: a normal-looking name that the internet
 * happens to point at a private address (such as 10.0.0.1.nip.io) is not
 * caught, because the link is never looked up. A site name ending in a dot
 * ("localhost.") is refused: a real link never has one, and it is the way
 * round a plain comparison with "localhost".
 *
 * What comes back is the link as the URL reader wrote it out, so what is
 * stored is exactly what was checked.
 */
export function cleanNotesLink(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const text = raw.trim();
  if (text === "" || text.length > MAX_NOTES_LINK_LENGTH) return null;
  if (/\s/.test(text)) return null;
  if (!/^https:\/\//i.test(text)) return null;

  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return null;
  }

  if (url.protocol !== "https:") return null;
  if (url.username || url.password) return null;
  if (url.port) return null;

  const site = url.hostname; // already lower case
  // "localhost." and "drive.google.com." are the same sites as without the
  // dot — refuse the dotted form, so every comparison below means what it says.
  if (site.endsWith(".")) return null;

  // A Google site: only the parts that hold a file.
  const googlePaths = NOTES_GOOGLE_PATHS[site];
  if (googlePaths) {
    // The URL reader resolves a plain "/../", but NOT one written in code:
    // "/file/..%2F..%2Furl" stays as it is and would look like a file. So a
    // Google path with an encoded "/", "\" or "." in it is refused outright —
    // a real Drive or Docs link never needs one.
    if (/%(2f|5c|2e)/i.test(url.pathname)) return null;
    // An entry ending in "/" is the start of a path ("/file/..."); any other
    // entry is a whole path on its own ("/open", and nothing longer).
    const fits = googlePaths.some((p) => (p.endsWith("/") ? url.pathname.startsWith(p) : url.pathname === p));
    return fits ? url.href : null;
  }

  // Anything else must be a PDF on a real, named website.
  const isNamedSite = site.includes(".") && !site.startsWith("[") && !/^[\d.]+$/.test(site);
  if (!isNamedSite || site === "localhost" || site.endsWith(".localhost")) return null;
  return url.pathname.toLowerCase().endsWith(".pdf") ? url.href : null;
}

/** True for a notes link a teacher is allowed to save. */
export function isAllowedNotesLink(raw: unknown): boolean {
  return cleanNotesLink(raw) !== null;
}

/** A real calendar date written as YYYY-MM-DD. 2027-02-30 is refused. */
export function isLessonDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

/** A start time written as HH:MM on the 24-hour clock, as a phone's time picker gives it. */
export function isStartTime(value: unknown): value is string {
  return typeof value === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
}

/** The five things the form asks for. */
export interface OnlineLessonDetails {
  form: string;
  subject: string;
  lessonDate: string;
  startTime: string;
  meetingLink: string;
}

/** The refusals this check can give. Each is a message in shared/server-messages.ts. */
export type OnlineLessonProblem = Extract<
  ServerMessageCode,
  "chooseAClass" | "chooseALessonSubject" | "lessonDateInvalid" | "lessonTimeInvalid" | "meetingLinkNotAllowed"
>;

/**
 * Check a lesson form, field by field, and say what is wrong with the first
 * field that is wrong.
 *
 * Only the five fields are read. Anything else in the request — an author id, a
 * status — is ignored: the author comes from the login, and the status is only
 * ever changed by cancelling.
 *
 * This does NOT decide whether the class is one of the teacher's own. That
 * needs the teacher's account, so the server does it (see teacherClasses).
 */
export function checkOnlineLesson(
  body: unknown,
): { ok: true; lesson: OnlineLessonDetails } | { ok: false; problem: OnlineLessonProblem } {
  const input = (body ?? {}) as Record<string, unknown>;

  const form = formEnum.safeParse(input.form);
  if (!form.success) return { ok: false, problem: "chooseAClass" };

  const subject = subjectEnum.safeParse(input.subject);
  if (!subject.success) return { ok: false, problem: "chooseALessonSubject" };

  if (!isLessonDate(input.lessonDate)) return { ok: false, problem: "lessonDateInvalid" };
  if (!isStartTime(input.startTime)) return { ok: false, problem: "lessonTimeInvalid" };

  const meetingLink = cleanMeetingLink(input.meetingLink);
  if (!meetingLink) return { ok: false, problem: "meetingLinkNotAllowed" };

  return {
    ok: true,
    lesson: {
      form: form.data,
      subject: subject.data,
      lessonDate: input.lessonDate,
      startTime: input.startTime,
      meetingLink,
    },
  };
}

/**
 * The classes a teacher may put online lessons on: the ones an administrator
 * ticked for them on the Staff screen. Nothing else.
 *
 * This applies to administrators too. An older account with no list saved
 * (NULL) has NO classes here — not every class — so it never gets more access
 * by accident. An administrator ticks their own classes on the Staff screen.
 * Anything in the list that is not one of the school's six classes is dropped.
 */
export function teacherClasses(teacher: { assignedClasses?: string[] | null }): string[] {
  const list = Array.isArray(teacher.assignedClasses) ? teacher.assignedClasses : [];
  return formEnum.options.filter((c) => list.includes(c));
}

// ─── Brick 2: what a learner sees ────────────────────────────────────────────
//
// A lesson has a start time but no end time. So the Join button follows a
// simple rule: it works from 10 minutes BEFORE the start until 60 minutes
// AFTER it. After that the lesson drops off the learner's screen.
//
// Change these two numbers to change the window everywhere.

/** How many minutes before the start the Join button starts working. */
export const JOIN_OPENS_MINUTES_BEFORE = 10;
/** How many minutes after the start the lesson is treated as over. */
export const LESSON_LENGTH_MINUTES = 60;

/**
 * The school is in Mozambique: Central Africa Time, always UTC+2 (there is no
 * summer time). The same rule as server/streaks.ts and server/xp.ts.
 */
const SCHOOL_UTC_OFFSET_MS = 2 * 60 * 60 * 1000;

/** "Now" at the school: today's date (YYYY-MM-DD) and minutes since midnight. */
export interface SchoolClock {
  date: string;
  minutes: number;
}

/**
 * Turn a moment (milliseconds, as Date.now() gives) into the school's own date
 * and time. The server passes its own clock in — a phone's clock is never
 * trusted to decide when a lesson opens.
 */
export function schoolClock(ms: number): SchoolClock {
  const shifted = new Date(ms + SCHOOL_UTC_OFFSET_MS);
  return {
    date: shifted.toISOString().slice(0, 10),
    minutes: shifted.getUTCHours() * 60 + shifted.getUTCMinutes(),
  };
}

/** "14:30" → 870 (minutes since midnight). */
function minutesOf(startTime: string): number {
  const [hours, minutes] = startTime.split(":").map(Number);
  return hours * 60 + minutes;
}

/**
 * Where a lesson is, right now, for a learner:
 *
 *   "notToday" — it is on another day, so it is not shown at all;
 *   "upcoming" — today, but more than 10 minutes away: show the start time only;
 *   "open"     — from 10 minutes before the start until 60 minutes after: Join;
 *   "ended"    — 60 minutes or more after the start: not shown any more.
 *
 * Example, for a 14:30 lesson: upcoming until 14:19, open from 14:20 to 15:29,
 * ended from 15:30.
 */
export type LessonJoinState = "notToday" | "upcoming" | "open" | "ended";

export function lessonJoinState(
  lesson: { lessonDate: string; startTime: string },
  now: SchoolClock,
): LessonJoinState {
  if (lesson.lessonDate !== now.date) return "notToday";
  const start = minutesOf(lesson.startTime);
  if (now.minutes < start - JOIN_OPENS_MINUTES_BEFORE) return "upcoming";
  if (now.minutes < start + LESSON_LENGTH_MINUTES) return "open";
  return "ended";
}

/**
 * One lesson on a learner's home screen. Only what the card shows.
 *
 * `meetingLink` is there ONLY while the lesson is open. Before that the link
 * is not sent to the phone at all, so the 10-minute rule cannot be got round
 * by looking inside the page.
 */
export interface TodaysLesson {
  id: number;
  subject: string;
  startTime: string;
  state: "upcoming" | "open";
  meetingLink?: string;
  /**
   * The lesson's notes, when the teacher has added some. Unlike the meeting
   * link this is sent whether or not the lesson is open yet: notes are for
   * reading before, during and after the lesson.
   */
  notesLink?: string;
}
