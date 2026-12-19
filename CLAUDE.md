# CLAUDE.md

Guidance for working in this repository.

## What this project is

The **On Point Education Centre Homework & Learning Portal** — a web app where
**teachers** create homework assignments and **students** submit answers and
receive marks and feedback. It serves a Zimbabwe-based school.

## House style (branding)

- **Primary colour — Navy:** `#1F3864`
- **Accent colour — Gold** (use for highlights, buttons, accents)
- **Font:** clean sans-serif, Calibri-style
- **School tagline:** "Quality Beyond Measure"

Keep the look clean, friendly, and easy to read for a school setting: large clear
buttons, readable text, consistent spacing.

## User roles

There are **three roles**:

- **Student** — views assignments, submits answers (including photos of handwritten
  work), and views marks and feedback.
- **Teacher** — creates/edits assignments, manages students, marks submissions,
  posts announcements, and adds learning resources and lessons. On a written
  (hand-marked) question they can also type an optional **model answer**, which
  is never marked against — it is what the child's parent is shown beside their
  answer. See "What a parent sees".
- **Parent** — signs in to see their own child. A parent account is created by a
  teacher on a student's record, is linked to **exactly one** student, and can
  **only ever** see that child. One account per child for now.

(An admin/master-password override also exists for teacher-level access.)

### Staff roles — administrators and teachers

Two kinds of staff account, and every rule here is enforced on the **server**:

| | `teacher_admin` | `teacher` |
|---|---|---|
| Question Bank, assignments, submissions, marks, **marking**, announcements, reports, exports | yes | yes |
| Add, edit or remove pupils; reset a pupil's sign-in | yes | **no — 403** |
| QR cards: link or edit one, look a pupil up by card, or even be sent a card code | yes | **no** |
| Parent accounts: list, create, edit, delete | yes | **no — 403** |
| Approve or reject staff, assign classes (`/teacher/staff`) | yes | **no — 403** |

- **`requireTeacherAdmin`** in `server/routes.ts` guards every management route
  and every `/api/staff` route: 401 for nobody signed in, 403 with `adminOnly`
  for a teacher who is. All the other teacher guards now accept only an
  **approved** account, read fresh on every request (`signedInTeacher`), so an
  account that is rejected stops working on its very next request.
- **Asking to join** — `POST /api/auth/teacher/register` (rate limited per
  address) creates a `teacher` account with `approval_status = "pending"`. The
  login refuses it with `awaitingApproval` (or `teacherRequestRejected`) — but
  only once the password has been checked, so the form cannot be used to find out
  who has asked to join — and creates no session.
- **Classes** — `assigned_classes` on the teacher's own row, set on the Staff
  screen. Three things are locked by it so far: online lessons (administrators
  included), a teacher's view of the weekly report (administrators see every
  pupil) and the Kids studio (administrators work in every Kids class).
  Everything else is not restricted by class yet.
- **A card code is a credential.** `GET /api/students` and `/api/students/:id`
  leave `qrCode` out for a teacher who is not an administrator
  (`cardsForAdminsOnly`). Names and classes are still sent, because assignments,
  the Grade Book and the reports need them.
- **An administrator cannot be rejected** from the Staff screen, so the school
  cannot lock itself out.
- **The screens** — the dashboard hides Manage Students and Staff from a teacher,
  and `/teacher/students` and `/teacher/staff` show `<AdminOnly />` when the
  address is typed. That is tidiness; the server is the lock.

**The migration has no default, on purpose.** `staff_role`, `approval_status`
and `assigned_classes` were added nullable with no default. Every account that
existed before reads NULL, and `staffRoleOf()` / `approvalOf()` in
`shared/schema.ts` read NULL as an approved `teacher_admin` — so the school's
accounts kept their access without a single row being rewritten. A column
default would have been written into those rows too (by the `ALTER`, or by
`db:push` on deploy), and a default of `"teacher"` would have quietly demoted
the head teacher.

The price of that, and the rule to keep: **every insert must say what kind of
account it is.** `storage.createTeacher()` requires `staffRole` and
`approvalStatus` and throws without them. Any value other than exactly
`"teacher_admin"` or `"approved"` is read the safe way — as a regular teacher,
and as pending — never as more access.

### Proving it — `npm run check:staff`

`script/check-staff.ts`, against a running server, straight from the database,
and in a real browser. A teacher asks to join and is proved pending, hashed,
told it awaits approval, unable to sign in and given nothing — and a wrong
password is refused the ordinary way. An administrator approves it and gives it
classes. The approved teacher adds a bank question, creates and edits an
assignment, reads submissions and marks, marks work and sends a message that the
pupil's parent then reads — and is refused fourteen management requests with
403, with the pupil, the parent and its own classes read back unchanged, and is
never sent a card code. The source is read to assert every management route
names `requireTeacherAdmin`. The administrator marks and manages. Then in a real
browser: register, be told it is waiting, the administrator approves it and
ticks a class, the teacher's dashboard hides the management cards, and typing
their addresses shows "administrators only". Finally the account is rejected and
its live session is refused on the next request. 99 checks.

### The parent safety rule

A parent must never reach another child's data, however they edit the address
bar. Two things enforce this on the **server**, and both live in
`server/routes.ts`:

1. **The parent access gate** — a middleware at the top of `registerRoutes` that
   refuses a parent session anywhere except `/api/parent/...` and
   `/api/auth/...`. Every other endpoint, present and future, is closed to
   parents by default rather than being open until someone remembers to close it.
2. **`requireParent` / `requireParentChild`** — inside the parent routes, the
   child is read from the parent's own database row (`parents.studentId`), never
   from an id in the address. A route that does take an id compares it to that
   row and answers **403** for anything else, whether or not that pupil exists.

A session holds **one role only**: `setSessionRole()` is used by every login, and
setting one of `teacherId` / `studentId` / `parentId` clears the other two. So a
parent can never also hold student or teacher access.

A third rule protects the link itself: **an account cannot be moved to another
child.** `PATCH /api/parents/:id` accepts only the name, the username and the
password, and `storage.updateParent()` has no way to write `studentId`. A
`studentId` sent in the body is ignored. To re-link a parent, remove the account
and add a new one on the right child's record.

### Proving it — `npm run check:parents`

`script/check-parent-security.ts` is the test behind all of this. It runs
against a **live server** (`npm run dev` first), creates a parent account for
two different children, and then, as parent A, tries every route we could think
of for reaching child B — the pupil id in the address, the teacher endpoints,
the register, the reports, and writing. It also checks that child B's name
appears nowhere in what parent A is sent, that a made-up pupil id is refused
with 403 rather than 404 (a 404 would reveal which ids exist), and that a
logged-out caller gets nothing. It tidies up the accounts it made.

It also builds its own Stage 3 pupil and Form 1 pupil to check the game-plays
view: that a parent is shown the *same* figures their child is shown (a real
game is played, then the two endpoints are compared against each other), that
the week strip is seven days newest-first, that earned and used both count both
games, that a Form child's parent is told the games do not apply rather than
shown zeros, and that the view cannot be posted to.

It ends with one check that reads the source rather than the server: no login
page may call `logout()`, which would destroy the session it had just created
(see "A login page must never call `logout()`" below).

Run it after touching anything under `/api/parent/`, any guard in
`server/routes.ts`, or the parents table. All checks must pass.

**What this test cannot see.** It is an HTTP test, so it only proves what the
server *sends*. It cannot see what the browser *keeps* — and one family's data
did once appear on another family's screen without the server ever getting it
wrong. See the next section.

### The other half of the wall: the browser cache

The parent addresses deliberately carry no pupil id, which is what stops a
parent asking for another child. The side effect is that **every parent reads
the same cache key** — `/api/parent/overview` is one key for the whole school.

TanStack Query is configured with `staleTime: Infinity` and no refetch on focus
(`client/src/lib/queryClient.ts`), so a cached answer is kept for the life of
the page and never re-fetched. Logging out of one parent and into another on the
same tab therefore used to show the previous family's marks and feedback,
straight from the cache, with nothing to correct it.

The fix lives in `client/src/lib/auth.tsx`: an effect watches an `identityKey`
(`parent:12`, `teacher:3`, `none`, …) and calls `queryClient.clear()` the moment
the signed-in person changes. It is done there, in one place, rather than in
each login page, so a login added later is covered without anyone remembering.

**So: never cache a per-person answer under a key that does not identify the
person, unless the cache is cleared when the person changes.** If you add
another shared-key endpoint, or relax `staleTime`, check this still holds — and
check it in a real browser by logging out of one account and into another,
because the HTTP test above will pass either way.

### Who can call the API

Every `/api/...` endpoint requires a login. There is no endpoint that answers an
anonymous caller, and these guards in `server/routes.ts` decide who gets in:

| Guard | Who it lets through | Used for |
|---|---|---|
| `requireTeacher` | a logged-in teacher | all writes, reports, exports, the student register |
| `requireTeacherOrStudent` | a teacher **or** any logged-in pupil | homework, announcements, lessons, resources |
| `requireTeacherOrSelf` | a teacher **or** that one pupil | a child's own submissions and marks |
| `requireParent` / `requireParentChild` | a parent, for their own child only | `/api/parent/...` |

Two rules worth keeping in mind when adding an endpoint:

1. **Never trust an id in the request body to say who the caller is.** Several
   endpoints used to "check" the author by looking up the `createdById` (or
   `markedById`) sent by the browser — a row that always exists, so it refused
   nobody. The author is now always taken from the session
   (`req.session.teacherId`), and the value in the body is ignored.
2. **A pupil is pinned to their own data.** `GET /api/submissions` replaces any
   `?studentId=` a pupil sends with their own id, and anything that reads one
   child's work goes through `requireTeacherOrSelf`.
3. **Check the login before looking anything up.** Answering 404 for a missing
   id but 401 for a real one tells a logged-out caller which ids exist, so the
   guard runs first and the lookup second.

The dev-only streak helpers under `/api/dev/...` are teacher-only too, behind a
single gate on that prefix. They are still registered only when
`NODE_ENV !== "production"`; the gate is because a dev server is often reachable
on the office network, and `sim-date` moves the clock for everyone using it.

### An expired session leads back to the right login page

A 401 means the server-side login has ended — in SQLite mode sessions are kept
in memory, so a restart of the server is enough to cause it. The browser may
still be remembering the person, which leaves them on a page where everything
fails silently.

The rescue is in `client/src/lib/queryClient.ts`, and it used to know about the
**teacher only**. A parent hit exactly the same trap and had it worse: their
dashboard loaded, then every section showed "try again in a moment" for ever,
because queries never retry and never go stale (`staleTime: Infinity`). Nothing
sent them back to the login page, so there was no way out of it.

`handleExpiredLogin()` now works out which portal the person is in from the
path, forgets that portal's remembered login, and sends them to that portal's
login page once. `QueryError` takes `role="parent"` so "Log in" leads to the
parent's own login — sending a parent to the teacher login would read as the app
confusing them with a member of staff.

**A failed request must never render as empty.** An empty parent dashboard reads
as "your child has done nothing", which is a different and much worse message
than "this did not load". Every section uses `QueryError`, and
`npm run check:parents` counts the panels so a section added later without one
is caught.

### The weekly parent report

Each linked child gets a short weekly summary, in two places that must always
agree: the parent reads it in their portal, and the school copies a
WhatsApp-ready version to send. Both are produced by the same builder, so the
figures can never drift apart.

- `shared/weekly-report.ts` — the report's shape, the week maths, the subject
  names, and `buildWhatsAppReport()`. No database access, so it is easy to read
  and to test.
- `server/weekly-report.ts` — `buildWeeklyReport()`, which gathers the figures.
  It also exports `percentage()`, `catDay()` and `dueDateFor()`, which
  `server/parent-overview.ts` reuses so the two never disagree.

Weeks run **Monday to Sunday in CAT**, using `streakToday()` so the report and
the streak never disagree about which day something happened. `?week=last` asks
for the completed week, which is what the school sends out.

Percentages are total marks scored over total marks available — the same
formula as the Reports page and the Grade Book, so a parent and a teacher
quoting a figure see the same number.

**There is no attendance data in this app.** The QR card called an "attendance
card" is only used for login, and nothing records a pupil being present. So the
report says **"Days active on homework"** — the number of days that week the
child actually handed something in — and the parent portal says in plain words
that it is not a record of school attendance. Do not relabel it as attendance
without building a real register first.

Two smaller rules worth keeping:

- An average of `null` means *nothing was marked*, which is not the same as 0%.
  Both the screen and the message say so rather than showing a zero.
- "Needs attention" is only filled in when **two or more** subjects were marked.
  With one subject there is no weakest to name, and telling a parent their
  child's only subject is both their best and their worst would be nonsense.

### Up or down, and one thing to practise

Two more lines on the report, both worked out from marks already stored — no
AI, no new table.

- **Compared with the week before.** `previousWeekAveragePercent` is the same
  marks-over-marks average for the week before the one shown (`markedTotals()`
  in `server/weekly-report.ts` is used for both, so the two can be compared).
  `trendFrom()` in `shared/weekly-report.ts` turns the pair into `up`, `down`
  or `same`. A change under **`TREND_SAME_WITHIN` (3) points** is "about the
  same", so a 71% → 70% week does not tell a parent it went down. If either week
  had nothing marked, `trend` is **null** and the words say there is nothing to
  compare yet, never "up from nothing". The words say "the week before", not
  "last week", because on the Last week view the comparison is a week earlier.
- **Something to practise.** `practiceFor()` picks one of a fixed set of
  sentences: the weakest subject's own (one per subject in `REPORT_TEXT.practice`,
  both languages; also used for a lone subject under `PRACTICE_BELOW`, 50%),
  "hand it in" when a piece is missing, "keep it up" only when one subject went
  well and nothing is missing, "waiting to be marked" when everything is in but
  unmarked, or "nothing to hand in" when none was set. No line says "this week":
  the same words are shown for last week, which is what WhatsApp opens on.
  A subject with no sentence of its own gets a general one with its name in it.
  Only the kind and the subject code are decided by the figures; the screen
  picks the words, so a family reads it in their language.

**A retry stays in its own week.** "Try Again" overwrites `submitted_at`, so
`updateSubmission()` first copies the old time into
`submissions.first_submitted_at` (nullable, added at start-up; null means handed
in once). The report puts a piece in the week it was FIRST handed in, with its
latest mark, so improving last week's work raises last week and never moves the
mark into this one. Work retried before this column existed keeps its retry date.

Both lines are in the WhatsApp message too, so the message and the screen
never tell a family different things.

### Who can read a weekly report

- **A parent** — only their own child, from `/api/parent/weekly-report`, which
  takes no pupil id (unchanged).
- **A teacher** — `/api/students/:id/weekly-report` and its `/whatsapp`
  message. A regular teacher only for a pupil in their `assigned_classes`;
  any other pupil is **404, exactly like one that does not exist**
  (`reportPupilForTeacher()` in `server/routes.ts`). Each route still names
  `requireTeacher` itself — `check:security` reads every route for its guard.
- **An administrator** — every pupil, whatever is ticked, because sending the
  WhatsApp reports from Manage Students is their job.

The teacher's page is `/teacher/weekly-reports`: pick a class, tap a pupil,
switch between this week and last. Its list comes from
`GET /api/weekly-reports/pupils` (id, name and class only), read from the
teacher's row on every request rather than from the copy the browser
remembers, so a class ticked or unticked on the Staff screen counts at once.
Both screens draw the report with ONE component,
`client/src/components/WeeklyReportCard.tsx`, so a teacher sees exactly the
card the family sees.

### Proving it — `npm run check:weekly-report`

`script/check-weekly-report.ts`. Without a server: the trend on its edges
(2 points is the same, exactly 3 is up, either week empty is no comparison),
the three practice cases and an unknown subject, a sentence for all twelve
subjects in both languages and none pasted from English, and both new lines in
the WhatsApp message. With `npm run dev` running, made up and built straight in
the database because last week's work cannot be handed in over HTTP: pupils
Tariro (Stage 5) and Nyasha (Stage 6), teachers Chipo (Stage 5), Farai
(Stage 6), Gamma (no classes) and administrator Rudo (no classes), and a parent
for each pupil. Tariro had Maths 6/10 the week before and Maths 9/10 plus
English 5/10 this week, with a third piece not handed in — so 70%, up from
60%, English weakest, its practice line, and 2 handed in of the 3 made. Nyasha
has one subject and nothing before it: no weakest, no comparison, and on the
Last week view "hand the homework in". **Tariro's parent never sees Nyasha** —
not with `?studentId=`, not through the teacher addresses, and Nyasha's name is
in nothing they are sent. Chipo reads Tariro and gets 404 for Nyasha (the same
answer as for a pupil who does not exist), Farai the opposite, Gamma nobody,
Rudo both, and the parent's and the teacher's reports are compared with each
other figure for figure. Pupils and signed-out callers get nothing. Themba retries last week's Maths
twice, and the mark stays in last week. 105 checks.

### What a parent sees

Two requests feed the parent's dashboard, and **neither takes a pupil id** —
the child is read from the parent's own row, so there is nothing in either
address to tamper with.

- `GET /api/parent/weekly-report` — the week just gone (see above).
- `GET /api/parent/completed-work`, `GET /api/parent/support-report` — see
  "Completed work, and the one id a parent can edit" below.

The dashboard is a way IN to that work, not a dead end: every recent mark and
every teacher comment is a link to that piece opened question by question
(`RecentMark.submissionId` carries the id). The "still to hand in" rows are
deliberately NOT links — that work has not been handed in, so there are no
answers to open and a tappable row would promise a page that cannot exist.
- `GET /api/parent/overview` — the fuller picture: the current average across
  all marked work, marks by subject, recent marks with the teacher's written
  feedback, homework set against handed in with what is still outstanding, days
  active on homework, and the school's announcements for that class.

Its shapes and wording live in `shared/parent-overview.ts`; the figures are
gathered in `server/parent-overview.ts`. That builder imports `percentage()`,
`catDay()` and `dueDateFor()` from `server/weekly-report.ts` rather than copying
them, so the overview, the weekly report, the Reports page and the Grade Book
can never quote a parent different numbers.

