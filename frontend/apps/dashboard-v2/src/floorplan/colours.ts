import settings from "../../../../../backend/defaults/settings.json"
import type { Metric } from "@kamaji/floorplan/model"

type Stop = { at: number; hex: string }
export type Colours = Record<Metric, Stop[]>
export const defaults: Colours = settings.colours
const tones = {
  temperature: ["0.14 260", "0.08 235", "0.15 98", "0.14 60", "0.16 25"],
  humidity: ["0.105 165", "0.105 270"],
}
export function valid(metric: Metric, stops: Stop[]) {
  return (
    Array.isArray(stops) &&
    stops.length === defaults[metric].length &&
    stops.every(
      (s, i) =>
        Number.isFinite(s?.at) &&
        (metric !== "humidity" || (s.at >= 0 && s.at <= 100)) &&
        (!i || s.at > stops[i - 1].at) &&
        /^#[0-9a-f]{6}$/i.test(s.hex)
    )
  )
}
export function paint(metric: Metric, stops: Stop[], i: number) {
  const hex = stops[i].hex
  return hex === defaults[metric][i].hex
    ? `oklch(var(--room-lightness) ${tones[metric][i]})`
    : `oklch(from ${hex} var(--room-lightness) c h)`
}
export function colour(metric: Metric, stops: Stop[], value: number | null) {
  if (value === null) return "var(--muted)"
  if (value <= stops[0].at) return paint(metric, stops, 0)
  for (let i = 1; i < stops.length; i++) {
    const from = stops[i - 1],
      to = stops[i]
    if (value <= to.at) {
      const t = (value - from.at) / (to.at - from.at)
      return `color-mix(in oklch, ${paint(metric, stops, i - 1)}, ${paint(metric, stops, i)} ${100 * t}%)`
    }
  }
  return paint(metric, stops, stops.length - 1)
}
