import { useEffect, useRef, useState } from "react"
import { history } from "../../../../packages/api-client/index.ts"
import { plan } from "./plan"
import {
  move,
  period,
  recording,
  type ClockAction,
  type Replay,
} from "./replay"

export function useReplay() {
  const [replay, setReplay] = useState<Replay | null>(null)
  const request = useRef<AbortController | null>(null)
  const playing = replay?.started != null

  function control(action: ClockAction) {
    const now = performance.now()
    setReplay((state) => state && move(state, action, now))
  }

  useEffect(() => {
    if (!playing) return
    const timer = setInterval(() => control("tick"), 100)
    const pause = () => control("pause")
    const hide = () => {
      if (document.hidden) pause()
    }
    document.addEventListener("visibilitychange", hide)
    window.addEventListener("pagehide", pause)
    return () => {
      clearInterval(timer)
      document.removeEventListener("visibilitychange", hide)
      window.removeEventListener("pagehide", pause)
    }
  }, [playing])

  useEffect(() => () => request.current?.abort(), [])

  async function load(hours = 1, to = Date.now()) {
    request.current?.abort()
    request.current = new AbortController()
    const { signal } = request.current
    const range = period(hours, to, replay?.speed)
    setReplay(range)
    try {
      const rows = await history(range.from, to, signal)
      if (!signal.aborted)
        setReplay({ ...range, ...recording(plan, rows, range) })
    } catch (error) {
      if (signal.aborted) return
      const limit =
        error instanceof Error &&
        error.message.includes("reduce the time range")
      setReplay({ ...range, status: limit ? "limit" : "error" })
    }
  }

  function goLive() {
    request.current?.abort()
    setReplay(null)
  }

  return { replay, load, control, goLive }
}