The parent portal is **read-only**, and that is now a rule rather than an
observation: a middleware on `/api/parent` refuses anything that is not a GET
with **405**. Without it an unmatched POST does not fail loudly — it falls
through to the catch-all and answers **200 with the React page**, which reads
like it worked.

### What a parent sees about the games

`GET /api/parent/plays` — what the games cost in homework, and what has been
earned and used. Shapes and wording in `shared/parent-plays.ts`; the figures are
gathered in `server/parent-plays.ts`. Like every other parent address except the
one below, it carries **no pupil id**.

A parent's real question about the games is not "what did he score?" but
**"is the phone being earned, or just used?"** — so the view is built around the
deal the child is on, and a parent can read homework and screen time as the same
number, because they are.

Three rules it follows:

1. **The parent's figures are the child's figures.** Today's numbers come from
   `getPlayState()` — the same function the child's own game screens use — not
   from counting again. A parent quoted "2 left" while their child's screen says
   3 is worse than no view at all. `npm run check:parents` plays a real game and
   then compares the two endpoints against each other, rather than against
   numbers typed into the test.
2. **Every figure counts BOTH games**, so they read against each other: earned
   4, used 3, left 1. One assignment earns a play of *each* game, so the totals
   are worked out in the builder (`playsEarned`) rather than left for the page to
   multiply out — a page doing its own arithmetic is exactly how one figure ends
   up per-game and the one beside it a total. The per-game split is the lines
   underneath.
3. **Forms 1-2 get told plainly.** The games are Stages 3-6 only, so a secondary
   child's parent gets `available: false` and a sentence saying so, never a row
   of zeros — zeros would read as "your child has earned nothing".

The week strip is seven days, newest first. Plays **earned** on a past day are
recounted from the assignments handed in that day, exactly as today's are, since
earned is never stored: if a teacher deletes an assignment, the plays it earned
stop showing in the history too. That is the honest reading — the work is gone —
and it is the same rule the child's own screen follows. Plays **used** are the
stored figure.

Like the rest of the portal it is a **GET**: a parent can see the plays but
cannot grant them, take them away, or unlock a game.

The card says plainly that it counts plays, **not minutes** — the portal does
not record how long a child plays for, in the same spirit as the attendance
note.

### Completed work, and the one id a parent can edit

Three more views, all GETs, all read-only:

- `GET /api/parent/completed-work` — everything the child has handed in:
  subject, title, date, and the mark. Handed in is not the same as marked, so a
  piece still with the teacher says so rather than showing 0%.
- `GET /api/parent/submissions/:id` — one piece opened up question by question:
  the question, what the child wrote, the correct answer, right or wrong, and
  the teacher's comment. This is what a teacher shows a parent on consultation
  day.
- `GET /api/parent/support-report` — "areas to practise": the topics the child
  is getting wrong, grouped by subject, plus their strongest subject and the
  one being worked on.

The shapes and wording are in `shared/parent-work.ts`; the figures are gathered
in `server/parent-work.ts`.

**The one id in the whole parent portal.** Every other parent address carries
no id on purpose, which is what makes it impossible to tamper with. The
completed-work view has to carry a submission id — a parent taps a piece of
work to open it — so it is the one place where editing the address bar is worth
trying. `requireParentSubmission` is the answer: the id is never used to decide
whose work comes back, the submission is fetched and its owner compared against
the parent's own row, and anything else is **403** whether it belongs to another
family or does not exist at all. `npm run check:parents` tries all three.

**Three outcomes, not two.** A hand-marked question can score 3 out of 5.
Showing that as a red "wrong" would be untrue and discouraging, so a question is
**correct** (full marks), **partly correct**, or **not yet**, in green, amber
and red — with the word and an icon as well as the colour.

**Two different things can appear as "the answer", and they must not be shown
the same way.** `ReviewedQuestion.correctAnswerKind` says which one it is:

- `"key"` — the exact answer the marking engine used, from an auto-marked
  question (multiple choice, true/false, numeric, short text). Anything else
  was wrong. It comes from `markAnswer()` in `shared/auto-marking.ts` — the same
  function that marked the work, never a second copy that could drift.
- `"model"` — the teacher's own **model answer** to a written question, typed on
  the assignment form (`questions[].modelAnswer`). Nothing is ever marked
  against it: a written question is still marked by hand. It is an *example* of
  a good answer, so the parent's page labels it "What a good answer looks like"
  and says plainly that their child's answer need not match it word for word.
  Calling it "the correct answer" would tell a parent their child was wrong when
  the teacher had given them full marks.
- `null` — a written question whose teacher did not write a model answer. The
  page says the teacher marked it by hand rather than inventing an answer.

The model answer is optional everywhere, so questions saved before it existed
simply have none. It is a field on the questions JSON, so there is no migration.

**The teacher sees it too, on both marking screens.** On `/teacher/mark/:id` it
sits between the child's answer and the score box — read the question, read what
they wrote, remind yourself what you were looking for, award the mark. On
`/teacher/submissions/:id` it sits exactly where the correct answer sits for an
auto-marked question, so the eye finds it in the same place. It is labelled a
reminder rather than a mark scheme in both: nothing is checked against it, and
the teacher is still marking by hand.

**The pupil sees it with their MARK, never with the question.** This is the rule
that makes a model answer safe to store at all — otherwise it would be sitting
in the page for a child to copy before they had written a word.

- `assignmentForStudent()` in `server/routes.ts` strips `modelAnswer` from every
  question on the way out to anyone who is not a teacher. It is applied on the
  assignment list, on one assignment, and on the assignment embedded in
  `GET /api/submissions/:id` — all three, because the results page reads its
  questions from the last of those.
- `GET /api/marks/:submissionId` carries them instead, as a `modelAnswers` map
  keyed by question id. A mark exists only once the work has been marked, and
  that route already refuses everybody except the teacher and the pupil who
  handed the work in, so it is the one place a child can be shown a good answer
  without it being available beforehand.

The pupil's results page calls it "What a good answer looks like" and says
theirs need not match word for word — the same honest wording as the parent's
page, and for the same reason.

### The paper, never the answers — `assignmentForStudent()`

A question carries its answer key in the **same row** as its wording. Sending
that row out whole put the correct option, the accepted spellings, the right
number and the explanation into the page **before the child had written a
word** — invisible on screen, plain in the browser's network tab. That is what
made it easy to miss for so long.

`assignmentForStudent()` in `server/routes.ts` strips all of it for anyone who
is not a teacher: `correctOption`, `correctBool`, `correctNumber`, `tolerance`,
`acceptedAnswers`, `explanation` and `modelAnswer`. It is applied in **three**
places, and all three matter:

1. `GET /api/assignments` — the list
2. `GET /api/assignments/:id` — one assignment
3. the assignment embedded in `GET /api/submissions/:id` — which is where the
   results page reads its questions from

**What survives is as important as what goes.** `type` decides which input the
page draws and `options` are the choices a multiple-choice question is asking
about: strip those and the paper cannot be answered. Add a new answer-key field
to the schema and it must be added to this function too.

**Marking is unaffected, by design.** `autoMarkSubmission()` reads the
assignment from the database, never from anything a browser was sent, so
removing these fields cannot change a mark. `npm run check:answers` proves it
rather than assuming it: it answers a four-question paper 3 right, 1 wrong and
checks the score comes back 3 of 4.

**A child is still told the answers — afterwards.** The per-question feedback
the marker writes says what the right answer was ("Correct answer: 6."), and
`GET /api/marks/:submissionId` carries the model answers. Nothing is hidden from
a pupil; it is just not handed over early.

### Proving it — `npm run check:answers`

`script/check-answer-key.ts` walks the whole journey as a real logged-in pupil
against a live server: fetch the paper, answer it, get it marked, read the
results. It checks the answers are absent on the way out (field by field, and by
searching the raw response text for the answers themselves), that the question
wording, type, options and marks all survive, that auto-marking still scores
exactly right, that the feedback afterwards does tell the child the answer, and
that a teacher still gets everything. 34 checks.

Run it after touching `assignmentForStudent()`, anything that returns an
assignment, or the questions schema.

### A check that is SKIPPED looks exactly like a check that passed

Two bugs of this shape have been found in these scripts, and both reported
themselves as green for weeks.

**The response shape.** Some endpoints answer with a **bare array or object** —
`/api/students`, `/api/students/:id`, `/api/assignments`, `/api/assignments/:id`,
`/api/submissions`, `/api/parents`, `/api/resources`, `/api/announcements`,
`/api/lessons`. Everything else answers `{ success, ... }`. Reading
`body.assignments` off one of the bare ones gives `undefined`, and in
`check:games` that quietly disabled a whole block: the assignment it created was
never cleaned up, and the two checks inside it had never run since being
written.

**The unasserted guard.** `if (thing) { ...checks... }` where `thing` came from a
response. When it is undefined the block is skipped, nothing fails, and the run
is green with fewer checks than anyone thinks.

So: **every guard of that shape must be preceded by a `check()` that it exists**,
with a detail line saying the checks below are skipped rather than passing. The
same goes for `array.every(...)`, which is **true for an empty array** — assert
the length first or the check passes by having nothing to look at.

When adding a check script, prefer taking a created object from the **POST's own
reply** rather than fetching it again and guessing the wrapper.

### A check script must tidy up even when it falls over

These scripts run against a LIVE database. Each creates pupils, assignments,
parent accounts and saved questions — and each used to delete them at the
bottom of `main()`, which is exactly the wrong place: a run that reaches the
bottom is the run that least needs saving.

A crash partway through left its fixtures on the register for ever. That is how
a pupil called "Certificate Child 332988" ended up on a real school's roll: the
dev server restarted mid-run (it watches for changes now), a `fetch` failed, the
script threw, and the tidy-up never ran.

So `script/cleanup.ts` holds the pattern every check script uses:

* **`onCleanup(what, fn)`** — call it the moment a fixture EXISTS, not at the
  end. The whole point is to survive never reaching the end.
* **`runCheck(main, summary)`** — runs the body, then the cleanups in a
  `finally`, then the summary. Removals run newest-first, because fixtures are
  built on each other. A cleanup that fails is reported, never thrown: throwing
  from a `finally` would replace the real error with a misleading one.
* **A crash is a FAILED run**, even if every check that managed to execute
  passed. `runCheck` sets the exit code, so a script that dies after twelve
  green checks cannot report success.

The dev clock counts as a fixture too — a run that dies mid-simulation would
otherwise leave the server pretending it is next Tuesday.

### `script/` is typechecked, and was not before

`tsconfig.json` used to include only `client/src`, `shared` and `server`, so
`npx tsc --noEmit` never looked at a single check script. A call to a function
that no longer existed sat in `check-answer-key.ts` and surfaced only when the
script was run. `script/**/*` is now included.

`script/generate-icons.ts` is excluded: it imports `sharp`, a one-off tool
dependency that is not installed, so typechecking it fails on a module nobody
needs to have.

### Never call `process.exit()` in a check script

Both check scripts set `process.exitCode` and let the process end by itself.

`process.exit()` tears the process down while `fetch`'s keep-alive sockets are
still open, and on Node 24 for Windows that trips an assertion inside libuv
(`!(handle->flags & UV_HANDLE_CLOSING)`). Everything has already run and printed
by then — but the process dies with **code 127**, so a completely green run
looks like a failure. That makes the script useless as a CI gate, which is the
one job it has.

Ending naturally costs a few seconds while those sockets time out, and gives an
honest 0 or 1. An early stop uses `abort()` and `return`, never `process.exit`.

The older ad-hoc scripts in `script/test-*.ts` still call `process.exit()` and
would hit the same thing. They are run by hand rather than in CI, so they were
left alone — but the fix is the same three lines if one is ever wired up.

**Attendance:** still none. `attendance.recorded` is hard-coded `false` and the
only figure offered is days active on homework, labelled in plain words as not
being a record of school attendance. See the weekly report section above.

## The three games (Stages 3-6 only)

Treasure Island, Target Blaster and Penalty Shootout. Forms never see any of
them: every endpoint goes through `requirePrimaryStudent`, and each page sends a
Form pupil back to their dashboard.

### Plays are earned by doing homework

Every assignment a child hands in **today** earns them one play of Target
Blaster and one of Penalty Shootout. Three assignments, three plays of each.

Treasure Island is deliberately **not** part of this. It has always rewarded
completing assignments with chests and is left exactly as it was.

The rules are in `shared/game-plays.ts`; the counting is in
`server/game-plays.ts`. One idea holds it together:

> **Plays earned are never stored.** They are counted, every time, from the
> assignments handed in today. Only what has been USED is written down.

That is what makes the daily reset free rather than something to remember. The
CAT day (from `streakToday()`, so games and streaks never disagree about what
day it is) is part of the row's key, so tomorrow finds no row: used starts at 0
and earned is recounted. Unused plays cannot carry over because there is nothing
to carry, and no overnight job can fail to run.

A play is spent when a game **starts**, like a coin in an arcade machine. What
it buys, though, is the whole game — not "the game as long as you stay on the
page".

### Walking out of a game does not cost the play

A child whose battery dies, whose tab is closed by a parent, or who mis-taps
"back" in round two has not had their play. Telling them they have is how a
reward turns into a punishment.

So an unfinished game is **kept, not refunded**. Come back and you are put back
into the *same* game, at the round you had reached, with the rounds you already
played still marked as they were.

Keeping it rather than refunding it is what makes this safe to give away:

* The questions are the ones already issued, so quitting cannot be used to
  **re-roll** until an easy set comes up.
* The rounds already played keep their marks, so a child cannot quit a game they
  are **losing** and start it again for a better score.
* A round is played once and stays played, so answering, being shown the right
  answer, quitting and coming back cannot be used to **learn the answers**.

How it works: `game_plays.active_answers` holds one slot per question issued,
`null` until that round is played. `recordSlot()` fills a slot in as the round
happens and **refuses to overwrite one already filled**. `activeGame()` reads
back the first unplayed slot, which is where the child is put. Starting a game
checks for one in flight *before* it looks at the balance — a game already paid
for can be finished even when no plays are left. In Penalty Shootout a game in
flight also beats the subject just tapped, so quitting a subject that is going
badly cannot be used to start a fresh one.

Nothing has to be cleared up and no timer has to expire: the half-finished game
sits in the same row as the day's plays, and tomorrow's row is a different key.

### Both games are built from work already handed in

Penalty Shootout used to draw its questions from every assignment set for the
child's class, done or not. That was wrong twice over: it put questions from
tonight's unfinished homework into a game, and it made the game depend on what a
teacher happened to have set. Both games now use only assignments the child has
**already handed in** — the game is a reward built out of their own finished
work.

A thin subject **repeats questions rather than disappearing**. It used to need
ten different questions, which is how a child who had done their homework could
still be told "no games ready". `dealShots()` in `shared/penalty.ts` deals the
whole shuffled pack, then shuffles and deals again.

**That change broke the old anti-cheat, so it had to be replaced.** Finishing
used to refuse to count the same question twice, which stopped ten copies of one
known-correct answer scoring ten. A game may now legitimately repeat a question,
so that rule would have robbed an honest child. Instead **the issued game is
stored** (`game_plays.active_refs`) when the play is spent, and each round is
marked and **written down as it is played** (`game_plays.active_answers`),
identified by its **slot** rather than by its question — the ref alone is
ambiguous once repeats are allowed.

The finish then simply adds up what the server already recorded. **The browser
has no say in the score at all**, and cannot be given one by sending a different
set of answers up. A finish is only accepted once every slot has been played, so
closing the tab at round four neither banks a four-round game nor loses it; and
a finished game has no stored questions left, so a winning result cannot be sent
up twice.

### What a teacher sees about the games

`GET /api/reports/plays?form=Stage%203` — a whole class at once: who is earning
their game plays and who the reward is not reaching. Shapes and wording in
`shared/teacher-plays.ts`, figures in `server/teacher-plays.ts`, page at
`/teacher/game-plays`.

Teacher-only, because it hands out every child's name in a class. It takes the
same parameters as the daily report on purpose (`form`, plus either `date` or
`dateFrom`+`dateTo`) so the two pages behave the same way, and answers for
**today** when no dates are given.

**It is deliberately not the parent's card with more rows in it.** The two are
asking different questions:

| | asks |
|---|---|
| a parent, about one child | "is the phone being earned, or just used?" |
| a teacher, about a class | "is this reward pulling homework in, and who is it not reaching?" |

So the class is split into the four groups a teacher can act on — **earned and
played**, **earned, not played yet**, **played, earned nothing**, and
**neither** — and the last group is listed **first**. That group is the point
of the page; nobody should have to scroll a class of thirty to find it.

Three rules it follows:

1. **Plays earned are recounted, never stored** — the same rule the child and
   the parent see. Earned is derived from the assignments handed in over the
   days being looked at.
2. **"Left" is only shown for today.** Plays do not carry over, so "3 left" on
   last Tuesday would describe something nobody can spend. `playsLeft` is
   `null` for any range that is not today alone.
3. **Forms 1-2 get told plainly** — `available: false` and a sentence, never a
   class of zeros, which would read as "nobody in Form 1 does their homework".

A whole class is read in a fixed number of queries: the register, the
submissions, and one bulk read of the play rows
(`storage.getGamePlaysForStudents`). A loop of "one query per child per day per
game" would be four hundred round trips for a class of thirty over a week.

### The two games are deliberately different

|            | Penalty Shootout      | Target Blaster                  |
|------------|-----------------------|---------------------------------|
| questions  | one subject you pick  | every subject you have done     |
| length     | 10 shots              | 6 rounds                        |
| pressure   | none                  | a timer per round               |
| record     | one per subject       | one overall                     |

Target Blaster's rules are in `shared/blaster.ts`, its server logic in
`server/blaster.ts`, its page at `client/src/pages/student/target-blaster.tsx`.

### Proving it — `npm run check:games`

