"use client";
import ContextQuestions from "@/components/ContextQuestions";

import { SERIES as MD_SERIES, marketVerdict } from "@/lib/marketDirection";
import type { MetricKey } from "@/lib/marketDirection";
import { monthLabel as periodMonthLabel, readingCopy } from "@/lib/marketPeriods";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import AppShell from "@/components/AppShell";
import Sparkline from "@/components/Sparkline";
import SuburbTrendChart from "@/components/SuburbTrendChart";
import SuburbTrendsMap from "@/components/SuburbTrendsMap";
import SuburbSelect, { SuburbOption, useSuburbs } from "@/components/SuburbSelect";
import { SuburbTrend, api } from "@/lib/api";
import { fmtMoney, fmtMoneyShort } from "@/lib/format";
import { useT } from "@/lib/i18n";

type Effect = {
  key: string; dollars: number | null; days: number | null; note: string | null;
  /** The 95% interval around `dollars`. Shown next to it, because on one
   *  suburb's sales this is tens of thousands wide and the point estimate on its
   *  own reads as far more exact than it is. */
  low?: number | null;
  high?: number | null;
  /** Sales the estimate was fitted on. */
  n_sales?: number | null;
  /** How it was measured — "regression" when a figure is published. */
  basis?: string | null;
};
type MethodResult = {
  method: string; sales: number; median_price: number | null;
  median_vs_cv: number | null; median_days: number | null;
  timing_sales?: number; cv_sales?: number;
};

type MonthPoint = {
  month: string; sales: number; median_days: number | null;
  sale_vs_cv: number | null; median_price: number | null;
  window_start?: string | null; window_end?: string | null; pooled_sales?: number;
};

type BedSeries = {
  beds: number;          // 1..6, where 6 means "6 or more"
  label: string;         // "3 bed" | "6+ bed"
  sales: number;         // sales in the window for this bedroom count
  points: MonthPoint[];
};

type SuburbStats = {
  suburb: string; active_listings: number; median_asking: number | null;
  sold_count: number; median_sold: number | null; median_ppm2: number | null;
  sales_this_month: number; latest_month: string | null; current_month: string | null;
  monthly: MonthPoint[];
  by_beds: BedSeries[];
  age_selling_times?: { groups: { key: string; sales: number; median_days: number | null }[]; excluded_sales: number } | null;
  median_days: number | null; sale_vs_cv: number | null; effects: Effect[];
  by_method: MethodResult[];
  from_year: number | null; to_year: number | null; years_available: number[];
  auction_edge_pp: number | null;
  best_method: string | null;
  best_edge_pp: number | null;
  method_note: string | null;
  analysis_window?: string; period_start?: string | null; period_end?: string | null;
  timing_sales?: number; cv_sales?: number; asking_count?: number; method_unknown_sales?: number;
};

const METHOD_LABEL: Record<string, string> = {
  auction: "Auction",
  negotiation: "By negotiation",
  tender: "Tender",
  deadline: "Deadline sale",
  fixed: "Asking price",
  unknown: "Not recorded",
};

/** Where the page opens, in order of preference. Mount Wellington by choice.
 *
 *  An ordered list rather than one name so that a suburb missing from a given
 *  week lands on the next recognisable one instead of on whatever happens to
 *  have the most sales — a default that moves with the data opens the page
 *  somewhere different each week for no reason a reader can see.
 */
const PREFERRED_SUBURBS = [
  "Mount Wellington", "Remuera", "Auckland Central", "Mount Eden", "Takapuna",
];

/** Fallback quick-picks, used only if the suburb list fails to load. The real
 *  chips come from the batch, ordered by how many sales are behind them. */
const POPULAR_SUBURBS = [
  "Remuera", "Mount Eden", "Mount Albert", "Ponsonby", "Devonport",
  "Takapuna", "Howick", "Henderson", "Papakura", "Manurewa",
  "Mangere", "Onehunga", "Glen Innes", "Mission Bay", "Greenlane",
];

export default function TrendsPage() {
  return (
    <AppShell>
      <Inner />
    </AppShell>
  );
}

