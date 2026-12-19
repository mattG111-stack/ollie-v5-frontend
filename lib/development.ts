export type DevelopmentResult = {
  parcel: {found: boolean; linz_id?: string | number | null; appellation?: string | null; area_sqm?: number | null};
  council?: {name?: string; pipe_feed_available?: boolean} | null;
  subdivision_summary?: {has_pipe_crossing_parcel?: boolean; crossing_pipe_count?: number; has_ac_mains_nearby?: boolean};
  pipes_crossing_parcel?: {network?: string | null; diameter_mm?: number | null; material?: string | null; install_date?: string | null}[];
  geojson?: {type: "FeatureCollection"; features: any[]};
  warnings?: string[]; limitations?: string;
  attribution?: {name?: string; licence?: string; licence_url?: string}[];
  disclaimer?: string;
};
export type DevelopmentReply = {
  status: "not_checked" | "pending" | "failed" | "completed" | "expired";
  available: boolean; saved_at?: string | null; parcel_id?: string | null;
  result: DevelopmentResult | null; notice: string;
};
// Only the documented geometry classification controls map styling. Never HTML.
export function developmentFeatureKind(properties: Record<string, unknown> = {}, geometryType = ""): string {
  if (geometryType.includes("Polygon")) return "parcel";
  const kind = String(properties.network ?? properties.layer ?? properties.kind ?? properties.type ?? "").toLowerCase();
  if (kind.includes("wastewater") || kind.includes("sewer")) return "wastewater";
  if (kind.includes("storm")) return "stormwater";
  if (kind.includes("water")) return "water";
  return "other";
}
export function developmentCrossingText(result: DevelopmentResult): string {
  if (!result.parcel.found) return "No parcel returned for this location";
  if (result.council?.pipe_feed_available === false) return "Council pipe coverage unavailable";
  const summary = result.subdivision_summary;
  if (summary?.has_pipe_crossing_parcel === true) {
    const n = summary.crossing_pipe_count;
    return typeof n === "number" ? `${n} recorded pipe crossing${n === 1 ? "" : "s"}` : "Recorded pipe crossing";
  }
  if (summary?.has_pipe_crossing_parcel === false) return "No crossings recorded in the supplied data";
  return "Pipe crossings not confirmed";
}
