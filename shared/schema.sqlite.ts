// SQLite versions of the database tables.
//
// These mirror the PostgreSQL tables in `schema.ts` exactly (same table names,
// same column names, same shapes). The app uses these automatically when no
// DATABASE_URL is set, so it can run on any computer with zero setup.
//
// The TypeScript types (Teacher, Student, ...) still come from `schema.ts` —
// this file only provides the table objects that database queries run against.

import { sqliteTable, text, integer, real } from "drizzle-orm/sqlite-core";
import type { SlotProgress } from "./game-plays";
import type { KidsActivityRoundJson } from "./schema";

// Small helper: a "created/updated at" timestamp that defaults to "now".
// In SQLite we store timestamps as numbers, and Drizzle converts them
// to/from JavaScript Date objects for us.
const timestamp = (name: string) => integer(name, { mode: "timestamp" });

// --- Teachers ---
export const teachers = sqliteTable("teachers", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  fullName: text("full_name").notNull(),
  email: text("email").notNull().unique(),
  password: text("password").notNull(),
  role: text("role").notNull().default("teacher"),
  staffRole: text("staff_role"),           // NULL = from before staff roles: an administrator
  approvalStatus: text("approval_status"), // NULL = from before approval: approved
  assignedClasses: text("assigned_classes", { mode: "json" }).$type<string[]>(),
  createdAt: timestamp("created_at").notNull().$defaultFn(() => new Date()),
});

// --- Students ---
export const students = sqliteTable("students", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  studentId: text("student_id").notNull().unique(),
  qrCode: text("qr_code").unique(),   // Master Student Database ID, e.g. G3-001
  fullName: text("full_name").notNull(),
  gender: text("gender").notNull(),
  form: text("form").notNull(),
  password: text("password"), // set by the student on first login
  role: text("role").notNull().default("student"),
  active: integer("active", { mode: "boolean" }).notNull().default(true),
  lastLoginAt: timestamp("last_login_at"), // when they last signed in; null = never
  createdAt: timestamp("created_at").notNull().$defaultFn(() => new Date()),
});

// --- Parents ---
// A login that can see exactly one child. `student_id` is UNIQUE, which is what
// keeps it to one parent account per child.
export const parents = sqliteTable("parents", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  fullName: text("full_name").notNull(),
  username: text("username").notNull().unique(),
  password: text("password").notNull(),
  studentId: integer("student_id").notNull().unique().references(() => students.id),
  role: text("role").notNull().default("parent"),
  active: integer("active", { mode: "boolean" }).notNull().default(true),
  createdAt: timestamp("created_at").notNull().$defaultFn(() => new Date()),
});

// --- Assignments ---
export const assignments = sqliteTable("assignments", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  subject: text("subject").notNull(),
  topic: text("topic"),
  form: text("form").notNull(),
  title: text("title").notNull(),
  instructions: text("instructions").notNull(),
  questions: text("questions", { mode: "json" }).$type<Array<{
    id: string;
    questionText: string;
    maxScore: number;
    imageUrls?: string[];
    // --- Auto-marking (all optional) --- mirrors shared/schema.ts.
    // Missing/"written" = marked by hand; other types are marked in code.
    type?: "written" | "multiple_choice" | "true_false" | "numeric" | "short_text";
    options?: string[];         // multiple_choice: the choices shown to students
    correctOption?: number;     // multiple_choice: index (0-based) of the correct choice
    correctBool?: boolean;      // true_false: the correct answer
    correctNumber?: number;     // numeric: the correct value
    tolerance?: number;         // numeric: how far off is still accepted (e.g. 0.05)
    acceptedAnswers?: string[]; // short_text: any of these count as correct
    explanation?: string;       // one-line note shown to students in their feedback
    // written: what a good answer looks like, in the teacher's own words.
    // Nothing marks against it — a written question is still marked by hand —
    // but it is what a parent is shown next to their child's answer instead of
    // a blank where the correct answer would be. Optional: a question saved
    // before this existed simply has none, and the parent view says so.
    modelAnswer?: string;
  }>>().notNull(),
  attachments: text("attachments", { mode: "json" }).$type<Array<{
    name: string;
    url: string;
    type: string;
  }>>().$defaultFn(() => []),
  dueDate: text("due_date").notNull(),
  totalMarks: integer("total_marks").notNull(),
  targetStudentIds: text("target_student_ids", { mode: "json" }).$type<number[]>().$defaultFn(() => []),
  extendedDeadlines: text("extended_deadlines", { mode: "json" }).$type<Array<{
    studentId: number;
    newDueDate: string;
    reason?: string;
  }>>().$defaultFn(() => []),
  archived: integer("archived", { mode: "boolean" }).notNull().default(false),
  // Draft & Publish — mirrors shared/schema.ts. false = still a draft (hidden
  // from students); true = live. Defaults to true so nothing changes for
  // assignments created the normal way.
  published: integer("published", { mode: "boolean" }).notNull().default(true),
  createdAt: timestamp("created_at").notNull().$defaultFn(() => new Date()),
  createdById: integer("created_by_id").notNull().references(() => teachers.id),
});