`script/check-games.ts` runs against a live server as a real Stage 3 pupil:
completes three assignments, checks three plays of each game appear, plays them
down to zero, checks the fourth game is refused *politely* with the "come back
tomorrow" wording, checks a fourth assignment earns another play mid-day, checks
both games build from completed work and never from an assignment left undone,
checks the answer key never reaches the browser, checks a finished game cannot
be replayed to score twice, checks Treasure Island still earns chests, checks
Forms get 403 from all of it, and moves the clock to tomorrow to prove unused
plays do not carry over.

It also walks out of a game half-played and comes back: the play is not spent
twice, the same questions come back, a round already played cannot be played
again or re-marked, the game cannot be finished early, the score covers both
sittings, a game already paid for can be picked up with no plays left, and in
Penalty Shootout picking another subject returns the game in flight. It then
runs the pages' own arithmetic (`readProgress`/`scoreProgress`, imported from
`shared/game-plays.ts`) over the server's real reply, so a change to what a
child is shown on coming back breaks this test rather than their game.

Finally it checks the teacher's class view: it adds a second Stage 3 pupil who
does nothing at all, so there is somebody in the "neither" group to find — a
class where everyone has worked would not test the thing that page exists for.
It then checks the teacher's figures match the ledger, that the groups are
right, that the children the reward is not reaching are listed first, that a
past day never claims plays are left to spend, that a Form class is told the
games do not apply, and that neither a pupil nor a logged-out caller can read
it. 94 checks.

Run it after touching either game, the plays ledger, or anything under
`/api/students/:id/plays`.

## The Question Bank

A library of **reusable questions**, saved once and found again by what they
are about. Stage 1 built the store, Stage 2 the teacher's screens, Stage 3 the
way assignments pull questions out of it.

- `shared/question-bank.ts` — the shapes, the tag vocabulary, and the validator.
  Pure, no database access.
- `server/storage.ts` — `createBankQuestion`, `getBankQuestions`,
  `getBankQuestion`, `deleteBankQuestion`.
- The table is `question_bank`, defined in `shared/schema.ts` (PostgreSQL) and
  `shared/schema.sqlite.ts` (SQLite), with the usual create-if-missing safety
  net in `server/db.ts`.

**It is a NEW table beside the assignments, not a change to them.** A question
inside an assignment lives in that assignment's `questions` JSON column, has no
life of its own, and disappears with the paper. A bank question exists on its
own, is meant to be used many times, and has to be findable by what it is about.
Existing assignments are untouched, and `npm run check:bank` proves saving to
the bank creates no assignment and puts nothing into an existing one.

**The answer-key columns carry the same names as an assignment question's own
fields** — `options`, `correctOption`, `correctBool`, `correctNumber`,
`tolerance`, `acceptedAnswers`, `explanation`, `maxScore`. That is deliberate: a
later stage can copy a bank question into an assignment without renaming
anything, and `markAnswer()` marks it unchanged. New names here would have cost
a translation layer in every stage that follows. The check proves it by marking
a row straight out of the bank.

**Tags are how a question is found:** `subject`, `topic`, `form` (the class
level — called `form` because that is the word the rest of the app uses, so this
is not the one place that says `grade`), and `difficulty` (easy / medium /
hard). Plus `createdById` and `createdAt`, so it is always known who saved a
question and when.

**Only the four auto-markable types**, never `written`. A written question has
no answer key, so it is not a reusable question-with-an-answer — it is a prompt
marked by hand. Letting one in would mean the bank held rows that cannot be
marked, which is the one thing a question bank must not do.

**A question is validated before it is saved, not when it is used.** A
multiple-choice question with no options, or a correct answer pointing past the
end of the list, marks every child wrong — and a bank question is reused many
times, so one bad row does that damage over and over, on papers set months apart
by teachers who never saw it go in. `validateBankQuestion()` returns the
problems in plain words so a screen can show a teacher what to fix, and
`createBankQuestion()` refuses rather than writing a broken row.

### The teacher's screens (Stage 2)

Four teacher-only endpoints — `GET`, `POST`, `PATCH` and `DELETE` on
`/api/question-bank` — and two places in the UI.

**Teacher-only, all four.** These are the school's answer keys. A pupil who
could read this endpoint could read the answer to a question before it was ever
set as homework.

**Saving: the "Save to bank" button on each question** in the assignment form
(`client/src/components/SaveToBankDialog.tsx`). It copies the question into the
library **in one direction only** — the assignment is not changed, not re-saved,
and not linked to the library row, so a teacher can bank a question and carry on
writing the paper. The tags an assignment already knows (subject, class, topic)
are filled in; the teacher only adds the difficulty, and every field stays
editable because a paper's topic is often broader than one question.

A **written** question cannot be banked, and the dialog says so rather than
letting the save fail with a message that would read like a bug.

**Browsing: `/teacher/question-bank`** — filter by subject, topic, class and
difficulty, or search the wording when the tags are forgotten. Each question
shows its type, its answer, its marks and its tags.

**Editing and deleting change ONLY the library copy.** An assignment that
already used a question keeps the copy it took, and marks already given stand —
rewording a bank question months later must never quietly change a paper
somebody has already sat. Both screens say so in plain words, because a teacher
cannot be expected to assume it.

Two rules worth keeping when adding to this:

1. **The author comes from the session, never the body.** `createdById` sent by
   a browser is ignored, like everywhere else that records who did something.
2. **An edit is validated as MERGED with what is already saved.** Clearing the
   options of a multiple-choice question is a perfectly valid-looking patch that
   leaves behind a question marking every child wrong. What matters is whether
   the row is still markable *after* the edit.

**A refusal is not a broken connection.** `apiRequest()` throws on any non-2xx,
so a 400 reaches the screen as an exception. Caught carelessly that shows "check
your connection" to a teacher whose connection is fine and whose question is
merely incomplete. `client/src/lib/api-error.ts` digs the server's own words
back out; use it wherever a request can be legitimately refused.

### Assignments pull from the bank (Stage 3)

"Add from bank" beside "Add question" in the assignment form opens a picker
(`client/src/components/AddFromBankDialog.tsx`): filter and search the library,
tick several questions, add them all at once. The filters start on the
assignment's own subject and class, because that is what a teacher writing that
paper is looking for.

**What lands on the paper is a COPY, never a link.** This is the design, not a
shortcut, and it is what keeps the promise the other two stages make:

> bank → paper is a snapshot, and paper → bank is a snapshot. The two never
> move together after the moment of copying.

If pulling a question created a reference, then editing the library would change
a paper a class had **already answered**, and their marks would stop matching
the questions they were actually asked. So `bankQuestionToAssignmentQuestion()`
in `shared/question-bank.ts` takes a full copy, gives it a **fresh question id**
(marks link by question id, so a reused id would attach old marks to a new
question), and the assignment is on its own from then on.

`npm run check:bank` proves it the hard way: it pulls a question onto a paper,
then **rewords the saved question, changes its answer and deletes it outright**,
and checks the paper still asks what it asked — then has a child answer it and
confirms the mark comes from the paper, not from the library.

**Most tags do not come across.** `subject`, `form` and `difficulty` describe
where a question sits in the **library**, and the paper already knows its own
subject and class — a second copy on every question would be one more thing to
disagree with it.

**The `topic` is the exception**, and deliberately so: it is the one tag that
says something the paper does not already know. An assignment has a single
topic, but a "Revision" paper can hold one question about fractions and another
about angles — and the Learner Mastery Map is built **per question**, so that
finer topic is exactly what it needs.

**Unused answer-key fields arrive with the same empty defaults a brand-new
question has**, rather than as `undefined`. A teacher who pulls in a numeric
question and then changes its type to multiple choice must find an options
editor ready to type into, not a broken one.

A repeat is **pointed out, not blocked** — the picker marks a question already
on the paper, because a teacher may well want the same question twice and only
they can say.

### Proving it — `npm run check:bank`

`script/check-question-bank.ts`, in two halves.

The **in-process half** runs against storage directly and calls `ensureSchema()`
itself, which is what makes "was the table created?" answerable without a
server. It saves one question of each of the four types and reads them back from
the table, checks every part of the answer key and every tag survives, marks a
row straight out of the bank with the real auto-marker, filters by subject,
topic, class, difficulty and type (singly and combined), searches the wording,
checks twelve kinds of broken question are refused, and checks the bank is
separate from assignments.

The **HTTP half** needs a running server (`npm run dev`) and walks the teacher's
journey in order: save a question with tags, open the bank and see it, narrow by
subject and then by difficulty, search a word in the wording, edit it and see
the change stick. It also checks the author cannot be forged through the body,
that an edit leaving an unmarkable question is refused and the saved row is left
alone, that a logged-out caller gets nothing, that deleting changes no
assignment, and that a refusal reaches the screen as readable words rather than
as "check your connection". If no server is reachable it says so plainly instead
of failing in a way that looks like broken code.

Stage 3 adds both a pure half and an end-to-end one: the converter is checked
field by field (including that the tags and the bank id do NOT come across, and
that a converted question marks correctly), and then a real paper is built from
a saved question, the saved question is reworded and deleted, and the paper is
checked to have not moved — with a child's submission marked against it to
prove the point.

111 checks. It removes everything it creates.

## The Learner Mastery Map

What a child has shown they can do, skill by skill, on their own dashboard.
Worked out **entirely from marks already stored** — no AI, no new marking, and
nothing in it changes how anything is marked. It reads what has already happened
and groups it by what the work was about.

- `shared/mastery.ts` — the bands, the calculation and the wording. Pure.
- `server/mastery.ts` — gathers a child's marked questions and resolves each
  one's topic.
- `client/src/components/MasteryMap.tsx` — the map as a child sees it.
- `GET /api/students/:id/mastery`, behind `requireTeacherOrSelf`.

### Where a skill comes from

A skill is a **topic**, and a topic is found in this order:

1. **The question's own topic**, when it has one. This is the finer of the two —
   a "Revision" paper can hold one question about fractions and another about
   angles. A question copied out of the Question Bank brings its topic with it.
2. **The assignment's topic**. Every assignment has one (optional, usually
   filled in), and it covers homework set long before the bank existed.
3. **Neither → not a skill.** The question is counted as `untagged` and left out
   of the map. It is never shown as an empty band and never counted as a
   failure: a child must not be shown red for something nobody ever labelled.

That is why `assignments.questions[].topic` exists. It is optional, is never
used for marking, and had to be added to **three** places or it would have been
silently stripped: the schema, the server's `createAssignmentSchema`, and the
form's own `questionSchema`. A zod object drops keys it does not name, so a
topic sent by the form would have vanished on the way in and the map would have
quietly stayed empty.

### Why the rate is marks, not a count of right answers

A hand-marked written answer can score 3 out of 5. Counting that as "wrong"
would be untrue, and this map exists to encourage. Marks scored over marks
available handles partial credit honestly — and it is the **same formula** the
weekly report, the Reports page, the Grade Book and the parent overview use, so
a child's mastery can never disagree with their own subject average. For
auto-marked questions the two are identical anyway: those score full marks or
none.

### The bands, and the words

80%+ **Got it**, 50–79% **Getting there**, below 50% **Keep practising**. Two
rules run through the wording and the styling:

1. **Never say "failed".** A child reading this is being shown their weakest
   work, which is a vulnerable thing. Every band names what to do next, and the
   weakest one reads "Keep practising — everyone has some of these".
2. **Colour is never the only signal.** Each band carries its own words and its
   own icon, so a colour-blind child reads exactly the same information.

Two thresholds stop the map lying about thin data. A topic needs
`MIN_MARKS_FOR_A_TOPIC` marks behind it before it is shown at all — one question
answered badly is not a weak skill, it is one question — and a child with
nothing yet sees "Do more homework to build your mastery map" rather than a
screen of 0%.

### What a teacher sees — class skills

`GET /api/reports/mastery?form=Stage%205`, page at `/teacher/class-mastery`.
Teacher-only: it names children and says what each is weakest at.

**Deliberately not the child's map with more names in it.** The two ask opposite
questions, and it shows in the ordering:

| | asks | ordered |
|---|---|---|
| a child | "what am I good at?" | strongest first, to encourage |
| a teacher | "what must I reteach?" | **weakest first**, to act on |

**The one thing this page must not do is hide a split class.** A topic sitting
at 65% could be every child at 65%, or half the class at 100% and half at 30% —
and those need completely different lessons. So every topic carries the
**spread** as well as the figure: how many children are in each band. A
genuinely split topic (some mastered, some needing practice) says so in words.
`npm run check:mastery` builds two topics that BOTH read 50% for the class, one
even and one split, and checks the spread tells them apart.

**A teacher's figure is the child's figure.** The class view is built from each
child's own `buildMasteryMap()`, from the same `answeredFrom()` reduction their
dashboard uses — so a teacher and a child can never be looking at different
numbers for the same topic. The check compares the two endpoints against each
other rather than against numbers typed into the test.

Read in **bulk** — the register, every submission, their marks and the
assignments behind them — then worked out per child in memory. Calling
`buildMastery()` thirty times would be ninety round trips for one page.

### Proving it — `npm run check:mastery`

`script/check-mastery.ts`, in two halves. The first checks the calculation on
its own, **exactly on the band boundaries**, because an off-by-one there quietly
tells a child they are failing something they have nearly mastered. The second
builds a real Stage 4 pupil with five marked papers — one landing in each band,
one whose questions carry their own topics, and one with no topic at all — and
reads the map back over HTTP.

It checks the colours are right, that subjects group correctly and do not bleed
into each other, that a question's own topic beats the paper's, that untagged
work is counted but never shown and never breaks the map, that a child with
nothing gets an invitation rather than zeros, and that one pupil cannot read
another pupil's map.

It then builds a two-pupil class for the teacher's view, with two topics that
both read 50% — one where both pupils sit at 50%, one where one has it perfectly
and the other has none of it — and checks the spread tells them apart, that the
list is weakest-first, that the struggling pupil is flagged and the strong one
is not, and that a pupil cannot read the class view. 61 checks.

## Offline mode

Opening a homework while online keeps it on the phone. A child can then answer
it and hand it in with no signal, and it is sent on its own when they reconnect.
Only homework they have opened and not handed in is kept, never a whole week.

- `shared/offline.ts` — the queue item, the rules, the wording. Pure.
- `client/src/lib/offline-db.ts` — the store on the device (IndexedDB, by hand).
- `client/src/lib/outbox.ts` — the sync runner.
- `client/src/hooks/use-offline.ts` — `useOfflineSync()`, run once in `App.tsx`,
  so work is sent from whichever page the child is on.
- `client/src/components/SyncStatus.tsx` — "2 items waiting to sync".
- `client/src/components/HomeworkStatus.tsx` — the status badge on each homework.
- `server/hand-in-turns.ts` — one hand-in at a time per pupil and paper.
- `client/public/sw.js` — serves the app itself when the network is gone.

### The one rule everything rests on

> **The DEVICE names the submission, not the server.**

When a child taps "Hand in", the app makes a random `clientId` and saves it with
the answers. Every later attempt to send that work carries the same id, for
ever. That is what gives both halves of the promise:

* **never duplicated** — `submissions.client_submission_id` carries a UNIQUE
  index, so the same work can arrive any number of times and be stored once;
* **never lost** — the device deletes a queued item only AFTER the server has
  said in words that it has it. A crash mid-send leaves it exactly where it was.

The id is sent on an **ordinary online hand-in too**, not only an offline one.
That is what makes the fallback safe: if a normal hand-in leaves the phone and
the reply is lost, the queued retry is recognised rather than stored again.

### The homework, its answers and its id share one row

A saved paper (`SavedPaper` in `offline-db.ts`) holds the questions, the child's
answers so far (`draft`) and the `clientId` the hand-in will carry.

* **The id is on the phone, not in the page's memory.** Closing the app half way
  through a send used to give the same work a second id.
* **Answers are written half a second after the last key press.** As the app is
  hidden or closed they are also copied to `localStorage`, which writes at once:
  IndexedDB does not finish in a closing page, and `check:offline:pwa` lost the
  last answers that way. The newer of the two wins, and the copy is removed with
  the paper. A flat battery can still lose the last half second.
* **What is typed always beats what was saved** (`answersToShow()`). The paper
  loads again when the signal returns, and that used to blank the boxes.
* **Every first hand-in is written down BEFORE it is sent**, online or not
  (`writeDownHandIn()`). Online the page sends it, because the page shows the
  treasure and the score. If the app dies, the next start sends it.
* While work is waiting the paper is read-only. Once the school confirms it, the
  paper and its answers are removed from the phone.

### Not done, Saved on this phone, Sent to school

`homeworkStatus()`. Half-finished work is **Not done**, with a note that its
answers are kept: "saved" would let a child think they had handed it in. **Sent**
needs the school's own word for it.

### Work is never stranded

An ended login or a WiFi sign-in page is not the school saying no, so neither
uses up the eight tries (`keepTrying`). A server that keeps failing does, and the
child is then offered **Try again** as well as Remove. Removing it keeps the
answers with the saved paper.

### The phone's storage can get stuck

The first time a phone uses the store, Chrome has to make it. Leave the page in
that instant and Chrome may keep the old page frozen (its back/forward cache)
with the request half done. Every later page then waits behind it, and neither
time nor a reload clears it. `check:offline:pwa` failed about half the time
because of this, after passing twice by luck. `open()` in `offline-db.ts`:

* **sends a message to any frozen page** (`BroadcastChannel`) while it is kept
  waiting. Chrome throws away a frozen page that is sent one, and the wait ends.
  Cancelling on the way out does not work: at that point there is nothing to
  cancel yet. A web lock did not work either.
* **gives up after five seconds.** Handing in writes the work down first, so
  waiting for ever meant a child could not hand in even with a good connection.

The answer boxes are locked until the phone has been read (`stillReading`),
because they are filled then and anything typed before would be wiped.

### A list asked for before the work arrived is out of date

When the signal returns, the home screen asks for the list of work at the same
moment the waiting work is sent. `invalidateQueries()` does not replace a FIRST
request already on its way, so the old answer stayed and the homework had no
status until a reload. `askAgain()` in `use-offline.ts` cancels first.

