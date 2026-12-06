<script lang="ts">
  import { Radio, Heater } from '@lucide/svelte'
  import type { Snippet } from 'svelte'
  import { bounds, type Room, type Plan, type Metric } from '../floorplan/model'
  import { display, missing, type Result } from '../floorplan/resolve'

  let {
    plan,
    metric,
    results,
    selected = '',
    onselect,
    household = false,
    devices = false,
    ondevice,
    frame,
    overlay,
    ondown,
    onmove,
    onup,
    oncancel,
  }: {
    plan: Plan
    metric: Metric
    results: Map<string, Result>
    selected?: string
    onselect?: (id: string) => void
    household?: boolean
    devices?: boolean
    ondevice?: (room: Room, index: number) => void
    frame?: string
    overlay?: Snippet
    ondown?: (e: PointerEvent) => void
    onmove?: (e: PointerEvent) => void
    onup?: (e: PointerEvent) => void
    oncancel?: () => void
  } = $props()
  const uid = $props.id()
  const temperatureStops = [
    { value: 12, color: '#253C80' },
    { value: 15, color: '#225D8C' },
    { value: 18, color: '#206B65' },
    { value: 21, color: '#91732C' },
    { value: 24, color: '#A5532D' },
    { value: 27, color: '#962F40' },
  ]
  const box = $derived(
    bounds(
      plan.rooms.length
        ? plan.rooms.flatMap((r) => r.points)
        : [
            [0, 0],
            [10, 8],
          ],
    ),
  )
  const pad = $derived(household ? 0.44 : 1.1)
  const view = $derived(
    frame ?? [box.x - pad, box.y - pad, box.width + pad * 2, box.height + pad * 2].join(' '),
  )
  function temperatureColour(value: number) {
    const first = temperatureStops[0]
    const last = temperatureStops[temperatureStops.length - 1]
    if (value <= first.value) return first.color
    for (let i = 1; i < temperatureStops.length; i++) {
      const upper = temperatureStops[i]
      if (value <= upper.value) {
        const lower = temperatureStops[i - 1]
        const t = (value - lower.value) / (upper.value - lower.value)
        const channels = [1, 3, 5].map((start) => {
          const a = Number.parseInt(lower.color.slice(start, start + 2), 16)
          const b = Number.parseInt(upper.color.slice(start, start + 2), 16)
          return Math.round(a + (b - a) * t)
            .toString(16)
            .padStart(2, '0')
        })
        return '#' + channels.join('')
      }
    }
    return last.color
  }
  function colour(result: Result) {
    if (household) {
      if (devices) return '#302f2b'
      if (result.value === null || result.status !== 'fresh') return '#2e2c29'
      const t =
        metric === 'temperature'
          ? Math.max(0, Math.min(1, (result.value - 12) / 15))
          : Math.max(0, Math.min(1, (result.value - 25) / 55))
      const low = metric === 'temperature' ? [53, 72, 84] : [48, 54, 59]
      const high = metric === 'temperature' ? [111, 72, 49] : [58, 88, 107]
      return 'rgb(' + low.map((n, i) => Math.round(n + (high[i] - n) * t)).join(',') + ')'
    }
    if (result.value === null) return '#292c32'
    if (metric === 'temperature') return temperatureColour(result.value)
    const t = Math.max(0, Math.min(1, (result.value - 25) / 55))
    return 'hsl(' + (210 - 22 * t) + ' ' + (36 + 19 * t) + '% ' + (19 + 10 * t) + '%)'
  }
  function label(room: Room) {
    const b = bounds(room.points)
    const y = b.y + b.height / 2
    const crossings: number[] = []
    room.points.forEach((a, i) => {
      const c = room.points[(i + 1) % room.points.length]
      if (a[1] > y !== c[1] > y) crossings.push(a[0] + ((y - a[1]) * (c[0] - a[0])) / (c[1] - a[1]))
    })
    crossings.sort((a, b) => a - b)
    let width = 0,
      x = b.x + b.width / 2
    for (let i = 0; i + 1 < crossings.length; i += 2) {
      if (crossings[i + 1] - crossings[i] > width) {
        width = crossings[i + 1] - crossings[i]
        x = (crossings[i] + crossings[i + 1]) / 2
      }
    }
    return { x, y, width }
  }
