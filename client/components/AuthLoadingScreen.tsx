import { useEffect, useState } from "react";
import BrandLoader from "@/components/BrandLoader";

const STAGE_MESSAGES = ["Signing you in", "Checking your account", "Opening your workspace"];
const STAGE_SUBTITLES = [
  "Verifying your sign-in.",
  "Reading your role and department.",
  "Loading classes and attendance.",
];

interface AuthLoadingScreenProps {
  /** 0 | 1 | 2 — when omitted, messages auto-cycle while loading. */
  stage?: number;
  message?: string;
  subtitle?: string;
  fullScreen?: boolean;
  className?: string;
}

/**
 * Original comic/anime-inspired loading visual.
 * Lightweight SVG + CSS only, no external assets, no copyrighted characters.
 * A small original runner character dashes across a track, changing pose
 * per stage. Parent must unmount when auth/profile loading completes.
 */
export default function AuthLoadingScreen({ stage, message, subtitle }: AuthLoadingScreenProps) {
  const [autoStage, setAutoStage] = useState(0);
  useEffect(() => {
    if (stage !== undefined) return;
    const id = window.setInterval(() => setAutoStage((s) => (s + 1) % STAGE_MESSAGES.length), 1400);
    return () => window.clearInterval(id);
  }, [stage]);
  const active = Math.min(Math.max(stage ?? autoStage, 0), STAGE_MESSAGES.length - 1);
  return <BrandLoader title={message ?? STAGE_MESSAGES[active]} detail={subtitle ?? STAGE_SUBTITLES[active]} />;
}
