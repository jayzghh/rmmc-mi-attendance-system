import { useCallback, useEffect, useRef } from "react";
import { ArrowDownRight, ArrowRight, BarChart3, Check, ClipboardCheck, ShieldCheck, Users } from "lucide-react";
import { Link } from "react-router-dom";
import { TransitionLink } from "@/lib/view-transition";
import "./story.css";

const SCHOOL_URL =
  "https://cdn.builder.io/api/v1/image/assets%2Fc31cf18df1f543eebfa0d17130f8be9b%2F6198a053a4aa42efa3425595530b68b4?format=webp&width=800&height=1200";
const PEOPLE_URL = "/step-left.png";
const WORKFLOW_PEOPLE_URL = `${import.meta.env.BASE_URL}workspace-students.png`;
const WORKFLOW_SCREENSHOT_URL = `${import.meta.env.BASE_URL}attendance-workflow.png`;
const SEAL_URL =
  "https://cdn.builder.io/api/v1/image/assets%2Fc31cf18df1f543eebfa0d17130f8be9b%2F2c2392d1e5eb4e87828a2c1080871f85?format=webp&width=800&height=1200";
const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri"];
const BARS = [58, 76, 64, 88, 70];
const SCENE_COUNT = 4;

function clamp(value: number, min = 0, max = 1) {
  return Math.min(max, Math.max(min, value));
}

function smoothstep(value: number) {
  const t = clamp(value);
  return t * t * (3 - 2 * t);
}

