import { useState, useEffect, useRef, useCallback } from "react";
import { useLocation, Link, useParams } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/lib/auth";
import { QueryError } from "@/components/QueryError";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { ThemeToggle } from "@/components/theme-toggle";
import { LanguageToggle } from "@/components/language-toggle";
import { serverMessage, useT } from "@/lib/i18n";
import { ArrowLeft, Loader2, Send, Calendar, BookOpen, Edit, AlertTriangle, ImagePlus, X, FileText, Paperclip, Circle, CheckCircle2, CloudOff, Smartphone } from "lucide-react";
import { AttachmentDisplay } from "@/components/FileAttachmentZone";
import { Lightbox } from "@/components/Lightbox";
import { useUpload } from "@/hooks/use-upload";
import { isFullyAutoMarked } from "@shared/auto-marking";
import type { Assignment, Submission, StudentReward } from "@shared/schema";
import { TreasureRewardModal } from "@/components/TreasureRewardModal";
import { setPendingXp, type XpAward } from "@/lib/xp-handoff";
import { setPendingResources } from "@/lib/dream-handoff";
import type { Wallet } from "@shared/dreamworld";
import logoPath from "@assets/logo.webp";
// --- Offline mode ---
// A child with no signal must still be able to open a paper they have opened
// before, carry on answering it, and hand it in. The questions and the answers
// so far are kept on this device; finished work waits in the outbox.
import { answersToShow, homeworkStatus, interpretReply, newClientId, waitingFor, type OutboxItem } from "@shared/offline";
import { keepDraft, keepLastMomentCopy, keepPaper, readPaper, removePaper, type SavedPaper } from "@/lib/offline-db";
import { leaveForLater, recentlySent, schoolHasIt, takeBack, writeDownHandIn } from "@/lib/outbox";
import { useOnline, useOutbox } from "@/hooks/use-offline";
import { HomeworkStatus } from "@/components/HomeworkStatus";

const MIN_ANSWER_LENGTH = 30;

/** How long after the last key press the answers are written to the phone. */
const SAVE_ANSWERS_AFTER_MS = 500;

const answerSchema = z.object({
  questionId: z.string(),
  answerText: z.string().min(1, "Answer is required"),
  imageUrls: z.array(z.string()).optional(),
});

const submitFormSchema = z.object({
  answers: z.array(answerSchema),
});

type SubmitForm = z.infer<typeof submitFormSchema>;

interface ExistingSubmission extends Submission {
  status: string;
}

interface ThinAnswer {
  questionNumber: number;
  charCount: number;
}

/** A fresh page for each paper, so one paper's answers never reach another. */
export default function SubmitAssignment() {
  const { id } = useParams<{ id: string }>();
  const { student } = useAuth();
  return <HomeworkPage key={`${student?.id}:${id}`} id={id} />;
}