// --- Submissions ---
export const submissions = sqliteTable("submissions", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  assignmentId: integer("assignment_id").notNull().references(() => assignments.id),
  studentId: integer("student_id").notNull().references(() => students.id),
  submittedAt: timestamp("submitted_at").notNull().$defaultFn(() => new Date()),
  status: text("status").notNull().default("SUBMITTED"),
  answers: text("answers", { mode: "json" }).$type<Array<{
    questionId: string;
    answerText: string;
    imageUrls?: string[];
  }>>().notNull(),
  lateDays: integer("late_days").notNull().default(0),
  aiAnalysis: text("ai_analysis", { mode: "json" }).$type<{
    overallScore: number;
    flags: string[];
    details: string;
  } | null>(),
  // Offline hand-in — see the PostgreSQL schema for why these two exist.
  clientSubmissionId: text("client_submission_id"),
  receivedAt: timestamp("received_at"),
  // First hand-in, set on a retry — see the PostgreSQL schema.
  firstSubmittedAt: timestamp("first_submitted_at"),
});

// --- Marks ---
export const marks = sqliteTable("marks", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  submissionId: integer("submission_id").notNull().references(() => submissions.id),
  totalScore: integer("total_score").notNull(),
  feedback: text("feedback"),
  markedAt: timestamp("marked_at").notNull().$defaultFn(() => new Date()),
  markedById: integer("marked_by_id").notNull().references(() => teachers.id),
  questionMarks: text("question_marks", { mode: "json" }).$type<Array<{
    questionId: string;
    score: number;
    maxScore: number;
    feedback?: string;
    teacherAdjusted?: boolean;
  }>>().notNull(),
});

// --- Resources (textbooks, links, lesson plans) ---
export const resources = sqliteTable("resources", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  title: text("title").notNull(),
  description: text("description"),
  type: text("type").notNull(),
  url: text("url"),
  fileUrl: text("file_url"),
  subject: text("subject"),
  form: text("form"),
  isTeacherOnly: integer("is_teacher_only", { mode: "boolean" }).default(false),
  createdAt: timestamp("created_at").notNull().$defaultFn(() => new Date()),
  createdById: integer("created_by_id").notNull().references(() => teachers.id),
});

// --- Announcements ---
export const announcements = sqliteTable("announcements", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  title: text("title").notNull(),
  content: text("content").notNull(),
  form: text("form"),
  priority: text("priority").default("normal"),
  createdAt: timestamp("created_at").notNull().$defaultFn(() => new Date()),
  expiresAt: timestamp("expires_at"),
  createdById: integer("created_by_id").notNull().references(() => teachers.id),
});

// --- Lessons (video and audio) ---
export const lessons = sqliteTable("lessons", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  title: text("title").notNull(),
  description: text("description"),
  subject: text("subject").notNull(),
  form: text("form").notNull(),
  type: text("type").notNull(),
  fileUrl: text("file_url").notNull(),
  duration: text("duration"),
  createdAt: timestamp("created_at").notNull().$defaultFn(() => new Date()),
  createdById: integer("created_by_id").notNull().references(() => teachers.id),
});

