import { EmptyState } from "@/components/ui/feedback";

export interface ChartDatum {
  label: string;
  value: number;
  color?: string;
}

const colors = ["#2563eb", "#16a34a", "#f59e0b", "#dc2626", "#7c3aed", "#0891b2"];

export function LineChart({
  title,
  labels,
  series,
  valueSuffix = "",
  height = 220,
}: {
  title: string;
  labels: string[];
  series: { label: string; values: number[]; color?: string }[];
  valueSuffix?: string;
  height?: number;
}) {
  if (!labels.length || !series.length || series.every((s) => s.values.every((v) => v === 0)))
    return <ChartEmpty title={title} />;
  const width = 680;
  const pad = { left: 48, right: 16, top: 18, bottom: 42 };
  const all = series.flatMap((s) => s.values);
  const max = Math.max(1, ...all);
  const step = labels.length > 1 ? (width - pad.left - pad.right) / (labels.length - 1) : 0;
  const y = (v: number) => pad.top + (1 - v / max) * (height - pad.top - pad.bottom);
  return (
    <div>
      <p className="mb-2 font-semibold">{title}</p>
      <svg viewBox={`0 0 ${width} ${height}`} className="h-auto w-full" role="img" aria-label={title}>
        {[0, 0.25, 0.5, 0.75, 1].map((n) => {
          const yy = pad.top + n * (height - pad.top - pad.bottom);
          return (
            <g key={n}>
              <line x1={pad.left} x2={width - pad.right} y1={yy} y2={yy} stroke="#e5e7eb" />
              <text x={pad.left - 8} y={yy + 4} textAnchor="end" fontSize="10" fill="#6b7280">
                {Math.round(max * (1 - n))}
              </text>
            </g>
          );
        })}
        {series.map((s, si) => {
          const points = s.values.map((v, i) => `${pad.left + i * step},${y(v)}`).join(" ");
          return (
            <g key={s.label}>
              <polyline
                fill="none"
                stroke={s.color ?? colors[si % colors.length]}
                strokeWidth="3"
                strokeLinejoin="round"
                strokeLinecap="round"
                points={points}
              >
                <title>{s.label}</title>
              </polyline>
              {s.values.map((v, i) => (
                <circle key={i} cx={pad.left + i * step} cy={y(v)} r="3.5" fill={s.color ?? colors[si % colors.length]}>
                  <title>{`${labels[i]}: ${s.label} ${v}${valueSuffix}`}</title>
                </circle>
              ))}
            </g>
          );
        })}
        {labels.map((label, i) => (
          i % Math.ceil(labels.length / 7) === 0 || i === labels.length - 1 ? (
            <text key={label} x={pad.left + i * step} y={height - 12} textAnchor="middle" fontSize="10" fill="#6b7280">
              {label.length > 10 ? label.slice(0, 10) : label}
            </text>
          ) : null
        ))}
      </svg>
      <ChartLegend series={series.map((s, i) => ({ label: s.label, color: s.color ?? colors[i % colors.length] }))} />
    </div>
  );
}

export function BarChart({
  title,
  data,
  valueSuffix = "",
  height = 220,
}: {
  title: string;
  data: ChartDatum[];
  valueSuffix?: string;
  height?: number;
}) {
  if (!data.length || data.every((d) => d.value === 0)) return <ChartEmpty title={title} />;
  const width = 680;
  const pad = { left: 48, right: 16, top: 18, bottom: 68 };
  const max = Math.max(1, ...data.map((d) => d.value));
  const slot = (width - pad.left - pad.right) / data.length;
  const barWidth = Math.max(12, Math.min(48, slot * 0.68));
  return (
    <div>
      <p className="mb-2 font-semibold">{title}</p>
      <svg viewBox={`0 0 ${width} ${height}`} className="h-auto w-full" role="img" aria-label={title}>
        {[0, 0.25, 0.5, 0.75, 1].map((n) => {
          const yy = pad.top + n * (height - pad.top - pad.bottom);
          return (
            <g key={n}>
              <line x1={pad.left} x2={width - pad.right} y1={yy} y2={yy} stroke="#e5e7eb" />
              <text x={pad.left - 8} y={yy + 4} textAnchor="end" fontSize="10" fill="#6b7280">
                {Math.round(max * (1 - n))}
              </text>
            </g>
          );
        })}
        {data.map((d, i) => {
          const barHeight = d.value / max * (height - pad.top - pad.bottom);
          const x = pad.left + i * slot + (slot - barWidth) / 2;
          const y = height - pad.bottom - barHeight;
          return (
            <g key={d.label}>
              <rect x={x} y={y} width={barWidth} height={barHeight} rx="4" fill={d.color ?? colors[i % colors.length]}>
                <title>{`${d.label}: ${d.value}${valueSuffix}`}</title>
              </rect>
              <text x={x + barWidth / 2} y={height - 42} textAnchor="middle" fontSize="9" fill="#6b7280">
                {d.label.length > 12 ? `${d.label.slice(0, 11)}…` : d.label}
              </text>
              <text x={x + barWidth / 2} y={y - 6} textAnchor="middle" fontSize="10" fontWeight="700" fill="#374151">
                {d.value}{valueSuffix}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

export function DoughnutChart({ title, data }: { title: string; data: ChartDatum[] }) {
  const total = data.reduce((n, d) => n + d.value, 0);
  if (!data.length || total === 0) return <ChartEmpty title={title} />;
  const radius = 58;
  const circumference = 2 * Math.PI * radius;
  let offset = 0;
  return (
    <div>
      <p className="mb-2 font-semibold">{title}</p>
      <div className="grid items-center gap-4 sm:grid-cols-[180px_1fr]">
        <svg viewBox="0 0 180 180" className="mx-auto w-44" role="img" aria-label={title}>
          <circle cx="90" cy="90" r={radius} fill="none" stroke="#f3f4f6" strokeWidth="24" />
          {data.map((d, i) => {
            const length = d.value / total * circumference;
            const segment = (
              <circle
                key={d.label}
                cx="90"
                cy="90"
                r={radius}
                fill="none"
                stroke={d.color ?? colors[i % colors.length]}
                strokeWidth="24"
                strokeDasharray={`${length} ${circumference - length}`}
                strokeDashoffset={-offset}
                transform="rotate(-90 90 90)"
              >
                <title>{`${d.label}: ${d.value}`}</title>
              </circle>
            );
            offset += length;
            return segment;
          })}
          <text x="90" y="86" textAnchor="middle" fontSize="24" fontWeight="700" fill="#111827">{total}</text>
          <text x="90" y="106" textAnchor="middle" fontSize="10" fill="#6b7280">total</text>
        </svg>
        <ChartLegend data={data} />
      </div>
    </div>
  );
}

function ChartLegend({
  data,
  series,
}: {
  data?: ChartDatum[];
  series?: { label: string; color?: string }[];
}) {
  const items = data
    ? data.map((d, i) => ({ label: d.label, color: d.color ?? colors[i % colors.length], value: d.value }))
    : (series ?? []).map((s) => ({ ...s, value: undefined }));
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-2 text-xs text-ink-soft">
      {items.map((item) => (
        <li key={item.label} className="flex items-center gap-2">
          <span className="h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: item.color }} />
          <span>{item.label}</span>
          {item.value !== undefined ? <strong className="tabular-nums text-ink">{item.value}</strong> : null}
        </li>
      ))}
    </ul>
  );
}

function ChartEmpty({ title }: { title: string }) {
  return (
    <div>
      <p className="mb-2 font-semibold">{title}</p>
      <EmptyState title="No chart data available" />
    </div>
  );
}
