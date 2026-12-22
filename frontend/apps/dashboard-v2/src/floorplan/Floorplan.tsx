import {
  useCallback,
  useLayoutEffect,
  useEffect,
  useState,
  useRef,
  type CSSProperties,
} from "react"
import { Link } from "react-router"
import { useSelector, useDispatch } from "react-redux"
import {
  Radio,
  History,
  List,
  ChevronDown,
  Cpu,
  X,
  ChevronLeft,
  ChevronRight,
  Mouse,
  Hand,
  MousePointer2,
  Thermometer,
  Droplet,
  RotateCcw,
  Eye,
  EyeOff,
  Map as MapIcon,
  Box,
  BatteryMedium,
  Signal,
} from "lucide-react"
import { metrics } from "@kamaji/floorplan/model"
import {
  resolve,
  display,
  missing,
  type Result,
} from "@kamaji/floorplan/resolve"
import { samplesAt } from "../../../../packages/api-client/index.ts"
import { focusedRoom, metricChanged, type RootState } from "../store"
import { useReplay } from "./useReplay"
import { PeriodPicker, RecordedTime, Timeline, timeAt } from "./ReplayControls"
import { plan } from "./plan"
import { rooms, order, sensors } from "./geometry"
import { lighting } from "./lighting"
import { mount } from "./viewport"
import "./model.css"
import "./replay.css"

function SystemDetails() {
  const { stats, status } = useSelector((s: RootState) => s.system)
  const sample = status === "Live" ? stats?.latest : null
  const format = (v: number | null, unit: string) =>
    v == null ? "—" : v.toFixed(1) + unit
  const seconds = sample?.uptime_seconds
  return (
    <details className="system">
      <summary>
        <Cpu />
        Raspberry Pi
        <ChevronDown />
      </summary>
      {sample ? (
        <>
          <div className="row">
            CPU utilisation <b>{format(sample.cpu_percent, "%")}</b>
          </div>
          <div className="row">
            CPU temperature <b>{format(sample.temperature_c, "°C")}</b>
          </div>
          <div className="row">
            Memory{" "}
            <b>
              {sample.memory_total_bytes != null &&
              sample.memory_available_bytes != null
                ? format(
                    (sample.memory_total_bytes -
                      sample.memory_available_bytes) /
                      2 ** 20,
                    " / "
                  ) + format(sample.memory_total_bytes / 2 ** 20, " MiB")
                : "—"}
            </b>
          </div>
          <div className="row">
            Free space{" "}
            <b>
              {sample.disk_available_bytes == null
                ? "—"
                : format(sample.disk_available_bytes / 2 ** 30, " GiB")}
            </b>
          </div>
          <div className="row">
            Uptime{" "}
            <b>
              {seconds == null
                ? "—"
                : Math.floor(seconds / 86400) +
                  "d " +
                  Math.floor((seconds / 3600) % 24) +
                  "h " +
                  Math.floor((seconds / 60) % 60) +
                  "m"}
            </b>
          </div>
        </>
      ) : (
        <p>{status === "Live" ? "Unavailable" : status}</p>
      )}
    </details>
  )
}
function liveSamples(live: RootState["live"]) {
  const samples = new Map(live.sensors.map((s) => [s.id, s]))
  for (const prior of live.previous) {
    const latest = samples.get(prior.id)?.latest
    if (Date.parse(latest?.timestamp ?? "") > live.now)
      samples.set(prior.id, prior)
  }
  return samples
}

