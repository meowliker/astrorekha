import { Suspense } from "react";
import { notFound, redirect } from "next/navigation";
import type { Metadata } from "next";
import { AstroMapFunnel } from "../funnel";
export const metadata: Metadata = {
  title: "Astro Map | Find your place in the world | AstroRekha",
  description:
    "Explore the places aligned with your birth chart. Take the AstroRekha Astro Map quiz and receive your personalized report by email.",
  alternates: { canonical: "https://astrorekha.com/us/astro-map" },
};
export default async function Page({
  params,
}: {
  params: Promise<{ step?: string[] }>;
}) {
  const { step } = await params;
  const page = step?.[0] || "welcome";
  if (step?.length === 1 && page === "promo-code") redirect("/us/astro-map/offer");
  if (
    (step?.length || 0) > 1 ||
    ![
      "welcome",
      "review",
      "quiz",
      "email",
      "offer",
      "checkout",
      "payment",
    ].includes(page)
  )
    notFound();
  return (
    <Suspense fallback={<main>Loading Astro Map…</main>}>
      <AstroMapFunnel
        page={page}
        live={process.env.VERCEL_ENV === "production"}
      />
    </Suspense>
  );
}
