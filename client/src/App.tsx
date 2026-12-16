import { Switch, Route, Redirect } from "wouter";
import { queryClient } from "./lib/queryClient";
import { QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ThemeProvider } from "@/components/theme-provider";
import { AuthProvider, useAuth } from "@/lib/auth";
import { useOfflineSync } from "@/hooks/use-offline";
import { LanguageProvider } from "@/lib/i18n";
import NotFound from "@/pages/not-found";
import Landing from "@/pages/landing";
import ComingSoon from "@/pages/coming-soon";
import PrivacyPolicy from "@/pages/privacy";
import TermsOfService from "@/pages/terms";
import TeacherLogin from "@/pages/teacher/login";
import TeacherRegister from "@/pages/teacher/register";
import StaffPage from "@/pages/teacher/staff";
import TeacherDashboard from "@/pages/teacher/dashboard";
import CreateAssignment from "@/pages/teacher/create-assignment";
import AssignmentDetail from "@/pages/teacher/assignment-detail";
import MarkSubmission from "@/pages/teacher/mark-submission";
import TeacherResources from "@/pages/teacher/resources";
import TeacherLessons from "@/pages/teacher/lessons";
import TeacherOnlineLessons from "@/pages/teacher/online-lessons";
import TeacherKidsActivities from "@/pages/teacher/kids-activities";
import TeacherWeeklyReports from "@/pages/teacher/weekly-reports";
import StudentManagement from "@/pages/teacher/students";
import TeacherReports from "@/pages/teacher/reports";
import GradeBook from "@/pages/teacher/gradebook";
import SubmissionReview from "@/pages/teacher/submission-review";
import TeacherExport from "@/pages/teacher/export";
import DailyReport from "@/pages/teacher/daily-report";
import TeacherGamePlays from "@/pages/teacher/game-plays";
import QuestionBankPage from "@/pages/teacher/question-bank";
import ClassMasteryPage from "@/pages/teacher/class-mastery";
import ParentLogin from "@/pages/parent/login";
import ParentDashboard from "@/pages/parent/dashboard";
import { ParentWorkList, ParentWorkDetail } from "@/pages/parent/work";
import ParentSupport from "@/pages/parent/support";
import StudentLogin from "@/pages/student/login";
import StudentDashboard from "@/pages/student/dashboard";
import SubmitAssignment from "@/pages/student/submit-assignment";
import ViewResults from "@/pages/student/view-results";
import StudentResources from "@/pages/student/resources";
import StudentLessons from "@/pages/student/lessons";
import TreasureIsland from "@/pages/student/treasure-island";
import PenaltyShootout from "@/pages/student/penalty-shootout";
import TargetBlaster from "@/pages/student/target-blaster";
import CertificatesPage from "@/pages/student/certificates";
import CertificatePage from "@/pages/student/certificate";
import KidsHome from "@/pages/kids/home";
import KidsLogin from "@/pages/kids/login";
import KidsLessons from "@/pages/kids/lessons";
import KidsPlay from "@/pages/kids/play";
import { isKidsForm } from "@shared/schema";
import MostImprovedPage from "@/pages/teacher/most-improved";
import ReportCardsPage from "@/pages/teacher/report-cards";
// Dream World is retired. Its pages (dream-world, visit, town-view, certificate)
// are still in the repo but are no longer imported or routed to — see the
// redirects below.

