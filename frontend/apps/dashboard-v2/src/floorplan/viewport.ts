import {
  rooms,
  sensors,
  order,
  vertices,
  indices,
  planShapes,
  wood,
  stone,
  lamp,
  glass,
  screen,
  ink,
  timber,
  wall,
  steel,
  base,
  trim,
  pale,
  fabric,
} from "./geometry"
import { createRenderer, type Camera } from "./renderer"
type View = {
  selected: number
  metric: number
  flat: boolean
  visible: boolean
  preview: boolean
  palette: string[][]
  lights: number[][][]
}
export function mount(
  stage: HTMLElement,
  select: (i: number, trigger?: HTMLElement) => void,
  onMove: (m: boolean) => void,
  onFallback: (fallback: boolean) => void
) {
  const $ = (id: string) => stage.querySelector<HTMLElement>("#" + id)!
  const canvas = $("model") as HTMLCanvasElement,
    overlay = $("traces") as HTMLCanvasElement,
    fallback = $("fallback") as HTMLCanvasElement,
    traces = overlay.getContext("2d")!,
    labels = $("labels")
  const tags = new Map(sensors.map((i) => [i, $("tag-" + i)]))
  const tau = Math.PI * 2,
    { cos, sin, hypot, min, max, abs, PI } = Math
  const clamp = (n: number, a: number, b: number) => min(b, max(a, n))
  let gl = canvas.getContext("webgl2", {
    alpha: false,
    antialias: false,
    preserveDrawingBuffer: false,
  })
  const centre = rooms.map(({ bounds: b }) => [
    b.x + b.width / 2,
    b.y + b.height / 2,
  ])
  const pins = rooms.map((r) => r.fixtures.find((f) => f.type === "sensor")?.at)
  const reduce = matchMedia("(prefers-reduced-motion: reduce)")
  let w: number,
    h: number,
    dpr: number,
    selected = -1,
    metric = 0,
    orbit = -0.41,
    pitch = 0.925,
    flat = !gl,
    visible = true,
    moved = false
  let state: Camera,
    transition: {
      from: Camera
      to: Camera
      start: number
      duration: number
    } | null = null,
    frame: number | null = null,
    drag: {
      x: number
      y: number
      a: number
      t: number
      id: number
      moving: boolean
    } | null = null,
    renderer: ReturnType<typeof createRenderer> | undefined
  let palette: string[][] = [],
    signature = "",
    disposed = false
  const debugRenderer = gl?.getExtension("WEBGL_debug_renderer_info")
  const software =
    gl &&
    debugRenderer &&
    /swiftshader|llvmpipe|software/i.test(
      gl.getParameter(debugRenderer.UNMASKED_RENDERER_WEBGL)
    )
  if (gl) {
    try {
      renderer = createRenderer(gl, canvas)
    } catch (error) {
      console.warn(error)
      gl = null
      flat = true
    }
  }
  if (!gl) {
    planShapes.sort((a, b) => a.z - b.z)
    onFallback(true)
  }
  function step(d: number) {
    const current = selected < 0 ? (d > 0 ? -1 : 0) : order.indexOf(selected)
    select(order[(current + order.length + d) % order.length])
  }
  function project([x, y]: number[], z: number, c: Camera) {
    const dx = x - 4.205,
      dy = y - 3.685
    return [
      c.x + c.scale * (dx * cos(c.angle) - dy * sin(c.angle)),
      c.y +
        c.scale *
          ((dx * sin(c.angle) + dy * cos(c.angle)) * sin(c.tilt) -
            z * cos(c.tilt)),
    ]
  }
  const stacked = () =>
    w <= 530 || (w <= 670 && h >= 650) || (w < 1030 && h >= w * 1.15)
  function target() {
    const compact = h <= 500 && w >= 530,
      small = w <= 530,
      wide = w >= 900 || compact,
      focus = selected >= 0
    const c = {
      x: 0,
      y: 0,
      scale: 1,
      angle: flat ? 0 : orbit,
      tilt: flat ? PI / 2 : pitch,
      metric,
      focus: +focus,
      selected,
    }
    const pts = rooms.flatMap((r) =>
      r.points.flatMap((p) => [project(p, -0.35, c), project(p, 0.83, c)])
    )
    const xs = pts.map((p) => p[0]),
      ys = pts.map((p) => p[1]),
      dx = max(...xs) - min(...xs),
      dy = max(...ys) - min(...ys)
    const cx = (min(...xs) + max(...xs)) / 2,
      cy = (min(...ys) + max(...ys)) / 2
    const capW = stacked() ? 0.949 : wide ? 0.737 : 0.82,
      capH = stacked() ? 0.55 : wide ? 0.733 : 0.666
    const top = compact ? 54 : wide ? 88 : small ? 83 : 73,
      bottom = compact ? 61 : wide ? 108 : 118
    c.scale = min(
      (w * (visible ? capW : 0.94)) / dx,
      min(h * (visible ? capH : 0.84), h - top - bottom) / dy
    )
    if (visible && stacked())
      c.scale = min(
        c.scale,
        (h - (small && h > 670 ? 360 : h >= 650 ? 328 : 282)) / dy
      )
    if (visible && !stacked())
      c.scale = min(c.scale, (w - 244 + 142 * abs(sin(2 * c.angle))) / dx)
    c.x = w / 2 - cx * c.scale
    c.y = h / 2 - cy * c.scale - (small ? 3 : wide ? 2 : 10)
    if (focus) {
      const centrePoint = project(centre[selected], 0.28, {
        ...c,
        x: 0,
        y: 0,
        scale: 1,
      })
      const left = compact ? 252 : wide ? 340 + w * 0.038 : 0,
        availableH = compact
          ? h - 92
          : wide
            ? h - 183
            : $("inspector").offsetTop - 65
      const zoom = min(
        (w - left) / (selected === 0 ? 6.05 : 5.35),
        availableH / (selected === 2 ? 4.8 : 4.23)
      )
      c.scale = max(zoom, c.scale * (compact ? 1 : 1.045))
      c.x = left + (w - left) / 2 - centrePoint[0] * c.scale
      c.y = (wide ? h / 2 - 12 : 60 + availableH / 2) - centrePoint[1] * c.scale
    }
    return c
  }
  // Pick a unique outer position for every sensor, minimising leader lengths after rotation.
  function assign(anchors: number[][], slots: number[][]) {
    let best = Infinity,
      solution: number[] = []
    function place(left: number[], path: number[], cost: number) {
      if (cost >= best) return
      if (!left.length) {
        solution = path
        best = cost
        return
      }
      const a = anchors[path.length]
      for (const i of left) {
        const [x, y] = slots[i]
        place(
          left.filter((j) => j !== i),
          [...path, i],
          cost + hypot(x - a[0], y - a[1])
        )
      }
    }
    place([0, 1, 2, 3], [], 0)
    return solution
  }
  function readings(c: Camera) {
    traces.clearRect(0, 0, w, h)
    if (selected >= 0 || !visible) return
    const opacity = clamp(1 - c.focus * 4, 0, 1)
    labels.style.opacity = String(opacity)
    traces.globalAlpha = opacity
    const small = stacked(),
      compact = h <= 500 && w >= 530,
      s = c.scale
    const anchors = sensors.map((i) =>
      project(pins[i]!, i === 6 ? 0.72 : 1.04, c)
    )
    const projected = rooms.flatMap((r) =>
      r.points.flatMap((p) => [project(p, -0.35, c), project(p, 0.85, c)])
    )
    const x = projected.map((p) => p[0]),
      y = projected.map((p) => p[1])
    const top = min(...y),
      base = max(...y),
      l = min(...x),
      r = max(...x),
      cy = (top + base) / 2
    const edge = small ? max(61, w * 0.176) : max(60, w * 0.101)
    const gap = clamp((h - (base - top)) * 0.121, 40, 82)
    const slots = small
      ? [
          [edge, top - gap],
          [w - edge, top - gap],
          [edge, base + gap],
          [w - edge, base + gap],
        ]
      : [
          [max(edge, l - 0.35 * s), top + 0.223 * (base - top)],
          [min(w - edge, r + 0.36 * s), top + 0.144 * (base - top)],
          [max(edge, l - 0.6 * s), cy + 0.226 * (base - top)],
          [min(w - edge, r + 0.39 * s), base - 0.17 * (base - top)],
        ]
    if ((flat || compact) && !small) {
      slots[0][0] = slots[2][0] = max(58, l - 91)
      slots[3][0] = slots[1][0] = min(w - 58, r + 91)
      slots[3][1] = cy + 0.31 * (base - top)
    }

    const chosen = assign(anchors, slots)
    sensors.forEach((id, k) => {
      const [ax, ay] = anchors[k],
        slot = chosen[k],
        tag = tags.get(id)!
      const tw = tag.offsetWidth,
        th = tag.offsetHeight
      let [tx, ty] = slots[slot]
      tx = clamp(tx, tw / 2 + 14, w - 14 - tw / 2)
      if (!small) {
        // Keep the annotations outside the cutaway even when looking straight at a wall.
        const dir = slot < 2 ? -1 : 1
        const corners = [
          [0, 0],
          [8.41, 0],
          [8.41, 7.37],
          [0, 7.37],
        ].map((p) => project(p, dir < 0 ? 0.88 : -0.37, c))
        const margin = tw / 2 + 12
        for (let i = 0; i < 4; i++) {
          const [x0, y0] = corners[i],
            [x1, y1] = corners[(i + 1) % 4]
          if (max(x0, x1) < tx - margin || min(x0, x1) > tx + margin) continue
          const yAt = (x: number) =>
            x0 === x1
              ? dir < 0
                ? min(y0, y1)
                : max(y0, y1)
              : y0 + (y1 - y0) * clamp((x - x0) / (x1 - x0), 0, 1)
          const bound =
            max(dir * yAt(tx - margin), dir * yAt(tx + margin)) + th / 2 + 8
          ty = dir * max(dir * ty, bound)
        }
      }
      ty = clamp(
        ty,
        compact ? 78 : small && w <= 530 && h > 670 ? 130 : 94,
        h - (compact ? 77 : small ? 114 : 110)
      )
      tag.style.left = Math.round(tx - tw / 2) + "px"
      tag.style.top = Math.round(ty - th / 2) + "px"
      const tone = palette[id][metric],
        sign = tx < ax ? 1 : -1
      const lateral =
        !small && abs(ax - tx) > tw / 2 + (flat || compact ? 12 : 36)
      const ex = lateral ? tx + sign * (tw / 2 + 8) : tx,
        ey = lateral ? ty + 7 : ty + (ay > ty ? 1 : -1) * (th / 2 + 4)
      const bend = min(
        30,
        hypot(ex - ax, ey - ay) * 0.24,
        (lateral ? abs(ex - ax) : abs(ey - ay)) * 0.48
      )
      const bx = lateral ? ex + sign * bend : ex,
        by = lateral ? ey : ey + (ay > ey ? 1 : -1) * bend
      const len = hypot(bx - ax, by - ay) || 1
      const g = traces.createLinearGradient(ax, ay, ex, ey)
      g.addColorStop(0, tone + "ee")
      g.addColorStop(1, "#e2e9ff73")
      traces.strokeStyle = g
      traces.lineWidth = 1
      traces.beginPath()
      traces.moveTo(ax + ((bx - ax) * 8) / len, ay + ((by - ay) * 8) / len)
      traces.lineTo(bx, by)
      traces.lineTo(ex, ey)
      traces.stroke()
      traces.beginPath()
      traces.arc(ax, ay, 8, 0, tau)
      traces.fillStyle = "#09132166"
      traces.fill()
      traces.strokeStyle = tone + "e0"
      traces.stroke()
      traces.beginPath()
      traces.arc(ax, ay, 3.8, 0, tau)
      traces.fillStyle = "#fff"
      traces.shadowColor = tone
      traces.shadowBlur = 10
      traces.fill()
      traces.shadowBlur = 0
      if (c.metric > 0 && c.metric < 1) {
        const phase = metric ? c.metric : 1 - c.metric
        traces.globalAlpha = (1 - phase) * opacity
        traces.beginPath()
        traces.arc(ax, ay, 8 + phase * 30, 0, tau)
        traces.stroke()
        traces.globalAlpha = opacity
      }
    })
  }
  function planFallback(c: Camera) {
    const ctx = fallback.getContext("2d")!
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, w, h)
    const [ox, oy] = project([0, 0], 0, c)
    ctx.translate(ox, oy)
    ctx.scale(c.scale, c.scale)
    for (const item of planShapes) {
      const { x, y, z, w, d, r, angle, material: m, room: i } = item
      if (z < -0.01) continue
      const colour = palette[i][metric]
      ctx.save()
      ctx.translate(x, y)
      ctx.rotate(angle)
      ctx.beginPath()
      ctx.roundRect(-w / 2, -d / 2, w, d, r)
      const floor = m === wood || m === stone
      ctx.fillStyle = colour
      if (floor) {
        const [a, b] = centre[i]
        const pool = ctx.createRadialGradient(
          a - x,
          b - y,
          0.1,
          a - x,
          b - y,
          2.7
        )
        pool.addColorStop(0, colour + "8e")
        pool.addColorStop(1, colour + "2a")
        ctx.fillStyle = pool
      } else if (m === lamp || m === glass || m === screen) {
        ctx.shadowColor = colour
        ctx.shadowBlur = 20 * dpr
        ctx.fillStyle = m === lamp ? "#fffbea" : colour
      } else {
        ctx.fillStyle = [ink, timber, wall, steel, base].includes(m)
          ? "#111622"
          : "#232b3a"
        if (m !== trim) {
          ctx.shadowColor = "#02061788"
          ctx.shadowBlur = 7 * dpr
          ctx.shadowOffsetY = 3 * dpr
        }
      }
      ctx.fill()
      if (!floor) {
        ctx.shadowColor = "transparent"
        ctx.fillStyle =
          colour +
          (m === trim ? "c0" : m === pale ? "86" : m === fabric ? "59" : "24")
        ctx.fill()
        ctx.lineWidth = 0.012
        ctx.strokeStyle = colour + "65"
        ctx.stroke()
      }
      ctx.restore()
    }
    if (selected >= 0) {
      ctx.beginPath()
      ctx.rect(-40, -40, 80, 80)
      rooms[selected].points.forEach(([x, y], i) =>
        i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)
      )
      ctx.closePath()
      ctx.fillStyle = "#03081299"
      ctx.fill("evenodd")
    }
  }
  // Use the orbit render budget during fast replay, then resolve the paused frame at full detail.
  let preview = false
  function draw(c: Camera, moving = preview) {
    state = c
    const quality = moving
      ? min(1.5, dpr, Math.sqrt((software ? 166000 : 1800000) / (w * h)))
      : min(2.4, max(dpr, 2), 2720 / w)
    if (gl) {
      const width = Math.round(w * quality),
        height = Math.round(h * quality)
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width
        canvas.height = height
      }
      renderer!.draw(c, w, h, moving)
    } else planFallback(c)
    readings(c)
  }
  function animate(time: number) {
    frame = null
    if (drag?.moving) {
      draw(target(), true)
      return
    }
    if (!transition) return draw(target())
    const { from, to, start, duration } = transition
    const t = clamp((time - start) / duration, 0, 1),
      k = 1 - (1 - t) ** 4
    if (t >= 1) {
      transition = null
      draw(to)
      return
    }
    const c = { ...to }
    for (const key of [
      "x",
      "y",
      "angle",
      "tilt",
      "scale",
      "focus",
      "metric",
    ] as const)
      c[key] = from[key] + k * (to[key] - from[key])
    c.metric = from.metric + (to.metric - from.metric) * t * t * (3 - 2 * t)
    if (!to.focus) c.selected = from.selected
    draw(c, true)
    frame = requestAnimationFrame(animate)
  }
  function update(ms = 550) {
    onMove(moved)
    canvas.style.cursor = flat ? "pointer" : "grab"
    if (frame) cancelAnimationFrame(frame)
    frame = null
    if (!state || reduce.matches || !ms) {
      transition = null
      draw(target())
      return
    }
    const to = target(),
      from = { ...state }
    from.angle =
      to.angle +
      Math.atan2(sin(from.angle - to.angle), cos(from.angle - to.angle))
    transition = { from, to, start: performance.now(), duration: ms }
    frame = requestAnimationFrame(animate)
  }
  function resize() {
    w = canvas.clientWidth
    h = canvas.clientHeight
    dpr = min(3, window.devicePixelRatio || 1)
    for (const layer of [overlay, fallback]) {
      layer.width = Math.round(dpr * w)
      layer.height = Math.round(dpr * h)
    }
    traces.setTransform(dpr, 0, 0, dpr, 0, 0)
    update(0)
  }
  function reset() {
    orbit = -0.41
    pitch = 0.925
    moved = false
    update()
  }
  canvas.onkeydown = (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault()
      select(selected < 0 ? 0 : -1, canvas)
      return
    }
    if (!e.key.startsWith("Arrow")) return
    e.preventDefault()
    if (flat) {
      step(["ArrowLeft", "ArrowUp"].includes(e.key) ? -1 : 1)
      return
    }
    if (e.key === "ArrowLeft") orbit -= 0.22
    if (e.key === "ArrowRight") orbit += 0.22
    if (e.key === "ArrowUp") pitch = min(1.34, pitch + 0.11)
    if (e.key === "ArrowDown") pitch = max(0.47, pitch - 0.11)
    moved = true
    update(250)
  }
  // Use the same triangles as the renderer, including the height of walls and furniture.
  function surfaceAt(x: number, y: number, c: Camera) {
    const u = (x - c.x) / c.scale,
      v = (y - c.y) / c.scale
    const ca = cos(c.angle),
      sa = sin(c.angle),
      ct = cos(c.tilt),
      st = sin(c.tilt)
    const coords = new Float32Array((vertices.length / 8) * 3)
    for (let k = 0, j = 0; k < vertices.length; k += 8) {
      const a = vertices[k] - 4.205,
        b = vertices[k + 1] - 3.685,
        z = vertices[k + 2],
        along = a * sa + b * ca
      coords[j++] = a * ca - b * sa - u
      coords[j++] = along * st - z * ct - v
      coords[j++] = along * ct + z * st
    }
    let best = -Infinity,
      id = -1
    for (let k = 6; k < indices.length; k += 3) {
      const i = indices[k] * 3,
        j = indices[k + 1] * 3,
        l = indices[k + 2] * 3
      const ax = coords[i],
        ay = coords[i + 1],
        bx = coords[j],
        by = coords[j + 1],
        cx = coords[l],
        cy = coords[l + 1]
      if (
        min(ax, bx, cx) > 0 ||
        max(ax, bx, cx) < 0 ||
        min(ay, by, cy) > 0 ||
        max(ay, by, cy) < 0
      )
        continue
      const a = bx * cy - by * cx,
        b = cx * ay - cy * ax,
        d = ax * by - ay * bx,
        det = a + b + d
      if (det === 0 || a * det < 0 || b * det < 0 || d * det < 0) continue
      const depth =
        (a * coords[i + 2] + b * coords[j + 2] + d * coords[l + 2]) / det
      if (depth > best) {
        best = depth
        id = vertices[indices[k] * 8 + 7]
      }
    }
    return id
  }
  function pick(x: number, y: number) {
    const c = state
    if (visible && selected === -1)
      for (const i of sensors) {
        const [sx, sy] = project(pins[i]!, i === 6 ? 0.72 : 1.04, c)
        if (hypot(sx - x, sy - y) < 16) return i
      }
    if (gl) return surfaceAt(x, y, c)
    const u = (x - c.x) / c.scale,
      v = (y - c.y) / c.scale
    const a = 4.205 + u * cos(c.angle) + v * sin(c.angle),
      b = 3.685 - u * sin(c.angle) + v * cos(c.angle)
    return rooms.findIndex(({ points }) => {
      let inside = false
      for (let j = 0; j < points.length; j++) {
        const [x1, y1] = points[j],
          [x2, y2] = points[(j + 1) % points.length]
        if (y1 > b !== y2 > b && a < ((x2 - x1) * (b - y1)) / (y2 - y1) + x1)
          inside = !inside
      }
      return inside
    })
  }
  canvas.onpointerdown = (e) => {
    if (!e.isPrimary || e.button !== 0 || !$("inventory").hidden) return
    drag = {
      x: e.clientX,
      y: e.clientY,
      a: orbit,
      t: pitch,
      id: e.pointerId,
      moving: false,
    }
    canvas.setPointerCapture(e.pointerId)
  }
  canvas.onpointermove = (e) => {
    if (!drag || e.pointerId !== drag.id) return
    const dx = e.clientX - drag.x,
      dy = e.clientY - drag.y
    if (hypot(dx, dy) < 5 && !drag.moving) return
    drag.moving = true
    if (flat) return
    orbit = drag.a - (dx * tau) / max(640, w)
    pitch = clamp(drag.t + (dy * 2) / h, 0.47, 1.34)
    if (!moved) {
      moved = true
      onMove(moved)
    }
    canvas.style.cursor = "grabbing"
    transition = null
    if (!frame) frame = requestAnimationFrame(animate)
  }
  canvas.onpointerup = (e) => {
    if (!drag || e.pointerId !== drag.id) return
    const moved = drag.moving
    drag = null
    if (moved) {
      update(0)
      return
    }
    const box = canvas.getBoundingClientRect(),
      i = pick(e.clientX - box.left, e.clientY - box.top)
    if (i >= 0 || selected !== -1) select(i === selected ? -1 : i, canvas)
    else if (transition) update(0)
  }
  canvas.onpointercancel = () => {
    drag = null
    update(0)
  }
  canvas.onlostpointercapture = () => {
    if (drag) {
      drag = null
      update(0)
    }
  }
  function lost(e: Event) {
    e.preventDefault()
    renderer?.dispose()
    renderer = undefined
    gl = null
    flat = true
    planShapes.sort((a, b) => a.z - b.z)
    onFallback(true)
    update(0)
  }
  function restore() {
    const context = canvas.getContext("webgl2")
    if (!context) return
    try {
      renderer = createRenderer(context, canvas)
      gl = context
      signature = ""
      onFallback(false)
    } catch (error) {
      console.warn(error)
    }
  }
  canvas.addEventListener("webglcontextrestored", restore)
  canvas.addEventListener("webglcontextlost", lost)
  const observer = new ResizeObserver(() => {
    if (canvas.clientWidth !== w || canvas.clientHeight !== h) resize()
  })
  observer.observe(canvas)
  document.fonts.ready.then(() => {
    if (!disposed && state) readings(state)
  })
  return {
    reset,
    apply(v: View) {
      const settled = preview && !v.preview
      preview = v.preview
      const next = JSON.stringify([v.palette, v.lights])
      const changed = signature !== next
      if (changed) {
        signature = next
        palette = v.palette
        renderer?.lights(v.lights)
      }
      const duration =
        selected !== v.selected
          ? 550
          : metric !== v.metric
            ? 740
            : flat !== v.flat && gl
              ? 680
              : visible !== v.visible
                ? 370
                : 0
      selected = v.selected
      metric = v.metric
      flat = !gl || v.flat
      visible = v.visible
      if (!state) resize()
      else if (duration) update(duration)
      else if ((changed || settled) && !frame && !drag?.moving) draw(state)
    },
    dispose() {
      disposed = true
      observer.disconnect()
      if (frame) cancelAnimationFrame(frame)
      canvas.onkeydown =
        canvas.onpointerdown =
        canvas.onpointermove =
        canvas.onpointerup =
        canvas.onpointercancel =
        canvas.onlostpointercapture =
          null
      canvas.removeEventListener("webglcontextlost", lost)
      canvas.removeEventListener("webglcontextrestored", restore)
      renderer?.dispose()
    },
  }
}
