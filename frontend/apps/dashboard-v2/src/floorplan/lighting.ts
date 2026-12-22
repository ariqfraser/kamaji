import { defaults, type Colours } from "./colours"
import type { Metric } from "@kamaji/floorplan/model"
import type { Result } from "@kamaji/floorplan/resolve"

// The cutaway uses separate colours for screen text and light reflected by materials.
// Keep the design's narrow transitions around typical indoor readings for the factory palette.
type Swatch = [number, string, number[]]
const scales: Record<Metric, Swatch[]> = {
  temperature: [
    [14, "#689bff", [0.04, 0.19, 0.87]],
    [15.2, "#80b1ff", [0.073, 0.368, 1]],
    [15.6, "#70e5ee", [0.058, 0.702, 0.822]],
    [16.3, "#9bdafa", [0.27, 0.68, 0.94]],
    [16.4, "#ffad72", [1, 0.358, 0.086]],
    [16.5, "#ffdb51", [1, 0.62, 0.095]],
    [17, "#ff982c", [1, 0.29, 0.045]],
    [18, "#ff6666", [1, 0.079, 0.07]],
  ],
  humidity: [
    [30, "#39c997", [0.04, 0.61, 0.37]],
    [60, "#8eddff", [0.45, 0.68, 0.88]],
    [63, "#52edd2", [0.08, 0.829, 0.734]],
    [66, "#80b1ff", [0.159, 0.471, 1]],
    [80, "#918aff", [0.29, 0.23, 1]],
  ],
}
function rgb(hex: string) {
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
}
export function lighting(metric: Metric, colours: Colours) {
  const stops = colours[metric]
  const scale: Swatch[] = stops.every(
    ({ hex, at }, i) =>
      hex === defaults[metric][i].hex && at === defaults[metric][i].at
  )
    ? scales[metric]
    : stops.map(({ at, hex }) => [at, hex, rgb(hex).map((n) => (n / 255) ** 2)])
  return ({ value, status }: Result) => {
    if (value === null || status !== "fresh")
      return {
        tone: "#9199a5",
        light:
          metric === "humidity" ? [0.395, 0.433, 0.527] : [0.39, 0.438, 0.54],
      }
    let i = 1
    while (i < scale.length - 1 && scale[i][0] < value) i++
    const [a, from, low] = scale[i - 1],
      [b, to, high] = scale[i]
    const t = Math.max(0, Math.min(1, (value - a) / (b - a)))
    const mix = (x: number[], y: number[]) =>
      x.map((n, j) => n + (y[j] - n) * t)
    return {
      tone:
        "#" +
        mix(rgb(from), rgb(to))
          .map((n) => Math.round(n).toString(16).padStart(2, "0"))
          .join(""),
      light: mix(low, high),
    }
  }
}