### The order of the checks in POST /api/submissions matters

The `clientSubmissionId` lookup runs **before** the "you have already handed
this in" check. The other way round, an ordinary re-send would be refused as a
second attempt, the phone would mark it blocked, and a child would be told their
own handed-in work had been rejected.

Nothing is awarded twice because the early return sits above the XP, the
treasure chest and the streak.

### The race a "look first" check cannot win

Two sends of the same work arriving together both look, both find nothing, and
both insert. The unique index refuses the loser; `isUniqueViolation()` catches
that, re-reads the winner and answers with it. `npm run check:offline` fires
five at once and checks the database holds one.

That index cannot see two phones sending the same paper under two DIFFERENT ids.
`waitForHandInTurn()` makes the look and the store one step per pupil and paper,
so the second is told it is already handed in. It is in memory: **running more
than one copy of the server would need a unique index on pupil and paper
instead**, after checking the live data for old duplicates.

### The device clock is USED but not TRUSTED

`submittedAt` is the time the CHILD finished — so streaks, game plays and
report-card terms all read the honest moment, not whenever a signal turned up.
`receivedAt` records when it actually arrived, so the gap is visible.

`resolveCompletedAt()` refuses a claimed time that is **in the future** (which
would land the work in tomorrow's CAT day and break the game-plays count) or
**before the paper was set** (impossible, so the clock is wrong). Either falls
back to server time. A phone that was genuinely offline for a fortnight is still
believed — the point is to catch a broken clock, not to punish a child.

**A deliberately altered clock can still make late work look on time**, within
the window between the paper being set and now. `received_at` and
`client_submission_id` are the audit trail beside it. Closing that properly
needs a signed timestamp, which is not worth it here.

### What is deliberately NOT offline

* **Editing work already handed in.** Two phones could each save a different
  version and one would quietly win. Offline hand-in is a FIRST submission only,
  and the button is disabled with a sentence saying so.
* **Photo attachments.** An upload needs the server. Typed answers still work
  and the camera button says why.
* **Marks and results.** Nothing on the device may hold a score: a saved mark
  goes stale, and a stale mark shows a child a score their teacher has already
  changed. The queued item has no score field, the "just sent" list lives in
  memory only, and `/api/` is still never cached by the service worker.
* **Backdating the STREAK.** The submission is dated by completion, but the
  streak counts on the day it syncs. Backdating means replaying a chain that
  spends freezes — a rewrite of the streak state machine. Known limitation.

### The service worker now serves the app, not a dead end

An offline page request used to fall back to `offline.html`, which said "you are
offline" and nothing else — so a child who had saved their homework could not
reach it, because the app never started. Navigation now falls back to the saved
app shell (`/`), which boots and reads the device. `offline.html` remains the
last resort for a browser that has never loaded the app.

`/api/` is untouched by this: still never cached, so no mark, score or homework
list is ever served from a cache. The shell is an empty frame.

### navigator.onLine is not enough

A real test caught this: after reopening the app with the network pulled, the
phone still reported `navigator.onLine === true`. It only knows whether the
device is attached to something, not whether that something can reach the
school.

So the submit page uses `cannotReachSchool` — `!online` OR "this page is reading
the paper off the device because the server could not be reached". `useOnline()`
is used to decide what to OFFER a child, never to decide whether their work
arrived. Only the server's own reply decides that.

The work was queued correctly even before this was fixed, because a failed
online hand-in falls into the outbox anyway. What was missing was the sentence
telling the child why.

### Reading the reply is the dangerous part

`interpretReply()` treats everything that is not a clear, understood YES as "did
not arrive". The trap it exists to survive is school WiFi: a hotspot that wants
you to sign in answers every request with its own web page and a cheerful 200.
Treating that as success would delete a child's work and send it nowhere. Only a
reply that parses, says `success: true` AND names a numeric submission id counts.

### Proving it — `npm run check:offline`

`script/check-offline.ts`, in three parts. The rules on their own (every shape
of reply, the stale-send recovery, the clock verdicts, two thousand ids with no
collision). The source itself, for two promises no server can be asked about:
that nothing which writes to a device mentions a mark, and that the service
worker still refuses `/api/`. Then a live server: the same work sent twice, four
more times, and five at once; XP that does not move on a repeat; the mark coming
back so a result appears after syncing; a new id for a paper already handed in
refused rather than stored twice; another pupil's device id refused with 403;
and an ordinary hand-in proved unchanged. The hand-in guard is tested against a
deliberately slow store: local SQLite is too fast for two requests to overlap, so
the HTTP test alone passed with the guard switched off. 110 checks.

### Proving the other half — in a real browser

The rest of the promise happens on a PHONE, and cannot be tested by sending
requests to anything: a paper saved to the device, answered with no signal, and
sent on its own later. That needs a real browser with Chrome's own network emulation,
so `navigator.onLine` really is false and `fetch` really does reject.

`script/chrome.ts` is the driver — a small DevTools Protocol client built on the
`ws` this project already depends on, rather than adding a browser driver as a
dependency. Launch Chrome on a throwaway profile, open a tab, run JavaScript in
it, pull the network out.

* **`npm run check:offline:browser`** (needs `npm run dev` running) — sign in,
  save a paper, pull the network, answer it, hand it in. The school has nothing;
  the work is waiting on the device with the child's own completion time and no
  mark beside it. Restore the network and it syncs on its own, with no tap.
  Then the case nothing else can produce: a hand-in held at the moment the
  SERVER HAS ALREADY STORED IT and the reply is still in the air, with the app
  reloaded underneath it. The work must still be on the device — nothing is
  thrown away before the school confirms it — and must not be stored twice when
  it goes again. Also: answers surviving a reload and a returning signal, a
  connection cut before the hand-in arrives, an ONLINE hand-in whose reply is
  lost, sending from another page, Try again, the three statuses, a list that
  left before the work arrived, storage that never answers, and a second child
  on the same phone seeing none of it. 70 checks.

  **These depend on timing, so one green run proves little.** After changing
  anything offline, run this and the one below several times.
* **`npm run check:offline:pwa`** — builds the app and serves it on port 5050
  with `NODE_ENV=production`, which is the only way to exercise the service
  worker: it is deliberately never registered in development, so `npm run dev`
  cannot reach a single line of `sw.js`. Pull the network, reload the WHOLE app,
  and check it starts from the saved shell rather than a dead end, shows the
  saved questions, takes a hand-in, and syncs when the signal returns — and that
  nothing under `/api/` or `/uploads/` is in any cache. The homework is found from
  the home screen and its answers survive closing the app. 19 checks. It really does
  build, so it is slow; `SKIP_BUILD=1` reuses `dist/` while working on the checks
  themselves. **Stop `npm run dev` first.** It has its own port and build but
  the SAME database (`data/local.db`), and with a dev server running on that
  database it has failed at "the save button to be ready" (stuck on
  "Saving..."). On Windows, check nothing is still listening on port 5000:
  stopping `npm run dev` can leave the server process itself running.

Two things to know before changing either:

* Chrome's network emulation is **per debugging session**, and a service worker
  is a target of its own. `Browser.setOffline()` attaches to every target and
  pulls the network on all of them; pulling it on the page alone leaves the
  service worker happily online, and the offline fallback is never exercised at
  all.
* Emulation does **not** replay the online/offline transition into a document
  that was LOADED while the network was already off, so no `online` event
  arrives in a page opened with no signal. A real phone fires one. The dev
  script covers that path with a page that was open throughout; the PWA script
  reopens the app instead, which is the more realistic story there anyway.

## Report cards

A term's marks assembled into a printable card, in the school's navy and gold.
No AI. Nothing here marks anything or changes a score — it reads, averages,
grades and lays out.

- `shared/report-card.ts` — grade boundaries, grading, shapes, wording. Pure.
- `server/report-card.ts` — assembles a class's cards for a term.
- `client/src/components/ReportCardSheet.tsx` — the printable card.
- `/teacher/report-cards`, teacher-only.

**THE CARD MUST NOT CLAIM AN ATTENDANCE FIGURE.** The portal keeps no
attendance register — the QR "attendance card" is only used to log in, and
nothing records a child being present. A report card goes home to a family, so
printing "Attendance: 92%" derived from homework would be inventing a fact a
parent then acts on. The card carries **days the pupil handed work in**,
labelled as exactly that, with the disclaimer printed ON the card rather than
in a footnote. `attendance.recorded` stays `false` and `schoolDays` stays
`null` until somebody builds a real register; that is where it would go.

**A whole class is built even for one card.** A card shows the class average
beside the child's own, so every child's marks are read anyway — building per
child would read the same marks once per child. `studentId` picks one out of
the set.

**The term is decided by when work was HANDED IN**, not when it was marked.
Marking date depends on when a teacher got to it, which is not something a
child's term should hinge on.

**A pupil with nothing marked in a subject still gets the row**, showing a dash
and the class figure. A missing row reads as "not taught" rather than "nothing
marked", and the comparison is the useful part either way.

### Grade boundaries

Cambridge defaults (A* 90, A 80, B 70, C 60, D 50, E 40, U 0), but **stored and
editable** — a school sets its own once, in `report_settings`. Every card prints
the boundaries it was graded against, so a family can read the grade without
asking what a B means here.

`validateBoundaries()` refuses a set that does not hold together — duplicate
names, two grades starting at the same mark, or nothing starting at 0. A gap
mis-grades quietly, and nobody checks a grade that looks plausible.
`gradeFor()` sorts before comparing, so a set stored in the wrong order still
grades correctly rather than handing everybody a U.

### Teacher comments

One comment per pupil per term, in `report_comments`, keyed by pupil AND term.
The term key is its name plus its dates: two terms sharing a name in different
years stay apart, and editing this term's comment can never overwrite what went
home last term. A unique index enforces the one-per-term rule in the database,
not only in the code that looks first.

### Proving it — `npm run check:reports`

`script/check-report-cards.ts` builds a class whose marks are chosen so every
figure can be worked out by hand — if the check and the code disagree, the
arithmetic in the header says which is wrong. It checks the subject averages
and grades, that every card in the class quotes the same class average, the
overall figure, that work outside the term does not count, that a comment
belongs to its own term and pupil, that changing the boundaries moves the grade
but not the average, and that a pupil cannot read the class's cards. 57 checks.

## Certificates & Awards

Printable certificates in the school's navy and gold, generated from data that
is ALREADY STORED. No AI, and nothing that marks, awards XP or changes a streak.

- `shared/certificates.ts` — the kinds, the keys and the wording. Pure.
- `server/certificates.ts` — works out what a child has earned and writes it
  down. `server/most-improved.ts` ranks a class for the teacher-run one.
- `client/src/components/CertificateSheet.tsx` — the printable sheet.
- Pages: `/student/certificates`, `/student/certificate/:id`,
  `/teacher/most-improved`.

**Earned on READ, not by a hook.** Marking, XP and streaks were not to be
touched, so nothing hooks into them. When a child's certificates are fetched the
server works out which milestones are now true and inserts the new ones. Asking
twice earns nothing twice — `certificates.cert_key` names the ACHIEVEMENT (a
submission id, a topic, a level) and carries a unique index per student, so the
database refuses a duplicate even if two requests arrive together.

**A certificate carries the date of the achievement, not of the day it was
noticed.** Perfect Score is dated by the mark, Level Up by the XP row. Otherwise
a child who scored full marks in July gets a certificate dated today, which is a
small lie on a document somebody keeps. One compromise, written down where it
happens: the streak table keeps no history of WHEN a seven-day run occurred, so
Streak Star uses the last day the streak counted. Fixing that properly means
recording streak history, which means changing the streak code.

**"PDF" means the browser's own print dialog with "Save as PDF" chosen** — the
approach the Grade Book already uses. No library, no embedded fonts, and on a
phone it is the native Share → Print → Save as PDF. A one-tap `.pdf` download
would need a real generator; this is the trade-off that keeps it lightweight.

The sheet's design came from the old Town Award page, which Dream World's
retirement had left pointing at a dead endpoint. Rather than a second
certificate look drifting alongside it, that page is now the printable view for
any certificate, and `/student/certificate` leads to the list instead of
redirecting to the dashboard.

**Most Improved is the one a teacher runs.** Looking is separate from awarding,
so periods can be compared as often as you like without issuing anything, and
the teacher who issues it is taken from the session. Its percentages are marks
scored over marks available — the same formula as everywhere else, so a
certificate never quotes a figure a teacher cannot find elsewhere in the app.

### Proving it — `npm run check:certs`

`script/check-certificates.ts` makes a pupil score full marks and walks the dev
clock forward a day at a time until they hold a real seven-day streak, then
checks the certificates they are owed appear with the right words and the right
dates, that reading the page repeatedly earns nothing more, that one pupil
cannot read another's, that a pupil cannot award themselves Most Improved, and
that the mark is untouched by any of it. 39 checks.

## Online lessons (Brick 1 — teachers only)

A teacher puts a live **Zoom or Google Meet** lesson on the timetable for one of
their classes: class, subject, date, start time, meeting link. Page:
`/teacher/online-lessons`. Not the same thing as **Lessons** (`/teacher/lessons`,
the `lessons` table), which is recorded video and audio — the names are kept
apart on purpose.

- **Teachers only.** `/api/online-lessons` (GET, POST), `PUT /:id` and
  `POST /:id/cancel` all need a signed-in, approved teacher. Pupils get 401 and
  parents are stopped by the parent gate. Learners have their own, separate
  address — see Brick 2 below.
- **Own classes only — administrators included.** A teacher's classes are
  `assigned_classes`, ticked on the Staff screen, read by `teacherClasses()` in
  `shared/online-lessons.ts`. NULL (an older account) means **no** classes, not
  every class: an administrator ticks their own on the Staff screen. This is
  the first feature that uses `assigned_classes` as a lock. A lesson in another
  class is answered 404, exactly like one that does not exist; adding to or
  moving a lesson into another class is 403.
- **Zoom and Google Meet links only.** `cleanMeetingLink()` reads the link with
  the built-in URL reader — never by comparing the start of the text — and
  accepts only `https://zoom.us`, `https://<label>.zoom.us` and
  `https://meet.google.com`, with no user name, password or port. What is stored
  is the link as the reader wrote it out, so the stored link is the checked one.
- **Nothing is ever deleted.** There is no DELETE route and no delete in
  storage. Cancelling sets `status = 'cancelled'` and `cancelled_at`; a
  cancelled lesson cannot be edited (the condition is inside the UPDATE, so a
  cancel and an edit arriving together cannot revive it).
- **Date and time are text** (`2027-01-15`, `14:30`) in school time, so a lesson
  cannot drift between time zones. They also sort correctly as text.
- The table is created at start-up on both databases (`SQLITE_DDL`, and
  `PG_ONLINE_LESSONS_DDL` in `server/db.ts`), like the parents table.

### Proving it — `npm run check:online-lessons`

`script/check-online-lessons.ts`. Without a server: the table exists, three good
links pass and seventeen tricks are refused, the form check refuses each bad
field, and the server source holds no delete of the table. With `npm run dev`
running: made-up teachers Alpha (Stage 4), Beta (Form 1) and Gamma (no classes)
and a made-up Stage 4 pupil. Signed-out callers get 401; Alpha adds, edits and
cancels; Alpha is refused Form 1; Beta cannot see, edit or cancel Alpha's lesson;
Gamma cannot add; a bad link gets the clear message; a cancelled lesson is still
in the database and cannot be edited; DELETE removes nothing; the pupil gets
401 and no link. Everything it made is removed at the end.

## Online lessons (Brick 2 — the learner's home screen)

A **Today's lessons** card near the top of `/student/dashboard`
(`client/src/components/TodaysLessons.tsx`). Each lesson shows the subject, the
start time, and one big **Join** button that opens the Zoom or Meet link in a
new tab.

- **One address, pupils only:** `GET /api/student/online-lessons/today`. It
  checks `requireTeacherOrStudent` (which also refuses a deactivated pupil), then
  answers a teacher 403. Parents are stopped by the parent gate.
- **The class is read from the pupil's own database row** (`req.session.studentId`
  → `storage.getStudent()` → `form`). Never from `?form=`, the body, or the
  pupil remembered in `localStorage` — that copy is only for labels.
- **Today only, scheduled only.** `getScheduledOnlineLessonsForDay()` filters
  `status = 'scheduled'` in the query itself, so a cancelled lesson cannot reach
  a learner.
- **The Join window: from 10 minutes before the start to 60 minutes after it.**
  A lesson has no end time, so 60 minutes is the rule (`JOIN_OPENS_MINUTES_BEFORE`
  and `LESSON_LENGTH_MINUTES` in `shared/online-lessons.ts`, used by
  `lessonJoinState()`). Before it opens the card says "Starts at 14:30" with no
  button; at 60 minutes it drops off. If lessons ever need to run longer, save an
  end time — one column and one field on the teacher's form.
- **The server's clock decides, in school time** (UTC+2, `schoolClock()`), never
  the phone's. **The meeting link is not sent until the lesson is open**, so the
  10-minute rule cannot be got round by looking inside the page. The card asks
  again every 30 seconds, so Join appears and the lesson drops off by itself.
- A lesson at 23:30 drops off at midnight: it is no longer today's.

### Proving it — `npm run check:online-lessons-learner`

`script/check-online-lessons-learner.ts`. Without a server: the window with a
fixed clock (exactly 10 before is open, 11 before is not; 59 after is open, 60
after has ended; other days are not today), the UTC+2 midnight roll-over, and the
route's source (guard by name, nothing read from the address or body, class from
the pupil's row). With `npm run dev` running: made-up teachers Alpha (Stage 4) and
Beta (Form 1), pupils Kuda (Stage 4) and Rufaro (Form 1), and lessons made for
today from the current time. Kuda sees the open lesson with its link and the
upcoming one with no link; not the ended, cancelled or tomorrow's lesson; never
the Form 1 lesson or its link, even with `?form=Form 1`. Rufaro sees Form 1 and
no Stage 4 link. A teacher gets 403, a deactivated pupil 401. **Between 22:30 and
01:30 school time the timed half cannot build its lessons, and the run FAILS
saying so** rather than skipping.

