import { animate, motion, useInView } from "framer-motion";
import { useEffect, useRef, useState } from "react";
import { BlurIn, Tilt } from "./motion";
import { Icon } from "./paper";
import { useDepth, useFrameTop } from "./useStage";

/*
 * Reports and analytics. The chart builds when it comes into view and the
 * period chips switch the sample data, the same periods the report panel
 * offers.
 */
const PERIODS = ["Date", "Week", "Month", "Range", "Picked dates", "All"] as const;
type Period = (typeof PERIODS)[number];
const DATA: Record<Period, { l: string; v: number }[]> = {
  Date: [{ l: "IT 211", v: 97 }, { l: "IT 105", v: 91 }, { l: "IT 233", v: 88 }, { l: "IT 241", v: 94 }, { l: "IT 120", v: 79 }],
  Week: [{ l: "Mon", v: 93 }, { l: "Tue", v: 89 }, { l: "Wed", v: 95 }, { l: "Thu", v: 84 }, { l: "Fri", v: 90 }],
  Month: [{ l: "Wk 1", v: 94 }, { l: "Wk 2", v: 91 }, { l: "Wk 3", v: 86 }, { l: "Wk 4", v: 89 }],
  Range: [{ l: "Aug", v: 95 }, { l: "Sep", v: 90 }, { l: "Oct", v: 87 }],
  "Picked dates": [{ l: "Sep 1", v: 96 }, { l: "Sep 15", v: 82 }, { l: "Oct 6", v: 91 }],
  All: [{ l: "1st yr", v: 92 }, { l: "2nd yr", v: 89 }, { l: "3rd yr", v: 86 }, { l: "4th yr", v: 93 }],
};

function Count({ to }: { to: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  const seen = useInView(ref, { once: true, amount: 0.6 });
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!seen) return;
    const c = animate(n, to, { duration: 0.9, ease: [0.22, 1, 0.36, 1], onUpdate: (x) => setN(x) });
    return () => c.stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seen, to]);
  return <span ref={ref}>{n.toFixed(1)}</span>;
}

export default function Reports() {
  const [period, setPeriod] = useState<Period>("Week");
  const rows = DATA[period];
  const avg = Math.round((rows.reduce((a, r) => a + r.v, 0) / rows.length) * 10) / 10;
  const chartRef = useRef<HTMLDivElement>(null);
  const inView = useInView(chartRef, { once: true, amount: 0.4 });
  const ref = useRef<HTMLElement>(null);
  const t = useFrameTop(ref);
  const copyY = useDepth(t, 1.12, { phase: "in" });
  const chartY = useDepth(t, 1.34, { phase: "in" });

  return (
    <section ref={ref} id="reports" className="h2-reports" data-rail="Reports">
      <div className="h2-reports-inner">
        <motion.div className="h2-reports-copy" style={{ y: copyY }}>
          <p className="h3-kicker"><b className="h3-kn">06</b>Reports &amp; analytics</p>
          <h2 className="h2-h2 h2-mb"><BlurIn text="Need a report?" /><br /><BlurIn as="em" text="It’s already made." delay={0.3} /></h2>
          <p className="h2-reports-lede">
            Pick a period and the report is built from the saved records. Print it, download it as Excel, or send it straight to the department head.
          </p>
          <div className="h2-exports" aria-hidden="true">
            <span><Icon name="printer" size={20} />Print</span>
            <span><Icon name="sheet" size={20} />Excel (.xlsx)</span>
            <span><Icon name="send" size={20} />Send to department head</span>
          </div>
        </motion.div>

        <motion.div style={{ y: chartY }}>
        <Tilt className="h2-chart-card"><div ref={chartRef}>
          <div className="h2-periods" role="tablist" aria-label="Report period (sample data)">
            {PERIODS.map((x) => (
              <button key={x} role="tab" aria-selected={x === period} className={x === period ? "is-on" : ""} onClick={() => setPeriod(x)}>
                {x}
                {x === period && <motion.i layoutId="h2-period-pill" className="h2-period-pill" transition={{ type: "spring", stiffness: 420, damping: 34 }} />}
              </button>
            ))}
          </div>
          <div className="h2-chart-head">
            <div>
              <small>Average attendance</small>
              <b><Count to={avg} />%</b>
            </div>
            <span className="h2-sample">Sample data</span>
          </div>
          <div className="h2-bars">
            {rows.map((r, i) => (
              <div key={`${period}-${r.l}`} className="h2-bar">
                <div className="h2-bar-track">
                  <motion.i
                    className={r.v < 85 ? "is-low" : ""}
                    initial={{ height: "0%" }}
                    animate={{ height: inView ? `${r.v}%` : "0%" }}
                    transition={{ delay: 0.08 * i, duration: 0.8, ease: [0.22, 1, 0.36, 1] }}
                  />
                </div>
                <b>{r.v}%</b>
                <small>{r.l}</small>
              </div>
            ))}
          </div>
        </div></Tilt>
        </motion.div>
      </div>
    </section>
  );
}