function Router() {
  return (
    <Switch>
      <Route path="/" component={Landing} />
      {/* The Privacy Policy and Terms of Service. Public on purpose: somebody
          deciding whether to sign in has to be able to read them first. */}
      <Route path="/privacy" component={PrivacyPolicy} />
      <Route path="/terms" component={TermsOfService} />
      {/* Placeholder pages for features that are not built yet. */}
      <Route path="/games">{() => <ComingSoon title="Games" message="Boss Battles and Quiz Battles are not ready yet." />}</Route>
      <Route path="/rewards">{() => <ComingSoon title="Rewards" message="Treasures and ranks are not ready yet." />}</Route>
      <Route path="/teacher/login" component={TeacherLogin} />
      <Route path="/teacher/register" component={TeacherRegister} />
      <Route path="/teacher/staff" component={StaffPage} />
      <Route path="/teacher/dashboard" component={TeacherDashboard} />
      <Route path="/teacher/assignments/new" component={CreateAssignment} />
      <Route path="/teacher/assignments/:id/edit" component={CreateAssignment} />
      <Route path="/teacher/assignments/:id" component={AssignmentDetail} />
      <Route path="/teacher/mark/:id" component={MarkSubmission} />
      <Route path="/teacher/resources" component={TeacherResources} />
      <Route path="/teacher/lessons" component={TeacherLessons} />
      <Route path="/teacher/online-lessons" component={TeacherOnlineLessons} />
      <Route path="/teacher/kids-activities" component={TeacherKidsActivities} />
      <Route path="/teacher/weekly-reports" component={TeacherWeeklyReports} />
      <Route path="/teacher/students" component={StudentManagement} />
      <Route path="/teacher/reports" component={TeacherReports} />
      <Route path="/teacher/gradebook" component={GradeBook} />
      <Route path="/teacher/submissions/:id" component={SubmissionReview} />
      <Route path="/teacher/export" component={TeacherExport} />
      <Route path="/teacher/daily-report" component={DailyReport} />
      <Route path="/teacher/game-plays" component={TeacherGamePlays} />
      <Route path="/teacher/question-bank" component={QuestionBankPage} />
      <Route path="/teacher/class-mastery" component={ClassMasteryPage} />
      <Route path="/teacher/most-improved" component={MostImprovedPage} />
      <Route path="/teacher/report-cards" component={ReportCardsPage} />
      {/* Parent portal. A parent account can only ever see its own child —
          the server enforces that on every request, not these routes. */}
      <Route path="/parent/login" component={ParentLogin} />
      <Route path="/parent/dashboard" component={ParentDashboard} />
      {/* Completed work, and one piece opened up question by question. The
          submission id in the second address is the only id anywhere in the
          parent portal, and the server checks it belongs to this parent's
          child before answering — see requireParentSubmission. */}
      <Route path="/parent/work" component={ParentWorkList} />
      <Route path="/parent/work/:submissionId" component={ParentWorkDetail} />
      <Route path="/parent/support" component={ParentSupport} />
      <Route path="/student/login" component={StudentLogin} />
      <Route path="/student/dashboard" component={StudentHome} />
      {/* On Point Kids, for ECD A to Stage 2. Each page sends anyone else away. */}
      <Route path="/kids/login" component={KidsLogin} />
      <Route path="/kids" component={KidsHome} />
      <Route path="/kids/lessons" component={KidsLessons} />
      <Route path="/kids/play/:id" component={KidsPlay} />
      <Route path="/student/submit/:id" component={SubmitAssignment} />
      <Route path="/student/results/:id" component={ViewResults} />
      <Route path="/student/resources" component={StudentResources} />
      <Route path="/student/lessons" component={StudentLessons} />
      <Route path="/student/treasure" component={TreasureIsland} />
      {/* Penalty Shootout is primary-only; the page itself sends Forms back to
          their dashboard, and every endpoint behind it refuses them too. */}
      <Route path="/student/penalty" component={PenaltyShootout} />
      {/* Target Blaster, like the other two games, is Stages 3-6 only.
          The page sends Forms back and every endpoint refuses them. */}
      <Route path="/student/blaster" component={TargetBlaster} />
      <Route path="/student/certificates" component={CertificatesPage} />
      <Route path="/student/certificate/:id" component={CertificatePage} />
      {/* Dream World is retired. An old bookmark or a typed address lands back
          on the dashboard instead of opening a game we no longer run. Nothing
          has been deleted — the towns are all still saved. */}
      <Route path="/student/dream-world">{() => <Redirect to="/student/dashboard" />}</Route>
      <Route path="/student/visit">{() => <Redirect to="/student/dashboard" />}</Route>
      <Route path="/student/town/:id">{() => <Redirect to="/student/dashboard" />}</Route>
      {/* The bare /student/certificate address belonged to the Town Award, which
          went with Dream World. Certificates are a real feature again, so it now
          leads to the list rather than back to the dashboard. */}
      <Route path="/student/certificate">{() => <Redirect to="/student/certificates" />}</Route>
      <Route component={NotFound} />
    </Switch>
  );
}

/**
 * A pupil's home screen. The youngest classes have their own, On Point Kids;
 * everyone else keeps the normal one. Signing in always lands here.
 */
function StudentHome() {
  const { student } = useAuth();
  if (student && isKidsForm(student.form)) return <Redirect to="/kids" />;
  return <StudentDashboard />;
}

/** Sends a learner's waiting homework from whichever page they are on. */
function OfflineSync() {
  const { student } = useAuth();
  useOfflineSync(student?.id);
  return null;
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider defaultTheme="light">
        <LanguageProvider>
          <AuthProvider>
            <TooltipProvider>
              <Toaster />
              <OfflineSync />
              <Router />
            </TooltipProvider>
          </AuthProvider>
        </LanguageProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
}

export default App;
