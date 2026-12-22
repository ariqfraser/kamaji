import { defaults, valid, type Colours } from "./floorplan/colours"
export type Theme = "light" | "dark" | "system"
type Settings = { theme: Theme; colours: Colours }
export let localSettings = false
const key = "kamaji-v2-settings"
export async function settings(changes?: Partial<Settings>): Promise<Settings> {
  const response = localSettings
    ? null
    : await fetch("/settings.json", {
        cache: "no-store",
        signal: AbortSignal.timeout(10000),
        ...(changes
          ? {
              method: "PATCH",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(changes),
            }
          : {}),
      })
  // Older Kamaji installations serving the Vite proxy lack the V2 settings endpoint.
  if (import.meta.env.DEV && !changes && response?.status === 404)
    localSettings = true
  if (!localSettings && !response?.ok) throw new Error("Settings unavailable")
  const data = localSettings
    ? {
        theme: "dark",
        colours: defaults,
        ...JSON.parse(localStorage.getItem(key) ?? "{}"),
        ...changes,
      }
    : await response!.json()
  if (
    !["dark", "light", "system"].includes(data.theme) ||
    !valid("temperature", data.colours?.temperature) ||
    !valid("humidity", data.colours?.humidity)
  )
    throw new Error("Invalid settings")
  if (localSettings && changes) localStorage.setItem(key, JSON.stringify(data))
  return data
}
