import type { ComponentType, ReactNode } from "react";

type GlyphComp = ComponentType<{ size?: number; color?: string; tint?: string }>;

/**
 * Page heading with the page's own glyph on a tinted tile. The tint color
 * is the page's accent so each page is recognisable at a glance.
 */
export default function GlyphHeader({ glyph: Glyph, accent, title, children, right }: { glyph: GlyphComp; accent: string; title: string; children?: ReactNode; right?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-4">
      <div className="flex min-w-0 items-center gap-4">
        <span className="grid h-14 w-14 shrink-0 place-items-center rounded-[18px] bg-[#1b1f3b] shadow-[0_10px_24px_-14px_rgba(27,31,59,.9)]">
          <Glyph size={30} color="#ffffff" tint={accent} />
        </span>
        <div className="min-w-0">
          <h1 className="font-head text-[28px] font-extrabold leading-[1.05] text-[#1b1f3b] sm:text-[34px]">{title}</h1>
          {children && <p className="mt-1.5 max-w-2xl text-[15px] leading-relaxed text-[#6b675f]">{children}</p>}
        </div>
      </div>
      {right}
    </div>
  );
}