function useStoryProgress(ref: React.RefObject<HTMLElement>) {
  useEffect(() => {
    const root = ref.current;
    if (!root) return;

    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const compact = window.matchMedia("(max-width: 767px)");
    const frames = Array.from(root.querySelectorAll<HTMLElement>("[data-story-frame]"));
    let animationFrame = 0;

    const update = () => {
      animationFrame = 0;
      const staticMode = reducedMotion.matches || compact.matches;
      root.classList.toggle("hp-story-static", staticMode);

      if (staticMode) {
        root.dataset.activeScene = "0";
        frames.forEach((frame) => {
          frame.inert = false;
          frame.setAttribute("aria-hidden", "false");
        });
        return;
      }

      const scrollRange = Math.max(1, root.offsetHeight - window.innerHeight);
      const progress = clamp(-root.getBoundingClientRect().top / scrollRange);
      const position = progress * SCENE_COUNT;
      const activeScene = Math.min(SCENE_COUNT - 1, Math.floor(position));
      root.dataset.activeScene = String(activeScene);
      root.style.setProperty("--story-progress", progress.toFixed(4));

      frames.forEach((frame, index) => {
        const localProgress = position - index;
        const entering = index === 0
          ? 1
          : smoothstep((localProgress + (index === 3 ? 0.04 : 0.28)) / 0.44);
        const workspaceLeaving = index === 2;
        const leaving = index === SCENE_COUNT - 1
          ? 1
          : 1 - smoothstep((localProgress - (workspaceLeaving ? 0.96 : 0.72)) / (workspaceLeaving ? 0.4 : 0.38));
        const visible = entering * leaving;
        const reveal = index === 0 ? 1 : clamp((localProgress + 0.3) / 0.44);

        frame.style.setProperty("--story-alpha", visible.toFixed(3));
        frame.style.setProperty("--story-copy-x", `${((0.5 - localProgress) * 210).toFixed(1)}px`);
        frame.style.setProperty("--story-copy-y", `${((1 - entering) * 68 - (1 - leaving) * 78).toFixed(1)}px`);
        frame.style.setProperty("--story-art-y", `${((0.5 - localProgress) * -48).toFixed(1)}px`);
        frame.style.setProperty("--story-scale", (1.04 - localProgress * 0.055).toFixed(3));
        frame.style.setProperty("--story-mask", `${((1 - reveal) * 100).toFixed(1)}%`);
        if (index === 2) {
          const flightProgress = clamp((localProgress + 0.14) / 0.9);
          const approach = smoothstep(flightProgress);
          const spiralAngle = Math.PI * 2 * 1.2 * flightProgress;
          const spiralRadius = 112 * Math.pow(1 - flightProgress, 0.9);
          const residualSpin = Math.pow(1 - approach, 1.25);
          const clipInset = 36 * (1 - smoothstep(flightProgress / 0.9));

          frame.style.setProperty("--workflow-screen-x", `${(-166 * (1 - approach) + Math.sin(spiralAngle) * spiralRadius).toFixed(1)}px`);
          frame.style.setProperty("--workflow-screen-y", `${(-126 * (1 - approach) + (1 - Math.cos(spiralAngle)) * spiralRadius * 0.38).toFixed(1)}px`);
          frame.style.setProperty("--workflow-screen-z", `${(-560 * (1 - approach)).toFixed(1)}px`);
          frame.style.setProperty("--workflow-screen-scale", (0.08 + approach * 0.92).toFixed(3));
          frame.style.setProperty("--workflow-screen-yaw", `${(650 * residualSpin).toFixed(1)}deg`);
          frame.style.setProperty("--workflow-screen-pitch", `${(-430 * Math.pow(1 - approach, 1.15)).toFixed(1)}deg`);
          frame.style.setProperty("--workflow-screen-roll", `${(190 * Math.pow(1 - approach, 1.4)).toFixed(1)}deg`);
          frame.style.setProperty("--workflow-screen-clip", `inset(${clipInset.toFixed(1)}% ${clipInset.toFixed(1)}% ${clipInset.toFixed(1)}% ${clipInset.toFixed(1)}% round 8px)`);
          frame.style.setProperty("--workflow-students-y", `${(24 * (1 - approach)).toFixed(1)}px`);
          frame.style.setProperty("--workflow-students-scale", (0.97 + approach * 0.03).toFixed(3));
        }

        const isActive = index === activeScene;
        frame.inert = !isActive;
        frame.setAttribute("aria-hidden", String(!isActive));
      });
    };

    const scheduleUpdate = () => {
      if (!animationFrame) animationFrame = window.requestAnimationFrame(update);
    };

    update();
    window.addEventListener("scroll", scheduleUpdate, { passive: true });
    window.addEventListener("resize", scheduleUpdate, { passive: true });
    reducedMotion.addEventListener("change", scheduleUpdate);
    compact.addEventListener("change", scheduleUpdate);

    return () => {
      window.removeEventListener("scroll", scheduleUpdate);
      window.removeEventListener("resize", scheduleUpdate);
      reducedMotion.removeEventListener("change", scheduleUpdate);
      compact.removeEventListener("change", scheduleUpdate);
      if (animationFrame) window.cancelAnimationFrame(animationFrame);
    };
  }, [ref]);
}

function AnalyticsPreview() {
  return (
    <div className="hp-sequence-analytics" aria-label="Illustrative weekly attendance chart">
      <div className="hp-sequence-analytics-head">
        <span className="hp-sequence-board-mark"><BarChart3 size={17} /></span>
        <span><small>ADMINISTRATOR VIEW</small><b>Attendance overview</b></span>
        <span className="hp-sequence-live-label">ILLUSTRATIVE</span>
      </div>
      <div className="hp-sequence-chart-grid" aria-hidden="true" />
      <div className="hp-sequence-chart">
        {BARS.map((height, index) => (
          <div className="hp-sequence-bar" key={DAYS[index]}>
            <span style={{ height: `${height}%`, "--bar-index": index } as React.CSSProperties} />
            <small>{DAYS[index]}</small>
          </div>
        ))}
      </div>
      <p className="hp-sequence-disclaimer">Illustrative preview · sign in to view live analytics</p>
    </div>
  );
}

function StoryFrame({ index, children }: { index: number; children: React.ReactNode }) {
  return (
    <article
      className={`hp-story-frame hp-story-frame-${index + 1}`}
      data-story-frame
      aria-hidden={index !== 0}
      style={index === 0 ? {
        "--story-alpha": 1,
        "--story-copy-x": "0px",
        "--story-art-y": "0px",
        "--story-scale": 1,
        "--story-mask": "0%",
      } as React.CSSProperties : undefined}
    >
      {children}
    </article>
  );
}

