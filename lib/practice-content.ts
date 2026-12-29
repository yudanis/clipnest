import type { InterviewDifficulty, InterviewQuestion } from "./types";

/** A practice answer is capped so an accidental recording can't grow without limit. */
export const PRACTICE_MAX_SECONDS = 5 * 60;

export const PRACTICE_NOTES_MAX_LENGTH = 2000;

export const DIFFICULTY_ORDER: InterviewDifficulty[] = ["warmup", "core", "stretch"];

export const DIFFICULTY_LABELS: Record<InterviewDifficulty, string> = {
  warmup: "Warm-up",
  core: "Core",
  stretch: "Stretch",
};

export const SELF_RATING_LABELS: Record<number, string> = {
  1: "Needs work",
  2: "Getting there",
  3: "Solid",
  4: "Strong",
  5: "Compelling",
};

/** The five things every behavioral answer is judged on, used for self-review now and AI later. */
export const PRACTICE_RUBRIC = [
  {
    key: "structure",
    label: "Structure",
    hint: "A clear arc: Situation, Task, Action, Result.",
  },
  {
    key: "specificity",
    label: "Specificity",
    hint: "Concrete details about what you knew, said and did.",
  },
  {
    key: "ownership",
    label: "Ownership",
    hint: "Your individual actions and decisions, using “I” where it matters.",
  },
  {
    key: "impact",
    label: "Impact",
    hint: "A result with a number, a before/after or a clear consequence.",
  },
  {
    key: "reflection",
    label: "Reflection",
    hint: "What you learned and what you would do differently.",
  },
] as const;

export type PracticeRubricDimension = (typeof PRACTICE_RUBRIC)[number];

type SeedQuestion = Omit<InterviewQuestion, "id" | "sortOrder" | "createdAt">;

