/**
 * The outbox — work answered with no signal, on its way to the school.
 *
 * The rules it exists to keep (see shared/offline.ts for the reasoning):
 *
 *   * A queued item is deleted ONLY once the server has said, in words, that it
 *     has the work. Anything else — a dead connection, a closed app, a crash
 *     mid-send — leaves it exactly where it was.
 *   * Every attempt carries the same device id, so arriving twice is harmless.
 *   * Nothing here ever stores a mark.
 */

import {
  classifyOutcome, interpretReply, itemsToSend, newClientId, waitingFor,
  type OfflineAnswer, type OutboxItem, type Reply, type SendOutcome,
} from "@shared/offline";
import { allItems, readItem, readPaper, removeItem, removePaper, saveItem } from "./offline-db";

// --- Telling the screens something changed ---

type Listener = () => void;
const listeners = new Set<Listener>();

export function subscribe(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function notify() {
  listeners.forEach((l) => {
    try { l(); } catch { /* a broken listener must not stop the sync */ }
  });
}

/** Everything queued for one child. Another child's work is never touched. */
export async function itemsFor(studentId: number): Promise<OutboxItem[]> {
  const all = await allItems().catch(() => [] as OutboxItem[]);
  return all.filter((i) => i.studentId === studentId);
}

// --- Putting work in ---

export interface QueueInput {
  studentId: number;
  assignmentId: number;
  assignmentTitle: string;
  answers: OfflineAnswer[];
}

/**
 * Write a finished piece of work down on the phone, BEFORE any attempt to send
 * it, and note the time by the child's own clock — that is the moment they
 * finished, and it is what the school should count.
 *
 * Every first hand-in comes through here, online or not. With a connection the
 * page then sends it itself (`pageIsSending`), because the page is what shows
 * the treasure and the score. If the app dies in the middle, the work is
 * already here and is picked up when the app next opens.
 *
 * Tapping twice, or handing the same paper in from two tabs, gives back the
 * piece already waiting instead of making a second one.
 */
export async function writeDownHandIn(input: QueueInput, pageIsSending: boolean): Promise<OutboxItem> {
  const already = waitingFor(await allItems().then((all) => all.filter((i) => i.studentId === input.studentId)), input.assignmentId);
  if (already) return already;

  const paper = await readPaper(input.studentId, input.assignmentId);
  const item: OutboxItem = {
    clientId: paper?.clientId ?? newClientId(),
    studentId: input.studentId,
    assignmentId: input.assignmentId,
    assignmentTitle: input.assignmentTitle,
    answers: input.answers,
    completedAt: new Date().toISOString(),
    state: pageIsSending ? "sending" : "pending",
    sendingSince: pageIsSending ? Date.now() : undefined,
    attempts: 0,
  };
  await saveItem(item);
  notify();
  // If the connection came back while they were typing, this goes now.
  if (!pageIsSending) void syncNow(input.studentId);
  return item;
}

/**
 * The school has said it has this work, so the phone can stop carrying it.
 *
 * The saved paper goes first and the queued work last. If the app dies between
 * the two, the work is simply sent again and recognised.
 */
export async function schoolHasIt(item: OutboxItem): Promise<void> {
  await removePaper(item.studentId, item.assignmentId);
  await removeItem(item.clientId);
  notify();
}

/** The page could not get an answer, so leave the work to be sent later. */
export async function leaveForLater(clientId: string): Promise<void> {
  const item = await readItem(clientId);
  // Gone already means another tab got it to the school. Never bring it back.
  if (item?.state !== "sending") return;
  await saveItem({ ...item, state: "pending", sendingSince: undefined });
  notify();
  void syncNow(item.studentId);
}

/**
 * The school refused, and the child is looking at the reason on the page with
 * their answers still in front of them. Nothing is lost: the answers also stay
 * saved with the paper.
 */
export async function takeBack(clientId: string): Promise<void> {
  await removeItem(clientId);
  notify();
}

/** Have another go at work that stopped, when the child asks. */
export async function tryAgain(clientId: string): Promise<void> {
  const item = await readItem(clientId);
  if (item?.state !== "blocked") return;
  await saveItem({ ...item, state: "pending", attempts: 0, message: undefined });
  notify();
  void syncNow(item.studentId);
}

/**
 * Forget a piece of work the school has refused.
 *
 * Only ever called by the child, from the "needs your attention" list, after
 * they have been shown the server's own reason. Nothing throws work away on its
 * own, and the answers stay with the saved paper so they can be handed in again.
 */
export async function dismiss(clientId: string): Promise<void> {
  const item = await readItem(clientId);
  if (item?.state !== "blocked") return;
  await removeItem(clientId);
  notify();
}

// --- Sending ---

/**
 * One attempt to send, turned into a plain answer to "what now?".
 *
 * The judgement itself lives in interpretReply() in shared/offline.ts, where it
 * can be tested against every shape of reply — including the school-WiFi
 * hotspot that answers everything with its own page and a cheerful 200.
 */
async function sendOne(item: OutboxItem): Promise<SendOutcome> {
  let response: Response;
  try {
    response = await fetch("/api/submissions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({
        assignmentId: item.assignmentId,
        studentId: item.studentId,
        answers: item.answers,
        clientSubmissionId: item.clientId,
        completedAt: item.completedAt,
      }),
    });
  } catch {
    // No connection, DNS gone, the phone went into a tunnel.
    return { kind: "offline" };
  }

  let body: Reply["body"] = null;
  try {
    body = await response.json();
  } catch {
    // Left as null on purpose: a reply we cannot read is not a success.
  }

  return interpretReply({ status: response.status, body });
}

