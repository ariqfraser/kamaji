import { useRef, type CSSProperties, type RefObject } from "react"
import { ChevronDown, History, Pause, Play, RotateCcw } from "lucide-react"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { hour, type ClockAction, type Replay } from "./replay"

type Props = {
  replay: Replay
  control: (action: ClockAction) => void
  load: (hours: number, to: number) => void
}

const date = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
})
const clock = new Intl.DateTimeFormat("en-GB", { timeStyle: "medium" })
const minute = new Intl.DateTimeFormat("en-GB", { timeStyle: "short" })
const zone = new Intl.DateTimeFormat("en-GB", { timeZoneName: "shortOffset" })

export function timeAt(replay: Replay, ms: number, seconds = true) {
  const time = (seconds ? clock : minute).format(ms)
  // Include both occurrences of a repeated local hour, even at a window edge.
  if (
    new Date(replay.from - hour).getTimezoneOffset() ===
    new Date(replay.to + hour).getTimezoneOffset()
  )
    return time
  return (
    time +
    " " +
    zone.formatToParts(ms).find((part) => part.type === "timeZoneName")?.value
  )
}

export function RecordedTime({
  replay,
  timestamp,
}: {
  replay: Replay
  timestamp: string
}) {
  const ms = Date.parse(timestamp)
  const day = date.format(ms)
  return (
    <time dateTime={timestamp}>
      {day !== date.format(replay.cursor) && day + " · "}
      {timeAt(replay, ms)}
    </time>
  )
}

function localMinute(ms: number) {
  return new Date(ms - new Date(ms).getTimezoneOffset() * 60_000)
    .toISOString()
    .slice(0, 16)
}

export function PeriodPicker({ replay, control, load }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const ending = useRef<HTMLInputElement>(null)
  const exactEnd = useRef(replay.to)
  const hours = (replay.to - replay.from) / hour
  function setEnd(ms: number) {
    exactEnd.current = ms
    const input = ending.current!
    input.setCustomValidity("")
    input.max = localMinute(Date.now())
    input.value = localMinute(ms)
  }

  return (
    <>
      <button
        id="period"
        aria-haspopup="dialog"
        title="Change replay period"
        onClick={() => {
          control("pause")
          dialog.current!.querySelector("form")!.reset()
          setEnd(replay.to)
          dialog.current!.showModal()
        }}
      >
        <History />
        <span>Replay</span>
        <time>
          {date.format(replay.cursor)} · {timeAt(replay, replay.cursor)}
        </time>
        <ChevronDown />
      </button>
      <dialog className="floating" ref={dialog} aria-labelledby="period-title">
        <form
          onSubmit={(event) => {
            event.preventDefault()
            const input = ending.current!
            const to =
              input.value === localMinute(exactEnd.current)
                ? exactEnd.current
                : Date.parse(input.value)
            if (
              !Number.isFinite(to) ||
              localMinute(to) !== input.value ||
              to > Date.now()
            ) {
              input.setCustomValidity("Choose a valid local time in the past.")
              input.reportValidity()
              return
            }
            load(Number(new FormData(event.currentTarget).get("hours")), to)
            dialog.current!.close()
          }}
        >
          <h2 id="period-title">Replay period</h2>
          <fieldset>
            <legend className="sr-only">Duration</legend>
            {(hours < 1 ? [0.25, 1, 3, 6] : [1, 3, 6]).map((value) => (
              <label key={value}>
                <input
                  className="sr-only"
                  name="hours"
                  type="radio"
                  value={value}
                  defaultChecked={value === hours}
                />
                {value < 1
                  ? "15 min"
                  : value === 1
                    ? "1 hour"
                    : value + " hours"}
              </label>
            ))}
          </fieldset>
          <div className="row">
            <label htmlFor="ending">Ending at (local time)</label>
            <button type="button" onClick={() => setEnd(Date.now())}>
              Now
            </button>
          </div>
          <input
            ref={ending}
            required
            id="ending"
            type="datetime-local"
            min="1970-01-03T00:00"
            onInput={(event) => event.currentTarget.setCustomValidity("")}
          />
          <footer>
            <button type="button" onClick={() => dialog.current!.close()}>
              Cancel
            </button>
            <button type="submit">Apply</button>
          </footer>
        </form>
      </dialog>
    </>
  )
}

