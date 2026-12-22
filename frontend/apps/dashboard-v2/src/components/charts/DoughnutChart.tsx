import { BaseChart } from "./BaseChart"
export function DoughnutChart({
  values,
  colours = ["var(--foreground)", "var(--muted)"],
}: {
  values: number[]
  colours?: string[]
}) {
  return (
    <BaseChart
      option={{
        color: colours,
        series: [
          {
            type: "pie",
            silent: true,
            radius: ["72%", "92%"],
            label: { show: false },
            data: values,
          },
        ],
      }}
    />
  )
}
