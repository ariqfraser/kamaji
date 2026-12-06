<script lang="ts">
  import { onMount } from 'svelte'
  import {
    Waves,
    House,
    Cpu,
    ChartNoAxesCombined,
    Radio,
    Heater,
    ChevronRight,
    CalendarDays,
    Activity,
  } from '@lucide/svelte'
  import Thermostat from './Thermostat.svelte'
  import PlanView from './PlanView.svelte'
  import { parsePlan, type Plan } from '../../packages/floorplan/model'
  import { resolve, staleAfter } from '../../packages/floorplan/resolve'
  import { getJSON, type Sensor } from '../../packages/api-client'
  import { devices, type Selection, type Samples } from './lib/climate'
  import type { SystemState } from './lib/system'
  type Page = 'home' | 'devices' | 'insights' | 'diagnostics'
  const links = [
    { id: 'home', name: 'Home', icon: House },
    { id: 'devices', name: 'Devices', icon: Cpu },
    { id: 'insights', name: 'Insights', icon: ChartNoAxesCombined },
    { id: 'diagnostics', name: 'Diagnostics', icon: Activity },
  ] as const
  function locationPage(): Page {
    return links.find((l) => '#' + l.id === location.hash)?.id ?? 'home'
  }
  let page = $state<Page>(locationPage()),
    plan = $state.raw<Plan | null>(null),
    planError = $state('')
  let sensors = $state.raw<Sensor[]>([]),
    connection = $state('Connecting'),
    now = $state(Date.now())
  let systemStats = $state.raw<SystemState | null>(null)
  let visible = $state(!document.hidden)
  let selected = $state<Selection | null>(null),
    sheetOpen = $state(false)
  let archive = $state.raw<{ samples: Samples; clock: number } | null>(null)
  let opener: HTMLElement | SVGElement | null = null
  const samples = $derived(new Map(sensors.map((s) => [s.id, s])))
  const temperatures = $derived(plan ? resolve(plan, samples, now, 'temperature') : new Map())
  const inventory = $derived(devices(plan, sensors))
  const date = $derived(
    new Date(now).toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' }),
  )
  function inspect(item: Selection, past?: Samples, clock?: number) {
    opener = document.activeElement as HTMLElement | SVGElement | null
    archive = past && clock !== undefined ? { samples: past, clock } : null
    selected = item
    sheetOpen = true
  }
  function navigate() {
    page = locationPage()
    sheetOpen = false
    selected = null
    archive = null
    window.scrollTo(0, 0)
    document.querySelector<HTMLElement>('main')?.focus({ preventScroll: true })
  }
  onMount(() => {
    const abort = new AbortController()
    getJSON<unknown>('/floorplan.json', abort.signal)
      .then((data) => (plan = parsePlan(data)))
      .catch((e) => {
        if (!abort.signal.aborted) planError = 'Floorplan unavailable. ' + e.message
      })
    const visibility = () => {
      visible = !document.hidden
      now = Date.now()
    }
    document.addEventListener('visibilitychange', visibility)
    return () => {
      abort.abort()
      document.removeEventListener('visibilitychange', visibility)
    }
  })
  $effect(() => {
    if (!visible || page === 'insights') return
    connection = 'Connecting'
    const stream = new EventSource('/api/v1/readings/live')
    stream.addEventListener('system_stats', (event) => {
      try {
        const data: SystemState = JSON.parse(event.data)
        if (typeof data.interval_seconds !== 'number' || (data.latest && typeof data.latest.timestamp !== 'string')) throw new Error()
        systemStats = data
        now = Date.now()
      } catch {
        connection = 'Invalid system stats'
      }
    })
    stream.addEventListener('snapshot', (event) => {
      try {
        const data: Sensor[] = JSON.parse(event.data)
        if (!Array.isArray(data) || !data.every((s) => s && typeof s.id === 'string')) throw new Error()
        sensors = data
        now = Date.now()
        connection = 'Connected'
      } catch {
        connection = 'Invalid snapshot'
      }
    })
    stream.onerror = () => (connection = 'Reconnecting')
    const timer = setInterval(() => (now = Date.now()), 1000)
    return () => {
      stream.close()
      clearInterval(timer)
    }
  })
