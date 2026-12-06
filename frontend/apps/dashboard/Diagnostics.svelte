<script lang="ts">
  import { onMount } from 'svelte'
  import { getJSON } from '../../packages/api-client'
  import { mib, percent, systemTrend, systemEvents, type SystemSample, type SystemState } from './lib/system'
  let { stats, now }: { stats: SystemState | null; now: number } = $props()
  const latest = $derived(stats?.latest)
  const age = $derived(latest ? Math.max(0, (now - Date.parse(latest.timestamp)) / 1000) : null)
  const stale = $derived(age == null || age > (stats?.interval_seconds ?? 10) * 3)
  let hours = $state(0.5), ending = $state(''), loading = $state(false), error = $state('')
  let rows = $state.raw<SystemSample[]>([])
  let metric = $state<'memory_available_bytes' | 'cpu_percent' | 'temperature_c' | 'process_rss_bytes'>('memory_available_bytes')
  let request: AbortController | undefined
  const trend = $derived(systemTrend(rows, metric, stats?.interval_seconds ?? 10))
  const events = $derived(systemEvents(rows, stats?.interval_seconds ?? 10))
  const format = (n: number | null | undefined) => metric.includes('bytes') ? mib(n) : n == null ? 'Unavailable' : n.toFixed(1) + (metric === 'temperature_c' ? '°C' : '%')
  const time = (value: string | null | undefined) => value ? new Date(value).toLocaleString() : 'Not yet saved'
  const uptime = (seconds: number | null | undefined) => seconds == null ? 'Unavailable' : Math.floor(seconds / 3600) + 'h ' + Math.floor(seconds % 3600 / 60) + 'm'
  async function load() {
    request?.abort()
    request = new AbortController()
    const { signal } = request
    loading = true
    error = ''
    rows = []
    const to = ending ? new Date(ending).getTime() : Date.now()
    const query = new URLSearchParams({ from: new Date(to - hours * 3600000).toISOString(), to: new Date(to).toISOString() })
    try {
      const data = await getJSON<{ samples: SystemSample[] }>('/api/v1/system/stats/history?' + query, signal)
      if (!signal.aborted) rows = data.samples
    } catch (e) {
      if (!signal.aborted) error = e instanceof Error ? e.message : 'System history unavailable'
    } finally {
      if (!signal.aborted) loading = false
    }
  }
  function beforeGap(timestamp: string) {
    hours = 0.5
    // datetime-local requires local wall time, rather than a UTC ISO timestamp.
    const date = new Date(Date.parse(timestamp) + 1000)
    ending = new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 19)
    void load()
  }
  onMount(() => { void load(); return () => request?.abort() })
</script>

