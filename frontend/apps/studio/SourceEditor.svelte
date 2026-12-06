<script lang="ts">
  import {
    neighbours,
    sources,
    type Plan,
    type Room,
    type Metric,
    type Source,
  } from '../../packages/floorplan/model'
  let {
    plan,
    room,
    metric,
    change,
  }: { plan: Plan; room: Room; metric: Metric; change: (source: Source) => void } = $props()
  const source = $derived(room[metric])
  const adjacent = $derived.by(() => {
    const blocked = new Set([room.id])
    // A neighbour that already inherits from this room cannot feed it back.
    function excludeDependents(id: string) {
      for (const other of plan.rooms) {
        if (!blocked.has(other.id) && sources(other[metric]).includes(id)) {
          blocked.add(other.id)
          excludeDependents(other.id)
        }
      }
    }
    excludeDependents(room.id)
    return neighbours(plan, room.id).filter((id) => !blocked.has(id))
  })
  const sensors = $derived(room.fixtures.filter((f) => f.type === 'sensor'))
  function choose(type: string) {
    if (type === 'sensor') change({ type, id: sensors[0].sensorId! })
    if (type === 'inherit') change({ type, room: adjacent[0] })
    if (type === 'weighted') change({ type, inputs: adjacent.map((room) => ({ room, weight: 1 })) })
    if (type === 'unavailable') change({ type })
  }
  function weight(id: string, value: number) {
    if (source.type !== 'weighted') return
    const inputs = source.inputs.filter((i) => i.room !== id)
    if (value !== 0) inputs.push({ room: id, weight: value })
    change({ type: 'weighted', inputs })
  }
</script>

<label class="field">
  {metric === 'temperature' ? 'Temperature source' : 'Humidity source'}
  <select value={source.type} onchange={(e) => choose(e.currentTarget.value)}>
    <option value="unavailable">Unavailable</option><option value="sensor" disabled={!sensors.length}>
      Physical sensor
    </option>
    <option value="inherit" disabled={!adjacent.length}>Connected room</option><option
      value="weighted"
      disabled={!adjacent.length}
    >
      Weighted average
    </option>
  </select>
</label>
{#if source.type === 'sensor'}<label class="field">
    Sensor<select value={source.id} onchange={(e) => change({ type: 'sensor', id: e.currentTarget.value })}>
      {#each sensors as f}<option value={f.sensorId}>{f.sensorId}</option>{/each}
    </select>
  </label>
{:else if source.type === 'inherit'}<label class="field">
    Inherit from<select
      value={source.room}
      onchange={(e) => change({ type: 'inherit', room: e.currentTarget.value })}
    >
      {#each adjacent as id}<option value={id}>{plan.rooms.find((r) => r.id === id)?.name}</option>{/each}
    </select>
  </label>
{:else if source.type === 'weighted'}
  <small>Relative weights · enter 0 to exclude a room.</small>
  {#each adjacent as id}<label class="field">
      {plan.rooms.find((r) => r.id === id)?.name}<input
        type="number"
        min="0"
        step="any"
        value={source.inputs.find((i) => i.room === id)?.weight ?? 0}
        onchange={(e) => weight(id, e.currentTarget.valueAsNumber)}
      />
    </label>{/each}
{/if}
