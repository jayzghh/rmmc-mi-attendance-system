import type { DayPart } from "@/lib/daypart";

/** What Hoot (the campus buddy) can say. Pure data + helpers, no React. */
export type Personality = "cheerful" | "professional" | "chill";
export type BuddyRole = "admin" | "instructor";

export const PERSONALITY_LABEL: Record<Personality, string> = {
  cheerful: "Cheerful",
  professional: "Professional",
  chill: "Chill",
};

export interface BuddyFacts {
  /** Admin: class sessions today still waiting on instructors. */
  pendingClasses?: number;
  /** Admin: students flagged by the early-warning monitor. */
  atRiskStudents?: number;
  /** Admin: missed class days found by the early-warning monitor. */
  missedClasses?: number;
  /** Instructor: classes that already started today with nothing recorded (e.g. "IT 101 (Set A)"). */
  pendingToday?: string[];
  /** Instructor: next class starting within 30 minutes. */
  upcoming?: { label: string; time: string } | null;
  /** Instructor: number of assigned classes. */
  classCount?: number;
}

export interface BuddyLine {
  id: string;
  text: string;
  /** Reminders point somewhere useful. */
  link?: { to: string; label: string };
  kind: "greet" | "reminder" | "tip" | "poke" | "shift";
}

type Bank = Record<Personality, string[]>;

const GREET: Record<DayPart, Bank> = {
  morning: {
    cheerful: ["Good morning, {name}! ☀️ Fresh day, fresh attendance!", "Rise and shine, {name}! I already had my coffee. Hoo-hoo!"],
    professional: ["Good morning, {name}. Here is your overview for today.", "Good morning, {name}. Everything is ready for today."],
    chill: ["Morning, {name}. Still waking up too, honestly.", "Hey {name}. Coffee first, then attendance. Deal?"],
  },
  noon: {
    cheerful: ["Good afternoon, {name}! Halfway there, you're doing great!", "Hi {name}! Sun's high and so is my energy!"],
    professional: ["Good afternoon, {name}. Here is where things stand.", "Good afternoon, {name}. Today's data is up to date."],
    chill: ["Afternoon, {name}. Nice and sunny out here.", "Yo {name}. Lunch done? Let's check things quick."],
  },
  night: {
    cheerful: ["Good evening, {name}! 🌙 Night owl mode: ON!", "Evening, {name}! Owls love the night, so I'm at my best!"],
    professional: ["Good evening, {name}. Here is today's wrap-up.", "Good evening, {name}. Today's records are summarized below."],
    chill: ["Evening, {name}. Working late again, huh?", "Hey {name}. Quiet night. Let's keep it short."],
  },
};

const SHIFT: Record<DayPart, Bank> = {
  morning: {
    cheerful: ["The sun is up! Good morning again, {name}! 🌅"],
    professional: ["It is now morning. The scene has been updated."],
    chill: ["Oh, sunrise already. Time flies."],
  },
  noon: {
    cheerful: ["It's afternoon now! Keep it going, {name}!"],
    professional: ["It is now afternoon."],
    chill: ["Afternoon already. Sunglasses on. 😎"],
  },
  night: {
    cheerful: ["The stars are out! My favorite time! ✨"],
    professional: ["It is now evening."],
    chill: ["Night time. My shift, really."],
  },
};

const POKE: Bank = {
  cheerful: ["Hee hee, that tickles!", "Hoo-hoo! Hi again!", "You found me! 🦉", "Need anything? I'm right here!", "Boop! Back at you!"],
  professional: ["Yes, {name}?", "I'm here if you need a summary.", "Click the buttons on the left to get started.", "Noted."],
  chill: ["Hey, easy on the feathers.", "Sup.", "I'm awake, I'm awake.", "Still here. Still an owl.", "Nice click."],
};

const TIPS: Record<BuddyRole, Bank> = {
  admin: {
    cheerful: ["Tip: \"Open monitoring\" shows who hasn't submitted yet!", "Tip: The Early Warning page finds students who keep missing class!", "Tip: You can import a whole class list from Excel in Students!"],
    professional: ["Tip: Attendance Monitoring lists submissions per class in real time.", "Tip: Reports can be exported for any date range.", "Tip: Audit Logs record every important change."],
    chill: ["Tip: Monitoring page. That's where the action is.", "Tip: Excel import saves a lot of typing.", "Tip: Early Warning does the worrying for you."],
  },
  instructor: {
    cheerful: ["Tip: Pick a class and date below, then mark everyone in one go!", "Tip: You can mark the whole class Present first, then fix the few who aren't!", "Tip: Check Attendance History to see past sessions!"],
    professional: ["Tip: Save attendance first, then submit the report to the admin.", "Tip: My Alerts lists students who need follow-up.", "Tip: Subject Loads shows all your assigned classes."],
    chill: ["Tip: Mark all Present, then fix the rest. Easy.", "Tip: Don't forget to hit submit after saving.", "Tip: History page has your past sessions."],
  },
};

const REST: Bank = {
  cheerful: ["It's late! Don't forget to rest, okay? 💤"],
  professional: ["It is late. Remember to rest."],
  chill: ["It's late. Close the laptop soon, yeah?"],
};

