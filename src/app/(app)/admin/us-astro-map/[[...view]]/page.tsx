import { notFound } from "next/navigation";
import AstroMapAdmin from "../workspace";
export default async function Page({
  params,
}: {
  params: Promise<{ view?: string[] }>;
}) {
  const { view } = await params;
  const tab = view?.[0] || "orders";
  if (
    (view?.length || 0) > 1 ||
    !["orders", "tracking", "analytics", "profit"].includes(tab)
  )
    notFound();
  return <AstroMapAdmin tab={tab} />;
}
