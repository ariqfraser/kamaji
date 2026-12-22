import { useLayoutEffect, useRef } from "react"
import { select } from "d3-selection"
import "d3-transition"
import { zoom, zoomIdentity } from "d3-zoom"
import {
  bounds,
  type Room,
} from "@kamaji/floorplan/model"

export function useViewport(
  rooms: Room[],
  focused: string | null,
  reset: number
) {
  const svg = useRef<SVGSVGElement>(null)
  const layer = useRef<SVGGElement>(null)
  useLayoutEffect(() => {
    const element = svg.current
    if (!element) return
    const canvas = select(element)
    const group = select(layer.current!)
    const plan = bounds(rooms.flatMap((room) => room.points))
    const room = rooms.find((room) => room.id === focused)
    const target = room ? bounds(room.points) : plan
    const gesture = zoom<SVGSVGElement, unknown>()
      .clickDistance(5)
      .on("zoom", (event) => group.attr("transform", event.transform))
    canvas.call(gesture).on("dblclick.zoom", null)
    const fit = (animate: boolean) => {
      const { width, height } = element.getBoundingClientRect()
      if (!width || !height) return
      const base = Math.min(width / plan.width, height / plan.height) * 0.92
      const scale = room
        ? Math.min(
            base * 8,
            (0.8 * width) / target.width,
            (0.8 * height) / target.height
          )
        : base
      gesture
        .extent([
          [0, 0],
          [width, height],
        ])
        .scaleExtent([base, base * 8])
        .constrain((transform) => {
          // Keep the centre of the viewport inside the floorplan at every scale.
          const [x, y] = transform.invert([width / 2, height / 2])
          return transform.translate(
            x - Math.max(plan.x, Math.min(x, plan.x + plan.width)),
            y - Math.max(plan.y, Math.min(y, plan.y + plan.height))
          )
        })
      const transform = zoomIdentity
        .translate(width / 2, height / 2)
        .scale(scale)
        .translate(-target.x - target.width / 2, -target.y - target.height / 2)
      canvas.interrupt()
      if (animate && !matchMedia("(prefers-reduced-motion: reduce)").matches)
        canvas.transition().duration(300).call(gesture.transform, transform)
      else canvas.call(gesture.transform, transform)
    }
    fit(!!element.getAttribute("data-ready"))
    element.setAttribute("data-ready", "true")
    let size = element.getBoundingClientRect()
    const observer = new ResizeObserver(() => {
      const next = element.getBoundingClientRect()
      if (size.width !== next.width || size.height !== next.height) fit(false)
      size = next
    })
    observer.observe(element)
    return () => {
      observer.disconnect()
      canvas.interrupt().on(".zoom", null)
    }
  }, [rooms, focused, reset])
  return { svg, layer }
}

