// Weekly reports, for a teacher.
//
// Pick one of your classes, tap a pupil, and read their weekly report — the
// very same card their parent sees (WeeklyReportBody). Switch between this
// week and last week.
//
// A regular teacher only ever sees their OWN classes (ticked on the Staff
// screen); an administrator sees every class. That is decided by the SERVER,
// twice: the pupil list comes from /api/weekly-reports/pupils, and the report
// itself answers "not found" for a pupil outside the teacher's classes. This
// page only shows what it is sent.

import { useEffect, useState } from "react";
import { useLocation, Link } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, ChevronRight, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ThemeToggle } from "@/components/theme-toggle";
import { QueryError } from "@/components/QueryError";
import { WeeklyReportBody } from "@/components/WeeklyReportCard";
import { useAuth } from "@/lib/auth";
import { useT } from "@/lib/i18n";
import type { WeeklyReport } from "@shared/weekly-report";
import logoPath from "@assets/logo.webp";

type Pupil = { id: number; fullName: string; form: string };
type PupilsReply = { success: boolean; classes: string[]; pupils: Pupil[] };

export default function TeacherWeeklyReports() {
  const t = useT();
  const { teacher } = useAuth();
  const [, setLocation] = useLocation();

  const [chosenClass, setChosenClass] = useState<string | null>(null);
  const [pupil, setPupil] = useState<Pupil | null>(null);
  const [week, setWeek] = useState<"this" | "last">("this");

  useEffect(() => {
    if (!teacher) setLocation("/teacher/login");
  }, [teacher, setLocation]);

  // The app caches everything for good by default. Here that would show old
  // figures after marking, and old classes after a change on the Staff screen.
  // staleTime 0 (not refetchOnMount) because it also covers going back to a
  // pupil already looked at, which changes the key without a new mount.
  const pupilsQuery = useQuery<PupilsReply>({
    queryKey: ["/api/weekly-reports/pupils"],
    staleTime: 0,
    refetchOnWindowFocus: true,
    enabled: !!teacher,
  });

  const reportQuery = useQuery<{ success: boolean; report: WeeklyReport }>({
    queryKey: [`/api/students/${pupil?.id}/weekly-report`, { week }],
    staleTime: 0,
    refetchOnWindowFocus: true,
    enabled: !!teacher && !!pupil,
  });

  const classes = pupilsQuery.data?.classes ?? [];
  // With one class there is nothing to choose, so it is chosen already.
  const shownClass = chosenClass ?? (classes.length === 1 ? classes[0] : null);
  const pupilsInClass = (pupilsQuery.data?.pupils ?? []).filter((p) => p.form === shownClass);
  const report = reportQuery.data?.report;

  if (!teacher) return null;

  return (
    <div className="min-h-screen bg-background">
      <header className="sticky top-0 z-50 w-full border-b bg-background/95 backdrop-blur">
        <div className="container mx-auto flex h-16 items-center justify-between gap-4 px-4">
          {pupil ? (
            // Inside one pupil's report, "back" goes to the class list.
            <button type="button" onClick={() => setPupil(null)} className="flex items-center gap-2" data-testid="button-back-to-class">
              <ArrowLeft className="h-4 w-4" />
              <span className="text-sm">{t.weeklyReports.backToClass}</span>
            </button>
          ) : (
            <Link href="/teacher/dashboard" className="flex items-center gap-2">
              <ArrowLeft className="h-4 w-4" />
              <span className="text-sm">{t.submit.backToDashboard}</span>
            </Link>
          )}
          <div className="flex items-center gap-3">
            <img src={logoPath} alt="On Point" className="h-8 w-auto" />
            <ThemeToggle />
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-xl px-4 py-6 space-y-6">
        <div>
          <h1 className="text-2xl font-bold">{t.weeklyReports.title}</h1>
          <p className="text-muted-foreground">{t.weeklyReports.subtitle}</p>
        </div>

        {pupilsQuery.isLoading && (
          <div className="flex items-center gap-2 text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" />
            {t.common.loading}
          </div>
        )}
        {pupilsQuery.isError && (
          <QueryError error={pupilsQuery.error} onRetry={() => pupilsQuery.refetch()} variant="page" />
        )}

        {pupilsQuery.data && classes.length === 0 && (
          <Card>
            <CardContent className="py-6" data-testid="text-no-classes">
              {t.weeklyReports.noClasses}
            </CardContent>
          </Card>
        )}

        {/* ---- One pupil's report ---- */}
        {pupil && (
          <Card>
            <CardHeader>
              <div className="flex items-start justify-between flex-wrap gap-3">
                <div>
                  <CardTitle data-testid="text-report-pupil">{pupil.fullName}</CardTitle>
                  <CardDescription data-testid="text-report-week">
                    {pupil.form}{report ? ` · ${report.week.label}` : ""}
                  </CardDescription>
                </div>
                {/* Two plain buttons rather than a dropdown — easy on a phone. */}
                <div className="flex gap-1 rounded-md border p-1">
                  <Button size="sm" variant={week === "this" ? "secondary" : "ghost"}
                    onClick={() => setWeek("this")} data-testid="button-week-this">
                    {t.parentDash.thisWeek}
                  </Button>
                  <Button size="sm" variant={week === "last" ? "secondary" : "ghost"}
                    onClick={() => setWeek("last")} data-testid="button-week-last">
                    {t.parentDash.lastWeek}
                  </Button>
                </div>
              </div>
              <p className="text-xs text-muted-foreground">{t.weeklyReports.sameAsParent}</p>
            </CardHeader>
            <CardContent>
              {reportQuery.isLoading && (
                <div className="flex items-center gap-2 text-muted-foreground">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  {t.common.loading}
                </div>
              )}
              {reportQuery.isError && (
                <QueryError
                  error={reportQuery.error}
                  what={t.errors.thing.weeklyReport}
                  onRetry={() => reportQuery.refetch()}
                  data-testid="text-report-error"
                />
              )}
              {report && <WeeklyReportBody report={report} />}
            </CardContent>
          </Card>
        )}

        {/* ---- Pick a class, then a pupil ---- */}
        {!pupil && classes.length > 1 && (
          <div className="flex flex-wrap gap-2" data-testid="class-picker">
            {classes.map((c) => (
              <Button
                key={c}
                variant={c === shownClass ? "default" : "outline"}
                className="h-12"
                onClick={() => setChosenClass(c)}
                data-testid={`button-class-${c}`}
              >
                {c}
              </Button>
            ))}
          </div>
        )}

        {!pupil && pupilsQuery.data && classes.length > 1 && !shownClass && (
          <p className="text-muted-foreground" data-testid="text-pick-class">{t.weeklyReports.pickClass}</p>
        )}

        {!pupil && shownClass && (
          <Card>
            <CardHeader>
              <CardTitle>{shownClass}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              {pupilsInClass.length === 0 && (
                <p className="text-muted-foreground" data-testid="text-no-pupils">{t.weeklyReports.noPupils}</p>
              )}
              {pupilsInClass.map((p) => (
                <Button
                  key={p.id}
                  variant="outline"
                  className="w-full h-14 justify-between text-base"
                  onClick={() => { setPupil(p); setWeek("this"); }}
                  data-testid={`button-pupil-${p.id}`}
                >
                  <span className="truncate">{p.fullName}</span>
                  <ChevronRight className="h-5 w-5 shrink-0" />
                </Button>
              ))}
            </CardContent>
          </Card>
        )}
      </main>
    </div>
  );
}
