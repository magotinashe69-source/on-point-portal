// Database connection.
//
// This project supports two databases:
//   * PostgreSQL — used automatically when a DATABASE_URL is set.
//   * SQLite     — used by default, stored in a local file (data/local.db).
//                  This needs zero setup, so the app just runs on any PC.
//
// To switch to PostgreSQL later, set the DATABASE_URL environment variable
// (for example in a .env file) and run `npm run db:push` once to create the
// tables. No code changes needed.

import "dotenv/config"; // load variables from a .env file if one exists
import path from "path";
import fs from "fs";

import { drizzle as drizzlePg, type NodePgDatabase } from "drizzle-orm/node-postgres";
import pg from "pg";
import { drizzle as drizzleSqlite } from "drizzle-orm/libsql";
import { createClient } from "@libsql/client";

import * as pgSchema from "@shared/schema";
import * as sqliteSchema from "@shared/schema.sqlite";
import { RETIRED_COLUMNS } from "./retired-columns";

// True when a PostgreSQL connection string is provided.
export const usePostgres = !!process.env.DATABASE_URL;

// PostgreSQL "create if missing" for the stand-alone gamification tables. This
// mirrors the matching SQLite DDL and is only a safety net around `db:push`.
// It must stay in sync with the pgTable definitions in shared/schema.ts.
const PG_GAMIFICATION_DDL = `
CREATE TABLE IF NOT EXISTS student_rewards (
  id SERIAL PRIMARY KEY,
  student_id INTEGER NOT NULL,
  reward_type TEXT NOT NULL,
  reward_name TEXT NOT NULL,
  assignment_id INTEGER,
  earned_at TIMESTAMP NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS student_xp (
  id SERIAL PRIMARY KEY,
  student_id INTEGER NOT NULL,
  total_xp INTEGER NOT NULL DEFAULT 0,
  level INTEGER NOT NULL DEFAULT 0,
  daily_xp INTEGER NOT NULL DEFAULT 0,
  daily_date TEXT NOT NULL DEFAULT '',
  updated_at TIMESTAMP NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS student_streaks (
  id SERIAL PRIMARY KEY,
  student_id INTEGER NOT NULL,
  current_streak INTEGER NOT NULL DEFAULT 0,
  longest_streak INTEGER NOT NULL DEFAULT 0,
  last_active_date TEXT NOT NULL DEFAULT '',
  freezes INTEGER NOT NULL DEFAULT 0,
  reached_milestones TEXT NOT NULL DEFAULT '',
  pending_notice TEXT NOT NULL DEFAULT '',
  updated_at TIMESTAMP NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS penalty_best (
  id SERIAL PRIMARY KEY,
  student_id INTEGER NOT NULL,
  subject TEXT NOT NULL,
  best_score INTEGER NOT NULL DEFAULT 0,
  games_played INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMP NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS game_plays (
  id SERIAL PRIMARY KEY,
  student_id INTEGER NOT NULL,
  day TEXT NOT NULL,
  game TEXT NOT NULL,
  used INTEGER NOT NULL DEFAULT 0,
  active_refs JSONB NOT NULL DEFAULT '[]'::jsonb,
  active_answers JSONB NOT NULL DEFAULT '[]'::jsonb,
  active_subject TEXT,
  updated_at TIMESTAMP NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS blaster_best (
  id SERIAL PRIMARY KEY,
  student_id INTEGER NOT NULL,
  best_score INTEGER NOT NULL DEFAULT 0,
  best_out_of INTEGER NOT NULL DEFAULT 0,
  games_played INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMP NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS question_bank (
  id SERIAL PRIMARY KEY,
  question_text TEXT NOT NULL,
  type TEXT NOT NULL,
  max_score INTEGER NOT NULL DEFAULT 1,
  options JSONB,
  correct_option INTEGER,
  correct_bool BOOLEAN,
  correct_number DOUBLE PRECISION,
  tolerance DOUBLE PRECISION,
  accepted_answers JSONB,
  explanation TEXT,
  subject TEXT NOT NULL,
  topic TEXT NOT NULL,
  form TEXT NOT NULL,
  difficulty TEXT NOT NULL,
  created_by_id INTEGER NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT now()
);
-- Looked up by what a question is ABOUT, so the tags carry an index. Without
-- it every filtered fetch is a full scan of the whole library.
CREATE INDEX IF NOT EXISTS question_bank_tags ON question_bank (subject, form, topic, difficulty);
CREATE TABLE IF NOT EXISTS certificates (
  id SERIAL PRIMARY KEY,
  student_id INTEGER NOT NULL,
  kind TEXT NOT NULL,
  cert_key TEXT NOT NULL,
  title TEXT NOT NULL,
  detail TEXT NOT NULL,
  earned_at TIMESTAMP NOT NULL,
  issued_by_id INTEGER
);
-- One certificate per achievement per child, enforced by the database so two
-- simultaneous reads cannot both insert the same award.
CREATE UNIQUE INDEX IF NOT EXISTS certificates_one_per_achievement
  ON certificates (student_id, cert_key);
CREATE TABLE IF NOT EXISTS report_settings (
  id SERIAL PRIMARY KEY,
  settings_key TEXT NOT NULL UNIQUE,
  boundaries JSONB NOT NULL,
  updated_at TIMESTAMP NOT NULL DEFAULT now(),
  updated_by_id INTEGER
);
CREATE TABLE IF NOT EXISTS report_comments (
  id SERIAL PRIMARY KEY,
  student_id INTEGER NOT NULL,
  term_key TEXT NOT NULL,
  comment TEXT NOT NULL,
  updated_at TIMESTAMP NOT NULL DEFAULT now(),
  updated_by_id INTEGER
);
-- One comment per pupil per term, enforced by the database so two teachers
-- saving at once cannot both insert.
CREATE UNIQUE INDEX IF NOT EXISTS report_comments_one_per_term
  ON report_comments (student_id, term_key);
-- On Point Kids. The device's finish id is UNIQUE, so the same finish arriving
-- twice is stored once.
CREATE TABLE IF NOT EXISTS kids_stars (
  id SERIAL PRIMARY KEY,
  student_id INTEGER NOT NULL,
  set_id TEXT NOT NULL,
  stars INTEGER NOT NULL,
  client_finish_id TEXT NOT NULL UNIQUE,
  earned_at TIMESTAMP NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS kids_stars_by_pupil ON kids_stars (student_id);
-- "Explain this", the AI tutor: one row per explanation asked for, counted for
-- the daily limit. Must match shared/schema.ts.
CREATE TABLE IF NOT EXISTS tutor_explanations (
  id SERIAL PRIMARY KEY,
  kind TEXT NOT NULL DEFAULT 'explain',
  student_id INTEGER NOT NULL,
  cat_day TEXT NOT NULL,
  submission_id INTEGER NOT NULL,
  question_id TEXT NOT NULL,
  answer_key TEXT NOT NULL,
  status TEXT NOT NULL,
  reply TEXT,
  created_at TIMESTAMP NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS tutor_explanations_by_day ON tutor_explanations (cat_day, student_id);
-- On Point Kids: activities a teacher made in the Kids studio. Must match
-- shared/schema.ts.
CREATE TABLE IF NOT EXISTS kids_activities (
  id SERIAL PRIMARY KEY,
  form TEXT NOT NULL,
  subject TEXT NOT NULL,
  language TEXT NOT NULL,
  kind TEXT,
  title TEXT NOT NULL,
  instruction TEXT NOT NULL,
  rounds JSONB NOT NULL,
  created_by_id INTEGER NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT now(),
  updated_at TIMESTAMP NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS kids_activities_by_class ON kids_activities (form);
CREATE TABLE IF NOT EXISTS dream_world (
  id SERIAL PRIMARY KEY,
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
  updated_at TIMESTAMP NOT NULL DEFAULT now()
);
`;

