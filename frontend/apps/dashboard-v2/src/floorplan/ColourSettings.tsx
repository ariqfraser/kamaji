import { useState } from "react"
import { useDispatch, useSelector } from "react-redux"
import { Thermometer, Droplets, RotateCcw } from "lucide-react"
import { Card, CardContent } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { coloursChanged, type RootState } from "../store"
import { defaults, paint, valid } from "./colours"

import { settings, localSettings } from "../settings"
const sections = [
  {
    metric: "temperature",
    title: "Temperature",
    unit: "°C",
    Icon: Thermometer,
  },
  { metric: "humidity", title: "Humidity", unit: "%", Icon: Droplets },
] as const

export default function ColourSettings() {
  const saved = useSelector((state: RootState) => state.floorplan.colours)
  const dispatch = useDispatch()
  const [draft, setDraft] = useState(saved)
  const [message, setMessage] = useState("")
  const ready = sections.every(({ metric }) => valid(metric, draft[metric]))
  const [saving, setSaving] = useState(false)
  async function save() {
    setSaving(true)
    try {
      await settings({ colours: draft })
      dispatch(coloursChanged(draft))
      setMessage("Colours saved.")
    } catch {
      setMessage("Unable to save colours on Kamaji.")
    } finally {
      setSaving(false)
    }
  }
  return (
    <div className="flex-1 overflow-y-auto">
      <form
        className="mx-auto max-w-2xl space-y-5 p-4 [--room-lightness:0.86] sm:p-6 dark:[--room-lightness:0.38]"
        onSubmit={(e) => {
          e.preventDefault()
          if (ready && !saving) void save()
        }}
      >
        <p className="text-sm text-muted-foreground">
          Choose a colour and value for each gradient stop. Brightness adapts to
          your theme.{" "}
          {localSettings
            ? "Changes are saved in this browser."
            : "Changes apply to everyone when they next load the dashboard."}
        </p>
        {sections.map(({ metric, title, unit, Icon }) => {
          const stops = draft[metric]
          const first = stops[0].at,
            last = stops[stops.length - 1].at
          const ok = valid(metric, stops)
          const gradient = ok
            ? stops
                .map(
                  (s, i) =>
                    paint(metric, stops, i) +
                    " " +
                    (100 * (s.at - first)) / (last - first) +
                    "%"
                )
                .join(", ")
            : ""
          return (
            <Card key={metric} size="sm">
              <CardContent className="space-y-4">
                <h2 className="flex items-center gap-2 font-heading text-lg font-semibold">
                  <Icon className="size-5" />
                  {title}
                </h2>
                {ok ? (
                  <div
                    className="h-5 rounded-sm"
                    style={{
                      background: `linear-gradient(to right in oklch, ${gradient})`,
                    }}
                  />
                ) : (
                  <p role="alert" className="text-sm text-destructive">
                    Enter increasing values
                    {metric === "humidity" ? " between 0 and 100" : ""}.
                  </p>
                )}
                {stops.map((stop, i) => {
                  function update(change: Partial<typeof stop>) {
                    setMessage("")
                    setDraft({
                      ...draft,
                      [metric]: stops.map((s, j) =>
                        i === j ? { ...s, ...change } : s
                      ),
                    })
                  }
                  return (
                    <div key={i} className="flex items-center gap-3">
                      <Input
                        type="color"
                        className="size-11 shrink-0 cursor-pointer border-0 p-0"
                        aria-label={title + " colour " + (i + 1)}
                        value={stop.hex}
                        onChange={(e) => update({ hex: e.target.value })}
                      />
                      <span className="flex-1 font-mono text-xs text-muted-foreground">
                        {stop.hex}
                      </span>
                      <Input
                        type="number"
                        step="any"
                        required
                        className="w-24 text-right"
                        aria-label={title + " stop " + (i + 1)}
                        value={Number.isFinite(stop.at) ? stop.at : ""}
                        onChange={(e) => update({ at: e.target.valueAsNumber })}
                      />
                      <span className="w-5 text-sm">{unit}</span>
                    </div>
                  )
                })}
              </CardContent>
            </Card>
          )
        })}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              setDraft(defaults)
              setMessage("Save changes to restore the defaults.")
            }}
          >
            <RotateCcw />
            Restore defaults
          </Button>
          <Button type="submit" disabled={saving || !ready || draft === saved}>
            Save changes
          </Button>
        </div>
        <p role="status" className="text-sm">
          {message}
        </p>
      </form>
    </div>
  )
}
