export const preparationStages = [
  "Calculating Your Planetary Lines",
  "Mapping Your Power Locations",
  "Analyzing Location Influences",
];

export function preparationLimit(answeredQuestions: number) {
  return answeredQuestions === 0 ? 70 : answeredQuestions === 1 ? 150 : 300;
}

export function preparationPercent(progress: number, stage: number) {
  return Math.max(0, Math.min(100, progress - stage * 100));
}
