<script lang="ts">
  import { onMount } from 'svelte'
  import {
    Waves,
    PencilRuler,
    Eye,
    Upload,
    Download,
    MousePointer2,
    Square,
    Pentagon,
    Scan,
    ZoomOut,
    Trash2,
    Radio,
    Heater,
    DoorOpen,
    PanelsTopLeft,
    Check,
    X,
    Thermometer,
    Droplets,
  } from '@lucide/svelte'
  import Floorplan from '../../packages/components/Floorplan.svelte'
  import {
    bounds,
    rectangle,
    parsePlan,
    validateGeometry,
    fixtureTypes,
    neighbours,
    type Plan,
    type Room,
    type FixtureType,
    type Point,
    type Metric,
  } from '../../packages/floorplan/model'
  import { resolve, type Sample } from '../../packages/floorplan/resolve'
  import initial from '../../default/floorplan.json'
  import previousExample from '../../example/floorplan.json'
  import SourceEditor from './SourceEditor.svelte'

  type Tool = 'select' | 'rectangle' | 'polygon' | FixtureType
  const toolset = [
    { name: 'select', label: 'Select', icon: MousePointer2 },
    { name: 'rectangle', label: 'Rectangle', icon: Square },
    { name: 'polygon', label: 'Polygon', icon: Pentagon },
    { name: 'sensor', label: 'Sensor', icon: Radio },
    { name: 'radiator', label: 'Radiator', icon: Heater },
    { name: 'door', label: 'Door', icon: DoorOpen },
    { name: 'window', label: 'Window', icon: PanelsTopLeft },
  ] as const
  let plan = $state<Plan>(parsePlan(structuredClone(initial)))
  let selected = $state(initial.rooms[0]?.id ?? ''),
    tool = $state<Tool>('select'),
    preview = $state(false)
  let room = $derived(plan.rooms.find((r) => r.id === selected))
  let snap = $state(true),
    polygon = $state<Point[]>([]),
    outline = $state<Point[]>([])
  let frame = $state(''),
    message = $state(''),
    saved = $state('Local draft'),
    ready = $state(false)
  let rejectedEdit = $state(0)
  let file: HTMLInputElement
  let metric = $state<Metric>('temperature')
  let sim = $state<Record<string, { temperature: number; humidity: number; stale: boolean }>>({})
  const epoch = Date.now()
  const sensorIds = $derived(
    plan.rooms.flatMap((r) => r.fixtures.filter((f) => f.type === 'sensor').map((f) => f.sensorId!)),
  )
  const simulated = (id: string, index: number) =>
    sim[id] ?? { temperature: 19 + index * 0.8, humidity: 44 + index * 2, stale: false }
  const samples = $derived(
    new Map<string, Sample>(
      sensorIds.map((id, i) => {
        const s = simulated(id, i)
        return [id, { latest: { ...s, timestamp: new Date(epoch).toISOString() }, stale: s.stale }]
      }),
    ),
  )
  const results = $derived(preview ? resolve(plan, samples, epoch, metric) : new Map())
  const key = 'kamaji.studio.v1'
  function fit(extra = 1) {
    const b = bounds(
      plan.rooms.length
        ? plan.rooms.flatMap((r) => r.points)
        : [
            [0, 0],
            [10, 8],
          ],
    )
    const width = Math.max(4, b.width + 3) * extra,
      height = Math.max(4, b.height + 3) * extra
    frame = [b.x + b.width / 2 - width / 2, b.y + b.height / 2 - height / 2, width, height].join(' ')
  }
  onMount(() => {
    try {
      const raw = localStorage.getItem(key)
      if (raw) {
        const draft = JSON.parse(raw)
        if (
          Array.isArray(draft.polygon) &&
          draft.polygon.every((p: unknown) => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite))
        )
          polygon = draft.polygon
        if (polygon.length) tool = 'polygon'
        // Older versions saved the example even when the editor was only opened.
        if (polygon.length || JSON.stringify(draft.plan) !== JSON.stringify(previousExample)) {
          plan = parsePlan(draft.plan)
        }
        selected = plan.rooms[0]?.id ?? ''
      }
    } catch {
      message = 'The saved draft could not be opened. Import a valid floorplan to recover it.'
    }
    fit()
    ready = true
  })
  $effect(() => {
    if (!ready || dragging) return
    try {
      if (!polygon.length && JSON.stringify(plan) === JSON.stringify(initial)) localStorage.removeItem(key)
      else localStorage.setItem(key, JSON.stringify({ plan, polygon }))
      saved = 'Saved locally'
    } catch {
      saved = 'Local storage unavailable'
    }
  })
  function commit(update: (p: Plan) => void) {
    const next = $state.snapshot(plan)
    try {
      update(next)
      plan = parsePlan(next)
      message = ''
      return true
    } catch (e) {
      message = e instanceof Error ? e.message : 'Invalid configuration.'
      rejectedEdit++
      return false
    }
  }
  function editRoom(update: (r: Room) => void) {
    return commit((p) => {
      const r = p.rooms.find((r) => r.id === selected)
      if (r) update(r)
    })
  }
  function setTool(next: Tool) {
    tool = next
    polygon = []
    outline = []
    message = ''
  }
  function addRoom(points: Point[], shape: Room['shape']) {
    let index = 1
    while (plan.rooms.some((r) => r.id === 'room-' + index)) index++
    const id = 'room-' + index
    if (
      commit((p) =>
        p.rooms.push({
          id,
          name: 'Room ' + index,
          shape,
          points,
          fixtures: [],
          temperature: { type: 'unavailable' },
          humidity: { type: 'unavailable' },
        }),
      )
    ) {
      selected = id
      setTool('select')
    }
  }
  function changeBounds(r: Room, next: ReturnType<typeof bounds>) {
    const old = bounds(r.points)
    const transform = ([x, y]: Point): Point => [
      next.x + ((x - old.x) * next.width) / old.width,
      next.y + ((y - old.y) * next.height) / old.height,
    ]
    r.points = r.points.map(transform)
    r.fixtures.forEach((f) => (f.at = transform(f.at)))
  }
  function geometryField(field: 'x' | 'y' | 'width' | 'height', value: number) {
    if (!Number.isFinite(value) || ((field === 'width' || field === 'height') && value <= 0)) {
      message = 'Enter a positive size and finite coordinates.'
      rejectedEdit++
      return
    }
    editRoom((r) => changeBounds(r, { ...bounds(r.points), [field]: value }))
  }
  type Drag = { start: Point; original?: Room; handle?: number; fixture?: number; moved: boolean }
  let dragging = $state<Drag | null>(null)
  function location(e: PointerEvent): Point {
    const svg = e.currentTarget as SVGSVGElement
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.getScreenCTM()!.inverse())
    const round = (n: number) => (snap ? Math.round(n * 4) / 4 : Math.round(n * 100) / 100)
    return [round(p.x), round(p.y)]
  }
  function down(e: PointerEvent) {
    if (e.button !== 0 || dragging) return
    const el = e.target as SVGElement,
      p = location(e)
    const id = el.closest('[data-room]')?.getAttribute('data-room')
    const handle = el.getAttribute('data-handle')
    message = ''
    if (tool === 'polygon') {
      polygon = [...polygon, p]
      return
    }
    if (fixtureTypes.includes(tool as FixtureType)) {
      if (!id) {
        message = 'Choose a point inside a room.'
        return
      }
      selected = id
      const type = tool as FixtureType
      editRoom((r) => {
        if (type === 'sensor') {
          let id = r.id,
            index = 2
          while (sensorIds.includes(id)) id = r.id + '-' + index++
          r.fixtures.push({ type, at: p, sensorId: id })
          if (r.temperature.type === 'unavailable') r.temperature = { type: 'sensor', id }
          if (r.humidity.type === 'unavailable') r.humidity = { type: 'sensor', id }
        } else r.fixtures.push({ type, at: p })
      })
      setTool('select')
      return
    }
    if (tool === 'select') {
      if (handle === null && !id) return
      selected = id ?? selected
      const original = plan.rooms.find((r) => r.id === selected)
      if (!original) return
      const fixture = el.closest('[data-fixture]')?.getAttribute('data-fixture')
      dragging = {
        start: p,
        original: $state.snapshot(original),
        handle: handle === null ? undefined : +handle,
        fixture: fixture == null ? undefined : +fixture,
        moved: false,
      }
    } else dragging = { start: p, moved: false }
    ;(e.currentTarget as SVGSVGElement).setPointerCapture(e.pointerId)
  }
  function move(e: PointerEvent) {
    if (!dragging) return
    const p = location(e),
      d = dragging
    if (tool === 'rectangle') {
      outline = rectangle(d.start, p)
      return
    }
    if (!d.original || !room) return
    const [dx, dy] = [p[0] - d.start[0], p[1] - d.start[1]]
    if (!dx && !dy && !d.moved) return
    d.moved = true
    const next = structuredClone($state.snapshot(d.original))
    if (d.fixture !== undefined) next.fixtures[d.fixture].at = p
    else if (d.handle !== undefined) {
      if (next.shape === 'rectangle') {
        const points = rectangle(next.points[(d.handle + 2) % 4], p)
        const b = bounds(points)
        if (!b.width || !b.height) return
        changeBounds(next, b)
      } else next.points[d.handle] = p
    } else {
      const b = bounds(next.points)
      changeBounds(next, { ...b, x: b.x + dx, y: b.y + dy })
    }
    plan.rooms[plan.rooms.findIndex((r) => r.id === selected)] = next
  }
  function up(e: PointerEvent) {
    if (!dragging) return
    const d = dragging
    move(e)
    dragging = null
    if (tool === 'rectangle') {
      outline = []
      addRoom(rectangle(d.start, location(e)), 'rectangle')
    } else if (room) {
      try {
        validateGeometry(room)
      } catch (e) {
        if (d.original) plan.rooms[plan.rooms.indexOf(room)] = d.original
        message = (e as Error).message
      }
    }
  }
  function cancel() {
    if (dragging?.original) plan.rooms[plan.rooms.findIndex((r) => r.id === selected)] = dragging.original
    dragging = null
    outline = []
    polygon = []
  }
  async function importFile(e: Event) {
    const input = e.currentTarget as HTMLInputElement
    const data = input.files?.[0]
    if (!data) return
    try {
      const next = parsePlan(JSON.parse(await data.text()))
      plan = next
      selected = next.rooms[0]?.id ?? ''
      setTool('select')
      fit()
    } catch (e) {
      message = (e as Error).message
    }
    input.value = ''
  }
  function download() {
    try {
      parsePlan(plan)
    } catch (e) {
      message = (e as Error).message
      return
    }
    const url = URL.createObjectURL(new Blob([JSON.stringify(plan, null, 2)], { type: 'application/json' }))
    const link = document.createElement('a')
    link.href = url
    link.download = 'floorplan.json'
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
  function removeRoom() {
    if (!room) return
    if (!confirm('Delete ' + room.name + ' and its fixtures?')) return
    if (
      commit((p) => {
        p.rooms = p.rooms.filter((r) => r.id !== selected)
        p.connections = p.connections.filter((edge) => !edge.includes(selected))
      })
    )
      selected = plan.rooms[0]?.id ?? ''
  }
  function renameSensor(index: number, id: string) {
    editRoom((r) => {
      const old = r.fixtures[index].sensorId
      r.fixtures[index].sensorId = id.trim()
      for (const m of ['temperature', 'humidity'] as const)
        if (r[m].type === 'sensor' && r[m].id === old) r[m] = { type: 'sensor', id: id.trim() }
    })
  }
</script>

<header class="bar">
  <div class="bar-inner">
    <div class="brand"><Waves />Kamaji <span>Studio</span></div>
    <nav aria-label="Studio">
      <button
        class:current={!preview}
        onclick={() => {
          preview = false
          message = ''
        }}
      >
        <PencilRuler />Editor
      </button><button
        class:current={preview}
        onclick={() => {
          preview = true
          cancel()
          message = ''
        }}
      >
        <Eye />Preview
      </button>
    </nav>
    <div class="bar-end"><i class="dot" class:ok={saved === 'Saved locally'}></i>{saved}</div>
  </div>
</header>
<main>
  <div class="page-head">
    <div>
      <h1>{preview ? 'Heatmap preview' : 'Floorplan editor'}</h1>
      <p>{plan.name} · {plan.rooms.length} rooms</p>
    </div>
    <div class="tools">
      <input
        hidden
        type="file"
        bind:this={file}
        accept=".json,application/json"
        onchange={importFile}
      /><button onclick={() => file.click()}><Upload />Import</button><button
        class="primary"
        onclick={download}
      >
        <Download />Export JSON
      </button>
    </div>
  </div>
  {#if message}<p class="error" role="alert">{message}</p>{/if}
  <div class="layout">
    <section class="panel">
      <div class="panel-head">
        <h2>{preview ? 'Simulated heatmap' : 'Drawing canvas'}</h2>
        <div class="tools">
          <button aria-label="Fit floorplan" title="Fit floorplan" onclick={() => fit()}>
            <Scan />
          </button><button
            aria-label="Zoom out"
            title="Zoom out"
            onclick={() => {
              const [x, y, w, h] = frame.split(' ').map(Number)
              frame = [x - w * 0.15, y - h * 0.15, w * 1.3, h * 1.3].join(' ')
            }}
          >
            <ZoomOut />
          </button>
        </div>
      </div>
      {#if !preview}<div class="tools toolbar">
          {#each toolset as t}<button
              class:active={tool === t.name}
              aria-pressed={tool === t.name}
              onclick={() => setTool(t.name)}
            >
              <t.icon />{t.label}
            </button>{/each}
        </div>{/if}
      <div class="map-area studio-map">
        <Floorplan
          {plan}
          {metric}
          {results}
          {selected}
          {frame}
          onselect={(id) => (selected = id)}
          ondown={preview ? undefined : down}
          onmove={preview ? undefined : move}
          onup={preview ? undefined : up}
          oncancel={cancel}
        >
          {#snippet overlay()}
            {#if !preview && room && tool === 'select'}{#each room.points as p, i}<circle
                  data-handle={i}
                  cx={p[0]}
                  cy={p[1]}
                  r=".105"
                  fill="white"
                  stroke="var(--accent)"
                  stroke-width=".045"
                  style="cursor:crosshair"
                />{/each}{/if}
            {#if outline.length || polygon.length}<polyline
                points={(outline.length ? [...outline, outline[0]] : polygon)
                  .map((p) => p.join(','))
                  .join(' ')}
                fill="#86b9ff33"
                stroke="var(--accent)"
                stroke-width=".06"
                stroke-dasharray=".12 .06"
              />{/if}
          {/snippet}
        </Floorplan>
      </div>
      {#if preview}<div class="legend">
          <div class="seg">
            <button class:chosen={metric === 'temperature'} onclick={() => (metric = 'temperature')}>
              <Thermometer />Temperature
            </button><button class:chosen={metric === 'humidity'} onclick={() => (metric = 'humidity')}>
              <Droplets />Humidity
            </button>
          </div>
          {metric === 'temperature' ? '12°C' : '25%'}<i class="scale" class:hum={metric === 'humidity'}
          ></i>{metric === 'temperature' ? '27°C' : '80%'}<i class="hatch"></i>Estimated
        </div>
      {:else}<div class="legend">
          <label><input type="checkbox" bind:checked={snap} /> Snap to 0.25 m</label>
          {#if tool === 'polygon'}<span>Click each corner.</span><button
              disabled={polygon.length < 3}
              onclick={() => addRoom(polygon, 'polygon')}
            >
              <Check />Finish polygon
            </button><button onclick={() => setTool('select')}><X />Cancel</button>
          {:else}<span>
              {tool === 'select'
                ? 'Drag a room, fixture or corner.'
                : tool === 'rectangle'
                  ? 'Drag between opposite corners.'
                  : 'Click to place a ' + tool + '.'}
            </span>{/if}
        </div>{/if}
    </section>
    <aside class="stack">
      {#if preview}<section class="panel">
          <div class="panel-head"><h2>Simulated readings</h2></div>
          <div class="pad stack">
            {#each sensorIds as id, i}{@const s = simulated(id, i)}<strong>{id}</strong>
              <div class="fields">
                {#each ['temperature', 'humidity'] as const as m}<label class="field">
                    {m === 'temperature' ? 'Temperature (°C)' : 'Humidity (%)'}<input
                      type="number"
                      step=".1"
                      value={s[m]}
                      onchange={(e) => {
                        const value = e.currentTarget.valueAsNumber
                        if (Number.isFinite(value)) sim[id] = { ...s, [m]: value }
                      }}
                    />
                  </label>{/each}
              </div>
              <label>
                <input
                  type="checkbox"
                  checked={s.stale}
                  onchange={(e) => (sim[id] = { ...s, stale: e.currentTarget.checked })}
                /> Stale reading
              </label>
              <hr class="line" />
            {:else}<span>Place a sensor to simulate readings.</span>{/each}
          </div>
        </section>
      {:else}
        <section class="panel">
          <div class="panel-head"><h2>Properties</h2></div>
          {#key rejectedEdit}<div class="pad stack">
              <label class="field">
                Floorplan name<input
                  value={plan.name}
                  onchange={(e) => commit((p) => (p.name = e.currentTarget.value.trim()))}
                />
              </label>
              <label class="field">
                Selected room<select bind:value={selected}>
                  {#each plan.rooms as r}<option value={r.id}>{r.name}</option>{/each}
                </select>
              </label>
              {#if room}
                <label class="field">
                  Room name<input
                    value={room.name}
                    onchange={(e) => editRoom((r) => (r.name = e.currentTarget.value.trim()))}
                  />
                </label>
                <div class="fields">
                  {#each ['x', 'y', 'width', 'height'] as const as field}<label class="field">
                      {field.toUpperCase()} (m)<input
                        type="number"
                        step=".01"
                        value={+bounds(room.points)[field].toFixed(2)}
                        onchange={(e) => geometryField(field, e.currentTarget.valueAsNumber)}
                      />
                    </label>{/each}
                </div>
                <details>
                  <summary>Fixtures ({room.fixtures.length})</summary>
                  <div class="stack">
                    {#each room.fixtures as f, i}<div class="row">
                        {#if f.type === 'sensor'}<label class="field">
                            Sensor ID<input
                              value={f.sensorId}
                              onchange={(e) => renameSensor(i, e.currentTarget.value)}
                            />
                          </label>{:else}<span>{f.type}</span>{/if}
                        <button
                          aria-label={'Remove ' + f.type}
                          onclick={() =>
                            editRoom((r) => {
                              r.fixtures.splice(i, 1)
                              for (const m of ['temperature', 'humidity'] as const)
                                if (r[m].type === 'sensor' && r[m].id === f.sensorId)
                                  r[m] = { type: 'unavailable' }
                            })}
                        >
                          <Trash2 />
                        </button>
                      </div>{/each}
                  </div>
                </details>
                <details>
                  <summary>Connected rooms</summary>
                  <div class="stack">
                    {#each plan.rooms.filter((r) => r.id !== selected) as other}<label>
                        <input
                          type="checkbox"
                          checked={neighbours(plan, selected).includes(other.id)}
                          onchange={(e) => {
                            const enabled = e.currentTarget.checked
                            if (
                              !commit((p) => {
                                if (enabled) p.connections.push([selected, other.id])
                                else
                                  p.connections = p.connections.filter(
                                    (edge) => !(edge.includes(selected) && edge.includes(other.id)),
                                  )
                              })
                            )
                              e.currentTarget.checked = !enabled
                          }}
                        />
                        {other.name}
                      </label>{/each}
                  </div>
                </details>
                <details open>
                  <summary>Reading sources</summary>
                  <div class="stack">
                    {#each ['temperature', 'humidity'] as const as m}<SourceEditor
                        {plan}
                        {room}
                        metric={m}
                        change={(source) => editRoom((r) => (r[m] = source))}
                      />{/each}
                  </div>
                </details>
                <button onclick={removeRoom}><Trash2 />Delete room</button>
              {/if}
            </div>{/key}
        </section>
      {/if}
    </aside>
  </div>
</main>

<style>
  .brand span {
    font-weight: 400;
    color: var(--muted);
  }
  .toolbar {
    padding: 10px 13px;
    border-bottom: 1px solid var(--line);
    gap: 4px;
  }
  .toolbar button {
    font-size: 12px;
    padding: 7px;
    border-color: transparent;
  }
  .studio-map {
    height: clamp(340px, 55vh, 650px);
  }
  details {
    border-top: 1px solid var(--line);
    padding-top: 12px;
  }
  summary {
    cursor: pointer;
    font-weight: 600;
  }
  details > div {
    margin-top: 12px;
  }
  .stack label {
    font-size: 13px;
  }
  .legend button {
    font-size: 12px;
  }
</style>