// --- Online lessons (live Zoom / Google Meet; never deleted, only cancelled) ---
export const onlineLessons = sqliteTable("online_lessons", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  form: text("form").notNull(),
  subject: text("subject").notNull(),
  lessonDate: text("lesson_date").notNull(),
  startTime: text("start_time").notNull(),
  meetingLink: text("meeting_link").notNull(),
  notesLink: text("notes_link"),
  status: text("status").notNull().default("scheduled"),
  createdById: integer("created_by_id").notNull(),
  createdAt: timestamp("created_at").notNull().$defaultFn(() => new Date()),
  updatedAt: timestamp("updated_at").notNull().$defaultFn(() => new Date()),
  cancelledAt: timestamp("cancelled_at"),
});

// --- Export logs (teacher CSV export history) ---
export const exportLogs = sqliteTable("export_logs", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  exportedAt: timestamp("exported_at").notNull().$defaultFn(() => new Date()),
  teacherEmail: text("teacher_email").notNull(),
  filterType: text("filter_type").notNull(),
  filterValue: text("filter_value").notNull().default(""),
  recordCount: integer("record_count").notNull(),
});

// --- Student Rewards (gamification: Treasure Hunt collectibles etc.) ---
// Stands alone: only points at a student, does not touch any existing table.
export const studentRewards = sqliteTable("student_rewards", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  studentId: integer("student_id").notNull().references(() => students.id),
  rewardType: text("reward_type").notNull(), // e.g. "collectible"
  rewardName: text("reward_name").notNull(), // e.g. "Golden Compass"
  assignmentId: integer("assignment_id"),     // which assignment earned it (plain id, optional)
  earnedAt: timestamp("earned_at").notNull().$defaultFn(() => new Date()),
});

// --- Student XP + levels (gamification) ---
// One row per student: lifetime XP, current level, and a small daily counter.
// References a student id only; does not touch any existing table.
export const studentXp = sqliteTable("student_xp", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  studentId: integer("student_id").notNull().references(() => students.id),
  totalXp: integer("total_xp").notNull().default(0),
  level: integer("level").notNull().default(0),
  dailyXp: integer("daily_xp").notNull().default(0),
  dailyDate: text("daily_date").notNull().default(""),
  updatedAt: timestamp("updated_at").notNull().$defaultFn(() => new Date()),
});

// --- Student daily streaks (gamification) ---
// One row per student: current/longest streak, freezes held, and small
// bookkeeping fields. References a student id only; touches no existing table.
export const studentStreaks = sqliteTable("student_streaks", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  studentId: integer("student_id").notNull().references(() => students.id),
  currentStreak: integer("current_streak").notNull().default(0),
  longestStreak: integer("longest_streak").notNull().default(0),
  lastActiveDate: text("last_active_date").notNull().default(""),
  freezes: integer("freezes").notNull().default(0),
  reachedMilestones: text("reached_milestones").notNull().default(""),
  pendingNotice: text("pending_notice").notNull().default(""),
  updatedAt: timestamp("updated_at").notNull().$defaultFn(() => new Date()),
});

// --- Dream World (gamification: town-building reward game, primary only) ---
// One row per student: their resource wallet plus a JSON town layout.
export const dreamWorld = sqliteTable("dream_world", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  studentId: integer("student_id").notNull().references(() => students.id),
  coins: integer("coins").notNull().default(0),
  bricks: integer("bricks").notNull().default(0),
  wood: integer("wood").notNull().default(0),
  gems: integer("gems").notNull().default(0),
  layout: text("layout").notNull().default("[]"),
  seenUnlocks: text("seen_unlocks").notNull().default(""),
  townName: text("town_name").notNull().default(""),
  townNamedAt: text("town_named_at").notNull().default(""),
  foundedAt: text("founded_at").notNull().default(""),
  award: text("award").notNull().default(""),
  awardTerm: text("award_term").notNull().default(""),
  gridSize: integer("grid_size").notNull().default(8),
  updatedAt: timestamp("updated_at").notNull().$defaultFn(() => new Date()),
});

