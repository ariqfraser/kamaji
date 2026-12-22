import { defaults, type Colours } from "./floorplan/colours"
import { system } from "./system/system"
import {
  configureStore,
  createSlice,
  type PayloadAction,
} from "@reduxjs/toolkit"
import type { Metric } from "@kamaji/floorplan/model"
import type { Sample } from "@kamaji/floorplan/resolve"

type Sensor = Sample & { id: string; alias: string; room: string }
type State = {
  colours: Colours
  metric: Metric
  focused: string | null
}
type LiveState = {
  selectedId: string | null
  sensors: Sensor[]
  previous: Sensor[]
  connection: string
  now: number
}
const initialState: State = {
  colours: defaults,
  metric: "temperature",
  focused: null,
}
const liveState: LiveState = {
  selectedId: null,
  sensors: [],
  previous: [],
  connection: "Connecting to sensors…",
  now: Date.now(),
}
const floorplan = createSlice({
  name: "floorplan",
  initialState,
  reducers: {
    coloursChanged(state, action: PayloadAction<Colours>) {
      state.colours = action.payload
    },
    metricChanged(state, action: PayloadAction<Metric>) {
      state.metric = action.payload
    },
    focusedRoom(state, action: PayloadAction<string | null>) {
      state.focused = action.payload
    },
  },
})
const live = createSlice({
  name: "live",
  initialState: liveState,
  reducers: {
    sensorSelected(state, action: PayloadAction<string>) {
      state.selectedId = action.payload
    },
    received(state, action: PayloadAction<Sensor[]>) {
      // A Pi clock slightly ahead of the browser can put a new sample in the
      // future. Keep the last eligible sample until the new timestamp passes.
      state.previous = action.payload.flatMap((sensor) => {
        const ahead = Date.parse(sensor.latest?.timestamp ?? "") - state.now
        if (sensor.stale || !(ahead > 0 && ahead <= 2000)) return []
        const prior = [...state.sensors, ...state.previous].find(
          (s) =>
            s.id === sensor.id &&
            Date.parse(s.latest?.timestamp ?? "") <= state.now
        )
        return prior ? [prior] : []
      })
      state.sensors = action.payload
      state.connection = ""
    },
    disconnected(state) {
      state.connection = "Waiting for sensor readings…"
      state.sensors = []
      state.previous = []
    },
    tick(state, action: PayloadAction<number>) {
      state.now = action.payload
    },
  },
})
export const { sensorSelected } = live.actions
export const { coloursChanged, metricChanged, focusedRoom } = floorplan.actions
export const store = configureStore({
  reducer: {
    live: live.reducer,
    system: system.reducer,
    floorplan: floorplan.reducer,
  },
})
export type RootState = ReturnType<typeof store.getState>

export function subscribe() {
  const { received, disconnected, tick } = live.actions
  const stream = new EventSource("/api/v1/readings/live")
  stream.addEventListener("snapshot", (event) => {
    try {
      const sensors = JSON.parse(event.data)
      if (
        !Array.isArray(sensors) ||
        !sensors.every((s) => typeof s?.id === "string")
      )
        throw new Error()
      store.dispatch(tick(Date.now()))
      store.dispatch(received(sensors))
    } catch {
      store.dispatch(disconnected())
    }
  })
  stream.addEventListener("system_stats", (event) => {
    try {
      const stats = JSON.parse(event.data)
      if (!(stats?.interval_seconds > 0)) throw new Error()
      store.dispatch(system.actions.live(stats))
    } catch {
      store.dispatch(system.actions.disconnected())
    }
  })
  stream.onerror = () => {
    store.dispatch(disconnected())
    store.dispatch(system.actions.disconnected())
  }
  const timer = setInterval(() => store.dispatch(tick(Date.now())), 5000)
  return () => {
    stream.close()
    clearInterval(timer)
  }
}
