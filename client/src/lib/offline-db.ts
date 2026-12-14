/**
 * The little store on the child's own phone.
 *
 * IndexedDB rather than localStorage for two reasons that matter on a cheap
 * Android: it holds much more (a paper with twenty questions is not small), and
 * it does not freeze the screen while it reads and writes.
 *
 * Written by hand rather than with a library — it is about ninety lines, and a
 * database wrapper is a lot of download for a phone on a slow connection.
 *
 * TWO things live here and nothing else:
 *
 *   papers  — the questions of an assignment, saved while online so they can be
 *             opened with no signal. These are the SAME questions the server
 *             sends any pupil, with the answer key already stripped out by
 *             assignmentForStudent() — so nothing secret is being written to a
 *             shared family phone. Beside the questions sit the child's own
 *             answers so far, and the id the hand-in will carry.
 *   outbox  — work answered offline, waiting to reach the school.
 *
 * What must NEVER live here is a MARK. A saved score would be shown to a child
 * long after their teacher had changed it, and a wrong mark on a screen is
 * worse than no mark at all. Results are always fetched live.
 */

import { newClientId, type OfflineAnswer, type OutboxItem } from "@shared/offline";

const DB_NAME = "onpoint-offline";
const DB_VERSION = 1;
const PAPERS = "papers";
const OUTBOX = "outbox";

/** A downloaded assignment, ready to be answered with no connection. */
export interface SavedPaper {
  /** studentId:assignmentId — see below for why the child is part of the key. */
  key: string;
  studentId: number;
  assignmentId: number;
  /** The assignment exactly as the server sent it, answer key already removed. */
  assignment: unknown;
  savedAt: string;
  /** What the child has written so far. Missing until they write something. */
  draft?: OfflineAnswer[];
  /** When those answers were written, to tell them from a last-moment copy. */
  draftAt?: number;
  /**
   * The id this paper's hand-in will carry. Kept here, not in the page's
   * memory, so closing the app half way through a send cannot give the same
   * work a second id.
   */
  clientId?: string;
}

/**
 * A phone is often shared between brothers and sisters, so a paper is saved
 * under the child who downloaded it. Without this, a Stage 4 sister could open
 * her Stage 6 brother's downloaded paper offline and be shown homework that is
 * not hers.
 */
export function paperKey(studentId: number, assignmentId: number): string {
  return `${studentId}:${assignmentId}`;
}

// --- Opening the store, which can get stuck ---
//
// The first time a phone uses this, the store has to be made. If the child
// leaves the page in that instant, Chrome may keep the old page frozen (so that
// Back is quick) with its request half done, and every later page then waits
// behind it. It does not clear by itself, and reloading does not help. Two
// things put that right:
//
//   1. Each page listens on a channel while it is opening the store, and a page
//      that is kept waiting sends a message on it. Chrome throws away a frozen
//      page that is sent a message, and the wait ends.
//   2. If it still has not opened after a few seconds we stop waiting. Handing
//      in writes the work down first, so waiting for ever would mean a child
//      could not hand in at all, even with a good connection.

const OPENING_CHANNEL = "onpoint-offline-opening";
const NUDGE_EVERY_MS = 250;
const GIVE_UP_AFTER_MS = 5000;

let openPromise: Promise<IDBDatabase> | null = null;

/** Ask any frozen page to let go of the store. Hands back the way to stop. */
function nudgeFrozenPages(): () => void {
  if (typeof BroadcastChannel === "undefined") return () => {};
  try {
    const channel = new BroadcastChannel(OPENING_CHANNEL);
    // Listening is what lets THIS page be thrown away, if it is the frozen one.
    channel.onmessage = () => { /* nothing to do when awake */ };
    const timer = setInterval(() => channel.postMessage("waiting"), NUDGE_EVERY_MS);
    return () => { clearInterval(timer); channel.close(); };
  } catch {
    return () => {};
  }
}

function open(): Promise<IDBDatabase> {
  if (openPromise) return openPromise;

  const opening = new Promise<IDBDatabase>((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("This browser cannot save work offline."));
      return;
    }
    const stopNudging = nudgeFrozenPages();
    const giveUp = setTimeout(() => {
      stopNudging();
      reject(new Error("Offline storage did not answer."));
    }, GIVE_UP_AFTER_MS);

    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(PAPERS)) db.createObjectStore(PAPERS, { keyPath: "key" });
      // Keyed by the id the DEVICE made. Storing an item twice under the same
      // id is therefore impossible here as well as on the server.
      if (!db.objectStoreNames.contains(OUTBOX)) db.createObjectStore(OUTBOX, { keyPath: "clientId" });
    };

    request.onsuccess = () => {
      clearTimeout(giveUp);
      stopNudging();
      // If it answers after we gave up, this is simply used from now on.
      openPromise = Promise.resolve(request.result);
      resolve(request.result);
    };
    request.onerror = () => {
      clearTimeout(giveUp);
      stopNudging();
      // Not remembered for ever, or one bad moment (a private window, a full
      // disk) would leave offline mode broken until the app restarts.
      openPromise = null;
      reject(request.error ?? new Error("Could not open offline storage."));
    };
  });

  // After giving up, the refusal IS remembered while the request is still
  // waiting. Asking again would only join the same queue, and make a child
  // handing in wait the five seconds several times over.
  openPromise = opening;
  opening.catch(() => { /* each caller deals with it */ });
  return opening;
}

/** Run one job against a store and hand back its result. */
function run<T>(store: string, mode: IDBTransactionMode, job: (s: IDBObjectStore) => IDBRequest): Promise<T> {
  return open().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const tx = db.transaction(store, mode);
        const request = job(tx.objectStore(store));
        request.onsuccess = () => resolve(request.result as T);
        request.onerror = () => reject(request.error ?? new Error("Offline storage failed."));
      }),
  );
}

