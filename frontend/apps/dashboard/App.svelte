<script lang="ts">
  import { onMount } from 'svelte'
  import {
    Waves,
    LayoutDashboard,
    History,
    Layers,
    Radio,
    Thermometer,
    Droplets,
    Flame,
    Play,
    Pause,
    Battery,
    Signal,
    Clock3,
  } from '@lucide/svelte'
  import Floorplan from '../../packages/components/Floorplan.svelte'
  import { parsePlan, sources, type Plan, type Metric } from '../../packages/floorplan/model'
  import { display, missing, resolve, staleAfter, type Sample } from '../../packages/floorplan/resolve'
  import { getJSON, history, samplesAt, type Sensor, type HistoryPoint } from '../../packages/api-client'

  let mode = $state<'live' | 'history'>('live')
  let plan = $state<Plan | null>(null),
    planError = $state('')
  let metric = $state<Metric>('temperature'),
    selected = $state('')
  let sensors = $state<Sensor[]>([]),
    connection = $state('Connecting')
  let now = $state(Date.now()),
    cursor = $state(0),
    playing = $state(false),
    speed = $state(60)
  let hours = $state(1),
    endInput = $state('')
  let from = $state(0),
    to = $state(0),
    loaded = $state(false),
    loading = $state(false),
    historyError = $state('')
  let rows = $state.raw(new Map<string, HistoryPoint[]>())
  let request: AbortController | undefined
  const clock = $derived(mode === 'live' ? now : cursor)
  const samples = $derived(
    mode === 'live' ? new Map<string, Sample>(sensors.map((s) => [s.id, s])) : samplesAt(rows, cursor),
  )
  const results = $derived(plan ? resolve(plan, samples, clock, metric) : new Map())
  const room = $derived(plan?.rooms.find((r) => r.id === selected))
  const physical = $derived(
    plan?.rooms.flatMap((r) =>
      r.fixtures.filter((f) => f.type === 'sensor').map((f) => ({ room: r, id: f.sensorId! })),
    ) ?? [],
  )
  const fmtTime = (n: number) => new Date(n).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  const fmtDate = (n: number) => new Date(n).toLocaleDateString([], { month: 'short', day: 'numeric' })
  function seen(t?: string) {
    return t ? fmtDate(Date.parse(t)) + ', ' + fmtTime(Date.parse(t)) : 'Unknown'
  }

  onMount(() => {
    const abort = new AbortController()
    getJSON<unknown>('/floorplan.json', abort.signal)
      .then((data) => {
        plan = parsePlan(data)
        selected = plan.rooms[0]?.id ?? ''
      })
      .catch((e) => {
        if (!abort.signal.aborted) planError = 'Floorplan could not be loaded. ' + e.message
      })
    const timer = setInterval(() => (now = Date.now()), 1000)
    return () => {
      clearInterval(timer)
      abort.abort()
      request?.abort()
    }
  })

  $effect(() => {
    if (mode !== 'live') return
    connection = 'Connecting'
    const stream = new EventSource('/api/v1/readings/live')
    stream.addEventListener('snapshot', (event) => {
      try {
        const snapshot: Sensor[] = JSON.parse(event.data)
        if (!Array.isArray(snapshot)) throw new Error()
        sensors = snapshot
        now = Date.now()
        connection = 'Connected'
      } catch {
        connection = 'Invalid snapshot'
      }
    })
    stream.onerror = () => {
      connection = 'Reconnecting'
    }
    return () => stream.close()
  })

  async function loadHistory() {
    request?.abort()
    request = new AbortController()
    const signal = request.signal
    playing = false
    loaded = false
    rows = new Map()
    historyError = ''
    loading = true
    to = endInput ? new Date(endInput).getTime() : Date.now()
    from = to - hours * 3600000
    cursor = from
    try {
      const period = await history(from, to, signal)
      if (signal.aborted) return
      rows = period
      loaded = true
    } catch (e) {
      if (!signal.aborted) historyError = e instanceof Error ? e.message : 'History unavailable.'
    } finally {
      if (!signal.aborted) loading = false
    }
  }
  function switchMode(next: typeof mode) {
    if (mode === next) return
    mode = next
    if (next === 'history') {
      void loadHistory()
    } else {
      request?.abort()
      playing = false
    }
  }
  $effect(() => {
    if (!playing) return
    let previous = performance.now()
    const timer = setInterval(() => {
      const next = performance.now()
      cursor = Math.min(to - 1, cursor + (next - previous) * speed)
      previous = next
      if (cursor >= to - 1) playing = false
    }, 150)
    return () => clearInterval(timer)
  })
