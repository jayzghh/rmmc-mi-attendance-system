import type { MouseEvent } from "react";

/** Moves the soft light of a `.spot-card` to the pointer. */
export function spotlight(e: MouseEvent<HTMLElement>): void {
  const r = e.currentTarget.getBoundingClientRect();
  e.currentTarget.style.setProperty("--mx", `${e.clientX - r.left}px`);
  e.currentTarget.style.setProperty("--my", `${e.clientY - r.top}px`);
}
