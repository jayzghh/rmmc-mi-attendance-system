/**
 * Smooth page changes between the parallax home page and sign-in.
 *
 * Uses the browser's View Transitions API. One motion for every way of
 * moving between the two pages, so they always feel the same:
 *  - home → sign in / sign up: the sign-in sheet slides up onto the home page ("h3-vt-out"),
 *  - sign in / sign up → home: the home sheet drops back on top ("h3-vt-in"),
 *  - Sign in ⇄ Create account: the form slides like the next card ("rx-vt-tab").
 * Links, the browser's Back/Forward buttons and the tabs all use these.
 * Browsers without the API (or with reduced motion) just navigate.
 */
import { forwardRef, useLayoutEffect, type AnchorHTMLAttributes, type MouseEvent } from "react";
import { flushSync } from "react-dom";
import { Link, useNavigate, type LinkProps } from "react-router-dom";

type VT = { finished: Promise<void>; ready?: Promise<void> };
type DocWithVT = Document & { startViewTransition?: (cb: () => void | Promise<void>) => VT };

/**
 * The router renders page changes inside React.startTransition
 * (v7_startTransition), so flushSync alone does not put the new page on
 * screen. Wait until the page's <main> is replaced (or a short timeout)
 * before the browser takes the "after" picture.
 */
export function waitForNewPage(before: Element | null, timeout = 800): Promise<void> {
  return new Promise((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      observer.disconnect();
      window.clearTimeout(timer);
      resolve();
    };
    const check = () => {
      const now = document.querySelector("main");
      if (now && now !== before) finish();
    };
    const observer = new MutationObserver(check);
    observer.observe(document.body, { childList: true, subtree: true });
    const timer = window.setTimeout(finish, timeout);
    check();
  });
}

/** The page transition that is running now, if any. */
let current: VT | null = null;

/** Resolves once no page transition is running (immediately if none). */
export function transitionSettled(): Promise<void> {
  const t = current;
  if (!t) return Promise.resolve();
  return t.finished.then(
    () => undefined,
    () => undefined,
  );
}

export function isTransitionRunning(): boolean {
  return current !== null;
}

export function canViewTransition(): boolean {
  if (typeof document === "undefined") return false;
  let reduce = false;
  try {
    reduce = typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  } catch {
    reduce = false;
  }
  return !reduce && typeof (document as DocWithVT).startViewTransition === "function";
}

type Options = {
  /** classes put on <html> while the transition runs (they pick the animation) */
  cls?: string;
  /** wait for a new page (route change); false for a change inside one page */
  page?: boolean;
  /** jump to the top once the new page is in */
  top?: boolean;
};

/** Run a DOM-changing callback inside a view transition when supported. */
export function withViewTransition(update: () => void, opts: Options = {}): void {
  const doc = document as DocWithVT;
  if (!canViewTransition() || !doc.startViewTransition) {
    update();
    return;
  }
  const { cls = "", page = true, top = false } = opts;
  const root = document.documentElement;
  const classes = cls.split(/\s+/).filter(Boolean);
  // a transition already running is cut short by a new one; drop its classes
  root.classList.remove("h3-vt-out", "rx-vt-tab", "rx-vt-fwd", "rx-vt-back");
  classes.forEach((c) => root.classList.add(c));
  const before = document.querySelector("main");
  const t = doc.startViewTransition(async () => {
    flushSync(update);
    if (page) await waitForNewPage(before);
    if (top) window.scrollTo(0, 0);
  });
  current = t;
  // a skipped/aborted transition rejects "ready": that is fine, the page
  // still changed inside the update callback
  t.ready?.catch(() => undefined);
  t.finished
    .catch(() => undefined)
    .finally(() => {
      if (current === t) current = null;
      classes.forEach((c) => root.classList.remove(c));
    });
}

/* ---------- Back / Forward between home and sign-in ---------- */

type Kind = "home" | "auth";
type PopState = { kind: Kind | null; replaying: boolean; installed: boolean };
const POP: PopState =
  typeof window === "undefined"
    ? { kind: null, replaying: false, installed: true }
    : ((window as unknown as { __rxPop?: PopState }).__rxPop ??= { kind: null, replaying: false, installed: false });

function kindOf(path: string): Kind | null {
  if (path === "/") return "home";
  if (path === "/login" || path === "/register") return "auth";
  return null;
}

/**
 * The router handles Back/Forward on "popstate". For home ⇄ sign-in we hold
 * that event back for a moment, start the transition (so the browser takes
 * the "before" picture of the page that is still on screen), then let the
 * router have the event inside it.
 */
if (typeof window !== "undefined" && !POP.installed) {
  POP.installed = true;
  window.addEventListener(
    "popstate",
    (event) => {
      if (POP.replaying) return;
      const from = POP.kind;
      const to = kindOf(window.location.pathname);
      if (!from || !to || from === to || !canViewTransition()) return;
      event.stopImmediatePropagation();
      const state = window.history.state;
      withViewTransition(
        () => {
          POP.replaying = true;
          try {
            window.dispatchEvent(new PopStateEvent("popstate", { state }));
          } finally {
            POP.replaying = false;
          }
        },
        // going to sign-in, the sign-in sheet slides up on top; going home,
        // the home page marks the drop itself when it mounts (usePaperGlide)
        { cls: to === "auth" ? "h3-vt-out" : "", top: true },
      );
    },
    true,
  );
}

/** Tell the Back/Forward handler which page is on screen. */
export function useTransitionPage(kind: Kind): void {
  useLayoutEffect(() => {
    POP.kind = kind;
    return () => {
      if (POP.kind === kind) POP.kind = null;
    };
  }, [kind]);
}

export function useTransitionNavigate() {
  const navigate = useNavigate();
  return (to: string, options?: { replace?: boolean }) => withViewTransition(() => navigate(to, options), { top: true });
}

/** A <Link> that animates the page change. */
export const TransitionLink = forwardRef<HTMLAnchorElement, LinkProps & AnchorHTMLAttributes<HTMLAnchorElement>>(
  function TransitionLink({ to, onClick, replace, ...rest }, ref) {
    const navigate = useNavigate();
    const handle = (event: MouseEvent<HTMLAnchorElement>) => {
      onClick?.(event);
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      if (!canViewTransition()) return; // normal Link navigation
      event.preventDefault();
      withViewTransition(() => navigate(to, { replace }), { top: true });
    };
    return <Link ref={ref} to={to} replace={replace} onClick={handle} {...rest} />;
  },
);

/** Inline style to tag an element for a shared transition. */
export const vt = (name: string) => ({ viewTransitionName: name }) as React.CSSProperties;