function pick<T>(list: T[], seed: number): T {
  return list[Math.abs(seed) % list.length];
}

export function fill(text: string, vars: Record<string, string | number>): string {
  return text.replace(/\{(\w+)\}/g, (_, k: string) => (k in vars ? String(vars[k]) : `{${k}}`));
}

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);

export function greetLine(p: Personality, part: DayPart, name: string, seed = 0): BuddyLine {
  return { id: `greet-${part}`, kind: "greet", text: fill(pick(GREET[part][p], seed), { name }) };
}

export function shiftLine(p: Personality, part: DayPart, name: string): BuddyLine {
  return { id: `shift-${part}`, kind: "shift", text: fill(pick(SHIFT[part][p], 0), { name }) };
}

export function pokeLine(p: Personality, name: string, seed: number): BuddyLine {
  return { id: `poke-${seed}`, kind: "poke", text: fill(pick(POKE[p], seed), { name }) };
}

export function tipLine(p: Personality, role: BuddyRole, seed: number): BuddyLine {
  return { id: `tip-${role}-${seed % TIPS[role][p].length}`, kind: "tip", text: pick(TIPS[role][p], seed) };
}

/** Real-data reminders, most important first. Empty when there is nothing to remind. */
export function reminderLines(p: Personality, role: BuddyRole, facts: BuddyFacts, part: DayPart, hour: number): BuddyLine[] {
  const out: BuddyLine[] = [];
  const say = (c: string, pr: string, ch: string) => (p === "cheerful" ? c : p === "professional" ? pr : ch);
  if (role === "admin") {
    const pending = facts.pendingClasses ?? 0;
    if (pending > 0) {
      out.push({
        id: "admin-pending", kind: "reminder", link: { to: "/monitoring", label: "Open monitoring" },
        text: say(
          `Heads up! ${pending} class ${plural(pending, "session is", "sessions are")} still waiting on attendance today!`,
          `${pending} class ${plural(pending, "session has", "sessions have")} no attendance submitted yet today.`,
          `${pending} ${plural(pending, "class hasn't", "classes haven't")} turned in attendance yet.`,
        ),
      });
    }
    const risk = facts.atRiskStudents ?? 0;
    if (risk > 0) {
      out.push({
        id: "admin-risk", kind: "reminder", link: { to: "/early-warning", label: "See students" },
        text: say(
          `${risk} ${plural(risk, "student needs", "students need")} a little help with attendance. Let's check on them!`,
          `${risk} ${plural(risk, "student is", "students are")} flagged as at risk.`,
          `${risk} ${plural(risk, "student keeps", "students keep")} missing class. Might want a look.`,
        ),
      });
    }
    const missed = facts.missedClasses ?? 0;
    if (missed > 0) {
      out.push({
        id: "admin-missed", kind: "reminder", link: { to: "/early-warning", label: "Review" },
        text: say(
          `I found ${missed} missed class ${plural(missed, "day", "days")} with no record. Want to review?`,
          `${missed} scheduled class ${plural(missed, "day has", "days have")} no attendance record.`,
          `${missed} class ${plural(missed, "day", "days")} went unrecorded. Just saying.`,
        ),
      });
    }
    if (out.length === 0) {
      out.push({
        id: "admin-good", kind: "reminder",
        text: say("Everything looks great! No missing attendance right now! 🎉", "No pending items right now.", "All clear. Nothing to chase."),
      });
    }
  } else {
    const up = facts.upcoming;
    if (up) {
      out.push({
        id: "inst-upcoming", kind: "reminder", link: { to: "/instructor/attendance", label: "Get ready" },
        text: say(
          `${up.label} starts at ${up.time}! Get ready to take attendance!`,
          `Your class ${up.label} starts at ${up.time}.`,
          `${up.label} at ${up.time}. Heads up.`,
        ),
      });
    }
    const pending = facts.pendingToday ?? [];
    if (pending.length > 0) {
      const list = pending.slice(0, 2).join(" and ") + (pending.length > 2 ? ` +${pending.length - 2} more` : "");
      out.push({
        id: "inst-pending", kind: "reminder", link: { to: "/instructor/attendance", label: "Record now" },
        text: say(
          `Don't forget! ${list} still ${plural(pending.length, "needs", "need")} today's attendance!`,
          `${list} ${plural(pending.length, "has", "have")} no attendance recorded today.`,
          `${list}: no attendance yet today.`,
        ),
      });
    }
    if (out.length === 0) {
      out.push({
        id: "inst-good", kind: "reminder",
        text: (facts.classCount ?? 0) === 0
          ? say("No classes assigned yet. Ask your admin for an assignment code!", "You have no assigned classes yet. Redeem an assignment code to start.", "No classes yet. Grab an assignment code from your admin.")
          : say("You're all caught up! Great job! 🎉", "All of today's attendance is recorded.", "All caught up. Nice."),
      });
    }
  }
  if (part === "night" && (hour >= 21 || hour < 5)) out.push({ id: "rest", kind: "reminder", text: pick(REST[p], 0) });
  return out;
}
