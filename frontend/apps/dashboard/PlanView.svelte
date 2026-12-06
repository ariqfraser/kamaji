<script lang="ts">
  import { Layers2, Thermometer, Droplets, Cpu, ChevronRight, List } from '@lucide/svelte'
  import Floorplan from '../../packages/components/Floorplan.svelte'
  import { resolve, display, missing } from '../../packages/floorplan/resolve'
  import type { Room, Plan } from '../../packages/floorplan/model'
  import { devices, readingState, type Layer, type Samples, type Selection } from './lib/climate'

  let {
    plan,
    samples,
    clock,
    historical = false,
    inspect,
  }: {
    plan: Plan
    samples: Samples
    clock: number
    historical?: boolean
    inspect: (item: Selection) => void
  } = $props()
  let layer = $state<Layer>('temperature')
  const metric = $derived(layer === 'humidity' ? 'humidity' : 'temperature')
  const results = $derived(resolve(plan, samples, clock, metric))
  const layers = [
    { key: 'temperature', name: 'Temperature', icon: Thermometer },
    { key: 'humidity', name: 'Humidity', icon: Droplets },
    { key: 'devices', name: 'Devices', icon: Cpu },
  ] as const
  function selectDevice(room: Room, index: number) {
    const f = room.fixtures[index]
    const device = devices(plan, []).find((d) => d.id === (f.sensorId ?? room.id + ':' + index))
    if (device) inspect({ device })
  }
</script>

<section class="plan-section" aria-label={historical ? 'Historical floorplan' : 'Floorplan'}>
  <div class="section-heading">
    <div>
      <div class="eyebrow icon-label"><Layers2 size={14} /> Floorplan</div>
      <h2>{plan.name}</h2>
    </div>
    <span class="room-count">{plan.rooms.length} rooms</span>
  </div>
  <div class="plan-plate">
    <div class="layers" role="group" aria-label="Floorplan layer">
      {#each layers.filter((l) => !historical || l.key !== 'devices') as l}
        <button aria-pressed={layer === l.key} onclick={() => (layer = l.key)}
          ><l.icon size={15} />{l.name}</button
        >
      {/each}
    </div>
    <div class="plan-figure">
      <Floorplan
        {plan}
        {results}
        {metric}
        household
        devices={layer === 'devices'}
        ondevice={selectDevice}
        onselect={(id) => inspect({ room: plan.rooms.find((r) => r.id === id)! })}
      />
    </div>
    <div class="plan-key">
      {#if layer === 'devices'}<span class="icon-label"><Cpu size={14} /> Placed devices</span>
      {:else}
        <div class="scale-key">
          <span>{metric === 'temperature' ? '12°C' : '25%'}</span><i class:humidity={metric === 'humidity'}
          ></i><span>{metric === 'temperature' ? '27°C' : '80%'}</span>
        </div>
        <span>≈ Estimated</span><span>— Unavailable</span>
      {/if}
    </div>
  </div>
  <details class="room-index">
    <summary><span class="icon-label"><List size={16} /> Room list</span><ChevronRight size={16} /></summary>
    {#each plan.rooms as room}
      {@const result = results.get(room.id) ?? missing}
      <button class="list-row" onclick={() => inspect({ room })}
        ><span>{room.name}</span><small
          >{layer === 'devices'
            ? 'Device details'
            : display(result, metric) + ' · ' + readingState(result)}</small
        ><ChevronRight size={14} /></button
      >
    {:else}<p class="muted">No rooms configured.</p>{/each}
  </details>
</section>