// Only one sync at a time in this tab. Without it, a child who reconnects while
// the app is already syncing would send everything twice — harmless, because of
// the device id, but it wastes a slow connection they are paying for.
let running: Promise<void> | null = null;

/**
 * Send everything this child has waiting, oldest first.
 *
 * Stops at the first sign of no connection rather than working through a queue
 * of twenty and failing twenty times.
 */
export function syncNow(studentId: number): Promise<void> {
  if (running) return running;
  running = runSync(studentId).finally(() => { running = null; });
  return running;
}

async function runSync(studentId: number): Promise<void> {
  let queue: OutboxItem[];
  try {
    queue = itemsToSend(await itemsFor(studentId), Date.now());
  } catch {
    return; // No offline storage on this device. Nothing to do.
  }
  if (queue.length === 0) return;

  for (const queued of queue) {
    // Read it again immediately before sending. Another tab may have finished
    // this one while we were working through the list.
    const item = await readItem(queued.clientId).catch(() => undefined);
    if (!item || (item.state !== "pending" && item.state !== "sending")) continue;

    await saveItem({ ...item, state: "sending", sendingSince: Date.now() });
    notify();

    const outcome = await sendOne(item);
    const decision = classifyOutcome(outcome, item.attempts);

    if (decision.next === "done") {
      // The order here is the whole promise. The work is only forgotten AFTER
      // the school has confirmed it, never before.
      recordJustSent({ ...item, state: "done", submissionId: decision.submissionId });
      await schoolHasIt(item);
      continue;
    }

    if (decision.next === "blocked") {
      await saveItem({
        ...item,
        state: "blocked",
        attempts: item.attempts + 1,
        sendingSince: undefined,
        message: decision.message,
      });
      notify();
      continue;
    }

    // Retry later. A dead connection does not count as an attempt, so a child
    // in a valley for a week cannot exhaust their tries and lose their work.
    const isNoConnection = outcome.kind === "offline";
    const countsAsTry = outcome.kind === "serverError" && !outcome.keepTrying;
    await saveItem({
      ...item,
      state: "pending",
      attempts: countsAsTry ? item.attempts + 1 : item.attempts,
      sendingSince: undefined,
      message: isNoConnection ? undefined : (outcome as { message?: string }).message,
    });
    notify();

    // No point marching through the rest with no signal.
    if (isNoConnection) break;
  }
}

// --- Work sent in the last few minutes ---
//
// Kept in memory only, and holding no score — just enough to say "that has gone
// to your teacher" and offer a link to the LIVE result. Deliberately not saved
// to the device: a mark on a phone goes stale, and a stale mark is a lie.

export interface JustSent {
  clientId: string;
  studentId: number;
  assignmentId: number;
  assignmentTitle: string;
  submissionId: number;
  at: number;
}

const justSent: JustSent[] = [];

function recordJustSent(item: OutboxItem) {
  if (!item.submissionId) return;
  justSent.unshift({
    clientId: item.clientId,
    studentId: item.studentId,
    assignmentId: item.assignmentId,
    assignmentTitle: item.assignmentTitle,
    submissionId: item.submissionId,
    at: Date.now(),
  });
  justSent.splice(5); // A short list. It is a notice, not a history.
}

/** This child's only: on a shared phone the next child must not see these. */
export function recentlySent(studentId: number | undefined): JustSent[] {
  return justSent.filter((s) => s.studentId === studentId);
}

// --- Starting up ---

/** How often to try again while the app is open and work is waiting. */
const TRY_EVERY_MS = 60_000;

/**
 * Pick up anything left mid-send by an app that closed, and keep an eye on the
 * connection from then on.
 *
 * A freshly loaded page cannot have a send in flight, so anything marked
 * "sending" belongs to a previous life of the app and is put straight back to
 * "pending" — rather than waiting a minute for it to look stale. Re-sending is
 * safe: that is what the device id is for.
 */
export async function startSyncing(studentId: number): Promise<() => void> {
  try {
    const mine = await itemsFor(studentId);
    for (const item of mine) {
      if (item.state === "sending") {
        await saveItem({ ...item, state: "pending", sendingSince: undefined });
      }
    }
    if (mine.length > 0) notify();
  } catch {
    // No offline storage here. The app works exactly as it always did.
    return () => {};
  }

  const goSync = () => { void syncNow(studentId); };
  const onVisible = () => { if (document.visibilityState === "visible") goSync(); };

  goSync();
  window.addEventListener("online", goSync);
  // Coming back to the app is the other moment worth trying: a phone often
  // finds signal while the screen is off, and "online" has long since fired.
  document.addEventListener("visibilitychange", onVisible);
  // And every minute, for a connection that comes back without saying so — a
  // WiFi sign-in page once it has been dealt with, say. Costs nothing when
  // there is nothing waiting.
  const timer = window.setInterval(onVisible, TRY_EVERY_MS);

  // All three come off together. Named rather than inline for exactly that
  // reason — an inline one cannot be removed, and would pile up every time
  // somebody signed in.
  return () => {
    window.clearInterval(timer);
    window.removeEventListener("online", goSync);
    document.removeEventListener("visibilitychange", onVisible);
  };
}
