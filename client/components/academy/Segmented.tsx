import { useId } from "react";
import { LayoutGroup, motion, useReducedMotion } from "framer-motion";

/**
 * Small tab switch. The highlight glides to the chosen option on a spring
 * (shared-layout animation); with reduced motion it simply jumps.
 */
export default function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
  className = "",
}: {
  value: T;
  options: Array<[T, string]>;
  onChange: (value: T) => void;
  label: string;
  className?: string;
}) {
  const id = useId();
  const reduce = useReducedMotion();
  return (
    <LayoutGroup id={id}>
      <div className={`relative inline-flex h-10 w-fit max-w-full shrink-0 overflow-x-auto rounded-xl border border-[#e4e0d9] bg-white p-1 ${className}`} role="tablist" aria-label={label}>
        {options.map(([key, text]) => {
          const on = value === key;
          return (
            <button
              key={key}
              role="tab"
              aria-selected={on}
              onClick={() => onChange(key)}
              className={`relative whitespace-nowrap rounded-lg px-3 text-xs font-semibold transition-colors ${on ? "text-white" : "text-[#6f6a63] hover:text-[#1b1f3b]"}`}
            >
              {on && (
                <motion.span
                  layoutId="seg-pill"
                  aria-hidden
                  className="seg-pill absolute inset-0 rounded-lg"
                  style={{ top: 0, bottom: 0 }}
                  transition={reduce ? { duration: 0 } : { type: "spring", stiffness: 520, damping: 38, mass: 0.7 }}
                />
              )}
              <span className="relative z-[1]">{text}</span>
            </button>
          );
        })}
      </div>
    </LayoutGroup>
  );
}
