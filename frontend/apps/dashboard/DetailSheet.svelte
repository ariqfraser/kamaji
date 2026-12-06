<script lang="ts">
  import { Drawer } from 'vaul-svelte'
  import * as Sheet from '$lib/components/ui/drawer'
  import { X, Radio, Layers2, ChevronRight } from '@lucide/svelte'
  import { metrics, sources, type Plan } from '../../packages/floorplan/model'
  import { display, missing, resolve, staleAfter } from '../../packages/floorplan/resolve'
  import { devices, readingState, timeLabel, type Selection, type Samples } from './lib/climate'
  import type { Sensor } from '../../packages/api-client'

  let {
    item,
    plan,
    samples,
    sensors,
    clock,
    open = $bindable(),
    restore,
    select,
    historical = false,
  }: {
    item: Selection
    plan: Plan | null
    samples: Samples
    sensors: Sensor[]
    clock: number
    open: boolean
    restore: () => void
    select: (s: Selection) => void
    historical?: boolean
  } = $props()
  const average = $derived('average' in item)
  const room = $derived('room' in item ? item.room : null)
  const device = $derived('device' in item ? item.device : null)
  const sample = $derived(device?.kind === 'sensor' ? samples.get(device.id) : null)
  const temperatures = $derived(plan && average ? resolve(plan, samples, clock, 'temperature') : new Map())
  const latest = $derived(sample?.latest)
  const time = $derived(Date.parse(latest?.timestamp ?? ''))
  const hasClimate = $derived(
    Number.isFinite(time) && time <= clock && (latest?.temperature != null || latest?.humidity != null),
  )
  const state = $derived(
    !hasClimate ? 'Unavailable' : sample?.stale || clock - time >= staleAfter ? 'Stale' : 'Measured',
  )
</script>

<Sheet.Root bind:open autoFocus shouldScaleBackground={false}>
  <Sheet.Content
    onCloseAutoFocus={(e) => {
      e.preventDefault()
      restore()
    }}
  >
    <div class="sheet-heading">
      <div>
        <span class="eyebrow icon-label"
          >{#if room}<Layers2 size={14} />{:else}<Radio size={14} />{/if}{historical
            ? 'Historical '
            : ''}{average ? 'Temperature' : room ? 'Room details' : 'Device details'}</span
        >
        <Drawer.Title level={2} class="sheet-title"
          >{average ? 'Indoor average' : (room?.name ?? device?.name)}</Drawer.Title
        >
      </div>
      <Drawer.Close class="icon-button" aria-label="Close details"><X size={20} /></Drawer.Close>
    </div>
    <Drawer.Description class="muted"
      >{historical
        ? timeLabel(new Date(clock).toISOString())
        : average
          ? 'Mean of fresh, directly measured room temperatures.'
          : room
            ? plan?.name
            : device?.location}</Drawer.Description
    >
    {#if average}
      {#each plan?.rooms ?? [] as candidate}
        {@const result = temperatures.get(candidate.id) ?? missing}
        {#if result.status === 'fresh' && !result.estimated}
          <button class="list-row" onclick={() => select({ room: candidate })}
            ><span>{candidate.name}</span><small>{display(result, 'temperature')}</small><ChevronRight
              size={16}
            /></button
          >
        {/if}
      {/each}
      {#if ![...temperatures.values()].some((r) => r.status === 'fresh' && !r.estimated)}<p class="muted">
          No fresh measured rooms.
        </p>{/if}
    {:else if room && plan}
      <div class="readings-pair">
        {#each metrics as metric}
          {@const result = resolve(plan, samples, clock, metric).get(room.id) ?? missing}
          {@const source = room[metric]}
          <div>
            <div class="eyebrow">{metric}</div>
            <strong>{display(result, metric)}</strong><small>{readingState(result)}</small>
            {#if sources(source).length}<small
                >From {sources(source)
                  .map((id) => plan?.rooms.find((r) => r.id === id)?.name)
                  .join(', ')}</small
              >{/if}
          </div>
        {/each}
      </div>
      {#each devices(plan, sensors).filter((d) => d.room?.id === room.id) as d}
        <button class="list-row" onclick={() => select({ device: d })}
          ><Radio size={16} /><span>{d.name}</span><ChevronRight size={16} /></button
        >
      {/each}
    {:else if device?.kind === 'sensor'}
      <div class="readings-pair">
        <div>
          <span class="eyebrow">Temperature</span><strong
            >{hasClimate && latest?.temperature != null ? latest.temperature.toFixed(1) + '°C' : '—'}</strong
          >
        </div>
        <div>
          <span class="eyebrow">Humidity</span><strong
            >{hasClimate && latest?.humidity != null ? latest.humidity.toFixed(0) + '%' : '—'}</strong
          >
        </div>
      </div>
      <dl class="diagnostics">
        <div>
          <dt>Climate reading</dt>
          <dd>{state}</dd>
        </div>
        <div>
          <dt>Last measured</dt>
          <dd>{timeLabel(latest?.timestamp)}</dd>
        </div>
        <div>
          <dt>Battery</dt>
          <dd>{latest?.battery == null ? 'Unavailable' : latest.battery + '%'}</dd>
        </div>
        <div>
          <dt>Battery updated</dt>
          <dd>{timeLabel(latest?.battery_timestamp)}</dd>
        </div>
        <div>
          <dt>Signal</dt>
          <dd>{latest?.rssi == null ? 'Unavailable' : latest.rssi + ' dBm'}</dd>
        </div>
        <div>
          <dt>Sensor ID</dt>
          <dd>{device.id}</dd>
        </div>
      </dl>
    {:else}<p class="muted">This radiator is marked on the floorplan. Heating control is unavailable.</p>{/if}
  </Sheet.Content>
</Sheet.Root>
