<script lang="ts">
  import { onMount } from 'svelte'
  import { Play, Pause, ChartNoAxesCombined } from '@lucide/svelte'
  import PlanView from './PlanView.svelte'
  import { history, samplesAt, type HistoryPoint } from '../../packages/api-client'
  import { staleAfter } from '../../packages/floorplan/resolve'
  import type { Plan, Metric } from '../../packages/floorplan/model'
  import type { Selection, Samples } from './lib/climate'
  let {
    plan,
    inspect,
  }: { plan: Plan | null; inspect: (item: Selection, samples: Samples, clock: number) => void } = $props()
  let hours = $state(1),
    ending = $state(''),
    from = $state(0),
    to = $state(0),
    cursor = $state(0)
  let speed = $state(60),
    playing = $state(false),
    loading = $state(true),
    error = $state('')
  let rows = $state.raw(new Map<string, HistoryPoint[]>())
  let sensor = $state(''),
    metric = $state<Metric>('temperature')
  const samples = $derived(samplesAt(rows, cursor))
  const time = (n: number) => new Date(n).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  let request: AbortController | undefined
  async function load() {
    request?.abort()
    request = new AbortController()
    const { signal } = request
    loading = true
    playing = false
    rows = new Map()
    error = ''
    to = ending ? new Date(ending).getTime() : Date.now()
    from = to - hours * 3600000
    cursor = from
    try {
      const next = await history(from, to, signal)
      if (signal.aborted) return
      rows = next
      if (!next.has(sensor)) sensor = next.keys().next().value ?? ''
    } catch (e) {
      if (!signal.aborted) error = e instanceof Error ? e.message : 'History unavailable'
    } finally {
      if (!signal.aborted) loading = false
    }
  }
  onMount(() => {
    void load()
    const hide = () => {
      if (document.hidden) playing = false
    }
    document.addEventListener('visibilitychange', hide)
    return () => {
      request?.abort()
      document.removeEventListener('visibilitychange', hide)
    }
  })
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
  const trend = $derived.by(() => {
    const pts = (rows.get(sensor) ?? [])
      .map((p) => ({ t: Date.parse(p.timestamp), v: p[metric] }))
      .filter(
        (p): p is { t: number; v: number } => p.t >= from && p.t < to && p.v != null && Number.isFinite(p.v),
      )
    if (!pts.length) return null
    const low = Math.min(...pts.map((p) => p.v)),
      high = Math.max(...pts.map((p) => p.v))
    const path = pts
      .map((p, i) => {
        const x = 2 + (596 * (p.t - from)) / (to - from)
        const y = high === low ? 42 : 78 - (72 * (p.v - low)) / (high - low)
        return (i && p.t - pts[i - 1].t < staleAfter ? 'L' : 'M') + x.toFixed(1) + ' ' + y.toFixed(1) + 'h.1'
      })
      .join(' ')
    return { low, high, path, count: pts.length }
  })
</script>

<svelte:window onpagehide={() => (playing = false)} />
<header class="page-title">
  <h1>Insights</h1>
  <p>Recorded climate and floorplan playback</p>
</header>
<div class="insights-layout">
  <section class="history-controls">
    <h2>Reading history</h2>
    <form
      onsubmit={(e) => {
        e.preventDefault()
        void load()
      }}
    >
      <label
        >Period<select bind:value={hours}
          >{#each [1, 3, 6] as h}<option value={h}>{h} {h === 1 ? 'hour' : 'hours'}</option>{/each}</select
        ></label
      >
      <label>Ending at (local time)<input type="datetime-local" bind:value={ending} /></label>
      <button class="action" type="submit">Load readings</button>
    </form>
    {#if loading}<p role="status">Loading readings…</p>{:else if error}<p role="alert">
        {error}
      </p>{:else if !rows.size}<p role="status">No readings in this period.</p>{/if}
    {#if rows.size}
      <div class="section-heading">
        <h3 class="icon-label"><ChartNoAxesCombined size={19} /> Sensor trend</h3>
      </div>
      <div class="trend-controls">
        <label
          >Sensor<select bind:value={sensor}
            >{#each [...rows.keys()] as id}<option value={id}>{id}</option>{/each}</select
          ></label
        >
        <label
          >Metric<select bind:value={metric}
            ><option value="temperature">Temperature</option><option value="humidity">Humidity</option
            ></select
          ></label
        >
      </div>
      {#if trend}
        <figure class="trend">
          <figcaption>
            {trend.low.toFixed(1)}–{trend.high.toFixed(1)}{metric === 'temperature' ? '°C' : '%'}
            <small>· {trend.count} readings</small>
          </figcaption>
          <svg
            viewBox="0 0 600 84"
            role="img"
            aria-label={metric + ' trend for ' + sensor}
            preserveAspectRatio="none"
          >
            <path
              d={trend.path}
              fill="none"
              stroke="var(--accent)"
              stroke-width="2"
              stroke-linecap="round"
              vector-effect="non-scaling-stroke"
            />
          </svg>
          <div class="time-ends"><span>{time(from)}</span><span>{time(to)}</span></div>
        </figure>
      {:else}<p>No {metric} readings in this period.</p>{/if}
    {/if}
    <h3>Playback</h3>
    <div class="time-ends">
      <span>{from ? new Date(from).toLocaleDateString() : ''}</span><output
        >{cursor ? time(cursor) : '—'}</output
      >
    </div>
    <div class="timeline">
      <button
        class="icon-button"
        aria-label={playing ? 'Pause playback' : 'Play history'}
        disabled={!rows.size}
        onclick={() => {
          if (cursor >= to - 1) cursor = from
          playing = !playing
        }}
        >{#if playing}<Pause />{:else}<Play />{/if}</button
      >
      <input
        aria-label="Playback time"
        type="range"
        min={from}
        max={Math.max(from, to - 1)}
        step="any"
        disabled={!rows.size}
        value={cursor}
        oninput={(e) => {
          playing = false
          cursor = +e.currentTarget.value
        }}
      />
      <select aria-label="Playback speed" bind:value={speed}
        >{#each [1, 10, 60, 300] as n}<option value={n}>{n}×</option>{/each}</select
      >
    </div>
  </section>
  {#if plan}<PlanView
      {plan}
      {samples}
      clock={cursor}
      historical
      inspect={(item) => {
        playing = false
        inspect(item, samples, cursor)
      }}
    />{/if}
</div>