export function Timeline({
  replay,
  control,
  load,
  setSeeking,
  stage,
}: Props & {
  setSeeking: (value: boolean) => void
  stage: RefObject<HTMLElement | null>
}) {
  const { status, from, to, started, cursor, speed, gaps } = replay
  const playing = started !== null
  const ready = status === "ready"
  const last = to - 1
  const label = playing
    ? "Pause playback"
    : cursor === last
      ? "Restart playback"
      : "Play history"
  const percent = (time: number) => ((time - from) / (to - from)) * 100 + "%"
  const hours = (to - from) / hour

  return (
    <div id="timeline" role="group" aria-label="Replay controls">
      <button
        disabled={!ready}
        aria-label={label}
        title={label}
        onClick={() => control(playing ? "pause" : "play")}
      >
        {playing ? (
          <Pause fill="currentColor" />
        ) : cursor === last ? (
          <RotateCcw />
        ) : (
          <Play fill="currentColor" />
        )}
      </button>
      {ready ? (
        <div
          className="scrubber"
          style={{ "--through": percent(cursor) } as CSSProperties}
        >
          <div className="track" aria-hidden="true">
            {gaps.map((gap) => (
              <i
                key={gap.from}
                style={{
                  left: percent(gap.from),
                  width: ((gap.to - gap.from) / (to - from)) * 100 + "%",
                }}
              />
            ))}
          </div>
          <input
            type="range"
            aria-label="Playback time"
            aria-valuetext={date.format(cursor) + ", " + timeAt(replay, cursor)}
            min={0}
            max={last - from}
            step={1}
            value={Math.floor(cursor - from)}
            onPointerDown={(event) => {
              control("pause")
              setSeeking(true)
              event.currentTarget.setPointerCapture(event.pointerId)
            }}
            onLostPointerCapture={() => setSeeking(false)}
            onChange={(event) =>
              control({ seek: from + event.currentTarget.valueAsNumber })
            }
            onKeyDown={(event) => {
              const steps: Record<string, number> = {
                Home: from,
                End: last,
                ArrowLeft: cursor - 60_000,
                ArrowDown: cursor - 60_000,
                ArrowRight: cursor + 60_000,
                ArrowUp: cursor + 60_000,
              }
              if (!(event.key in steps)) return
              event.preventDefault()
              control({ seek: steps[event.key] })
            }}
          />
          <div className="ticks" aria-hidden="true">
            <span>{timeAt(replay, from, false)}</span>
            <span>{timeAt(replay, (from + to) / 2, false)}</span>
            <span>{timeAt(replay, to, false)}</span>
          </div>
        </div>
      ) : (
        <div className="notice" role="status">
          {status === "loading"
            ? "Loading readings…"
            : status === "empty"
              ? "No readings in this period"
              : status === "limit"
                ? "Too many readings"
                : "History unavailable"}
          {status === "error" && (
            <button onClick={() => load(hours, to)}>Retry</button>
          )}
          {status === "limit" && hours > 0.25 && (
            <button onClick={() => load(hours > 1 ? 1 : 0.25, to)}>
              {hours > 1 ? "Try 1 hour" : "Try 15 min"}
            </button>
          )}
        </div>
      )}
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger
          disabled={!ready}
          aria-label={"Playback speed, " + speed + "×"}
          title="Playback speed"
        >
          {speed}× <ChevronDown />
        </DropdownMenuTrigger>
        <DropdownMenuContent
          container={stage}
          side="top"
          align="end"
          className="replay-speeds"
        >
          <DropdownMenuRadioGroup
            value={speed}
            onValueChange={(value) => control({ speed: value })}
          >
            {[1, 10, 60, 300].map((rate) => (
              <DropdownMenuRadioItem key={rate} value={rate} closeOnClick>
                {rate}×
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}
