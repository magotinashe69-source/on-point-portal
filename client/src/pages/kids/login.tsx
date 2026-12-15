/**
 * On Point Kids sign-in: no typing. The child, or a grown-up, holds the
 * pupil's QR card up to the camera and they are in.
 *
 * It uses the card login the app already has (/api/auth/student/scan-login);
 * nothing about signing in is new on the server. If the phone has no camera,
 * or it is refused, the big button leads to the normal name-and-password
 * login, and a small link to it is always there, so no child is locked out.
 */

import { useEffect, useState } from "react";
import { Link, useLocation } from "wouter";
import { Camera, KeyRound, Volume2 } from "lucide-react";
import { isKidsForm } from "@shared/schema";
import { useAuth } from "@/lib/auth";
import { serverMessage, useLanguage, useT } from "@/lib/i18n";
import { speak } from "@/lib/kids-sound";
import { LanguageToggle } from "@/components/language-toggle";
import { QrScanner, type CameraProblem } from "@/components/QrScanner";
import { Leo } from "@/components/kids/Leo";

/** Where the page is: waiting, camera on, card refused, or no camera to use. */
type Step = "ready" | "scanning" | "notRecognised" | "noCamera";

/** Where a pupil goes once signed in: Kids for the young classes, else home. */
function homeFor(form: string) {
  return isKidsForm(form) ? "/kids" : "/student/dashboard";
}

export default function KidsLogin() {
  const t = useT();
  const { language } = useLanguage();
  const [, setLocation] = useLocation();
  const { student, setStudent, forgetRememberedLogins } = useAuth();
  const [step, setStep] = useState<Step>("ready");
  const [problem, setProblem] = useState<CameraProblem | null>(null);

  // Somebody already signed in has nothing to do here.
  useEffect(() => {
    if (student) setLocation(homeFor(student.form));
  }, [student, setLocation]);

  // A phone with no camera at all is told so straight away, rather than after
  // a tap that could only fail. Asking which devices exist shows no prompt.
  useEffect(() => {
    let cancelled = false;
    navigator.mediaDevices?.enumerateDevices?.()
      .then((devices) => {
        if (!cancelled && !devices.some((d) => d.kind === "videoinput")) {
          setProblem("noCamera");
          setStep("noCamera");
        }
      })
      .catch(() => { /* not known: let them try the camera */ });
    if (!navigator.mediaDevices?.getUserMedia) {
      setProblem("noCamera");
      setStep("noCamera");
    }
    return () => { cancelled = true; };
  }, []);

  /** A card was read. The server decides whether it is good. */
  async function onScanned(code: string): Promise<string | null> {
    try {
      // Plain fetch, as on the pupil login: apiRequest would turn the rate
      // limiter's answer into a connection error.
      const res = await fetch("/api/auth/student/scan-login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ code }),
      });
      const data = await res.json().catch(() => ({}));
      if (!data.success) {
        setStep("notRecognised");
        return serverMessage(t, data, t.login.student.cardNotRecognised);
      }
      // Forget anybody else this phone remembers, without logging out: that
      // would end the session the scan has just made. No grown-up's message
      // here: the Kids home says hello to the child by name.
      forgetRememberedLogins();
      setStudent(data.student);
      setLocation(homeFor(data.student.form));
      return null;
    } catch {
      setStep("notRecognised");
      return t.common.checkConnection;
    }
  }

  function onCameraProblem(p: CameraProblem) {
    setProblem(p);
    setStep("noCamera");
  }

  const leoMood = step === "notRecognised" || step === "noCamera" ? "thinking" : "happy";
  const bigButton = "flex items-center justify-center gap-3 rounded-full w-full max-w-sm h-20 text-2xl font-extrabold shadow-md active:scale-95";

  return (
    <div className="kids-theme min-h-screen" data-testid="kids-login">
      {/* For the grown-up helping: the language comes before signing in. */}
      <header className="flex justify-end p-3">
        <LanguageToggle />
      </header>

      <main className="px-3 pb-8 max-w-3xl mx-auto flex flex-col items-center gap-6 text-center">
        <Leo mood={leoMood} size={140} />

        <button
          type="button"
          onClick={() => speak(t.kidsSignIn.holdCard, language === "pt" ? "pt" : "en")}
          className="flex items-center gap-3 rounded-full bg-white/80 px-6 py-3 text-xl font-bold shadow-sm active:scale-95"
          data-testid="kids-login-listen"
        >
          <Volume2 className="h-7 w-7 shrink-0 text-sky-600" aria-hidden="true" />
          {t.kidsSignIn.holdCard}
        </button>

        {step === "scanning" && (
          <div className="w-full max-w-sm space-y-3">
            <QrScanner
              active
              onScanned={onScanned}
              onCameraProblem={onCameraProblem}
              regionClassName="w-full overflow-hidden rounded-3xl border-8 border-white bg-white/60 shadow-md"
            />
            <button
              type="button"
              onClick={() => setStep("ready")}
              className="rounded-full bg-white/80 px-6 h-12 text-lg font-bold shadow-sm"
              data-testid="kids-scan-cancel"
            >
              {t.controls.cancel}
            </button>
          </div>
        )}

        {step === "notRecognised" && (
          <p className="text-2xl font-bold text-amber-700" data-testid="kids-card-not-recognised">
            {t.kidsSignIn.tryAgain}
          </p>
        )}

        {(step === "ready" || step === "notRecognised") && (
          <button
            type="button"
            onClick={() => setStep("scanning")}
            className={`${bigButton} bg-orange-500 text-white`}
            data-testid="kids-scan"
          >
            <Camera className="h-9 w-9" aria-hidden="true" />
            {t.kidsSignIn.scan}
          </button>
        )}

        {step === "noCamera" && (
          <>
            <p className="text-xl font-bold text-slate-700" data-testid="kids-no-camera">
              {problem === "notAllowed" ? t.kidsSignIn.cameraRefused : t.kidsSignIn.noCamera}
            </p>
            <Link href="/student/login" className={`${bigButton} bg-sky-500 text-white`} data-testid="kids-use-password">
              <KeyRound className="h-8 w-8" aria-hidden="true" />
              {t.kidsSignIn.usePassword}
            </Link>
          </>
        )}

        {/* Always there, so a grown-up can sign in the usual way whatever happens. */}
        {step !== "noCamera" && (
          <Link href="/student/login" className="text-base font-semibold text-slate-600 underline" data-testid="kids-password-link">
            {t.kidsSignIn.usePassword}
          </Link>
        )}
      </main>
    </div>
  );
}
