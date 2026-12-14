// Shapes of the rows we read from PostgreSQL (see db/schema.sql)

export type Benchmark = {
  id: number;
  slug: string;
  category: "web" | "algorithm";
  suite: string | null;
  title_en: string;
  title_th: string;
  description_en: string | null;
  description_th: string | null;
  db_engine: string | null;
  unit: string;
  sort_order: number;
};

export type Env = "bme" | "docker";

export type WebResult = {
  benchmark_slug: string;
  language: string;
  environment: Env;
  tier: string;
  tier_order: number;
  tier_name: string | null;
  tier_scenario: string | null;
  threads: number | null;
  connections: number | null;
  duration: string | null;
  endpoint: string;
  rps_mean: number | null;
  rps_sd: number | null;
  rps_ci95_margin: number | null;
  rps_ci95_low: number | null;
  rps_ci95_high: number | null;
  lat_mean_ms: number | null;
  lat_sd_ms: number | null;
  lat_p50_ms: number | null;
  lat_p90_ms: number | null;
  lat_p95_ms: number | null;
  lat_p99_ms: number | null;
  lat_max_ms: number | null;
  cpu_temp_avg_c?: number | null;
  cpu_temp_max_c?: number | null;
  server_cpu_pct?: number | null;
  server_cpu_cores?: number | null;
  server_mem_avg_mb?: number | null;
  server_mem_peak_mb?: number | null;
  server_disk_read_mbs?: number | null;
  server_disk_write_mbs?: number | null;
  server_disk_read_iops?: number | null;
  server_disk_write_iops?: number | null;
  db_cpu_pct?: number | null;
  db_cpu_cores?: number | null;
  db_mem_avg_mb?: number | null;
  db_mem_peak_mb?: number | null;
  db_disk_read_mbs?: number | null;
  db_disk_write_mbs?: number | null;
  db_disk_read_iops?: number | null;
  db_disk_write_iops?: number | null;
  host_disk_read_mbs?: number | null;
  host_disk_write_mbs?: number | null;
  host_disk_read_iops?: number | null;
  host_disk_write_iops?: number | null;
  errors: number | null;
  runs_count: number | null;
};

export type WebCompareResult = Pick<
  WebResult,
  | "benchmark_slug"
  | "language"
  | "environment"
  | "tier"
  | "tier_order"
  | "endpoint"
  | "rps_mean"
  | "rps_ci95_margin"
  | "rps_ci95_low"
  | "rps_ci95_high"
  | "lat_mean_ms"
  | "lat_p50_ms"
  | "lat_p99_ms"
  | "errors"
  | "server_cpu_pct"
  | "server_mem_avg_mb"
  | "db_cpu_pct"
  | "db_mem_avg_mb"
  | "db_disk_write_mbs"
  | "cpu_temp_avg_c"
>;

export type AlgoResult = {
  benchmark_slug: string;
  language: string;
  environment: Env;
  command: string | null;
  mean_s: number | null;
  sd_s: number | null;
  median_s: number | null;
  min_s: number | null;
  max_s: number | null;
  runs_count: number | null;
  times?: number[] | null;
};

export type Batch = {
  id: number;
  created_at: string;
  git_commit: string | null;
};
