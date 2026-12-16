import { useEffect, useState } from "react";
import { useLocation, Link } from "wouter";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { PublishAssignmentButton } from "@/components/PublishAssignmentButton";
import { useAuth } from "@/lib/auth";
import { QueryError } from "@/components/QueryError";
import { ThemeToggle } from "@/components/theme-toggle";
import { LanguageToggle } from "@/components/language-toggle";
import { ChangePasswordDialog } from "@/components/ChangePasswordDialog";
import { useT } from "@/lib/i18n";
import { staffRoleOf } from "@shared/schema";
import { 
  PlusCircle, 
  FileText, 
  LogOut, 
  Clock, 
  CheckCircle, 
  AlertCircle,
  BookOpen,
  Users,
  Loader2,
  Library,
  Trash2,
  Megaphone,
  Bell,
  Video,
  MonitorPlay,
  Shapes,
  FileBarChart,
  Archive,
  ArchiveRestore,
  FileClock,
  ChevronDown,
  ChevronUp,
  ClipboardList,
  XCircle,
  Pencil,
  Gamepad2,
  GraduationCap,
  Award,
  ShieldCheck,
} from "lucide-react";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import type { Assignment, Student, Announcement } from "@shared/schema";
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

export default function TeacherDashboard() {
  const [, setLocation] = useLocation();
  const { teacher, logout } = useAuth();

  useEffect(() => {
    if (!teacher) {
      setLocation("/teacher/login");
    }
  }, [teacher, setLocation]);

  // The teacher's list is the one place that also shows drafts. The server only
  // honours includeDrafts for a logged-in teacher, so students never get them.
  const { data: assignments, isLoading: assignmentsLoading, isError: assignmentsFailed, error: assignmentsError, refetch: refetchAssignments } = useQuery<Assignment[]>({
    queryKey: ["/api/assignments", { includeDrafts: true }],
    enabled: !!teacher,
    refetchInterval: 30000,
  });

  const { data: students, isLoading: studentsLoading } = useQuery<Student[]>({
    queryKey: ["/api/students"],
    enabled: !!teacher,
    refetchInterval: 30000,
  });

  const { data: submissions, isLoading: submissionsLoading, isError: submissionsFailed, error: submissionsError, refetch: refetchSubmissions } = useQuery<EnrichedSubmission[]>({
    queryKey: ["/api/submissions"],
    enabled: !!teacher,
    refetchInterval: 30000,
  });

  const { data: announcements, isLoading: announcementsLoading } = useQuery<Announcement[]>({
    queryKey: ["/api/announcements"],
    enabled: !!teacher,
  });

  const { data: archivedAssignments, isLoading: archivedLoading } = useQuery<Assignment[]>({
    queryKey: ["/api/assignments", { archived: true }],
    queryFn: async () => {
      const res = await fetch("/api/assignments?archived=true");
      return res.json();
    },
    enabled: !!teacher,
  });

  const { toast } = useToast();
  const t = useT();
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [archivingId, setArchivingId] = useState<number | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const [isAnnouncementDialogOpen, setIsAnnouncementDialogOpen] = useState(false);
  const [announcementTitle, setAnnouncementTitle] = useState("");
  const [announcementContent, setAnnouncementContent] = useState("");
  const [announcementForm, setAnnouncementForm] = useState<string>("all");
  const [announcementPriority, setAnnouncementPriority] = useState<string>("normal");
  const [activeClassFilter, setActiveClassFilter] = useState<string>("all");
  const [showMissingSubmissions, setShowMissingSubmissions] = useState(true);
  // The Dream World term-awards state and mutation lived here. Dream World is
  // retired, so the card that used them has been removed from this page.

  const deleteAssignmentMutation = useMutation({
    mutationFn: async (id: number) => {
      const response = await apiRequest("DELETE", `/api/assignments/${id}`);
      return response.json();
    },
    onSuccess: () => {
      toast({
        title: t.teacherDash.assignmentDeleted,
        description: t.teacherDash.assignmentDeletedNote,
      });
      queryClient.invalidateQueries({ queryKey: ["/api/assignments"] });
      queryClient.invalidateQueries({ queryKey: ["/api/submissions"] });
      setDeletingId(null);
    },
    onError: () => {
      toast({
        title: t.teacherDash.assignmentNotDeleted,
        description: t.common.checkConnection,
        variant: "destructive",
      });
      setDeletingId(null);
    },
  });

  const archiveAssignmentMutation = useMutation({
    mutationFn: async ({ id, archived }: { id: number; archived: boolean }) => {
      const response = await apiRequest("PATCH", `/api/assignments/${id}/archive`, { archived });
      return response.json();
    },
    onSuccess: (_, { archived }) => {
      toast({
        title: archived ? t.teacherDash.assignmentArchived : t.teacherDash.assignmentRestored,
        description: archived ? t.teacherDash.movedToArchive : t.teacherDash.restoredToActive,
      });
      queryClient.invalidateQueries({ queryKey: ["/api/assignments"] });
      setArchivingId(null);
    },
    onError: () => {
      toast({
        title: t.teacherDash.assignmentNotUpdated,
        description: t.common.checkConnection,
        variant: "destructive",
      });
      setArchivingId(null);
    },
  });

  const handleArchiveAssignment = (e: React.MouseEvent, id: number, archived: boolean) => {
    e.preventDefault();
    e.stopPropagation();
    setArchivingId(id);
    archiveAssignmentMutation.mutate({ id, archived });
  };

  const handleDeleteAssignment = (e: React.MouseEvent, id: number) => {
    e.preventDefault();
    e.stopPropagation();
    if (confirm("Are you sure you want to delete this assignment? This will also delete all student submissions.")) {
      setDeletingId(id);
      deleteAssignmentMutation.mutate(id);
    }
  };

  const createAnnouncementMutation = useMutation({
    mutationFn: async (data: { title: string; content: string; form: string | null; priority: string }) => {
      const response = await apiRequest("POST", "/api/announcements", {
        ...data,
        createdById: teacher?.id,
      });
      return response.json();
    },
    onSuccess: () => {
      toast({ title: t.teacherDash.announcementPosted, description: t.teacherDash.announcementPostedNote });
      queryClient.invalidateQueries({ queryKey: ["/api/announcements"] });
      setIsAnnouncementDialogOpen(false);
      setAnnouncementTitle("");
      setAnnouncementContent("");
      setAnnouncementForm("all");
      setAnnouncementPriority("normal");
    },
    onError: () => {
      toast({ title: t.teacherDash.announcementNotPosted, description: t.common.checkConnection, variant: "destructive" });
    },
  });

  const deleteAnnouncementMutation = useMutation({
    mutationFn: async (id: number) => {
      const response = await apiRequest("DELETE", `/api/announcements/${id}`);
      return response.json();
    },
    onSuccess: () => {
      toast({ title: t.teacherDash.announcementDeleted });
      queryClient.invalidateQueries({ queryKey: ["/api/announcements"] });
    },
  });

  const handlePostAnnouncement = () => {
    if (!announcementTitle.trim() || !announcementContent.trim()) {
      toast({ title: t.teacherDash.announcementNotPosted, description: t.teacherDash.announcementNeedsBoth, variant: "destructive" });
      return;
    }
    createAnnouncementMutation.mutate({
      title: announcementTitle,
      content: announcementContent,
      form: announcementForm === "all" ? null : announcementForm,
      priority: announcementPriority,
    });
  };

  const getPriorityBadge = (priority: string | null) => {
    switch (priority) {
      case "urgent": return <Badge variant="destructive">{t.teacherDash.priorityUrgent}</Badge>;
      case "important": return <Badge className="bg-orange-500">{t.teacherDash.priorityImportant}</Badge>;
      default: return <Badge variant="secondary">{t.teacherDash.priorityNormal}</Badge>;
    }
  };

  const getAssignmentTargetLabel = (assignment: Assignment): string => {
    const targetIds = assignment.targetStudentIds || [];
    if (targetIds.length === 0) {
      return t.teacherDash.allOfClass(assignment.form);
    }
    if (!students) return t.teacherDash.studentCount(targetIds.length);
    const targetStudents = students.filter(s => targetIds.includes(s.id));
    if (targetStudents.length <= 2) {
      return targetStudents.map(s => s.fullName.split(' ')[0]).join(', ');
    }
    return t.teacherDash.studentCount(targetStudents.length);
  };

  const handleLogout = () => {
    logout();
    setLocation("/");
  };

  if (!teacher) return null;
  // Decides which management cards are SHOWN. The server decides what is
  // allowed, and refuses a regular teacher those screens whatever is shown here.
  const isAdmin = staffRoleOf(teacher) === "teacher_admin";

  const pendingSubmissions = submissions?.filter(s => s.status === "SUBMITTED") || [];
  const markedSubmissions = submissions?.filter(s => s.status === "MARKED") || [];

  const classLevels = ["Stage 3", "Stage 4", "Stage 5", "Stage 6", "Form 1", "Form 2"] as const;

  const filteredAssignments = assignments?.filter(a => 
    activeClassFilter === "all" || a.form === activeClassFilter
  ) || [];

  // Drafts are prepared but not released yet; live ones are visible to students.
  // Keeping them apart makes it easy to see what is queued and ready to publish.
  const draftAssignments = filteredAssignments.filter(a => a.published === false);
  const liveAssignments = filteredAssignments.filter(a => a.published !== false);

  const getSubmissionForm = (submission: EnrichedSubmission): string => {
    const assignment = assignments?.find(a => a.id === submission.assignmentId);
    return assignment?.form || "";
  };

  const filteredPendingSubmissions = pendingSubmissions.filter(s =>
    activeClassFilter === "all" || getSubmissionForm(s) === activeClassFilter
  );

  // One row in the teacher's assignment list. A draft is tinted, carries a
  // "Draft" badge and a Publish button; a live one keeps the archive button.
  // Both can be opened, edited and deleted in the same way.
  const renderAssignmentRow = (assignment: Assignment, isDraft: boolean) => (
    <div
      key={assignment.id}
      className={`flex items-center justify-between gap-2 p-3 rounded-md border hover-elevate ${
        isDraft ? "border-amber-300 bg-amber-50/60 dark:border-amber-800 dark:bg-amber-950/30" : ""
      }`}
      data-testid={`row-assignment-${assignment.id}`}
    >
      <Link href={`/teacher/assignments/${assignment.id}`} className="flex items-center gap-3 flex-1 min-w-0 cursor-pointer">
        {isDraft
          ? <FileClock className="h-5 w-5 text-amber-600 shrink-0" />
          : <FileText className="h-5 w-5 text-primary shrink-0" />}
        <div className="min-w-0">
          <p className="font-medium flex items-center gap-2 flex-wrap">
            <span className="truncate">{assignment.title}</span>
            {isDraft && (
              <Badge
                className="bg-amber-500 text-white hover:bg-amber-500"
                data-testid={`badge-draft-${assignment.id}`}
              >
                {t.teacherDash.draft}
              </Badge>
            )}
          </p>
          <p className="text-sm text-muted-foreground">
            {assignment.subject} - {assignment.form}
          </p>
        </div>
      </Link>
      <div className="flex items-center gap-2 shrink-0">
        {isDraft ? (
          <PublishAssignmentButton assignment={assignment} />
        ) : (
          <>
            <Badge variant="secondary" className="hidden sm:flex">
              <Users className="h-3 w-3 mr-1" />
              {getAssignmentTargetLabel(assignment)}
            </Badge>
            <Badge variant="outline">{t.teacherDash.marks(assignment.totalMarks)}</Badge>
          </>
        )}
        <Link href={`/teacher/assignments/${assignment.id}/edit`}>
          <Button
            variant="ghost"
            size="icon"
            data-testid={`button-edit-assignment-${assignment.id}`}
            title={isDraft ? t.teacherDash.editDraft : t.teacherDash.editAssignment}
          >
            <Pencil className="h-4 w-4 text-muted-foreground" />
          </Button>
        </Link>
        {/* Archiving is for assignments students have already seen, so drafts
            skip it — a draft you no longer want is simply deleted. */}
        {!isDraft && (
          <Button
            variant="ghost"
            size="icon"
            onClick={(e) => handleArchiveAssignment(e, assignment.id, true)}
            disabled={archivingId === assignment.id}
            data-testid={`button-archive-assignment-${assignment.id}`}
            title={t.teacherDash.archiveAssignment}
          >
            {archivingId === assignment.id ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Archive className="h-4 w-4 text-muted-foreground" />
            )}
          </Button>
        )}
        <Button
          variant="ghost"
          size="icon"
          onClick={(e) => handleDeleteAssignment(e, assignment.id)}
          disabled={deletingId === assignment.id}
          data-testid={`button-delete-assignment-${assignment.id}`}
          title={isDraft ? t.teacherDash.deleteDraft : t.teacherDash.deleteAssignment}
        >
          {deletingId === assignment.id ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Trash2 className="h-4 w-4 text-destructive" />
          )}
        </Button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-background">
      <header className="sticky top-0 z-50 w-full border-b bg-background/95 backdrop-blur">
        <div className="container mx-auto flex h-16 items-center justify-between gap-4 px-4">
          <div className="flex items-center gap-3">
            <img src={logoPath} alt="On Point" className="h-10 w-auto" />
            <span className="font-semibold text-primary hidden sm:block">{t.teacherDash.portal}</span>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-sm text-muted-foreground hidden md:block">
              Welcome, {teacher.fullName}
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
        <div className="mb-8">
          <h1 className="text-3xl font-bold mb-2">{t.teacherDash.title}</h1>
          <p className="text-muted-foreground">{t.teacherDash.subtitle}</p>
        </div>

        <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-5 mb-8">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between gap-2 pb-2">
              <CardTitle className="text-sm font-medium">{t.teacherDash.totalStudents}</CardTitle>
              <Users className="h-4 w-4 text-muted-foreground" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold" data-testid="text-total-students">
                {studentsLoading ? <Loader2 className="h-6 w-6 animate-spin" /> : `${students?.length || 0} ${(students?.length || 0) === 1 ? "student" : "students"}`}
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-row items-center justify-between gap-2 pb-2">
              <CardTitle className="text-sm font-medium">{t.teacherDash.totalAssignments}</CardTitle>
              <BookOpen className="h-4 w-4 text-muted-foreground" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold">
                {assignmentsLoading ? <Loader2 className="h-6 w-6 animate-spin" /> : assignments?.length || 0}
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-row items-center justify-between gap-2 pb-2">
              <CardTitle className="text-sm font-medium">{t.teacherDash.pendingReview}</CardTitle>
              <Clock className="h-4 w-4 text-muted-foreground" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold text-secondary">
                {submissionsLoading ? <Loader2 className="h-6 w-6 animate-spin" /> : pendingSubmissions.length}
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-row items-center justify-between gap-2 pb-2">
              <CardTitle className="text-sm font-medium">{t.teacherDash.marked}</CardTitle>
              <CheckCircle className="h-4 w-4 text-muted-foreground" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold text-primary">
                {submissionsLoading ? <Loader2 className="h-6 w-6 animate-spin" /> : markedSubmissions.length}
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-row items-center justify-between gap-2 pb-2">
              <CardTitle className="text-sm font-medium">{t.teacherDash.totalSubmissions}</CardTitle>
              <Users className="h-4 w-4 text-muted-foreground" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold">
                {submissionsLoading ? <Loader2 className="h-6 w-6 animate-spin" /> : submissions?.length || 0}
              </div>
            </CardContent>
          </Card>
        </div>

        {/* The Dream World "Term Awards" card used to sit here. Dream World is
            retired, and the certificates it pointed children to are no longer
            reachable, so the button has been taken away. No data was removed. */}

        {/* Missing Submissions Today */}
        {(() => {
          if (!assignments || !submissions || !students) return null;
          const today = new Date();
          today.setHours(0, 0, 0, 0);
          const todayStr = today.toISOString().split("T")[0];
          const yesterday = new Date(today);
          yesterday.setDate(yesterday.getDate() - 1);
          const yesterdayStr = yesterday.toISOString().split("T")[0];

          const missingSummary = assignments
            .filter(a => !a.archived && (a.dueDate === todayStr || a.dueDate === yesterdayStr))
            .map(a => {
              const targetIds = (a.targetStudentIds as number[] | null);
              const eligible = targetIds && targetIds.length > 0
                ? students.filter(s => targetIds.includes(s.id))
                : students.filter(s => s.form === a.form);
              const submittedIds = new Set(
                submissions.filter(s => s.assignmentId === a.id).map(s => s.studentId)
              );
              const missingCount = eligible.filter(s => !submittedIds.has(s.id)).length;
              return { assignment: a, missingCount };
            })
            .filter(x => x.missingCount > 0);

          if (missingSummary.length === 0) return null;

          return (
            <Card className="mb-6 border-orange-300 dark:border-orange-700 bg-orange-50 dark:bg-orange-950/20" data-testid="card-missing-submissions">
              <button
                className="w-full text-left"
                onClick={() => setShowMissingSubmissions(p => !p)}
                data-testid="button-toggle-missing-submissions"
              >
                <CardHeader className="pb-3">
                  <CardTitle className="flex items-center gap-2 text-orange-700 dark:text-orange-400 text-base">
                    <AlertCircle className="h-5 w-5" />
                    {t.teacherDash.missingToday}
                    <Badge className="bg-orange-600 text-white">{t.teacherDash.assignmentCount(missingSummary.length)}</Badge>
                    <span className="ml-auto">
                      {showMissingSubmissions ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                    </span>
                  </CardTitle>
                  <CardDescription>{t.teacherDash.missingTodayNote}</CardDescription>
                </CardHeader>
              </button>
              {showMissingSubmissions && (
                <CardContent>
                  <div className="space-y-2">
                    {missingSummary.map(({ assignment, missingCount }) => (
                      <Link key={assignment.id} href={`/teacher/assignments/${assignment.id}`}>
                        <div className="flex items-center justify-between p-3 bg-white dark:bg-orange-900/20 rounded-md border border-orange-200 dark:border-orange-700 hover-elevate cursor-pointer" data-testid={`row-missing-${assignment.id}`}>
                          <div>
                            <p className="font-medium text-sm">{assignment.title}</p>
                            <p className="text-xs text-muted-foreground">{assignment.subject} · {assignment.form} · Due {new Date(assignment.dueDate).toLocaleDateString()}</p>
                          </div>
                          <Badge variant="destructive" className="shrink-0">
                            {missingCount} missing
                          </Badge>
                        </div>
                      </Link>
                    ))}
                  </div>
                </CardContent>
              )}
            </Card>
          );
        })()}

        <div className="grid gap-6 lg:grid-cols-2 xl:grid-cols-4 mb-6">
          <Link href="/teacher/resources">
            <Card className="hover-elevate cursor-pointer h-full">
              <CardContent className="flex items-center gap-4 py-6">
                <div className="p-3 rounded-md bg-primary/10">
                  <Library className="h-6 w-6 text-primary" />
                </div>
                <div>
                  <h3 className="font-semibold">{t.teacherDash.resources}</h3>
                  <p className="text-sm text-muted-foreground">{t.teacherDash.resourcesNote}</p>
                </div>
              </CardContent>
            </Card>
          </Link>

          <Link href="/teacher/lessons">
            <Card className="hover-elevate cursor-pointer h-full">
              <CardContent className="flex items-center gap-4 py-6">
                <div className="p-3 rounded-md bg-primary/10">
                  <Video className="h-6 w-6 text-primary" />
                </div>
                <div>
                  <h3 className="font-semibold">{t.teacherDash.lessons}</h3>
                  <p className="text-sm text-muted-foreground">{t.teacherDash.lessonsNote}</p>
                </div>
              </CardContent>
            </Card>
          </Link>

          <Link href="/teacher/online-lessons" data-testid="link-online-lessons">
            <Card className="hover-elevate cursor-pointer h-full">
              <CardContent className="flex items-center gap-4 py-6">
                <div className="p-3 rounded-md bg-primary/10">
                  <MonitorPlay className="h-6 w-6 text-primary" />
                </div>
                <div>
                  <h3 className="font-semibold">{t.teacherDash.onlineLessons}</h3>
                  <p className="text-sm text-muted-foreground">{t.teacherDash.onlineLessonsNote}</p>
                </div>
              </CardContent>
            </Card>
          </Link>

          <Link href="/teacher/kids-activities" data-testid="link-kids-studio">
            <Card className="hover-elevate cursor-pointer h-full">
              <CardContent className="flex items-center gap-4 py-6">
                <div className="p-3 rounded-md bg-primary/10">
                  <Shapes className="h-6 w-6 text-primary" />
                </div>
                <div>
                  <h3 className="font-semibold">{t.teacherDash.kidsStudio}</h3>
                  <p className="text-sm text-muted-foreground">{t.teacherDash.kidsStudioNote}</p>
                </div>
              </CardContent>
            </Card>
          </Link>

          <Link href="/teacher/weekly-reports" data-testid="link-weekly-reports">
            <Card className="hover-elevate cursor-pointer h-full">
              <CardContent className="flex items-center gap-4 py-6">
                <div className="p-3 rounded-md bg-primary/10">
                  <FileBarChart className="h-6 w-6 text-primary" />
                </div>
                <div>
                  <h3 className="font-semibold">{t.teacherDash.weeklyReports}</h3>
                  <p className="text-sm text-muted-foreground">{t.teacherDash.weeklyReportsNote}</p>
                </div>
              </CardContent>
            </Card>
          </Link>

          {isAdmin && (
          <Link href="/teacher/students" data-testid="link-students">
            <Card className="hover-elevate cursor-pointer h-full">
              <CardContent className="flex items-center gap-4 py-6">
                <div className="p-3 rounded-md bg-primary/10">
                  <Users className="h-6 w-6 text-primary" />
                </div>
                <div>
                  <h3 className="font-semibold">{t.teacherDash.students}</h3>
                  <p className="text-sm text-muted-foreground">{t.teacherDash.studentsNote}</p>
                </div>
              </CardContent>
            </Card>
          </Link>
          )}

          {isAdmin && (
          <Link href="/teacher/staff" data-testid="link-staff">
            <Card className="hover-elevate cursor-pointer h-full">
              <CardContent className="flex items-center gap-4 py-6">
                <div className="p-3 rounded-md bg-primary/10">
                  <ShieldCheck className="h-6 w-6 text-primary" />
                </div>
                <div>
                  <h3 className="font-semibold">{t.teacherDash.staff}</h3>
                  <p className="text-sm text-muted-foreground">{t.teacherDash.staffNote}</p>
                </div>
              </CardContent>
            </Card>
          </Link>
          )}

          <Link href="/teacher/reports" data-testid="link-reports">
            <Card className="hover-elevate cursor-pointer h-full">
              <CardContent className="flex items-center gap-4 py-6">
                <div className="p-3 rounded-md bg-primary/10">
                  <FileText className="h-6 w-6 text-primary" />
                </div>
                <div>
                  <h3 className="font-semibold">{t.teacherDash.reports}</h3>
                  <p className="text-sm text-muted-foreground">{t.teacherDash.reportsNote}</p>
                </div>
              </CardContent>
            </Card>
          </Link>

          <Link href="/teacher/gradebook" data-testid="link-gradebook">
            <Card className="hover-elevate cursor-pointer h-full">
              <CardContent className="flex items-center gap-4 py-6">
                <div className="p-3 rounded-md bg-primary/10">
                  <ClipboardList className="h-6 w-6 text-primary" />
                </div>
                <div>
                  <h3 className="font-semibold">{t.teacherDash.gradeBook}</h3>
                  <p className="text-sm text-muted-foreground">{t.teacherDash.gradeBookNote}</p>
                </div>
              </CardContent>
            </Card>
          </Link>

          <Link href="/teacher/export" data-testid="link-export-data">
            <Card className="hover-elevate cursor-pointer h-full">
              <CardContent className="flex items-center gap-4 py-6">
                <div className="p-3 rounded-md bg-primary/10">
                  <ClipboardList className="h-6 w-6 text-primary" />
                </div>
                <div>
                  <h3 className="font-semibold">{t.teacherDash.exportData}</h3>
                  <p className="text-sm text-muted-foreground">{t.teacherDash.exportDataNote}</p>
                </div>
              </CardContent>
            </Card>
          </Link>

          <Link href="/teacher/daily-report" data-testid="link-daily-report">
            <Card className="hover-elevate cursor-pointer h-full">
              <CardContent className="flex items-center gap-4 py-6">
                <div className="p-3 rounded-md bg-secondary/10">
                  <Bell className="h-6 w-6 text-secondary" />
                </div>
                <div>
                  <h3 className="font-semibold">{t.teacherDash.dailyReport}</h3>
                  <p className="text-sm text-muted-foreground">{t.teacherDash.dailyReportNote}</p>
                </div>
              </CardContent>
            </Card>
          </Link>

          <Link href="/teacher/report-cards" data-testid="link-report-cards">
            <Card className="hover-elevate cursor-pointer h-full">
              <CardContent className="flex items-center gap-4 py-6">
                <div className="p-3 rounded-md bg-secondary/10">
                  <FileText className="h-6 w-6 text-secondary" />
                </div>
                <div>
                  <h3 className="font-semibold">{t.teacherDash.reportCards}</h3>
                  <p className="text-sm text-muted-foreground">{t.teacherDash.reportCardsNote}</p>
                </div>
              </CardContent>
            </Card>
          </Link>

          <Link href="/teacher/most-improved" data-testid="link-most-improved">
            <Card className="hover-elevate cursor-pointer h-full">
              <CardContent className="flex items-center gap-4 py-6">
                <div className="p-3 rounded-md bg-secondary/10">
                  <Award className="h-6 w-6 text-secondary" />
                </div>
                <div>
                  <h3 className="font-semibold">{t.teacherDash.mostImproved}</h3>
                  <p className="text-sm text-muted-foreground">{t.teacherDash.mostImprovedNote}</p>
                </div>
              </CardContent>
            </Card>
          </Link>

          <Link href="/teacher/class-mastery" data-testid="link-class-mastery">
            <Card className="hover-elevate cursor-pointer h-full">
              <CardContent className="flex items-center gap-4 py-6">
                <div className="p-3 rounded-md bg-secondary/10">
                  <GraduationCap className="h-6 w-6 text-secondary" />
                </div>
                <div>
                  <h3 className="font-semibold">{t.teacherDash.classSkills}</h3>
                  <p className="text-sm text-muted-foreground">{t.teacherDash.classSkillsNote}</p>
                </div>
              </CardContent>
            </Card>
          </Link>

          <Link href="/teacher/question-bank" data-testid="link-question-bank">
            <Card className="hover-elevate cursor-pointer h-full">
              <CardContent className="flex items-center gap-4 py-6">
                <div className="p-3 rounded-md bg-secondary/10">
                  <Library className="h-6 w-6 text-secondary" />
                </div>
                <div>
                  <h3 className="font-semibold">{t.teacherDash.questionBank}</h3>
                  <p className="text-sm text-muted-foreground">{t.teacherDash.questionBankNote}</p>
                </div>
              </CardContent>
            </Card>
          </Link>

          <Link href="/teacher/game-plays" data-testid="link-game-plays">
            <Card className="hover-elevate cursor-pointer h-full">
              <CardContent className="flex items-center gap-4 py-6">
                <div className="p-3 rounded-md bg-secondary/10">
                  <Gamepad2 className="h-6 w-6 text-secondary" />
                </div>
                <div>
                  <h3 className="font-semibold">{t.teacherDash.gamePlays}</h3>
                  <p className="text-sm text-muted-foreground">{t.teacherDash.gamePlaysNote}</p>
                </div>
              </CardContent>
            </Card>
          </Link>

          <Dialog open={isAnnouncementDialogOpen} onOpenChange={setIsAnnouncementDialogOpen}>
            <DialogTrigger asChild>
              <Card className="hover-elevate cursor-pointer h-full">
                <CardContent className="flex items-center gap-4 py-6">
                  <div className="p-3 rounded-md bg-secondary/10">
                    <Megaphone className="h-6 w-6 text-secondary" />
                  </div>
                  <div>
                    <h3 className="font-semibold">{t.teacherDash.postAnnouncement}</h3>
                    <p className="text-sm text-muted-foreground">{t.teacherDash.postAnnouncementNote}</p>
                  </div>
                </CardContent>
              </Card>
            </DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>{t.teacherDash.postAnnouncement}</DialogTitle>
                <DialogDescription>{t.teacherDash.announcementFormNote}</DialogDescription>
              </DialogHeader>
              <div className="space-y-4 pt-4">
                <div>
                  <label className="text-sm font-medium">{t.teacherDash.announcementTitle}</label>
                  <Input
                    value={announcementTitle}
                    onChange={(e) => setAnnouncementTitle(e.target.value)}
                    placeholder={t.teacherDash.announcementTitlePlaceholder}
                    data-testid="input-announcement-title"
                  />
                </div>
                <div>
                  <label className="text-sm font-medium">{t.teacherDash.announcementContent}</label>
                  <Textarea
                    value={announcementContent}
                    onChange={(e) => setAnnouncementContent(e.target.value)}
                    placeholder={t.teacherDash.announcementContentPlaceholder}
                    className="min-h-[100px]"
                    data-testid="textarea-announcement-content"
                  />
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <label className="text-sm font-medium">{t.teacherDash.targetAudience}</label>
                    <Select value={announcementForm} onValueChange={setAnnouncementForm}>
                      <SelectTrigger data-testid="select-announcement-form">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">{t.teacherDash.allStudents}</SelectItem>
                        <SelectItem value="Stage 3">{t.teacherDash.onlyClass("Stage 3")}</SelectItem>
                        <SelectItem value="Stage 4">{t.teacherDash.onlyClass("Stage 4")}</SelectItem>
                        <SelectItem value="Stage 5">{t.teacherDash.onlyClass("Stage 5")}</SelectItem>
                        <SelectItem value="Stage 6">{t.teacherDash.onlyClass("Stage 6")}</SelectItem>
                        <SelectItem value="Form 1">{t.teacherDash.onlyClass("Form 1")}</SelectItem>
                        <SelectItem value="Form 2">{t.teacherDash.onlyClass("Form 2")}</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div>
                    <label className="text-sm font-medium">{t.teacherDash.priority}</label>
                    <Select value={announcementPriority} onValueChange={setAnnouncementPriority}>
                      <SelectTrigger data-testid="select-announcement-priority">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="normal">{t.teacherDash.priorityNormal}</SelectItem>
                        <SelectItem value="important">{t.teacherDash.priorityImportant}</SelectItem>
                        <SelectItem value="urgent">{t.teacherDash.priorityUrgent}</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>
                <Button
                  onClick={handlePostAnnouncement}
                  disabled={createAnnouncementMutation.isPending}
                  className="w-full"
                  data-testid="button-post-announcement"
                >
                  {createAnnouncementMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : <Megaphone className="h-4 w-4 mr-2" />}
                  Post announcement
                </Button>
              </div>
            </DialogContent>
          </Dialog>
        </div>

        {announcements && announcements.length > 0 && (
          <Card className="mb-6">
            <CardHeader>
              <div className="flex items-center gap-2">
                <Bell className="h-5 w-5 text-primary" />
                <CardTitle className="text-lg">{t.teacherDash.activeAnnouncements}</CardTitle>
              </div>
            </CardHeader>
            <CardContent>
              <div className="space-y-3 max-h-[600px] overflow-y-auto pr-1">
                {announcements.map((announcement) => (
                  <div key={announcement.id} className="flex items-start justify-between gap-3 p-3 rounded-md border">
                    <div className="flex-1">
                      <div className="flex items-center gap-2 flex-wrap mb-1">
                        <span className="font-medium">{announcement.title}</span>
                        {getPriorityBadge(announcement.priority)}
                        {announcement.form && <Badge variant="outline">{announcement.form}</Badge>}
                      </div>
                      <p className="text-sm text-muted-foreground line-clamp-2">{announcement.content}</p>
                      <p className="text-xs text-muted-foreground mt-1">
                        Posted {new Date(announcement.createdAt).toLocaleDateString()}
                      </p>
                    </div>
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => deleteAnnouncementMutation.mutate(announcement.id)}
                      data-testid={`button-delete-announcement-${announcement.id}`}
                    >
                      <Trash2 className="h-4 w-4 text-destructive" />
                    </Button>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        )}

        <div className="mb-6">
          <h2 className="text-lg font-semibold mb-3">{t.teacherDash.filterByClass}</h2>
          <div className="flex flex-wrap gap-2">
            <Button
              variant={activeClassFilter === "all" ? "default" : "outline"}
              size="sm"
              onClick={() => setActiveClassFilter("all")}
              data-testid="filter-class-all"
            >
              {t.teacherDash.allClasses}
            </Button>
            {classLevels.map((level) => {
              const count = assignments?.filter(a => a.form === level).length || 0;
              const pendingCount = pendingSubmissions.filter(s => getSubmissionForm(s) === level).length;
              return (
                <Button
                  key={level}
                  variant={activeClassFilter === level ? "default" : "outline"}
                  size="sm"
                  onClick={() => setActiveClassFilter(level)}
                  data-testid={`filter-class-${level.replace(" ", "-").toLowerCase()}`}
                  className="relative"
                >
                  {level}
                  {count > 0 && (
                    <Badge variant="secondary" className="ml-2 h-5 px-1.5 text-xs">{count}</Badge>
                  )}
                  {pendingCount > 0 && (
                    <Badge variant="destructive" className="ml-1 h-5 px-1.5 text-xs">{pendingCount}</Badge>
                  )}
                </Button>
              );
            })}
          </div>
        </div>

        <div className="grid gap-6 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <div className="flex items-center justify-between flex-wrap gap-2">
                <div>
                  <CardTitle>{t.teacherDash.assignments} {activeClassFilter !== "all" ? t.teacherDash.forClass(activeClassFilter) : ""}</CardTitle>
                  <CardDescription>
                    {activeClassFilter === "all" ? t.teacherDash.assignmentsAll : t.teacherDash.assignmentsFor(activeClassFilter)}
                  </CardDescription>
                </div>
                <Link href="/teacher/assignments/new">
                  <Button size="sm" data-testid="button-create-assignment">
                    <PlusCircle className="h-4 w-4 mr-2" />
                    {t.teacherDash.createAssignment}
                  </Button>
                </Link>
              </div>
            </CardHeader>
            <CardContent>
              {assignmentsLoading ? (
                <div className="flex items-center justify-center py-8">
                  <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
                </div>
              ) : assignmentsFailed ? (
                <QueryError error={assignmentsError} what={t.errors.thing.yourAssignments} onRetry={() => refetchAssignments()} data-testid="assignments-load-error" />
              ) : filteredAssignments.length > 0 ? (
                <div className="space-y-5 max-h-[600px] overflow-y-auto pr-1">
                  {/* Drafts first — these are the ones waiting for a tap. */}
                  {draftAssignments.length > 0 && (
                    <div className="space-y-3">
                      <div className="flex items-center gap-2 flex-wrap">
                        <FileClock className="h-4 w-4 text-amber-600" />
                        <h3 className="text-sm font-semibold" data-testid="heading-drafts">
                          {t.teacherDash.drafts(draftAssignments.length)}
                        </h3>
                        <span className="text-xs text-muted-foreground">
                          {t.teacherDash.draftNote}
                        </span>
                      </div>
                      {draftAssignments.map((assignment) => renderAssignmentRow(assignment, true))}
                    </div>
                  )}

                  {/* Live — already released to students. */}
                  {liveAssignments.length > 0 && (
                    <div className="space-y-3">
                      {draftAssignments.length > 0 && (
                        <div className="flex items-center gap-2">
                          <CheckCircle className="h-4 w-4 text-primary" />
                          <h3 className="text-sm font-semibold" data-testid="heading-live">
                            Live ({liveAssignments.length})
                          </h3>
                        </div>
                      )}
                      {liveAssignments.map((assignment) => renderAssignmentRow(assignment, false))}
                    </div>
                  )}
                </div>
              ) : (
                <div className="text-center py-8">
                  <FileText className="h-12 w-12 mx-auto text-muted-foreground mb-4" />
                  <p className="text-muted-foreground mb-4">
                    {activeClassFilter === "all" ? t.teacherDash.noAssignments : t.teacherDash.noAssignmentsFor(activeClassFilter)}
                  </p>
                  <Link href="/teacher/assignments/new">
                    <Button size="sm">{t.teacherDash.createAnAssignment}</Button>
                  </Link>
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>{t.teacherDash.pendingSubmissions} {activeClassFilter !== "all" ? t.teacherDash.forClass(activeClassFilter) : ""}</CardTitle>
              <CardDescription>
                {activeClassFilter === "all" ? t.teacherDash.pendingAll : t.teacherDash.pendingFor(activeClassFilter)}
              </CardDescription>
            </CardHeader>
            <CardContent>
              {submissionsLoading ? (
                <div className="flex items-center justify-center py-8">
                  <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
                </div>
              ) : submissionsFailed ? (
                <QueryError error={submissionsError} what={t.errors.thing.pendingSubmissions} onRetry={() => refetchSubmissions()} data-testid="submissions-load-error" />
              ) : filteredPendingSubmissions.length > 0 ? (
                <div className="space-y-3 max-h-[600px] overflow-y-auto pr-1">
                  {filteredPendingSubmissions.map((submission) => (
                    <Link key={submission.id} href={`/teacher/mark/${submission.id}`}>
                      <div className="flex items-center justify-between p-3 rounded-md border hover-elevate cursor-pointer">
                        <div className="flex items-center gap-3">
                          <AlertCircle className="h-5 w-5 text-secondary shrink-0" />
                          <div>
                            <p className="font-medium">{submission.studentName || "Student"}</p>
                            <p className="text-sm text-muted-foreground">
                              {submission.assignmentTitle || 'Assignment'}
                            </p>
                          </div>
                        </div>
                        <Badge variant="secondary">{t.teacherDash.needsReview}</Badge>
                      </div>
                    </Link>
                  ))}
                </div>
              ) : (
                <div className="text-center py-8">
                  <CheckCircle className="h-12 w-12 mx-auto text-primary mb-4" />
                  <p className="text-muted-foreground">
                    {activeClassFilter === "all" ? t.teacherDash.nothingToMark : t.teacherDash.nothingToMarkFor(activeClassFilter)}
                  </p>
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        {archivedAssignments && archivedAssignments.length > 0 && (
          <div className="mt-6">
            <Button
              variant="ghost"
              className="w-full flex items-center justify-center gap-2 mb-3"
              onClick={() => setShowArchived(!showArchived)}
              data-testid="button-toggle-archived"
            >
              <Archive className="h-4 w-4" />
              {t.teacherDash.archivedCount(archivedAssignments.length)}
              {showArchived ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
            </Button>
            {showArchived && (
              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2">
                    <Archive className="h-5 w-5" />
                    {t.teacherDash.archived}
                  </CardTitle>
                  <CardDescription>{t.teacherDash.archivedNote}</CardDescription>
                </CardHeader>
                <CardContent>
                  <div className="space-y-3 max-h-[600px] overflow-y-auto pr-1">
                    {archivedAssignments.map((assignment) => (
                      <div key={assignment.id} className="flex items-center justify-between p-3 rounded-md border">
                        <Link href={`/teacher/assignments/${assignment.id}`} className="flex items-center gap-3 flex-1 cursor-pointer">
                          <FileText className="h-5 w-5 text-muted-foreground shrink-0" />
                          <div>
                            <p className="font-medium">{assignment.title}</p>
                            <p className="text-sm text-muted-foreground">
                              {assignment.subject} - {assignment.form}
                            </p>
                          </div>
                        </Link>
                        <div className="flex items-center gap-2">
                          <Badge variant="outline">{t.teacherDash.marks(assignment.totalMarks)}</Badge>
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={(e) => handleArchiveAssignment(e, assignment.id, false)}
                            disabled={archivingId === assignment.id}
                            data-testid={`button-unarchive-assignment-${assignment.id}`}
                            title="Restore assignment"
                          >
                            {archivingId === assignment.id ? (
                              <Loader2 className="h-4 w-4 animate-spin" />
                            ) : (
                              <ArchiveRestore className="h-4 w-4 text-primary" />
                            )}
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={(e) => handleDeleteAssignment(e, assignment.id)}
                            disabled={deletingId === assignment.id}
                            data-testid={`button-delete-archived-${assignment.id}`}
                            title="Delete assignment"
                          >
                            {deletingId === assignment.id ? (
                              <Loader2 className="h-4 w-4 animate-spin" />
                            ) : (
                              <Trash2 className="h-4 w-4 text-destructive" />
                            )}
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>
                </CardContent>
              </Card>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
