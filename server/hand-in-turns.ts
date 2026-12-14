// One hand-in at a time for the same pupil and the same paper.
//
// The unique index stops ONE device id being stored twice. It cannot see two
// phones handing the same paper in at the same moment under two different ids:
// both would look, both find nothing, and both be stored. Here the second waits
// its turn, then finds the first and is refused.
//
// This lives in memory, so it holds while the app runs as a single server.
//
// In its own file so npm run check:offline can test it against a slow store. A
// local SQLite file answers too fast for two requests ever to overlap.

const queue = new Map<string, Promise<void>>();

/** Wait for this pupil and paper to be free. Call what comes back when done. */
export async function waitForHandInTurn(studentId: number, assignmentId: number): Promise<() => void> {
  const key = `${studentId}:${assignmentId}`;
  const before = queue.get(key);
  let finished!: () => void;
  const mine = new Promise<void>((resolve) => { finished = resolve; });
  queue.set(key, mine);
  await before;
  return () => {
    // The last one out clears the entry, so the list cannot grow for ever.
    if (queue.get(key) === mine) queue.delete(key);
    finished();
  };
}

/** How many are being looked after right now. Only the check script asks. */
export function handInTurnsHeld(): number {
  return queue.size;
}
