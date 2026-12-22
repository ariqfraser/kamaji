import { BaseChart } from "./BaseChart"
export function GaugeChart({
  value,
  max = 100,
  colour = "var(--foreground)",
}: {
  value: number
  max?: number
  colour?: string
}) {
  return (
    <BaseChart
      option={{
        series: [
          {
            type: "gauge",
            silent: true,
            radius: "95%",
            max,
            axisLine: {
              roundCap: true,
              lineStyle: { width: 9, color: [[1, "var(--muted)"]] },
            },
            progress: {
              show: true,
              roundCap: true,
              width: 9,
              itemStyle: { color: colour },
            },
            pointer: { show: false },
            axisTick: { show: false },
            splitLine: { show: false },
            axisLabel: { show: false },
            detail: { show: false },
            data: [{ value }],
          },
        ],
      }}
    />
  )
}