</script>

<svg
  class:household
  class:editing={!!ondown}
  class="drawing"
  viewBox={view}
  aria-label={plan.name + ' floorplan'}
  role="group"
  onpointerdown={ondown}
  onpointermove={onmove}
  onpointerup={onup}
  onpointercancel={oncancel}
>
  <defs>
    <pattern
      id="estimate"
      width=".17"
      height=".17"
      patternUnits="userSpaceOnUse"
      patternTransform="rotate(38)"
    >
      <path d="M0 0 V.17" stroke="#d8cec4" stroke-width=".022" opacity=".45" />
    </pattern>
  </defs>
  {#if plan.rooms.length && !household}
    <g class="dimension">
      <path
        d={'M' +
          box.x +
          ' ' +
          (box.y - 0.53) +
          ' h' +
          box.width +
          ' m0 -.12 v.24 M' +
          box.x +
          ' ' +
          (box.y - 0.65) +
          ' v.24'}
      />
      <text x={box.x + box.width / 2} y={box.y - 0.65}>{box.width.toFixed(1)} m</text>
    </g>
  {/if}
  {#each plan.rooms as room, roomIndex (room.id)}
    {@const result = results.get(room.id) ?? missing}
    {@const p = room.points.map((p) => p.join(',')).join(' ')}
    {@const center = label(room)}
    {@const count = room.fixtures.filter((f) => f.type === 'sensor' || f.type === 'radiator').length}
    {@const nameId = uid + '-name-' + roomIndex}
    {@const valueId = uid + '-value-' + roomIndex}
    <g
      data-room={room.id}
      role="button"
      tabindex="0"
      aria-pressed={household ? undefined : selected === room.id}
      aria-labelledby={nameId + ' ' + valueId}
      aria-describedby={nameId + '-source'}
      onclick={() => {
        if (!ondown) onselect?.(room.id)
      }}
      onkeydown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          onselect?.(room.id)
        }
      }}
    >
      <desc id={nameId + '-source'}
        >{devices
          ? 'Device details'
          : result.estimated
            ? 'Estimated'
            : result.status === 'fresh'
              ? 'Measured'
              : result.status}</desc
      >
      <polygon
        points={p}
        fill={colour(result)}
        stroke={household ? '#a99e8f' : '#888c96'}
        stroke-width={household ? 0.052 : 0.083}
        stroke-linejoin="round"
      />
      {#if !devices && result.estimated && (!household || result.value !== null)}<polygon
          points={p}
          fill="url(#estimate)"
        />{/if}
      {#if selected === room.id}<polygon points={p} class="selected-room" />{/if}
      <text
        x={center.x}
        y={center.y - 0.06}
        id={nameId}
        class="room-title"
        style:font-size={Math.min(0.32, (center.width * 1.5) / room.name.length) + 'px'}
      >
        {room.name + ' '}
      </text>
      <text x={center.x} y={center.y + 0.35} class="room-value" id={valueId}>
        {ondown
          ? bounds(room.points).width.toFixed(1) + ' × ' + bounds(room.points).height.toFixed(1) + ' m'
          : devices
            ? (count || 'No') + (count === 1 ? ' device' : ' devices')
            : result.value === null
              ? household
                ? '—'
                : 'No data'
              : display(result, metric) + (result.status === 'stale' ? ' · stale' : '')}
      </text>
      {#each room.fixtures as f, index}
        <g
          data-fixture={index}
          transform={'translate(' + f.at.join(' ') + ') rotate(' + (f.rotation ?? 0) + ')'}
        >
          {#if devices && (f.type === 'sensor' || f.type === 'radiator')}
            <!-- Interactive markers render above all room polygons. -->
          {:else if f.type === 'sensor'}<Radio
              x={-0.16}
              y={-0.16}
              width={0.32}
              height={0.32}
              stroke-width={1.8}
              color="#d5d9df"
            />
          {:else if f.type === 'radiator'}<Heater
              x={-0.21}
              y={-0.16}
              width={0.42}
              height={0.32}
              color="#d5d9df"
            />
          {:else if f.type === 'window'}
            <g transform={'scale(' + (f.width ?? 0.92) + ' 1)'}>
              <path d="M-.5 0 H.5" stroke="#242c34" stroke-width=".13" />
              <path d="M-.5 -.07 H.5 M-.5 .07 H.5" stroke="#b6c6d4" stroke-width=".027" />
            </g>
          {:else}
            {@const width = f.width ?? 0.56}
            <g transform={'scale(' + (f.hinge === 'right' ? -width : width) + ' ' + width + ')'}>
              <path d="M-.5 0 H.5" stroke="#202225" stroke-width={0.12 / width} />
              <path d="M-.5 0 v-1 a1 1 0 0 1 1 1" fill="none" stroke="#bcc0c8" stroke-width={0.029 / width} />
            </g>
          {/if}
        </g>
      {/each}
    </g>
  {/each}
  {#if devices}
    {#each plan.rooms as room}
      {#each room.fixtures as f, index}
        {#if f.type === 'sensor' || f.type === 'radiator'}
          <g
            role="button"
            tabindex="0"
            class="device-marker"
            transform={'translate(' + f.at.join(' ') + ')'}
            aria-label={room.name + ' ' + f.type}
            onclick={() => ondevice?.(room, index)}
            onkeydown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault()
                ondevice?.(room, index)
              }
            }}
          >
            <circle r=".40" fill="transparent" />
            <circle r=".23" fill="#39312a" stroke="#d8a47f" stroke-width=".025" />
            {#if f.type === 'sensor'}<Radio x={-0.15} y={-0.15} width={0.3} height={0.3} color="#f3c6a6" />
            {:else}<Heater x={-0.15} y={-0.15} width={0.3} height={0.3} color="#f3c6a6" />{/if}
          </g>
        {/if}
      {/each}
    {/each}
  {/if}
  {@render overlay?.()}
</svg>

<style>
  .drawing {
    width: 100%;
    height: 100%;
    display: block;
    min-height: 0;
  }
  .household polygon:first-of-type {
    transition: fill 250ms ease;
  }
  .household g[role='button']:hover > polygon:first-of-type {
    stroke: #eed0b3;
  }
  .household .room-title {
    font-weight: 600;
  }
  .household .room-value {
    fill: #d7cfc3;
  }
  .device-marker:focus-visible circle:nth-child(2) {
    stroke: white;
    stroke-width: 0.08;
  }
  @media (prefers-reduced-motion: reduce) {
    .household polygon:first-of-type {
      transition: none;
    }
  }
  .editing {
    touch-action: none;
    user-select: none;
  }
  g[role='button'] {
    cursor: pointer;
    outline: none;
  }
  g[role='button']:focus-visible polygon:first-of-type {
    stroke: var(--accent);
    stroke-width: 0.16;
  }
  text {
    pointer-events: none;
    fill: #fafafa;
    text-anchor: middle;
    font-family: inherit;
  }
  .room-title {
    font-size: 0.32px;
    font-weight: 650;
  }
  .room-value {
    font-size: 0.23px;
    fill: #e5e5e9;
  }
  .selected-room {
    stroke: var(--accent);
    stroke-width: 0.068;
    fill: none;
    stroke-dasharray: 0.18 0.09;
    pointer-events: none;
  }
  .dimension path {
    stroke: #747881;
    stroke-width: 0.018;
    fill: none;
  }
  .dimension text {
    font:
      0.19px ui-monospace,
      monospace;
    fill: #b0b5bf;
  }
</style>