function HomeworkPage({ id }: { id: string }) {
  const [, setLocation] = useLocation();
  const { student } = useAuth();
  const { toast } = useToast();
  const t = useT();
  const [isLoading, setIsLoading] = useState(false);
  const [lightboxImages, setLightboxImages] = useState<string[]>([]);
  const [lightboxIndex, setLightboxIndex] = useState(0);
  const [showWarningDialog, setShowWarningDialog] = useState(false);
  const [thinAnswers, setThinAnswers] = useState<ThinAnswer[]>([]);
  const [pendingValues, setPendingValues] = useState<SubmitForm | null>(null);
  // The treasure just earned, if any — shows the chest-opening reward pop-up.
  const [earnedReward, setEarnedReward] = useState<StudentReward | null>(null);
  // The XP earned on this submission, shown inside the chest pop-up.
  const [earnedXp, setEarnedXp] = useState<XpAward | null>(null);
  // The Dream World resources earned, shown inside the chest pop-up.
  const [earnedResources, setEarnedResources] = useState<Wallet | null>(null);

  useEffect(() => {
    if (!student) {
      setLocation("/student/login");
    }
  }, [student, setLocation]);

  const { data: liveAssignment, isLoading: assignmentLoading, isError: assignmentFailed, error: assignmentError, refetch: refetchAssignment } = useQuery<Assignment>({
    queryKey: ["/api/assignments", id],
    enabled: !!student && !!id,
  });

  const { data: existingSubmissions, isError: submissionsFailed } = useQuery<ExistingSubmission[]>({
    queryKey: ["/api/submissions", { assignmentId: id, studentId: student?.id }],
    enabled: !!student && !!id,
  });

  const online = useOnline();

  // This paper as kept on this phone: the questions, and the answers so far.
  // undefined means "not looked yet", which is not the same as null, "none".
  const [savedPaper, setSavedPaper] = useState<SavedPaper | null | undefined>(undefined);
  // True once the phone has refused to keep something. The child is told.
  const [cannotKeep, setCannotKeep] = useState(false);

  useEffect(() => {
    if (!student) return;
    readPaper(student.id, parseInt(id))
      .then((paper) => setSavedPaper(paper ?? null))
      .catch(() => setSavedPaper(null)); // no offline storage here — carry on as normal
  }, [student, id]);

  // The paper from the server when there is one, otherwise the saved copy.
  const assignment = liveAssignment ?? (savedPaper?.assignment as Assignment | undefined);

  // Whether this page can actually reach the school.
  //
  // navigator.onLine is not enough on its own, and a real test caught it: after
  // reopening the app with the network pulled, the phone still said it was
  // online — it only knows whether it is attached to something, not whether
  // that something can reach us. So the page's own failed request counts as
  // evidence too. If we are reading this paper off the device because the
  // server could not be reached, we are offline, whatever the phone claims.
  const cannotReachSchool = !online || (assignmentFailed && !liveAssignment && !!savedPaper);

  // Finished work for this paper still on its way to the school.
  const { items: outboxItems, loaded: outboxLoaded } = useOutbox(student?.id);
  const waitingItem = waitingFor(outboxItems, parseInt(id));
  // Sent a moment ago, and the list from the school has not caught up yet.
  const [handedInHere, setHandedInHere] = useState(false);
  const justArrived = handedInHere || recentlySent(student?.id).some((s) => s.assignmentId === parseInt(id));

  const existingSubmission = existingSubmissions?.[0];
  const isEditing = !!existingSubmission;
  // Handed in, but not something that can be changed yet. Changing it now would
  // leave the phone and the school holding two different versions.
  const isWaiting = !isEditing && (!!waitingItem || justArrived);
  const status = homeworkStatus({ atSchool: isEditing || justArrived, waitingToSend: !!waitingItem });
  const isMarked = existingSubmission?.status === "MARKED";
  // Auto-marked assignments can be retried, so they stay editable even once
  // they show as "marked".
  const isAutoMarked = assignment ? isFullyAutoMarked(assignment.questions) : false;
  const lockedByTeacherMark = isMarked && !isAutoMarked;

  const isDeadlinePassed = assignment ? new Date() > new Date(assignment.dueDate) : false;
  const hasExtension = assignment?.extendedDeadlines?.find(e => e.studentId === student?.id);
  const effectiveDeadlinePassed = hasExtension
    ? new Date() > new Date(hasExtension.newDueDate)
    : isDeadlinePassed;

  const canEdit = isEditing && !isMarked;

  const form = useForm<SubmitForm>({
    resolver: zodResolver(submitFormSchema),
    defaultValues: {
      answers: [],
    },
  });

  // Whose answers the boxes are showing: "new" for work not handed in yet, or
  // the id of the submission being changed. null until they are first filled.
  const filledFor = useRef<string | null>(null);

  // Until the phone has been read the boxes cannot be filled, so they are locked:
  // anything typed first would be wiped when they were. Normally this is too
  // quick to see. If the phone's storage is stuck it is five seconds at most.
  const stillReading = savedPaper === undefined || !outboxLoaded;

  useEffect(() => {
    // Wait until the phone has been read, or blank boxes would appear first and
    // then be mistaken for what the child wrote.
    if (!assignment || stillReading) return;
    const questionIds = assignment.questions.map((q) => q.id);
    const fillFor = existingSubmission ? `submission:${existingSubmission.id}` : "new";
    // The paper can load again at any moment — the signal coming back is enough.
    // What is already typed always wins over what was saved.
    const typedNow = filledFor.current === fillFor ? form.getValues("answers") : null;
    form.reset({
      answers: existingSubmission
        ? answersToShow(questionIds, typedNow, existingSubmission.answers)
        : answersToShow(questionIds, typedNow, waitingItem?.answers, savedPaper?.draft),
    });
    filledFor.current = fillFor;
  }, [assignment, existingSubmission, savedPaper, stillReading, waitingItem, form]);

  // --- Keeping this homework on the phone ---

  // Finished work is already written down whole, so its answers are left alone.
  const isWaitingNow = useRef(isWaiting);
  isWaitingNow.current = isWaiting;

  // Write the answers down shortly after the child stops typing, and at once
  // when the app is hidden or closed: a phone often gives no other warning.
  const saveTimer = useRef<number | null>(null);
  const saveAnswersNow = useCallback(async () => {
    if (saveTimer.current === null) return; // nothing new to save
    window.clearTimeout(saveTimer.current);
    saveTimer.current = null;
    // Only a first attempt. Work already at the school is changed there.
    if (!student || filledFor.current !== "new" || isWaitingNow.current) return;
    try {
      await keepDraft(student.id, parseInt(id), form.getValues("answers"));
    } catch {
      setCannotKeep(true);
    }
  }, [student, id, form]);

  useEffect(() => {
    const typing = form.watch(() => {
      if (filledFor.current !== "new") return;
      if (saveTimer.current !== null) window.clearTimeout(saveTimer.current);
      saveTimer.current = window.setTimeout(() => void saveAnswersNow(), SAVE_ANSWERS_AFTER_MS);
    });
    const onLeave = () => {
      if (!student || filledFor.current !== "new" || isWaitingNow.current) return;
      // Both: the copy is there at once if the app is closing, and the ordinary
      // save replaces it if the app was only put aside.
      const answers = form.getValues("answers");
      keepLastMomentCopy(student.id, parseInt(id), answers);
      void saveAnswersNow();
    };
    const onHide = () => { if (document.visibilityState === "hidden") onLeave(); };
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("pagehide", onLeave);
    return () => {
      typing.unsubscribe();
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("pagehide", onLeave);
      void saveAnswersNow();
    };
  }, [form, saveAnswersNow, student, id]);

  // Opening a homework while online is all it takes to keep it. What is kept is
  // exactly what the server sent, which already has the answer key stripped out
  // of it by assignmentForStudent(). Once the school has the work the phone has
  // no more use for it, and it is removed.
  const notHandedInYet = !isEditing && !isWaiting && (existingSubmissions !== undefined || submissionsFailed);
  useEffect(() => {
    if (!student || !liveAssignment || savedPaper === undefined || !outboxLoaded) return;
    if (isEditing) {
      void removePaper(student.id, liveAssignment.id).catch(() => { /* tidying only */ });
      return;
    }
    if (!notHandedInYet) return;
    keepPaper(student.id, liveAssignment.id, liveAssignment)
      .then((paper) => {
        setSavedPaper((current) => current ?? paper ?? null);
        // Anything typed before the paper was on the phone had nowhere to go.
        if (filledFor.current === "new" && form.getValues("answers").some((a) => a.answerText)) {
          return keepDraft(student.id, liveAssignment.id, form.getValues("answers")).then(() => undefined);
        }
      })
      .catch(() => setCannotKeep(true));
    // savedPaper is only here to wait for the first read, so its answers are
    // not a reason to save the questions again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [student, liveAssignment, savedPaper === undefined, outboxLoaded, isEditing, notHandedInYet, form]);

  // Used only when this phone cannot store anything. Otherwise the id is kept
  // with the paper — see writeDownHandIn().
  const spareId = useRef<string | null>(null);

  /** Tell the child their work is safe, and go back to the home screen. */
  function keptForLater() {
    toast({
      title: t.offline.handedInOffline,
      description: t.offline.handedInOfflineDetail,
    });
    setLocation("/student/dashboard");
  }

  async function doSubmit(values: SubmitForm) {
    if (!student || !assignment || isWaiting) return;

    setIsLoading(true);
    // The work as written down on this phone, once it has been.
    let written: OutboxItem | null = null;
    try {
      await saveAnswersNow();

      // No connection. Their work is finished, so it is saved here rather than
      // refused with an error — which is what used to happen, and what makes a
      // child think they have lost an evening's work.
      //
      // Only for a FIRST hand-in: changing work already handed in has to be
      // done against the server, or two phones could each save a different
      // version and one would quietly win.
      if (!isEditing) {
        try {
          // Written down BEFORE it is sent, so an app that dies in the middle
          // still has it. With a connection this page does the sending.
          written = await writeDownHandIn({
            studentId: student.id,
            assignmentId: assignment.id,
            assignmentTitle: assignment.title,
            answers: values.answers,
          }, !cannotReachSchool);
        } catch (storageError) {
          // No storage on this phone. Online it can still be sent the old way.
          if (cannotReachSchool) throw storageError;
        }
        if (cannotReachSchool) {
          keptForLater();
          return;
        }
      }

      let response;

      if (isEditing && existingSubmission) {
        response = await apiRequest("PUT", `/api/submissions/${existingSubmission.id}`, {
          answers: values.answers,
        });
      } else {
        response = await apiRequest("POST", "/api/submissions", {
          assignmentId: assignment.id,
          studentId: student.id,
          answers: values.answers,
          // Kept for every attempt, so the server can recognise the same work
          // arriving twice — after a lost reply, say — and store it once.
          clientSubmissionId: written?.clientId ?? (spareId.current ??= newClientId()),
        });
      }

      const data = await response.json();

      if (!isEditing) {
        const outcome = interpretReply({ status: response.status, body: data });
        // Neither a yes nor a no we understand: treat it as not arrived.
        if (outcome.kind !== "accepted" && outcome.kind !== "refused") throw new Error("No clear answer");
        if (outcome.kind === "accepted") {
          setHandedInHere(true);
          // Best effort. If it fails the work is sent again and recognised.
          if (written) await schoolHasIt(written).catch(() => {});
        } else if (written) {
          await takeBack(written.clientId).catch(() => {});
        }
      }

      if (data.success) {
        queryClient.invalidateQueries({ queryKey: ["/api/submissions"] });
        queryClient.invalidateQueries({ queryKey: ["/api/assignments"] });
        // XP may have changed — refresh the dashboard's level bar.
        queryClient.invalidateQueries({ queryKey: ["/api/students", student.id, "stats"] });

        const submissionId: number | undefined = data.submission?.id;

        // Primary students may earn a Treasure Hunt collectible. Celebrate with
        // the chest-opening pop-up, which also shows the XP earned, and let it
        // handle navigation.
        if (data.reward) {
          queryClient.invalidateQueries({ queryKey: ["/api/students/" + student.id + "/rewards"] });
          // Dream World resources may have changed — refresh the plot.
          queryClient.invalidateQueries({ queryKey: ["/api/students/" + student.id + "/dreamworld"] });
          setEarnedXp(data.xp ?? null);
          setEarnedResources(data.resources ?? null);
          setEarnedReward(data.reward);
          return;
        }

        // Auto-marked submissions earned XP and have an instant score: hand the
        // XP (and any Dream World payout) to the results screen and show the
        // reward moment there.
        if (data.xp && submissionId) {
          setPendingXp(submissionId, data.xp);
          if (data.resources) setPendingResources(submissionId, data.resources);
          setLocation(`/student/results/${submissionId}`);
          return;
        }

        // Hand-marked submissions have no instant score or XP — keep it simple.
        toast({
          title: isEditing ? t.submit.answersUpdated : t.submit.handedIn,
          description: isEditing ? t.submit.changesSaved : t.submit.teacherCanSee,
        });
        setLocation("/student/dashboard");
      } else {
        toast({
          title: t.submit.notHandedIn,
          description: serverMessage(t, data, t.submit.checkForm),
          variant: "destructive",
        });
      }
    } catch (error) {
      // The request never made it off the phone. The child has finished the
      // work, so keep it and send it later rather than throwing it away with a
      // "check your connection". Safe even if it DID reach the school and only
      // the reply was lost, because it carried an id the server recognises.
      //
      // With no storage on this phone there is nothing written down, and the
      // message below at least leaves their answers on the screen to try again.
      if (written) {
        await leaveForLater(written.clientId).catch(() => { /* picked up when the app next opens */ });
        keptForLater();
        return;
      }
      toast({
        title: t.submit.notHandedIn,
        description: t.common.checkConnection,
        variant: "destructive",
      });
    } finally {
      setIsLoading(false);
    }
  }

  function onSubmit(values: SubmitForm) {
    // Only warn about short answers on hand-marked (written) questions — a
    // one-word or single-number answer is expected for auto-marked types.
    const thin: ThinAnswer[] = values.answers
      .map((a, i) => ({ questionNumber: i + 1, charCount: a.answerText.trim().length, type: assignment?.questions[i]?.type }))
      .filter(a => (!a.type || a.type === "written") && a.charCount < MIN_ANSWER_LENGTH)
      .map(({ questionNumber, charCount }) => ({ questionNumber, charCount }));

    if (thin.length > 0) {
      setThinAnswers(thin);
      setPendingValues(values);
      setShowWarningDialog(true);
      return;
    }

    doSubmit(values);
  }

  function handleConfirmSubmitAnyway() {
    setShowWarningDialog(false);
    if (pendingValues) {
      doSubmit(pendingValues);
      setPendingValues(null);
    }
  }

  function handleGoBack() {
    setShowWarningDialog(false);
    setPendingValues(null);
    setThinAnswers([]);
  }

  const { uploadFile: uploadAnswerFile } = useUpload();
  const [answerUploading, setAnswerUploading] = useState<Record<number, boolean>>({});
  const [answerDragging, setAnswerDragging] = useState<Record<number, boolean>>({});
  const answerFileRefs = useRef<Record<number, HTMLInputElement | null>>({});

  const handleAnswerFileDrop = async (index: number, files: FileList | File[]) => {
    if (isWaiting) return; // handed in already, so nothing more can be added
    // A photo has to be uploaded to the school, so it cannot wait on the phone
    // the way typed answers can. Say so plainly instead of failing silently.
    if (cannotReachSchool) {
      toast({ title: t.offline.offlineBadge, description: t.offline.noPhotosOffline });
      return;
    }
    const fileArr = Array.from(files);
    setAnswerUploading(prev => ({ ...prev, [index]: true }));
    for (const file of fileArr) {
      const result = await uploadAnswerFile(file);
      if (result) {
        const current = form.getValues(`answers.${index}.imageUrls`) || [];
        form.setValue(`answers.${index}.imageUrls`, [...current, result.objectPath]);
      }
    }
    setAnswerUploading(prev => ({ ...prev, [index]: false }));
  };

  if (!student) return null;

  return (
    <div className="min-h-screen bg-background">
      {earnedReward && (
        <TreasureRewardModal
          rewardName={earnedReward.rewardName}
          xp={earnedXp}
          resources={earnedResources}
          onClose={() => setLocation("/student/dashboard")}
          onViewMap={() => setLocation("/student/treasure")}
        />
      )}

      {lightboxImages.length > 0 && (
        <Lightbox
          images={lightboxImages}
          index={lightboxIndex}
          onClose={() => setLightboxImages([])}
          onChange={setLightboxIndex}
        />
      )}

      <AlertDialog open={showWarningDialog} onOpenChange={setShowWarningDialog}>
        <AlertDialogContent data-testid="dialog-thin-answers">
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2">
              <AlertTriangle className="h-5 w-5 text-orange-500" />
              {t.submit.thinAnswersTitle}
            </AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-3">
                <p>{t.submit.thinAnswersIntro(thinAnswers.length)}</p>
                <ul className="space-y-1">
                  {thinAnswers.map(a => (
                    <li key={a.questionNumber} className="flex items-center gap-2 text-sm p-2 rounded-md bg-orange-50 dark:bg-orange-950/30 border border-orange-200 dark:border-orange-800">
                      <AlertTriangle className="h-3.5 w-3.5 text-orange-500 shrink-0" />
                      <span>
                        <strong>{t.submit.thinQuestionNumber(a.questionNumber)}</strong> — {t.submit.thinCharacters(a.charCount)}
                        <span className="text-muted-foreground ml-1">{t.submit.thinMinimum(MIN_ANSWER_LENGTH)}</span>
                      </span>
                    </li>
                  ))}
                </ul>
                <p className="text-sm text-muted-foreground">{t.submit.thinFooter}</p>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={handleGoBack} data-testid="button-go-back-improve">
              {t.submit.goBackImprove}
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={handleConfirmSubmitAnyway}
              className="bg-orange-500 hover:bg-orange-600 text-white"
              data-testid="button-submit-anyway"
            >
              {t.submit.submitAnyway}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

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
        {assignmentLoading && !assignment ? (
          <div className="flex items-center justify-center py-16">
            <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
          </div>
        ) : assignmentFailed && !assignment ? (
          <QueryError error={assignmentError} what={t.errors.thing.thisHomework} role="student" variant="page" onRetry={() => refetchAssignment()} data-testid="assignment-load-error" />
        ) : assignment ? (
          <>
            <Card className="mb-6">
              <CardHeader>
                <div className="flex items-center gap-3 mb-2 flex-wrap">
                  <CardTitle className="text-2xl">{assignment.title}</CardTitle>
                  <Badge variant="outline">{assignment.subject}</Badge>
                  <HomeworkStatus status={status} testId="homework-status" />
                </div>
                <CardDescription className="flex items-center gap-4 flex-wrap">
                  <span className="flex items-center gap-1">
                    <Calendar className="h-4 w-4" />
                    Due: {new Date(assignment.dueDate).toLocaleDateString()}
                  </span>
                  <span className="flex items-center gap-1">
                    <BookOpen className="h-4 w-4" />
                    {assignment.totalMarks} {assignment.totalMarks === 1 ? "mark" : "marks"}
                  </span>
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="p-4 bg-muted rounded-md">
                  <h3 className="font-semibold mb-2">{t.submit.instructions}</h3>
                  <p className="whitespace-pre-wrap text-sm">{assignment.instructions}</p>
                </div>

                {/* Opening it is what keeps it: there is no button to remember. */}
                {!isEditing && !isWaiting && (cannotKeep || savedPaper) && (
                  <p
                    className="text-xs text-muted-foreground flex items-center gap-1.5"
                    data-testid={cannotKeep ? "text-cannot-save" : "text-saved-offline"}
                  >
                    {cannotKeep ? <AlertTriangle className="h-3.5 w-3.5 shrink-0" /> : <Smartphone className="h-3.5 w-3.5 shrink-0" />}
                    {cannotKeep ? t.offline.cannotSave : t.offline.savedForOffline}
                  </p>
                )}
                {assignment.attachments && assignment.attachments.length > 0 && (
                  <div className="p-4 border rounded-md space-y-2">
                    <h3 className="font-semibold flex items-center gap-2 text-sm">
                      <Paperclip className="h-4 w-4" />
                      Reference Materials from Teacher ({assignment.attachments.length})
                    </h3>
                    <AttachmentDisplay attachments={assignment.attachments} title="" />
                  </div>
                )}
              </CardContent>
            </Card>

            {isWaiting && waitingItem && (
              <Alert className="mb-6" data-testid="alert-waiting-to-send">
                <Smartphone className="h-4 w-4" />
                <AlertDescription>{t.offline.waitingLocked}</AlertDescription>
              </Alert>
            )}

            {cannotReachSchool && !isWaiting && (
              <Alert className="mb-6" data-testid="alert-offline-paper">
                <CloudOff className="h-4 w-4" />
                <AlertDescription>
                  {isEditing
                    ? t.offline.cannotEditOffline
                    : `${t.offline.handedInOfflineDetail} ${t.offline.markComesLater}`}
                </AlertDescription>
              </Alert>
            )}

            <Form {...form}>
              <form onSubmit={form.handleSubmit(onSubmit)}>
                {/* Handed in and waiting to be sent: to be read, not changed. */}
                <fieldset disabled={isWaiting || stillReading} className="space-y-6 min-w-0">
                {assignment.questions.map((question, index) => (
                  <Card key={question.id}>
                    <CardHeader>
                      <div className="flex items-center justify-between flex-wrap gap-2">
                        <CardTitle className="text-lg">Question {index + 1}</CardTitle>
                        <Badge variant="secondary">{question.maxScore} {question.maxScore === 1 ? "mark" : "marks"}</Badge>
                      </div>
                      <CardDescription className="text-base text-foreground whitespace-pre-line">
                        {question.questionText}
                      </CardDescription>
                      {question.imageUrls && question.imageUrls.length > 0 && (
                        <div className="flex flex-wrap gap-2 mt-3">
                          {question.imageUrls.map((url, imgIndex) => (
                            <img
                              key={imgIndex}
                              src={url}
                              alt={`Question ${index + 1} image ${imgIndex + 1}`}
                              className="max-h-48 rounded-md border object-contain hover:opacity-80 transition-opacity cursor-pointer"
                              onClick={() => { setLightboxImages(question.imageUrls!); setLightboxIndex(imgIndex); }}
                              data-testid={`image-question-${index}-${imgIndex}`}
                            />
                          ))}
                        </div>
                      )}
                    </CardHeader>
                    <CardContent className="space-y-4">
                      {/* Multiple choice — tap an option */}
                      {question.type === "multiple_choice" ? (
                        <FormItem>
                          <FormLabel>{t.submit.chooseOne}</FormLabel>
                          <div className="space-y-2">
                            {(question.options || []).map((opt, optIdx) => {
                              const value = form.watch(`answers.${index}.answerText`) || "";
                              const selected = value === String(optIdx);
                              return (
                                <button
                                  key={optIdx}
                                  type="button"
                                  onClick={() => form.setValue(`answers.${index}.answerText`, String(optIdx), { shouldValidate: true })}
                                  className={`flex w-full items-center gap-3 rounded-md border p-3 text-left transition-colors ${selected ? "border-primary bg-primary/5" : "hover:bg-muted/50"}`}
                                  data-testid={`option-${index}-${optIdx}`}
                                >
                                  {selected
                                    ? <CheckCircle2 className="h-5 w-5 text-primary shrink-0" />
                                    : <Circle className="h-5 w-5 text-muted-foreground shrink-0" />}
                                  <span>{opt}</span>
                                </button>
                              );
                            })}
                          </div>
                        </FormItem>
                      ) : question.type === "true_false" ? (
                        <FormItem>
                          <FormLabel>{t.submit.chooseOne}</FormLabel>
                          <div className="flex gap-3">
                            {[{ v: "true", l: t.submit.true }, { v: "false", l: t.submit.false }].map(({ v, l }) => {
                              const selected = (form.watch(`answers.${index}.answerText`) || "") === v;
                              return (
                                <Button
                                  key={v}
                                  type="button"
                                  variant={selected ? "default" : "outline"}
                                  className="flex-1"
                                  onClick={() => form.setValue(`answers.${index}.answerText`, v, { shouldValidate: true })}
                                  data-testid={`tf-${index}-${v}`}
                                >
                                  {l}
                                </Button>
                              );
                            })}
                          </div>
                        </FormItem>
                      ) : question.type === "numeric" ? (
                        <FormField
                          control={form.control}
                          name={`answers.${index}.answerText`}
                          render={({ field }) => (
                            <FormItem>
                              <FormLabel>{t.submit.yourAnswerNumber}</FormLabel>
                              <FormControl>
                                <Input
                                  type="number"
                                  step="any"
                                  inputMode="decimal"
                                  placeholder={t.submit.typeNumber}
                                  data-testid={`input-number-${index}`}
                                  {...field}
                                />
                              </FormControl>
                              <FormMessage />
                            </FormItem>
                          )}
                        />
                      ) : question.type === "short_text" ? (
                        <FormField
                          control={form.control}
                          name={`answers.${index}.answerText`}
                          render={({ field }) => (
                            <FormItem>
                              <FormLabel>{t.submit.yourAnswer}</FormLabel>
                              <FormControl>
                                <Input
                                  placeholder={t.submit.typeShortAnswer}
                                  data-testid={`input-short-${index}`}
                                  {...field}
                                />
                              </FormControl>
                              <FormMessage />
                            </FormItem>
                          )}
                        />
                      ) : (
                        <FormField
                          control={form.control}
                          name={`answers.${index}.answerText`}
                          render={({ field }) => (
                            <FormItem>
                              <FormLabel>{t.submit.yourAnswer}</FormLabel>
                              <FormControl>
                                <Textarea
                                  placeholder={t.submit.typeAnswerHere}
                                  className="min-h-[120px]"
                                  data-testid={`textarea-answer-${index}`}
                                  {...field}
                                />
                              </FormControl>
                              <FormMessage />
                            </FormItem>
                          )}
                        />
                      )}

                      {/* Answer Attachment Zone — only for written (hand-marked) questions */}
                      {(question.type && question.type !== "written") ? null : (() => {
                        const currentUrls = form.watch(`answers.${index}.imageUrls`) || [];
                        const isDraggingHere = answerDragging[index] || false;
                        const isUploadingHere = answerUploading[index] || false;

                        const isImageUrl = (url: string) => {
                          const ext = url.split(".").pop()?.split("?")[0]?.toLowerCase() || "";
                          return ["jpg", "jpeg", "png", "gif", "webp", "svg"].includes(ext);
                        };
                        const getFilename = (url: string) => {
                          const parts = url.split("/");
                          return parts[parts.length - 1] || "file";
                        };

                        return (
                          <div className="space-y-3">
                            <p className="text-sm font-medium flex items-center gap-2">
                              <Paperclip className="h-4 w-4" />
                              {t.submit.attachFiles}
                            </p>

                            {currentUrls.length > 0 && (
                              <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
                                {currentUrls.map((url: string, imgIdx: number) => (
                                  <div key={imgIdx} className="relative group border rounded-lg overflow-hidden bg-muted/20" data-testid={`image-preview-${index}-${imgIdx}`}>
                                    {isImageUrl(url) ? (
                                      <a href={url} target="_blank" rel="noopener noreferrer">
                                        <img
                                          src={url}
                                          alt={`Attachment ${imgIdx + 1}`}
                                          className="h-20 w-full object-cover hover:opacity-90 transition-opacity"
                                        />
                                      </a>
                                    ) : (
                                      <a href={url} target="_blank" rel="noopener noreferrer" className="flex flex-col items-center justify-center h-20 gap-1 px-1 hover:bg-muted/50 transition-colors">
                                        <FileText className="h-7 w-7 text-red-500" />
                                        <span className="text-xs text-muted-foreground truncate w-full text-center px-1">{getFilename(url)}</span>
                                      </a>
                                    )}
                                    <button
                                      type="button"
                                      className="absolute top-1 right-1 bg-destructive text-destructive-foreground rounded-full h-5 w-5 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity"
                                      onClick={() => {
                                        const updated = currentUrls.filter((_: string, i: number) => i !== imgIdx);
                                        form.setValue(`answers.${index}.imageUrls`, updated);
                                      }}
                                      data-testid={`button-remove-image-${index}-${imgIdx}`}
                                    >
                                      <X className="h-3 w-3" />
                                    </button>
                                  </div>
                                ))}
                              </div>
                            )}

                            <div
                              onDragOver={(e) => { e.preventDefault(); setAnswerDragging(prev => ({ ...prev, [index]: true })); }}
                              onDragLeave={(e) => { e.preventDefault(); setAnswerDragging(prev => ({ ...prev, [index]: false })); }}
                              onDrop={async (e) => {
                                e.preventDefault();
                                setAnswerDragging(prev => ({ ...prev, [index]: false }));
                                if (e.dataTransfer.files.length > 0) {
                                  await handleAnswerFileDrop(index, e.dataTransfer.files);
                                }
                              }}
                              onClick={() => !isUploadingHere && answerFileRefs.current[index]?.click()}
                              className={`
                                border-2 border-dashed rounded-lg p-4 text-center cursor-pointer transition-colors
                                ${isDraggingHere ? "border-primary bg-primary/5" : "border-muted-foreground/25 hover:border-primary/50 hover:bg-muted/30"}
                                ${isUploadingHere ? "opacity-60 cursor-not-allowed" : ""}
                              `}
                              data-testid={`drop-zone-answer-${index}`}
                            >
                              <input
                                ref={(el) => { answerFileRefs.current[index] = el; }}
                                type="file"
                                accept="image/*,.pdf,.doc,.docx,.txt"
                                multiple
                                className="hidden"
                                onChange={async (e) => {
                                  if (e.target.files && e.target.files.length > 0) {
                                    await handleAnswerFileDrop(index, e.target.files);
                                  }
                                  if (e.target) e.target.value = "";
                                }}
                              />
                              <div className="flex flex-col items-center gap-1">
                                {isUploadingHere ? (
                                  <Loader2 className="h-5 w-5 animate-spin text-primary" />
                                ) : (
                                  <ImagePlus className="h-5 w-5 text-muted-foreground" />
                                )}
                                <p className="text-xs text-muted-foreground">
                                  {isUploadingHere ? t.submit.uploading : isDraggingHere ? t.submit.dropFilesHere : t.submit.dragAndDrop}
                                </p>
                              </div>
                            </div>
                          </div>
                        );
                      })()}
                    </CardContent>
                  </Card>
                ))}

                {effectiveDeadlinePassed && !isMarked && (
                  <Alert className="mb-4 border-orange-500 bg-orange-50 dark:bg-orange-950/30" data-testid="alert-late-submission">
                    <AlertTriangle className="h-4 w-4 text-orange-600" />
                    <AlertDescription className="text-orange-800 dark:text-orange-300">
                      <strong>{t.submit.deadlinePassed}</strong> {t.submit.deadlinePassedNote}
                    </AlertDescription>
                  </Alert>
                )}

                {isEditing && (
                  <Alert className="mb-4">
                    <Edit className="h-4 w-4" />
                    <AlertDescription>
                      {isAutoMarked && isMarked
                        ? t.submit.canRetryQuiz
                        : isMarked
                        ? t.submit.alreadyMarked
                        : t.submit.canStillChange}
                    </AlertDescription>
                  </Alert>
                )}

                <Button
                  type="submit"
                  className="w-full"
                  size="lg"
                  disabled={isLoading || isWaiting || stillReading || lockedByTeacherMark || (cannotReachSchool && isEditing)}
                  data-testid="button-submit"
                >
                  {isLoading ? (
                    <Loader2 className="h-4 w-4 animate-spin mr-2" />
                  ) : isEditing ? (
                    <Edit className="h-4 w-4 mr-2" />
                  ) : (
                    <Send className="h-4 w-4 mr-2" />
                  )}
                  {isAutoMarked && isMarked
                    ? t.submit.handInAgain
                    : isEditing
                    ? t.submit.updateAnswers
                    : t.submit.handIn}
                </Button>
                </fieldset>
              </form>
            </Form>
          </>
        ) : (
          <div className="text-center py-16">
            <p className="text-muted-foreground">{t.submit.notFound}</p>
          </div>
        )}
      </main>
    </div>
  );
}
