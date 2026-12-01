// One supported default for chat and report generation. Override for a planned model migration.
export const CLAUDE_MODEL = process.env.ANTHROPIC_MODEL?.trim() || "claude-sonnet-5-5";