## Online lesson notes

A teacher attaches a **notes link** to an online lesson; learners of that class
get a **Notes** button on the lesson card. One optional column,
`online_lessons.notes_link` (added at start-up by `ONLINE_LESSONS_ADDED_COLUMNS`
in `server/db.ts`, and in both `CREATE TABLE`s).

- **A link, not an upload.** Uploads go to the local `uploads/` folder, which
  on Render's free plan is wiped on every deploy, and which any signed-in person
  holding the address can read. A link to the teacher's own Drive avoids both.
- **Which links:** `cleanNotesLink()` in `shared/online-lessons.ts`. https only,
  read with the URL reader (no name@, no port, no spaces, at most 500
  characters, no dot after the site name), and then one of:
  `drive.google.com` under `/file/`, `/drive/` or exactly `/open`;
  `docs.google.com` under `/document/`, `/presentation/` or `/spreadsheets/`
  (and no encoded `%2F`, `%5C` or `%2E` in the path, which would hide a `../`);
  or any other named site whose **path** ends in `.pdf`. `?file=notes.pdf` is
  not a PDF; `notes.pdf?dl=1` is. **Not the rest of the Google sites:**
  `/url?q=` is Google's "go to another website" address, and `/forms/` can ask
  pupils for details.
- **What the PDF rule does not promise — on purpose.** "Any link ending in .pdf"
  was the school's choice. It checks the LINK, not the file: any website is
  allowed, and nothing opens the link to see it really is a PDF. `localhost`
  and an IP address written in the link are refused, but a normal-looking name
  that points at a private address (`10.0.0.1.nip.io`) is not, because the link
  is never looked up. Teachers are trusted with this, and a learner only sees
  links from their own class's teachers.
- **Who:** `PUT /api/online-lessons/:id/notes` with `{ notesLink }` to add or
  change, `{ notesLink: null }` to remove. The same guards as editing the lesson
  (`requireTeacher` → `ownOnlineLesson`), so **any teacher of the class**, not
  only its author. Another class is 404; a cancelled lesson is 400 (the
  condition is inside the UPDATE). No DELETE address, as for the rest of the
  table. Editing the lesson itself never touches its notes.
- **Learners:** `notesLink` rides on `/api/student/online-lessons/today`, re-checked
  before it is sent, and — unlike the meeting link — whether or not the lesson
  is open yet. So a learner sees notes **only on the lesson's day**, until it
  drops off the card 60 minutes after the start. Notes for past lessons would
  need a list of their own.

### Proving it — `npm run check:lesson-notes`

`script/check-lesson-notes.ts`. Without a server: the column exists, ten good
links pass and thirty-three tricks are refused, and the route uses the lesson's own
guards with still no DELETE. With `npm run dev` running: made-up teachers Alpha
and Delta (both Stage 4) and Beta (Form 1), pupils Kuda (Stage 4) and Rufaro
(Form 1). Signed out is 401; Alpha adds a Drive link and changes it to Docs;
Delta, who did not make the lesson, changes it to a PDF; editing the lesson keeps
the notes; four bad links are refused with the clear message and change nothing;
Beta gets 404 and a pupil 401; Kuda sees the notes before and after the lesson
opens; **Rufaro never sees the Stage 4 lesson or its notes**, even with
`?form=Stage 4`, and does see Form 1's; removing clears Kuda's card; a cancelled
lesson's notes cannot change. Last, straight against the database: a write
given only another class's list (a lesson moved away between the look and the
write) changes neither the notes nor the lesson — both writes keep the class
check inside the UPDATE, not only before it. Between 23:30 and midnight school
time the run FAILS saying so.

## "Explain this" — the AI homework helper (Stage 3 and up)

On the results page of MARKED homework, under each question that did not get
full marks, a learner in Stage 3-6 or Form 1-2 can tap **Explain this**. The AI
answers with a short, kind explanation, one everyday example, one practice
question (its answer behind **Show the answer**) and a line of encouragement.
On a paper the computer marks, **Try the homework again** opens the existing
retry. If the AI is slow or fails, a kind sentence ("The homework helper is
busy right now…"), and nothing else on the page changes.

- `shared/tutor.ts` — the rules and **the exact instruction text**
  (`tutorInstruction()`, `tutorRequest()`): read it to see how it teaches. The
  model (`claude-haiku-5-5`, low effort), the limits, the classes, and
  `scrubPersonalDetails()`. Pure.
- `server/tutor.ts` — **the only file that reads `ANTHROPIC_API_KEY`**. Calls
  Claude through Anthropic's own library (`@anthropic-ai/sdk`, the one new
  dependency), with the reply forced into the five parts. 12 seconds a try,
  one retry; the page gives up at 30.
- `GET /api/tutor/status`, `POST /api/tutor/explain` in `server/routes.ts`.
- `client/src/components/ExplainThis.tsx` — the button and the panel.
- Table `tutor_explanations` (both schema files, created at start-up).

**The key.** Set it in `.env` (ignored by git) or Render's Environment
settings. Unset, the helper is off and the button does not appear. It is passed
to the library explicitly, and the library's other ways of finding a sign-in
are turned off. A failure answers the browser with a code, never the error;
the log names only the kind of failure. The page could not read the key
anyway: Vite only hands the browser settings named `VITE_...`.

