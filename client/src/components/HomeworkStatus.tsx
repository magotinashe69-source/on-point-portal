/**
 * One homework's status: not done, saved on this phone, or sent to school.
 *
 * Words AND an icon, never colour alone, like every other badge in the app.
 * What each one means is decided by homeworkStatus() in shared/offline.ts.
 */

import { Circle, CheckCircle2, Smartphone } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { useT } from "@/lib/i18n";
import type { HomeworkStatus as Status } from "@shared/offline";

export function HomeworkStatus({ status, testId }: { status: Status; testId: string }) {
  const t = useT();
  const look = {
    notDone: { Icon: Circle, words: t.offline.statusNotDone, colour: "" },
    onPhone: { Icon: Smartphone, words: t.offline.statusOnPhone, colour: "border-orange-400 text-orange-700 dark:text-orange-300" },
    sent: { Icon: CheckCircle2, words: t.offline.statusSent, colour: "border-green-500 text-green-700 dark:text-green-400" },
  }[status];

  return (
    <Badge variant="outline" className={`gap-1 ${look.colour}`} data-testid={testId} data-status={status}>
      <look.Icon className="h-3 w-3 shrink-0" />
      {look.words}
    </Badge>
  );
}
