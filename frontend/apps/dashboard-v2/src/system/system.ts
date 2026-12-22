import { createSlice, type PayloadAction } from "@reduxjs/toolkit"

type Reading = number | null
type Sample = {
  timestamp: string
  uptime_seconds: Reading
  cpu_percent: Reading
  io_wait_percent: Reading
  load_1: Reading
  temperature_c: Reading
  memory_total_bytes: Reading
  memory_available_bytes: Reading
  swap_total_bytes: Reading
  swap_used_bytes: Reading
  disk_available_bytes: Reading
  disk_read_bytes_per_second: Reading
  disk_write_bytes_per_second: Reading
  disk_busy_percent: Reading
  process_rss_bytes: Reading
  process_cpu_percent: Reading
  go_heap_bytes: number
  goroutines: number
  active_streams: number
  scanning: boolean
  errors: string[] | null
}
type Stats = {
  latest: Sample | null
  interval_seconds: number
  storage_error?: string
}
type State = {
  stats: Stats | null
  status: "Connecting" | "Live" | "Reconnecting" | "Unavailable"
}
const initialState: State = { stats: null, status: "Connecting" }
export const system = createSlice({
  name: "system",
  initialState,
  reducers: {
    live(state, { payload }: PayloadAction<Stats>) {
      state.stats = payload
      state.status = "Live"
    },
    snapshot(state, { payload }: PayloadAction<Stats>) {
      if (!state.stats) state.stats = payload
    },
    unavailable(state) {
      if (state.status !== "Live") state.status = "Unavailable"
    },
    disconnected(state) {
      state.status = "Reconnecting"
    },
  },
})
