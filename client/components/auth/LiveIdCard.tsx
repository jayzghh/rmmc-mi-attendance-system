import { useMemo, useRef, useState, type CSSProperties, type PointerEvent } from "react";
import { Fingerprint, SealCheck, Student } from "@phosphor-icons/react";

export type CardStatus = "idle" | "scanning" | "present" | "denied";

type Props = {
  mode: "login" | "signup";
  name: string;
  handle: string;
  email: string;
  status: CardStatus;
  sealUrl: string;
};

/** Decorative barcode drawn from the text, so each person's card looks different. */
function bars(seed: string): number[] {
  const text = seed || "rmmc-mi";
  const out: number[] = [];
  let h = 7;
  for (let i = 0; i < 42; i++) {
    h = (h * 31 + text.charCodeAt(i % text.length) + i) >>> 0;
    out.push(1 + (h % 3));
  }
  return out;
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "") + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase();
}

/**
 * The school ID that fills in while you type, tilts toward the pointer and
 * gets "scanned" when you sign in, like tapping in at the gate.
 */
export default function LiveIdCard({ mode, name, handle, email, status, sealUrl }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const [tilt, setTilt] = useState({ x: 0, y: 0 });
  const code = useMemo(() => bars(handle || email || name), [handle, email, name]);
  const shownName = name.trim() || (mode === "login" ? "Ready to tap in" : "Your name");
  const shownHandle = handle.trim() ? (handle.includes("@") ? handle.trim() : `@${handle.trim().replace(/^@/, "")}`) : mode === "login" ? "username or Gmail" : "@username";
  const ini = initials(name);

  const onMove = (e: PointerEvent<HTMLDivElement>) => {
    const box = ref.current?.getBoundingClientRect();
    if (!box) return;
    const px = (e.clientX - box.left) / box.width - 0.5;
    const py = (e.clientY - box.top) / box.height - 0.5;
    setTilt({ x: py * -10, y: px * 14 });
  };

  return (
    <div className="rx-id-wrap" style={{ "--tx": `${tilt.x}deg`, "--ty": `${tilt.y}deg` } as CSSProperties}>
      <div className="rx-lanyard" aria-hidden>
        <span />
      </div>
      <div
        ref={ref}
        className={`rx-id rx-id-${status}`}
        onPointerMove={onMove}
        onPointerLeave={() => setTilt({ x: 0, y: 0 })}
        role="img"
        aria-label={`ID card preview: ${shownName}`}
      >
        <span className="rx-id-hole" aria-hidden />
        <div className="rx-id-band">
          <img src={sealUrl} alt="" />
          <div>
            <strong>RMMC-MI</strong>
            <span>{mode === "login" ? "Attendance pass" : "New member"}</span>
          </div>
          <Fingerprint size={22} weight="duotone" className="rx-id-chip" />
        </div>
        <div className="rx-id-body">
          <div className="rx-id-photo">{ini ? <span>{ini}</span> : <Student size={30} weight="duotone" />}</div>
          <div className="rx-id-text">
            <strong key={shownName} className="rx-type">{shownName}</strong>
            <span className="rx-id-handle">{shownHandle}</span>
            {email.trim() && mode === "signup" && <span className="rx-id-mail">{email.trim()}</span>}
          </div>
        </div>
        <div className="rx-id-code" aria-hidden>
          {code.map((w, i) => (
            <i key={i} style={{ width: w }} />
          ))}
        </div>
        <span className="rx-id-scan" aria-hidden />
        <span className="rx-id-shine" aria-hidden />
        <span className="rx-stamp rx-stamp-ok" aria-hidden>
          <SealCheck size={18} weight="fill" /> Present
        </span>
        <span className="rx-stamp rx-stamp-no" aria-hidden>Not matched</span>
      </div>
    </div>
  );
}
