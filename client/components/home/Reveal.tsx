import { useEffect, useRef, type CSSProperties, type ReactNode } from "react";
import { cn } from "@/lib/utils";

interface RevealProps {
  children: ReactNode;
  className?: string;
  /** stagger delay in seconds */
  delay?: number;
  /** render as a masked line reveal instead of fade-up */
  mask?: boolean;
  as?: "div" | "section" | "span" | "h2" | "p";
}

/** Lightweight scroll reveal for the homepage (IntersectionObserver, CSS only). */
export default function Reveal({ children, className, delay = 0, mask = false, as = "div" }: RevealProps) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (typeof IntersectionObserver === "undefined") {
      el.classList.add("hp-in");
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        // Replayable: enter -> animate to visible, leave -> reset to the
        // initial hidden state so re-entering replays from the beginning.
        // Direct classList toggles only (no React state, no re-renders).
        for (const entry of entries) {
          if (entry.isIntersecting) {
            entry.target.classList.add("hp-in");
          } else {
            entry.target.classList.remove("hp-in");
          }
        }
      },
      { threshold: 0.18, rootMargin: "0px 0px -6% 0px" },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const Tag = as as "div";
  return (
    <Tag ref={ref} className={cn(mask ? "hp-rv-mask" : "hp-rv", className)} style={{ "--hp-d": `${delay}s` } as CSSProperties}>
      {mask ? <span>{children}</span> : children}
    </Tag>
  );
}
