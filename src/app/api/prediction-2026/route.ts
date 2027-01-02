import { NextResponse } from "next/server";

export function POST() {
  return NextResponse.json({ success: false, error: "This report has been retired." }, { status: 410 });
}