</script>

<svelte:window onhashchange={navigate} />
<svelte:head><title>{links.find((l) => l.id === page)?.name} · Kamaji</title></svelte:head>
<a
  class="skip"
  href="#content"
  onclick={(e) => {
    e.preventDefault()
    document.querySelector<HTMLElement>('main')?.focus()
  }}>Skip to content</a
>
<div class="shell">
  <header class="masthead">
    <a href="#home" class="brand" aria-label="Kamaji home"
      ><span class="brand-mark"><Waves size={24} strokeWidth={1.75} /></span>Kamaji</a
    >
    <div class="mast-meta">
      <span class="today"><CalendarDays size={14} />{date}</span>
      <span class="connection" role="status"
        ><i class:online={page !== 'insights' && connection === 'Connected'}></i>{page === 'insights'
          ? 'History'
          : connection}</span
      >
    </div>
  </header>
  <main id="content" tabindex="-1">
    {#if planError}<p role="alert" class="error">{planError}</p>{/if}
    {#if page === 'home'}
      <div class="home-layout">
        <Thermostat results={temperatures} oninspect={() => inspect({ average: true })} />
        {#if plan}<PlanView {plan} {samples} clock={now} {inspect} />
        {:else if !planError}<p class="muted" role="status">Loading floorplan…</p>{/if}
      </div>
    {:else if page === 'devices'}
      <header class="page-title">
        <h1>Devices</h1>
        <p>{inventory.length} household {inventory.length === 1 ? 'device' : 'devices'}</p>
      </header>
      <section class="device-list" aria-label="Household devices">
        {#each inventory as device}
          {@const s = samples.get(device.id)}
          {@const t = Date.parse(s?.latest?.timestamp ?? '')}
          {@const available = t <= now && (s?.latest?.temperature != null || s?.latest?.humidity != null)}
          <button class="device-row" onclick={() => inspect({ device })}>
            <span class="device-icon"
              >{#if device.kind === 'radiator'}<Heater />{:else}<Radio />{/if}</span
            >
            <span class="device-name"><strong>{device.name}</strong><small>{device.location}</small></span>
            <span class="device-state"
              >{device.kind === 'radiator'
                ? 'Control unavailable'
                : !available
                  ? 'No reading'
                  : s?.stale || now - t >= staleAfter
                    ? 'Stale'
                    : 'Measured'}</span
            ><ChevronRight size={17} />
          </button>
        {:else}<p class="muted">No devices available.</p>{/each}
      </section>
    {:else if page === 'diagnostics'}
      {#await import('./Diagnostics.svelte')}<p role="status">Loading diagnostics.</p>
      {:then module}<module.default stats={systemStats} {now} />
      {:catch}<p role="alert">Diagnostics could not be loaded. Reload the page to retry.</p>{/await}
    {:else}
      {#await import('./Insights.svelte')}<p role="status">Loading insights…</p>
      {:then module}<module.default {plan} {inspect} />
      {:catch}<p role="alert">Insights could not be loaded. Reload the page to retry.</p>{/await}
    {/if}
  </main>
</div>
<nav class="dock" aria-label="Main navigation">
  {#each links as link}<a href={'#' + link.id} aria-current={page === link.id ? 'page' : undefined}
      ><link.icon size={18} /><span>{link.name}</span></a
    >{/each}
</nav>
{#if selected}
  {#await import('./DetailSheet.svelte') then module}
    <module.default
      item={selected}
      {plan}
      samples={archive?.samples ?? samples}
      sensors={archive ? [] : sensors}
      clock={archive?.clock ?? now}
      historical={!!archive}
      bind:open={sheetOpen}
      restore={() => opener?.focus({ preventScroll: true })}
      select={(item) => (selected = item)}
    />
  {:catch}<p role="alert" class="error">Details could not be loaded. Reload the page to retry.</p>{/await}
{/if}