// Postgres "create if missing" for the parents table. Same safety net as the
// gamification tables above: parents is a brand-new stand-alone table, so a
// deploy where `db:push` has not run yet must not leave the parent login
// querying a table that does not exist. Additive and referencing a student id
// only, so CREATE TABLE IF NOT EXISTS does nothing once it is there.
const PG_PARENTS_DDL = `
CREATE TABLE IF NOT EXISTS parents (
  id SERIAL PRIMARY KEY,
  full_name TEXT NOT NULL,
  username TEXT NOT NULL UNIQUE,
  password TEXT NOT NULL,
  student_id INTEGER NOT NULL UNIQUE,
  role TEXT NOT NULL DEFAULT 'parent',
  active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMP NOT NULL DEFAULT now()
);
`;

// Postgres "create if missing" for online lessons. A brand-new stand-alone
// table, so this is the same safety net as the parents table above: `db:push`
// changes nothing on deploy in practice (see CLAUDE.md), and without this the
// Online Lessons page would query a table that does not exist. Additive only,
// so it does nothing once the table is there. Must match shared/schema.ts.
const PG_ONLINE_LESSONS_DDL = `
CREATE TABLE IF NOT EXISTS online_lessons (
  id SERIAL PRIMARY KEY,
  form TEXT NOT NULL,
  subject TEXT NOT NULL,
  lesson_date TEXT NOT NULL,
  start_time TEXT NOT NULL,
  meeting_link TEXT NOT NULL,
  notes_link TEXT,
  status TEXT NOT NULL DEFAULT 'scheduled',
  created_by_id INTEGER NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT now(),
  updated_at TIMESTAMP NOT NULL DEFAULT now(),
  cancelled_at TIMESTAMP
);
CREATE INDEX IF NOT EXISTS online_lessons_by_class ON online_lessons (form, lesson_date);
`;

