import { NextRequest } from "next/server";
import {
  createReportSession,
  REPORT_SESSION_COOKIE,
} from "@/lib/report-session";
import { hasCompleteBirthChartSections } from "@/lib/birth-chart-report-validation";
import { hasContent, type ReportKey, SupportError } from "./policy";

// Ask the same authenticated readers as the app, including their market/cache checks.
// The temporary session and any palm image returned by the reader stay on the server.
export async function readableReport(
  userId: string,
  key: ReportKey,
  recordId: string,
) {
  if (
    ![
      "birthChart",
      "futurePartnerReport",
      "palmReading",
      "pastLifeReport",
      "astrocartographyReport",
    ].includes(key)
  )
    return true;
  const request = (path: string) =>
    new NextRequest("https://astrorekha.com/api/" + path, {
      headers: {
        cookie: REPORT_SESSION_COOKIE + "=" + createReportSession(userId),
      },
    });
  async function read(response: Response) {
    if (!response.ok)
      throw new SupportError(
        "Unable to verify the saved report in the app. Retry inspection before regenerating.",
        502,
      );
    return response.json();
  }
  if (key === "palmReading") {
    const data = await read(
      await (
        await import("@/app/api/palm-reading/route")
      ).GET(request("palm-reading")),
    );
    return data.success === true && hasContent(data.reading?.tabs);
  }
  if (key === "birthChart") {
    const status = await read(
      await (
        await import("@/app/api/birth-chart-report/status/route")
      ).GET(request("birth-chart-report/status")),
    );
    if (status.status !== "complete" || status.report_id !== recordId)
      return false;
    const details = await read(
      await (
        await import("@/app/api/birth-chart-report/[id]/route")
      ).GET(request("birth-chart-report/" + recordId), {
        params: Promise.resolve({ id: recordId }),
      }),
    );
    return (
      details.id === recordId && hasCompleteBirthChartSections(details.sections)
    );
  }
  if (key === "futurePartnerReport") {
    const data = await read(
      await (
        await import("@/app/api/future-partner-report/status/route")
      ).GET(request("future-partner-report/status")),
    );
    return data.status === "complete" && !!data.report;
  }
  const data = await read(
    key === "pastLifeReport"
      ? await (
          await import("@/app/api/past-life-report/status/route")
        ).GET(request("past-life-report/status"))
      : await (
          await import("@/app/api/astrocartography/status/route")
        ).GET(request("astrocartography/status")),
  );
  return data.status === "complete";
}
