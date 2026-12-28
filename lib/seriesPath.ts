/** Missing observations are gaps, not interpolated market movements. */
export function seriesPath(values: (number | null)[], x: (index: number) => number, y: (value: number) => number): string {
  let drawing = false;
  return values.map((value, index) => {
    if (value == null || !Number.isFinite(value)) { drawing = false; return ""; }
    const command = drawing ? "L" : "M";
    drawing = true;
    return `${command}${x(index)},${y(value)}`;
  }).filter(Boolean).join(" ");
}
