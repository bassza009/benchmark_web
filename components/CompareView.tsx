"use client";

import { useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Bar, BarChart, CartesianGrid, Cell, ErrorBar, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { ArrowDownRight, ArrowUpRight, BarChart3, Layers, Plus, Table2, X } from "lucide-react";
import LangLogo from "./LangLogo";
import { axisProps, Card, Select, Toggle } from "./ui";
import { fmtInt, fmtMs, fmtNum, fmtPct, fmtRps, fmtSec, fmtSecAxis } from "@/lib/format";
import { benchmarkTitle, endpointLabel, t, type Lang } from "@/lib/i18n";
import { DOCKER_OPACITY, langColor, sortLanguages } from "@/lib/languages";
import type { AlgoResult, Benchmark, Env, WebCompareResult } from "@/lib/types";

// The whole selection lives in the URL, e.g.
//   /en/compare?type=web&metric=rps_mean&s=web-main-get-no-index|Go|bme|general|1table&s=...
// so the page can be bookmarked and shared.

const MAX_SERIES = 6;
const TIERS = ["poc", "small", "general", "high", "stress"];
const WEB_METRICS = [
  "rps_mean",
  "lat_mean_ms",
  "lat_p99_ms",
  "server_cpu_pct",
  "server_mem_avg_mb",
  "db_cpu_pct",
  "db_mem_avg_mb",
  "db_disk_write_mbs",
  "cpu_temp_avg_c",
] as const;
const HIGHER_IS_BETTER: Record<string, boolean> = {
  rps_mean: true,
  lat_mean_ms: false,
  lat_p99_ms: false,
  server_cpu_pct: false,
  server_mem_avg_mb: false,
  db_cpu_pct: false,
  db_mem_avg_mb: false,
  db_disk_write_mbs: false,
  cpu_temp_avg_c: false,
  mean_s: false,
};

type Type = "web" | "algorithm";
type WebDb = "main" | "pos";
// web: [slug, language, env, tier, endpoint]   algorithm: [slug, language, env]
type SeriesParts = string[];

function niceStep(span: number): number {
  if (span <= 0) return 1;
  const rough = span / 5;
  const pow = Math.pow(10, Math.floor(Math.log10(rough)));
  const frac = rough / pow;
  const mult = frac <= 1 ? 1 : frac <= 2 ? 2 : frac <= 5 ? 5 : 10;
  return mult * pow;
}

function computeXDomain(
  data: { value: number | null; err: number }[],
  zoom: boolean,
): { domain: [number, number | "auto"]; minApplied: number | null } {
  if (!zoom) return { domain: [0, "auto"], minApplied: null };
  const valid = data.filter((d): d is { value: number; err: number } => d.value !== null && Number.isFinite(d.value));
  if (valid.length < 2) return { domain: [0, "auto"], minApplied: null };

  const minLow = Math.min(...valid.map((d) => Math.max(0, d.value - (d.err || 0))));
  const maxHigh = Math.max(...valid.map((d) => d.value + (d.err || 0)));
  if (minLow <= 0 || maxHigh <= 0) return { domain: [0, "auto"], minApplied: null };

  const span = maxHigh - minLow;
  const pad = span > 0 ? span * 0.25 : minLow * 0.1;
  const rawMin = Math.max(0, minLow - pad);
  if (rawMin <= 0) return { domain: [0, "auto"], minApplied: null };

  const step = niceStep(maxHigh - rawMin);
  const minVal = Math.max(0, Math.floor(rawMin / step) * step);
  const maxVal = Math.ceil((maxHigh + (span > 0 ? span * 0.08 : maxHigh * 0.05)) / step) * step;
  if (minVal <= 0 || maxVal <= minVal) return { domain: [0, "auto"], minApplied: null };
  return { domain: [minVal, maxVal], minApplied: minVal };
}

export default function CompareView({
  lang,
  benchmarks,
  webRows,
  algoRows,
}: {
  lang: Lang;
  benchmarks: Benchmark[];
  webRows: WebCompareResult[];
  algoRows: AlgoResult[];
}) {
  const text = t(lang);
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();

  const type: Type = params.get("type") === "algorithm" ? "algorithm" : "web";
  const metric = type === "algorithm" ? "mean_s" : WEB_METRICS.find((m) => m === params.get("metric")) ?? "rps_mean";
  const typeBenchmarks = benchmarks.filter((b) => b.category === type);
  const rowsOf = (slug: string) =>
    (type === "web" ? webRows : algoRows).filter((r) => r.benchmark_slug === slug) as (WebCompareResult | AlgoResult)[];

  // ----- read series from the URL (or build two defaults) -----
  let series: SeriesParts[] = params.getAll("s").map((s) => s.split("|"));
  if (series.length === 0) series = defaultSeries();

  const [zoomAxis, setZoomAxis] = useState(true);
  const [quickDb, setQuickDb] = useState<WebDb>(() => (series[0]?.[0]?.startsWith("web-pos-") ? "pos" : "main"));

  function applyIndexPreset(indexMode: "no-index" | "with-index", db: WebDb = quickDb) {
    const slug = `web-${db}-get-${indexMode}`;
    const avail = webRows.filter((r) => r.benchmark_slug === slug);
    const langs = sortLanguages([...new Set(avail.map((r) => r.language))]).slice(0, MAX_SERIES);
    if (langs.length === 0) return;
    const curEnv = series[0]?.[2] === "docker" ? "docker" : "bme";
    const curTier = TIERS.includes(series[0]?.[3] ?? "") ? series[0][3] : "general";
    const endpoints = [...new Set(avail.map((r) => r.endpoint))].sort();
    const curEp = endpoints.includes(series[0]?.[4] ?? "")
      ? series[0][4]
      : endpoints.includes("4join")
        ? "4join"
        : (endpoints[0] ?? "");
    update({ series: langs.map((l) => [slug, l, curEnv, curTier, curEp]) });
  }

  const isAllNoIndex =
    type === "web" && series.length >= 2 && series.every((s) => s[0] === `web-${quickDb}-get-no-index`);
  const isAllWithIndex =
    type === "web" && series.length >= 2 && series.every((s) => s[0] === `web-${quickDb}-get-with-index`);

  function handleQuickDbChange(nextDb: WebDb) {
    setQuickDb(nextDb);
    if (isAllNoIndex) applyIndexPreset("no-index", nextDb);
    else if (isAllWithIndex) applyIndexPreset("with-index", nextDb);
  }

  function defaultSeries(): SeriesParts[] {
    const slug = typeBenchmarks[0]?.slug;
    if (!slug) return [];
    const languages = sortLanguages([...new Set(rowsOf(slug).map((r) => r.language))]).slice(0, 2);
    return languages.map((l) => (type === "web" ? [slug, l, "bme", "general", firstEndpoint(slug)] : [slug, l, "bme"]));
  }

  function firstEndpoint(slug: string) {
    return [...new Set((rowsOf(slug) as WebCompareResult[]).map((r) => r.endpoint))].sort()[0] ?? "";
  }

  function update(next: { type?: Type; metric?: string; series?: SeriesParts[] }) {
    const p = new URLSearchParams();
    const nextType = next.type ?? type;
    p.set("type", nextType);
    if (nextType === "web") p.set("metric", next.metric ?? metric);
    // Switching type starts over with defaults (series formats differ)
    if (!next.type) (next.series ?? series).forEach((s) => p.append("s", s.join("|")));
    router.replace(`${pathname}?${p}`, { scroll: false });
  }

  // Change one field of one series; if the benchmark changes, keep other fields only if still valid
  function setPart(index: number, part: number, value: string) {
    const nextSeries = series.map((s) => [...s]);
    const s = nextSeries[index];
    s[part] = value;
    if (part === 0 && type === "web") {
      const endpoints = new Set((rowsOf(value) as WebCompareResult[]).map((r) => r.endpoint));
      if (!endpoints.has(s[4])) s[4] = firstEndpoint(value);
    }
    update({ series: nextSeries });
  }

  // ----- look up the row for each series -----
  const resolved = series.map((s, i) => {
    const [slug, language, env, tier, endpoint] = s;
    const row = rowsOf(slug).find(
      (r) =>
        r.language === language &&
        r.environment === env &&
        (type === "algorithm" || ((r as WebCompareResult).tier === tier && (r as WebCompareResult).endpoint === endpoint)),
    );
    const bench = benchmarks.find((b) => b.slug === slug);
    const parts = [language, text.env[env as Env], bench ? benchmarkTitle(bench, lang) : slug];
    if (type === "web") parts.push(text.tiers[tier] ?? tier, endpointLabel(endpoint ?? "", lang));
    return { id: `S${i + 1}`, parts: s, language, env, row, label: parts.join(" · ") };
  });

  const valueOf = (row: WebCompareResult | AlgoResult | undefined) =>
    row ? ((row as Record<string, unknown>)[metric] as number | null) : null;
  const errorOf = (row: WebCompareResult | AlgoResult | undefined) => {
    if (!row) return 0;
    if (metric === "rps_mean") return (row as WebCompareResult).rps_ci95_margin ?? 0;
    if (metric === "mean_s") return (row as AlgoResult).sd_s ?? 0;
    return 0;
  };
  const format = (v: number | null) => {
    if (metric === "rps_mean") return fmtRps(v);
    if (metric === "mean_s") return fmtSec(v);
    if (metric === "server_cpu_pct" || metric === "db_cpu_pct") return v !== null ? `${fmtNum(v, 1)}%` : "–";
    if (metric === "server_mem_avg_mb" || metric === "db_mem_avg_mb") return v !== null ? `${fmtNum(v, 1)} MB` : "–";
    if (metric === "db_disk_write_mbs") return v !== null ? `${fmtNum(v, 2)} MB/s` : "–";
    if (metric === "cpu_temp_avg_c") return v !== null ? `${fmtNum(v, 1)}°C` : "–";
    return fmtMs(v);
  };

  const base = valueOf(resolved[0]?.row);
  const chartData = resolved.map((s) => ({
    name: s.id,
    label: s.label,
    value: valueOf(s.row),
    err: errorOf(s.row),
    language: s.language,
    env: s.env,
  }));

  const chartHeight = Math.max(160, resolved.length * 52 + 40);
  const xDomain = computeXDomain(chartData, zoomAxis);
  const xTickDecimals =
    metric === "rps_mean"
      ? 0
      : typeof xDomain.domain[1] === "number" && xDomain.domain[1] < 20
        ? 2
        : typeof xDomain.domain[1] === "number" && xDomain.domain[1] < 100
          ? 1
          : 0;

  // ----- options for the series pickers -----
  const benchmarkOptions = typeBenchmarks.map((b) => ({ value: b.slug, label: benchmarkTitle(b, lang) }));
  const languageOptions = (slug: string) =>
    sortLanguages([...new Set(rowsOf(slug).map((r) => r.language))]).map((l) => ({ value: l, label: l }));
  const envOptions = (["bme", "docker"] as Env[]).map((e) => ({ value: e, label: text.env[e] }));
  const tierOptions = TIERS.map((k) => ({ value: k, label: text.tiers[k] }));
  const endpointOptions = (slug: string) =>
    [...new Set((rowsOf(slug) as WebCompareResult[]).map((r) => r.endpoint))].sort().map((e) => ({ value: e, label: endpointLabel(e, lang) }));

  return (
    <div className="space-y-4">
      <Card>
        <div className="flex flex-wrap items-end gap-4">
          <Select
            label={text.compare.type}
            value={type}
            onChange={(v) => update({ type: v as Type })}
            options={[
              { value: "web", label: text.compare.web },
              { value: "algorithm", label: text.compare.algorithm },
            ]}
          />
          {type === "web" && (
            <Select
              label={text.compare.metric}
              value={metric}
              onChange={(v) => update({ metric: v })}
              options={WEB_METRICS.map((m) => ({ value: m, label: text.compare.metrics[m] }))}
            />
          )}
        </div>

        {/* Quick 1-click comparison: every language under No Index or With Index */}
        {type === "web" && (
          <div className="mt-4 flex flex-wrap items-end gap-2 border-t border-line pt-3">
            <span className="eyebrow mb-2 mr-1 flex items-center gap-1.5">
              <Layers className="h-3.5 w-3.5 text-accent" />
              {text.compare.quickIndexLabel}
            </span>
            <Select
              label={text.compare.db}
              value={quickDb}
              onChange={(v) => handleQuickDbChange(v as WebDb)}
              options={[
                { value: "pos", label: "PostgreSQL (11.11M)" },
                { value: "main", label: "MySQL (100k)" },
              ]}
            />
            <button
              type="button"
              onClick={() => applyIndexPreset("no-index")}
              aria-pressed={isAllNoIndex}
              className={`rounded-lg border px-3 py-1.5 font-mono text-xs font-semibold transition-colors ${
                isAllNoIndex
                  ? "border-accent bg-accent-soft text-accent shadow-[0_0_12px_-2px_var(--glow)]"
                  : "border-line bg-card-2 text-muted hover:border-accent/50 hover:text-ink"
              }`}
            >
              {text.compare.noIndexAll}
            </button>
            <button
              type="button"
              onClick={() => applyIndexPreset("with-index")}
              aria-pressed={isAllWithIndex}
              className={`rounded-lg border px-3 py-1.5 font-mono text-xs font-semibold transition-colors ${
                isAllWithIndex
                  ? "border-accent bg-accent-soft text-accent shadow-[0_0_12px_-2px_var(--glow)]"
                  : "border-line bg-card-2 text-muted hover:border-accent/50 hover:text-ink"
              }`}
            >
              {text.compare.withIndexAll}
            </button>
          </div>
        )}

        {/* One row of pickers per series */}
        <div className="mt-4 space-y-3">
          {series.map((s, i) => (
            <div key={i} className="flex flex-wrap items-end gap-2 border-t border-line pt-3">
              <span
                className="mb-1 flex h-8 w-10 items-center justify-center rounded-md border-2 bg-card text-xs font-semibold"
                style={{ borderColor: langColor(s[1]) }}
              >
                S{i + 1}
              </span>
              <Select label={text.compare.benchmark} value={s[0]} onChange={(v) => setPart(i, 0, v)} options={benchmarkOptions} />
              <Select label={text.cols.language} value={s[1]} onChange={(v) => setPart(i, 1, v)} options={languageOptions(s[0])} />
              <Select label={text.cols.env} value={s[2]} onChange={(v) => setPart(i, 2, v)} options={envOptions} />
              {type === "web" && (
                <>
                  <Select label={text.cols.tier} value={s[3]} onChange={(v) => setPart(i, 3, v)} options={tierOptions} />
                  <Select label={text.cols.endpoint} value={s[4]} onChange={(v) => setPart(i, 4, v)} options={endpointOptions(s[0])} />
                </>
              )}
              {series.length > 1 && (
                <button
                  onClick={() => update({ series: series.filter((_, j) => j !== i) })}
                  title={text.compare.remove}
                  aria-label={text.compare.remove}
                  className="mb-0.5 rounded-md border border-line p-2 text-faint hover:border-accent hover:text-accent-text"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>
          ))}
        </div>

        {series.length < MAX_SERIES && series.length > 0 && (
          <button
            onClick={() => update({ series: [...series, [...series[series.length - 1]]] })}
            className="mt-3 flex items-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-xs font-bold text-on-accent shadow-[0_0_16px_-2px_var(--glow)]"
          >
            <Plus className="h-4 w-4" />
            {text.compare.addSeries}
          </button>
        )}
      </Card>

      <Card
        title={text.compare.metrics[metric]}
        hint={xDomain.minApplied !== null ? text.compare.axisStartsAt(format(xDomain.minApplied)) : undefined}
        icon={BarChart3}
        actions={<Toggle label={text.compare.zoomAxis} checked={zoomAxis} onChange={setZoomAxis} />}
      >
        <ResponsiveContainer width="100%" height={chartHeight} initialDimension={{ width: 800, height: chartHeight }}>
          <BarChart data={chartData} layout="vertical" margin={{ top: 4, right: 24, left: 8, bottom: 0 }} barCategoryGap="25%">
            <CartesianGrid stroke="var(--line)" horizontal={false} />
            <XAxis
              type="number"
              domain={xDomain.domain}
              allowDataOverflow={xDomain.minApplied !== null}
              {...axisProps}
              tickFormatter={(v) => (metric === "mean_s" ? fmtSecAxis(v) : fmtNum(v, xTickDecimals))}
            />
            <YAxis type="category" dataKey="name" {...axisProps} width={36} />
            <Tooltip
              cursor={{ fill: "var(--accent-soft)" }}
              content={({ active, payload }) => {
                const d = payload?.[0]?.payload as (typeof chartData)[number] | undefined;
                if (!active || !d) return null;
                return (
                  <div className="rounded-lg border border-accent/40 bg-card px-3 py-2 font-mono text-xs shadow-[0_0_16px_-2px_var(--glow)]">
                    <div className="font-medium">{d.name}</div>
                    <div className="text-muted">{d.label}</div>
                    <div className="tabular mt-1 font-medium">{format(d.value)}</div>
                  </div>
                );
              }}
            />
            <Bar dataKey="value" radius={[0, 4, 4, 0]} isAnimationActive={false}>
              {chartData.map((d) => (
                <Cell key={d.name} fill={langColor(d.language)} fillOpacity={d.env === "docker" ? DOCKER_OPACITY : 1} />
              ))}
              <ErrorBar dataKey="err" width={4} stroke="var(--muted)" strokeWidth={1} direction="x" />
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </Card>

      <Card title={text.compare.series} icon={Table2}>
        <div className="overflow-x-auto">
          <table className="tabular w-full text-sm">
            <thead>
              <tr className="border-b border-line text-left text-faint">
                <th className="px-2 py-2 font-medium">#</th>
                <th className="px-2 py-2 font-medium">{text.compare.series}</th>
                <th className="px-2 py-2 text-right font-medium">{text.compare.metrics[metric]}</th>
                <th className="px-2 py-2 text-right font-medium">{text.compare.vsFirst}</th>
                {type === "web" ? (
                  <>
                    <th className="px-2 py-2 text-right font-medium">{text.cols.ci95}</th>
                    <th className="px-2 py-2 text-right font-medium">{text.cols.p50}</th>
                    <th className="px-2 py-2 text-right font-medium">{text.cols.p99}</th>
                    <th className="px-2 py-2 text-right font-medium">{text.cols.errors}</th>
                  </>
                ) : (
                  <>
                    <th className="px-2 py-2 text-right font-medium">{text.cols.sd}</th>
                    <th className="px-2 py-2 text-right font-medium">{text.cols.median}</th>
                  </>
                )}
              </tr>
            </thead>
            <tbody>
              {resolved.map((s, i) => {
                const value = valueOf(s.row);
                const diff = i > 0 && base && value !== null ? ((value - base) / base) * 100 : null;
                const better = diff !== null && diff !== 0 && (diff > 0) === HIGHER_IS_BETTER[metric];
                const web = s.row as WebCompareResult | undefined;
                const algo = s.row as AlgoResult | undefined;
                return (
                  <tr key={s.id} className="border-b border-line last:border-0">
                    <td className="px-2 py-1.5 font-semibold">{s.id}</td>
                    <td className="px-2 py-1.5">
                      <span className="flex items-center gap-2">
                        <LangLogo language={s.language} />
                        {s.label}
                      </span>
                      {!s.row && <span className="text-sm text-accent-text">{text.compare.noData}</span>}
                    </td>
                    <td className="px-2 py-1.5 text-right font-medium">{format(value)}</td>
                    <td className="px-2 py-1.5 text-right">
                      {diff === null ? (
                        "–"
                      ) : (
                        <span className="inline-flex items-center gap-1">
                          {diff > 0 ? <ArrowUpRight className="h-4 w-4" /> : <ArrowDownRight className="h-4 w-4" />}
                          {fmtPct(diff)}
                          <span className="text-muted">({better ? text.compare.better : text.compare.worse})</span>
                        </span>
                      )}
                    </td>
                    {type === "web" ? (
                      <>
                        <td className="px-2 py-1.5 text-right">
                          {web ? `${fmtNum(web.rps_ci95_low, 0)} – ${fmtNum(web.rps_ci95_high, 0)}` : "–"}
                        </td>
                        <td className="px-2 py-1.5 text-right">{fmtMs(web?.lat_p50_ms)}</td>
                        <td className="px-2 py-1.5 text-right">{fmtMs(web?.lat_p99_ms)}</td>
                        <td className="px-2 py-1.5 text-right">{fmtInt(web?.errors)}</td>
                      </>
                    ) : (
                      <>
                        <td className="px-2 py-1.5 text-right">{fmtSec(algo?.sd_s)}</td>
                        <td className="px-2 py-1.5 text-right">{fmtSec(algo?.median_s)}</td>
                      </>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
