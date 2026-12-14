// Online Lessons (Brick 1): a teacher puts a live Zoom or Google Meet lesson on
// the timetable for one of their own classes, changes it, or cancels it.
//
// Built for a phone first: one column, one short form, big buttons, and the
// phone's own date and time pickers. Pupils of the class see each lesson on
// their home screen on the day (Brick 2). Each lesson can carry a notes link,
// added, changed or removed from its card (LessonNotes, below).
//
// The screen is tidiness; the server is the lock. Every rule here (own classes
// only, Zoom or Meet links only, never deleted) is enforced again in
// server/routes.ts, whatever this page sends.

import { useEffect, useState } from "react";
import { useLocation, Link } from "wouter";
import { useQuery, useMutation } from "@tanstack/react-query";
import { ArrowLeft, Loader2, Pencil, XCircle, ExternalLink, MonitorPlay, FileText, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { ThemeToggle } from "@/components/theme-toggle";
import { QueryError } from "@/components/QueryError";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/lib/auth";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { serverMessage, SUBJECT_CODES, subjectName, useLanguage, useT, type Translation } from "@/lib/i18n";
import { checkOnlineLesson, cleanNotesLink, isAllowedNotesLink, type OnlineLessonDetails } from "@shared/online-lessons";
import type { OnlineLesson } from "@shared/schema";
import logoPath from "@assets/logo.webp";

const QUERY_KEY = ["/api/online-lessons"];

interface OnlineLessonsReply {
  success: boolean;
  classes: string[];
  lessons: OnlineLesson[];
}

const EMPTY_FORM: OnlineLessonDetails = { form: "", subject: "", lessonDate: "", startTime: "", meetingLink: "" };

/** Today as YYYY-MM-DD on this phone, to split "coming up" from "earlier". */
function todayText(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** "Fri 15 Jan 2027" in the reader's language. The stored text is never changed. */
function showDate(date: string, language: string): string {
  const parsed = new Date(`${date}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return date;
  return parsed.toLocaleDateString(language === "pt" ? "pt-PT" : "en-GB", {
    weekday: "short", day: "numeric", month: "short", year: "numeric",
  });
}

/**
 * The server's refusal, in the reader's language.
 *
 * apiRequest() throws "400: {json}" for a refusal. The reply carries a `code`
 * (say() in server-messages), which is looked up in the dictionary so a
 * Portuguese reader is answered in Portuguese.
 */
function refusalText(t: Translation, error: unknown, fallback: string): string {
  const raw = error instanceof Error ? error.message : "";
  const at = raw.indexOf(":");
  const body = at >= 0 ? raw.slice(at + 1).trim() : "";
  if (body.startsWith("{")) {
    try {
      return serverMessage(t, JSON.parse(body), fallback);
    } catch {
      // Not JSON after all: fall through.
    }
  }
  return fallback;
}

export default function TeacherOnlineLessons() {
  const t = useT();
  const { language } = useLanguage();
  const { toast } = useToast();
  const { teacher } = useAuth();
  const [, setLocation] = useLocation();

  // The form: empty to add a lesson, or filled in from one being changed.
  const [details, setDetails] = useState<OnlineLessonDetails>(EMPTY_FORM);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    if (!teacher) setLocation("/teacher/login");
  }, [teacher, setLocation]);

  const { data, isLoading, isError, error, refetch } = useQuery<OnlineLessonsReply>({
    queryKey: QUERY_KEY,
    enabled: !!teacher,
  });

  const classes = data?.classes ?? [];
  const lessons = data?.lessons ?? [];
  const today = todayText();
  // The server sends them soonest first. Earlier ones are shown newest first.
  const comingUp = lessons.filter((l) => l.lessonDate >= today);
  const earlier = lessons.filter((l) => l.lessonDate < today).reverse();

  const set = (field: keyof OnlineLessonDetails) => (value: string) => {
    setDetails((prev) => ({ ...prev, [field]: value }));
    setProblem(null);
  };

  function startEditing(lesson: OnlineLesson) {
    setEditingId(lesson.id);
    setDetails({
      form: lesson.form, subject: lesson.subject, lessonDate: lesson.lessonDate,
      startTime: lesson.startTime, meetingLink: lesson.meetingLink,
    });
    setProblem(null);
    // On a phone the form is above the list, out of sight.
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function stopEditing() {
    setEditingId(null);
    setDetails(EMPTY_FORM);
    setProblem(null);
  }

  const save = useMutation({
    mutationFn: async (lesson: OnlineLessonDetails) => {
      const res = editingId === null
        ? await apiRequest("POST", "/api/online-lessons", lesson)
        : await apiRequest("PUT", `/api/online-lessons/${editingId}`, lesson);
      return res.json();
    },
    onSuccess: () => {
      toast({ title: editingId === null ? t.onlineLessons.saved : t.onlineLessons.changed });
      stopEditing();
      queryClient.invalidateQueries({ queryKey: QUERY_KEY });
    },
    onError: (err) => setProblem(refusalText(t, err, t.onlineLessons.couldNotSave)),
  });

  const cancel = useMutation({
    mutationFn: async (id: number) => (await apiRequest("POST", `/api/online-lessons/${id}/cancel`, {})).json(),
    onSuccess: (_reply, id) => {
      toast({ title: t.onlineLessons.cancelledToast });
      if (editingId === id) stopEditing();
      queryClient.invalidateQueries({ queryKey: QUERY_KEY });
    },
    onError: (err) =>
      toast({ title: refusalText(t, err, t.onlineLessons.couldNotSave), variant: "destructive" }),
  });

  function submit(event: React.FormEvent) {
    event.preventDefault();
    // The same check the server makes, so a mistake is caught before sending.
    const checked = checkOnlineLesson(details);
    if (!checked.ok) {
      setProblem(t.server[checked.problem]);
      return;
    }
    save.mutate(checked.lesson);
  }

  if (!teacher) return null;

  return (
    <div className="min-h-screen bg-background">
      <header className="sticky top-0 z-50 w-full border-b bg-background/95 backdrop-blur">
        <div className="container mx-auto flex h-16 items-center justify-between gap-4 px-4">
          <Link href="/teacher/dashboard" className="flex items-center gap-2">
            <ArrowLeft className="h-4 w-4" />
            <span className="text-sm">{t.submit.backToDashboard}</span>
          </Link>
          <div className="flex items-center gap-3">
            <img src={logoPath} alt="On Point" className="h-8 w-auto" />
            <ThemeToggle />
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-xl px-4 py-6 space-y-6">
        <div>
          <h1 className="text-2xl font-bold">{t.onlineLessons.title}</h1>
          <p className="text-muted-foreground">{t.onlineLessons.subtitle}</p>
          <p className="text-sm text-muted-foreground mt-1">{t.onlineLessons.learnersNote}</p>
        </div>

        {isLoading && (
          <div className="flex justify-center py-10">
            <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
          </div>
        )}

        {isError && <QueryError error={error} onRetry={() => refetch()} variant="page" />}

        {data && classes.length === 0 && (
          <Card>
            <CardContent className="py-6" data-testid="text-no-classes">
              {t.onlineLessons.noClasses}
            </CardContent>
          </Card>
        )}

        {data && classes.length > 0 && (
          <Card>
            <CardHeader>
              <CardTitle className="text-lg">
                {editingId === null ? t.onlineLessons.addTitle : t.onlineLessons.editTitle}
              </CardTitle>
            </CardHeader>
            <CardContent>
              <form onSubmit={submit} className="space-y-4" noValidate>
                <div className="space-y-1.5">
                  <Label htmlFor="online-class">{t.onlineLessons.classLabel}</Label>
                  <Select value={details.form} onValueChange={set("form")}>
                    <SelectTrigger id="online-class" className="h-12 text-base" data-testid="select-online-class">
                      <SelectValue placeholder={t.onlineLessons.choose} />
                    </SelectTrigger>
                    <SelectContent>
                      {classes.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="online-subject">{t.onlineLessons.subjectLabel}</Label>
                  <Select value={details.subject} onValueChange={set("subject")}>
                    <SelectTrigger id="online-subject" className="h-12 text-base" data-testid="select-online-subject">
                      <SelectValue placeholder={t.onlineLessons.choose} />
                    </SelectTrigger>
                    <SelectContent>
                      {SUBJECT_CODES.map((code) => (
                        <SelectItem key={code} value={code}>{subjectName(t, code)}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="online-date">{t.onlineLessons.dateLabel}</Label>
                    <Input
                      id="online-date" type="date" className="h-12 text-base"
                      value={details.lessonDate} onChange={(e) => set("lessonDate")(e.target.value)}
                      data-testid="input-online-date"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="online-time">{t.onlineLessons.timeLabel}</Label>
                    <Input
                      id="online-time" type="time" className="h-12 text-base"
                      value={details.startTime} onChange={(e) => set("startTime")(e.target.value)}
                      data-testid="input-online-time"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="online-link">{t.onlineLessons.linkLabel}</Label>
                  <Input
                    id="online-link" type="url" inputMode="url" autoComplete="off" autoCapitalize="none"
                    spellCheck={false} placeholder="https://" className="h-12 text-base"
                    value={details.meetingLink} onChange={(e) => set("meetingLink")(e.target.value)}
                    data-testid="input-online-link"
                  />
                  <p className="text-sm text-muted-foreground">{t.onlineLessons.linkHint}</p>
                </div>

                {problem && (
                  <p role="alert" className="text-sm font-medium text-destructive" data-testid="text-online-problem">
                    {problem}
                  </p>
                )}

                <Button type="submit" size="lg" className="w-full h-12 text-base" disabled={save.isPending}
                  data-testid="button-save-online-lesson">
                  {save.isPending && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
                  {editingId === null ? t.onlineLessons.save : t.onlineLessons.saveChanges}
                </Button>
                {editingId !== null && (
                  <Button type="button" variant="outline" size="lg" className="w-full h-12 text-base"
                    onClick={stopEditing} data-testid="button-stop-editing">
                    {t.onlineLessons.stopEditing}
                  </Button>
                )}
              </form>
            </CardContent>
          </Card>
        )}

        {data && classes.length > 0 && lessons.length === 0 && (
          <p className="text-center text-muted-foreground py-4">{t.onlineLessons.noLessons}</p>
        )}

        {comingUp.length > 0 && (
          <LessonList title={t.onlineLessons.comingUp} lessons={comingUp} language={language}
            onEdit={startEditing} onCancel={(id) => cancel.mutate(id)} cancelling={cancel.isPending} />
        )}
        {earlier.length > 0 && (
          <LessonList title={t.onlineLessons.earlier} lessons={earlier} language={language}
            onEdit={startEditing} onCancel={(id) => cancel.mutate(id)} cancelling={cancel.isPending} />
        )}
      </main>
    </div>
  );
}

function LessonList({
  title, lessons, language, onEdit, onCancel, cancelling,
}: {
  title: string;
  lessons: OnlineLesson[];
  language: string;
  onEdit: (lesson: OnlineLesson) => void;
  onCancel: (id: number) => void;
  cancelling: boolean;
}) {
  const t = useT();
  return (
    <section className="space-y-3">
      <h2 className="text-lg font-semibold">{title}</h2>
      {lessons.map((lesson) => {
        const cancelled = lesson.status === "cancelled";
        return (
          <Card key={lesson.id} className={cancelled ? "opacity-70" : undefined} data-testid={`card-online-lesson-${lesson.id}`}>
            <CardContent className="py-4 space-y-3">
              <div className="flex items-start gap-3">
                <div className="p-2 rounded-md bg-primary/10 shrink-0">
                  <MonitorPlay className="h-5 w-5 text-primary" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className={`font-semibold ${cancelled ? "line-through" : ""}`}>
                    {lesson.form} · {subjectName(t, lesson.subject)}
                  </p>
                  <p className="text-sm text-muted-foreground">
                    {showDate(lesson.lessonDate, language)} · {lesson.startTime}
                  </p>
                </div>
                {cancelled && <Badge variant="destructive">{t.onlineLessons.cancelledBadge}</Badge>}
              </div>

              {!cancelled && (
                // Stacked on a phone, so each button is a full-width thumb target.
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  <Button asChild variant="outline" className="h-11">
                    <a href={lesson.meetingLink} target="_blank" rel="noopener noreferrer"
                      data-testid={`link-online-lesson-${lesson.id}`}>
                      <ExternalLink className="h-4 w-4 mr-1" />
                      {t.onlineLessons.openLink}
                    </a>
                  </Button>
                  <Button variant="outline" className="h-11" onClick={() => onEdit(lesson)}
                    data-testid={`button-edit-online-lesson-${lesson.id}`}>
                    <Pencil className="h-4 w-4 mr-1" />
                    {t.onlineLessons.edit}
                  </Button>
                  <AlertDialog>
                    <AlertDialogTrigger asChild>
                      <Button variant="outline" className="h-11 text-destructive" disabled={cancelling}
                        data-testid={`button-cancel-online-lesson-${lesson.id}`}>
                        <XCircle className="h-4 w-4 mr-1" />
                        {t.onlineLessons.cancelLesson}
                      </Button>
                    </AlertDialogTrigger>
                    <AlertDialogContent>
                      <AlertDialogHeader>
                        <AlertDialogTitle>{t.onlineLessons.cancelConfirmTitle}</AlertDialogTitle>
                        <AlertDialogDescription>{t.onlineLessons.cancelConfirmBody}</AlertDialogDescription>
                      </AlertDialogHeader>
                      <AlertDialogFooter>
                        <AlertDialogCancel>{t.onlineLessons.keepLesson}</AlertDialogCancel>
                        <AlertDialogAction onClick={() => onCancel(lesson.id)}
                          data-testid={`button-confirm-cancel-${lesson.id}`}>
                          {t.onlineLessons.yesCancel}
                        </AlertDialogAction>
                      </AlertDialogFooter>
                    </AlertDialogContent>
                  </AlertDialog>
                </div>
              )}

              {!cancelled && <LessonNotes lesson={lesson} />}
            </CardContent>
          </Card>
        );
      })}
    </section>
  );
}

/**
 * The notes row on one lesson's card: add, change or remove a notes link.
 *
 * With no notes: one "Add notes" button. Tapping it (or "Change notes") opens
 * a link box with Save and Cancel underneath. With notes: Open, Change and
 * Remove. Removing needs no "are you sure?" — a link can simply be added again.
 *
 * The link is checked here with the server's own rule, so a mistake is caught
 * before sending — but the server checks it again whatever this sends.
 */
function LessonNotes({ lesson }: { lesson: OnlineLesson }) {
  const t = useT();
  const { toast } = useToast();
  const [editing, setEditing] = useState(false);
  const [link, setLink] = useState("");
  const [problem, setProblem] = useState<string | null>(null);

  const hasNotes = isAllowedNotesLink(lesson.notesLink);

  // One request for all three jobs: a link adds or changes, null removes.
  const saveNotes = useMutation({
    mutationFn: async (notesLink: string | null) =>
      (await apiRequest("PUT", `/api/online-lessons/${lesson.id}/notes`, { notesLink })).json(),
    onSuccess: (reply: { lesson?: OnlineLesson }, notesLink) => {
      // Put the saved lesson on the card straight away, from the server's own
      // reply, so "Open notes" never opens the OLD link while the list reloads.
      const saved = reply?.lesson;
      if (saved) {
        queryClient.setQueryData<OnlineLessonsReply>(QUERY_KEY, (old) =>
          old ? { ...old, lessons: old.lessons.map((l) => (l.id === saved.id ? saved : l)) } : old);
      }
      toast({ title: notesLink === null ? t.onlineLessons.notesRemoved : t.onlineLessons.notesSaved });
      stopEditing();
      queryClient.invalidateQueries({ queryKey: QUERY_KEY });
    },
    onError: (err) => setProblem(refusalText(t, err, t.onlineLessons.couldNotSave)),
  });

  function startEditing() {
    setLink(lesson.notesLink ?? "");
    setProblem(null);
    setEditing(true);
  }

  // Closing the box also clears any red message, so it is not left showing
  // under the Open / Change / Remove buttons when nothing is wrong any more.
  function stopEditing() {
    setEditing(false);
    setProblem(null);
  }

  function submit(event: React.FormEvent) {
    event.preventDefault();
    // An empty box means "no notes". On a lesson that has some, that is a
    // remove — the same as the Remove button. With none, there is nothing to do.
    if (link.trim() === "") {
      if (hasNotes) saveNotes.mutate(null);
      else stopEditing();
      return;
    }
    const cleaned = cleanNotesLink(link);
    if (!cleaned) {
      setProblem(t.server.notesLinkNotAllowed);
      return;
    }
    saveNotes.mutate(cleaned);
  }

  if (editing) {
    return (
      <form onSubmit={submit} className="space-y-2 border-t pt-3" noValidate>
        <Label htmlFor={`notes-link-${lesson.id}`}>{t.onlineLessons.notesLabel}</Label>
        <Input
          id={`notes-link-${lesson.id}`} type="url" inputMode="url" autoComplete="off" autoCapitalize="none"
          spellCheck={false} placeholder="https://" className="h-12 text-base"
          value={link} onChange={(e) => { setLink(e.target.value); setProblem(null); }}
          data-testid={`input-notes-link-${lesson.id}`}
        />
        <p className="text-sm text-muted-foreground">{t.onlineLessons.notesHint}</p>
        {problem && (
          <p role="alert" className="text-sm font-medium text-destructive" data-testid={`text-notes-problem-${lesson.id}`}>
            {problem}
          </p>
        )}
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <Button type="submit" className="h-11" disabled={saveNotes.isPending}
            data-testid={`button-save-notes-${lesson.id}`}>
            {saveNotes.isPending && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
            {t.onlineLessons.saveNotes}
          </Button>
          <Button type="button" variant="outline" className="h-11" onClick={stopEditing}
            data-testid={`button-cancel-notes-${lesson.id}`}>
            {t.onlineLessons.dontSaveNotes}
          </Button>
        </div>
      </form>
    );
  }

  if (!hasNotes) {
    return (
      <div className="border-t pt-3">
        <Button variant="outline" className="h-11 w-full" onClick={startEditing}
          data-testid={`button-add-notes-${lesson.id}`}>
          <FileText className="h-4 w-4 mr-1" />
          {t.onlineLessons.addNotes}
        </Button>
      </div>
    );
  }

  return (
    <div className="border-t pt-3 space-y-2">
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        <Button asChild variant="outline" className="h-11">
          <a href={lesson.notesLink!} target="_blank" rel="noopener noreferrer"
            data-testid={`link-notes-${lesson.id}`}>
            <FileText className="h-4 w-4 mr-1" />
            {t.onlineLessons.openNotes}
          </a>
        </Button>
        {/* Not while a remove is on its way: when it finished it would close
            the box the teacher had just opened, and lose what they typed. */}
        <Button variant="outline" className="h-11" onClick={startEditing} disabled={saveNotes.isPending}
          data-testid={`button-change-notes-${lesson.id}`}>
          <Pencil className="h-4 w-4 mr-1" />
          {t.onlineLessons.changeNotes}
        </Button>
        <Button variant="outline" className="h-11 text-destructive" disabled={saveNotes.isPending}
          onClick={() => saveNotes.mutate(null)} data-testid={`button-remove-notes-${lesson.id}`}>
          <Trash2 className="h-4 w-4 mr-1" />
          {t.onlineLessons.removeNotes}
        </Button>
      </div>
      {problem && (
        <p role="alert" className="text-sm font-medium text-destructive" data-testid={`text-notes-problem-${lesson.id}`}>
          {problem}
        </p>
      )}
    </div>
  );
}
