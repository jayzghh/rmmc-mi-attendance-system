import { useEffect, useState } from "react";
import { createPortal } from "react-dom";

const SEAL_URL =
  "https://cdn.builder.io/api/v1/image/assets%2Fc31cf18df1f543eebfa0d17130f8be9b%2F2c2392d1e5eb4e87828a2c1080871f85?format=webp&width=800&height=1200";

/** Roll-call strip: a row of seats that get marked one by one, like a class list. */
const SEATS = ["P", "P", "L", "P", "A", "P", "P", "L", "P", "P", "P", "A", "P", "P"] as const;

/**
 * Full-screen loading screen for the whole app (sign-in, workspace data).
 * Covers the entire window, above the sidebar and top bar, and is drawn in
 * a portal so no page layout can trap it inside a panel.
 */
export default function BrandLoader({ title, detail }: { title: string; detail?: string }) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const body = (
    <div className="brand-loader" role="status" aria-live="polite" aria-label={title}>
      <div className="brand-loader-grain" aria-hidden />
      <div className="brand-loader-center">
        <div className="brand-loader-seal" aria-hidden>
          <svg viewBox="0 0 120 120" className="brand-loader-ring">
            <circle cx="60" cy="60" r="56" className="brand-loader-track" />
            <circle cx="60" cy="60" r="56" className="brand-loader-arc" />
          </svg>
          <img src={SEAL_URL} alt="" />
        </div>
        <p className="brand-loader-school">Ramon Magsaysay Memorial Colleges · Marbel</p>
        <p className="brand-loader-title">{title}</p>
        {detail && <p className="brand-loader-detail">{detail}</p>}
        <div className="brand-loader-roll" aria-hidden>
          {SEATS.map((m, i) => (
            <span key={i} className={`brand-loader-seat seat-${m}`} style={{ animationDelay: `${i * 0.11}s` }} />
          ))}
        </div>
      </div>
      <p className="brand-loader-foot" aria-hidden>RMMC-MI Attendance Monitoring System</p>
    </div>
  );
  return mounted ? createPortal(body, document.body) : body;
}
