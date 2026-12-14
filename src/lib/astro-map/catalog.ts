/** This product never participates in the main or Soulmate product catalogues. */
export const ASTRO_MAP_FUNNEL = "us_astro_map";
export const ASTRO_MAP_PRICE = 3700;
export const ASTRO_MAP_DELIVERY_HOURS = 24;
export const ASTRO_MAP_PATH = "/us/astro-map";
export const ASTRO_MAP_BUCKET = "us-astro-map-reports-private";
export const validOrderId = (id: unknown): id is string =>
  typeof id === "string" && /^us_am_[a-f0-9]{20}$/.test(id);
export const validUuid = (id: unknown): id is string =>
  typeof id === "string" &&
  /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(
    id,
  );
export const money = (cents: number) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(
    cents / 100,
  );
export type Answers = Record<string, string | string[]>;
export type QuizStep = {
  id: string;
  title: string;
  options?: string[];
  kind?: "scale" | "multi" | "info" | "date" | "time" | "place" | "name";
  statement?: string;
  subtitle?: string;
  art?: string;
};
export const agreement = [
  "Strongly disagree",
  "Disagree",
  "Neutral",
  "Agree",
  "Strongly agree",
];
export const quizSteps: QuizStep[] = [
  {
    id: "gender",
    title: "Please select your gender",
    options: ["Male", "Female"],
  },
  {
    id: "energy",
    title: "Does your mood or energy change in different places?",
    options: ["Yes, totally", "No, not really", "I'm not sure"],
  },
  {
    id: "currentFeeling",
    title: "How do you usually feel where you currently live?",
    options: [
      "Happy and comfortable",
      "Fine, but something’s missing",
      "Stuck or uninspired",
      "Like I don’t belong here at all",
    ],
  },
  {
    id: "wrongPlace",
    title: "Do you agree with this statement?",
    kind: "scale",
    statement: "I often feel like I’m in the wrong place for my goals",
    options: agreement,
  },
  {
    id: "feelingInsight",
    title: "You’re sensing something important",
    kind: "info",
    subtitle:
      "That feeling of “something missing” is your intuition speaking. Your map explores places where you could feel more complete, energized, and aligned.",
    art: "moon",
  },
  {
    id: "insight",
    title: "What personal insight are you seeking?",
    options: [
      "Where I can grow and feel truly fulfilled",
      "Where I’m most likely to find real love",
      "Where new career opportunities open up",
      "Places that feel right for me to explore",
      "Something else",
    ],
  },
  {
    id: "goalInsight",
    title: "Grow into your fullest self",
    kind: "info",
    subtitle:
      "You’ll explore places where growth feels natural and supported. The right surroundings can shape how you feel, think, and grow.",
    art: "sun",
  },
  {
    id: "alive",
    title: "Do you agree with this statement?",
    kind: "scale",
    statement:
      "I’ve felt more alive and energized in certain places I’ve visited",
    options: agreement,
  },
  {
    id: "reason",
    title: "What made you feel that way?",
    options: [
      "The natural beauty and scenery",
      "The energy and pace of the place",
      "The calmness and peace",
      "The people and community",
      "Something I can’t quite explain",
      "The opportunities and possibilities",
    ],
  },
  {
    id: "placeInsight",
    title: "You’re drawn to sacred places",
    kind: "info",
    subtitle:
      "Certain landscapes feel deeply aligned with you. These places offer more than scenery — they can restore, inspire, and help you feel whole.",
    art: "venus",
  },
  {
    id: "challenge",
    title: "What doesn’t feel right about your current place?",
    options: [
      "Limited career opportunities",
      "Difficulty finding meaningful relationships",
      "Feeling stuck or uninspired",
      "Financial struggles",
      "The environment doesn’t suit me",
      "Nothing, I’m just curious",
    ],
  },
  {
    id: "becoming",
    title: "Do you agree with this statement?",
    kind: "scale",
    statement: "Where I live now doesn’t fully support who I want to become",
    options: agreement,
  },
  {
    id: "staying",
    title: "What’s keeping you from leaving?",
    options: [
      "Family and loved ones",
      "My job or career",
      "Financial concerns",
      "Fear of the unknown",
      "Nothing is holding me back",
      "I’m not sure I want to leave",
    ],
  },
  {
    id: "perfect",
    title: "What would make a place feel perfect for you?",
    options: [
      "Opportunities that align with my goals",
      "A community where I belong",
      "A place that inspires and energizes me",
      "Somewhere that feels like home",
      "A fresh start and new possibilities",
    ],
  },
  {
    id: "lifestyle",
    title: "Which lifestyle resonates with your soul?",
    options: [
      "Vibrant city energy",
      "Peaceful coastal living",
      "Mountain serenity",
      "Nature and countryside",
      "Nomadic and adventurous",
      "Cosmopolitan and cultural",
    ],
  },
  {
    id: "lifestyleInsight",
    title: "The ocean calls to your soul",
    kind: "info",
    subtitle:
      "Your surroundings can help you feel balanced, creative, and at peace. Your map explores the places that resonate with your preferred way of life.",
    art: "neptune",
  },
  {
    id: "socialEnergy",
    title: "Where do you get your energy?",
    options: [
      "From being around people (Extrovert)",
      "From quiet time alone (Introvert)",
      "A balance of both (Ambivert)",
    ],
  },
  {
    id: "element",
    title: "Which element do you feel most connected to?",
    options: ["Fire", "Water", "Earth", "Air"],
  },
  {
    id: "relationship",
    title: "What’s your current relationship status?",
    options: [
      "In a relationship",
      "Married",
      "Recently ended a relationship",
      "Single and open",
      "Looking for my soulmate",
      "It’s complicated",
    ],
  },
  {
    id: "career",
    title: "What’s your career situation?",
    options: [
      "Building my career",
      "Established, seeking growth",
      "Considering a change",
      "Student or in training",
      "Entrepreneur or creative",
      "Taking a break",
    ],
  },
  {
    id: "moving",
    title: "Do you agree with this statement?",
    kind: "scale",
    statement: "I believe moving to the right location could change my life",
    options: agreement,
  },
  {
    id: "goals",
    title: "What are you hoping to find in your ideal location?",
    kind: "multi",
    subtitle: "Select up to 3",
    options: [
      "Career advancement",
      "Romantic connection",
      "Family harmony",
      "Financial prosperity",
      "Creative inspiration",
      "Spiritual growth",
      "Personal transformation",
      "Adventure and travel",
    ],
  },
  {
    id: "home",
    title: "How do you feel about the concept of “home”?",
    options: [
      "Home is where I grew up",
      "Home is where my loved ones are",
      "Home is wherever I feel at peace",
      "Home is something I’m still searching for",
      "Home is within me",
    ],
  },
  {
    id: "homeInsight",
    title: "You carry peace within you",
    kind: "info",
    subtitle:
      "Home is a feeling as well as a place. Your map explores locations where that inner calm could be supported, and where the environment aligns with what matters to you.",
    art: "moon",
  },
  {
    id: "birthDate",
    title: "What’s your birth date?",
    kind: "date",
    subtitle: "This helps reveal the places that support you most",
  },
  {
    id: "birthPlace",
    title: "Where were you born?",
    kind: "place",
    subtitle: "This sets the foundation for your map",
  },
  {
    id: "birthTime",
    title: "What time were you born?",
    kind: "time",
    subtitle:
      "Your local birth time helps position your planetary lines accurately.",
  },
  {
    id: "name",
    title: "What should we call you?",
    kind: "name",
    subtitle: "Let’s make this journey yours.",
  },
  {
    id: "planetInsight",
    title: "Your planetary lines tell a story",
    kind: "info",
    subtitle:
      "Neptune explores spirituality, intuition, and dreams. Uranus explores change, awakening, and freedom. Your report will explain these energies alongside the other planetary lines in your birth chart.",
    art: "neptune",
  },
];
export function personalizedStep(step: QuizStep, answers: Answers): QuizStep {
  const index = (id: string) =>
    quizSteps.find((s) => s.id === id)?.options?.indexOf(String(answers[id])) ??
    -1;
  const variant: Record<string, string[]> = {
    feelingInsight: [
      "Build on the place you call home",
      "You’re sensing something important",
      "A new perspective can open new doors",
      "Your sense of belonging matters",
    ],
    goalInsight: [
      "Grow into your fullest self",
      "Explore places where connection comes naturally",
      "Find room for your ambition",
      "Your next chapter starts with curiosity",
      "Make space for new possibilities",
    ],
    placeInsight: [
      "You’re drawn to sacred places",
      "Find a rhythm that energizes you",
      "Make room for peace",
      "Connection makes a place meaningful",
      "Some places speak to your intuition",
      "Your possibilities can grow with you",
    ],
    lifestyleInsight: [
      "You come alive in the city",
      "The ocean calls to your soul",
      "Find perspective in the mountains",
      "You feel grounded in nature",
      "Your curiosity is your compass",
      "A world of culture is calling",
    ],
    homeInsight: [
      "Your roots are part of your story",
      "Connection makes a home",
      "You carry peace within you",
      "There is room to find your place",
      "Home begins with you",
    ],
  };
  const source: Record<string, string> = {
    feelingInsight: "currentFeeling",
    goalInsight: "insight",
    placeInsight: "reason",
    lifestyleInsight: "lifestyle",
    homeInsight: "home",
  };
  const title = variant[step.id]?.[index(source[step.id])];
  return title
    ? {
        ...step,
        title,
        subtitle:
          step.id === "feelingInsight" && index("currentFeeling") !== 1
            ? "Your experience of a place is personal. Your map offers another perspective on the environments that could support your goals, relationships, and sense of belonging."
            : step.subtitle,
      }
    : step;
}
export function sanitizeAnswers(input: unknown): Answers {
  if (!input || typeof input !== "object" || Array.isArray(input)) return {};
  const out: Answers = {};
  for (const step of quizSteps) {
    const value = (input as Answers)[step.id];
    if (step.kind === "info") continue;
    if (step.kind === "multi") {
      if (
        Array.isArray(value) &&
        value.length >= 1 &&
        value.length <= 3 &&
        new Set(value).size === value.length &&
        value.every((v) => step.options?.includes(v))
      )
        out[step.id] = value;
    } else if (typeof value === "string") {
      const clean = value.trim();
      if (
        step.options
          ? step.options.includes(clean)
          : clean.length > 0 &&
            clean.length <= (step.kind === "place" ? 240 : 80)
      )
        out[step.id] = clean;
    }
  }
  for (const key of ["reflection0", "reflection1"]) {
    const value = (input as Answers)[key];
    if (value === "Yes" || value === "No") out[key] = value;
  }
  return out;
}
export function completeAnswers(answers: Answers, now = new Date()): boolean {
  if (quizSteps.some((s) => s.kind !== "info" && !answers[s.id])) return false;
  const date = String(answers.birthDate);
  const parsed = new Date(date + "T12:00:00Z");
  const adult = new Date(now);
  adult.setUTCFullYear(adult.getUTCFullYear() - 18);
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
    !Number.isFinite(parsed.getTime()) ||
    parsed.toISOString().slice(0, 10) !== date ||
    parsed > adult ||
    parsed.getUTCFullYear() < 1900
  )
    return false;
  return (
    /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(String(answers.birthTime)) ||
    answers.birthTime === "unknown"
  );
}
export const planets = [
  {
    id: "moon",
    name: "Moon",
    tags: "HOME · FAMILY · CARE",
    text: "Explore emotional needs, belonging, and inner peace.",
    symbol: "☾",
  },
  {
    id: "venus",
    name: "Venus",
    tags: "LOVE · BEAUTY · HARMONY",
    text: "Explore connection, relationships, and creative expression.",
    symbol: "♀",
  },
  {
    id: "jupiter",
    name: "Jupiter",
    tags: "GROWTH · LUCK · ABUNDANCE",
    text: "Discover themes of opportunity, learning, and expansion.",
    symbol: "♃",
  },
  {
    id: "neptune",
    name: "Neptune",
    tags: "SPIRITUALITY · INTUITION · DREAMS",
    text: "Explore spiritual connection and creative inspiration.",
    symbol: "♆",
  },
  {
    id: "uranus",
    name: "Uranus",
    tags: "CHANGE · AWAKENING · FREEDOM",
    text: "Make space for reinvention and new perspectives.",
    symbol: "♅",
  },
  {
    id: "sun",
    name: "Sun",
    tags: "RECOGNITION · SUCCESS · CONFIDENCE",
    text: "Explore the places where you could feel more fully yourself.",
    symbol: "☉",
  },
];
