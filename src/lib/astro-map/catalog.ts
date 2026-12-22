/** This product never participates in the main or Soulmate product catalogues. */
export const ASTRO_MAP_FUNNEL = "us_astro_map";
export const ASTRO_MAP_PRICE = 2700;
export const ASTRO_MAP_DISCOUNT_PERCENT = 48;
export const REPORT_KINDS = ["astrocartography", "natal", "love", "numerology"] as const;
export type ReportKind = (typeof REPORT_KINDS)[number];
export const ASTRO_MAP_PLANS = [
  { id: "map", name: "Astro Map", price: ASTRO_MAP_PRICE, originalPrice: 5200, reports: ["astrocartography"] },
  { id: "love", name: "Astro Map + Love", price: 3700, originalPrice: 7100, reports: ["astrocartography", "love"] },
  { id: "complete", name: "Complete collection", price: 4700, originalPrice: 9000, reports: REPORT_KINDS },
] as const satisfies readonly { id: string; name: string; price: number; originalPrice: number; reports: readonly ReportKind[] }[];
export type MapPlan = (typeof ASTRO_MAP_PLANS)[number];
export type MapPlanId = MapPlan["id"];
export const getMapPlan = (id: unknown) => ASTRO_MAP_PLANS.find((plan) => plan.id === id);

export function mapPlanName(id?: string | null) {
  if (id == null) return "Original collection (legacy)";
  return getMapPlan(id)?.name ?? "Unknown package";
}

// Pre-package purchases included the entire collection at both $27 and $37.
export function reportsForPlan(id?: string | null): readonly ReportKind[] {
  if (id == null) return REPORT_KINDS;
  const plan = getMapPlan(id);
  if (!plan) throw new Error("Unknown Astro Map package");
  return plan.reports;
}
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
export type InsightIllustration =
  | "doorway"
  | "compass"
  | "meditation"
  | "wave"
  | "landscape"
  | "city"
  | "home";
