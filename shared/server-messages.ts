/**
 * Everything the server can say to a person, in one place, with a name.
 *
 * The problem this solves: the server used to compose finished English
 * sentences and send them down as `message`. The browser showed them exactly as
 * they arrived — so a Mozambican family using the app in Portuguese got a
 * Portuguese screen that answered them in English the moment anything went
 * wrong, which is precisely the moment wording matters most.
 *
 * The fix is the same shape the parent portal already uses: THE SERVER SENDS
 * DATA, THE CLIENT SUPPLIES THE WORDS. A refusal now carries a `code` naming
 * what happened, and the browser looks that code up in its own dictionary.
 *
 * The English sentence is still sent beside it, and that is deliberate:
 *
 *   * anything that is not our browser — a check script, curl, a future
 *     integration — still gets a readable answer with no lookup table;
 *   * a client that does not know a code yet falls back to it, so adding a
 *     message here can never produce a blank screen.
 *
 * To add one: put it here with a name, use say("thatName") in the route, and
 * `npm run check` will tell you Portuguese is missing it.
 */

export const SERVER_TEXT = {
  // --- Changing your own password ---
  wrongCurrentPassword: "That is not your current password. Check it and try again.",
  samePassword: "That is the password you already have. Choose a different one.",
  passwordChanged: "Your password has been changed.",

  // --- Signing in ---
  nameOrPasswordWrong: "That name and password do not match. Check both and try again.",
  wrongEmailOrPassword: "That email and password do not match. Check both and try again.",
  wrongUsernameOrPassword: "That username and password do not match. Check both and try again.",
  tooManyAttempts: "Too many attempts. Wait a few minutes and try again.",
  signInAgain: "Please sign in again.",
  notLoggedIn: "You are not logged in. Log in and try again.",
  notLoggedInTeacher: "You are not logged in as a teacher. Log in and try again.",
  notLoggedInParent: "You are not logged in as a parent. Log in and try again.",
  awaitingApproval: "Your account is awaiting approval by the school. You can sign in once an administrator has approved it.",
  teacherRequestRejected: "The school has not approved this account. If you think that is a mistake, speak to the school office.",
  teacherEmailTaken: "There is already an account with that email. Sign in instead, or speak to the school office.",

  // --- Staff ---
  adminOnly: "Only the school's administrators can do that.",
  staffNotFound: "That staff account was not found.",
  cannotRejectAdmin: "An administrator's account cannot be rejected.",
  approveBeforeClasses: "Approve the teacher before giving them classes.",
  notAClass: "Choose classes from the school's own list.",

  // --- Cards ---
  cardNotRecognised: "Card not recognised. Ask your teacher to check it.",
  cardNotLinked: "No pupil is linked to that card yet. Link it on the Students screen.",
  scanOrTypeCode: "Scan a card, or type the code from it.",
  studentIdNotRecognised: "That student ID was not recognised.",
  studentIdExists: "Student ID already exists",

  // --- Who may see what ---
  parentSeesOwnChild: "A parent account can only see its own child. Log in to the parent portal.",
  ownChildInfoOnly: "You can only see your own child's information.",
  ownChildWorkOnly: "You can only see your own child's work.",
  parentPortalReadOnly: "The parent portal is view-only.",
  workBelongsToSomebodyElse: "That work belongs to somebody else.",
  notYourCertificate: "That certificate is not one of yours.",
  notYourClass: "This assignment is not set for your class.",
  notInThisClass: "That pupil is not in this class.",

  // --- Things that are not there ---
  studentNotFound: "Student not found",
  assignmentNotFound: "Assignment not found",
  submissionNotFound: "Submission not found",
  markNotFound: "Mark not found",
  questionNotFound: "Question not found",
  resourceNotFound: "Resource not found",
  lessonNotFound: "Lesson not found",
  parentNotFound: "Parent account not found",
  townNotFound: "Town not found.",
  pupilOffRegister: "That pupil is no longer on the register. Ask the school to check.",
  workNoLongerAvailable: "That piece of work is no longer available.",
  notAValidPupil: "That is not a valid pupil.",
  notAValidParent: "That is not a valid parent account.",

  // --- Handing work in ---
  alreadyHandedIn: "You have already handed this in.",
  answerSomething: "Answer at least one question before you hand in.",
  cannotEditMarked: "Cannot edit a marked submission",
  notMarkedYet: "This submission hasn't been marked yet.",
  handMarkedCannotAutoRemark: "This question is marked by hand, so it can't be auto re-marked.",

  // --- The question bank ---
  questionNotInBank: "That question is not in the bank.",
  notAQuestionId: "That is not a question id.",

  // --- Filling a form in ---
  chooseAClass: "Choose a class first.",
  chooseAStudent: "Choose a student first.",
  chooseClassAndSubject: "Choose a class and a subject.",
  chooseClassAndDate: "Choose a class and a date before running the report.",
  choosePupilAndSubject: "Choose a pupil and a subject.",
  choosePupilAndComment: "Choose a pupil and write a comment.",
  chooseStudentAndDueDate: "Choose a student and a new due date.",
  chooseBothPeriods: "Choose both periods.",
  nameTheTerm: "Name the term.",
  nameTermAndDates: "Name the term and give its dates.",
  giveTermDates: "Give the term's dates.",
  sendGradeBoundaries: "Send the grade boundaries to save.",
  dateFormat: "Enter the date as YYYY-MM-DD.",
  scoreMustBeNumber: "Enter the score as a number.",
  invalidForm: "Invalid form value",
  usernameNoSpaces: "The username cannot contain spaces.",
  usernameTaken: "That username is already taken. Choose another.",

  // --- Dates that do not make sense ---
  termStartsAfterEnd: "The term starts after it ends.",
  periodStartsAfterEnd: "A period starts after it ends.",
  rangeStartsAfterEnd: "That date range starts after it ends.",

  // --- Report cards and awards ---
  alreadyHasCertificate: "That pupil already has this certificate for these dates.",
  noFiguresToCompare: "That pupil has no figures to compare.",

  // --- The games ---
  pickSubjectToPlay: "Pick a subject to play.",
  finishAssignmentFirst: "Finish an assignment in this subject first — the game is built from questions you have already answered.",
  notYourGameQuestion: "That question isn't part of your game.",
  missingQuestion: "Missing question.",
  missingSubject: "Missing subject.",
  missingSubjectOrQuestion: "Missing subject or question.",

  // --- Dream World ---
  dreamWorldRetired: "Dream World has been retired. Saved towns are kept, but the game is no longer available.",
  dreamWorldPrimaryOnly: "Dream World is for primary classes only",
  finishHomeworkBeforeBuilding: "Finish your overdue homework before you build.",
  notEnoughResources: "Not enough resources yet.",
  notEnoughToUpgrade: "Not enough resources to upgrade yet.",
  notEnoughToExpand: "Not enough resources to expand the plot yet.",
  buildingLocked: "That building isn't unlocked yet.",
  unknownBuilding: "Unknown building.",
  invalidTile: "Invalid tile.",
  spaceTaken: "That space is already taken.",
  doesNotFit: "That doesn't fit on the map.",
  nothingToRemove: "Nothing to remove there.",
  nothingToUpgrade: "Nothing to upgrade there.",
  cannotUpgradeThis: "This one can't be upgraded.",
  alreadyHighestLevel: "This is already at the highest level.",
  plotAlreadyLargest: "Your plot is already the largest size.",
  visitOwnClassOnly: "You can only visit towns in your own class.",
  renameOncePerWeek: "You can rename your town once a week. Try again in a few days.",

  // --- Online lessons ---
  meetingLinkNotAllowed: "Only Zoom or Google Meet links can be used. The link must start with https://zoom.us/ (or a Zoom address such as https://us02web.zoom.us/) or https://meet.google.com/.",
  chooseALessonSubject: "Choose a subject.",
  lessonDateInvalid: "Choose the date of the lesson.",
  lessonTimeInvalid: "Choose the start time, for example 14:30.",
  onlineLessonNotYourClass: "You can only add lessons for your own classes. Ask an administrator to give you this class on the Staff screen.",
  onlineLessonNotFound: "That online lesson was not found.",
  onlineLessonCancelled: "This lesson has been cancelled, so it cannot be changed.",
  todaysLessonsPupilsOnly: "Today's lessons on the home screen are for pupils only.",

  // --- On Point Kids ---
  kidsPupilsOnly: "On Point Kids is for pupils in ECD A, ECD B, Stage 1 and Stage 2.",

  // --- "Explain this", the AI tutor ---
  tutorPupilsOnly: "Explain this is for pupils, on their own homework.",
  tutorNotForYourClass: "The homework helper is for pupils in Stage 3 and up.",
  tutorNotSetUp: "The homework helper is not switched on yet.",
  tutorWorkNotFound: "That homework question was not found.",
  tutorNotMarkedYet: "This homework has not been marked yet. Explain this opens once it has.",
  tutorDailyLimit: "You have used all your explanations for today. You can ask again tomorrow.",
  tutorSchoolLimit: "The homework helper has helped a lot of pupils today. Try again tomorrow.",
  tutorUnavailable: "The homework helper is busy right now. Read your teacher's feedback and try again a little later.",
  tutorAskBusy: "The homework helper is busy right now. Please try again in a little while.",
  tutorAskDailyLimit: "You have asked all your questions for today. You can ask again tomorrow.",
  tutorQuestionInvalid: "Pick a subject and type a short question (up to 300 letters).",
  kidsUnknownSet: "That activity was not found.",
  kidsImpossibleStars: "That is not a number of stars this activity can give.",
  kidsFinishNotYours: "That finished activity belongs to another pupil.",
  kidsActivityNotYourClass: "You can only make Kids activities for your own classes. Ask an administrator to give you this class on the Staff screen.",
  kidsActivityNotFound: "That Kids activity was not found.",
  kidsActivityInvalid: "The activity is not finished yet. Check the boxes marked in red.",
  notesLinkNotAllowed: "The notes link must be a Google Drive or Google Docs link, or a link to a PDF ending in .pdf. It must start with https://.",

  // --- Things that went right ---
  deadlineExtended: "Deadline extended successfully",
  passwordReset: "Password reset. Next time, the pupil types their name and a new password, and that becomes their password.",
  streakFreezeUsed: "Your streak freeze kept your streak going.",

  // --- When we are at fault ---
  serverError: "Something went wrong at our end. Try again in a moment.",
  serverErrorShort: "Server error",
} as const;

