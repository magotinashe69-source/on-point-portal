import { useEffect } from "react";
import { useLocation, Link } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { useAuth } from "@/lib/auth";
import { QueryError } from "@/components/QueryError";
import { ThemeToggle } from "@/components/theme-toggle";
import { LanguageToggle } from "@/components/language-toggle";
import { ChangePasswordDialog } from "@/components/ChangePasswordDialog";
import { longDate, useT } from "@/lib/i18n";
import { 
  LogOut, 
  FileText, 
  Clock, 
  CheckCircle, 
  ArrowRight,
  BookOpen,
  Loader2,
  Calendar,
  Library,
  AlertTriangle,
  TrendingUp,
  Bell,
  Video,
  Map,
  CircleDot,
  Target, Sparkles, Award } from "lucide-react";
import type { Assignment, Announcement } from "@shared/schema";
import { isPrimaryForm } from "@shared/schema";
import { XpLevelBar } from "@/components/XpLevelBar";
import { StreakFlame } from "@/components/StreakFlame";
import { ErrorBoundary } from "@/components/ErrorBoundary";
// Offline mode: what is waiting to be sent, and the homework kept on this phone.
import { SyncStatus } from "@/components/SyncStatus";
import { HomeworkStatus } from "@/components/HomeworkStatus";
import { homeworkStatus, waitingFor } from "@shared/offline";
import { useOutbox, useSavedPapers } from "@/hooks/use-offline";
import { recentlySent } from "@/lib/outbox";
import { removePaper } from "@/lib/offline-db";
import { TodaysLessons } from "@/components/TodaysLessons";
import { TutorHelper } from "@/components/TutorHelper";
import logoPath from "@assets/logo.webp";

interface EnrichedSubmission {
  id: number;
  assignmentId: number;
  studentId: number;
  status: string;
  submittedAt: string;
  studentName?: string;
  assignmentTitle?: string;
  totalMarks?: number;
}

import { MasteryMap } from "@/components/MasteryMap";
import { type MasteryMap as MasteryMapData } from "@shared/mastery";
import { type Certificate as CertificateRow } from "@shared/certificates";