export type QuizStep = {
  id: string;
  title: string;
  options?: string[];
  kind?: "scale" | "multi" | "info" | "date" | "place";
  statement?: string;
  subtitle?: string;
  art?: string;
  illustration?: InsightIllustration;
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
    illustration: "doorway",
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
    illustration: "compass",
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
    illustration: "meditation",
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
    illustration: "wave",
    title: "The ocean calls to your soul",
    kind: "info",
    subtitle:
      "Water is healing for you. Your Moon and Neptune lines often pass through coastal regions that match your inner rhythm. Near the ocean, you feel balanced, creative, and at peace.",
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
    illustration: "home",
    title: "You carry peace within you",
    kind: "info",
    subtitle:
      "You know that home is a feeling, not just a place. Your map highlights locations where that inner calm is supported, places where the environment aligns with how you already feel inside.",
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
    id: "planetInsight",
    title: "Your planetary lines tell a story",
    kind: "info",
    subtitle:
      "When your map is revealed, the Neptune and Uranus lines highlight the energies shaping your path based on what we know about you.",
    art: "neptune",
  },
];
export function personalizedStep(step: QuizStep, answers: Answers): QuizStep {
  const index = (id: string) =>
    quizSteps.find((s) => s.id === id)?.options?.indexOf(String(answers[id])) ??
    -1;
  // The earlier choice controls both copy fields. Lifestyle also selects
  // city, landscape, or wave artwork; the other insight illustrations are shared.
  const contextualCopy: Record<
    string,
    {
      source: string;
      copy: Pick<QuizStep, "title" | "subtitle" | "illustration">[];
    }
  > = {
    feelingInsight: {
      source: "currentFeeling",
      copy: [
        {
          title: "You’re in a good place!",
          subtitle:
            "It’s wonderful that you feel at home where you are. Your map can highlight other places that may also support happiness for travel, future plans, or simple curiosity.",
        },
        {
          title: "You’re sensing something important",
          subtitle:
            "That feeling of “something missing” is your intuition speaking. Your map reveals places where you can feel more complete, energized, and aligned.",
        },
        {
          title: "Change is calling you",
          subtitle:
            "Feeling stuck often means you’ve outgrown your surroundings. Your map reveals places where energy returns, inspiration sparks, and life feels lighter again.",
        },
        {
          title: "Not everyone belongs where they’re born",
          subtitle:
            "Some people feel “off” their entire lives until they find the place that fits them. Belonging isn’t always given. Sometimes, it’s discovered.",
        },
      ],
    },
    goalInsight: {
      source: "insight",
      copy: [
        {
          title: "Grow into your fullest self",
          subtitle:
            "You’ll uncover places where growth feels natural and supported — not forced. The right surroundings can shape how you feel, think, and grow.",
        },
        {
          title: "Let your love blossom in the right place",
          subtitle:
            "You’ll uncover where connection flows more effortlessly. In supportive places, you attract people who see you clearly and connect with you deeply.",
        },
        {
          title: "Where opportunities find you",
          subtitle:
            "You’ll uncover places where progress feels easier and more natural. There, your skills are recognized, opportunities come to you, and your career starts to reflect your true potential.",
        },
        {
          title: "Discover places that energize you",
          subtitle:
            "You’ll uncover destinations that affect you differently. Some places naturally inspire you, refresh your spirit, and leave a lasting impression.",
        },
        {
          title: "This journey is still for you",
          subtitle:
            "You’ll uncover how different places support you across all areas of life. Often, what you discover feels unexpected — yet deeply relevant.",
        },
      ],
    },
    placeInsight: {
      source: "reason",
      copy: [
        {
          title: "You’re drawn to sacred places",
          subtitle:
            "You’re naturally moved by beauty because certain landscapes feel deeply aligned with you. These places offer more than scenery — they restore, inspire, and help you feel whole.",
        },
        {
          title: "You thrive on dynamic energy",
          subtitle:
            "You’re energized by places with movement and momentum. In the right environments, the pace feels natural, motivating, engaging, and alive.",
        },
        {
          title: "Your soul seeks sanctuary",
          subtitle:
            "You’re drawn to places where you can breathe deeply and hear your own thoughts. In the right environments, stress fades and you reconnect with yourself.",
        },
        {
          title: "Connection is your compass",
          subtitle:
            "You come alive around the right people. In supportive communities, you feel seen, welcomed, and able to grow into yourself.",
        },
        {
          title: "You’re sensing cosmic alignment",
          subtitle:
            "That unexplainable feeling is your energy recognizing certain places. It’s not magic — it’s alignment. Your map helps explain what you’ve been sensing all along.",
        },
        {
          title: "You sense where you can flourish",
          subtitle:
            "You have a natural instinct for places where you can thrive. In the right locations, opportunities feel natural, your talents are valued, and success flows with less effort.",
        },
      ],
    },
    lifestyleInsight: {
      source: "lifestyle",
      copy: [
        {
          title: "Cities light you up!",
          subtitle:
            "Urban environments energize you. Your Mercury and Mars lines often pass through major cities that match your pace and drive. You thrive where things are moving and opportunities emerge.",
          illustration: "city",
        },
        {
          title: "The ocean calls to your soul",
          subtitle:
            "Water is healing for you. Your Moon and Neptune lines often pass through coastal regions that match your inner rhythm. Near the ocean, you feel balanced, creative, and at peace.",
          illustration: "wave",
        },
        {
          title: "You’re drawn to higher ground",
          subtitle:
            "Mountains elevate your spirit. Your Saturn and Uranus lines often cross mountain regions where distance, clarity, and perspective help you see life more clearly and breathe freely.",
          illustration: "landscape",
        },
        {
          title: "Nature is your sanctuary",
          subtitle:
            "You’re grounded by green spaces and open land. In these environments, life slows down, your thoughts become clearer, and living feels natural rather than forced.",
          illustration: "landscape",
        },
        {
          title: "Your spirit is meant to roam",
          subtitle:
            "You’re not meant to stay in one place for long. Following your curiosity, exploring freely, and embracing movement is where you truly thrive.",
          illustration: "wave",
        },
        {
          title: "Culture feeds your soul",
          subtitle:
            "You come alive in diverse, sophisticated environments. Places rich in art, ideas, and global energy give you the stimulation and inspiration you crave.",
          illustration: "city",
        },
      ],
    },
    homeInsight: {
      source: "home",
      copy: [
        {
          title: "Your roots run deep",
          subtitle:
            "There’s beauty in honoring where you came from. Your map will also reveal other places that can feel like home, places where that same sense of comfort and belonging can grow, wherever life takes you.",
        },
        {
          title: "Love is your anchor",
          subtitle:
            "The people you care about shape what “home” means to you. Your map highlights places where those connections feel supported, where bonds deepen and a shared sense of belonging can grow.",
        },
        {
          title: "You carry peace within you",
          subtitle:
            "You know that home is a feeling, not just a place. Your map highlights locations where that inner calm is supported, places where the environment aligns with how you already feel inside.",
        },
        {
          title: "Your search is about to end",
          subtitle:
            "Some people are born where they belong — others must discover it. Your map points the way forward, revealing places where your true sense of home can finally take shape.",
        },
        {
          title: "You’ve found the deepest truth",
          subtitle:
            "You know that home is a state of being. Still, some places make it easier to access that inner peace — environments where you feel fully supported and most yourself.",
        },
      ],
    },
  };
  const context = contextualCopy[step.id];
  if (context) {
    const copy = context.copy[index(context.source)];
    return copy ? { ...step, ...copy } : step;
  }
  return step;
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
  // Preserve valid times from older saved sessions/orders; new quizzes do not ask for one.
  const legacyName = (input as Answers).name;
  if (typeof legacyName === "string" && legacyName.trim().length > 0 && legacyName.trim().length <= 80) {
    out.name = legacyName.trim();
  }
  const legacyTime = (input as Answers).birthTime;
  if (typeof legacyTime === "string" && (legacyTime === "unknown" || /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(legacyTime))) {
    out.birthTime = legacyTime;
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
  return true;
}

/** Missing birth times use the existing illustrative noon-report path. */
export function reportBirthTime(answers: Answers) {
  const value = answers.birthTime;
  if (typeof value === "string" && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value)) {
    const [hour, minute] = value.split(":").map(Number);
    return { hour, minute, approximate: answers.birthTimeUnknown === "true" };
  }
  return { hour: 12, minute: 0, approximate: true };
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
