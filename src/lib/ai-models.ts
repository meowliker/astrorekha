// One supported default for chat and report generation. Override for a planned model migration.
export const CLAUDE_MODEL = process.env.ANTHROPIC_MODEL?.trim() || "claude-sonnet-5-5";

// Sonnet 5.5 defaults to adaptive thinking. These short, tool-free requests need
// their output budget for the answer, matching the previous model's behavior.
export const CLAUDE_GENERATION_OPTIONS = {
  model: CLAUDE_MODEL,
  ...(CLAUDE_MODEL === "claude-sonnet-5-5"
    ? { thinking: { type: "between_tools" as const } }
    : {}),
};