// --- Penalty Shootout best scores (gamification, primary only) ---
// One row per student PER SUBJECT: their best score out of 10 and how many
// games they have played. Stands on its own, referencing a student id only.
export const penaltyBest = sqliteTable("penalty_best", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  studentId: integer("student_id").notNull().references(() => students.id),
  subject: text("subject").notNull(),
  bestScore: integer("best_score").notNull().default(0),
  bestOutOf: integer("best_out_of").notNull().default(0), // how long the game was when the best was set
  gamesPlayed: integer("games_played").notNull().default(0),
  updatedAt: timestamp("updated_at").notNull().$defaultFn(() => new Date()),
});

// Plays earned by doing homework — mirrors shared/schema.ts, see the comment
// there. Only what has been USED is stored; what was earned is counted from
// today's handed-in assignments, which is what makes the daily reset free.
export const gamePlays = sqliteTable("game_plays", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  studentId: integer("student_id").notNull().references(() => students.id),
  day: text("day").notNull(),   // YYYY-MM-DD in CAT
  game: text("game").notNull(), // "penalty" | "blaster"
  used: integer("used").notNull().default(0),
  activeRefs: text("active_refs", { mode: "json" }).$type<string[]>().$defaultFn(() => []),
  // Progress through that game, one entry per question above. Lets a child who
  // walked away resume the SAME game rather than lose the play.
  activeAnswers: text("active_answers", { mode: "json" }).$type<SlotProgress>().$defaultFn(() => []),
  activeSubject: text("active_subject"),
  updatedAt: timestamp("updated_at").notNull().$defaultFn(() => new Date()),
});

// Target Blaster's personal best. One row per child: a blast mixes every
// subject, so there is a single record to chase.
export const blasterBest = sqliteTable("blaster_best", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  studentId: integer("student_id").notNull().references(() => students.id),
  bestScore: integer("best_score").notNull().default(0),
  bestOutOf: integer("best_out_of").notNull().default(0),
  gamesPlayed: integer("games_played").notNull().default(0),
  updatedAt: timestamp("updated_at").notNull().$defaultFn(() => new Date()),
});

// The Question Bank — a library of reusable questions. A new table beside the
// assignments, not a change to them. See shared/question-bank.ts.
export const questionBank = sqliteTable("question_bank", {
  id: integer("id").primaryKey({ autoIncrement: true }),

  questionText: text("question_text").notNull(),
  type: text("type").notNull(),
  maxScore: integer("max_score").notNull().default(1),

  // The answer key, named exactly as the fields inside an assignment's
  // question so one can be copied into the other with no renaming.
  options: text("options", { mode: "json" }).$type<string[]>(),
  correctOption: integer("correct_option"),
  // SQLite has one numeric type; real() keeps decimals, which a numeric answer
  // and its tolerance both need.
  correctBool: integer("correct_bool", { mode: "boolean" }),
  correctNumber: real("correct_number"),
  tolerance: real("tolerance"),
  acceptedAnswers: text("accepted_answers", { mode: "json" }).$type<string[]>(),
  explanation: text("explanation"),

  // Tags — what the question is about.
  subject: text("subject").notNull(),
  topic: text("topic").notNull(),
  form: text("form").notNull(),
  difficulty: text("difficulty").notNull(),

  createdById: integer("created_by_id").notNull(),
  createdAt: timestamp("created_at").notNull().$defaultFn(() => new Date()),
});

// Certificates & Awards. See shared/certificates.ts for the rules.
export const certificates = sqliteTable("certificates", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  studentId: integer("student_id").notNull().references(() => students.id),
  kind: text("kind").notNull(),
  certKey: text("cert_key").notNull(),
  title: text("title").notNull(),
  detail: text("detail").notNull(),
  earnedAt: timestamp("earned_at").notNull(),
  issuedById: integer("issued_by_id"),
});

// Report cards. See shared/report-card.ts for the rules.
export const reportSettings = sqliteTable("report_settings", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  settingsKey: text("settings_key").notNull().unique(),
  boundaries: text("boundaries", { mode: "json" }).$type<Array<{ grade: string; min: number }>>().notNull(),
  updatedAt: timestamp("updated_at").notNull().$defaultFn(() => new Date()),
  updatedById: integer("updated_by_id"),
});