**What the AI is sent**, and nothing more: the class level (for its age), the
subject, the topic, the question and its choices, the child's typed answer,
the right answer (or the teacher's model answer) and the marks. Never a name,
a pupil number, a teacher or a photo, and no `metadata`. The browser sends
only which work, which question and the screen's language: the question and
the answer are read from the database, so it cannot be turned into an open
chat. The child's own name (each part, whole words, any capitals) and any email
address are replaced by `[name]` / `[email]` everywhere in what is sent, in
case they were typed into an answer. Typed text cannot close the
`<question>` / `<child_answer>` tags: pointed brackets are sent as `&lt;` and
`&gt;`.

**Who:** a pupil in Stage 3 and up, read fresh from their own row; Kids
classes and teachers get 403; parents are stopped by the parent gate; another
pupil's work is 404; unmarked work is refused (`tutorNotMarkedYet`), because
before marking, explaining the question is doing the homework.

**Cost.** 10 explanations per learner per school day (CAT, `streakToday()`),
and 300 a day for the whole school (`TUTOR_SCHOOL_DAILY_LIMIT` changes it).
Asking about the same answer again shows the saved reply, free. A request is
written down FIRST and counted SECOND, counting only the rows up to its own,
so five taps at once cannot pass the limit; one over the limit is taken back,
and a failed one is marked `failed` and does not count. The table holds a
fingerprint of the answer (`answer_key`), never the answer or a name; the
rows go with the pupil.

### Proving it — `npm run check:tutor`

**Stop `npm run dev` first** (it refuses to run otherwise): it starts its own
server on port 5097 with a made-up key, talking to a **pretend Claude** the
script runs on port 5096, which writes down every request. Nothing reaches
Anthropic. Without a server: the instruction text, typed text cannot close the
tags, a name and an email are scrubbed ("banana" is not), the classes, and the
source (no page or shared file names an Anthropic setting; only
`server/tutor.ts` reads the key). Over HTTP, made up: teacher Chipo (Stage 4),
pupils Chiedza Mukanya (Stage 4), Tatenda (Form 1) and Amara (ECD A). Signed
out 401, Amara and Chipo 403, Chiedza's work for Tatenda 404. Chiedza typed
her full name and an email into an answer and her name is in a question:
**none of her names, her pupil number, the email or the teacher's name is in
anything the AI received**, headers included, while the subject, topic,
question, answer, right answer and marks are; the instruction is exactly
`tutorInstruction()`; Haiku, low effort, no other field. Text sent by the
browser is ignored. The same answer again is free. A written answer is refused
until marked, then sent with the model answer and "2 out of 5". A failing,
garbled, refusing and slow AI each give the kind message and count nothing.
Tatenda: 8, then five at once (exactly two work), the 11th refused, the AI asked
exactly ten times. The school limit. In a real browser: no button under the
right answer, the explanation, Show the answer, a failure and Try again, Try
the homework again, Portuguese. **The key is in none of the replies, the
server's log or the page and its scripts.** It fails when the class check,
the daily limit or the name scrubbing is removed. The dashboard helper's checks
are in the same run (below). 144 checks.

`npm run tutor:try` asks the REAL AI once, with a made-up question (Stage 4
fractions; `--pt`, `--form1`), using the key in `.env`, and prints the reply.
`--ask` sends a dashboard question instead; `--off-topic` sends "What is your
favourite football team?" and fails unless it comes back off topic, with no
example, pointing back to schoolwork. Each costs a fraction of a cent.

### The homework helper on the dashboard (Stage 3 and up)

A friendly owl near the top of `/student/dashboard`
(`client/src/components/TutorHelper.tsx`, drawn in SVG, no picture file) says
**"Hi! Do you need help? Do you have a question?"** ("Olá! Precisa de ajuda?
Tem alguma pergunta?"). Tapping it opens a panel: pick a subject, type ONE
question (3-300 letters), **Ask**. The answer is short, with a fun example and
a cheerful line; **Ask another question** clears the box. It is the same
tutor, not a second AI system: the same model, key, table, limits code and
teaching style, through one shared call (`callClaude()` in `server/tutor.ts`).

- **Not a chat.** One question, one answer, nothing remembered between them.
  The instruction is `askInstruction()` in `shared/tutor.ts`: schoolwork only;
  an off-topic question comes back `onTopic: false` with a kind redirect and a
  school question to try instead (no example); it never asks anything
  personal, never makes facts up (says so and suggests the teacher), does not
  do the homework for them, and tells a child who writes about being hurt or
  unsafe to tell a teacher or trusted adult today. **The school is NOT
  alerted** when that happens; that would be a later brick.
- **Subjects:** Stage 3-6 Maths, English, Science; Forms 1-2 all twelve
  (`tutorSubjects()`). The server refuses any other (`tutorQuestionInvalid`).
- **What the AI is sent:** the class level (for the age), the subject, and the
  question inside `<child_question>`, with the child's names, any email and
  any phone number (9+ digits, `scrubPhoneNumbers()`) replaced. The browser
  sends only subject, question and language; anything else is dropped.
- **Who:** the same `tutorPupil()` as Explain this. The owl only shows for
  Stage 3 and up AND when a key is set.
- **Cost:** 10 questions per learner per CAT day (`TUTOR_ASK_DAILY_LIMIT`),
  counted apart from the 10 explanations; the school's 300 counts both. The
  same question again (any capitals) is the saved answer, free; a failure
  ("busy right now", `tutorAskBusy`) does not count. Rows are in
  `tutor_explanations` with `kind = 'ask'`, submission 0, the subject as
  question id and a fingerprint of the question: the question is not kept.
  `kind` was added at start-up (`TUTOR_EXPLANATIONS_ADDED_COLUMNS`), default
  `'explain'`, which is what every older row was.
- `POST /api/tutor/ask`; `GET /api/tutor/status` also returns `askLeft` and
  `askLimit`.

In `check:tutor`: the instruction's rules; the subjects per class; a phone
number scrubbed but a maths sum not; signed out 401, Amara and Chipo 403; a
subject not in her class, a made-up one, an empty and a too-long question each
refused with nothing sent. **Chiedza asks a question containing her full name,
a phone number and an email, with extra fields claiming another class and
pupil: the AI receives exactly `Subject: Science` and the question with
`[name]`, `[number]` and `[email]` in their places, her own class's
instruction, and nothing else.** The same question in capitals is free. **"What
is your favourite football team?" goes with the steer-back rule and comes back
as a kind redirect with no example.** Portuguese. Failing, garbled, refusing
and slow AI: the kind message, nothing counted. Tatenda (Form 1, Physics):
eight, five at once (exactly two work), the 11th refused, the AI asked exactly
ten times, and his ten explanations untouched. The school limit counts
questions. In a real browser: the owl and its hello, the panel closed until
tapped, three subjects, Ask disabled until ready, an answer, an off-topic
redirect (the same question as over HTTP, so free), a failure and Try again
keeping the question, the count left, the Portuguese hello; Amara (ECD A)
sees no owl. It fails when the class check, the question limit or the name
and phone scrubbing are removed.

## On Point Kids (ECD A, ECD B, Stage 1, Stage 2)

A bright, playful area for the youngest learners, many of whom cannot read yet:
pictures, sounds, big buttons and very little text. A pupil in one of these
classes is sent to `/kids` instead of the normal home screen (`StudentHome` in
`App.tsx`); every Kids page sends anyone else back. Older pupils are unaffected.

- `shared/kids-activities.ts` — the activity sets, as data, the star rule, and
  `problemsWithSet()`. Pure.
- `client/src/components/kids/` — `KidsShell` (its own theme and the top bar:
  Home, My lessons, stars, avatar with language and Sign out), `Leo` (the lion,
  three moods, CSS only), `LookAndSay`, `CountObjects`, `MatchPairs` and
  `TraceLetter` (the four games), `ActivityParts` (the progress bar and Listen
  row they share).
- `client/src/pages/kids/` — home, lessons, play.
- `client/src/lib/kids-sound.ts` — speech and chimes.
- `client/public/kids/pictures/` — the 16 built-in pictures, drawn as SVG.
- `.kids-theme` in `index.css` — the colours, font and the few small movements,
  all scoped so nothing else changes. Turned off for reduced motion.

**A new set is new data, not new code.** A set is rounds of four picture cards;
each card has a picture, what to say, the choices and the right one, **in each
language**: a bus is an "autocarro", so its first letter is "a" in Portuguese.
Four kinds exist: "firstLetter" (Look and say), "count" (Count the objects),
"match" (Match the pairs) and "trace" (Trace the letter), the last three
below; "tap the picture" would be a new kind the same way. Never change a set's `id`: stars are
stored against it. `npm run check:kids` runs `problemsWithSet()` over every set,
including that each answer really is the first letter of its word, accents
removed (árvore → a).

**Marking happens on the phone, on purpose.** Unlike homework, the answers are
in the page: the answer is the first letter of a word under a picture, so hiding
it protects nothing, and "Check answers" is instant and survives a dropped
signal. Activities a teacher makes in the studio (below) are the same kind, so
the same reasoning holds and they are marked on the phone too. **Mark on the
server instead** once a kind's answer cannot be read off the picture (a real
question with a hidden answer), or once stars buy something.

**Stars.** One per round all right at the first "Check answers", never fewer
than one for finishing: up to four a set. Every finish counts. The server checks
the set exists and the number is possible, and stores one row per finish in
`kids_stars` (created at start-up on both databases). The device names each
finish (`clientFinishId`, UNIQUE), as offline homework does, so a double tap or
"Save my stars" after a failed send counts once, and an id belonging to another
pupil is refused. Stars buy nothing yet, so a child could send any possible
number; **if they ever buy something, the server must count the tries itself.**
`GET`/`POST /api/kids/stars` read the class from the pupil's own row and answer
403 to anybody who is not in a Kids class, teachers included.

**Speech is the phone's own** (`speechSynthesis`), slowed down, European
Portuguese voice first. With no voice for the language the screen says so and
shows the words, rather than offering a silent button. The voice differs from
phone to phone, and **Nyungwe has no built-in voice anywhere**: recordings from
the future teacher studio are the way to that. The chimes are Web Audio notes,
not files.

**What the young classes do NOT have yet**, on purpose: homework, resources,
announcements, lessons and the question bank keep their own six-class lists, and
the server still refuses homework for a Kids class. The games stay Stages 3-6
(`isPrimaryForm` does not include Kids classes). The parent portal has not been
designed for these children. No offline downloads, no unlockable adventures.

### Signing in with a card — `/kids/login`

A child who cannot read cannot type a name and password, so the Kids area has
its own sign-in (`client/src/pages/kids/login.tsx`): Leo, a Listen button, and
one big **Scan your card**. The child or a grown-up holds the pupil's QR card up
to the camera and they are in. **Nothing about signing in is new:** it posts to
the card login every pupil already has, `/api/auth/student/scan-login`, which
the school's administrators link cards for on Manage Students. A pupil with no
card linked signs in the typed way.

- **Signed out, every Kids page goes here**, and Sign out in Kids comes back
  here. An expired login on a Kids page does too (`PORTALS` in `queryClient.ts`).
- **Never locked out.** A phone with no camera is told so at once, with a big
  "Sign in with name and password" button to the normal login; a camera that is
  refused gets the same. The small link to it is always on the page.
- **A card the school does not know** gets "Let's try again!", Leo's "oh" face,
  and the scan button back. An older pupil's card lands on their normal home.
- **No grown-up's message over the Kids top bar.** The pupil login's "Logged
  in, your password is set" (and the card welcome) is not shown to a Kids pupil,
  typed or scanned; the Kids home's "Hi, Amara!" is the welcome.
- **One scanner.** `client/src/components/QrScanner.tsx` is the camera, used by
  the pupil login's `QrScanDialog` and by this page. It loads `html5-qrcode`
  only when the camera starts.
- **The camera needs `camera=(self)` in the Permissions-Policy** in
  `server/index.ts`. It was `camera=()` from September 2026 until this was
  built, which switched every card scanner in the app off without an error a
  person would recognise: "please allow camera access", with nothing to allow.
  `check:kids` reads the header.
- **A card is a password you can see.** Anyone holding it signs in as that
  child, as with card login everywhere. And the camera only opens on a secure
  (https) address, so testing on a phone from a computer's local address shows
  the no-camera fallback.

The normal pupil login has one small "Little learner? Go to On Point Kids" link;
nothing else about it changed.

### The teacher studio — `/teacher/kids-activities`

A teacher makes a Look and say, Count the objects, Match the pairs or Trace the letter activity
for one of their Kids classes by filling in a form, with no coding: the kind,
class, subject, the activity's language, title, and one to four rounds. Look
and say also has an instruction and four pictures a round; the other two are
described below. Picking a picture
fills in its word, three letters and the right one in that language
(`suggestedCard()`); the teacher can change any of them. **Preview** plays it
with `LookAndSay`, the children's own screen, saving nothing. Saved, it is on
My lessons for that class, before the built-in sets. The dashboard card is
"Create a Kids activity".

- `shared/kids-activities.ts` — `checkStudioActivity()` (used by the form AND
  the server, so they cannot disagree), `letterCardProblems()` (the card rules,
  shared with `problemsWithSet()`), `suggestedCard()`, `studioActivityToSet()`.
  Problems are codes with a round and picture number, so the screen says them
  in the reader's language.
- `client/src/pages/teacher/kids-activities.tsx` — the studio.
- Table `kids_activities` (both schema files, created at start-up in
  `SQLITE_DDL` and `PG_GAMIFICATION_DDL`): class, subject, language, title,
  instruction, the rounds as JSON, author and dates. No other table changed.
- **Who:** a teacher works only in the Kids classes ticked for them
  (`assigned_classes`, read fresh each request); an administrator in all four.
  Creating in, or moving into, another class is **403**
  (`kidsActivityNotYourClass`); an activity in another class is **404**,
  like one that does not exist. **Any** teacher of the class may change or
  remove it, so a colleague can cover; the author is taken from the session.
  The class check is inside the UPDATE and DELETE too.
- **Children:** `GET /api/kids/activities` and `/api/kids/activities/:setId`
  read the class from the pupil's own row; another class's is 404. Asked for
  again each time My lessons opens, so a change shows without signing in again.
- **One language, never translated.** An activity is written in the language
  the teacher chose and shown and spoken in it whatever the phone is set to
  (`KidsSet.language`). The screen's own words ("Well done!") still follow the
  phone. Changing the language on the form fills the words in again.
- **Stars** are stored in `kids_stars` as `teacher-<id>`; `POST /api/kids/stars`
  accepts one only from the pupil's own class. **Removing an activity keeps the
  stars**, so a child's total never drops.

**The picture library** is the 16 SVGs in `client/public/kids/pictures/`. To
grow it: add the SVG there, and its name to `KIDS_PICTURES` and its word and
letters in both languages to `WORDS` in `shared/kids-activities.ts`. It then
appears in the studio's picker, and `check:kids` fails if a file is missing or
unused. **No uploading yet, on purpose:** `uploads/` is wiped on every Render
deploy, any signed-in person with the address can read a file, and an uploaded
SVG can carry script. Uploading needs its own brick: photos only, shrunk, kept
in the database or cloud storage.

### Proving it — `npm run check:kids-studio`

`script/check-kids-studio.ts`. Without a server: every library picture fills in
a correct card in both languages, a good activity passes with anything extra
dropped, and seventeen kinds of mistake are each caught with their round and
picture. With `npm run dev`, made up: teachers Zanele (ECD A), Tafara (Stage 1),
Musa (Form 1) and administrator Rudo, pupils Amara (ECD A) and Kofi (ECD B), and
Amara's parent. Signed out, a pupil and a parent get nothing; Zanele creates for
ECD A and **is refused ECD B**, with nothing written; Musa can create nothing;
Zanele cannot move hers to ECD B; Tafara gets 404 changing or removing it and it
reads back unchanged; the database's own update and delete refuse another
class's list; Rudo works in all four classes. Amara is sent it in its own
language and Kofi is not, not even by its id or with `?form=`; stars on it
count for Amara and not Kofi; removing it hides it and keeps her stars. In a
real browser: Zanele builds one on the screen (a missing picture and a wrong
right letter are caught, Portuguese turns the duck into "pato"), previews and
plays it with nothing saved, and saves it; Amara plays it; Zanele changes the
title and Amara's list follows; Zanele removes it and it is gone for Amara.
The browser waits for the teacher's LIST to change, then reads the database
once: polling the SQLite file while the server wrote to it once made a removal
fail with "database is locked". 124 checks.

### Count the objects

The second game. The child sees the same picture 1 to 10 times, hears and reads
"How many apples?" / "Quantas maçãs?", and taps one of three big numbers.
Right: Leo cheers and Next appears. Wrong: that button fades, a gentle "Try
again!", and no Next until the right one is tapped. Same Listen button, sounds,
progress bar and star rule as Look and say: a star a round right at the FIRST
tap, never fewer than one.

- **Data:** `CountSet` / `CountRound` in `shared/kids-activities.ts` — a
  picture, the count, three numbers and the question in each language.
  `COUNT_QUESTIONS` holds a question for every library picture (Quantos /
  Quantas to match the word), so a new picture needs one there too.
  `markCount()` is the whole marking rule. Built-in set: "Count with Leo 1"
  (`count-with-leo-1`).
- **Studio:** choose "Count the objects", then per round a picture and how many
  (1-10). The right number is ALWAYS how many are shown, so the teacher cannot
  set it wrong; the form fills in three numbers around it
  (`suggestedNumbers()`) and the question, and both can be changed. The checker
  refuses a right number missing from the buttons, a number twice, a count
  outside 1-10 and an empty question. No instruction box: each round asks its
  own question. Component `client/src/components/kids/StudioCountRound.tsx`.
- **Storage:** one nullable column, `kids_activities.kind` (added at start-up
  by `KIDS_ACTIVITIES_ADDED_COLUMNS`, and in both `CREATE TABLE`s), no default.
  **NULL is Look and say**, so every activity saved before counting existed
  keeps working with no row rewritten — the same pattern as `staff_role`. A
  form that names no kind is saved as Look and say too.
- Everything else — the class wall, the children's addresses, stars, one
  language — is the studio's, unchanged.

### Proving it — `npm run check:kids-count`

`script/check-kids-count.ts`. Without a server: four apples, 4 is right and 3
and 5 wrong; stars 4, 3 and 1; the built-in set is right in both languages and
a broken copy is caught; all 16 pictures have a question in both languages;
the form's suggested numbers for 1-10; thirteen kinds of mistake caught. With
`npm run dev`, made up: teachers Zanele (ECD A), Tafara (Stage 1), Musa (Form 1),
administrator Rudo, pupils Amara (ECD A) and Kofi (ECD B). Zanele saves one
stored as "count"; is refused ECD B with nothing written; Musa can make none;
she cannot move it; Tafara gets 404 and it is unchanged; the database's own
update refuses another class; Rudo makes one for ECD B. Amara is sent it, Kofi
not even by id; Kofi's stars on it and impossible stars are refused; a NULL-kind
row and a kind-less form are Look and say. In a real browser: Amara plays
"Count with Leo 1" (the right number of pictures, Listen, a wrong tap with no
Next, then right, 3 stars), and in Portuguese; Zanele builds one in the studio,
a right number taken off the buttons is caught, previews it, saves it; Amara
plays it; Zanele changes it to six apples and Amara sees six; Zanele removes it.
It fails when marking always says right, or when the class check is removed.
122 checks.

### Match the pairs

The third game. Three pictures down one side, their words down the other in a
mixed order. The child taps a picture and then a word (or the word first) to
join them. Right: both cards take the same colour and a tick, and stay joined.
Wrong: both wobble, come apart, and a gentle "Try again!"; nothing is lost.
Next appears when all three are joined. **Tapping a word says it aloud**, so a
child who cannot read it yet can still play. Stars: one per round with no
wrong match, never fewer than one for finishing.

- **Data:** `MatchSet` / `MatchRound` / `MatchPair` in
  `shared/kids-activities.ts` — a picture and its word in each language, three
  pairs a round (`PAIRS_PER_ROUND`). The words come from `WORDS`, so a new
  library picture needs nothing more. `markMatch()` is the whole marking rule:
  each word card carries its pair's number. Built-in set: "Match with Leo 1"
  (`match-with-leo-1`).
- **The mixed order:** `mixedWordOrder()` (Sattolo's shuffle) never leaves a
  word beside its own picture, so a child must look rather than tap across.
- **Studio:** choose "Match the pairs", then three pictures a round; each word
  fills in in the activity's language and can be changed. Refused: the same
  picture twice, two words the same (either would match), a missing word, and
  anything but three pairs. Component
  `client/src/components/kids/StudioMatchRound.tsx`.
- **Storage:** no change: `kids_activities.kind` is `"match"`, the rounds are
  `{ pairs: [{ picture, word }] }`.
- **The server names every kind** (`studioDetails()` in `server/routes.ts`).
  It used to read anything that was not "count" as Look and say; now a row of
  a kind it does not know is left out of a child's list, and 404 by its id,
  rather than played on the wrong screen.

### Proving it — `npm run check:kids-match`

`script/check-kids-match.ts`. Without a server: the cat joined to "cat" is
right and to "dog" wrong; stars 4, 3 and 1; 2000 mixed orders with no word
beside its picture; the built-in set right in both languages and a broken copy
caught; eleven kinds of mistake caught, with their round and picture. With
`npm run dev`, made up: teachers Zanele (ECD A), Tafara (Stage 1), Musa
(Form 1), administrator Rudo, pupils Amara (ECD A) and Kofi (ECD B). Zanele
saves one stored as "match"; is refused ECD B with nothing written; Musa can
make none; she cannot move it; Tafara gets 404 and it is unchanged; the
database's own update refuses another class; the server refuses the same
picture twice; Rudo makes a Portuguese one for ECD B. Amara is sent it, Kofi
not even by id; Kofi's stars and impossible stars are refused; a stored row of
an unknown kind is never sent. In a real browser: Amara plays "Match with
Leo 1" — a tapped word is said aloud, a WRONG match comes apart with try again
and no Next, a RIGHT one stays joined, 3 stars saved over a reload — and in
Portuguese ("gato"); Zanele builds one in the studio (the same picture twice
is caught), previews it, saves it; Amara plays it; Zanele changes a word and
Amara sees it; Zanele removes it. It fails when every match counts as right,
or when the class check is removed. 116 checks.

### Trace the letter

The fourth game. One big lower-case letter (a-z) or number (0-9) as a thick
faint guide with a dashed middle line and a green start dot, "Trace the letter
a." / "Segue a letra a com o dedo." written above it and said by Listen. The
child drags a finger or the mouse along it and may lift and carry on. Each
time the finger lifts, the whole line is checked: **done** (Leo cheers, Next),
**keep going** (the line stays), or **try again** for a scribble (the line is
wiped). **Start again** wipes it at no cost. Stars: one per round with no try
again, never fewer than one.

- **Shapes:** `shared/kids-trace-shapes.ts` — all 36 drawn as strokes on a
  writing grid, from lines and arcs, then fitted into a 100 x 100 box. The
  first point of the first stroke is the start dot. No font, no library.
- **The check:** `checkTrace()` in `shared/kids-activities.ts`, used by the
  screen and the tests. Points every 3 units along the shape count as covered
  within 12 units of the child's line; done when EVERY stroke is at least 75%
  covered (so a "d" needs its stem). A scribble is when under 60% of the
  child's line is within 15 units of the shape, or the line is over three
  times the shape's length (colouring in the box covers any shape by luck).
  Direction and stroke order do not matter. All the numbers are together at
  the top, to loosen or tighten.
- **The price of being generous:** a shape whose outline nearly matches counts
  too: a "c" traced round an "o", a "3" or "0" over an "8", a "v" over a "w".
  They were followed roughly, which is the aim for a small child.
- **Mouse and finger alike:** Pointer Events, with `touch-none` on the drawing
  only, so the page does not scroll while a child draws.
- **Built-in set:** "Trace with Leo 1" (`trace-with-leo-1`): c, o, a, 1.
- **Studio:** choose "Trace the letter", then tap one of the 36 per round; a
  small picture of the shape and the words the children hear are shown. The
  instruction is made from the letter, in the activity's language, so there is
  nothing to type. Refused: no letter, or anything that is not one of the 36
  (`noCharacter`). Component `client/src/components/kids/StudioTraceRound.tsx`.
  On My lessons the tile shows the first letter, big, instead of a picture.
- **Storage:** no change: `kids_activities.kind` is `"trace"`, the rounds are
  `{ character }`.

### Proving it — `npm run check:kids-trace`

`script/check-kids-trace.ts`. Without a server: all 36 shapes inside the box;
a wobbly trace of EVERY shape passes, and one drawn 8 units off the line, the
wrong way round, or strokes in another order; a random scribble and colouring
in the whole box are try again on all 36; half of any shape, and a "d" with no
stem, are keep going; an "l" over an "o" or a "t", an "x" over an "o", a "b"
over a "d" and an "n" over an "h" do not pass; the instructions in both
languages; stars 4, 3 and 1; the built-in set and a broken copy; the studio's
mistakes. With `npm run dev`, made up: teachers Zanele (ECD A), Tafara
(Stage 1), Musa (Form 1), administrator Rudo, pupils Amara (ECD A) and Kofi
(ECD B): the same class wall as the other kinds. In a real phone-sized browser,
drawing through Chrome's own input: Amara traces "Trace with Leo 1" with the
MOUSE (half the "c" is keep going, Start again, then done) and with a FINGER
(a scribble is wiped with try again, then a good trace), 3 stars saved over a
reload, and the Portuguese words; Zanele builds one in the studio, previews it
by drawing, saves it; Amara traces it; Zanele changes the letter and Amara sees
it; Zanele removes it. It fails when every trace counts as done, or when the
class check is removed. 112 checks. `Page.command()` in `script/chrome.ts`
sends the mouse and touch input.

### Proving it — `npm run check:kids`

`script/check-kids.ts`. Without a server: every set is playable and right in
both languages, every picture is on disk and used, the checker catches a broken
set, the star rule on its edges, and the ten classes. With `npm run dev`: an
administrator adds Amara (ECD A), Tino (Stage 2) and Rudo (Stage 4), moves Tino
to Stage 1 and back, and homework for ECD A is still refused. Signed out is 401;
Rudo, a teacher and Amara's parent get 403; Amara saves 3 stars, the same finish
again and five at once count once, impossible stars are refused, and Tino
sending her finish id is refused. Then in a real browser, with the phone's
speech replaced by a recorder: Amara lands in Kids, plays a set (a wrong letter,
a gentle try again, then right), earns 3 stars that survive a reload, loses the
connection as a set ends and saves the stars once it returns, plays in
Portuguese (autocarro, the letter a), and a phone with no Portuguese voice shows
the words. Rudo signs in to his normal home screen and cannot open Kids; Tino on
the same phone sees his own stars. Removing a pupil removes their stars.
(The letter checks run over the Look and say sets only; counting, matching and
tracing have their own.)

The card sign-in, with made-up cards: over HTTP, Kofi's card (ECD B) signs him
in even read in lower case with spaces, an unknown card signs nobody in, and the
camera header is right. Then in Chrome started with a **fake camera playing a
video of the card** (`Browser.launch({ fakeCamera })` in `script/chrome.ts`; the
QR code is drawn with the encoder inside `html5-qrcode`, so no new library):
signed out, a Kids page goes to the Kids sign-in, which has no box to type in;
Kofi taps Scan and is in Kids as himself, **with nothing typed**, and no
grown-up's message; Sign out returns to it. A phone with no camera and a refused
camera both lead to the typed login, where Kofi signs in with no "password is
set" message over the Kids top bar. An unknown card is a gentle try again. The
page in Portuguese, and Listen in Portuguese. Rudo (Stage 4) scanning there lands
on his normal home; the scan on the pupil login still signs him in with its
usual welcome; and his typed sign-in still shows its message. 159 checks.

## Classes (forms)

Assignments and students are grouped by class. One list, `formEnum` in
`shared/schema.ts`; adding and editing a pupil use it.

- **On Point Kids:** ECD A, ECD B, Stage 1, Stage 2 (`KIDS_FORMS`)
- **Primary:** Stage 3, Stage 4, Stage 5, Stage 6
- **Secondary:** Form 1, Form 2

## Language — English and Portuguese

The interface is in both, switched by a toggle in the header, and the choice is
remembered on the device.

Portuguese here is **European / Mozambican**, not Brazilian: the school and its
families are in Mozambique. So "palavra-passe" rather than "senha", "a carregar"
rather than "carregando". A child is **"o seu educando"** throughout — the
register a Mozambican school uses for the pupil an encarregado de educação is
responsible for, and it does not guess whether the child is a boy or a girl.

- `client/src/lib/i18n/en.ts` — the English text.
- `client/src/lib/i18n/pt.ts` — the Portuguese text.
- `client/src/lib/i18n/index.tsx` — the provider, `useT()`, and the type below.
- `client/src/components/language-toggle.tsx` — the toggle.

### The one rule

> **Only INTERFACE text is translated. Nothing a person typed ever is.**

A question's wording, an assignment title, a pupil's name, a teacher's written
feedback, a topic, an announcement — shown exactly as written, in whatever
language they were written in. Translating a question would change the meaning of
the thing a child is being marked on, and translating a teacher's feedback would
put words in their mouth. `npm run check:language` opens a real paper in
Portuguese and checks the teacher's question is still character for character
what they typed.

Class names ("Stage 4", "Form 1") are the school's own and are never translated
either. Where a label wraps one — "Stage 4 Only" — only the wrapper is ours:
`t.teacherDash.onlyClass("Stage 4")`.

### Portuguese cannot silently fall behind

`pt.ts` is typed as `Translation`, which is `typeof en` with every string
widened back to `string` (see `Widen` in index.tsx — the wording groups in
`shared/` are `as const`, so without widening Portuguese would be required to
say the English words). The effect:

* a key in `en.ts` with nothing in `pt.ts` is a **build error** from
  `npm run check`, not a blank label a family finds first;
* a misspelled key is a build error too, and tsc suggests the right name.

What a type CANNOT see is English **pasted** into `pt.ts` — that typechecks
perfectly. `npm run check:language` compares every string against its English
twin and fails if any is identical, with a short, argued list of the ones that
are the same in both languages on purpose ("Normal", the school's name, a bare
dash).

### Adding a string

Put it in `en.ts`, run `npm run check`, and TypeScript will tell you what is
missing from `pt.ts`. Use a function when a value goes inside a sentence —
`handedInOn: (date) => ...` — rather than gluing fragments together at the call
site, because word order differs between the two languages.

### Where the wording already lived

The parent portal's text was already grouped in `shared/` — `REPORT_TEXT`,
`OVERVIEW_TEXT`, `WORK_TEXT`, `PLAYS_PARENT_TEXT`, `OFFLINE_TEXT` — exactly as
the note at the top of `weekly-report.ts` intended ("so it can be swapped for
Portuguese later without hunting through the logic"). Those files are **spread
into `en.ts`** rather than copied, so English still has one source and nothing
had to move. The server never used them: it sends data, the client supplies the
words, which is what made this cheap.

`summarise()` in `shared/offline.ts` is the exception — it works out the offline
queue's counts AND an English sentence. The counts are what `SyncStatus` uses;
its sentence is left alone because `npm run check:offline` reads it.

### The toggle

Both languages are shown side by side with the current one filled in, rather
than one button reading "PT". A single button is ambiguous in the worst possible
place: a parent unsure whether it means "you are reading Portuguese" or "tap for
Portuguese" has to tap to find out, and that is the tap they are afraid of.

Each name is written in its own language — "English", "Português" — because
somebody looking for Portuguese is looking for that word.

It is on the **login pages** too. A family that reads Portuguese needs the login
page in Portuguese to get as far as logging in.

### Where the choice is kept

`localStorage["onpoint-language"]`, on the device, read in the `useState`
initialiser rather than in an effect — an effect runs after the first paint, so
the page would flash up in English and change under them. It also sets
`<html lang>`, which is how a screen reader picks a voice.

Deliberately not on the account: it has to work on the login page, where nobody
is signed in yet. On a shared family phone this means siblings share the
setting. Moving it to the account later would still need this as the fallback.

### What is covered

Every screen: the three logins, both dashboards, the assignment screen and a
child's results, the parent portal (dashboard, completed work, areas to
practise), resources and lessons on both sides, certificates, the skills map,
the register, the Grade Book, reports, the daily WhatsApp snapshot, the CSV
export, marking, one submission opened question by question, report cards, Most
Improved, the question bank, create-assignment, all three games, Dream World,
and the public front page.

What the SERVER says is covered too — see below.

The feedback written onto a mark is covered too — see below.

**Still English, and worth knowing:**

* **Most dates** still follow the browser's own locale. The exception is
  `longDate()` in `lib/i18n`, used where a date is READ rather than scanned — a
  certificate, an award — which spells the month out in the chosen language.
* **Marks given before this existed** keep their English feedback until somebody
  runs the backfill below. Nothing can change a row that was written months ago
  except writing to it.

### The feedback written onto a mark

This one is different from every other string in the app: it is **stored**. When
work is auto-marked, `buildFeedback()` composes a line ("Correct answer: 6.")
and it is written onto the mark — so a sentence composed in English at marking
time would still be English on a Portuguese screen months later.

So the mark stores what the line is MADE OF, beside the line itself:

```
{ questionId, score, maxScore,
  feedback: "Correct answer: 6. Remember to show your working",   // as always
  feedbackCode: "correctAnswerIs",                                 // what it is
  correctAnswerDisplay: "6",                                       // the answer
  explanation: "Remember to show your working" }                   // the teacher's note
```

`markFeedback(t, questionMark)` in `lib/i18n` rebuilds it from the parts, and
falls back to the stored sentence when they are not there. **That fallback is
doing real work in two different cases**, and both matter:

* a mark given before this existed has only the sentence;
* feedback a TEACHER typed has no parts either — `POST /api/marks` has no room
  for them in its schema, so the engine is the only thing that can set them.
  That is what makes it safe to translate a line at all: a teacher's words reach
  a family exactly as written, which is the rule the whole app is built on.

The answer and the teacher's note ride along INSIDE the translated line and are
never touched. `npm run check:language` puts a teacher's note in Portuguese on
an English paper and checks it comes back word for word.

### Backfilling old marks — `npm run backfill:feedback`

Attaches the parts to marks given before they existed, so those lines read in
the family's language too. **A dry run unless you pass `--apply`.**

It will not touch a teacher's words, and the way it knows is worth understanding
before running it on a real school's marks: a line is only rebuilt when the
stored sentence is EXACTLY what the marking engine would write today for that
question and that answer. A comment a teacher typed, a line from a question that
has been edited since, a sentence differing by a full stop — all left alone and
counted as skipped, with the reason printed.

### What the server says

A refusal is composed on the server, so it cannot carry words the browser chose.
The same rule applies as everywhere else — **the server sends data, the client
supplies the words** — so a refusal names WHAT HAPPENED and the browser looks
that name up:

```
{ success: false, code: "studentNotFound", message: "Student not found" }
```

* `shared/server-messages.ts` — `SERVER_TEXT`, every sentence the server can
  say, with a name. `say("studentNotFound")` returns the pair above, and is
  spread into the reply: `res.status(404).json({ success: false, ...say("studentNotFound") })`.
* `t.server` — the same names, in the reader's language. `SERVER_TEXT` is spread
  into `en.ts`, so English has one source and `npm run check` demands the
  Portuguese.
* `serverMessage(t, data, fallback)` in `lib/i18n` — what a screen shows. It
  prefers the code and falls back to the sentence.

**The English sentence still travels**, and that is deliberate: a check script,
curl or any future integration gets a readable answer with no lookup table, and
a client that does not know a code yet shows English rather than a blank space.
That is the property `serverMessage()` is built around, and it is checked.

### What a form says

A form's complaints come from the zod schemas in `shared/schema.ts`, which BOTH
sides use — the browser before sending, the server on what arrives. So the
schema carries the name of the problem (`z.string().min(1, "yourNameRequired")`)
and each side turns it into words:

* the browser in `FormMessage` (`components/ui/form.tsx`) — the one place every
  field error is rendered;
* the server in `validateRequest()`, through `validationText()`, for a caller
  that is not our browser.

`VALIDATION_TEXT` sits beside `SERVER_TEXT`, and anything that is not one of
those names is shown exactly as it is.

### Three rules that came out of doing it

1. **A plain function cannot call a hook.** `parsePastedStudents()`,
   `parsePastedQuestions()`, `buildWhatsAppText()` and `describeError()` all
   compose text outside a component, so the wording is handed in as an argument
   with the English kept as the default. Any other caller reads exactly as it
   did before.
2. **A list that is typed out on six screens gets typed out wrong on one of
   them.** The twelve subjects, the resource types, the question types and the
   Grade Book's columns were each duplicated across screens; they are now one
   list in the dictionary, mapped over, keyed by the code the database already
   stores. `SUBJECT_CODES` and `subjectName()` are in `lib/i18n`.
3. **Keep the KEY, translate the label.** Where a module-scope map held both
   (`OUTCOME_STYLE`, the Grade Book's columns, the certificate kinds), the map
   keeps its colours, icons and codes and the label became the name of a
   dictionary entry. Nothing at module scope holds a sentence.

### Proving it — `npm run check:language`

`script/check-language.ts`, in two halves. The dictionaries on their own (nothing
missing, nothing blank, nothing left in English). Then a real browser, driven
with `script/chrome.ts`: switch to Portuguese on the login page, reload to prove
it stuck, walk a child's dashboard and a real paper, switch back to English,
then a teacher's dashboard and a parent's portal — checking at each step that
the interface changed and the teacher's own words did not. It then walks
fifteen more screens (the Kids studio among them), checking each says the Portuguese and not the English,
and follows one server refusal, one form complaint and one marked answer the
whole way. It also walks the On Point Kids screens as an ECD A child (the
counting, matching and tracing games among them), and the Kids sign-in as nobody.
106 checks.

The walk is grouped by **who is signed in**, and signs in again before each
group. The three portals share one browser, and `setSessionRole()` gives a
browser exactly one role — so logging in as the teacher ends the child's session
in the other tab. Without the re-login every screen would quietly be a login
page, which passes "no English left" while proving nothing.

## How to work in this codebase (important)

1. **Always explain what you're about to change before you change it** — in plain
   language, so a non-expert can follow.
2. **Write clean, beginner-readable code** — simple names, small functions, and
   **simple comments** that explain the "why" in everyday language.
3. Match the style of the surrounding code.

## Tech stack

- **Language:** TypeScript (frontend and backend).
- **Frontend:** React 18 + Vite, Tailwind CSS + Shadcn/UI. Routing with Wouter,
  data fetching with TanStack Query. Lives in `client/`.
- **Backend:** Express 5 (Node.js) in `server/`. One server serves both the API
  (`/api/...`) and the React app on a single port (**5000**).
- **Database:** Works on **SQLite by default** (zero setup, stored at
  `data/local.db`) and can switch to **PostgreSQL** by setting `DATABASE_URL`.
  Drizzle ORM. Shared types live in `shared/schema.ts`; the SQLite table
  definitions live in `shared/schema.sqlite.ts`.
- **File storage:** Uploaded files are saved to a local `uploads/` folder
  (`server/local_object_storage.ts`) — works anywhere, no cloud needed.

## Project structure

```
client/
  src/
    components/   # Reusable UI components
    pages/
      teacher/    # Teacher pages (login, dashboard, create, mark, resources, lessons, question bank)
      student/    # Student pages (login, dashboard, submit, results, resources, lessons)
      parent/     # Parent pages (login, dashboard + weekly report)
    lib/          # Query client and auth helpers
    hooks/        # Custom hooks
server/
  index.ts        # Server entry point + session setup
  routes.ts       # All API endpoints (incl. login)
  storage.ts      # Database reads/writes + startup seeding
  db.ts           # Database connection
  replit_integrations/object_storage/   # File-upload integration (see caveat below)
shared/
  schema.ts       # Drizzle tables, TypeScript types, login schemas
  weekly-report.ts # Weekly parent report: shape, week maths, WhatsApp message
  parent-overview.ts # The parent's fuller view of their child: shapes + wording
  mastery.ts       # The learner mastery map: bands, calculation, wording
  parent-plays.ts  # The parent's view of game plays: shapes + wording
  teacher-plays.ts # The teacher's class view of game plays: shapes + wording
  parent-work.ts   # Completed work, question by question, areas to practise
  question-bank.ts # The reusable question library: shapes, tags, validation
script/
  check-parent-security.ts  # npm run check:parents — the parent security test
```

## How login works

- **Teacher login** (`POST /api/auth/teacher/login`): checks email + password, then
  creates a real server-side session (cookie-based). Protected teacher routes
  require this session. An account awaiting approval, or rejected, is refused
  before any session exists — see "Staff roles".
- **Student login** (`POST /api/auth/student/login`): student enters their **name**
  (full name, or a first name no other active pupil shares — case-insensitive)
  plus a password. For a pupil with **no password yet**, the password they type
  becomes their password — see below. A master password also grants admin
  access.
- **Parent login** (`POST /api/auth/parent/login`): username + password, both set
  by the teacher when the account is created. Usernames are stored and compared
  in lower case. Rate limited, and every failure gives the same message so the
  form cannot be used to discover which usernames exist.

### A pupil's first sign-in — the password they type becomes theirs

The login page is a name box and a password box, and nothing else. A pupil
starts with no password. The first time they sign in, the password they type
is saved as their password and they go straight to their dashboard. There is
no separate "choose a password" step and no confirm box; after that they sign
in with the same name and password every time.

- **A password is always required.** `studentLoginSchema` refuses a missing
  one, or one under six characters, before anything is saved — so a first
  sign-in cannot leave an account with an empty or too-short password.
- **A reset (`POST /api/students/:id/reset-password`) clears the password** and
  nothing else, putting the pupil back where a new one starts. Their work,
  marks, streaks and every other row about them are untouched.
- **Adding a pupil hands the teacher nothing to write down.**

**The hole this leaves, on purpose.** An earlier version issued a one-time code
so that only the child holding it could claim the account. That is gone, and
with it the protection: **until a pupil has signed in for the first time,
anybody who types their name can claim the account** — set its password, read that child's
marks and feedback, and lock the real child out. In a school every child knows
their classmates' names, so this is a realistic thing to happen rather than a
theoretical one.

It was removed knowingly, on the school's instruction, because a code is more
than a young child can manage. **Do not treat it as an oversight and do not
re-derive it as a bug** — but do not quietly widen it either. If this is ever
revisited, the fix that keeps the simple model is a teacher-set starting
password rather than a generated code.

`script/check-security.ts` asserts the trade rather than hiding it: it checks
that nobody gets in without a password, and that once one is saved the
account cannot be claimed off them.

The `students.first_login_code` column that held the codes has been dropped —
see "Retiring a column" under Database notes.

### One answer for every failed pupil sign-in

An unknown name, a pupil who has left and a wrong password all get
`nameOrPasswordWrong`. The form used to say "not on the class
list" for a stranger's name but "wrong password" for a real one, which let
anybody find out which children are enrolled.

### A name is matched forgivingly — spaces and capitals do not matter

`getStudentByName()` compares names through `normaliseName()` in
`server/storage.ts`: ends trimmed, every run of spaces squeezed to one, lower
case — on the typed name AND the stored one, so a name the teacher typed with a
double space still matches. Only the ends used to be trimmed, and one extra
space in the middle meant a new pupil was told "name and password do not
match" on their first sign-in, for ever. Only **active** pupils are matched,
so a leaver with the same name cannot block a current pupil.

A full name always wins over a first name. So where one pupil is registered as
just "Ruvarashe" and another as "Ruvarashe Pfidze", typing "Ruvarashe" is the
first pupil's account, and the second must type her full name.

### Who has signed in — the register shows it

`students.last_login_at` is set by `storage.recordStudentLogin()` on every
successful sign-in by the pupil themselves (form or card), never by the master
password. Nullable, no default: every pupil from before it existed reads "Never
logged in", and no row was rewritten. The register is sent `hasPassword`
(true/false) by `safeStudent()` — never the password — and Student Management
shows "Password set" / "No password yet", "Last logged in …" / "Never logged
in", and a count at the top. It used to read `student.password`, which the
server had already stripped, so every pupil showed "No Password" whatever the
truth. That one query re-reads on opening the screen and on returning to the
tab, since the app otherwise caches for good.

### A first name two pupils share opens neither account

`getStudentByName()` takes a full name outright, and a first name alone only
when exactly **one active** pupil has it. It used to take whichever came first
in the table, so with two Tendais one child could land in the other's account —
or set that child's first password. Two pupils with an identical full name match
neither, and sign in by card.

### A login always starts a new session

`setSessionRole()` calls `req.session.regenerate()` before writing the role, so
every login is given a new session id. Without it an id learned before a login
was still good after it: on a shared classroom computer a pupil copies their
cookie, the teacher signs in at the same browser, and the copied id is now a
teacher's session. That is why it is `async`, and every login `await`s it.

### Passwords

Stored as an **scrypt hash**, never as the person typed them —
`server/passwords.ts`, used by all three logins.

scrypt because it is built into Node: no dependency to install, audit, or fail
to build on a school laptop, the same reasoning as the hand-written store in
`lib/offline-db.ts`. The stored value carries its own parameters
(`scrypt$16384$8$1$<salt>$<hash>`), so the cost can be raised later without
invalidating what is already stored — `verifyPassword()` reads the parameters
out of each value rather than assuming today's.

**Hashing happens in `storage.ts`, not in the routes.** `createTeacher`,
`createStudent`, `createParent`, `updateParent` and the three
`update*Password` methods each hash what they are given. Doing it at the
storage layer rather than at each call site is what makes storing a plain
password impossible for a route added later.

**Nobody was locked out by the change, and this is the part to understand
before touching it.** Every password already in the database was in plain text,
and a hash cannot be made from a row nobody has the password for. So a stored
value that is not in the format above is understood as legacy: compared as it
always was, and **rewritten as a hash the moment its owner next signs in
successfully** (`needsUpgrade` from `verifyPassword`). One account at a time, as
people arrive.

The consequence, which is worth saying out loud: **an account whose owner never
signs in again keeps its plain password for ever.** There is no way around that
short of resetting it. If the school wants the plain rows gone by a date, the
remaining accounts have to be reset — `resetStudentPassword()` clears a pupil's,
and the next password they sign in with becomes their new one.

Both comparisons are timing-safe, including the legacy one: `===` stops at the
first character that differs, and how long that takes is a measurement of how
much of the password was right.

### The first teacher account, and changing it

A brand new database seeds one teacher. That password used to be the string
`onpoint123`, written in `storage.ts` — so every copy of this repository was the
teacher's password, for a login whose email is in there too. **Hashing changed
nothing about that**: you do not need the hash if you can read what went into it.

It is `SEED_TEACHER_PASSWORD` now. Unset, development keeps the old throwaway
value (it is a disposable database, and fifteen check scripts sign in with it);
anywhere else gets a random one, printed once at startup.

**That only affects an EMPTY database.** An account that already exists keeps
the password it has — including any school already running on `onpoint123`. The
screen below is the ordinary way to change one; the command line is the way in
when nobody can sign in to reach that screen — a forgotten teacher password, or
a database seeded before any of this existed:

```
npm run set-teacher-password
```

`script/set-teacher-password.ts` asks twice, does not echo what is typed, and
refuses both the published value and anything under ten characters. **Any
database seeded before this should have it run against it.**

### Changing your own password

A button beside Logout on all three dashboards
(`client/src/components/ChangePasswordDialog.tsx`), and **one** endpoint behind
it — `POST /api/auth/change-password` — not three.

One endpoint, because `setSessionRole()` gives a browser exactly one role, so
"who is asking" is never ambiguous. `whoIsAsking(req)` reads it from the session
and hands back that account's stored password and the way to set a new one. The
consequence is the important part: **the account changed is always the one
asking.** There is no id in the request to point somewhere else, the same
property the parent routes get from carrying no id.

**The current password is required, and that is the point of the form rather
than a formality.** Without it, a session somebody walked away from — a shared
family phone, a classroom machine at break — is enough to lock the owner out of
their own account.

Three more rules it follows:

1. **Rate limited like a login**, because that is what it is: a form that says
   whether a password is right. Keyed on the address and the signed-in account,
   and only failures spend the budget (`onlyCountFailures`), so somebody
   correcting a typo four times is not locked out of their own account.
2. **The password they already have is refused**, not quietly accepted.
   Somebody told to change their password should find out when they have not.
3. **The dialog uses plain `fetch`, not `apiRequest()`.** That helper throws on
   any non-2xx, which would turn "that is not your current password" into
   "check your connection" — the same trap as the question bank's refusals.

Nothing new hashes anything: `update*Password` in `storage.ts` already does,
which is the whole reason hashing lives at the storage layer.

### The key that signs login cookies

Production must set `SESSION_SECRET` — `server/index.ts` refuses to start
without it. Development used to fall back to the fixed string
`"onpoint-dev-secret"`, and a signing key published in the repository is not a
key: anyone who can reach a dev server can mint a cookie saying they are the
teacher. Development now generates a fresh random one per run, which costs
nothing, because sessions in SQLite mode are held in memory and already end at
every restart — and `npm run dev` restarts on every file change.

### Guessing a password

All four login routes are rate limited, and **the budget is keyed on the account,
not just the address**. A school has one public address: thirty children in a
computer room look like thirty attempts from one IP, and a plain per-IP limit
would lock out the back half of the register every lesson. The key is the pair —
this address trying THIS account.

**Only a FAILED attempt spends the budget** (`onlyCountFailures` in
`routes.ts`). A limiter counts every request by default, which would lock a
teacher out for signing in and out through a morning. The usual fix — skip
anything that answered under 400 — does not work here, because a wrong password
is answered **200** with `success: false` so the browser can read the reason. So
the handler marks the request at `setSessionRole()`, the one place every
successful login already passes through.

`ipKeyGenerator` is used rather than `req.ip` because an IPv6 address must be
masked to its prefix first, or anybody with a /64 has an unlimited supply of
"different" addresses.

### Proving it — `npm run check:security`

`script/check-security.ts`, and it grows with each fix. It exhausts one
account's tries and then signs in against another from the same address (the
property that keeps a class working); signs in correctly fourteen times over to
prove that does not lock anybody out; checks a refusal never says which half was
wrong; then reads the database directly — because what is WRITTEN DOWN is the
whole point and no endpoint will show you that — to check a pupil's stored
password is a hash and does not contain what they typed. Finally it plants a
plain password the way an old row would look, signs in with it, and checks the
row came back out as a hash.

It then changes a password both ways round. Over HTTP: the wrong current
password changes nothing, the one they already have is refused, a new one under
eight characters is refused, nobody signed in changes nobody's password, and a
real change makes the old password stop working and the new one start — with the
stored row read straight out of the database to confirm it is a hash and does
not contain what they typed.

Then **in a real browser**, because an endpoint nobody can reach is not a way to
change a password: sign in as the pupil, find the button on their own dashboard,
open the form, get told the current password is wrong, get told the two new ones
do not match, then get it right and watch the form close — and sign in
afterwards with the password that was typed into the SCREEN. Each message is
checked by its exact wording: the error box stays on screen between attempts, so
"something is showing" would pass on the previous complaint.

**It then reads the SOURCE and asserts every route names a guard** — and this is
the check that exists because of how the upload hole happened. Every route in
`routes.ts` was guarded, and had been for so long that "the routes are guarded"
was taken as read; the uploads were registered on the same app from another file
and had no check at all. Asking the running server cannot answer "could somebody
add an unguarded route tomorrow", so this reads `routes.ts` **and**
`local_object_storage.ts`, finds every `app.get/post/patch/put/delete`, and
requires each one that is not a login to name a guard.

Two things keep that check honest:

- it asserts it **found** over ninety routes first, because a regex that matched
  nothing would otherwise pass everything;
- the `/api/dev` helpers are allowed no guard of their own only while the
  **prefix gate is verified to exist and to require a teacher**. Whitelisting
  the path instead would mean deleting that gate left five routes open and the
  check still green.

It was proved to fail: an unguarded route planted in `routes.ts` is reported by
file and line, and the file restored afterwards.

It proves the first sign-in: a name alone, or a password too short to keep,
signs nobody in and saves nothing; a name and password sign a new pupil
straight in with no extra step; and once that has happened a different
password cannot take the account over. It proves a reset clears the password
and **changes nothing else about the child**, that the old password stops
working and the pupil signs in with a new one the same simple way, that
a shared first name opens neither account, that the register a teacher's
screen loads carries no codes and no hashes, that a login hands out a new
session id and the old one stops working, and that an upload cannot be written
twice, or to an address the server never issued. And in a real browser: the
teacher adds a pupil on the Student Management screen and is shown no code;
the login page has only a name box and a password box; and that child types
their name and a password and lands straight on their dashboard, signed in
with what they typed.

Finally the headers, and that the HTTPS redirect fires on a forwarded request
but **not** on one that never went through a proxy — a health check must not
bounce. It also proves a name typed with odd spacing and capitals signs a new
pupil in first time, that a leaver with the same name does not block them, and
— on screen — that the register goes from "No password yet" to "Password set"
with a last-login time once the child signs in. 110 checks, and it needs a server running (`npm run dev`).

### Uploaded files

`server/local_object_storage.ts` registers routes on the same app as everything
else, but it is **not** `routes.ts` — and that is exactly how it came to have no
login check of any kind. Anybody at all could write files to the school's disk,
of any size, and choose the `Content-Type` stored beside them, which
`GET /objects/:id` echoed back verbatim.

The echo is the dangerous half: upload an HTML file, call it `text/html`, and
the school's own address serves your JavaScript. Cookies are `httpOnly` so a
script cannot read them — but it is running **on the school's origin**, and the
session cookie rides along on every request it makes from there. **An SVG counts
as HTML for this purpose**, because it can carry `<script>`.

Five rules now:

1. **You must be signed in.** Uploading is for a teacher or a pupil; reading a
   file back also allows a parent, who has a real reason to see a photo of their
   own child's handwritten work. The guards are **passed in from `routes.ts`**
   rather than written in that file, so there is one definition of them.
2. **The stored content type is ours, not the caller's** — an allowlist of types
   that cannot execute, applied on the way in *and* again on the way out, so a
   file uploaded before this existed still cannot be served as something that
   runs.
3. **Nothing is served as HTML.** An unrecognised type downloads instead of
   rendering, and `X-Content-Type-Options: nosniff` stops a browser guessing
   from the bytes.
4. **25MB cap**, counted as bytes arrive rather than trusting a `Content-Length`
   the caller also writes. A full disk takes the whole portal down.
5. **An upload is written once.** The file is opened with `wx` — create it, or
   fail if it is already there — and only an address shaped like the ids step 1
   hands out is accepted. Before, any signed-in pupil holding the address of
   another child's photographed work could write their own bytes over it. An
   upload that stops part way removes only the file that same request created.

**What this does NOT promise**, and it is worth being plain about: any signed-in
person holding the address can read any file. Tying a file to one family the way
the parent routes tie data to one child means recording which submission an
upload belongs to — a schema change, and a bigger piece of work than this was.

### Headers, and getting to HTTPS

In `server/index.ts`, before the session and the routes, so they cover every
answer — the API, the React page and an uploaded file alike. Written out rather
than pulled in from helmet, for the same reason passwords use Node's own scrypt.

Always: `nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: same-origin` (a
page address can name a pupil), and a `Permissions-Policy` turning off the
microphone and location, and allowing the camera for the school's own pages
only (`camera=(self)`), because card login scans a QR card.

**The redirect keys on `X-Forwarded-Proto` being present**, not on
`NODE_ENV === "production"`. That header is set by the proxy the app runs behind;
a request without one is not coming through it — it is a health check, or
`npm run check:offline:pwa`, which serves a real production build over plain
HTTP on port 5050. Redirecting those breaks them and protects nobody. HSTS is
sent only once the connection really is secure.

The blind spot that leaves, and the reason for the `[https]` warning: the cookie
is `secure: "auto"` and the redirect keys on the same header, so a proxy that
does not send it means **both** quietly do nothing. Production says so once, in
the log, rather than looking fine. (`secure: "auto"` is deliberate over a forced
`true`: if the header is missing, forcing it stops the cookie being sent at all
and locks the whole school out.)

**The CSP is production-only** — Vite's dev server needs inline script, `eval`
and a websocket of its own, and a policy loose enough for that is worth nothing.
Two entries are decisions rather than defaults:

- `script-src 'self'` with **no** `'unsafe-inline'`. This only works because
  `client/index.html` carries no inline script. Adding one would break
  production and nothing else, which is the worst way to find out.
- `style-src` **does** allow `'unsafe-inline'`: React sets inline styles and the
  chart component injects a `<style>` tag. An injected stylesheet is a far
  smaller problem than injected script.

### What a user is told when something breaks

The error handler used to answer with `err.message`, whatever it happened to be
— a database error naming tables and columns, a file error naming server paths.
In production the detail goes to the log and a plain, translated sentence goes
to the screen. The test is **`err.expose`**, the http-errors convention for "this
message was written to be read by the caller", rather than the status code, so a
deliberate 4xx still reads properly.

The request log used to write **the whole response body** on every `/api` call.
Those bodies are children's names, their marks and their teacher's comments, and
a log is copied about and kept long after the screen it was drawn on. Bodies are
logged in development only.

### A login page must never call `logout()`

This one cost a whole working portal. The parent dashboard loaded but every
section failed, with `/api/parent/child`, `/api/parent/overview` and both
weekly reports answering **401** to a parent who had just logged in
successfully.

The server was never at fault. The login page, wanting to clear any teacher or
student the browser was remembering, called `logout()` — and `logout()` posts to
`/api/auth/teacher/logout`, `/api/auth/student/logout` **and**
`/api/auth/parent/logout`, each of which calls `req.session.destroy()`. So the
page destroyed the parent session it had created a moment earlier. The browser
still remembered the parent, so the dashboard rendered and looked logged in
while nothing on it could load.

`client/src/lib/auth.tsx` now offers two separate things, and the names say
which is which:

- **`forgetRememberedLogins()`** — clears the browser's copy only (state and
  `localStorage`). This is what a **login page** uses. It is all a login page
  needs, because `setSessionRole()` on the server already clears the other two
  roles as part of logging in.
- **`logout()`** — forgets the browser's copy *and* ends the session on the
  server. Only a **logout button** should use this.

All four login paths (teacher, student form, student card scan, parent) now use
`forgetRememberedLogins()`. `npm run check:parents` reads the three login pages
and fails if any of them calls `logout()` again.

## Database notes

- `server/db.ts` chooses the database at startup:
  - **No `DATABASE_URL`** → local **SQLite** file at `data/local.db`. Tables are
    created automatically on first run (no migration step). This is the default.
  - **`DATABASE_URL` set** → **PostgreSQL**. Run `npm run db:push` once to create
    the tables (Drizzle Kit).
- Sessions: stored in memory in SQLite mode; stored in PostgreSQL
  (`connect-pg-simple`) when `DATABASE_URL` is set.
- On startup, `storage.seedInitialData()` creates the teacher account, the
  registered students, and sample assignments if they don't already exist.
- The same TypeScript types are used for both databases (from `shared/schema.ts`);
  `shared/schema.sqlite.ts` holds the matching SQLite table definitions.

### Retiring a column — `server/retired-columns.ts`

To remove a column from the database, take it out of both schema files and add
it to `RETIRED_COLUMNS`. Do not just delete it from the schema and leave the
rest to `db:push`.

**Why.** When a column disappears from `shared/schema.ts`, `drizzle-kit push`
wants to drop it, and on a table with rows it stops to ask "Do you still want to
push changes?". A deploy has nobody to answer, so drizzle-kit gives up — and
**still exits 0**. The deploy looks fine, the column stays, and every other
change in that push is skipped with it.

So `npm run db:push` runs `script/drop-retired-columns.ts` first, which drops
each listed column itself, and drizzle-kit then has nothing to ask about.
`ensureSchema()` in `server/db.ts` drops them at startup too, which is what
cleans a local SQLite database. Every drop is "if it exists", so a retired
column can stay on the list.

**A drop on deploy briefly breaks the old server.** The column goes during the
build, while the previous version is still serving, and that version's queries
still name it — so anything reading pupils fails until the new version takes
over, about a minute. Deploy a drop when the school is not using the portal.

**The same trap is already sprung by the `session` table.** It is created by
hand (`docs/DEPLOYMENT-SESSION-TABLE.sql`) and is not in `shared/schema.ts`, so
every `db:push` offers to drop it, finds rows, asks, and gives up. In practice
`db:push` on Render changes nothing, and it is `ensureSchema()` that adds new
tables and columns. Worse, if the session table were ever EMPTY at deploy time
drizzle-kit would drop it without asking, and every login would fail with
`relation "session" does not exist`. The fix is `tablesFilter` in
`drizzle.config.ts` — but turning `db:push` back on will apply whatever has
drifted between the schema and the live database since, so diff it against a
copy of the live database first.

### Taking a backup — `npm run backup:db`

A copy of the hosted PostgreSQL database, as a file on this computer.

```
npm run backup:db
npm run backup:db -- --out "D:\school-backups"
```

It shells out to **`pg_dump`** rather than writing the dump itself. Producing a
correct, restorable dump of a live database — sequences, foreign keys, the order
rows have to go back in — is the job of the tool Postgres ships, and a
hand-rolled one would be worse in ways nobody notices until the day they restore
it. `pg_dump` is found on the `PATH` or in `C:\Program Files\PostgreSQL\<n>\bin`,
newest first; if it is missing the script says how to install it.

**The verify is the point, not the dump.** `pg_dump` exits 0 having written an
empty file if it was pointed at an empty database, so "it ran" proves nothing.
The script counts the rows in every table **first**, takes the dump, then reads
it back with `pg_restore --list` and checks that every table which had rows is
actually inside it. If `pg_restore` cannot be run, it says the backup is
**unchecked** and exits non-zero rather than letting a skipped check look like a
passed one. A failed `pg_dump` deletes its own half-written file, so there is
never something that looks like a backup and is not.

**The tables it expects are read from the schema**, not typed into the script —
`is(value, PgTable)` over `shared/schema.ts`. A table added later is covered
without anybody remembering, the same reason the subjects live in one list.

Four smaller things it handles, each a real trap:

1. **The pooled address is swapped for the direct one.** Neon's dashboard offers
   the `-pooler` host first and `pg_dump` does not work reliably through a
   connection pooler. It says when it has done this.
2. **`sslmode=require` is added** when missing — the host refuses a plain
   connection and the failure reads like a network problem.
3. **The password never reaches a command line.** It goes to `pg_dump` in
   `PGPASSWORD`, so it is not in the process list, and it is never printed.
4. **It will not write where git could pick it up.** A dump holds every child's
   name, their marks and the parents' password hashes. The default is
   `backups/`, which is in `.gitignore`; a destination inside the repo that is
   **not** ignored is refused.

**It opens its own connection rather than importing `server/db.ts`** — on
purpose. `getDb()` runs `ensureSchema()`, which issues `ALTER TABLE ... ADD
COLUMN IF NOT EXISTS`. A backup must not change the thing it is backing up.

**Two things it deliberately does not cover.** Photos of handwritten work are
files on the server's disk (`server/local_object_storage.ts`), not rows — copy
that folder separately. And the script is only as good as a restore you have
actually tried: restore into a Neon branch once and sign in against it.

## Installable app / Android packaging

The app is a **PWA** (installable web app) and is set up to be wrapped as an
Android app for the Play Store without rewriting anything:

- `client/public/manifest.webmanifest` — app name ("On Point Homework"), colours,
  icons, portrait orientation.
- `client/public/icons/` — launcher icons, generated from `logo.png.jpeg` by
  `script/generate-icons.ts`.
- `client/public/sw.js` — service worker: opens offline, never caches `/api/` or
  `/uploads/`. Bump `CACHE_VERSION` inside it when its rules change.
- `client/src/lib/pwa.ts` — registers the service worker **in production only**.
- `server/well_known.ts` — serves `/.well-known/assetlinks.json` from the
  `ANDROID_PACKAGE_NAME` / `ANDROID_CERT_FINGERPRINTS` env vars.

Full walkthrough: **`docs/ANDROID_PACKAGING.md`**.

## Running the app

- Start dev server: `npm run dev` — runs on **http://localhost:5000**, no setup
  needed (uses the local SQLite database). It **watches and reloads** on a
  change to any server or shared file.

  It did not always. Without watching, a route added to `server/routes.ts` did
  not exist until somebody restarted by hand — and the symptom is misleading: a
  brand-new endpoint answers **200 with the React page** (the catch-all), which
  reads like the route is registered but broken. That cost time three separate
  times before it was fixed. If a check suite reports a field as `undefined` or
  an endpoint as missing, confirm the server is running the code you just wrote
  before debugging the code.

  `data/`, `uploads/` and `dist/` are excluded from the watch: the SQLite
  database lives in `data/`, and watching it would restart the server on every
  write. A restart also empties the in-memory session store, so everyone signed
  in is logged out — expected in development, and the reason
  `handleExpiredLogin()` exists (see the parent section).
- The `dev`/`start` scripts use `cross-env`, so they work on Windows, macOS, and Linux.
- Environment variables can go in a `.env` file (see `.env.example`). None are
  required for local development.

## Switching to PostgreSQL later

1. Put `DATABASE_URL=postgres://...` in a `.env` file.
2. Run `npm run db:push` once to create the tables.
3. Start the app as usual — it will use PostgreSQL automatically.

## Environment / portability notes

This app was originally built on Replit, but the Replit-specific parts have been
replaced with standard equivalents that run anywhere:

- **File uploads** are saved to a local `uploads/` folder
  (`server/local_object_storage.ts`). No cloud account needed.
- **Database** defaults to local SQLite; PostgreSQL is opt-in via `DATABASE_URL`.
- **`SESSION_SECRET`** is required only in production (`NODE_ENV=production`).
- The build (`vite.config.ts`) no longer uses any `@replit/*` plugins.
- The `.replit` file remains in the repo but is ignored outside Replit; the
  standard equivalents are the npm scripts and the `.env` file.
