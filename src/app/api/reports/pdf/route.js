import { route, HttpError } from "@/lib/route";
import { buildReport, reportQuery } from "@/lib/report";
import { renderReportPdf } from "@/lib/reportPdf";
import { getSettings } from "@/models/Settings";
import { londonYMD } from "@/lib/dates";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// GET /api/reports/pdf?period=weekly|monthly&date=YYYY-MM-DD — A4 PDF download.
// The daily report goes to the thermal printer instead (POST /api/print-jobs).
export const GET = route(async (req) => {
  const { period, date } = reportQuery(req.nextUrl.searchParams);
  if (period === "daily") throw new HttpError(400, "The daily report prints on the thermal printer");
  const report = await buildReport(period, date);
  const pdf = await renderReportPdf({ report, shop: await getSettings() });

  const { y, m, d } = londonYMD(report.start);
  const stamp = [y, String(m + 1).padStart(2, "0"), ...(period === "weekly" ? [String(d).padStart(2, "0")] : [])].join("-");
  return new Response(pdf, {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="sales-report-${period}-${stamp}.pdf"`,
      "Cache-Control": "no-store",
    },
  });
});
