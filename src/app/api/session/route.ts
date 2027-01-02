import { NextRequest, NextResponse } from "next/server";
import { reportSessionUser, setReportSession } from "@/lib/report-session";

export function POST(request: NextRequest) {
  const user = reportSessionUser(request);
  if (!user) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  return setReportSession(NextResponse.json({ success: true }), user);
}