function Inner() {
  const { t } = useT();
  const [suburb, setSuburb] = useState(PREFERRED_SUBURBS[0]);
  // One kind of home at a time. A suburb median across houses AND apartments
  // moves on the mix of what sold rather than on the market, and that swamps
  // the trend it is meant to show. "" = every type, which is where it starts so
  // the page opens on the same figures it always has.
  const [ptype, setPtype] = useState("");
  const [data, setData] = useState<SuburbTrend | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const [retry, setRetry] = useState(0);
  const { options, loading: optsLoading } = useSuburbs();

  // Land on the preferred suburb, MATCHED LOOSELY AND ADOPTED EXACTLY.
  //
  // The old check compared a hard-coded name to the suburb string in the data
  // with ===, so a difference of case or a trailing space read as "not in the
  // batch" for a suburb sitting right there in the dropdown, and the page fell
  // through to whichever suburb had the most sales. Comparing trimmed and
  // lower-cased fixes that; the string that gets selected is the data's own,
  // because that is what the trend query is keyed on.
  //
  // `touched` keeps all of this out of the way the moment a person chooses for
  // themselves — otherwise a late-arriving options list overwrites their pick.
  const [touched, setTouched] = useState(false);
  useEffect(() => {
    const requested = new URLSearchParams(window.location.search).get("suburb")?.trim();
    if (requested && requested.length <= 120) { setSuburb(requested); setTouched(true); }
  }, []);
  useEffect(() => {
    if (touched || !options.length) return;
    const norm = (v: string) => v.trim().toLowerCase();
    if (options.some((o) => norm(o.suburb) === norm(suburb))) return;   // already fine
    const present = PREFERRED_SUBURBS
      .map((s) => options.find((o) => norm(o.suburb) === norm(s)))
      .find(Boolean);
    setSuburb(present ? present.suburb
                      : [...options].sort((a, b) => b.sold - a.sold)[0].suburb);
  }, [options, suburb, touched]);

  const chooseSuburb = (s: string) => { setTouched(true); setSuburb(s); };

  // The quick-pick chips, taken from the data rather than a hard-coded list —
  // the busiest suburbs in the batch are the ones worth one click.
  const quick = [...options].sort((a, b) => b.sold - a.sold).slice(0, 12);

  useEffect(() => {
    let alive = true;
    const controller = new AbortController();
    setLoading(true); setData(null); setError(false);
    const q = new URLSearchParams({ suburb });
    if (ptype) q.set("ptype", ptype);
    api<SuburbTrend>(`/api/dashboards/suburb-trend?${q}`, { signal: controller.signal })
      .then((r) => { if (alive) setData(r); })
      .catch(() => { if (alive) { setData(null); setError(true); } })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; controller.abort(); };
  }, [suburb, ptype, retry]);

  return (
    <div className="px-7 py-6">
      <div className="mb-5">
        <h1 className="font-display text-2xl font-semibold">{t("trends.title")}</h1>
        <p className="text-sm text-muted mt-1 max-w-3xl">
          {t("trends.intro", {
            a: t("trends.introA"),
            b: t("trends.introB"),
          })}
        </p>
      </div>

      <ContextQuestions context={{kind:"suburb",suburb,propertyType:ptype}} />
      <div className="bg-white border border-line rounded-card shadow-soft p-5 mb-5">
        <div className="flex items-center gap-3 flex-wrap">
          <span className="text-[11px] uppercase tracking-wider text-faint font-semibold mr-2">{t("trends.suburb")}</span>
          <SuburbSelect value={suburb} onChange={chooseSuburb} allLabel={null} width={256} />
          <select
            value={ptype}
            onChange={(e) => setPtype(e.target.value)}
            className="apex-suburb-select bg-white border border-line rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-blue"
            aria-label="Property type"
          >
            <option value="">{t("trends.allTypes")}</option>
            <option value="House">{t("ptable.house")}</option>
            <option value="Townhouse">{t("ptable.townhouse")}</option>
            <option value="Apartment">{t("ptable.apartment")}</option>
            <option value="Unit">{t("ptable.unit")}</option>
          </select>
          <span className="text-xs text-muted">{t("trends.orPick")}</span>
          {(quick.length ? quick.map((o) => o.suburb) : POPULAR_SUBURBS).map((s) => (
            <button
              key={s}
              onClick={() => chooseSuburb(s)}
              className={`text-xs px-2.5 py-1 rounded-md border transition-colors ${
                s === suburb
                  ? "bg-blue text-white border-blue"
                  : "bg-paper border-line text-muted hover:border-blue"
              }`}
            >
              {s}
            </button>
          ))}
        </div>
      </div>

      {/* Map (for-sale + sold houses) + what moves value */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 mb-6">
        <div className="bg-white border border-line rounded-card shadow-soft p-3">
          <p className="text-xs text-muted px-1 pb-2">Map counts show records with locations and follow the map’s time-range filter. The analysis beside it has its own selected sales period.</p>
          <SuburbTrendsMap key={`${suburb}:${ptype}`} suburb={suburb} ptype={ptype} />
        </div>
        <SuburbStatsPanel key={`${suburb}:${ptype}`}
          suburb={suburb}
          ptype={ptype}
          trend={data?.points?.map((p) => p.median_asking).filter((v): v is number => v != null)}
        />
      </div>

      {error && <div role="alert" className="text-sm text-red-700">Trends could not load. <button onClick={() => setRetry(n => n + 1)} className="underline">Try again</button></div>}
      {loading && <div className="text-sm text-muted">{t("trends.loading")}</div>}

      {!loading && data && (
        <>
          {/* Top KPI strip */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-5">
            <Kpi label="Median fixed asking price" value={fmtMoneyShort(data.median_asking_current)} note={data.asking_count != null ? `${data.asking_count} of ${data.listing_count ?? 0} current listings have a verified fixed asking price` : "Fixed-price sample only"} />
            <Kpi label={t("trends.liveListings")} value={data.listing_count?.toLocaleString() ?? "—"} />
            <Kpi label={t("trends.snapshotsSoFar")} value={String(data.points.length)} />
          </div>

          {/* Long-term history chart */}
          {/* Our own sales when we have them — they are this suburb's actual
              transactions and they move when the sold data does. The scraped
              portal series is the fallback. */}
          {data.sold_yearly_json || data.long_term_yearly_json ? (
            <SuburbTrendChart
              yearly={data.sold_yearly_json ?? data.long_term_yearly_json}
              suburb={data.suburb}
            />
          ) : (
            <div className="bg-white border border-line rounded-card shadow-soft p-6 text-sm text-muted">
              {t("trends.noLongTerm", { suburb: data.suburb })}
            </div>
          )}

          {/* Our weekly batch view */}
          {data.points.length > 0 && (
            <div className="bg-white border border-line rounded-card shadow-soft p-5 mt-5">
              <div className="flex items-center justify-between mb-3">
                <div>
                  <h3 className="font-display font-semibold text-sm">{t("trends.weeklySnapshots")}</h3>
                  <div className="text-xs text-muted">
                    {t("trends.medianAcross", { suburb: data.suburb })}
                  </div>
                </div>
                <span className="text-xs text-faint">
                  {data.points.length === 1 ? t("trends.snapshotN", { n: data.points.length }) : t("trends.snapshotNPlural", { n: data.points.length })}
                </span>
              </div>

              {data.points.length > 1 ? (
                <>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-4">
                    <div>
                      <div className="text-[11px] uppercase tracking-wider text-faint font-semibold mb-1">{t("trends.medianAsking")}</div>
                      <Sparkline values={data.points.map((p) => p.median_asking)} width={400} height={70} color="#454B54" />
                    </div>
                    <div>
                      <div className="text-[11px] uppercase tracking-wider text-faint font-semibold mb-1">{t("trends.medianEstimate")}</div>
                      <Sparkline values={data.points.map((p) => p.median_market_value)} width={400} height={70} color="#606D80" />
                    </div>
                  </div>
                  <div className="max-w-full overflow-x-auto" role="region" aria-label="Published listing snapshot table" tabIndex={0}>
                  <table className="w-full text-sm mt-3">
                    <thead className="bg-paper text-[10.5px] uppercase tracking-wider text-faint font-semibold">
                      <tr>
                        <th className="text-left px-3 py-2">{t("trends.snapshot")}</th>
                        <th className="text-right px-3 py-2">{t("trends.medianAsking")}</th>
                        <th className="text-right px-3 py-2">{t("trends.medianEstimate")}</th>
                        <th className="text-right px-3 py-2">{t("trends.listings")}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.points.map((pt) => (
                        <tr key={pt.batch_id} className="border-t border-line2">
                          <td className="px-3 py-2">{pt.batch_date}</td>
                          <td className="px-3 py-2 text-right tabular-nums">{fmtMoneyShort(pt.median_asking)}</td>
                          <td className="px-3 py-2 text-right tabular-nums">{fmtMoneyShort(pt.median_market_value)}</td>
                          <td className="px-3 py-2 text-right tabular-nums">{(pt.listing_count ?? 0).toLocaleString()}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  </div>
                </>
              ) : (
                <div className="text-sm text-muted">
                  {t("trends.onlyOne")}
                </div>
              )}
            </div>
          )}

          {data.sample_property_id && (
            <div className="text-xs text-muted mt-4 text-right">
              {t("trends.sampleUsed")}{" "}
              <Link href={`/property/${data.sample_property_id}`} className="text-blue hover:text-blue-dark">
                #{data.sample_property_id}
              </Link>
            </div>
          )}
        </>
      )}
    </div>
  );
}

function Kpi({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="bg-white border border-line rounded-card shadow-soft p-4">
      <div className="text-[10px] uppercase tracking-wider text-faint font-semibold">{label}</div>
      <div className="font-display text-2xl font-bold mt-1">{value}</div>
      {note && <p className="text-xs text-muted mt-1">{note}</p>}
    </div>
  );
}

function SuburbStatsPanel({ suburb, ptype, trend }:
  { suburb: string; ptype?: string; trend?: number[] }) {
  const [s, setS] = useState<SuburbStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [retry, setRetry] = useState(0);
  // How many years back from the newest one to include. null = whatever the
  // server defaults to (the newest year present), which is what the first load
  // asks for — the year list is not known until a reply arrives.
  const [span, setSpan] = useState<number | null>(null);
  const [recent, setRecent] = useState(true);
  // Held separately from `s` so the picker keeps its full list of years while a
  // narrow window is selected; taking them from the current reply would shrink
  // the options to the years already chosen and there would be no way back out.
  const [years, setYears] = useState<number[]>([]);
  // Receiving the year options must not repeat the default statistics request.
  const toYear = span != null ? years[0] : undefined;
  const fromYear = toYear != null && span != null ? toYear - span + 1 : undefined;

  useEffect(() => {
    if (!suburb) return;
    setS(null); setLoading(true); setError(false);
    let alive = true;
    const controller = new AbortController();
    const q = new URLSearchParams({ suburb });
    q.set("analysis_window", recent ? "recent" : "year");
    if (ptype) q.set("ptype", ptype);
    if (toYear != null && fromYear != null) {
      q.set("to_year", String(toYear));
      q.set("from_year", String(fromYear));
    }
    api<SuburbStats>(`/api/properties/suburb-stats?${q}`, { signal: controller.signal })
      .then((r) => {
        if (!alive) return;
        setS(r);
        if (r.years_available?.length) {
          setYears((prev) => (r.years_available.length > prev.length ? r.years_available : prev));
        }
      })
      .catch(() => { if (alive) { setS(null); setError(true); } })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; controller.abort(); };
  }, [suburb, ptype, toYear, fromYear, retry, recent]);

  // Reset to the default window when the suburb changes — a span that made
  // sense in a suburb with ten years of sales is misleading in one with two.
  useEffect(() => { setSpan(null); setYears([]); }, [suburb]);

  const money = (n: number | null | undefined) => (n == null ? "—" : fmtMoneyShort(n));
  /** Signed, so a room the sales say SUBTRACTS value reads as a subtraction
   *  rather than as "+-$40k". */
  const signedMoney = (n: number | null | undefined) =>
    n == null ? "—" : `${n >= 0 ? "+" : "−"}${fmtMoneyShort(Math.abs(n))}`;
  const bed = s?.effects.find((e) => e.key === "bedroom");
  const bath = s?.effects.find((e) => e.key === "bathroom");

  return (
    <div data-testid="suburb-period-summary" className="min-w-0 bg-white border border-line rounded-card shadow-soft p-5 flex flex-col">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="text-[11px] uppercase tracking-wider text-faint font-semibold">{suburb}</div>
        {years.length > 0 && (
          <select
            aria-label="Sales period"
            className="min-w-0 max-w-full text-xs border border-line rounded px-2 py-1 bg-white"
            style={{ fontSize: 16 }}   /* under 16px iOS zooms the page on focus */
            value={recent ? "recent" : span == null ? "" : String(span)}
            onChange={(e) => { setRecent(e.target.value === "recent"); setSpan(e.target.value === "recent" || e.target.value === "" ? null : Number(e.target.value)); }}
          >
            <option value="recent">Latest comparable period</option>
            <option value="">{years[0]} only</option>
            {[2, 3, 5, 10].map((n) => {
              const first = years[0] - n + 1;
              // Only offer a span the data can actually fill, so the panel can
              // never claim a range wider than the sales behind it.
              if (first < years[years.length - 1]) return null;
              return <option key={n} value={n}>{first}–{years[0]}</option>;
            })}
            <option value={years[0] - years[years.length - 1] + 1}>
              All years ({years[years.length - 1]}–{years[0]})
            </option>
          </select>
        )}
      </div>
      <div className="font-display text-3xl font-bold mt-0.5">{money(s?.median_sold)}</div>
      <div className="text-xs text-muted mt-0.5">
        {s
          ? `median sold · ${s.active_listings} currently live · `
            + `${s.sold_count} sold `
            + (windowLabel(s) ?? "")
          : "…"}
      </div>

      {loading && <p role="status" className="text-sm text-muted mt-3">Loading {suburb} statistics…</p>}
      {error && <p role="alert" className="text-sm text-red-700 mt-3">Statistics could not load. <button className="underline" onClick={() => setRetry(n => n + 1)}>Try again</button></p>}
      {/* Three from 640px, two on a normal phone, ONE on a small one.

          The middle step was already here: at 390px three tiles are 110px each
          and "Median days to sell" wraps onto three lines, which makes a short
          label look like a paragraph. Two across fixed that and was assumed to
          hold all the way down — it does not. At 360px, which is a very common
          phone, two across is 126px a tile and the label wraps until the tile
          is 125px TALL: a square of stacked words with a number somewhere in
          it. Measured, not guessed: it is what the responsive suite reports the
          moment that suite is able to run at all. */}
      <div className="grid grid-cols-1 min-[400px]:grid-cols-2 sm:grid-cols-3 gap-2.5 mt-4">
        <StatTile
          k="Recorded sales"
          v={s ? String(s.sold_count) : "—"}
          sub={windowLabel(s)}
        />
        <StatTile k="Median days to sell" v={s?.median_days != null ? String(Math.round(s.median_days)) : "—"}
          sub={`${windowLabel(s) ?? ""}${s?.timing_sales != null ? ` · ${s.timing_sales} sales with timing` : ""}`} />
        <StatTile k="Sale vs CV" v={s?.sale_vs_cv != null ? `${s.sale_vs_cv >= 0 ? "+" : ""}${(s.sale_vs_cv * 100).toFixed(1)}%` : "—"}
          sub={`${windowLabel(s) ?? ""}${s?.cv_sales != null ? ` · ${s.cv_sales} sales with usable CV` : ""}`}
          color={s?.sale_vs_cv != null ? (s.sale_vs_cv >= 0 ? "#176B57" : "#DC2626") : undefined} />
      </div>

      {(s?.age_selling_times?.groups.filter(g => ["under_3", "3_to_8", "8_plus"].includes(g.key) && g.sales > 0 && g.median_days != null && Number.isFinite(g.median_days)).length ?? 0) >= 2 && <section className="mt-5 rounded-2xl border border-black/10 bg-white/60 p-4" aria-label="Selling time by home age">
        <h3 className="text-sm font-semibold">Selling time by home age</h3>
        <p className="text-xs text-muted mt-1">Median recorded days on market · {windowLabel(s)}</p>
        <div className="grid grid-cols-1 min-[400px]:grid-cols-2 gap-3 mt-3">
          {[{ key: "under_3", label: "Under 3 years" }, { key: "3_to_8", label: "3 to under 8 years" }, { key: "8_plus", label: "8 years and older" }].map(({ key, label }) => {
            const group = s?.age_selling_times?.groups.find(g => g.key === key);
            const count = group?.sales ?? 0;
            return <div key={key}>
              <div className="text-xs text-muted">{label}</div>
              <div className="font-display text-2xl font-bold mt-1">{group?.median_days != null ? `${Math.round(group.median_days)} days` : "—"}</div>
              <div className="text-xs text-muted mt-1">{!group ? "Comparison unavailable" : count ? `${count} ${count === 1 ? "sale" : "sales"}${count < 10 ? " · small sample" : ""}` : "Not enough age-and-duration data"}</div>
            </div>;
          })}
        </div>
        <p className="text-[11px] text-muted mt-3">Only sales with a sufficiently precise build date and recorded duration are included. Decade-only dates may be too broad for these age bands. A blank result does not mean no homes of that age sold. Ages are approximate at the time of sale.</p>
        <p className="text-[11px] text-muted mt-2">Recorded durations are not independently verified time to sale. Size, land and condition differ between groups; this comparison does not prove that age makes a home sell faster.</p>
        {!!s?.age_selling_times?.excluded_sales && <p className="text-[11px] text-muted mt-1">{s.age_selling_times.excluded_sales} sales excluded because a usable sale date, price or duration was unavailable.</p>}
      </section>}

      <div className="text-[11px] uppercase tracking-wider text-muted font-semibold mt-5 mb-1">What moves value here</div>
      <MoveRow icon="＋🛏" name="Add a bedroom" note={basisNote(bed)}
        value={bed?.dollars != null ? signedMoney(bed.dollars) : null} muted={bed?.note ?? "measuring…"}
        warn={isConfounded(bed)} />
      <MoveRow icon="＋🛁" name="Add a bathroom" note={basisNote(bath)}
        value={bath?.dollars != null ? signedMoney(bath.dollars) : null}
        muted={bath?.note ?? "measuring…"}
        sub={bath?.days != null ? `sells ~${Math.abs(Math.round(bath.days))} days ${bath.days < 0 ? "faster" : "slower"}` : undefined}
        warn={isConfounded(bath)}
        last />
      {/* This described a method that is no longer used — a regression holding
          floor area constant, which answered "what if this house were divided
          into more rooms" and once reported minus $210,000 a bedroom. What the
          panel does now is compare what 3-bedroom homes sell for here against
          4-bedroom ones, so the text has to say that. */}
      <div className="text-[11px] text-faint mt-3">
        What homes with one more bedroom actually sell for here, against those
        with one fewer — the same kind of home, so it is a like-for-like
        comparison rather than a house against an apartment. Where the sales are
        too varied to separate the room from the house around it, this says so
        instead of showing a number.
      </div>

      {recent && <MarketDirection s={s} />}

      <SalesMethod s={s} />

      {trend && trend.filter((v) => v != null && v > 0).length >= 2 && (
        <div className="mt-4 pt-4 border-t border-line/60">
          <div className="text-[11px] uppercase tracking-wider text-muted font-semibold mb-2">Median asking · recent weeks</div>
          <Sparkline values={trend} width={440} height={64} color="#454B54" />
        </div>
      )}
    </div>
  );
}

/** "so far in August", or a warning when the feed has not caught up yet. */
function monthLabel(s: SuburbStats | null): string {
  if (!s?.current_month) return "so far";
  const name = new Date(`${s.current_month}-01T00:00:00`)
    .toLocaleDateString("en-NZ", { month: "long" });
  if (s.latest_month && s.latest_month < s.current_month) return `so far in ${name} · feed lags`;
  return `so far in ${name}`;
}

// "vs CV" leads because it is the only one of these that can actually show a
// suburb's direction.
//
// Measured on generated sales for a mixed-stock suburb, both smoothed over three
// months: a median price line swung 74% in a market held deliberately FLAT and
// 89% in one rising 19% a year — it cannot tell those two apart, because what
// moves a suburb median month to month is which homes happened to sell. The
// same suburb measured against CV moved 9pp flat and 15-20pp rising, which is
// the real drift. Every sale is compared to its own valuation, so the mix
// cancels out.
// SERIES and the verdict rule live in lib/marketDirection.ts. They were here,
// they have been fixed twice, and the fix came back both times because nothing
// in React is testable without a browser. Now e2e/marketDirection.spec.ts pins
// every direction for every metric.
const SERIES = MD_SERIES;

/** A bedroom count needs this many months on the chart before it is offered.
 *  Two dots is not a trend, and the backend already withholds any month with
 *  fewer than three sales in the band. */
const MIN_BED_MONTHS = 3;

/**
 * The three metrics over the last 13 months.
 *
 * Thirteen, not twelve, so the same month last year sits on the chart. This
 * market is seasonal enough that a 12-month window makes every December look
 * like a downturn, and "is it getting better or worse" is exactly the question
 * that gets answered wrong by comparing a quiet month to a busy one.
 */
function MarketDirection({ s }: { s: SuburbStats | null }) {
  const [metric, setMetric] = useState<MetricKey>("sale_vs_cv");
  // null = every home in the suburb; a number = that bedroom count only.
  const [beds, setBeds] = useState<number | null>(null);

  // Only offer a bedroom count that actually has a line to draw. The backend
  // withholds a month with fewer than three sales in the band, so a count can
  // exist in the data and still be too thin to chart — offering it would hand
  // back an empty panel.
  const bands = (s?.by_beds ?? []).filter(
    (b) => b.points.filter((p) => p.median_price != null).length >= MIN_BED_MONTHS,
  );
  const picked = beds == null ? null : bands.find((b) => b.beds === beds) ?? null;
  const pts = picked ? picked.points : s?.monthly ?? [];
  const spec = SERIES.find((x) => x.key === metric)!;
  if (!s || (s.monthly ?? []).length < 3) return null;

  const raw = pts.map((p, i) => (metric === "sales"
    ? (p.pooled_sales ?? pts.slice(Math.max(0, i - 2), i + 1).reduce((n, x) => n + x.sales, 0))
    : p[metric]));
  const selectedIndex = s?.analysis_window === "recent" && s.period_end
    ? pts.findIndex(p => p.month === s.period_end) : -1;
  const known = raw.map((v, i) => [i, v] as const).filter(([i, v]) => v != null && (selectedIndex < 0 || i <= selectedIndex)) as [number, number][];
  // Not enough of THIS metric for THIS bedroom count — 5-bed homes may sell
  // often enough to price but not often enough to time. Say so in place of the
  // chart and keep the buttons on screen; unmounting the panel would take the
  // controls away with it and strand whoever just pressed one.
  const thin = known.length === 0 || (selectedIndex >= 0 && raw[selectedIndex] == null);

  // The current month is only part-counted, so it must not drive the verdict:
  // three sales into August against twelve in a finished month reads as a
  // collapse every time, in a market that has not moved. It stays ON the chart —
  // it is real — but drawn as partial and left out of the comparison.
  const partialIdx = s.current_month ? pts.findIndex((p) => p.month === s.current_month) : -1;
  const settled = known.filter(([i]) => i !== partialIdx);

  const fmtV = (v: number) =>
    metric === "median_price" ? fmtMoneyShort(v)
      : metric === "sales" ? String(Math.round(v))
      : metric === "median_days" ? `${Math.round(v)} days`
      : `${v >= 0 ? "+" : ""}${(v * 100).toFixed(1)}%`;

  // Direction is read off the last three COMPLETED months against the three
  // before them, not the two end points: a single quiet month is not a trend.
  // By CALENDAR month, with the part-counted month nulled out — the verdict
  // steps back three months, so it needs the gaps, not a compacted list.
  const V = marketVerdict(
    raw.map((v, i) => (i === partialIdx || (selectedIndex >= 0 && i > selectedIndex) ? null : (v ?? null))), metric);
  const { delta, improving, flat } = V;

  const W = 440, H = 92, PAD = 6;
  const vals = known.map(([, v]) => v);
  const lo = vals.length ? Math.min(...vals) : 0;
  const hi = vals.length ? Math.max(...vals) : 1;
  const span = hi - lo || 1;
  const x = (i: number) => PAD + (i / Math.max(1, pts.length - 1)) * (W - PAD * 2);
  const y = (v: number) => H - PAD - ((v - lo) / span) * (H - PAD * 2);
  const pathOf = (ps: [number, number][]) =>
    ps.map(([i, v], n) => `${n ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(" ");
  // Ink for history; colour for the window the verdict is actually about.
  //
  // The verdict above compares the last three completed months with the three
  // before them — deliberately, because one quiet month is not a trend. So the
  // COLOURED part of the line has to be those three months, not just the final
  // step. Painting only the last step meant a line could fall while wearing the
  // colour of a six-month comparison that went the other way: on "days to sell"
  // that drew a DOWNWARD step in RED, which reads as "selling faster is bad"
  // when it is the opposite. Now what is coloured is what the sentence above it
  // is describing.
  //
  // Direction is read through the metric, never off the pixels: fewer days on
  // market is an improving market, so `improving` (not "went up") picks green.
  const hasPartial = partialIdx >= 0 && known.some(([i]) => i === partialIdx);
  const dirColour = flat ? "#7A8698" : improving ? "#176B57" : "#D4503E";
  // known[0][0] — with no bracket — is what crashed this page.
  //
  // The guard above only checks that the suburb has THREE MONTHS, not that the
  // chosen metric has a value in any of them. Pick a property type whose sales
  // carry no days-on-market, or whose months were each too thin to publish a
  // median, and `known` is empty while `monthly` is not: this line then read
  // element [0] of an empty array and threw, white-screening the whole trends
  // page. Reported as "select house, townhouse, apartment, unit and it
  // crashes", which is exactly when it happens.
  const verdictFrom = settled.length >= 3
    ? settled[settled.length - 3][0]
    : (settled[0]?.[0] ?? known[0]?.[0] ?? 0);
  const startIdx = Math.max(0, known.findIndex(([i]) => i === verdictFrom));
  const solid = pathOf(known.slice(0, startIdx + 1));
  const lead = pathOf(hasPartial ? known.slice(startIdx, -1) : known.slice(startIdx));
  // The run into a part-counted month stays dashed, so an incomplete figure
  // never reads as a finished one.
  const dashed = hasPartial && known.length > 1 ? pathOf(known.slice(-2)) : "";
  const last = known[known.length - 1] ?? [0, 0];
  // The big number is the window the VERDICT is about — the last three
  // completed months — not the single newest one.
  //
  // It used to be the newest completed month, and that is how a suburb running
  // 70 days in January, ~20 in April and May, then 44 in June rendered as
  // "44 days in Jun 26 ▼ improving vs the 3 months before". Both halves true:
  // 44 is June, and Apr-Jun (28.7) really is an improvement on Jan-Mar (57.7).
  // Side by side they say "44 days is an improvement", which is not what either
  // half means. A number and a verdict on one line have to be about one thing.
  //
  // The part-counted month stays on the chart, dashed, and out of both.
  const headlineValue = V.value;
  const headlineMonth = V.index >= 0 ? pts[V.index]?.month : undefined;
  const reading = readingCopy(pts.map((p, i) => ({...p, pooled_sales: p.pooled_sales ?? pts.slice(Math.max(0, i - 2), i + 1).reduce((n, x) => n + x.sales, 0)})), V, metric, s.current_month);
  const zeroY = metric === "sale_vs_cv" && lo < 0 && hi > 0 ? y(0) : null;

  return (
    <div className="mt-4 pt-4 border-t border-line/60">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-2">
        <div className="text-[11px] uppercase tracking-wider text-muted font-semibold">
          Recent recorded sales
        </div>
        <div className="flex gap-1">
          {SERIES.map((x2) => (
            <button key={x2.key} onClick={() => setMetric(x2.key)}
              className={`text-[11px] px-2 py-1 rounded-md font-semibold ${
                metric === x2.key ? "bg-blue text-white" : "text-muted hover:bg-paper"}`}>
              {x2.label}
            </button>
          ))}
        </div>
      </div>

      {/* A suburb median is a mix. A 2-bed unit and a 5-bed villa share a
          postcode and nothing else, so the blended line moves whenever the MIX
          moves, even when neither market did. These pick one out. */}
      {bands.length > 0 && (
        <div className="flex items-center gap-1 flex-wrap mb-2">
          <span className="text-[10px] uppercase tracking-wider text-faint font-semibold mr-1">
            Bedrooms
          </span>
          <button onClick={() => setBeds(null)}
            className={`text-[11px] px-2 py-0.5 rounded-md font-semibold border ${
              beds == null ? "bg-ink text-white border-ink"
                : "border-line text-muted hover:border-blue"}`}>
            All
          </button>
          {bands.map((b) => (
            <button key={b.beds} onClick={() => setBeds(b.beds)}
              title={`${b.sales} sales in the last ${s.monthly.length} months`}
              className={`text-[11px] px-2 py-0.5 rounded-md font-semibold border ${
                beds === b.beds ? "bg-ink text-white border-ink"
                  : "border-line text-muted hover:border-blue"}`}>
              {b.label.replace(" bed", "")}
            </button>
          ))}
        </div>
      )}

      {thin ? (
        <div className="text-xs text-muted py-6">
          Not enough {picked ? `${picked.label} ` : ""}sales to chart {spec.label.toLowerCase()}
          {picked ? " for this size" : ""}. Try another measure or bedroom count.
          {headlineMonth && <p className="mt-1">Most recent period shown: {reading.period}.</p>}
          {reading.notice && <p className="mt-1">{reading.notice}</p>}
        </div>
      ) : (
      <>
      <div className="flex flex-wrap items-baseline gap-2">
        <div data-testid="recent-reading-value" className="font-display text-2xl font-bold tabular-nums">
          {headlineValue == null ? "—" : fmtV(headlineValue)}
        </div>
        {headlineMonth && (
          <div className="text-[11px] text-faint">
            {reading.period}
          </div>
        )}
        {/* The arrow points where the NUMBER went; the colour and the word say
            whether that is good. For every metric but one those are the same
            thing, which is how the arrow came to be drawn from `improving`.
            Days to sell is the exception: fewer days is a better market, so a
            falling figure was being shown as "▼ softening" in red — a down
            arrow next to the word for getting worse, on a number that had gone
            down. It read as "days fell and that is bad", which is the opposite
            of what it means. */}
        <div className={`text-xs font-semibold ${
          flat ? "text-faint" : improving ? "text-under" : "text-danger"}`}>
          {V.thin ? "" : `${flat ? "" : V.arrow + " "}${reading.movement}`}
        </div>
      </div>
      <p className="text-xs text-muted mt-1">{reading.comparison}</p>
      {reading.notice && <p className="text-xs text-amber-800 mt-1" role="note">{reading.notice}</p>}
      {reading.partial && <p className="text-[11px] text-faint mt-1">{reading.partial}</p>}

      <svg viewBox={`0 0 ${W} ${H}`} width="100%" height={H} className="mt-1 overflow-visible"
           role="img" aria-label={`${spec.label} by month`}>
        {zeroY != null && (
          <line x1={PAD} x2={W - PAD} y1={zeroY} y2={zeroY} stroke="#E1E7EF" strokeDasharray="3 3" />
        )}
        <path d={solid} fill="none" stroke="#454B54"
              strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
        {lead && (
          <path d={lead} fill="none" stroke={dirColour} strokeWidth="2"
                strokeLinejoin="round" strokeLinecap="round" />
        )}
        {dashed && (
          <path d={dashed} fill="none" stroke={dirColour} strokeWidth="2"
                strokeDasharray="4 4" strokeLinejoin="round" strokeLinecap="round" />
        )}
        <circle cx={x(last[0])} cy={y(last[1])} r="3.5"
                fill={hasPartial ? "#fff" : dirColour}
                stroke={hasPartial ? dirColour : "none"} strokeWidth="2" />
      </svg>

      <div className="flex justify-between text-[11px] text-faint">
        <span>{monthShort(pts[0].month)}</span>
        <span>{monthShort(pts[pts.length - 1].month)}{hasPartial && " · part month"}</span>
      </div>
      <div className="text-[11px] text-faint mt-1">
        {spec.label} · rolling selected-period readings ·{" "}
        {picked
          ? `${picked.label} homes only · ${picked.sales} sales`
          : "recorded sales in this scope"}
        {picked && ". A month with fewer than three sales of this size is left off the line."}
      </div>
      </>
      )}
    </div>
  );
}

/** Which sales a window figure was taken over — "in 2026", "2019–2026".
 *
 *  The tile and the monthly chart both say "days to sell" and they are not the
 *  same measurement: the tile is every sale in the chosen window, the chart is
 *  one month at a time. Unlabelled, a tile reading 45 beside a chart reading 38
 *  looks like one of them is broken. */
function windowLabel(s: SuburbStats | null): string | undefined {
  if (s?.period_start && s?.period_end) return s.period_start === s.period_end
    ? periodMonthLabel(s.period_end) : `${periodMonthLabel(s.period_start)}–${periodMonthLabel(s.period_end)}`;
  if (!s?.from_year || !s?.to_year) return undefined;
  const years = s.from_year === s.to_year ? `in ${s.to_year}` : `${s.from_year}–${s.to_year}`;
  return s.latest_month ? `${years} · latest recorded sale ${periodMonthLabel(s.latest_month)}` : years;
}

function monthShort(m: string): string {
  return new Date(`${m}-01T00:00:00`).toLocaleDateString("en-NZ", { month: "short", year: "2-digit" });
}

/**
 * Which way of selling does best in this suburb.
 *
 * Ranked on sale price against CV, NOT on sale price. Ranking on price would
 * only reveal which method the biggest houses use — in testing, auctions showed
 * a $510k higher median while actually achieving 6 points LESS against CV than
 * private treaty. CV is the one benchmark every sale here shares.
 */
function SalesMethod({ s }: { s: SuburbStats | null }) {
  const rows = s?.by_method ?? [];
  if (!s) return null;

  const level = s.best_edge_pp != null && s.best_edge_pp < 0.1;
  const best = s.best_method && !level ? METHOD_LABEL[s.best_method] ?? s.best_method : null;
  const pct = (v: number | null | undefined) =>
    v == null ? "—" : `${v >= 0 ? "+" : ""}${(v * 100).toFixed(1)}%`;

  return (
    <div className="mt-4 pt-4 border-t border-line/60">
      <div className="text-[11px] uppercase tracking-wider text-muted font-semibold mb-2">
        Recorded sale methods · {windowLabel(s)}
      </div>

      {best ? (
        <div className="text-sm">
          <span className="font-semibold">{best}</span>
          {s.best_edge_pp != null && s.best_edge_pp >= 0.1 ? (
            <span className="text-muted">
              {" "}recorded a median <span className="font-semibold text-text">
                {s.best_edge_pp.toFixed(1)} points
              </span>{" "}more against CV than the next best method
            </span>
          ) : (
            <span className="text-muted"> comes out ahead, but only just</span>
          )}
        </div>
      ) : (
        <div className="text-sm text-muted">{level ? "Recorded results are effectively level; no clear leading method." : s.method_note ?? "Not enough sales to judge"}</div>
      )}

      {rows.length > 0 && (
        <div className="mt-2.5 overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="text-faint">
                <th className="text-left font-medium py-1">Method</th>
                <th className="text-right font-medium py-1">Sales</th>
                <th className="text-right font-medium py-1">vs CV</th>
                <th className="text-right font-medium py-1">Median</th>
                <th className="text-right font-medium py-1">Days</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((m) => {
                const isBest = !!best && m.method === s.best_method;
                const thin = (m.cv_sales ?? m.sales) < 5;
                return (
                  <tr key={m.method} className="border-t border-line/50">
                    {/* No marker beside the winning row. The sentence above
                        already names it, the row is already bold and its figure
                        is already green — a filled coloured dot was a fourth
                        way of saying the same thing, and it reads as a status
                        light rather than as a ranking. */}
                    <td className={`py-1.5 ${isBest ? "font-semibold" : ""}`}>
                      {METHOD_LABEL[m.method] ?? m.method}
                    </td>
                    <td className="text-right tabular-nums text-muted">
                      {m.sales}{thin && <span className="text-faint" title="too few to judge"> *</span>}
                    </td>
                    <td className={`text-right tabular-nums font-semibold ${
                      m.median_vs_cv == null ? "text-faint"
                        : m.median_vs_cv >= 0 ? "text-under" : "text-danger"}`}>
                      {pct(m.median_vs_cv)}{m.cv_sales != null && <div className="text-[10px] text-muted font-normal">{m.cv_sales} sales</div>}
                    </td>
                    <td className="text-right tabular-nums text-muted">
                      {m.median_price != null ? fmtMoneyShort(m.median_price) : "—"}
                    </td>
                    <td className="text-right tabular-nums text-muted">
                      {m.median_days != null ? Math.round(m.median_days) : "—"}
                      {m.timing_sales != null && <div className="text-[10px] text-muted">{m.timing_sales} with timing</div>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot><tr className="border-t border-line font-semibold">
              <td className="py-2">All methods</td><td className="text-right">{s.sold_count}</td>
              <td className="text-right">{pct(s.sale_vs_cv)}</td>
              <td className="text-right">{s.median_sold != null ? fmtMoneyShort(s.median_sold) : "—"}</td>
              <td className="text-right">{s.median_days != null ? Math.round(s.median_days) : "—"}</td>
            </tr></tfoot>
          </table>
          <div className="text-[11px] text-faint mt-2">
            Only sales with a usable CV or recorded duration contribute to that measure. Rows marked * have too few sales to compare reliably. Missing methods remain “Not recorded”.
            {" "}The All methods median uses the individual sales, not an average of the method medians.
          </div>
        </div>
      )}
    </div>
  );
}

function StatTile({ k, v, color, sub }: { k: string; v: string; color?: string; sub?: string }) {
  return (
    <div className="border border-line rounded-xl px-3 py-2.5">
      <div className="text-[9.5px] uppercase tracking-wider text-faint font-semibold">{k}</div>
      <div className="font-display text-lg font-bold mt-1" style={color ? { color } : undefined}>{v}</div>
      {sub && <div className="text-[10px] text-faint mt-0.5">{sub}</div>}
    </div>
  );
}

/** The row's sub-line: the range the figure actually sits in, and the sample it
 *  came from. The range is the point of it — a single number invites the reader
 *  to treat "+$55k" as a fact about their house, when what the sales support is
 *  "somewhere around $20k to $90k". */
function basisNote(e?: Effect): string {
  if (!e || e.dollars == null) return "from the sales in this suburb";
  const parts: string[] = [];
  if (e.low != null && e.high != null) {
    parts.push(`likely ${fmtMoneyShort(e.low)}–${fmtMoneyShort(e.high)}`);
  }
  if (e.n_sales) parts.push(`${e.n_sales} sales`);
  return parts.join(" · ") || "from the sales in this suburb";
}

/** True when the interval is so wide that the headline number should not be
 *  leaned on — the sales point in a direction but not to an amount. */
function isConfounded(e?: Effect): boolean {
  if (!e || e.dollars == null || e.low == null || e.high == null) return false;
  return (e.high - e.low) / 2 > Math.abs(e.dollars) * 0.75;
}

function MoveRow({ icon, name, note, value, muted, sub, last, warn }: {
  icon: string; name: string; note: string; value: string | null; muted: string;
  sub?: string; last?: boolean; warn?: boolean;
}) {
  // Stacks below 640px. Side by side inside this card there is about 276px to
  // share, and the value column is flex-none — so it took its ~139px and the
  // text absorbed the entire shortfall, collapsing to its longest word and
  // printing "Add a bedroom" one word per line down the card. Measured: the
  // name went from 77px over two lines to 150px on one.
  return (
    <div className={`flex flex-col items-start gap-1.5 sm:flex-row sm:items-center sm:justify-between sm:gap-3 py-3 ${last ? "" : "border-b border-line/60"}`}>
      <div className="flex items-center gap-3 min-w-0 w-full sm:w-auto">
        <span className="w-9 h-9 rounded-lg bg-blue/10 text-blue flex items-center justify-center text-base flex-none">{icon}</span>
        <div className="min-w-0">
          <div className="font-medium text-sm">{name}</div>
          <div className={`text-xs truncate ${warn ? "text-danger" : "text-muted"}`}
               title={warn ? "Not size-matched — this figure includes the extra floor area, not just the room" : undefined}>
            {warn && "⚠ "}{note}
          </div>
        </div>
      </div>
      {/* Indented to the text above it on a phone, so the row still reads as
          one item rather than two stacked ones. */}
      <div className="text-left ml-12 sm:ml-0 sm:text-right sm:flex-none">
        {value ? (
          <>
            <div className="font-bold text-base" style={{ color: warn ? "#7A8698" : "#176B57" }}>{value}</div>
            {sub && <div className="text-xs text-muted">{sub}</div>}
          </>
        ) : (
          <div className="text-xs text-faint">{muted}</div>
        )}
      </div>
    </div>
  );
}
