// Card login in a dialog, for the pupil login page. The camera itself is
// QrScanner, which the On Point Kids sign-in page uses too.

import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { useT } from "@/lib/i18n";
import { QrScanner, type ScanStatus } from "@/components/QrScanner";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Called with the decoded text. Returns an error message, or null on success. */
  onScanned: (code: string) => Promise<string | null>;
}

export function QrScanDialog({ open, onOpenChange, onScanned }: Props) {
  const t = useT();
  // Only to choose the button's word: "Close" once it has failed, else "Cancel".
  const [status, setStatus] = useState<ScanStatus>("starting");

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>{t.visiting.scanYourCard}</DialogTitle>
          <DialogDescription>{t.qrScan.holdCard}</DialogDescription>
        </DialogHeader>

        <div className="py-2">
          <QrScanner active={open} onScanned={onScanned} onStatusChange={setStatus} />
        </div>

        <Button variant="outline" onClick={() => onOpenChange(false)} data-testid="button-qr-scan-close">
          {status === "failed" ? t.controls.close : t.controls.cancel}
        </Button>
      </DialogContent>
    </Dialog>
  );
}