// Columns added to dream_world after it first shipped. Each dialect's startup
// runs these idempotently so existing tables gain the new columns.
const DREAM_WORLD_ADDED_COLUMNS: { name: string; type: string }[] = [
  { name: "seen_unlocks",   type: "TEXT NOT NULL DEFAULT ''" },
  { name: "town_name",      type: "TEXT NOT NULL DEFAULT ''" },
  { name: "town_named_at",  type: "TEXT NOT NULL DEFAULT ''" },
  { name: "founded_at",     type: "TEXT NOT NULL DEFAULT ''" },
  { name: "award",          type: "TEXT NOT NULL DEFAULT ''" },
  { name: "award_term",     type: "TEXT NOT NULL DEFAULT ''" },
  { name: "grid_size",      type: "INTEGER NOT NULL DEFAULT 8" },
];

// Columns added to penalty_best after it first shipped, handled the same way.
const PENALTY_BEST_ADDED_COLUMNS: { name: string; type: string }[] = [
  // Added when games became variable-length: 8/10 and 5/6 must compare fairly,
  // so we remember how long the game was when a best was set. Existing rows
  // default to 0, which reads as "no record set yet".
  { name: "best_out_of", type: "INTEGER NOT NULL DEFAULT 0" },
];

// Columns added to game_plays after it first shipped, handled the same way.
const GAME_PLAYS_ADDED_COLUMNS: { name: string; type: string }[] = [
  // Added when an unfinished game stopped costing a play. Progress through the
  // game in flight, so a child who walked away is put back into the same game
  // at the round they reached. Existing rows default to '[]', which reads as
  // "no game in flight" — exactly right for a row written before this shipped.
  { name: "active_answers", type: "JSONB NOT NULL DEFAULT '[]'::jsonb" },
];

// Columns added to assignments after it first shipped, handled the same way.
const ASSIGNMENTS_ADDED_COLUMNS: { name: string; type: string }[] = [
  // Draft & Publish. Existing assignments default to "published" (1 / true), so
  // everything already in the database stays visible to students as before.
  { name: "published", type: "BOOLEAN NOT NULL DEFAULT true" },
];

// Columns added to students after it first shipped. qr_code links a pupil to
// the Master Student Database ID on their attendance QR card. No NOT NULL and
// no default: an unlinked pupil is legitimately null, and UNIQUE in both
// engines ignores nulls, so any number of rows can sit unlinked.
const STUDENTS_ADDED_COLUMNS: { name: string; type: string }[] = [
  { name: "qr_code", type: "TEXT" },
  // Card login needs a way to stop a card working. Defaults true so every
  // pupil already on the register keeps working exactly as before.
  { name: "active", type: "BOOLEAN NOT NULL DEFAULT true" },
  // When the pupil last signed in, for the teacher's register. Nullable with
  // no default: every pupil already there reads "never", and no row is touched.
  { name: "last_login_at", type: "TIMESTAMP" },
];