export default function StudentDashboard() {
  const [, setLocation] = useLocation();
  const { student, logout } = useAuth();

  useEffect(() => {
    if (!student) {
      setLocation("/student/login");
    }
  }, [student, setLocation]);

  const { data: assignments, isLoading: assignmentsLoading, isError: assignmentsFailed, error: assignmentsError, refetch: refetchAssignments } = useQuery<Assignment[]>({
    queryKey: ["/api/assignments", { form: student?.form, studentId: student?.id }],
    enabled: !!student,
  });

  const { data: submissions, isLoading: submissionsLoading, isError: submissionsFailed, error: submissionsError, refetch: refetchSubmissions } = useQuery<EnrichedSubmission[]>({
    queryKey: ["/api/submissions", { studentId: student?.id }],
    enabled: !!student,
  });

  interface StudentStats {
    completed: number;
    pending: number;
    averageScore: number;
    totalSubmissions: number;
    xp?: {
      totalXp: number;
      level: number;
      xpIntoLevel: number;
      xpForNextLevel: number;
      progressPercent: number;
    };
    streak?: {
      current: number;
      longest: number;
      freezes: number;
      maxFreezes: number;
      notice: { type: string; message: string } | null;
    };
  }

  const { data: statsData, isLoading: statsLoading } = useQuery<{ success: boolean; stats: StudentStats }>({
    queryKey: ["/api/students", student?.id, "stats"],
    enabled: !!student,
  });

  // The child's own skills, worked out from marks already stored. Nothing here
  // marks anything — it reads what has already happened and groups it by topic.
  const { data: masteryData, isLoading: masteryLoading } = useQuery<{
    success: boolean; mastery: MasteryMapData;
  }>({
    queryKey: ["/api/students", student?.id, "mastery"],
    enabled: !!student,
  });

  // Certificates. Asking for them is also what EARNS any milestone newly
  // reached — the server works them out on read — so this one query both shows
  // and awards, without marking, XP or streaks being touched.
  const { data: certificatesData } = useQuery<{ success: boolean; certificates: CertificateRow[] }>({
    queryKey: ["/api/students", student?.id, "certificates"],
    enabled: !!student,
  });

  const { data: announcements } = useQuery<Announcement[]>({
    queryKey: ["/api/announcements", { form: student?.form }],
    enabled: !!student,
  });

  const t = useT();

  const { items: outboxItems } = useOutbox(student?.id);
  const savedPapers = useSavedPapers(student?.id);

  // Homework the school already has is of no more use on this phone. Usually it
  // went from here, but it may have been handed in from another phone.
  useEffect(() => {
    if (!student || !submissions) return;
    const atSchool = new Set(submissions.map((s) => s.assignmentId));
    savedPapers
      .filter((p) => atSchool.has(p.assignmentId))
      .forEach((p) => { void removePaper(student.id, p.assignmentId).catch(() => { /* tidying only */ }); });
  }, [student, submissions, savedPapers]);

  const handleLogout = () => {
    logout();
    setLocation("/");
  };

  if (!student) return null;

  const submittedAssignmentIds = new Set([
    ...(submissions ?? []).map(s => s.assignmentId),
    // Sent a moment ago, before the list above has been asked for again.
    ...recentlySent(student.id).map(s => s.assignmentId),
  ]);
  // With no list from the school, show the homework kept on this phone. It is
  // never shown as "no homework", which would be untrue.
  const showingSavedOnly = !assignments && !assignmentsLoading;
  const homeworkList = assignments ?? (showingSavedOnly ? savedPapers.map(p => p.assignment as Assignment) : []);
  const pendingAssignments = homeworkList.filter(a => !submittedAssignmentIds.has(a.id));
  const hasSavedAnswers = (assignmentId: number) =>
    !!savedPapers.find(p => p.assignmentId === assignmentId)?.draft?.some(a => a.answerText.trim());
  const markedSubmissions = submissions?.filter(s => s.status === "MARKED") || [];
  const pendingSubmissions = submissions?.filter(s => s.status === "SUBMITTED") || [];

  const isOverdue = (dueDate: string) => new Date(dueDate) < new Date();
  const isDueSoon = (dueDate: string) => {
    const due = new Date(dueDate);
    const now = new Date();
    const diffDays = (due.getTime() - now.getTime()) / (1000 * 60 * 60 * 24);
    return diffDays <= 2 && diffDays >= 0;
  };

  const getPriorityBadge = (priority: string | null) => {
    switch (priority) {
      case "urgent": return <Badge variant="destructive">{t.studentDash.urgent}</Badge>;
      case "important": return <Badge className="bg-orange-500">{t.studentDash.important}</Badge>;
      default: return null;
    }
  };

  return (
    <div className="min-h-screen bg-background">
      <header className="sticky top-0 z-50 w-full border-b bg-background/95 backdrop-blur">
        <div className="container mx-auto flex h-16 items-center justify-between gap-4 px-4">
          <div className="flex items-center gap-3">
            <img src={logoPath} alt="On Point" className="h-10 w-auto" />
            <span className="font-semibold text-primary hidden sm:block">{t.studentDash.portal}</span>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-sm text-muted-foreground hidden md:block">
              {student.fullName} ({student.form})
            </span>
            <LanguageToggle />
            <ThemeToggle />
            <ChangePasswordDialog />
            <Button variant="outline" size="sm" onClick={handleLogout} data-testid="button-logout">
              <LogOut className="h-4 w-4 mr-2" />
              {t.common.logout}
            </Button>
          </div>
        </div>
      </header>

      <main className="container mx-auto px-4 py-8">
        <div className="mb-6">
          <h1 className="text-3xl font-bold mb-2">Welcome, {student.fullName}!</h1>
          <p className="text-muted-foreground">{student.form} - ID: {student.studentId}</p>
        </div>

        {/* The homework helper: a friendly owl that invites one schoolwork
            question. Shows itself only for Stage 3 and up, and only when the
            school has switched the AI on. */}
        <ErrorBoundary label="tutor-helper">
          <TutorHelper form={student.form} />
        </ErrorBoundary>

        {/* Today's live online lessons for this pupil's class, with a Join
            button that works from 10 minutes before the start. */}
        <ErrorBoundary label="todays-lessons">
          <TodaysLessons />
        </ErrorBoundary>

        {/* Work answered with no signal, and how far it has got. Shows nothing
            at all on an ordinary connected day. The sending itself is started
            in App.tsx, so it runs whichever page the child is on. */}
        <ErrorBoundary label="sync-status">
          <SyncStatus studentId={student.id} />
        </ErrorBoundary>

        {/* Level + XP progress with the daily streak flame beside it. Both come
            from the stats already loaded above, so this adds no extra request.
            Shows zeroed values until stats arrive. */}
        <ErrorBoundary label="xp-streak">
          <div className="flex flex-col sm:flex-row sm:items-start gap-3">
            <div className="flex-1 min-w-0">
              <XpLevelBar
                level={statsData?.stats?.xp?.level ?? 0}
                xpIntoLevel={statsData?.stats?.xp?.xpIntoLevel ?? 0}
                xpForNextLevel={statsData?.stats?.xp?.xpForNextLevel ?? 500}
                progressPercent={statsData?.stats?.xp?.progressPercent ?? 0}
              />
            </div>
            <StreakFlame
              current={statsData?.stats?.streak?.current ?? 0}
              freezes={statsData?.stats?.streak?.freezes ?? 0}
              maxFreezes={statsData?.stats?.streak?.maxFreezes ?? 2}
            />
          </div>

          {/* A gentle one-time note when a freeze saved the streak, a milestone
              was reached, or a lost streak needs an encouraging nudge. */}
          {statsData?.stats?.streak?.notice && (
            <div
              className="mb-6 -mt-2 rounded-xl border px-4 py-3 text-sm font-medium bg-muted/40"
              data-testid="streak-notice"
            >
              {statsData.stats.streak.notice.message}
            </div>
          )}
        </ErrorBoundary>

        <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-4 mb-8">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between gap-2 pb-2">
              <CardTitle className="text-sm font-medium">{t.studentDash.available}</CardTitle>
              <BookOpen className="h-4 w-4 text-muted-foreground" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold">
                {assignmentsLoading ? <Loader2 className="h-6 w-6 animate-spin" /> : pendingAssignments.length}
              </div>
              <p className="text-xs text-muted-foreground">{t.studentDash.toComplete}</p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-row items-center justify-between gap-2 pb-2">
              <CardTitle className="text-sm font-medium">{t.studentDash.handedIn}</CardTitle>
              <Clock className="h-4 w-4 text-muted-foreground" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold text-secondary">
                {submissionsLoading ? <Loader2 className="h-6 w-6 animate-spin" /> : pendingSubmissions.length}
              </div>
              <p className="text-xs text-muted-foreground">{t.studentDash.awaitingReviewNote}</p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-row items-center justify-between gap-2 pb-2">
              <CardTitle className="text-sm font-medium">{t.studentDash.marked}</CardTitle>
              <CheckCircle className="h-4 w-4 text-muted-foreground" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold text-primary">
                {submissionsLoading ? <Loader2 className="h-6 w-6 animate-spin" /> : markedSubmissions.length}
              </div>
              <p className="text-xs text-muted-foreground">{t.studentDash.withFeedback}</p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-row items-center justify-between gap-2 pb-2">
              <CardTitle className="text-sm font-medium">{t.studentDash.averageScore}</CardTitle>
              <TrendingUp className="h-4 w-4 text-muted-foreground" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold text-primary">
                {statsLoading ? <Loader2 className="h-6 w-6 animate-spin" /> : `${statsData?.stats?.averageScore || 0}%`}
              </div>
              <p className="text-xs text-muted-foreground">{t.studentDash.acrossAllMarked}</p>
            </CardContent>
          </Card>
        </div>

        {/* Certificates. Above the skills map because an award is the happiest
            thing on the page, and a child who has just earned one should meet
            it before a list of what to practise. Only shown once there IS one —
            an empty awards shelf on a dashboard reads as a reproach. */}
        {(certificatesData?.certificates?.length ?? 0) > 0 && (
          <Card className="mb-6 border-primary/30">
            <CardHeader className="pb-3">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2">
                  <Award className="h-5 w-5 text-primary" />
                  <CardTitle className="text-lg">{t.certificates.areaTitle}</CardTitle>
                </div>
                <Link href="/student/certificates">
                  <Button variant="outline" size="sm" data-testid="button-all-certificates">
                    See all {certificatesData!.certificates.length}
                  </Button>
                </Link>
              </div>
            </CardHeader>
            <CardContent>
              <div className="space-y-2">
                {certificatesData!.certificates.slice(0, 3).map((c) => (
                  <Link key={c.id} href={`/student/certificate/${c.id}`}>
                    <div
                      className="flex items-center justify-between gap-3 rounded-md border p-3 hover-elevate cursor-pointer"
                      data-testid={`row-dash-certificate-${c.id}`}
                    >
                      <div className="min-w-0">
                        <p className="font-medium">{c.title}</p>
                        <p className="text-xs text-muted-foreground break-words">{c.detail}</p>
                      </div>
                      <span className="text-xs text-muted-foreground shrink-0">
                        {longDate(t, c.earnedAt)}
                      </span>
                    </div>
                  </Link>
                ))}
              </div>
            </CardContent>
          </Card>
        )}

        {/* The skills map: what this child has shown they can do, from work
            already marked. Placed above announcements because it is about them,
            and below the totals because those answer "how am I doing?" first. */}
        <div className="mb-6">
          <div className="flex items-center gap-2 mb-1">
            <Sparkles className="h-5 w-5 text-primary" />
            <h2 className="text-lg font-semibold">{t.mastery.title}</h2>
          </div>
          <p className="text-sm text-muted-foreground mb-3">{t.mastery.subtitle}</p>

          {masteryLoading ? (
            <Card>
              <CardContent className="py-8 flex items-center justify-center">
                <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
              </CardContent>
            </Card>
          ) : masteryData?.mastery ? (
            <MasteryMap map={masteryData.mastery} />
          ) : (
            // The request failed. Said as an invitation rather than as an error,
            // because on a child's own page a red box about their skills reads
            // like something is wrong with THEM.
            <Card>
              <CardContent className="py-8 text-center text-sm text-muted-foreground" data-testid="text-mastery-unavailable">
                {t.mastery.empty}
              </CardContent>
            </Card>
          )}
        </div>

        {announcements && announcements.length > 0 && (
          <Card className="mb-6 border-primary/20">
            <CardHeader className="pb-3">
              <div className="flex items-center gap-2">
                <Bell className="h-5 w-5 text-primary" />
                <CardTitle className="text-lg">{t.studentDash.announcements}</CardTitle>
              </div>
            </CardHeader>
            <CardContent>
              <div className="space-y-3 max-h-[300px] overflow-y-auto pr-1">
                {announcements.map((announcement) => (
                  <div 
                    key={announcement.id} 
                    className={`p-3 rounded-md border ${announcement.priority === 'urgent' ? 'border-destructive/50 bg-destructive/5' : announcement.priority === 'important' ? 'border-orange-500/50 bg-orange-500/5' : ''}`}
                  >
                    <div className="flex items-center gap-2 flex-wrap mb-1">
                      <span className="font-medium">{announcement.title}</span>
                      {getPriorityBadge(announcement.priority)}
                    </div>
                    <p className="text-sm text-muted-foreground">{announcement.content}</p>
                    <p className="text-xs text-muted-foreground mt-2">
                      {new Date(announcement.createdAt).toLocaleDateString()}
                    </p>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        )}

        {/* Treasure Island map — a fun collectibles game for primary classes
            (Stages 3-6) only. Secondary students (Form 1/2) never see this. */}
        {isPrimaryForm(student.form) && (
          <ErrorBoundary label="treasure-card">
          <Link href="/student/treasure">
            <Card className="hover-elevate cursor-pointer mb-6 border-primary/30 bg-gradient-to-br from-primary/10 to-transparent">
              <CardContent className="flex items-center gap-4 py-6">
                <div className="flex-1">
                  <h3 className="font-semibold flex items-center gap-2">
                    <Map className="h-5 w-5 text-primary" />
                    {t.studentDash.treasureIsland}
                  </h3>
                  <p className="text-sm text-muted-foreground">
                    {t.studentDash.treasureIslandNote}
                  </p>
                </div>
                <ArrowRight className="h-5 w-5 text-primary" />
              </CardContent>
            </Card>
          </Link>
          </ErrorBoundary>
        )}

        {/* Penalty Shootout — a football quiz for primary classes (Stages 3-6)
            only. Secondary students (Form 1/2) never see this card, and the
            page and its endpoints refuse them as well. */}
        {isPrimaryForm(student.form) && (
          <ErrorBoundary label="penalty-card">
          <Link href="/student/penalty">
            <Card className="hover-elevate cursor-pointer mb-6 border-primary/30 bg-gradient-to-br from-primary/10 to-transparent">
              <CardContent className="flex items-center gap-4 py-6">
                <div className="p-3 rounded-md bg-primary/15"><CircleDot className="h-6 w-6 text-primary" /></div>
                <div className="flex-1">
                  <h3 className="font-semibold">{t.studentDash.penaltyShootout}</h3>
                  <p className="text-sm text-muted-foreground">
                    {t.studentDash.penaltyShootoutNote}
                  </p>
                </div>
                <ArrowRight className="h-5 w-5 text-primary" />
              </CardContent>
            </Card>
          </Link>
          </ErrorBoundary>
        )}

        {/* Target Blaster — the third game, Stages 3-6 only like the other two.
            Same rule: Forms never see this card, and the page and its endpoints
            refuse them as well. */}
        {isPrimaryForm(student.form) && (
          <ErrorBoundary label="blaster-card">
          <Link href="/student/blaster">
            <Card className="hover-elevate cursor-pointer mb-6 border-primary/30 bg-gradient-to-br from-primary/10 to-transparent">
              <CardContent className="flex items-center gap-4 py-6">
                <div className="p-3 rounded-md bg-primary/15"><Target className="h-6 w-6 text-primary" /></div>
                <div className="flex-1">
                  <h3 className="font-semibold">{t.studentDash.targetBlaster}</h3>
                  <p className="text-sm text-muted-foreground">
                    {t.studentDash.targetBlasterNote}
                  </p>
                </div>
                <ArrowRight className="h-5 w-5 text-primary" />
              </CardContent>
            </Card>
          </Link>
          </ErrorBoundary>
        )}

        {/* Dream World has been retired — its entry card used to sit here.
            The game's code and every child's saved town are still in the
            database, untouched; there is simply no way in from the app now.
            Treasure Island above is a separate game and is unaffected. */}

        <div className="grid gap-4 md:grid-cols-2 mb-6">
          <Link href="/student/resources">
            <Card className="hover-elevate cursor-pointer h-full">
              <CardContent className="flex items-center gap-4 py-6">
                <div className="p-3 rounded-md bg-primary/10">
                  <Library className="h-6 w-6 text-primary" />
                </div>
                <div>
                  <h3 className="font-semibold">{t.studentDash.resources}</h3>
                  <p className="text-sm text-muted-foreground">{t.studentDash.resourcesNote}</p>
                </div>
              </CardContent>
            </Card>
          </Link>
          <Link href="/student/lessons">
            <Card className="hover-elevate cursor-pointer h-full">
              <CardContent className="flex items-center gap-4 py-6">
                <div className="p-3 rounded-md bg-primary/10">
                  <Video className="h-6 w-6 text-primary" />
                </div>
                <div>
                  <h3 className="font-semibold">{t.studentDash.lessons}</h3>
                  <p className="text-sm text-muted-foreground">{t.studentDash.lessonsNote}</p>
                </div>
              </CardContent>
            </Card>
          </Link>
        </div>

        <div className="grid gap-6 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>{t.studentDash.assignments}</CardTitle>
              <CardDescription>{t.studentDash.assignmentsNote}</CardDescription>
            </CardHeader>
            <CardContent>
              {assignmentsLoading ? (
                <div className="flex items-center justify-center py-8">
                  <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
                </div>
              ) : pendingAssignments.length > 0 ? (
                <div className="space-y-3 max-h-[400px] overflow-y-auto pr-1">
                  {showingSavedOnly && (
                    <p className="text-sm text-muted-foreground" data-testid="text-saved-homework-only">{t.offline.savedHomeworkOnly}</p>
                  )}
                  {pendingAssignments.map((assignment) => (
                    <Link key={assignment.id} href={`/student/submit/${assignment.id}`}>
                      <div className="flex items-center justify-between p-4 rounded-md border hover-elevate cursor-pointer" data-testid={`row-homework-${assignment.id}`}>
                        <div className="flex items-center gap-3">
                          <FileText className="h-5 w-5 text-primary" />
                          <div>
                            <p className="font-medium">{assignment.title}</p>
                            <div className="flex items-center gap-2 text-sm text-muted-foreground">
                              <span>{assignment.subject.replace('_', ' ')}</span>
                              <span>-</span>
                              <span className={`flex items-center gap-1 ${isOverdue(assignment.dueDate) ? 'text-destructive font-medium' : isDueSoon(assignment.dueDate) ? 'text-orange-500 font-medium' : ''}`}>
                                {isOverdue(assignment.dueDate) ? (
                                  <AlertTriangle className="h-3 w-3" />
                                ) : (
                                  <Calendar className="h-3 w-3" />
                                )}
                                {isOverdue(assignment.dueDate) ? t.studentDash.overdue : t.studentDash.dueOn(new Date(assignment.dueDate).toLocaleDateString())}
                              </span>
                            </div>
                            <div className="flex items-center gap-2 flex-wrap mt-1">
                              <HomeworkStatus
                                status={homeworkStatus({ atSchool: false, waitingToSend: !!waitingFor(outboxItems, assignment.id) })}
                                testId={`status-homework-${assignment.id}`}
                              />
                              {!waitingFor(outboxItems, assignment.id) && hasSavedAnswers(assignment.id) && (
                                <span className="text-xs text-muted-foreground" data-testid={`answers-kept-${assignment.id}`}>{t.offline.answersKept}</span>
                              )}
                            </div>
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          {isOverdue(assignment.dueDate) && (
                            <Badge variant="destructive">{t.studentDash.late}</Badge>
                          )}
                          {isDueSoon(assignment.dueDate) && !isOverdue(assignment.dueDate) && (
                            <Badge className="bg-orange-500">{t.studentDash.dueSoon}</Badge>
                          )}
                          <Badge variant="outline">{t.studentDash.marks(assignment.totalMarks)}</Badge>
                          <ArrowRight className="h-4 w-4 text-muted-foreground" />
                        </div>
                      </div>
                    </Link>
                  ))}
                </div>
              ) : assignmentsFailed ? (
                <QueryError error={assignmentsError} what={t.errors.thing.yourHomework} role="student" onRetry={() => refetchAssignments()} data-testid="assignments-load-error" />
              ) : showingSavedOnly ? (
                <p className="text-center py-8 text-muted-foreground" data-testid="text-no-saved-homework">{t.offline.noSavedHomework}</p>
              ) : (
                <div className="text-center py-8">
                  <CheckCircle className="h-12 w-12 mx-auto text-primary mb-4" />
                  <p className="text-muted-foreground">{t.studentDash.noHomework}</p>
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>{t.studentDash.results}</CardTitle>
              <CardDescription>{t.studentDash.resultsNote}</CardDescription>
            </CardHeader>
            <CardContent>
              {submissionsLoading ? (
                <div className="flex items-center justify-center py-8">
                  <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
                </div>
              ) : pendingSubmissions.length + markedSubmissions.length > 0 ? (
                <div className="space-y-3 max-h-[400px] overflow-y-auto pr-1">
                  {/* Both lists. Work still being marked used to be hidden as
                      soon as anything else was marked, so a child could not see
                      that it had reached the school. */}
                  {pendingSubmissions.map((submission) => (
                    <Link key={submission.id} href={`/student/submit/${submission.assignmentId}`}>
                      <div className="flex items-center justify-between p-4 rounded-md border hover-elevate cursor-pointer" data-testid={`row-pending-submission-${submission.id}`}>
                        <div className="flex items-center gap-3">
                          <Clock className="h-5 w-5 text-secondary" />
                          <div>
                            <p className="font-medium">{submission.assignmentTitle || t.studentDash.assignmentFallback}</p>
                            <p className="text-sm text-muted-foreground">
                              {t.studentDash.handedInOn(new Date(submission.submittedAt).toLocaleDateString())}
                            </p>
                            <div className="mt-1">
                              <HomeworkStatus status="sent" testId={`status-homework-${submission.assignmentId}`} />
                            </div>
                          </div>
                        </div>
                        <div className="flex items-center gap-2 flex-wrap justify-end">
                          <Badge variant="outline" className="text-primary border-primary/40">{t.studentDash.editSubmission}</Badge>
                          <Badge variant="secondary">{t.studentDash.awaitingReview}</Badge>
                        </div>
                      </div>
                    </Link>
                  ))}
                  {markedSubmissions.map((submission) => (
                    <Link key={submission.id} href={`/student/results/${submission.id}`}>
                      <div className="flex items-center justify-between p-4 rounded-md border hover-elevate cursor-pointer">
                        <div className="flex items-center gap-3">
                          <CheckCircle className="h-5 w-5 text-primary" />
                          <div>
                            <p className="font-medium">{submission.assignmentTitle || t.studentDash.assignmentFallback}</p>
                            <p className="text-sm text-muted-foreground">
                              {t.studentDash.handedInOn(new Date(submission.submittedAt).toLocaleDateString())}
                            </p>
                            <div className="mt-1">
                              <HomeworkStatus status="sent" testId={`status-homework-${submission.assignmentId}`} />
                            </div>
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <Badge variant="default">{t.studentDash.viewResults}</Badge>
                          <ArrowRight className="h-4 w-4 text-muted-foreground" />
                        </div>
                      </div>
                    </Link>
                  ))}
                </div>
              ) : submissionsFailed ? (
                <QueryError error={submissionsError} what={t.errors.thing.yourResults} role="student" onRetry={() => refetchSubmissions()} data-testid="results-load-error" />
              ) : (
                <div className="text-center py-8">
                  <FileText className="h-12 w-12 mx-auto text-muted-foreground mb-4" />
                  <p className="text-muted-foreground">{t.studentDash.noResults}</p>
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </main>
    </div>
  );
}
