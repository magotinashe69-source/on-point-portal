// "Today's lessons" on the learner's home screen (online lessons, Brick 2).
//
// Shows the live Zoom / Google Meet lessons the pupil's class has TODAY. The
// server decides everything — which class, which lessons, and whether each one
// is open yet — using its own clock. This screen only draws what it is sent:
//
//   * not open yet  → "Starts at 14:30", with no button;
//   * open          → one big Join button that opens the meeting in one tap;
//   * over          → the server stops sending it, so it drops off the card.
//
// The list is asked for again every 30 seconds, so the button switches on (and
// the lesson drops off) without the pupil having to reload the page.

import { useQuery } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { QueryError } from "@/components/QueryError";
import { subjectName, useT } from "@/lib/i18n";
import { isAllowedMeetingLink, isAllowedNotesLink, type TodaysLesson } from "@shared/online-lessons";
import { Loader2, Video, Clock, FileText } from "lucide-react";

/** How often to ask the server again, in milliseconds. */
const REFRESH_EVERY_MS = 30_000;

export function TodaysLessons() {
  const t = useT();

  // No pupil id in the address on purpose: the server reads the class from the
  // pupil's own login. The cache is cleared when the signed-in person changes
  // (see lib/auth.tsx), so one pupil never sees another's list.
  const { data, isLoading, isError, error, refetch } = useQuery<{ success: boolean; lessons: TodaysLesson[] }>({
    queryKey: ["/api/student/online-lessons/today"],
    refetchInterval: REFRESH_EVERY_MS,
  });

  const lessons = data?.lessons ?? [];

  return (
    <Card className="mb-6" data-testid="todays-lessons">
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2 text-lg">
          <Video className="h-5 w-5 text-primary" />
          {t.studentDash.todaysLessons}
        </CardTitle>
      </CardHeader>
      <CardContent>
        {isLoading ? (
          <div className="flex justify-center py-4">
            <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
          </div>
        ) : isError ? (
          // A failed load must never look like "no lessons today".
          <QueryError
            error={error}
            what={t.errors.thing.yourLessons}
            role="student"
            onRetry={() => refetch()}
            data-testid="todays-lessons-load-error"
          />
        ) : lessons.length === 0 ? (
          <p className="text-muted-foreground" data-testid="text-no-lessons-today">
            {t.studentDash.noLessonsToday}
          </p>
        ) : (
          <ul className="space-y-3">
            {lessons.map((lesson) => (
              <LessonRow key={lesson.id} lesson={lesson} />
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

/** One lesson: subject, start time, and either Join or "Starts at …". */
function LessonRow({ lesson }: { lesson: TodaysLesson }) {
  const t = useT();
  // Only a lesson the server says is open, with a link that passes the same
  // check the server uses, ever becomes a working button.
  const canJoin = lesson.state === "open" && isAllowedMeetingLink(lesson.meetingLink);
  // The same for notes: only a link that passes the server's own check.
  const hasNotes = isAllowedNotesLink(lesson.notesLink);

  return (
    <li className="rounded-lg border p-4" data-testid={`todays-lesson-${lesson.id}`}>
      <div className="flex items-baseline justify-between gap-3 mb-3">
        <span className="font-semibold text-base">{subjectName(t, lesson.subject)}</span>
        <span className="text-muted-foreground tabular-nums">{lesson.startTime}</span>
      </div>

      {canJoin ? (
        <Button asChild size="lg" className="w-full h-14 text-lg">
          <a
            href={lesson.meetingLink}
            target="_blank"
            rel="noopener noreferrer"
            data-testid={`button-join-${lesson.id}`}
          >
            <Video className="h-5 w-5 mr-2" />
            {t.studentDash.join}
          </a>
        </Button>
      ) : (
        <div className="rounded-md bg-muted px-4 py-3" data-testid={`text-starts-at-${lesson.id}`}>
          <p className="flex items-center gap-2 font-medium">
            <Clock className="h-4 w-4" />
            {t.studentDash.startsAt(lesson.startTime)}
          </p>
          <p className="text-sm text-muted-foreground mt-1">{t.studentDash.joinOpensNote}</p>
        </div>
      )}

      {/* The lesson's notes, if the teacher added some. Shown before the
          lesson opens too: notes are for reading before, during and after. */}
      {hasNotes && (
        <Button asChild variant="outline" size="lg" className="w-full h-12 mt-2 text-base">
          <a
            href={lesson.notesLink}
            target="_blank"
            rel="noopener noreferrer"
            data-testid={`button-notes-${lesson.id}`}
          >
            <FileText className="h-5 w-5 mr-2" />
            {t.studentDash.notes}
          </a>
        </Button>
      )}
    </li>
  );
}