// Columns added to teachers for staff roles. All three are nullable with NO
// default, and that IS the migration: every account that already exists reads
// NULL, which staffRoleOf() and approvalOf() in shared/schema.ts treat as an
// approved administrator — exactly the access it had. A default would be
// written into those rows too (by this ALTER, or by `db:push` on deploy), and
// a default of "teacher" would quietly demote the head teacher.
const TEACHERS_ADDED_COLUMNS: { name: string; type: string }[] = [
  { name: "staff_role", type: "TEXT" },
  { name: "approval_status", type: "TEXT" },
  { name: "assigned_classes", type: "JSONB" },
];

// Columns added to submissions after it first shipped, for offline hand-in.
// Both are nullable on purpose: every submission already in the database was
// handed in with a connection, so it has neither a device id nor an arrival
// time, and that is the correct reading of a null here.
const SUBMISSIONS_ADDED_COLUMNS: { name: string; type: string }[] = [
  { name: "client_submission_id", type: "TEXT" },
  { name: "received_at", type: "TIMESTAMP" },
  // Filled in the first time work is handed in AGAIN. Null for everything else,
  // including every row already here, and null reads as "submitted_at".
  { name: "first_submitted_at", type: "TIMESTAMP" },
];

// Columns added to online_lessons after it first shipped. Nullable: a lesson
// with no notes simply has none. The CREATE TABLE above already has it, for a
// brand-new database; this list is for a database where the table already
// exists (including production).
const ONLINE_LESSONS_ADDED_COLUMNS: { name: string; type: string }[] = [
  { name: "notes_link", type: "TEXT" },
];

// Columns added to kids_activities after it first shipped. `kind` is nullable
// with no default on purpose: an activity saved before counting existed reads
// NULL, and NULL is read as Look and say — so no row has to be rewritten.
const KIDS_ACTIVITIES_ADDED_COLUMNS: { name: string; type: string }[] = [
  { name: "kind", type: "TEXT" },
];

// Columns added to tutor_explanations after it first shipped. `kind` tells an
// Explain this row from a dashboard question; rows from before read "explain",
// which is what they were.
const TUTOR_EXPLANATIONS_ADDED_COLUMNS: { name: string; type: string }[] = [
  { name: "kind", type: "TEXT NOT NULL DEFAULT 'explain'" },
];

// Filled in below depending on which database we use.
let activeDb: unknown;
let pgPoolInstance: pg.Pool | undefined;
let ensureSchemaFn: () => Promise<void>;

