import { BaseChart } from "./BaseChart"
export function BarChart({
  values,
  labels,
  min,
  max,
  format = String,
  colours = ["var(--foreground)", "var(--chart-2)"],
}: {
  values: (number | null)[]
  colours?: string[]
  labels?: string[]
  min?: number
  max?: number
  format?: (value: number) => string
}) {
  return (
    <BaseChart
      option={{
        tooltip: labels
          ? {
              trigger: "axis",
              confine: true,
              renderMode: "richText",
              valueFormatter: format,
            }
          : undefined,
        grid: {
          left: labels ? 94 : 0,
          right: labels ? 78 : 0,
          top: 0,
          bottom: 0,
        },
        xAxis: { type: "value", min, max, show: false },
        yAxis: [
          {
            type: "category",
            inverse: true,
            show: !!labels,
            axisLine: { show: false },
            axisTick: { show: false },
            axisLabel: {
              interval: 0,
              width: 84,
              overflow: "truncate",
              color: "var(--foreground)",
            },
            data: labels ?? values.map((_, i) => String(i)),
          },
          ...(labels
            ? [
                {
                  type: "category",
                  position: "right",
                  inverse: true,
                  axisLine: { show: false },
                  axisTick: { show: false },
                  axisLabel: { interval: 0, color: "var(--foreground)" },
                  data: values.map((v) => (v == null ? "—" : format(v))),
                },
              ]
            : []),
        ],
        series: [
          {
            type: "bar",
            silent: !labels,
            barWidth: 8,
            showBackground: true,
            backgroundStyle: { color: "var(--muted)", borderRadius: 4 },
            data: values.map((value, i) => ({
              value,
              itemStyle: {
                color: colours[i % colours.length],
                borderRadius: 4,
              },
            })),
          },
        ],
      }}
    />
  )
}