// On Point Kids stars. See the PostgreSQL version in schema.ts.
export const kidsStars = sqliteTable("kids_stars", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  studentId: integer("student_id").notNull().references(() => students.id),
  setId: text("set_id").notNull(),
  stars: integer("stars").notNull(),
  clientFinishId: text("client_finish_id").notNull().unique(),
  earnedAt: timestamp("earned_at").notNull().$defaultFn(() => new Date()),
});

// The AI tutor's explanations. See the PostgreSQL version in schema.ts.
export const tutorExplanations = sqliteTable("tutor_explanations", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  kind: text("kind").notNull().default("explain"),
  studentId: integer("student_id").notNull().references(() => students.id),
  catDay: text("cat_day").notNull(),
  submissionId: integer("submission_id").notNull(),
  questionId: text("question_id").notNull(),
  answerKey: text("answer_key").notNull(),
  status: text("status").notNull(),
  reply: text("reply"),
  createdAt: timestamp("created_at").notNull().$defaultFn(() => new Date()),
});

// Activities a teacher made in the Kids studio. See the PostgreSQL version in schema.ts.
export const kidsActivities = sqliteTable("kids_activities", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  form: text("form").notNull(),
  subject: text("subject").notNull(),
  language: text("language").notNull(),
  kind: text("kind"),
  title: text("title").notNull(),
  instruction: text("instruction").notNull(),
  rounds: text("rounds", { mode: "json" }).$type<KidsActivityRoundJson[]>().notNull(),
  createdById: integer("created_by_id").notNull(),
  createdAt: timestamp("created_at").notNull().$defaultFn(() => new Date()),
  updatedAt: timestamp("updated_at").notNull().$defaultFn(() => new Date()),
});

export const reportComments = sqliteTable("report_comments", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  studentId: integer("student_id").notNull().references(() => students.id),
  termKey: text("term_key").notNull(),
  comment: text("comment").notNull(),
  updatedAt: timestamp("updated_at").notNull().$defaultFn(() => new Date()),
  updatedById: integer("updated_by_id"),
});

