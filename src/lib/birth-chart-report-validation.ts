export const BIRTH_CHART_SECTIONS = [
  "ascendant_nature", "moon_emotional", "life_predictions", "career", "relationships",
  "wealth", "health", "current_dasha", "strengths_challenges", "guidance_remedies",
] as const;

// A model can return a non-empty request for inputs instead of a reading.
export function finishedSection(text: unknown): text is string {
  return typeof text === "string" && !!text.trim() &&
    !/We could not generate this section right now|before I (?:can )?write (?:this|your) .{0,50}section|chart data came through with blanks|send (?:me )?(?:those|the) missing placements|I can rewrite this section|\[object Object\]/i.test(text);
}

export function hasCompleteBirthChartSections(value: unknown): boolean {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const sections = value as Record<string, unknown>;
  return BIRTH_CHART_SECTIONS.every(key => finishedSection(sections[key]));
}
