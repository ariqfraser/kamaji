import polylabel from "polylabel"
import {
  bounds,
  parsePlan,
  metrics,
  sources,
  type Metric,
  type Room,
} from "@kamaji/floorplan/model"
import data from "../../../../default/floorplan.json"
export const plan = parsePlan(data)
export const labels = plan.rooms.map((room) => {
  const [x, y] = polylabel([room.points], 0.01)
  const { width, height } = bounds(room.points)
  return {
    x,
    y,
    size: Math.min(
      0.34,
      width / Math.max(5, room.name.length * 0.61),
      height / 4.6
    ),
  }
})
const rooms = new Map(plan.rooms.map((room) => [room.id, room]))
export function affectedRooms(sensorId: string) {
  function usesSensor(room: Room, metric: Metric): boolean {
    const source = room[metric]
    if (source.type === "sensor") return source.id === sensorId
    return sources(source).some((id) => usesSensor(rooms.get(id)!, metric))
  }
  return plan.rooms.filter((room) =>
    metrics.some((metric) => usesSensor(room, metric))
  )
}