</script>

<header class="bar">
  <div class="bar-inner">
    <div class="brand"><Waves />Kamaji</div>
    <nav aria-label="Dashboard">
      <button class:current={mode === 'live'} onclick={() => switchMode('live')}>
        <LayoutDashboard />Overview
      </button><button class:current={mode === 'history'} onclick={() => switchMode('history')}>
        <History />Playback
      </button>
    </nav>
    <div class="bar-end">
      <i class="dot" class:ok={mode === 'live' && connection === 'Connected'}></i>{mode === 'live'
        ? connection
        : 'Historical view'}
    </div>
  </div>
</header>
<main>
  <div class="page-head">
    <div>
      <h1>{mode === 'live' ? 'Home overview' : 'Historical playback'}</h1>
      <p>{plan?.name ?? 'Kamaji'}{plan ? ' · ' + plan.rooms.length + ' rooms' : ''}</p>
    </div>
    <span class="inline small">
      <Clock3 />{new Date(now).toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'long' })}
    </span>
  </div>
  {#if planError}<p class="error" role="alert">{planError}</p>{/if}
  <div class="stack">
    {#if mode === 'history'}<section class="panel pad stack" aria-label="Playback controls">
        <form
          class="tools"
          onsubmit={(e) => {
            e.preventDefault()
            void loadHistory()
          }}
        >
          <label class="field">
            Period<select bind:value={hours}>
              <option value={1}>1 hour</option><option value={3}>3 hours</option><option value={6}>
                6 hours
              </option>
            </select>
          </label>
          <label class="field">
            Ending at (local time)<input type="datetime-local" bind:value={endInput} />
          </label><button class="primary" type="submit">Load readings</button>
          <span class="small">
            {loading
              ? 'Loading readings…'
              : loaded
                ? fmtDate(from) + ' · ' + fmtTime(from) + ' – ' + fmtTime(to)
                : ''}
          </span>
        </form>
        {#if historyError}<div class="error" role="alert">{historyError}</div>{/if}
        {#if loaded && !rows.size}<div class="small">No readings in this period.</div>{/if}
        <div class="timeline">
          <button
            disabled={!loaded || !rows.size}
            aria-label={playing ? 'Pause playback' : 'Play history'}
            onclick={() => {
              if (cursor >= to - 1) cursor = from
              playing = !playing
            }}
          >
            {#if playing}<Pause />{:else}<Play />{/if}
          </button>
          <input
            aria-label="Playback time"
            type="range"
            min={from}
            max={Math.max(from, to - 1)}
            step="any"
            disabled={!loaded}
            value={cursor}
            oninput={(e) => {
              playing = false
              cursor = +e.currentTarget.value
            }}
          />
          <span class="mono">{cursor ? fmtTime(cursor) : '—'}</span><select
            aria-label="Playback speed"
            bind:value={speed}
          >
            {#each [1, 10, 60, 300] as s}<option value={s}>{s}×</option>{/each}
          </select>
        </div>
      </section>{/if}

    <div class="layout">
      <section class="panel">
        <div class="panel-head">
          <h2 class="inline"><Layers />Floorplan</h2>
          <div class="seg" aria-label="Heatmap metric">
            <button
              class:chosen={metric === 'temperature'}
              aria-pressed={metric === 'temperature'}
              onclick={() => (metric = 'temperature')}
            >
              <Thermometer />Temperature
            </button>
            <button
              class:chosen={metric === 'humidity'}
              aria-pressed={metric === 'humidity'}
              onclick={() => (metric = 'humidity')}
            >
              <Droplets />Humidity
            </button>
          </div>
        </div>
        <div class="map-area">
          {#if plan}<Floorplan
              {plan}
              {results}
              {metric}
              {selected}
              onselect={(id) => (selected = id)}
            />{:else}<div class="empty">
              {planError ? 'Floorplan unavailable' : 'Loading floorplan…'}
            </div>{/if}
        </div>
        <div class="legend">
          <span>{metric === 'temperature' ? '14°C' : '25%'}</span><i
            class="scale"
            class:hum={metric === 'humidity'}
          ></i><span>{metric === 'temperature' ? '28°C' : '80%'}</span><span class="inline">
            <i class="hatch"></i>Estimated
          </span><span>— No reading</span>
        </div>
      </section>
      <section class="panel">
        <div class="panel-head">
          <h2 class="inline"><Radio />Sensors</h2>
          <span class="tag">{physical.length} placed</span>
        </div>
        {#each physical as sensor}
          {@const reading = samples.get(sensor.id)?.latest}
          {@const time = Date.parse(reading?.timestamp ?? '')}
          {@const fresh = time <= clock && clock - time < staleAfter && !samples.get(sensor.id)?.stale}
          <button
            class="sensor-row"
            class:sel={sensor.room.id === selected}
            onclick={() => (selected = sensor.room.id)}
          >
            <span>
              <strong>{sensor.room.name}</strong><small>
                <i class="dot" class:ok={fresh} class:warn={!!time && !fresh}></i>{!time
                  ? 'No reading'
                  : fresh
                    ? 'Fresh'
                    : 'Stale'}
              </small>
            </span>
            <span class="numbers">
              {reading?.[metric] == null
                ? '—'
                : reading[metric]!.toFixed(metric === 'temperature' ? 1 : 0) +
                  (metric === 'temperature' ? '°C' : '%')}<small>
                <Battery size={15} />{reading?.battery == null ? '—' : reading.battery + '%'}
              </small>
            </span>
          </button>
        {:else}<div class="empty">No sensors placed.</div>{/each}
      </section>
    </div>
    <div class="layout">
      <section class="panel pad stack">
        <div class="row">
          <h2>{room?.name ?? 'Room details'}</h2>
          <span class="tag">Room details</span>
        </div>
        {#if room}
          {@const result = results.get(room.id) ?? missing}
          {@const source = room[metric]}
          {@const reading = source.type === 'sensor' ? samples.get(source.id)?.latest : null}
          <div class="detail">
            <strong>{display(result, metric)}</strong>
            <div>
              {source.type === 'sensor'
                ? 'Physical sensor'
                : source.type === 'unavailable'
                  ? 'Unavailable'
                  : 'Estimated'}<small>
                {result.status === 'missing'
                  ? 'No reading'
                  : result.status === 'stale'
                    ? 'Stale'
                    : 'Fresh'}{source.type === 'sensor' ? ' · ' + source.id : ''}
              </small>
            </div>
          </div>
          {#if source.type === 'sensor'}<div class="tools small">
              <span class="inline">
                <Signal />{reading?.rssi == null ? 'Signal unknown' : reading.rssi + ' dBm'}
              </span><span>Climate · {seen(reading?.timestamp)}</span><span>
                Battery · {seen(reading?.battery_timestamp)}
              </span>
            </div>
          {:else if result.estimated}<div class="small">
              From {sources(source)
                .map((id) => plan?.rooms.find((r) => r.id === id)?.name)
                .join(', ')}
            </div>{/if}
        {/if}
      </section>
      <section class="panel pad stack">
        <h2 class="inline"><Flame />Heating</h2>
        <div>
          <strong>Controller unavailable</strong>
          <p class="small">
            Heating status, target temperature, schedules and overrides require a connected heating service.
          </p>
        </div>
      </section>
    </div>
  </div>
</main>

<style>
  .timeline {
    display: grid;
    grid-template-columns: auto 1fr auto auto;
    align-items: center;
    gap: 12px;
  }
  form.tools {
    align-items: end;
  }
  .sensor-row {
    background: var(--paper);
    display: flex;
    width: 100%;
    border: 0;
    border-top: 1px solid var(--line);
    border-radius: 0;
    padding: 16px 21px;
    text-align: left;
    justify-content: space-between;
  }
  .sensor-row.sel {
    background: #222c3b;
    box-shadow: inset 3px 0 var(--accent);
  }
  .sensor-row strong {
    font-size: 15px;
    font-weight: 600;
  }
  .sensor-row small,
  .detail small {
    display: flex;
    align-items: center;
    gap: 6px;
    margin-top: 5px;
    font-size: 12px;
    font-weight: 400;
  }
  .numbers {
    font:
      19px ui-monospace,
      monospace;
    text-align: right;
  }
  .numbers small {
    justify-content: end;
  }
  .detail {
    display: flex;
    align-items: center;
    gap: 20px;
  }
  .detail > strong {
    font-size: 34px;
    font-weight: 550;
    letter-spacing: -1.5px;
  }
  .detail > div {
    font-size: 14px;
  }
  .panel p {
    margin: 5px 0 0;
  }
</style>