function StorySequence() {
  const ref = useRef<HTMLElement>(null);
  useStoryProgress(ref);

  return (
    <section id="how-it-works" ref={ref} className="hp-story-sequence" data-active-scene="0">
      <div className="hp-story-pin">
        <div className="hp-story-grain" aria-hidden="true" />
        <div className="hp-story-frame-stack">
          <StoryFrame index={0}>
            <div className="hp-story-campus" style={{ backgroundImage: `url(${SCHOOL_URL})` }} />
            <div className="hp-story-campus-shade" />
            <div className="hp-story-copy hp-story-copy-intro">
              <p className="hp-sequence-eyebrow">RAMON MAGSAYSAY MEMORIAL COLLEGES - MI</p>
              <h2>Attendance,<br /><span>in context.</span></h2>
              <p className="hp-sequence-summary">A shared view of class attendance — from the room where it happens to the people responsible for its records.</p>
              <span className="hp-sequence-cue"><ArrowDownRight size={16} /> SCROLL TO FOLLOW THE RECORD</span>
            </div>
            <p className="hp-story-photo-credit">RMMC-MI · ATTENDANCE MONITORING SYSTEM</p>
          </StoryFrame>

          <StoryFrame index={1}>
            <div className="hp-story-photo-wash" />
            <div className="hp-story-copy">
              <p className="hp-sequence-eyebrow">01 / RECORD · IN THE CLASSROOM</p>
              <h2>Start with<br /><span>the roll call.</span></h2>
              <p className="hp-sequence-summary">Instructors take attendance on a phone or laptop, right in the room, for the classes assigned to them.</p>
              <ol className="hp-rollcall-steps">
                <li><span className="hp-mark hp-mark-p">1</span><div><b>Open your class</b><small>Pick the subject and set from your teaching load.</small></div></li>
                <li><span className="hp-mark hp-mark-l">2</span><div><b>Tap who is here</b><small>Tap a name for present. Choose Late when a student comes in after the bell.</small></div></li>
                <li><span className="hp-mark hp-mark-a">3</span><div><b>Save</b><small>Each student&apos;s %, absences and your reports update at once.</small></div></li>
              </ol>
            </div>
            <div className="hp-story-people">
              <img src={PEOPLE_URL} alt="RMMC-MI students learning together" loading="lazy" />
            </div>
            <div className="hp-story-frame-count">01 <i /> 03</div>
          </StoryFrame>

          <StoryFrame index={2}>
            <div className="hp-story-copy">
              <p className="hp-sequence-eyebrow">02 / MONITOR · ONE SHARED WORKSPACE</p>
              <h2>Records,<br /><span>connected.</span></h2>
              <p className="hp-sequence-summary">Classes, students and every saved roll call sit in one place for the department — not in separate notebooks.</p>
              <ul className="hp-sequence-feature-list hp-marked-list">
                <li><span className="hp-mark hp-mark-p" aria-hidden="true" />Every class and student, filtered by year and set</li>
                <li><span className="hp-mark hp-mark-l" aria-hidden="true" />Attendance history by date, kept for the whole term</li>
                <li><span className="hp-mark hp-mark-a" aria-hidden="true" />Every change written in the audit log</li>
              </ul>
              <TransitionLink to="/login" className="hp-sequence-link">Explore the workspace <ArrowRight size={16} /></TransitionLink>
            </div>
            <div className="hp-story-art">
              <div className="hp-story-workspace-art">
                <div className="hp-workspace-flight">
                  <div className="hp-workspace-screen">
                    <img src={WORKFLOW_SCREENSHOT_URL} alt="Instructor attendance workflow showing class attendance records" loading="lazy" />
                  </div>
                </div>
                <img className="hp-workspace-students" src={WORKFLOW_PEOPLE_URL} alt="RMMC-MI students presenting the attendance workflow" loading="lazy" />
              </div>
            </div>
            <div className="hp-story-frame-count">02 <i /> 03</div>
          </StoryFrame>

          <StoryFrame index={3}>
            <div className="hp-story-copy">
              <p className="hp-sequence-eyebrow">03 / ANALYZE · FOR ACADEMIC REVIEW</p>
              <h2>Patterns,<br /><span>in view.</span></h2>
              <p className="hp-sequence-summary">Department heads see which classes are slipping and which students are close to being dropped.</p>
              <ul className="hp-sequence-feature-list hp-marked-list">
                <li><span className="hp-mark hp-mark-p" aria-hidden="true" />Reports for one date, a week, a month or any range</li>
                <li><span className="hp-mark hp-mark-l" aria-hidden="true" />Print, save as PDF, or open in Excel</li>
                <li><span className="hp-mark hp-mark-a" aria-hidden="true" />Students near the absence limit, per subject</li>
              </ul>
              <TransitionLink to="/login" className="hp-sequence-link">View live analytics <ArrowRight size={16} /></TransitionLink>
            </div>
            <div className="hp-story-art hp-story-analytics-art"><AnalyticsPreview /></div>
            <div className="hp-story-frame-count">03 <i /> 03</div>
          </StoryFrame>
        </div>

        <div className="hp-story-progress" aria-hidden="true"><span /></div>
        <span className="hp-story-wordmark" aria-hidden="true">RMMC — MI <i /> ATTENDANCE INTELLIGENCE</span>
      </div>
    </section>
  );
}

