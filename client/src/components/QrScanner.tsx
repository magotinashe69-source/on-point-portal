// The camera half of card login, shared by the pupil login's dialog and the
// On Point Kids sign-in page, so there is one scanner to get right.
//
// html5-qrcode is deliberately imported only when the camera first starts.
// It is a few hundred kilobytes, and a pupil logging in with a name and
// password on a cheap Android over mobile data should never pay for it.
//
// The scanner fires its error callback on every frame it cannot read, which
// is most of them while the phone is still focusing. Those are not errors and
// are ignored; only a real failure (no camera, permission refused) is shown.

import { useEffect, useRef, useState } from "react";
import { AlertTriangle, Loader2 } from "lucide-react";
import { useT } from "@/lib/i18n";

/** Where the video is mounted. html5-qrcode takes an element id, not a ref. */
const REGION_ID = "qr-scan-region";

export type ScanStatus = "starting" | "scanning" | "checking" | "failed";
/** Why the camera could not be used: refused, not there, or anything else. */
export type CameraProblem = "notAllowed" | "noCamera" | "other";

interface Props {
  /** The camera runs while this is true, and is switched off when it is not. */
  active: boolean;
  /** Called with the decoded text. Returns an error message, or null on success. */
  onScanned: (code: string) => Promise<string | null>;
  /** Told when the camera cannot be used, so a page can offer another way in. */
  onCameraProblem?: (problem: CameraProblem) => void;
  onStatusChange?: (status: ScanStatus) => void;
  /** The look of the video box, so each page can frame it in its own style. */
  regionClassName?: string;
}

export function QrScanner({ active, onScanned, onCameraProblem, onStatusChange, regionClassName }: Props) {
  const t = useT();
  const [status, setStatusState] = useState<ScanStatus>("starting");
  const [message, setMessage] = useState<string | null>(null);
  const scannerRef = useRef<any>(null);
  // A scan fires repeatedly once it locks on. Without this the same card is
  // submitted a dozen times while the camera is still shutting down.
  const handledRef = useRef(false);

  // The latest callbacks, kept aside so a page re-drawing itself does not
  // switch the camera off and on again.
  const callbacks = useRef({ onScanned, onCameraProblem, onStatusChange });
  callbacks.current = { onScanned, onCameraProblem, onStatusChange };

  // The wording is read when a message is shown, so it follows the language.
  const words = useRef(t.qrScan);
  words.current = t.qrScan;

  useEffect(() => {
    if (!active) return;

    let cancelled = false;
    const setStatus = (next: ScanStatus) => {
      setStatusState(next);
      callbacks.current.onStatusChange?.(next);
    };
    handledRef.current = false;
    setStatus("starting");
    setMessage(null);

    (async () => {
      try {
        const { Html5Qrcode } = await import("html5-qrcode");
        if (cancelled) return;

        const scanner = new Html5Qrcode(REGION_ID);
        scannerRef.current = scanner;

        await scanner.start(
          { facingMode: "environment" }, // the back camera on a phone
          { fps: 10, qrbox: { width: 220, height: 220 } },
          async (decoded: string) => {
            if (handledRef.current) return;
            handledRef.current = true;
            setStatus("checking");

            // Stop the camera before the network call, so the light goes out
            // as soon as the card has been read.
            try { await scanner.stop(); } catch { /* already stopping */ }

            const err = await callbacks.current.onScanned(decoded);
            if (cancelled) return;
            if (err) {
              setStatus("failed");
              setMessage(err);
            }
            // On success the caller navigates away; nothing to do here.
          },
          () => {
            // Fired for every unreadable frame. Normal while focusing.
          },
        );

        if (!cancelled) setStatus("scanning");
      } catch (e: any) {
        if (cancelled) return;
        setStatus("failed");
        const name = String(e?.name || e?.message || e);
        const problem: CameraProblem = /NotAllowed|Permission/i.test(name)
          ? "notAllowed"
          : /NotFound|NotReadable|Overconstrained/i.test(name) ? "noCamera" : "other";
        setMessage(
          problem === "notAllowed" ? words.current.allowCamera
            : problem === "noCamera" ? words.current.noCamera
            : words.current.cameraFailed,
        );
        callbacks.current.onCameraProblem?.(problem);
      }
    })();

    return () => {
      cancelled = true;
      const s = scannerRef.current;
      scannerRef.current = null;
      // Best effort: the camera must be released even if the page closes it
      // mid-scan, or the light stays on.
      if (s) { try { s.stop().then(() => s.clear()).catch(() => {}); } catch { /* gone */ } }
    };
  }, [active]);

  return (
    <div className="space-y-3">
      {/* The video region must stay mounted while scanning; html5-qrcode
          attaches to it by id. */}
      <div
        id={REGION_ID}
        className={regionClassName ?? "w-full overflow-hidden rounded-sm bg-muted"}
        style={{ minHeight: status === "failed" ? 0 : 240 }}
        data-testid="qr-scan-region"
      />

      {status === "starting" && (
        <p className="text-sm text-muted-foreground inline-flex items-center gap-2">
          <Loader2 className="h-4 w-4 animate-spin" /> {t.qrScan.starting}
        </p>
      )}
      {status === "checking" && (
        <p className="text-sm text-muted-foreground inline-flex items-center gap-2" data-testid="qr-scan-checking">
          <Loader2 className="h-4 w-4 animate-spin" /> {t.qrScan.checking}
        </p>
      )}
      {status === "failed" && message && (
        <p className="text-sm text-destructive inline-flex items-start gap-2" data-testid="qr-scan-error">
          <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" /> {message}
        </p>
      )}
    </div>
  );
}