// Plain SQL that creates every table above if it does not exist yet.
// We run this once on startup so a fresh SQLite database is ready to use
// with no manual migration step.
export const SQLITE_DDL = `
CREATE TABLE IF NOT EXISTS teachers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  full_name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'teacher',
  staff_role TEXT,
  approval_status TEXT,
  assigned_classes TEXT,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS students (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  student_id TEXT NOT NULL UNIQUE,
  qr_code TEXT UNIQUE,
  full_name TEXT NOT NULL,
  gender TEXT NOT NULL,
  form TEXT NOT NULL,
  password TEXT,
  role TEXT NOT NULL DEFAULT 'student',
  active INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS parents (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  full_name TEXT NOT NULL,
  username TEXT NOT NULL UNIQUE,
  password TEXT NOT NULL,
  student_id INTEGER NOT NULL UNIQUE,
  role TEXT NOT NULL DEFAULT 'parent',
  active INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS assignments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  subject TEXT NOT NULL,
  topic TEXT,
  form TEXT NOT NULL,
  title TEXT NOT NULL,
  instructions TEXT NOT NULL,
  questions TEXT NOT NULL,
  attachments TEXT,
  due_date TEXT NOT NULL,
  total_marks INTEGER NOT NULL,
  target_student_ids TEXT,
  extended_deadlines TEXT,
  archived INTEGER NOT NULL DEFAULT 0,
  published INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  created_by_id INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS submissions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  assignment_id INTEGER NOT NULL,
  student_id INTEGER NOT NULL,
  submitted_at INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'SUBMITTED',
  answers TEXT NOT NULL,
  late_days INTEGER NOT NULL DEFAULT 0,
  ai_analysis TEXT,
  client_submission_id TEXT,
  received_at INTEGER,
  first_submitted_at INTEGER
);

-- NOTE: the unique index on client_submission_id is NOT here. It is created in
-- server/db.ts, AFTER the ALTER TABLE that adds the column. On a database that
-- already exists, "CREATE TABLE IF NOT EXISTS" does nothing, so the column is
-- not there yet when this file runs — and an index on a column that does not
-- exist fails the whole batch, taking the rest of the schema with it.

CREATE TABLE IF NOT EXISTS marks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  submission_id INTEGER NOT NULL,
  total_score INTEGER NOT NULL,
  feedback TEXT,
  marked_at INTEGER NOT NULL,
  marked_by_id INTEGER NOT NULL,
  question_marks TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS resources (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  description TEXT,
  type TEXT NOT NULL,
  url TEXT,
  file_url TEXT,
  subject TEXT,
  form TEXT,
  is_teacher_only INTEGER DEFAULT 0,
  created_at INTEGER NOT NULL,
  created_by_id INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS announcements (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  content TEXT NOT NULL,
  form TEXT,
  priority TEXT DEFAULT 'normal',
  created_at INTEGER NOT NULL,
  expires_at INTEGER,
  created_by_id INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS lessons (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  description TEXT,
  subject TEXT NOT NULL,
  form TEXT NOT NULL,
  type TEXT NOT NULL,
  file_url TEXT NOT NULL,
  duration TEXT,
  created_at INTEGER NOT NULL,
  created_by_id INTEGER NOT NULL
);

-- Online lessons. Never deleted: cancelling sets status to 'cancelled'.
CREATE TABLE IF NOT EXISTS online_lessons (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  form TEXT NOT NULL,
  subject TEXT NOT NULL,
  lesson_date TEXT NOT NULL,
  start_time TEXT NOT NULL,
  meeting_link TEXT NOT NULL,
  notes_link TEXT,
  status TEXT NOT NULL DEFAULT 'scheduled',
  created_by_id INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  cancelled_at INTEGER
);
-- A teacher's page lists lessons by class, so the class carries an index.
CREATE INDEX IF NOT EXISTS online_lessons_by_class ON online_lessons (form, lesson_date);

CREATE TABLE IF NOT EXISTS export_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  exported_at INTEGER NOT NULL,
  teacher_email TEXT NOT NULL,
  filter_type TEXT NOT NULL,
  filter_value TEXT NOT NULL DEFAULT '',
  record_count INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS student_rewards (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  student_id INTEGER NOT NULL,
  reward_type TEXT NOT NULL,
  reward_name TEXT NOT NULL,
  assignment_id INTEGER,
  earned_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS student_xp (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  student_id INTEGER NOT NULL,
  total_xp INTEGER NOT NULL DEFAULT 0,
  level INTEGER NOT NULL DEFAULT 0,
  daily_xp INTEGER NOT NULL DEFAULT 0,
  daily_date TEXT NOT NULL DEFAULT '',
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS student_streaks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  student_id INTEGER NOT NULL,
  current_streak INTEGER NOT NULL DEFAULT 0,
  longest_streak INTEGER NOT NULL DEFAULT 0,
  last_active_date TEXT NOT NULL DEFAULT '',
  freezes INTEGER NOT NULL DEFAULT 0,
  reached_milestones TEXT NOT NULL DEFAULT '',
  pending_notice TEXT NOT NULL DEFAULT '',
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS dream_world (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  student_id INTEGER NOT NULL,
  coins INTEGER NOT NULL DEFAULT 0,
  bricks INTEGER NOT NULL DEFAULT 0,
  wood INTEGER NOT NULL DEFAULT 0,
  gems INTEGER NOT NULL DEFAULT 0,
  layout TEXT NOT NULL DEFAULT '[]',
  seen_unlocks TEXT NOT NULL DEFAULT '',
  town_name TEXT NOT NULL DEFAULT '',
  town_named_at TEXT NOT NULL DEFAULT '',
  founded_at TEXT NOT NULL DEFAULT '',
  award TEXT NOT NULL DEFAULT '',
  award_term TEXT NOT NULL DEFAULT '',
  grid_size INTEGER NOT NULL DEFAULT 8,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS penalty_best (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  student_id INTEGER NOT NULL,
  subject TEXT NOT NULL,
  best_score INTEGER NOT NULL DEFAULT 0,
  best_out_of INTEGER NOT NULL DEFAULT 0,
  games_played INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS game_plays (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  student_id INTEGER NOT NULL,
  day TEXT NOT NULL,
  game TEXT NOT NULL,
  used INTEGER NOT NULL DEFAULT 0,
  active_refs TEXT NOT NULL DEFAULT '[]',
  active_answers TEXT NOT NULL DEFAULT '[]',
  active_subject TEXT,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS blaster_best (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  student_id INTEGER NOT NULL,
  best_score INTEGER NOT NULL DEFAULT 0,
  best_out_of INTEGER NOT NULL DEFAULT 0,
  games_played INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS question_bank (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  question_text TEXT NOT NULL,
  type TEXT NOT NULL,
  max_score INTEGER NOT NULL DEFAULT 1,
  options TEXT,
  correct_option INTEGER,
  correct_bool INTEGER,
  correct_number REAL,
  tolerance REAL,
  accepted_answers TEXT,
  explanation TEXT,
  subject TEXT NOT NULL,
  topic TEXT NOT NULL,
  form TEXT NOT NULL,
  difficulty TEXT NOT NULL,
  created_by_id INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
-- Looked up by what a question is ABOUT, so the tags carry an index. Without
-- it every filtered fetch is a full scan of the whole library.
CREATE INDEX IF NOT EXISTS question_bank_tags ON question_bank (subject, form, topic, difficulty);
CREATE TABLE IF NOT EXISTS certificates (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  student_id INTEGER NOT NULL,
  kind TEXT NOT NULL,
  cert_key TEXT NOT NULL,
  title TEXT NOT NULL,
  detail TEXT NOT NULL,
  earned_at INTEGER NOT NULL,
  issued_by_id INTEGER
);
-- One certificate per achievement per child. The uniqueness is enforced by the
-- database, not only by the code that checks first: two requests arriving
-- together would otherwise both look, both find nothing, and both insert.
CREATE UNIQUE INDEX IF NOT EXISTS certificates_one_per_achievement
  ON certificates (student_id, cert_key);
CREATE TABLE IF NOT EXISTS report_settings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  settings_key TEXT NOT NULL UNIQUE,
  boundaries TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  updated_by_id INTEGER
);
CREATE TABLE IF NOT EXISTS report_comments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  student_id INTEGER NOT NULL,
  term_key TEXT NOT NULL,
  comment TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  updated_by_id INTEGER
);
-- One comment per pupil per term. Enforced by the database, not only by the
-- code that looks first: two teachers saving at once would otherwise both find
-- nothing and both insert, and the card would show whichever won.
CREATE UNIQUE INDEX IF NOT EXISTS report_comments_one_per_term
  ON report_comments (student_id, term_key);
CREATE TABLE IF NOT EXISTS kids_stars (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  student_id INTEGER NOT NULL,
  set_id TEXT NOT NULL,
  stars INTEGER NOT NULL,
  client_finish_id TEXT NOT NULL UNIQUE,
  earned_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS kids_stars_by_pupil ON kids_stars (student_id);
CREATE TABLE IF NOT EXISTS tutor_explanations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL DEFAULT 'explain',
  student_id INTEGER NOT NULL,
  cat_day TEXT NOT NULL,
  submission_id INTEGER NOT NULL,
  question_id TEXT NOT NULL,
  answer_key TEXT NOT NULL,
  status TEXT NOT NULL,
  reply TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS tutor_explanations_by_day ON tutor_explanations (cat_day, student_id);
CREATE TABLE IF NOT EXISTS kids_activities (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  form TEXT NOT NULL,
  subject TEXT NOT NULL,
  language TEXT NOT NULL,
  kind TEXT,
  title TEXT NOT NULL,
  instruction TEXT NOT NULL,
  rounds TEXT NOT NULL,
  created_by_id INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS kids_activities_by_class ON kids_activities (form);
`;