const SYSTEM_STAGE_COUNT = 4;

function useSystemProgress(ref: React.RefObject<HTMLElement>) {
  useEffect(() => {
    const root = ref.current;
    if (!root) return;

    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const compact = window.matchMedia("(max-width: 767px)");
    const stages = Array.from(root.querySelectorAll<HTMLElement>("[data-system-stage]"));
    let animationFrame = 0;

    const update = () => {
      animationFrame = 0;
      const staticMode = reducedMotion.matches || compact.matches;
      root.classList.toggle("hp-system-static", staticMode);

      if (staticMode) {
        stages.forEach((stage) => {
          stage.inert = false;
          stage.setAttribute("aria-hidden", "false");
        });
        return;
      }

      const scrollRange = Math.max(1, root.offsetHeight - window.innerHeight);
      const progress = clamp(-root.getBoundingClientRect().top / scrollRange);
      const position = progress * SYSTEM_STAGE_COUNT;
      const activeStage = Math.min(SYSTEM_STAGE_COUNT - 1, Math.floor(position));
      root.dataset.activeStage = String(activeStage);
      root.style.setProperty("--system-progress", progress.toFixed(4));
      const stageCount = root.querySelector<HTMLElement>("[data-system-stage-count]");
      if (stageCount) stageCount.textContent = `0${activeStage + 1} / 04`;
      root.querySelectorAll<HTMLElement>("[data-system-progress-step]").forEach((step, index) => {
        step.style.setProperty("--system-step-fill", clamp(position - index).toFixed(3));
        step.classList.toggle("is-current", index === activeStage);
      });

      stages.forEach((stage, index) => {
        const localProgress = position - index;
        const entering = smoothstep((localProgress + 0.18) / 0.42);
        const leaving = index === SYSTEM_STAGE_COUNT - 1
          ? 1
          : 1 - smoothstep((localProgress - 0.76) / 0.38);
        const visible = entering * leaving;
        const depthY = ((0.5 - localProgress) * -88).toFixed(1);
        const visualY = ((0.5 - localProgress) * -34).toFixed(1);

        stage.style.setProperty("--system-enter", entering.toFixed(3));
        stage.style.setProperty("--system-alpha", visible.toFixed(3));
        stage.style.setProperty("--system-copy-opacity", Math.min(1, entering * 1.4).toFixed(3));
        stage.style.setProperty("--system-title-y", `${((1 - entering) * 112).toFixed(1)}%`);
        stage.style.setProperty("--system-visual-mask", `${((1 - entering) * 15).toFixed(1)}%`);
        stage.style.setProperty("--system-copy-y", `${((1 - entering) * 44 - (1 - leaving) * 38).toFixed(1)}px`);
        stage.style.setProperty("--system-depth-y", `${depthY}px`);
        stage.style.setProperty("--system-visual-y", `${visualY}px`);
        stage.style.setProperty("--system-visual-scale", (1.04 - localProgress * 0.025).toFixed(3));
        stage.style.setProperty("--system-role-y", `${((1 - entering) * 20).toFixed(1)}px`);
        stage.style.setProperty("--system-role-second-y", `${((1 - entering) * 32).toFixed(1)}px`);
        stage.style.setProperty("--system-stage-progress", clamp(localProgress).toFixed(3));
        stage.inert = index !== activeStage;
        stage.setAttribute("aria-hidden", String(index !== activeStage));

        if (index === 1) {
          const activeStep = Math.min(3, Math.floor(clamp(localProgress) * 4));
          stage.style.setProperty("--system-active-step", String(activeStep));
          stage.style.setProperty("--system-step-progress", clamp(localProgress * 4 - activeStep).toFixed(3));
          stage.querySelectorAll<HTMLElement>("[data-system-step]").forEach((step, stepIndex) => {
            step.dataset.active = String(stepIndex === activeStep);
          });
        }
      });
    };

    const scheduleUpdate = () => {
      if (!animationFrame) animationFrame = window.requestAnimationFrame(update);
    };

    update();
    window.addEventListener("scroll", scheduleUpdate, { passive: true });
    window.addEventListener("resize", scheduleUpdate, { passive: true });
    reducedMotion.addEventListener("change", scheduleUpdate);
    compact.addEventListener("change", scheduleUpdate);

    return () => {
      window.removeEventListener("scroll", scheduleUpdate);
      window.removeEventListener("resize", scheduleUpdate);
      reducedMotion.removeEventListener("change", scheduleUpdate);
      compact.removeEventListener("change", scheduleUpdate);
      if (animationFrame) window.cancelAnimationFrame(animationFrame);
    };
  }, [ref]);
}

