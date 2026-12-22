import { useEffect, useRef } from "react"
import {
  init,
  use as registerCharts,
  type EChartsCoreOption,
} from "echarts/core"
import { GaugeChart, PieChart, BarChart } from "echarts/charts"
import { GridComponent, TooltipComponent } from "echarts/components"
import { SVGRenderer } from "echarts/renderers"

registerCharts([
  GaugeChart,
  PieChart,
  BarChart,
  GridComponent,
  TooltipComponent,
  SVGRenderer,
])

export function BaseChart({ option }: { option: EChartsCoreOption }) {
  const host = useRef<HTMLDivElement>(null)
  const instance = useRef<ReturnType<typeof init> | null>(null)
  useEffect(() => {
    const element = host.current!
    const chart = init(element, undefined, { renderer: "svg" })
    instance.current = chart
    const observer = new ResizeObserver(() => chart.resize())
    observer.observe(element)
    return () => {
      observer.disconnect()
      chart.dispose()
    }
  }, [])
  useEffect(() => {
    instance.current?.setOption({ animation: false, ...option }, true)
  }, [option])
  return <div aria-hidden="true" className="h-full w-full" ref={host} />
}