const SEED_QUESTIONS: SeedQuestion[] = [
  {
    slug: "teamwork-under-pressure",
    title: "Teamwork under pressure",
    category: "Teamwork",
    difficulty: "warmup",
    prompt: "Tell me about a time you helped a team deliver under pressure.",
    whyItMatters:
      "Interviewers want to see how you operate when the stakes are high and the clock is ticking — and whether you make the team better, not just busier.",
    timeGuideSeconds: 90,
    lookFor: [
      "The specific pressure: the deadline, the constraint and what was at risk.",
      "What you personally did to reprioritise, unblock others or raise the standard.",
      "How the team performed and what changed because of your contribution.",
    ],
    avoid: [
      "A purely individual achievement with no team around it.",
      "Claiming the team's success without naming your own actions.",
    ],
  },
  {
    slug: "teammate-struggling",
    title: "A teammate was struggling",
    category: "Teamwork",
    difficulty: "core",
    prompt: "Describe a time you noticed a teammate was struggling. What did you do?",
    whyItMatters:
      "It tests empathy and initiative — whether you notice problems early and help in a way that protects the person's dignity and the team's work.",
    timeGuideSeconds: 90,
    lookFor: [
      "How you noticed the struggle — concrete signals, not just hindsight.",
      "How you approached the person privately and what you agreed together.",
      "The outcome for the teammate and for the shared work.",
    ],
    avoid: [
      "Taking over the task and doing it yourself without involving them.",
      "Framing yourself as rescuing someone who was “not good enough”.",
    ],
  },
  {
    slug: "disagreement-at-work",
    title: "A disagreement at work",
    category: "Conflict",
    difficulty: "core",
    prompt: "Tell me about a time you disagreed with a teammate or manager. How did you handle it?",
    whyItMatters:
      "They are listening for how you separate the issue from the person, test your own view, and move forward once a decision is made.",
    timeGuideSeconds: 90,
    lookFor: [
      "The substance of the disagreement and why it mattered to the work.",
      "How you listened, asked questions and presented your case with evidence.",
      "How the decision was made and how you supported it afterwards.",
    ],
    avoid: [
      "A story where you were simply right and everyone else was wrong.",
      "Going around the person or escalating before trying to resolve it directly.",
    ],
  },
  {
    slug: "difficult-feedback",
    title: "Difficult feedback",
    category: "Conflict",
    difficulty: "stretch",
    prompt: "Describe a time you had to give someone difficult feedback. What happened?",
    whyItMatters:
      "This reveals whether you can be direct and caring at the same time — and whether you focus on behaviour and impact rather than personality.",
    timeGuideSeconds: 120,
    lookFor: [
      "What you observed and the concrete impact it was having.",
      "How you prepared, chose the moment and made it a two-way conversation.",
      "What the person did next and how you followed up.",
    ],
    avoid: [
      "Vague feedback such as “your attitude was bad”.",
      "Saving it for a performance review or avoiding the conversation altogether.",
    ],
  },
  {
    slug: "a-time-you-failed",
    title: "A time you failed",
    category: "Failure",
    difficulty: "warmup",
    prompt: "Tell me about a time you failed or made a mistake. What did you learn?",
    whyItMatters:
      "They want to see self-awareness and accountability — whether you can own a real mistake, learn from it and change your behaviour.",
    timeGuideSeconds: 90,
    lookFor: [
      "A genuine mistake with real consequences, not a humble-brag.",
      "Your specific role in what went wrong, without blaming others.",
      "The concrete change you made afterwards and evidence it stuck.",
    ],
    avoid: [
      "A story where the “failure” was actually someone else's fault.",
      "Lessons that stay abstract, like “communication is important”.",
    ],
  },
  {
    slug: "project-off-track",
    title: "A project that went off track",
    category: "Failure",
    difficulty: "core",
    prompt: "Describe a project that did not go as planned. What would you do differently?",
    whyItMatters:
      "Interviewers are testing how you diagnose problems, recover and turn a setback into a better process.",
    timeGuideSeconds: 120,
    lookFor: [
      "Early warning signs and how you responded when things slipped.",
      "The trade-offs you made to recover, and the result.",
      "A specific, realistic change to how you would run it next time.",
    ],
    avoid: [
      "Blaming timelines, tools or colleagues for the whole failure.",
      "A long list of what others should have done differently.",
    ],
  },
  {
    slug: "leading-without-authority",
    title: "Leading without a title",
    category: "Leadership",
    difficulty: "core",
    prompt: "Tell me about a time you took the lead on something without being asked.",
    whyItMatters:
      "It shows whether you spot gaps, build alignment and create momentum without waiting for permission or a formal title.",
    timeGuideSeconds: 90,
    lookFor: [
      "The gap you saw and why you decided to act.",
      "How you brought others along — who you involved and how you got buy-in.",
      "The outcome and what continued after the project ended.",
    ],
    avoid: [
      "Doing everything alone so it looks like a solo project.",
      "Stepping on someone else's ownership without acknowledging it.",
    ],
  },
  {
    slug: "motivating-through-change",
    title: "Motivating through change",
    category: "Leadership",
    difficulty: "stretch",
    prompt: "Describe a time you had to motivate others through a difficult change.",
    whyItMatters:
      "Change is uncomfortable. They want to see how you acknowledge uncertainty, keep people focused and model the behaviour you ask for.",
    timeGuideSeconds: 120,
    lookFor: [
      "The change, who was affected and why it was hard for them.",
      "How you listened to concerns and translated the change into meaningful work.",
      "What you modelled and how morale or momentum shifted.",
    ],
    avoid: [
      "Dismissing people's concerns with “just be positive”.",
      "Talking only about the plan, not how people responded.",
    ],
  },
  {
    slug: "incomplete-information",
    title: "Incomplete information",
    category: "Ambiguity",
    difficulty: "core",
    prompt: "Tell me about a time you had to make progress with incomplete information.",
    whyItMatters:
      "It tests whether you can act decisively without being reckless — asking good questions, stating assumptions and adjusting as facts arrive.",
    timeGuideSeconds: 90,
    lookFor: [
      "What was unknown and why waiting was not an option.",
      "The assumptions you made, how you checked them and who you involved.",
      "What you delivered and how you course-corrected later.",
    ],
    avoid: [
      "Pretending you had all the facts or had it all figured out.",
      "Waiting passively for someone else to decide.",
    ],
  },
  {
    slug: "shifting-priorities",
    title: "Shifting priorities",
    category: "Ambiguity",
    difficulty: "core",
    prompt: "Describe a time priorities changed unexpectedly. How did you adapt?",
    whyItMatters:
      "Interviewers want to see how you re-plan, communicate impact and protect what matters most when the ground shifts.",
    timeGuideSeconds: 90,
    lookFor: [
      "The change and how you found out about it.",
      "How you reassessed the work and communicated trade-offs to stakeholders.",
      "What was delivered and what you deliberately stopped doing.",
    ],
    avoid: [
      "Trying to do everything and burning out quietly.",
      "Keeping the new plan to yourself while others kept working on the old one.",
    ],
  },
  {
    slug: "measurable-impact",
    title: "A measurable difference",
    category: "Impact",
    difficulty: "warmup",
    prompt: "Tell me about a time you made a measurable difference in a project or team.",
    whyItMatters:
      "It checks whether you understand the outcome of your work and can connect your actions to results that matter.",
    timeGuideSeconds: 90,
    lookFor: [
      "The baseline before you got involved.",
      "The specific actions you took to change it.",
      "A credible result — a number, a percentage, a time saved or a clear before-and-after.",
    ],
    avoid: [
      "A big number with no explanation of how your work contributed.",
      "Activity lists (“I attended meetings”) instead of outcomes.",
    ],
  },
  {
    slug: "improvement-that-lasted",
    title: "Improvement that lasted",
    category: "Impact",
    difficulty: "stretch",
    prompt: "Describe something you improved that kept working after you moved on.",
    whyItMatters:
      "It reveals whether you build durable systems and help others adopt them, rather than relying on your presence to keep things running.",
    timeGuideSeconds: 120,
    lookFor: [
      "The recurring problem and why the old way persisted.",
      "How you designed the improvement and involved the people who would use it.",
      "Evidence it was adopted and still worked once you stepped away.",
    ],
    avoid: [
      "A one-off fix that depended entirely on you.",
      "No proof that anyone actually changed how they worked.",
    ],
  },
];

export const PRACTICE_QUESTIONS: InterviewQuestion[] = SEED_QUESTIONS.map((question, index) => ({
  ...question,
  id: `q_${question.slug.replace(/-/g, "_")}`,
  sortOrder: index + 1,
  createdAt: "",
}));
