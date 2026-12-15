import { NextRequest, NextResponse } from "next/server";
import { suggestedBirthPlace } from "@/lib/astro-map/location-default";

export const dynamic = "force-dynamic";

export function GET(request: NextRequest) {
  return NextResponse.json(suggestedBirthPlace(request.headers), {
    // Visitor-specific location must never be shared through a CDN or browser cache.
    headers: { "Cache-Control": "private, no-store", "Vercel-CDN-Cache-Control": "no-store" },
  });
}