<header class="page-title"><h1>Diagnostics</h1><p>Pi health and recorded system activity</p></header>
<div class="diagnostics">
  <section aria-label="Live system stats">
    <div class="status-line"><h2>System now</h2><span role="status">{stale ? 'Waiting for fresh stats' : 'Live · ' + Math.floor(age!) + 's ago'}</span></div>
    <div class="stat-grid">
      <article><h3>Available RAM</h3><strong>{mib(latest?.memory_available_bytes)}</strong><small>of {mib(latest?.memory_total_bytes)}</small></article>
      <article><h3>CPU</h3><strong>{percent(latest?.cpu_percent)}</strong><small>Load {latest?.load_1?.toFixed(2) ?? 'unavailable'}</small></article>
      <article><h3>Temperature</h3><strong>{latest?.temperature_c == null ? 'Unavailable' : latest.temperature_c.toFixed(1) + '°C'}</strong><small>Pi uptime {uptime(latest?.uptime_seconds)}</small></article>
      <article><h3>Storage free</h3><strong>{mib(latest?.disk_available_bytes)}</strong><small>Disk busy {percent(latest?.disk_busy_percent)}</small></article>
    </div>
    {#if stale}<p class="notice">Stats are missing or delayed. Check the connection and last saved time.</p>{/if}
    {#if stats?.storage_error}<p role="alert" class="error">Stats could not be saved: {stats.storage_error}</p>{/if}
    <dl class="telemetry">
      <div><dt>Last saved</dt><dd>{time(stats?.last_saved_at)}</dd></div>
      <div><dt>Last SQLite write</dt><dd>{stats?.last_write_duration_ms == null ? 'Unavailable' : stats.last_write_duration_ms.toFixed(1) + ' ms'}</dd></div>
      <div><dt>Kamaji RAM / Go heap</dt><dd>{mib(latest?.process_rss_bytes)} / {mib(latest?.go_heap_bytes)}</dd></div>
      <div><dt>Goroutines / live streams</dt><dd>{latest ? latest.goroutines + ' / ' + latest.active_streams : 'Unavailable'}</dd></div>
      <div><dt>Swap used</dt><dd>{mib(latest?.swap_used_bytes)}</dd></div>
      <div><dt>Swap in / out</dt><dd>{mib(latest?.swap_in_bytes_per_second)} / {mib(latest?.swap_out_bytes_per_second)} per second</dd></div>
      <div><dt>Disk read / write</dt><dd>{mib(latest?.disk_read_bytes_per_second)} / {mib(latest?.disk_write_bytes_per_second)} per second</dd></div>
      <div><dt>Kernel OOM kills this boot</dt><dd>{latest?.oom_kills ?? 'Unavailable'}</dd></div>
      <div><dt>Bluetooth scanning</dt><dd>{latest ? latest.scanning ? 'Active' : 'Stopped' : 'Unavailable'}</dd></div>
    </dl>
    {#if stats?.previous_run}
      <p class="notice">Previous app run: <strong>{stats.previous_run.ended_at ? 'clean shutdown' : 'unclean exit'}</strong>.
        Started {time(stats.previous_run.started_at)}. {stats.previous_run.ended_at ? 'Ended ' + time(stats.previous_run.ended_at) + '.' : 'The cause is unknown.'}</p>
    {/if}
    {#if latest?.errors.length}<details><summary>Some system counters are unavailable</summary><ul>{#each latest.errors as message}<li>{message}</li>{/each}</ul></details>{/if}
  </section>
  <section aria-label="System history">
    <h2>Before the interruption</h2>
    <form onsubmit={(e) => { e.preventDefault(); void load() }}>
      <label>Period<select bind:value={hours}><option value={0.5}>30 minutes</option><option value={1}>1 hour</option><option value={3}>3 hours</option></select></label>
      <label>Ending at<input type="datetime-local" step="1" bind:value={ending} /><small>Leave empty for now</small></label>
      <button type="submit" disabled={loading}>{loading ? 'Loading…' : 'Load history'}</button>
    </form>
    {#if error}<p role="alert" class="error">{error}</p>{/if}
    <label class="metric">Metric<select bind:value={metric}><option value="memory_available_bytes">Available RAM</option><option value="cpu_percent">CPU usage</option><option value="temperature_c">CPU temperature</option><option value="process_rss_bytes">Kamaji RAM</option></select></label>
    {#if trend}
      <figure>
        <figcaption>{format(trend.low)} – {format(trend.high)} <span>{rows.length} samples</span></figcaption>
        <svg viewBox="0 0 600 100" role="img" aria-label={'System history: ' + format(trend.low) + ' to ' + format(trend.high)}><path d={trend.path} fill="none" stroke="currentColor" stroke-width="2" /></svg>
        <div class="chart-times"><small>{time(rows[0].timestamp)}</small><small>{time(rows[rows.length - 1].timestamp)}</small></div>
      </figure>
      <p class="muted">Lines break across missing samples and app restarts. History updates when loaded.</p>
    {:else if !loading && !error}<p class="muted">No system samples for this metric in this period.</p>{/if}
    {#if events.length}<h3 class="events-heading">Recorded interruptions</h3><ul class="events">{#each events as event}<li><span><strong>{event.message}</strong><small>{time(event.timestamp)}</small></span>{#if event.beforeGap}<button type="button" onclick={() => beforeGap(event.beforeGap!)}>View 30 minutes before</button>{/if}</li>{/each}</ul>{/if}
  </section>
</div>

<style>
  .diagnostics { display: grid; gap: 36px; padding-bottom: 24px; }
  section { min-width: 0; }
  h2 { font-size: 1.5rem; margin-bottom: 18px; }
  .status-line { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: 10px; }
  .status-line span, small { color: var(--muted); }
  .stat-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; }
  article { padding: 18px; border: 1px solid var(--line); border-radius: 14px; background: var(--color-surface); }
  article h3 { font-size: .9rem; color: var(--muted); }
  article strong { display: block; font-size: clamp(1.2rem, 2.5vw, 1.8rem); margin: 10px 0 4px; }
  article small, .events small { display: block; }
  .telemetry { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0 28px; margin-top: 18px; }
  .telemetry div { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 4px 12px; border-bottom: 1px solid var(--line); padding: 10px 0; }
  dt { color: var(--muted); } dd { margin: 0; overflow-wrap: anywhere; }
  .notice { background: #30291f; border-radius: 10px; padding: 12px; margin: 14px 0; }
  .error { overflow-wrap: anywhere; }
  details { margin-top: 16px; overflow-wrap: anywhere; }
  form { display: flex; flex-wrap: wrap; align-items: start; gap: 12px; margin: 18px 0; }
  label { display: grid; gap: 6px; min-width: 0; }
  input, select, button { color: var(--ink); background: var(--color-surface); border: 1px solid var(--line); border-radius: 8px; padding: 10px; min-height: 44px; max-width: 100%; }
  form button { margin-top: 28px; } button:disabled { opacity: .6; }
  .metric { width: min(100%, 260px); margin-bottom: 18px; }
  figure { background: var(--color-surface); border-radius: 14px; padding: 16px; }
  figcaption, .chart-times { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 6px; }
  figcaption span { color: var(--muted); } figure svg { width: 100%; height: 150px; color: var(--accent); margin: 14px 0; }
  .muted { margin-top: 12px; } .events-heading { margin-top: 24px; }
  .events { padding: 0; list-style: none; } .events li { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 12px; padding: 12px 0; border-bottom: 1px solid var(--line); }
  @media (max-width: 700px) { .stat-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } .telemetry { grid-template-columns: 1fr; } form { flex-direction: column; } form button { margin-top: 0; } article { padding: 14px; } }
</style>
