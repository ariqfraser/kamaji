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
    frame?: string
    overlay?: Snippet
    ondown?: (e: PointerEvent) => void
    onmove?: (e: PointerEvent) => void
    onup?: (e: PointerEvent) => void
    oncancel?: () => void
  } = $props()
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
  const pad = 1.1
  const view = $derived(
    frame ?? [box.x - pad, box.y - pad, box.width + pad * 2, box.height + pad * 2].join(' '),
  )
  function colour(result: Result) {
    if (result.value === null) return '#292c32'
    const temp = metric === 'temperature'
    const t = Math.max(0, Math.min(1, (result.value - (temp ? 14 : 25)) / (temp ? 14 : 55)))
    return temp
      ? 'hsl(' + (38 - 24 * t) + ' ' + (32 + 25 * t) + '% ' + (19 + 15 * t) + '%)'
      : 'hsl(' + (210 - 22 * t) + ' ' + (36 + 19 * t) + '% ' + (19 + 10 * t) + '%)'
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
  {#if plan.rooms.length}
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
  {#each plan.rooms as room (room.id)}
    {@const result = results.get(room.id) ?? missing}
    {@const p = room.points.map((p) => p.join(',')).join(' ')}
    {@const center = label(room)}
    <g
      data-room={room.id}
      role="button"
      tabindex="0"
      aria-pressed={selected === room.id}
      aria-label={room.name + ', ' + display(result, metric) + ', ' + result.status}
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
      <polygon
        points={p}
        fill={colour(result)}
        stroke="#888c96"
        stroke-width=".083"
        stroke-linejoin="round"
      />
      {#if result.estimated}<polygon points={p} fill="url(#estimate)" />{/if}
      {#if selected === room.id}<polygon points={p} class="selected-room" />{/if}
      <text
        x={center.x}
        y={center.y - 0.06}
        class="room-title"
        style:font-size={Math.min(0.32, (center.width * 1.5) / room.name.length) + 'px'}
      >
        {room.name}
      </text>
      <text x={center.x} y={center.y + 0.35} class="room-value">
        {ondown
          ? bounds(room.points).width.toFixed(1) + ' × ' + bounds(room.points).height.toFixed(1) + ' m'
          : result.value === null
            ? 'No data'
            : display(result, metric) + (result.status === 'stale' ? ' · stale' : '')}
      </text>
      {#each room.fixtures as f, index}
        <g
          data-fixture={index}
          transform={'translate(' + f.at.join(' ') + ') rotate(' + (f.rotation ?? 0) + ')'}
        >
          {#if f.type === 'sensor'}<Radio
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
  {@render overlay?.()}
</svg>

<style>
  .drawing {
    width: 100%;
    height: 100%;
    display: block;
    min-height: 0;
  }
  .editing {
    touch-action: none;
    user-select: none;
  }
  g[role='button'] {
    cursor: pointer;
    outline: none;
  }
  g[role='button']:focus-visible polygon:first-child {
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