function SystemStage({ index, children }: { index: number; children: React.ReactNode }) {
  return (
    <article
      className={`hp-system-stage hp-system-stage-${index + 1}`}
      data-system-stage
      aria-hidden={index !== 0}
      style={index === 0 ? {
        "--system-enter": 1,
        "--system-alpha": 1,
        "--system-copy-opacity": 1,
        "--system-title-y": "0%",
        "--system-visual-mask": "0%",
        "--system-copy-y": "0px",
        "--system-depth-y": "0px",
        "--system-visual-y": "0px",
        "--system-visual-scale": 1,
        "--system-role-y": "0px",
        "--system-role-second-y": "0px",
      } as React.CSSProperties : undefined}
    >
      {children}
    </article>
  );
}

function SystemExplanation() {
  const ref = useRef<HTMLElement>(null);
  useSystemProgress(ref);

  return (
    <section id="features" ref={ref} className="hp-system-explainer" data-active-stage="0">
      <div className="hp-system-pin">
        <div className="hp-system-ambient" aria-hidden="true" />
        <div className="hp-system-topline">
          <span>RMMC-MI <i /> SYSTEM GUIDE</span>
          <span className="hp-system-stage-count" data-system-stage-count>01 / 04</span>
        </div>
        <div className="hp-system-progress" aria-hidden="true">
          {Array.from({ length: SYSTEM_STAGE_COUNT }, (_, index) => (
            <span data-system-progress-step key={index}>
              <i />
            </span>
          ))}
        </div>
        <div className="hp-system-stage-stack">
          <SystemStage index={0}>
            <div className="hp-system-backdrop" aria-hidden="true">PURPOSE</div>
            <div className="hp-system-copy">
              <p className="hp-sequence-eyebrow"><b>01</b> / THE PURPOSE</p>
              <h2>
                <span className="hp-system-title-line"><span>Understand</span></span>
                <span className="hp-system-title-line"><span>the <em>System.</em></span></span>
              </h2>
              <p className="hp-system-description">
                Instructors record and manage attendance digitally. Authorized administrators organize class information, review attendance records, and access available reports and analytics.
              </p>
            </div>
            <div className="hp-system-visual hp-system-purpose-visual">
              <div className="hp-system-visual-label"><ClipboardCheck size={15} /> ONE SHARED ATTENDANCE RECORD</div>
              <div className="hp-system-purpose-image">
                <img src={WORKFLOW_SCREENSHOT_URL} alt="Attendance records displayed in the RMMC-MI workspace" loading="lazy" />
              </div>
              <div className="hp-system-purpose-caption"><span>RECORD</span><i /><span>REVIEW</span><i /><span>REPORT</span></div>
            </div>
          </SystemStage>

          <SystemStage index={1}>
            <div className="hp-system-backdrop" aria-hidden="true">FLOW</div>
            <div className="hp-system-copy">
              <p className="hp-sequence-eyebrow"><b>02</b> / HOW IT WORKS</p>
              <h2>
                <span className="hp-system-title-line"><span>From setup</span></span>
                <span className="hp-system-title-line"><span>to <em>insight.</em></span></span>
              </h2>
              <p className="hp-system-description">
                Class information provides the structure for recording attendance and reviewing the resulting records.
              </p>
            </div>
            <div className="hp-system-visual hp-system-flow-visual">
              <div className="hp-system-flow-heading"><span>THE RECORD, STEP BY STEP</span><b>01 — 04</b></div>
              <div className="hp-system-flow-line"><i /></div>
              <ol className="hp-system-flow-list">
                <li data-system-step="0" data-active="true">
                  <span className="hp-system-flow-index">01</span>
                  <span><b>Set up the class</b><small>Administrator organizes classes, subjects, and student lists.</small></span>
                  <i />
                </li>
                <li data-system-step="1" data-active="false">
                  <span className="hp-system-flow-index">02</span>
                  <span><b>Open an assigned subject</b><small>Instructor works from their assigned classes and subjects.</small></span>
                  <i />
                </li>
                <li data-system-step="2" data-active="false">
                  <span className="hp-system-flow-index">03</span>
                  <span><b>Record the roll call</b><small>Instructor records attendance for the class and date.</small></span>
                  <i />
                </li>
                <li data-system-step="3" data-active="false">
                  <span className="hp-system-flow-index">04</span>
                  <span><b>Review available records</b><small>The system saves attendance records for review; available records inform reports and analytics.</small></span>
                  <i />
                </li>
              </ol>
            </div>
          </SystemStage>

          <SystemStage index={2}>
            <div className="hp-system-backdrop" aria-hidden="true">ACCESS</div>
            <div className="hp-system-copy">
              <p className="hp-sequence-eyebrow"><b>03</b> / HOW TO USE IT</p>
              <h2>
                <span className="hp-system-title-line"><span>One system.</span></span>
                <span className="hp-system-title-line"><span>Clear <em>roles.</em></span></span>
              </h2>
              <p className="hp-system-description">
                Sign in with a username or email and password, or with Google. New accounts complete the required profile setup before entering the appropriate workspace.
              </p>
            </div>
            <div className="hp-system-visual hp-system-roles-visual">
              <div className="hp-system-role-path">
                <span className="hp-system-role-mark"><Users size={17} /></span>
                <div>
                  <p>INSTRUCTOR</p>
                  <h3>Assigned classes</h3>
                  <ul>
                    <li>Select an assigned class or subject.</li>
                    <li>Record attendance for the appropriate date.</li>
                    <li>Submit and review available attendance records.</li>
                  </ul>
                  <Link to="/instructor">Instructor workspace <ArrowRight size={15} /></Link>
                </div>
              </div>
              <div className="hp-system-role-path">
                <span className="hp-system-role-mark"><ShieldCheck size={17} /></span>
                <div>
                  <p>ADMINISTRATOR</p>
                  <h3>Institution overview</h3>
                  <ul>
                    <li>Organize class and student information.</li>
                    <li>Review attendance records across classes.</li>
                    <li>Access available reports and analytics.</li>
                  </ul>
                  <Link to="/dashboard">Admin dashboard <ArrowRight size={15} /></Link>
                </div>
              </div>
            </div>
          </SystemStage>

          <SystemStage index={3}>
            <div className="hp-system-backdrop" aria-hidden="true">CONTEXT</div>
            <div className="hp-system-copy">
              <p className="hp-sequence-eyebrow"><b>04</b> / LIMITATIONS & CONSIDERATIONS</p>
              <h2>
                <span className="hp-system-title-line"><span>Reliable records</span></span>
                <span className="hp-system-title-line"><span>need <em>care.</em></span></span>
              </h2>
              <p className="hp-system-description">
                These are practical considerations for digital attendance systems—not confirmed defects in this implementation.
              </p>
            </div>
            <div className="hp-system-visual hp-system-limits-visual">
              <p className="hp-system-limits-label">GOOD PRACTICE / REAL-WORLD CONDITIONS</p>
              <ul>
                <li><span>01</span><p>Cloud-based functions may require internet access.</p></li>
                <li><span>02</span><p>Incorrect or outdated class and student details affect record accuracy.</p></li>
                <li><span>03</span><p>Instructors need to record attendance correctly and consistently.</p></li>
                <li><span>04</span><p>Users need suitable permissions and basic system training.</p></li>
                <li><span>05</span><p>Availability and data security depend on sound technical maintenance and configuration.</p></li>
                <li><span>06</span><p>Reports can only be as reliable as the attendance records entered.</p></li>
              </ul>
            </div>
          </SystemStage>
        </div>
        <div className="hp-system-footline" aria-hidden="true"><span>RMMC-MI · ATTENDANCE MONITORING SYSTEM</span><span>SCROLL TO CONTINUE</span></div>
      </div>
    </section>
  );
}

