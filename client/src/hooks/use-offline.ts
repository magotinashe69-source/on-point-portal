/**
 * Two small hooks the offline screens share: is there a connection, and what is
 * still waiting to be sent.
 */

import { useCallback, useEffect, useState } from "react";
import { summarise, type OutboxItem, type SyncSummary } from "@shared/offline";
import { itemsFor, recentlySent, startSyncing, subscribe, syncNow } from "@/lib/outbox";
import { papersFor, type SavedPaper } from "@/lib/offline-db";
import { queryClient } from "@/lib/queryClient";

/**
 * Whether the phone thinks it has a connection.
 *
 * "Thinks" is the important word: navigator.onLine only knows whether the phone
 * is attached to something, not whether that something can reach the school. So
 * it is used to decide what to OFFER a child, never to decide whether their
 * work arrived — only the server's own reply decides that.
 */
export function useOnline(): boolean {
  const [online, setOnline] = useState(() => (typeof navigator === "undefined" ? true : navigator.onLine));

  useEffect(() => {
    const up = () => setOnline(true);
    const down = () => setOnline(false);
    window.addEventListener("online", up);
    window.addEventListener("offline", down);
    return () => {
      window.removeEventListener("online", up);
      window.removeEventListener("offline", down);
    };
  }, []);

  return online;
}

export interface OutboxView {
  items: OutboxItem[];
  /** False until the phone has been read once. Until then, empty proves nothing. */
  loaded: boolean;
  summary: SyncSummary;
  /** Try the queue now — used by the "try again" button. */
  retry: () => void;
}

/** The queue for one child, kept up to date as the sync runs. */
export function useOutbox(studentId: number | undefined): OutboxView {
  const [items, setItems] = useState<OutboxItem[]>([]);
  const [loaded, setLoaded] = useState(false);

  const reload = useCallback(() => {
    if (!studentId) return;
    itemsFor(studentId).then(setItems).catch(() => setItems([])).finally(() => setLoaded(true));
  }, [studentId]);

  useEffect(() => {
    reload();
    return subscribe(reload);
  }, [reload]);

  const retry = useCallback(() => {
    if (studentId) void syncNow(studentId);
  }, [studentId]);

  return { items, loaded, summary: summarise(items), retry };
}

/**
 * Fetch a list again, dropping any request for it already on its way.
 *
 * When the connection returns, the lists are asked for at the same moment the
 * waiting work is sent. A list that left first does not have the work in it, and
 * a first request is never replaced by a plain refresh. The homework then had no
 * status at all until the app was reloaded.
 */
async function askAgain(queryKey: unknown[]): Promise<void> {
  await queryClient.cancelQueries({ queryKey });
  await queryClient.invalidateQueries({ queryKey });
}

/**
 * Sends waiting work on its own, whichever page the child is on. Used once, at
 * the top of the app, so it starts on signing in and stops on signing out.
 */
export function useOfflineSync(studentId: number | undefined): void {
  useEffect(() => {
    if (!studentId) return;
    let stop: (() => void) | undefined;
    let left = false;
    startSyncing(studentId).then((s) => { if (left) s(); else stop = s; });

    // When something reaches the school, the lists on screen are out of date:
    // the app keeps every answer for good unless it is told otherwise.
    let lastSent = recentlySent(studentId)[0]?.clientId;
    const stopListening = subscribe(() => {
      const newest = recentlySent(studentId)[0]?.clientId;
      if (!newest || newest === lastSent) return;
      lastSent = newest;
      void askAgain(["/api/submissions"]);
      void askAgain(["/api/students", studentId, "stats"]);
    });

    return () => { left = true; stop?.(); stopListening(); };
  }, [studentId]);
}

/** The homework kept on this phone for one child. */
export function useSavedPapers(studentId: number | undefined): SavedPaper[] {
  const [papers, setPapers] = useState<SavedPaper[]>([]);
  useEffect(() => {
    if (!studentId) return;
    const reload = () => { papersFor(studentId).then(setPapers).catch(() => setPapers([])); };
    reload();
    return subscribe(reload);
  }, [studentId]);
  return papers;
}