if (usePostgres) {
  // ---------- PostgreSQL ----------
  const { Pool } = pg;
  pgPoolInstance = new Pool({ connectionString: process.env.DATABASE_URL });
  activeDb = drizzlePg(pgPoolInstance, { schema: pgSchema });

  // The core tables are created by `npm run db:push` on deploy. As a safety net
  // we also create the stand-alone gamification tables here if they are missing,
  // so a deploy where `db:push` does not pick up a brand-new table can never
  // leave the dashboard reading a table that does not exist. All three are
  // additive and reference a student id only, so `CREATE TABLE IF NOT EXISTS`
  // is completely safe and does nothing when they already exist.
  ensureSchemaFn = async () => {
    await pgPoolInstance!.query(PG_GAMIFICATION_DDL);
    await pgPoolInstance!.query(PG_PARENTS_DDL);
    await pgPoolInstance!.query(PG_ONLINE_LESSONS_DDL);
    // Add columns introduced after a table first shipped (idempotent).
    for (const col of DREAM_WORLD_ADDED_COLUMNS) {
      await pgPoolInstance!.query(`ALTER TABLE dream_world ADD COLUMN IF NOT EXISTS ${col.name} ${col.type}`);
    }
    for (const col of PENALTY_BEST_ADDED_COLUMNS) {
      await pgPoolInstance!.query(`ALTER TABLE penalty_best ADD COLUMN IF NOT EXISTS ${col.name} ${col.type}`);
    }
    for (const col of GAME_PLAYS_ADDED_COLUMNS) {
      await pgPoolInstance!.query(`ALTER TABLE game_plays ADD COLUMN IF NOT EXISTS ${col.name} ${col.type}`);
    }
    for (const col of ASSIGNMENTS_ADDED_COLUMNS) {
      await pgPoolInstance!.query(`ALTER TABLE assignments ADD COLUMN IF NOT EXISTS ${col.name} ${col.type}`);
    }
    for (const col of STUDENTS_ADDED_COLUMNS) {
      await pgPoolInstance!.query(`ALTER TABLE students ADD COLUMN IF NOT EXISTS ${col.name} ${col.type}`);
    }
    for (const col of TEACHERS_ADDED_COLUMNS) {
      await pgPoolInstance!.query(`ALTER TABLE teachers ADD COLUMN IF NOT EXISTS ${col.name} ${col.type}`);
    }
    for (const col of SUBMISSIONS_ADDED_COLUMNS) {
      await pgPoolInstance!.query(`ALTER TABLE submissions ADD COLUMN IF NOT EXISTS ${col.name} ${col.type}`);
    }
    for (const col of ONLINE_LESSONS_ADDED_COLUMNS) {
      await pgPoolInstance!.query(`ALTER TABLE online_lessons ADD COLUMN IF NOT EXISTS ${col.name} ${col.type}`);
    }
    for (const col of KIDS_ACTIVITIES_ADDED_COLUMNS) {
      await pgPoolInstance!.query(`ALTER TABLE kids_activities ADD COLUMN IF NOT EXISTS ${col.name} ${col.type}`);
    }
    for (const col of TUTOR_EXPLANATIONS_ADDED_COLUMNS) {
      await pgPoolInstance!.query(`ALTER TABLE tutor_explanations ADD COLUMN IF NOT EXISTS ${col.name} ${col.type}`);
    }
    // Columns the app no longer uses (see server/retired-columns.ts).
    for (const { table, column } of RETIRED_COLUMNS) {
      await pgPoolInstance!.query(`ALTER TABLE ${table} DROP COLUMN IF EXISTS ${column}`);
    }
    // The unique index is separate: ADD COLUMN cannot carry UNIQUE in Postgres.
    await pgPoolInstance!.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS students_qr_code_key ON students (qr_code)`
    );
    // The index that makes offline work safe to re-send: the same piece of work
    // can arrive twice and the DATABASE refuses the second copy, rather than
    // relying on code that looked first and could be beaten by a second request
    // arriving in between.
    await pgPoolInstance!.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS submissions_client_submission_id_key ON submissions (client_submission_id)`
    );
  };

  console.log("[db] Using PostgreSQL (DATABASE_URL is set)");
} else {
  // ---------- SQLite (default, zero setup) ----------
  const dataDir = path.resolve(process.cwd(), "data");
  if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });

  const dbFile = path.join(dataDir, "local.db");
  const client = createClient({ url: `file:${dbFile}` });
  activeDb = drizzleSqlite(client, { schema: sqliteSchema });

  // Create the tables on first run if the file is new.
  ensureSchemaFn = async () => {
    await client.executeMultiple(sqliteSchema.SQLITE_DDL);
    // Add columns introduced after a table first shipped. SQLite has no
    // "ADD COLUMN IF NOT EXISTS", so ignore the error when it already exists.
    for (const col of DREAM_WORLD_ADDED_COLUMNS) {
      try { await client.execute(`ALTER TABLE dream_world ADD COLUMN ${col.name} ${col.type}`); }
      catch { /* column already present */ }
    }
    for (const col of PENALTY_BEST_ADDED_COLUMNS) {
      try { await client.execute(`ALTER TABLE penalty_best ADD COLUMN ${col.name} ${col.type}`); }
      catch { /* column already present */ }
    }
    for (const col of GAME_PLAYS_ADDED_COLUMNS) {
      // SQLite has no JSONB — the JSON is held as TEXT, as active_refs is.
      const type = col.type.replace("JSONB", "TEXT").replace("::jsonb", "");
      try { await client.execute(`ALTER TABLE game_plays ADD COLUMN ${col.name} ${type}`); }
      catch { /* column already present */ }
    }
    for (const col of ASSIGNMENTS_ADDED_COLUMNS) {
      // SQLite stores booleans as 0/1, so swap the PostgreSQL wording here.
      const type = col.type.replace("BOOLEAN", "INTEGER").replace("true", "1").replace("false", "0");
      try { await client.execute(`ALTER TABLE assignments ADD COLUMN ${col.name} ${type}`); }
      catch { /* column already present */ }
    }
    for (const col of TEACHERS_ADDED_COLUMNS) {
      // SQLite has no JSONB — the list is held as TEXT, as the other JSON columns are.
      const type = col.type.replace("JSONB", "TEXT");
      try { await client.execute(`ALTER TABLE teachers ADD COLUMN ${col.name} ${type}`); }
      catch { /* column already present */ }
    }
    for (const col of STUDENTS_ADDED_COLUMNS) {
      // SQLite stores booleans as 0/1, so swap the PostgreSQL wording.
      const type = col.type.replace("BOOLEAN", "INTEGER").replace("true", "1").replace("false", "0");
      try { await client.execute(`ALTER TABLE students ADD COLUMN ${col.name} ${type}`); }
      catch { /* column already present */ }
    }
    for (const col of SUBMISSIONS_ADDED_COLUMNS) {
      // SQLite keeps timestamps as numbers, as the rest of this file does.
      const type = col.type.replace("TIMESTAMP", "INTEGER");
      try { await client.execute(`ALTER TABLE submissions ADD COLUMN ${col.name} ${type}`); }
      catch { /* column already present */ }
    }
    for (const col of ONLINE_LESSONS_ADDED_COLUMNS) {
      try { await client.execute(`ALTER TABLE online_lessons ADD COLUMN ${col.name} ${col.type}`); }
      catch { /* column already present */ }
    }
    for (const col of KIDS_ACTIVITIES_ADDED_COLUMNS) {
      try { await client.execute(`ALTER TABLE kids_activities ADD COLUMN ${col.name} ${col.type}`); }
      catch { /* column already present */ }
    }
    for (const col of TUTOR_EXPLANATIONS_ADDED_COLUMNS) {
      try { await client.execute(`ALTER TABLE tutor_explanations ADD COLUMN ${col.name} ${col.type}`); }
      catch { /* column already present */ }
    }
    // Columns the app no longer uses (see server/retired-columns.ts). SQLite
    // has no "DROP COLUMN IF EXISTS", so ignore the error when it is gone.
    for (const { table, column } of RETIRED_COLUMNS) {
      try { await client.execute(`ALTER TABLE ${table} DROP COLUMN ${column}`); }
      catch { /* column already gone */ }
    }
    try {
      await client.execute(
        `CREATE UNIQUE INDEX IF NOT EXISTS students_qr_code_key ON students (qr_code)`
      );
    } catch { /* index already present */ }
    // See the PostgreSQL side: this index is what stops offline work being
    // stored twice. It is created here as well as in the DDL because a database
    // that already exists never runs the DDL's CREATE TABLE.
    try {
      await client.execute(
        `CREATE UNIQUE INDEX IF NOT EXISTS submissions_client_submission_id_key ON submissions (client_submission_id)`
      );
    } catch { /* index already present */ }
  };

  console.log(`[db] Using local SQLite database at ${dbFile}`);
}

// Exported for use by the rest of the server.
//
// We type `db` and the tables with the PostgreSQL types so the app keeps full
// type-safety. At runtime they are whichever database was chosen above; the
// Drizzle query methods (select/insert/update/delete) are the same for both.
export const db = activeDb as NodePgDatabase<typeof pgSchema>;

// The PostgreSQL connection pool (used by the session store). Undefined in SQLite mode.
export const pgPool = pgPoolInstance;

// Creates the database tables if needed. Call this once on startup.
export const ensureSchema = ensureSchemaFn;

// Table objects for queries — correct dialect at runtime, PostgreSQL types for editing.
export const {
  teachers,
  students,
  parents,
  assignments,
  submissions,
  marks,
  resources,
  announcements,
  lessons,
  exportLogs,
  studentRewards,
  studentXp,
  studentStreaks,
  dreamWorld,
  penaltyBest,
  gamePlays,
  blasterBest,
  questionBank,
  certificates,
  reportSettings,
  reportComments,
  onlineLessons,
  kidsStars,
  kidsActivities,
  tutorExplanations,
} = (usePostgres ? pgSchema : sqliteSchema) as typeof pgSchema;
