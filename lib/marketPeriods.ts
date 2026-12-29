import type { Verdict } from "./marketDirection";

export type ReadingMonth = { month: string; window_start?: string | null; window_end?: string | null; pooled_sales?: number };

export function monthLabel(month: string): string {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return "Period unavailable";
  const [year, number] = month.split("-");
  const names = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return `${names[Number(number) - 1]} ${year}`;
}
function shift(month: string, n: number): string {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}
export function readingPeriod(point: ReadingMonth | undefined, metric: string): string {
  if (!point) return "Period unavailable";
  if (metric === "sales" && point.pooled_sales == null) return monthLabel(point.month);
  const start = point.window_start ?? shift(point.month, -2);
  const end = point.window_end ?? point.month;
  return start === end ? monthLabel(end) : `${monthLabel(start)}–${monthLabel(end)}`;
}
export function readingWords(metric: string, delta: number, flat: boolean): string {
  if (metric === "median_days") return flat ? "Selling time steady" : delta > 0 ? "Selling slower" : "Selling faster";
  if (metric === "sales") return flat ? "Recorded sales steady" : delta > 0 ? "More recorded sales" : "Fewer recorded sales";
  if (metric === "median_price") return flat ? "Median sale price steady" : delta > 0 ? "Median sale price higher" : "Median sale price lower";
  return flat ? "Sale prices relative to CV steady" : delta > 0 ? "Sale prices higher relative to CV" : "Sale prices lower relative to CV";
}
export function readingCopy(points: ReadingMonth[], verdict: Verdict, metric: string, currentMonth?: string | null) {
  const latest = points[verdict.index];
  const baseline = points[verdict.index - verdict.monthsBack];
  const period = readingPeriod(latest, metric);
  const comparison = verdict.thin ? "Not enough earlier data for a comparison" : `${period} compared with ${readingPeriod(baseline, metric)}`;
  const stale = !!latest && !!currentMonth && latest.month < shift(currentMonth, -1);
  const recentEvidence = metric === "median_days"
    ? "Too few recent sales include a recorded selling time to show a reliable trend."
    : metric === "sale_vs_cv"
    ? "Too few recent sales have a comparable CV to show a reliable trend."
    : "More recent sales are too limited to show a reliable trend.";
  return { period, comparison,
    movement: verdict.thin ? "" : readingWords(metric, verdict.delta, verdict.flat),
    notice: stale ? `Showing ${period}. ${recentEvidence}` : null,
    partial: !!currentMonth && points.some(p => p.month === currentMonth) ? `${monthLabel(currentMonth)} is incomplete and excluded from the comparison.` : null,
  };
}
export function annualPeriod(year: number, partial: boolean, throughMonth: number | null): string {
  if (!partial) return `Jan–Dec ${year}`;
  if (!throughMonth || throughMonth < 1 || throughMonth > 12) return `${year} year to date`;
  return `Jan–${monthLabel(`${year}-${String(throughMonth).padStart(2, "0")}`)} (year to date)`;
}