function reading(result: Result, m: number, rich = false) {
  const text = display(
    result.status === "fresh" ? result : missing,
    metrics[m]
  ).replace("≈ ", "≈")
  if (!rich || text === "—") return text
  const unit = m ? "%" : "°C"
  return (
    <>
      {text.slice(0, -unit.length)}
      <sup>{unit}</sup>
    </>
  )
}
export default function Floorplan() {
  const dispatch = useDispatch()
  const { focused, metric, colours } = useSelector(
    (s: RootState) => s.floorplan
  )
  const live = useSelector((s: RootState) => s.live)
  const { replay, control, load, goLive } = useReplay()
  const [seeking, setSeeking] = useState(false)
  const stage = useRef<HTMLElement>(null),
    view = useRef<ReturnType<typeof mount> | null>(null)
  const back = useRef<HTMLElement | null>(null),
    menu = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false),
    [planView, setPlanView] = useState(false),
    [visible, setVisible] = useState(true),
    [fallback, setFallback] = useState(false),
    [moved, setMoved] = useState(false)
  const flat = planView || fallback
  const selected = rooms.findIndex((r) => r.id === focused),
    room = rooms[selected],
    m = metrics.indexOf(metric)
  const clock = replay?.cursor ?? live.now
  const samples = replay ? samplesAt(replay.rows, clock) : liveSamples(live)
  const results = metrics.map((key) => resolve(plan, samples, clock, key))
  const values = rooms.map((r) => results.map((map) => map.get(r.id)!))
  const scales = metrics.map((key) => lighting(key, colours))
  const coloursByRoom = values.map((pair) => pair.map((v, i) => scales[i](v)))
  const palette = coloursByRoom.map((pair) => pair.map((v) => v.tone))
  const lights = coloursByRoom.map((pair) => pair.map((v) => v.light))
  const tone = (i: number, key = m) =>
    ({ "--tone": palette[i][key] }) as CSSProperties
  const select = useCallback(
    (i: number, trigger?: HTMLElement) => {
      setOpen(false)
      if (trigger && i >= 0) back.current = trigger
      if (i < 0 && !back.current)
        back.current = stage.current?.querySelector("canvas") ?? null
      dispatch(focusedRoom(rooms[i]?.id ?? null))
    },
    [dispatch]
  )
  useLayoutEffect(() => {
    const controller = mount(stage.current!, select, setMoved, setFallback)
    view.current = controller
    return () => {
      controller.dispose()
      view.current = null
    }
  }, [select])
  useLayoutEffect(() => {
    const preview =
      !!replay && (seeking || (replay.started !== null && replay.speed >= 60))
    view.current?.apply({
      selected,
      metric: m,
      flat,
      visible,
      palette,
      lights,
      preview,
    })
  })
  useLayoutEffect(() => {
    const root = stage.current!
    if (selected < 0 && back.current) {
      ;(back.current.offsetWidth
        ? back.current
        : root.querySelector("canvas")
      )?.focus({ preventScroll: true })
      back.current = null
    } else if (
      selected >= 0 &&
      !root.querySelector("#inspector")?.contains(document.activeElement)
    ) {
      root
        .querySelector<HTMLButtonElement>("button#close")
        ?.focus({ preventScroll: true })
    }
  }, [selected])
  useEffect(() => {
    const dismiss = (e: KeyboardEvent) => {
      if (
        e.key !== "Escape" ||
        e.defaultPrevented ||
        stage.current?.querySelector(
          "dialog[open], [aria-haspopup=menu][aria-expanded=true]"
        ) ||
        (e.target instanceof Element && e.target.closest("[role=menu],dialog"))
      )
        return
      if (open) {
        setOpen(false)
        menu.current?.focus()
      } else if (selected >= 0) select(-1)
      else if (moved) view.current?.reset()
    }
    window.addEventListener("keydown", dismiss)
    return () => window.removeEventListener("keydown", dismiss)
  }, [selected, open, moved, select])
  const temperature = room?.temperature
  const source =
    temperature?.type === "inherit"
      ? rooms.find((r) => r.id === temperature.room)
      : null
  const sensorId = (source ?? room)?.fixtures.find(
    (f) => f.type === "sensor"
  )?.sensorId
  const latest = sensorId ? samples.get(sensorId)?.latest : null
  const observed = replay && latest?.timestamp && (
    <RecordedTime replay={replay} timestamp={latest.timestamp} />
  )
  const fresh = values[selected]?.some((v) => v.status === "fresh")
  const project = flat ? "Switch to 3D" : "Switch to plan view"
  const toggle = visible ? "Hide labels" : "Show labels"
  return (
    <section
      ref={stage}
      id="stage"
      data-replay={replay ? "" : undefined}
      aria-label="Interactive floorplan"
      onKeyDown={(e) => {
        delete e.currentTarget.dataset.pointer
      }}
      onPointerDown={(e) => {
        e.currentTarget.dataset.pointer = ""
        if (!(e.target as Element).closest("#inventory,#sensors"))
          setOpen(false)
      }}
      onFocus={(e) => {
        if (!e.target.closest("#inventory,#sensors")) setOpen(false)
      }}
    >
      <canvas
        id="model"
        aria-label={
          flat
            ? "Ground floor plan. Select a room or use arrow keys."
            : "Ground floor. Drag to orbit or use the arrow keys. Select a room for its readings."
        }
        tabIndex={0}
      />
      <canvas id="fallback" hidden={!fallback} aria-hidden="true" />
      <canvas id="traces" aria-hidden="true" />
      <div id="labels" hidden={!!room || !visible}>
        {sensors.map((i) => (
          <button
            className="tag"
            id={"tag-" + i}
            key={i}
            style={tone(i)}
            onClick={(e) => select(i, e.currentTarget)}
          >
            {rooms[i].name}
            <strong>{reading(values[i][m], m, true)}</strong>
          </button>
        ))}
      </div>
      <header>
        {replay ? (
          <PeriodPicker replay={replay} control={control} load={load} />
        ) : (
          <div className="name">
            <i aria-hidden="true" className="kamaji-mark" /> Kamaji{" "}
            <span>Ground floor</span>
          </div>
        )}
        <button id="mode" onClick={() => (replay ? goLive() : void load())}>
          {replay ? (
            <>
              <Radio /> Go live
            </>
          ) : (
            <>
              <History /> Replay
            </>
          )}
        </button>
        <button
          id="sensors"
          ref={menu}
          aria-expanded={open}
          aria-controls="inventory"
          title={replay ? "Room readings" : "Room readings and system details"}
          onClick={() => setOpen(!open)}
        >
          {replay ? (
            <>
              <List /> Rooms
            </>
          ) : (
            <>
              <Radio />
              {live.sensors.length}{" "}
              {live.sensors.length === 1 ? "sensor" : "sensors"}
            </>
          )}
          <ChevronDown />
        </button>
      </header>
      <span role="status" className="sr-only">
        {replay
          ? replay.status === "ready"
            ? replay.started === null
              ? "Replay paused"
              : "Playing recorded readings"
            : "Replay"
          : "Live view"}
      </span>
      {!replay && live.connection && (
        <p className="connection" role="status">
          {live.connection}
        </p>
      )}
      <aside
        id="inventory"
        className="floating"
        aria-label="Room readings"
        hidden={!open}
      >
        <div className="sub">
          <h2>Room readings</h2>
          <span>
            {replay
              ? timeAt(replay, clock)
              : live.connection
                ? "Waiting"
                : "Live"}
          </span>
        </div>
        <div className="columns">
          <span>Room</span>
          <span>Temp.</span>
          <span>Humidity</span>
        </div>
        <div id="list">
          {order.map((i) => (
            <div key={i}>
              {i === 4 && <div className="rule" />}
              <button
                className={
                  "sensorRow" + (sensors.includes(i) ? "" : " estimated")
                }
                style={tone(i)}
                onClick={() => select(i, menu.current!)}
              >
                <b>{rooms[i].name}</b>
                <span>{reading(values[i][0], 0)}</span>
                <span>{reading(values[i][1], 1)}</span>
              </button>
            </div>
          ))}
        </div>
        <small>
          <span>≈ Estimated</span>
          <span>— No reading</span>
        </small>
        {!replay && <SystemDetails />}
        <nav>
          <Link to="/analytics/sensors">Sensors</Link>
          <Link to="/analytics/system">System</Link>
          <Link to="/settings/floorplan">Settings</Link>
        </nav>
      </aside>
      <aside
        id="inspector"
        className="floating"
        aria-labelledby="roomName"
        hidden={!room}
      >
        {room && (
          <>
            <div className="row">
              <h2 id="roomName" aria-live="polite">
                {room.name}
              </h2>
              <button
                id="close"
                className="close"
                aria-label="Back to ground floor"
                onClick={() => select(-1)}
              >
                <X />
              </button>
            </div>
            <div
              id="readout"
              aria-live={replay ? "off" : "polite"}
              aria-atomic="true"
            >
              <div className="data">
                {[m, 1 - m].map((key) => (
                  <div key={key}>
                    {key ? "Humidity" : "Temperature"}
                    <strong style={tone(selected, key)}>
                      {reading(values[selected][key], key, true)}
                    </strong>
                  </div>
                ))}
              </div>
              <div id="source">
                {source && fresh ? (
                  <>
                    Temperature estimated from the {source.name.toLowerCase()}
                    {observed && <> at {observed}</>}. No humidity reading.
                  </>
                ) : !source && !sensors.includes(selected) ? (
                  "No sensor in this room."
                ) : !fresh ? (
                  values[selected].some((v) => v.status === "stale") ? (
                    <>Stale reading{observed && <> from {observed}</>}</>
                  ) : (
                    "No reading"
                  )
                ) : (
                  <>
                    <span className="status">
                      {replay ? (
                        <>Recorded at {observed}</>
                      ) : (
                        <>
                          {live.sensors.find((s) => s.id === sensorId)?.alias ||
                            sensorId}
                          <span>Active</span>
                        </>
                      )}
                    </span>
                    {latest &&
                      (latest.battery != null || latest.rssi != null) && (
                        <div className="info">
                          {latest.battery != null && (
                            <>
                              <span className="sr-only">Battery</span>
                              <BatteryMedium /> {latest.battery}%
                            </>
                          )}
                          {latest.rssi != null && (
                            <>
                              <span className="sr-only">Signal</span>
                              <Signal /> {latest.rssi} dBm
                            </>
                          )}
                        </div>
                      )}
                  </>
                )}
              </div>
            </div>
            <div id="paging" className="row">
              {[-1, 1].map((d) => {
                const i =
                  order[
                    (order.indexOf(selected) + order.length + d) % order.length
                  ]
                return (
                  <button
                    key={d}
                    id={d < 0 ? "prev" : "next"}
                    aria-label={
                      (d < 0 ? "Previous room, " : "Next room, ") +
                      rooms[i].name
                    }
                    onClick={() => select(i)}
                  >
                    {d < 0 && <ChevronLeft />}
                    <span>{rooms[i].name}</span>
                    {d > 0 && <ChevronRight />}
                  </button>
                )
              })}
            </div>
          </>
        )}
      </aside>
      <div id="controls">
        {replay && (
          <Timeline
            replay={replay}
            control={control}
            load={load}
            setSeeking={setSeeking}
            stage={stage}
          />
        )}
        <div id="tip" hidden={!!room || !!replay}>
          {flat || moved ? (
            <>
              <MousePointer2 />
              <span>Select a room</span>
            </>
          ) : (
            <>
              <Mouse />
              <Hand />
              <span>Drag to orbit</span>
            </>
          )}
        </div>
        <div className="selector" role="group" aria-label="Colour rooms by">
          <button
            id="temp"
            aria-pressed={!m}
            onClick={() => dispatch(metricChanged("temperature"))}
          >
            <Thermometer />
            Temperature
          </button>
          <button
            id="rh"
            aria-pressed={!!m}
            onClick={() => dispatch(metricChanged("humidity"))}
          >
            <Droplet />
            Humidity
          </button>
        </div>
        <button
          id="reset"
          aria-label="Reset view"
          title="Reset view"
          hidden={flat || !moved}
          onClick={() => view.current?.reset()}
        >
          <RotateCcw />
          <span>Reset view</span>
        </button>
        <div className="buttons">
          <button
            id="visibility"
            hidden={!!room}
            title={toggle}
            aria-label={toggle}
            aria-pressed={visible}
            onClick={() => setVisible(!visible)}
          >
            {visible ? <Eye /> : <EyeOff />}
            <span>Labels</span>
          </button>
          <button
            id="project"
            hidden={fallback}
            aria-label={project}
            title={project}
            onClick={() => setPlanView(!flat)}
          >
            {flat ? <Box /> : <MapIcon />}
            <span>{flat ? "3D view" : "Plan view"}</span>
          </button>
        </div>
      </div>
    </section>
  )
}