function ClosingSeal() {
  const controlRef = useRef<HTMLSpanElement>(null);
  const imageRef = useRef<HTMLImageElement>(null);
  const angleRef = useRef(0);
  const dragRef = useRef<{ pointerId: number; startX: number; startY: number; active: boolean } | null>(null);
  const frameRef = useRef(0);

  const rotate = useCallback((degrees: number) => {
    angleRef.current = ((angleRef.current + degrees) % 360 + 360) % 360;
    imageRef.current?.style.setProperty("--closing-seal-angle", `${angleRef.current.toFixed(2)}deg`);
  }, []);

  useEffect(() => {
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    let previousTime = 0;

    const tick = (time: number) => {
      if (previousTime && !reducedMotion.matches && !dragRef.current?.active) {
        rotate(Math.min(time - previousTime, 50) * (360 / 22000));
      }
      previousTime = time;
      frameRef.current = window.requestAnimationFrame(tick);
    };

    const start = () => {
      previousTime = 0;
      if (!reducedMotion.matches && !frameRef.current) {
        frameRef.current = window.requestAnimationFrame(tick);
      }
    };
    const stop = () => {
      if (frameRef.current) window.cancelAnimationFrame(frameRef.current);
      frameRef.current = 0;
      previousTime = 0;
    };
    const onMotionPreferenceChange = () => {
      stop();
      start();
    };

    start();
    reducedMotion.addEventListener("change", onMotionPreferenceChange);
    return () => {
      stop();
      reducedMotion.removeEventListener("change", onMotionPreferenceChange);
    };
  }, [rotate]);

  const handlePointerDown = useCallback((event: React.PointerEvent<HTMLSpanElement>) => {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      active: false,
    };
  }, []);

  const handlePointerMove = useCallback((event: PointerEvent) => {
    const control = controlRef.current;
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) {
      if (event.pointerType !== "touch" && !window.matchMedia("(prefers-reduced-motion: reduce)").matches && control?.matches(":hover")) {
        const bounds = control.getBoundingClientRect();
        const x = (event.clientX - bounds.left) / bounds.width - 0.5;
        const y = (event.clientY - bounds.top) / bounds.height - 0.5;
        control.style.setProperty("--closing-seal-tilt-x", `${(-y * 10).toFixed(1)}deg`);
        control.style.setProperty("--closing-seal-tilt-y", `${(x * 10).toFixed(1)}deg`);
        control.style.setProperty("--closing-seal-depth", "12px");
      }
      return;
    }

    const deltaX = event.clientX - drag.startX;
    const deltaY = event.clientY - drag.startY;
    if (!drag.active && Math.abs(deltaX) > 4 && Math.abs(deltaX) > Math.abs(deltaY) * 1.15) {
      drag.active = true;
      control?.classList.add("hp-closing-seal-dragging");
    }
    if (!drag.active) return;
    rotate((event.clientX - drag.startX) * 0.8);
    drag.startX = event.clientX;
  }, [rotate]);

  const handlePointerEnd = useCallback((event: PointerEvent) => {
    if (dragRef.current?.pointerId !== event.pointerId) return;
    dragRef.current = null;
    controlRef.current?.classList.remove("hp-closing-seal-dragging");
  }, []);

  const handlePointerLeave = useCallback(() => {
    const control = controlRef.current;
    if (dragRef.current?.active) return;
    control?.style.setProperty("--closing-seal-tilt-x", "0deg");
    control?.style.setProperty("--closing-seal-tilt-y", "0deg");
    control?.style.setProperty("--closing-seal-depth", "0px");
  }, []);

  const handleKeyDown = useCallback((event: React.KeyboardEvent<HTMLSpanElement>) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    rotate(event.key === "ArrowRight" ? 12 : -12);
  }, [rotate]);

  useEffect(() => {
    window.addEventListener("pointermove", handlePointerMove);
    window.addEventListener("pointerup", handlePointerEnd);
    window.addEventListener("pointercancel", handlePointerEnd);
    return () => {
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", handlePointerEnd);
      window.removeEventListener("pointercancel", handlePointerEnd);
    };
  }, [handlePointerEnd, handlePointerMove]);

  return (
    <div className="hp-story-seal">
      <span
        ref={controlRef}
        className="hp-closing-seal-control"
        tabIndex={0}
        role="group"
        aria-label="Interactive RMMC-MI seal. Drag horizontally or use the left and right arrow keys to rotate."
        aria-keyshortcuts="ArrowLeft ArrowRight"
        onKeyDown={handleKeyDown}
        onPointerDown={handlePointerDown}
        onPointerLeave={handlePointerLeave}
      >
        <img ref={imageRef} src={SEAL_URL} alt="Ramon Magsaysay Memorial Colleges seal" draggable={false} />
      </span>
    </div>
  );
}

function Closing() {
  return (
    <>
      <section className="hp-story-closing">
        <div>
          <p className="hp-sequence-eyebrow">Ramon Magsaysay Memorial Colleges - MI</p>
          <h2>Every record<br /><span>has a bigger picture.</span></h2>
          <p>Join instructors and administrators keeping dependable, research-ready attendance records.</p>
          <div className="hp-story-closing-actions">
            <TransitionLink to="/login">Get started <ArrowRight size={16} /></TransitionLink>
            <a href="#features">Explore the system</a>
          </div>
        </div>
        <ClosingSeal />
      </section>
      <footer className="hp-story-footer">
        <Link to="/" className="hp-story-footer-brand"><img src={SEAL_URL} alt="" /><span><b>RMMC-MI</b><small>Attendance Intelligence System</small></span></Link>
        <span>Ramon Magsaysay Memorial Colleges - MI</span>
        <a href="#top" onClick={(event) => {
          event.preventDefault();
          window.scrollTo({ top: 0, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
        }}>Back to top <ArrowRight size={14} /></a>
      </footer>
    </>
  );
}

export default function StorySections() {
  return (
    <div className="hp-story-world">
      <StorySequence />
      <SystemExplanation />
      <Closing />
    </div>
  );
}
