// Online lessons (Brick 1): a teacher puts a live Zoom or Google Meet lesson
// on the timetable for one of their own classes.
//
// Everything here is pure — no database, no request — so the server checks what
// arrives with it and the teacher's screen checks the form with it before
// sending. Both sides therefore refuse exactly the same things.
//
// Learners do not see these lessons yet. That is Brick 2.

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
