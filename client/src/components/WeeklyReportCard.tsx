// The weekly report's figures, exactly as a parent sees them.
//
// One component for both screens: the parent's dashboard and the teacher's
// Weekly reports page. A teacher looking at a child's report is looking at the
// very same card the family sees, so the two can never describe the week
// differently.
//
// It only DRAWS a report. Fetching it — and deciding whose report may be
// fetched at all — is the page's job and, above all, the server's.

import { CalendarDays, GraduationCap, TrendingUp, TrendingDown, Minus, Flame, AlertCircle, Lightbulb } from "lucide-react";
import { useT, subjectName } from "@/lib/i18n";
import { practiceFor, practiceText, trendText, type WeeklyReport } from "@shared/weekly-report";

/** One figure in a summary row. */
export function Stat({
  icon,
  label,
  value,
  testId,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  testId: string;
}) {
  return (
    <div className="rounded-md border p-4">
      <div className="flex items-center gap-2 text-muted-foreground mb-1">
        {icon}
        <span className="text-xs">{label}</span>
      </div>
      <p className="text-2xl font-semibold" data-testid={testId}>{value}</p>
    </div>
  );
}

export function WeeklyReportBody({ report }: { report: WeeklyReport }) {
  const t = useT();
  const subject = (code: string) => subjectName(t, code);

  // Up, down or about the same — with a word AND an icon, never colour alone.
  const TrendIcon =
    report.trend === "up" ? TrendingUp : report.trend === "down" ? TrendingDown : Minus;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3">
        <Stat
          icon={<CalendarDays className="h-4 w-4" />}
          label={t.report.daysActive}
          value={String(report.daysActive)}
          testId="stat-days-active"
        />
        <Stat
          icon={<GraduationCap className="h-4 w-4" />}
          label={t.report.homework}
          value={`${report.homework.completed} ${t.report.of} ${report.homework.due}`}
          testId="stat-homework"
        />
        <Stat
          icon={<TrendingUp className="h-4 w-4" />}
          label={t.report.average}
          value={report.averagePercent === null ? "—" : `${report.averagePercent}%`}
          testId="stat-average"
        />
        <Stat
          icon={<Flame className="h-4 w-4" />}
          label={t.report.streak}
          value={`${report.streak.current} ${report.streak.current === 1 ? t.report.day : t.report.days}`}
          testId="stat-streak"
        />
      </div>

      {/* "Nothing marked yet" is said out loud rather than shown as a 0%
          average, which would read as a bad week. */}
      {report.averagePercent === null && (
        <p className="text-sm text-muted-foreground" data-testid="text-nothing-marked">
          {t.parentDash.nothingMarkedThisWeek}
        </p>
      )}

      {/* Up or down since the week before. */}
      <div className="rounded-md border p-4" data-testid="row-trend">
        <div className="flex items-center gap-2 text-muted-foreground mb-1">
          <TrendIcon className="h-4 w-4" />
          <span className="text-xs">{t.report.trendTitle}</span>
        </div>
        <p className="font-semibold" data-testid="text-trend">{trendText(report, t.report)}</p>
      </div>

      {report.strongest && (
        <div className="rounded-md border p-4" data-testid="row-strongest">
          <div className="flex items-center gap-2 text-muted-foreground mb-1">
            <TrendingUp className="h-4 w-4" />
            <span className="text-xs">{t.report.strongest}</span>
          </div>
          <p className="font-semibold">
            {subject(report.strongest.subject)} — {report.strongest.averagePercent}%
          </p>
        </div>
      )}

      {report.needsAttention && (
        <div className="rounded-md border p-4" data-testid="row-needs-attention">
          <div className="flex items-center gap-2 text-muted-foreground mb-1">
            <AlertCircle className="h-4 w-4" />
            <span className="text-xs">{t.report.needsAttention}</span>
          </div>
          <p className="font-semibold">
            {subject(report.needsAttention.subject)} — {report.needsAttention.averagePercent}%
          </p>
        </div>
      )}

      {/* One ready-made practice line, picked from the figures. No AI. */}
      <div className="rounded-md border border-amber-300 bg-amber-50 dark:bg-amber-950/30 p-4" data-testid="row-practice">
        <div className="flex items-center gap-2 text-muted-foreground mb-1">
          <Lightbulb className="h-4 w-4" />
          <span className="text-xs">{t.report.practiceTitle}</span>
        </div>
        <p data-testid="text-practice">{practiceText(practiceFor(report), t.report, subject)}</p>
      </div>

      {/* Said plainly so "Days active" is never mistaken for a record of the
          child being at school. */}
      <p className="text-xs text-muted-foreground border-t pt-4">{t.report.daysActiveNote}</p>
    </div>
  );
}
