export const BIRTH_CHART_SECTIONS = [
  "ascendant_nature", "moon_emotional", "life_predictions", "career", "relationships",
  "wealth", "health", "current_dasha", "strengths_challenges", "guidance_remedies",
] as const;

export function hasCompleteBirthChartSections(value: unknown): boolean {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const sections = value as Record<string, unknown>;
  return BIRTH_CHART_SECTIONS.every(key => {
    const text = sections[key];
    return typeof text === "string" && !!text.trim() &&
      !text.includes("We could not generate this section right now.");
  });
}
