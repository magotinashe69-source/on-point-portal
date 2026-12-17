import { useEffect, useState } from "react";
import { useLocation, Link, useParams } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { useAuth } from "@/lib/auth";
import { QueryError } from "@/components/QueryError";
import { ThemeToggle } from "@/components/theme-toggle";
import { LanguageToggle } from "@/components/language-toggle";
import { markFeedback, useT } from "@/lib/i18n";
import { ArrowLeft, Loader2, CheckCircle, XCircle, Trophy, MessageSquare, Image as ImageIcon, RotateCcw } from "lucide-react";
import { Lightbox } from "@/components/Lightbox";
import { isFullyAutoMarked } from "@shared/auto-marking";
import type { Submission, Assignment, Mark } from "@shared/schema";
import { XpRewardBadge } from "@/components/XpRewardBadge";
import { takePendingXp } from "@/lib/xp-handoff";
import { ResourcePayout } from "@/components/ResourcePayout";
import { ExplainThis, type TutorStatus } from "@/components/ExplainThis";
import { isTutorForm } from "@shared/tutor";
import { takePendingResources } from "@/lib/dream-handoff";
import logoPath from "@assets/logo.webp";

export default function ViewResults() {
  const t = useT();
  const { id } = useParams<{ id: string }>();
  const [, setLocation] = useLocation();
  const { student } = useAuth();
  const [lightboxImages, setLightboxImages] = useState<string[]>([]);
  const [lightboxIndex, setLightboxIndex] = useState(0);
  // The XP just earned for this submission, handed off from the submit page.
  // Read once on mount (and cleared) so the animation shows only right after
  // submitting, not every time old results are reopened.
  const [xpAward] = useState(() => (id ? takePendingXp(Number(id)) : undefined));
  // The Dream World resources just earned, handed off from the submit page.
  const [resourcePayout] = useState(() => (id ? takePendingResources(Number(id)) : undefined));

  useEffect(() => {
    if (!student) {
      setLocation("/student/login");
    }
  }, [student, setLocation]);

  const { data: submissionData, isLoading: submissionLoading, isError: submissionFailed, error: submissionError, refetch: refetchSubmission } = useQuery<Submission & { assignment?: Assignment }>({
    queryKey: ["/api/submissions", id],
    enabled: !!student && !!id,
  });

  // Use the assignment embedded in the submission response (returned by /api/submissions/:id)
  const submission = submissionData;
  const assignment = submissionData?.assignment;

  // The mark also carries the model answers for any written question that has
  // one, keyed by question id. They arrive HERE rather than with the questions
  // themselves, so a good answer is never sitting in the page before the work
  // has been marked. See GET /api/marks/:submissionId.
  const { data: mark } = useQuery<Mark & { modelAnswers?: Record<string, string> }>({
    queryKey: ["/api/marks", id],
    enabled: !!submission && submission.status === "MARKED",
  });

  // "Explain this", the AI homework helper: for Stage 3 and up, once the work
  // is marked. The server decides who may use it; the class here only saves
  // asking when the answer is sure to be no.
  const { data: tutorStatus } = useQuery<TutorStatus>({
    queryKey: ["/api/tutor/status"],
    enabled: !!student && isTutorForm(student.form) && submission?.status === "MARKED",
  });

  if (!student) return null;

  const rawScore = mark?.totalScore || 0;
  const totalMarks = assignment?.totalMarks || 1;
  const percentage = mark ? Math.round((rawScore / totalMarks) * 100) : 0;

  const getGradeColor = (pct: number) => {
    if (pct >= 80) return "text-green-600 dark:text-green-400";
    if (pct >= 60) return "text-primary";
    if (pct >= 40) return "text-yellow-600 dark:text-yellow-400";
    return "text-destructive";
  };

  const getGradeLabel = (pct: number) => {
    if (pct >= 80) return "Very strong";
    if (pct >= 60) return "Good";
    if (pct >= 40) return "Nearly there";
    return "Needs Improvement";
  };

  return (
    <div className="min-h-screen bg-background">
      {lightboxImages.length > 0 && (
        <Lightbox
          images={lightboxImages}
          index={lightboxIndex}
          onClose={() => setLightboxImages([])}
          onChange={setLightboxIndex}
        />
      )}
      <header className="sticky top-0 z-50 w-full border-b bg-background/95 backdrop-blur">
        <div className="container mx-auto flex h-16 items-center justify-between gap-4 px-4">
          <Link href="/student/dashboard" className="flex items-center gap-2">
            <ArrowLeft className="h-4 w-4" />
            <span className="text-sm">{t.submit.backToDashboard}</span>
          </Link>
          <div className="flex items-center gap-3">
            <img src={logoPath} alt="On Point" className="h-8 w-auto" />
            <LanguageToggle />
            <ThemeToggle />
          </div>
        </div>
      </header>

      <main className="container mx-auto px-4 py-8 max-w-3xl">
        {submissionLoading ? (
          <div className="flex items-center justify-center py-16">
            <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
          </div>
        ) : submissionFailed ? (
          <QueryError error={submissionError} what={t.errors.thing.yourResult} role="student" variant="page" onRetry={() => refetchSubmission()} data-testid="result-load-error" />
        ) : submission && assignment && assignment.questions && mark ? (
          <>
            <Card className="mb-6">
              <CardHeader className="text-center">
                <div className="mx-auto mb-4 flex h-20 w-20 items-center justify-center rounded-full bg-primary/10">
                  <Trophy className={`h-10 w-10 ${getGradeColor(percentage)}`} />
                </div>
                <CardTitle className="text-2xl">{assignment.title}</CardTitle>
                <CardDescription>{assignment.subject} - {assignment.form}</CardDescription>
              </CardHeader>
              <CardContent>
                <div className="text-center mb-6">
                  <div className={`text-5xl font-bold mb-2 ${getGradeColor(percentage)}`} data-testid="text-score">
                    {rawScore}/{totalMarks}
                  </div>
                  <p className={`text-lg font-medium ${getGradeColor(percentage)}`}>
                    {getGradeLabel(percentage)}
                  </p>
                  <p className="text-muted-foreground">{percentage}%</p>
                </div>
                <Progress value={percentage} className="h-3" />

                {/* The "+X XP earned" reward moment (with a level-up burst). */}
                {xpAward && (
                  <div className="mt-5 flex justify-center">
                    <XpRewardBadge award={xpAward} />
                  </div>
                )}

                {/* Dream World resources earned for this assignment. */}
                {resourcePayout && (
                  <div className="mt-3 flex justify-center">
                    <ResourcePayout payout={resourcePayout} />
                  </div>
                )}

                {/* Auto-marked quizzes can be retried for a fresh instant score. */}
                {assignment.questions && isFullyAutoMarked(assignment.questions) && (
                  <div className="mt-6 flex justify-center">
                    <Button
                      onClick={() => setLocation(`/student/submit/${assignment.id}`)}
                      size="lg"
                      data-testid="button-try-again"
                    >
                      <RotateCcw className="h-4 w-4 mr-2" />
                      Try Again
                    </Button>
                  </div>
                )}
              </CardContent>
            </Card>

            {mark.feedback && (
              <Card className="mb-6">
                <CardHeader>
                  <CardTitle className="flex items-center gap-2">
                    <MessageSquare className="h-5 w-5" />
                    Teacher's Feedback
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <p className="whitespace-pre-wrap">{mark.feedback}</p>
                </CardContent>
              </Card>
            )}

            <div className="space-y-4">
              <h2 className="text-xl font-semibold">{t.results.questionResults}</h2>
              {assignment.questions.map((question, index) => {
                const studentAnswer = submission.answers.find(a => a.questionId === question.id);
                const questionMark = mark.questionMarks.find(qm => qm.questionId === question.id);
                const isCorrect = questionMark && questionMark.score === questionMark.maxScore;
                const questionPct = questionMark ? Math.round((questionMark.score / questionMark.maxScore) * 100) : 0;

                return (
                  <Card key={question.id}>
                    <CardHeader>
                      <div className="flex items-center justify-between flex-wrap gap-2">
                        <div className="flex items-center gap-2">
                          {isCorrect ? (
                            <CheckCircle className="h-5 w-5 text-green-600 dark:text-green-400" />
                          ) : (
                            <XCircle className="h-5 w-5 text-destructive" />
                          )}
                          <CardTitle className="text-lg">{t.results.question(index + 1)}</CardTitle>
                        </div>
                        <Badge 
                          variant={questionPct >= 60 ? "default" : "secondary"}
                          className={questionPct >= 80 ? "bg-green-600" : ""}
                        >
                          {questionMark?.score || 0}/{question.maxScore}
                        </Badge>
                      </div>
                      <CardDescription className="text-base whitespace-pre-line">
                        {question.questionText}
                      </CardDescription>
                      {question.imageUrls && question.imageUrls.length > 0 && (
                        <div className="flex flex-wrap gap-2 mt-3">
                          {question.imageUrls.map((url, imgIndex) => (
                            <img 
                              key={imgIndex}
                              src={url} 
                              alt={t.results.questionImageAlt(index + 1, imgIndex + 1)}
                              className="max-h-48 rounded-md border object-contain hover:opacity-80 transition-opacity cursor-pointer"
                              onClick={() => { setLightboxImages(question.imageUrls!); setLightboxIndex(imgIndex); }}
                              data-testid={`image-question-${index}-${imgIndex}`}
                            />
                          ))}
                        </div>
                      )}
                    </CardHeader>
                    <CardContent className="space-y-4">
                      <div className="p-3 bg-muted rounded-md">
                        <p className="text-sm font-medium mb-1">{t.results.yourAnswer}</p>
                        <p className="whitespace-pre-wrap text-sm">
                          {studentAnswer?.answerText || <em className="text-muted-foreground">{t.results.noAnswerProvided}</em>}
                        </p>
                        {studentAnswer?.imageUrls && studentAnswer.imageUrls.length > 0 && (
                          <div className="border-t pt-3 mt-3">
                            <p className="text-sm font-medium mb-2 flex items-center gap-2">
                              <ImageIcon className="h-4 w-4" />
                              Your Attached Images ({studentAnswer.imageUrls.length})
                            </p>
                            <div className="flex flex-wrap gap-3">
                              {studentAnswer.imageUrls.map((url, imgIdx) => (
                                <img
                                  key={imgIdx}
                                  src={url}
                                  alt={t.results.attachmentAlt(imgIdx + 1)}
                                  className="h-24 w-24 object-cover rounded-md border shadow-sm hover:shadow-md transition-shadow cursor-pointer"
                                  onClick={() => { setLightboxImages(studentAnswer.imageUrls!); setLightboxIndex(imgIdx); }}
                                  data-testid={`image-answer-${index}-${imgIdx}`}
                                />
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                      {/* What a good answer looks like, when the teacher wrote
                          one. Deliberately NOT called "the correct answer": a
                          written question has no single right answer, and a
                          pupil who wrote something quite different may still
                          have full marks. Saying otherwise would tell a child
                          they were wrong when their teacher had said they were
                          not. */}
                      {mark?.modelAnswers?.[question.id] && (
                        <div
                          className="p-3 bg-green-50 dark:bg-green-950/40 rounded-md border-l-4 border-green-500"
                          data-testid={`panel-model-answer-${index}`}
                        >
                          <p className="text-sm font-medium mb-1">{t.results.modelAnswer}</p>
                          <p className="text-sm whitespace-pre-wrap" data-testid={`text-model-answer-${index}`}>
                            {mark.modelAnswers[question.id]}
                          </p>
                          <p className="text-xs text-muted-foreground mt-2">
                            {t.results.modelAnswerNote}
                          </p>
                        </div>
                      )}

                      {questionMark?.feedback && (
                        <div className="p-3 bg-primary/5 rounded-md border-l-4 border-primary">
                          <p className="text-sm font-medium mb-1">{t.results.feedback}</p>
                          <p className="text-sm">{markFeedback(t, questionMark)}</p>
                        </div>
                      )}

                      {/* Most useful where the answer was not fully right. */}
                      {questionMark && !isCorrect && tutorStatus?.available && (
                        <ExplainThis
                          submissionId={submission.id}
                          questionId={question.id}
                          index={index}
                          status={tutorStatus}
                          retryHref={assignment.questions && isFullyAutoMarked(assignment.questions) ? `/student/submit/${assignment.id}` : null}
                        />
                      )}
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          </>
        ) : submission && submission.status === "SUBMITTED" ? (
          <div className="text-center py-16">
            <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-secondary/10">
              <Loader2 className="h-8 w-8 text-secondary animate-spin" />
            </div>
            <h2 className="text-xl font-semibold mb-2">{t.results.awaitingReview}</h2>
            <p className="text-muted-foreground">{t.results.beingReviewed}</p>
          </div>
        ) : (
          <div className="text-center py-16">
            <p className="text-muted-foreground">{t.results.notFound}</p>
          </div>
        )}
      </main>
    </div>
  );
}
