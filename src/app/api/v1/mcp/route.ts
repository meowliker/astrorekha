export { mcp as POST } from "@/lib/team-analytics/http";
export const maxDuration = 120;
export const dynamic = "force-dynamic";
export function GET() {
  return new Response(null, { status: 405, headers: { Allow: "POST" } });
}
