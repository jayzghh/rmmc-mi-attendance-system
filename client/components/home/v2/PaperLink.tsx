import { forwardRef, useLayoutEffect, type AnchorHTMLAttributes, type MouseEvent } from "react";
import { Link, useNavigate, type LinkProps } from "react-router-dom";
import { AUTH_CAMPUS_URL, AUTH_PEOPLE_URL, AUTH_SEAL_URL } from "@/lib/auth-assets";
import { canViewTransition, isTransitionRunning, useTransitionPage, withViewTransition } from "@/lib/view-transition";

/**
 * Warm up the sign-in page's photos while the visitor reads the home page,
 * so the sheet that slides up already has them decoded. (The 3D companion is
 * NOT loaded here: evaluating it on hover blocked the click. The sign-in page
 * loads it after the transition has finished.)
 */
let warming: Promise<void> | null = null;
function warmSignIn(): Promise<void> {
  if (warming) return warming;
  warming = Promise.all(
    [AUTH_SEAL_URL, AUTH_CAMPUS_URL, AUTH_PEOPLE_URL].map((src) => {
      const img = new Image();
      img.decoding = "async";
      img.src = src;
      return img.decode().catch(() => undefined);
    }),
  ).then(() => undefined);
  return warming;
}

const wait = (ms: number) => new Promise<void>((r) => window.setTimeout(r, ms));
/** The link that is turning into the Sign in tab (cleared on the next click). */
let ctaEl: HTMLElement | null = null;
let leaving = false;

/*
 * Home page ⇄ sign-in / sign-up, as one connected motion.
 * Going to sign in, three things carry over while the pages cross-fade:
 *  - the two students walk from the hero to the sign-in photo ("rx-people":
 *    the hero frames them exactly like the sign-in picture, so they line up);
 *  - the button you pressed becomes the selected Sign in / Create account tab
 *    ("rx-cta");
 *  - the seal glides from the nav into the sign-in header ("rx-seal").
 * Coming back (link or the browser's Back button), the home sheet drops on top.
 */

/** Marks a transition that arrives on the home page, and registers the page for Back/Forward. */
export function usePaperGlide(): void {
  useTransitionPage("home");
  useLayoutEffect(() => {
    const root = document.documentElement;
    // Runs inside a transition started on the other page, before the new
    // picture is taken, so the "drop in" styles apply to it.
    root.classList.add("h3-vt-in");
    leaving = false;
    const t = window.setTimeout(() => root.classList.remove("h3-vt-in"), 1400);
    const w = window.setTimeout(() => void warmSignIn(), 1200);
    // keep the students' tag current, so the browser's Back/Forward buttons
    // also only walk them over when they are on screen
    let raf = 0;
    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(() => { raf = 0; tagStudents(); });
    };
    tagStudents();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      if (raf) cancelAnimationFrame(raf);
      window.clearTimeout(t);
      window.clearTimeout(w);
      root.classList.remove("h3-vt-in");
    };
  }, []);
}

/** Only let the students walk over when you can see them and the sign-in photo will be shown. */
function tagStudents(): void {
  const frame = document.querySelector<HTMLElement>(".h3-duo-frame");
  if (!frame) return;
  const r = frame.getBoundingClientRect();
  const h = window.innerHeight;
  let wide = true;
  try {
    wide = window.matchMedia("(min-width: 1024px)").matches;
  } catch {
    wide = false;
  }
  const seen = r.bottom > h * 0.45 && r.top < h * 0.8;
  frame.style.viewTransitionName = wide && seen ? "" : "none";
}

/** A link that leaves the home page with the connected sign-in transition. */
export const PaperLink = forwardRef<HTMLAnchorElement, LinkProps & AnchorHTMLAttributes<HTMLAnchorElement>>(
  function PaperLink({ to, onClick, replace, ...rest }, ref) {
    const navigate = useNavigate();
    const handle = (e: MouseEvent<HTMLAnchorElement>) => {
      onClick?.(e);
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      if (!canViewTransition()) return; // plain link
      e.preventDefault();
      // a second click (or a click during another page change) is ignored,
      // so two transitions never fight over the same picture
      if (leaving || isTransitionRunning()) return;
      leaving = true;
      document.documentElement.classList.remove("h3-vt-in");
      tagStudents();
      // the pressed button turns into the selected tab on the next page;
      // only one element may carry that name at a time
      if (ctaEl && ctaEl !== e.currentTarget) ctaEl.style.viewTransitionName = "";
      ctaEl = e.currentTarget;
      ctaEl.style.viewTransitionName = "rx-cta";
      // photos decoded first (usually instant), but never wait long
      void Promise.race([warmSignIn(), wait(220)]).then(() => {
        try {
          withViewTransition(() => navigate(to, { replace }), { cls: "h3-vt-out", top: true });
        } catch {
          navigate(to, { replace }); // never leave the visitor stuck on the button
        }
      });
      // safety: if the page somehow did not change, the button works again
      window.setTimeout(() => {
        leaving = false;
      }, 2500);
    };
    const warm = () => void warmSignIn();
    return <Link ref={ref} to={to} replace={replace} onClick={handle} onPointerEnter={warm} onFocus={warm} onTouchStart={warm} {...rest} />;
  },
);