// --- Papers ---

/**
 * Change one saved paper, reading and writing it in a single step.
 *
 * One step matters: the questions and the answers share a row, so two separate
 * steps could let a fresh copy of the questions overwrite an answer saved a
 * moment before.
 */
function changePaper(
  studentId: number,
  assignmentId: number,
  change: (current: SavedPaper | undefined) => SavedPaper | undefined,
): Promise<SavedPaper | undefined> {
  return open().then(
    (db) =>
      new Promise((resolve, reject) => {
        const tx = db.transaction(PAPERS, "readwrite");
        const store = tx.objectStore(PAPERS);
        let next: SavedPaper | undefined;
        const reading = store.get(paperKey(studentId, assignmentId));
        reading.onsuccess = () => {
          next = change(reading.result as SavedPaper | undefined);
          if (next) store.put(next);
        };
        // Only "complete" means it is really on the phone.
        tx.oncomplete = () => resolve(next);
        tx.onerror = () => reject(tx.error ?? new Error("Offline storage failed."));
        tx.onabort = () => reject(tx.error ?? new Error("Offline storage failed."));
      }),
  );
}

/** Keep the questions of a paper, leaving any answers already saved alone. */
export function keepPaper(studentId: number, assignmentId: number, assignment: unknown): Promise<SavedPaper | undefined> {
  return changePaper(studentId, assignmentId, (current) => ({
    key: paperKey(studentId, assignmentId),
    studentId,
    assignmentId,
    assignment,
    savedAt: new Date().toISOString(),
    draft: current?.draft,
    draftAt: current?.draftAt,
    clientId: current?.clientId ?? newClientId(),
  }));
}

/**
 * Keep the answers so far. Does nothing when the paper is not on the phone,
 * so a late save cannot bring back a paper the school already has.
 */
export async function keepDraft(studentId: number, assignmentId: number, draft: OfflineAnswer[]): Promise<SavedPaper | undefined> {
  const draftAt = Date.now();
  const paper = await changePaper(studentId, assignmentId, (current) => (current ? { ...current, draft, draftAt } : undefined));
  // Safely in the store now, so an older last-moment copy has done its job.
  const copy = lastMomentCopy(studentId, assignmentId);
  if (copy && copy.at <= draftAt) forgetLastMomentCopy(studentId, assignmentId);
  return paper;
}

// --- The last moment before the app closes ---
//
// IndexedDB needs a moment to finish, and a closing app does not give it one: a
// real test lost the last answers that way. localStorage writes at once, so as
// the app is hidden the answers are also put there, and folded back into the
// paper the next time it is read. Answers only, for one child and one paper.

interface LastMomentCopy { at: number; draft: OfflineAnswer[] }

function lastMomentKey(studentId: number, assignmentId: number): string {
  return `onpoint-last-answers:${paperKey(studentId, assignmentId)}`;
}

export function keepLastMomentCopy(studentId: number, assignmentId: number, draft: OfflineAnswer[]): void {
  try {
    const copy: LastMomentCopy = { at: Date.now(), draft };
    localStorage.setItem(lastMomentKey(studentId, assignmentId), JSON.stringify(copy));
  } catch { /* full or not allowed: the ordinary save is still on its way */ }
}

function lastMomentCopy(studentId: number, assignmentId: number): LastMomentCopy | null {
  try {
    const copy = JSON.parse(localStorage.getItem(lastMomentKey(studentId, assignmentId)) ?? "null");
    return copy && typeof copy.at === "number" && Array.isArray(copy.draft) ? copy : null;
  } catch {
    return null;
  }
}

function forgetLastMomentCopy(studentId: number, assignmentId: number): void {
  try { localStorage.removeItem(lastMomentKey(studentId, assignmentId)); } catch { /* nothing to forget */ }
}

/** The paper with whichever answers are newer: its own, or the last-moment copy. */
function withNewestAnswers(paper: SavedPaper): SavedPaper {
  const copy = lastMomentCopy(paper.studentId, paper.assignmentId);
  return copy && copy.at > (paper.draftAt ?? 0) ? { ...paper, draft: copy.draft, draftAt: copy.at } : paper;
}

export async function readPaper(studentId: number, assignmentId: number): Promise<SavedPaper | undefined> {
  const paper = await run<SavedPaper | undefined>(PAPERS, "readonly", (s) => s.get(paperKey(studentId, assignmentId)));
  return paper && withNewestAnswers(paper);
}

/** The papers saved for ONE child. A brother's or sister's are never returned. */
export async function papersFor(studentId: number): Promise<SavedPaper[]> {
  const all = await run<SavedPaper[]>(PAPERS, "readonly", (s) => s.getAll());
  return all.filter((p) => p.studentId === studentId).map(withNewestAnswers);
}

export function removePaper(studentId: number, assignmentId: number): Promise<void> {
  forgetLastMomentCopy(studentId, assignmentId);
  return run<void>(PAPERS, "readwrite", (s) => s.delete(paperKey(studentId, assignmentId)));
}

// --- Outbox ---

export function saveItem(item: OutboxItem): Promise<void> {
  return run<void>(OUTBOX, "readwrite", (s) => s.put(item));
}

export function readItem(clientId: string): Promise<OutboxItem | undefined> {
  return run<OutboxItem | undefined>(OUTBOX, "readonly", (s) => s.get(clientId));
}

export function allItems(): Promise<OutboxItem[]> {
  return run<OutboxItem[]>(OUTBOX, "readonly", (s) => s.getAll());
}

export function removeItem(clientId: string): Promise<void> {
  return run<void>(OUTBOX, "readwrite", (s) => s.delete(clientId));
}
