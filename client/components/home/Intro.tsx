import { useEffect, useState } from "react";

export const HOME_INTRO_KEY = "rmmc-hp-intro-seen";

// In-memory flag scoped to this page load (module state).
// The module is evaluated fresh on every full browser page load / refresh,
// so the flag resets on refresh — but it persists across SPA navigations
// within the same page load, preventing unnecessary replays.
let introPlayedThisPageLoad = false;
const SEAL_URL =
  "https://cdn.builder.io/api/v1/image/assets%2Fc31cf18df1f543eebfa0d17130f8be9b%2F2c2392d1e5eb4e87828a2c1080871f85?format=webp&width=800&height=1200";
const SCHOOL_URL =
  "https://cdn.builder.io/api/v1/image/assets%2Fc31cf18df1f543eebfa0d17130f8be9b%2F6198a053a4aa42efa3425595530b68b4?format=webp&width=800&height=1200";

export function shouldSkipIntro(): boolean {
  try {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return true;
  } catch {
    return true;
  }
  return introPlayedThisPageLoad;
}

export function markIntroSeen() {
  introPlayedThisPageLoad = true;
}

/** Short cinematic intro that hands off to the hero. Never blocks the page. */
export default function Intro({ onDone }: { onDone: () => void }) {
  const [exiting, setExiting] = useState(false);

  useEffect(() => {
    // Mark immediately on mount so a quick navigate-away-and-back
    // within the same page load does not replay the intro.
    markIntroSeen();
    const exit = window.setTimeout(() => setExiting(true), 650);
    const finish = window.setTimeout(onDone, 1050);
    return () => {
      window.clearTimeout(finish);
      window.clearTimeout(exit);
    };
  }, [onDone]);

  return (
    <div className={`hp-intro${exiting ? " hp-intro-done" : ""}`} role="presentation" aria-hidden="true">
      <div className="hp-intro-bg" style={{ backgroundImage: `url(${SCHOOL_URL})` }} />
      <div className="hp-intro-inner hp-intro-exit">
        <img src={SEAL_URL} alt="" className="hp-intro-logo" />
        <p className="hp-intro-kicker">RAMON MAGSAYSAY MEMORIAL COLLEGES - MI</p>
        <p className="hp-intro-title">RMMC-MI</p>
        <p className="hp-intro-sub">ATTENDANCE MONITORING SYSTEM</p>
      </div>
    </div>
  );
}
