import { motion, useMotionTemplate, useTransform } from "framer-motion";
import { useRef } from "react";
import { Pin } from "./Pin";
import { useStage } from "./useStage";

/*
 * Typographic break: one huge word fills in from outline to solid as you
 * scroll, while the page turns from night navy to paper.
 */
export default function BigWord() {
  const ref = useRef<HTMLElement>(null);
  const { p, cover, still } = useStage(ref, 1, { covered: true, lead: true });
  const radius = useTransform(p, [0.04, 0.42], [0, 75]);
  const reveal = useMotionTemplate`circle(${radius}% at 50% 50%)`;
  const fill = useTransform(p, [0.12, 0.7], [100, 0]);
  const clip = useMotionTemplate`inset(0 ${fill}% 0 0)`;
  const scale = useTransform(p, [0, 0.7], [0.86, 1]);
  // while the camera pans to the cork board, the word lags behind its page (depth)
  const x = useTransform([p, cover], ([v, c]: number[]) => `${(2 - 4 * v + 16 * (c < 0.5 ? 2 * c * c : 1 - Math.pow(-2 * c + 2, 2) / 2)).toFixed(3)}vw`);
  const subO = useTransform(p, [0.55, 0.75], [0, 1]);
  const subY = useTransform(p, [0.55, 0.75], [30, 0]);

  return (
    <section ref={ref} className={`h2-stage h2-big${still ? " is-still" : " h3-lead"}`} aria-label="Organized">
      <Pin cover={cover} exit="pan">
        <motion.div className="h2-big-paper" style={{ clipPath: reveal }} aria-hidden="true" />
        <p className="h2-big-top">By class · By date · By student</p>
        <motion.div className="h2-big-word" style={{ scale, x }} aria-hidden="true">
          <span className="h2-big-outline h2-mb">organized.</span>
          <motion.span className="h2-big-solid" style={{ clipPath: clip }}>organized.</motion.span>
        </motion.div>
        <motion.p className="h2-big-sub" style={{ opacity: subO, y: subY }}>
          Every roll call is saved to one database the moment the instructor taps <b>Save</b>. Nothing to pass around, nothing to retype, nothing to lose.
        </motion.p>
      </Pin>
    </section>
  );
}