export type ServerMessageCode = keyof typeof SERVER_TEXT;

/**
 * The two fields a refusal carries: the name of what happened, and the English
 * sentence for anything that cannot look the name up.
 *
 * Spread into the reply so the rest of it stays exactly as it was:
 *
 *     res.status(404).json({ success: false, ...say("studentNotFound") });
 */
export function say(code: ServerMessageCode): { code: ServerMessageCode; message: string } {
  return { code, message: SERVER_TEXT[code] };
}

/**
 * What a FORM says when a field is not filled in properly.
 *
 * These live in the zod schemas in shared/schema.ts, which both sides use — the
 * browser to check a form before it is sent, the server to check what arrives.
 * So the schema carries the NAME of the problem rather than a sentence, and
 * each side turns it into words: FormMessage through the dictionary, and
 * validateRequest() through the English below, for a caller that is not our
 * browser.
 */
export const VALIDATION_TEXT = {
  yourNameRequired: "Your name is required",
  newPasswordTooShort: "Your new password must be at least 8 characters",
  yourUsernameRequired: "Your username is required",
  parentNameRequired: "The parent's name is required",
  emailRequired: "Valid email is required",
  passwordRequired: "Password is required",
  passwordTooShort: "Password must be at least 6 characters",
  usernameTooShort: "Username must be at least 3 characters",
} as const;

export type ValidationCode = keyof typeof VALIDATION_TEXT;

/** The English for a code, or the string itself if it is not one of ours. */
export function validationText(code: string): string {
  return (VALIDATION_TEXT as Record<string, string>)[code] ?? code;
}
