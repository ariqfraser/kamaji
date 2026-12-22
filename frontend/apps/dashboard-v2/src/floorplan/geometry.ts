import { bounds } from "@kamaji/floorplan/model"
import { plan } from "./plan"
// Material and furniture indices follow the ground floor's room order.
export const rooms = plan.rooms.map((r) => ({ ...r, bounds: bounds(r.points) }))
export const order = [0, 2, 1, 6, 4, 3, 5],
  sensors = order.slice(0, 4)
const tau = Math.PI * 2,
  { cos, sin, hypot, min, max, abs, PI } = Math
const clamp = (n: number, a: number, b: number) => min(b, max(a, n))
export const vertices: number[] = [],
  indices: number[] = [],
  planShapes: {
    x: number
    y: number
    z: number
    w: number
    d: number
    r: number
    angle: number
    material: number
    room: number
  }[] = []
const panes: { points: number[][]; normal: number[]; room: number }[] = []
let room = 0
export const ground = 0,
  wood = 1,
  stone = 2,
  wall = 3,
  trim = 4,
  base = 5,
  steel = 6,
  fabric = 7,
  rug = 8,
  glass = 9,
  lamp = 10,
  screen = 11,
  leaf = 12,
  ink = 13,
  pale = 14,
  timber = 15,
  accent = 16,
  water = 17,
  clearGlass = 18
function quad(a: number, b: number, c: number, d: number) {
  indices.push(a, b, c, a, c, d)
}
function face(points: number[][], normal: number[], material: number) {
  const i = vertices.length / 8
  for (const p of points) vertices.push(...p, ...normal, material, room)
  quad(i, i + 1, i + 2, i + 3)
}
function box(
  x: number,
  y: number,
  z: number,
  w: number,
  d: number,
  h: number,
  material: number,
  r = 0,
  angle = 0
) {
  planShapes.push({ x, y, z: z + h, w, d, r, angle, material, room })
  const a = cos(angle),
    b = sin(angle),
    half = [w / 2, d / 2, h / 2]
  r = min(r, ...half)
  if (!r && !angle) {
    const l = x - w / 2,
      t = y - d / 2,
      u = x + w / 2,
      v = y + d / 2,
      f = z + h
    face(
      [
        [l, t, f],
        [l, v, f],
        [u, v, f],
        [u, t, f],
      ],
      [0, 0, 1],
      material
    )
    face(
      [
        [l, t, z],
        [l, t, f],
        [u, t, f],
        [u, t, z],
      ],
      [0, -1, 0],
      material
    )
    face(
      [
        [l, v, z],
        [l, v, f],
        [u, v, f],
        [u, v, z],
      ],
      [0, 1, 0],
      material
    )
    face(
      [
        [l, t, z],
        [l, t, f],
        [l, v, f],
        [l, v, z],
      ],
      [-1, 0, 0],
      material
    )
    face(
      [
        [u, t, z],
        [u, t, f],
        [u, v, f],
        [u, v, z],
      ],
      [1, 0, 0],
      material
    )
    return
  }
  for (let k = 0; k < 3; k++)
    for (const sign of [-1, 1]) {
      const i = (k + 1) % 3,
        j = (k + 2) % 3
      const axis = (h: number) =>
        r ? [-h, -h + r * 0.56, -h + r, h - r, h - r * 0.56, h] : [-h, h]
      const U = axis(half[i]),
        V = axis(half[j])
      for (let v = 0; v < V.length; v++)
        for (let u = 0; u < U.length; u++) {
          const p = [0, 0, 0],
            n = [0, 0, 0]
          p[k] = sign * half[k]
          p[i] = U[u]
          p[j] = V[v]
          if (r) {
            const q = p.map((value, i) =>
              clamp(value, -half[i] + r, half[i] - r)
            )
            const delta = p.map((value, i) => value - q[i]),
              len = hypot(...delta)
            for (let j = 0; j < 3; j++) {
              n[j] = delta[j] / len
              p[j] = q[j] + n[j] * r
            }
          } else n[k] = sign
          const start = vertices.length / 8
          vertices.push(
            x + a * p[0] - b * p[1],
            y + b * p[0] + a * p[1],
            z + h / 2 + p[2],
            a * n[0] - b * n[1],
            b * n[0] + a * n[1],
            n[2],
            material,
            room
          )
          if (u && v)
            quad(start - U.length - 1, start - U.length, start, start - 1)
        }
    }
}
function round(
  x: number,
  y: number,
  z: number,
  r: number,
  h: number,
  m: number,
  top = r,
  count = 24
) {
  planShapes.push({
    x,
    y,
    z: z + h,
    w: top * 2,
    d: top * 2,
    r: top,
    angle: 0,
    material: m,
    room,
  })
  const nz = (r - top) / h,
    len = hypot(1, nz)
  for (let i = 0; i <= count; i++) {
    const a = (tau * i) / count,
      c = cos(a),
      s = sin(a),
      j = vertices.length / 8
    vertices.push(
      x + r * c,
      y + r * s,
      z,
      c / len,
      s / len,
      nz / len,
      m,
      room,
      x + top * c,
      y + top * s,
      z + h,
      c / len,
      s / len,
      nz / len,
      m,
      room,
      x + top * c,
      y + top * s,
      z + h,
      0,
      0,
      1,
      m,
      room,
      x,
      y,
      z + h,
      0,
      0,
      1,
      m,
      room
    )
    if (i) {
      quad(j - 4, j - 3, j + 1, j)
      indices.push(j - 2, j + 2, j + 3)
    }
  }
}
// Keep the glazed panels separate so the room behind them is drawn first.
function pane(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  bottom: number,
  top: number
) {
  const dx = x2 - x1,
    dy = y2 - y1,
    len = hypot(dx, dy)
  const normal = [-dy / len, dx / len, 0]
  const points = [
    [x1, y1, bottom],
    [x2, y2, bottom],
    [x2, y2, top],
    [x1, y1, top],
  ]
  panes.push({ points, normal, room })
}
function frenchDoor(x: number, start: number, end: number) {
  const width = (end - start) / 2 - 0.026
  for (const side of [-1, 1]) {
    const y = side === 1 ? start + 0.024 : end - 0.024
    const angle = (side * PI) / 3
    const at = (distance: number): [number, number] => [
      x - side * distance * sin(angle),
      y + side * distance * cos(angle),
    ]
    const rail = (z: number, h: number, m: number) =>
      box(...at(width / 2), z, 0.05, width, h, m, 0.005, angle)
    for (const d of [0, width])
      box(...at(d), 0.02, 0.058, 0.046, 1.01, trim, 0.006, angle)
    rail(0.02, 0.083, trim)
    rail(0.48, 0.026, steel)
    rail(0.99, 0.04, trim)
    pane(...at(0), ...at(width), 0.1, 0.99)
    const [hx, hy] = at(width - 0.054)
    box(
      hx - 0.04 * cos(angle),
      hy - 0.04 * sin(angle),
      0.4,
      0.065,
      0.033,
      0.19,
      steel,
      0.009,
      angle
    )
  }
}
// Split the plan along its wall lines. Shared partitions appear only once.
const walls = new Map<string, { v: number; pos: number; spans: number[][] }>(),
  openings = rooms.flatMap((r) =>
    r.fixtures
      .filter((f) => f.width)
      .map((f) => ({
        ...f,
        width: f.width!,
        french: r.id === "living-room" && f.type === "window",
      }))
  )
face(
  [
    [-60, -60, -0.37],
    [60, -60, -0.37],
    [60, 60, -0.37],
    [-60, 60, -0.37],
  ],
  [0, 0, 1],
  ground
)
rooms.forEach(({ points, id }, i) => {
  room = i
  const xs = [...new Set(points.map((p) => p[0]))].sort((a, b) => a - b)
  for (let k = 1; k < xs.length; k++) {
    const x = (xs[k] + xs[k - 1]) / 2,
      w = xs[k] - xs[k - 1]
    const ys = points
      .flatMap(([a, b], j) => {
        const [c, d] = points[(j + 1) % points.length]
        return b === d && min(a, c) < x && x < max(a, c) ? [b] : []
      })
      .sort((a, b) => a - b)
    for (let j = 0; j < ys.length; j += 2) {
      const y = (ys[j] + ys[j + 1]) / 2,
        d = ys[j + 1] - ys[j]
      box(x, y, -0.31, w, d, 0.27, base)
      box(
        x,
        y,
        -0.04,
        w,
        d,
        0.04,
        ["bathroom", "kitchen"].includes(id) ? stone : wood
      )
    }
  }
  points.forEach((p, j) => {
    const q = points[(j + 1) % points.length],
      v = +(p[0] === q[0]),
      pos = p[1 - v],
      key = v + ":" + pos
    if (!walls.has(key)) walls.set(key, { v, pos, spans: [] })
    walls
      .get(key)!
      .spans.push([min(p[v], q[v]), max(p[v], q[v]), i, p[v] < q[v] ? 1 : -1])
  })
})
for (const { v, pos, spans } of walls.values()) {
  const gaps = openings.filter(
    (f) => f.at[1 - v] === pos && +((f.rotation ?? 0) % 180 === 90) === v
  )
  const breaks = [
    ...new Set([
      ...spans.flatMap((s) => s.slice(0, 2)),
      ...gaps.flatMap((f) => [f.at[v] - f.width / 2, f.at[v] + f.width / 2]),
    ]),
  ].sort((a, b) => a - b)
  for (let k = 1; k < breaks.length; k++) {
    const a = breaks[k - 1],
      b = breaks[k],
      length = b - a,
      mid = (a + b) / 2
    const adjacent = spans.filter(([l, h]) => mid > l && mid < h)
    if (!adjacent.length || length < 0.001) continue
    const gap = gaps.find((f) => abs(f.at[v] - mid) < f.width / 2),
      outer = adjacent.length === 1
    const depth = outer ? 0.145 : 0.104,
      H = outer ? 0.82 : 0.63
    const bar = (
      p: number,
      len: number,
      z: number,
      h: number,
      d: number,
      m: number,
      offset = 0,
      r = 0
    ) =>
      box(
        v ? pos + offset : p,
        v ? p : pos + offset,
        z,
        v ? d : len,
        v ? len : d,
        h,
        m,
        r
      )
    room = adjacent[0][2]
    if (outer) {
      bar(mid, length + 0.02, -0.355, 0.34, depth + 0.012, base)
      bar(mid, length + 0.025, -0.11, 0.019, depth + 0.017, steel)
    }
    if (gap?.type === "door" || gap?.french) {
      bar(mid, length, 0.002, 0.011, depth, steel)
      for (const p of [a, b]) bar(p, 0.036, 0, H, depth + 0.026, steel)
      if (gap.french) frenchDoor(pos, a, b)
      continue
    }
    const windowed = gap?.type === "window",
      height = windowed ? 0.2 : H
    bar(mid, length + 0.017, -0.02, height + 0.02, depth, wall)
    for (const [, , i, sign] of adjacent) {
      room = i
      const dir = sign * (v ? -1 : 1)
      bar(mid, length, 0.012, height - 0.022, 0.009, wall, (dir * depth) / 2)
      bar(mid, length, 0.002, 0.041, 0.014, trim, dir * (depth / 2 + 0.004))
    }
    bar(
      mid,
      length + 0.025,
      height - 0.01,
      0.031,
      depth + 0.006,
      trim,
      0,
      0.006
    )
    if (windowed) {
      bar(mid, length, height + 0.018, 0.57, 0.036, glass)
      for (const p of [a, mid, b]) bar(p, 0.032, height, 0.61, 0.09, steel)
      bar(mid, length, 0.794, 0.027, 0.095, steel)
      bar(mid, length, 0.23, 0.016, 0.105, lamp)
    }
  }
}
function plant(x: number, y: number, z: number, size: number) {
  round(x, y, z, 0.11 * size, 0.25 * size, pale, 0.16 * size)
  round(x, y, z + 0.25 * size, 0.137 * size, 0.007, timber)
  for (let i = 0; i < 17; i++) {
    const t = i * 2.4,
      dx = cos(t),
      dy = sin(t),
      h = (0.23 + 0.33 * (i / 17)) * size,
      r = (0.37 - (0.23 * i) / 17) * size
    const base = [x, y, z + 0.24 * size],
      end = [x + dx * r, y + dy * r, z + 0.24 * size + h]
    const p = [x + dx * r * 0.56, y + dy * r * 0.56, z + 0.26 * size + h * 0.83]
    for (const s of [-1, 1])
      face(
        [
          base,
          p,
          end,
          [
            p[0] - s * dy * 0.067 * size,
            p[1] + s * dx * 0.067 * size,
            p[2] - 0.035 * size,
          ],
        ],
        [(dx - dy * s) * 0.49, (dy + dx * s) * 0.49, 0.72],
        leaf
      )
  }
}
function table(x: number, y: number, w: number, d: number, h: number) {
  box(x, y, h - 0.06, w, d, 0.06, timber, 0.018)
  for (const s of [-1, 1])
    for (const t of [-1, 1])
      box(
        x + s * (w / 2 - 0.08),
        y + t * (d / 2 - 0.08),
        0.01,
        0.046,
        0.046,
        h - 0.05,
        steel
      )
}
function books(x: number, y: number, z: number) {
  for (let i = 0; i < 3; i++)
    box(
      x + 0.01 * i,
      y,
      z + i * 0.034,
      0.23,
      0.157,
      0.032,
      [ink, pale, accent][i],
      0.007,
      0.16 * i
    )
}
function light(x: number, y: number, z: number) {
  round(x, y, z, 0.082, 0.029, steel)
  round(x, y, z + 0.029, 0.013, 0.21, steel)
  round(x, y, z + 0.16, 0.122, 0.168, lamp, 0.087)
}
// Bedroom. The bed backs onto the study and the wardrobe wraps the opposite corner.
room = 0
box(2.48, 2.03, 0.009, 2.64, 2.28, 0.021, rug, 0.01)
box(2.48, 3.15, 0.04, 1.85, 0.14, 0.82, timber, 0.036)
box(2.48, 2.16, 0.08, 1.8, 1.96, 0.22, timber, 0.045)
box(2.48, 2.16, 0.27, 1.76, 1.92, 0.22, pale, 0.086)
box(2.48, 1.9, 0.442, 1.8, 1.45, 0.16, fabric, 0.078)
for (const sign of [-1, 1]) {
  box(
    2.48 + sign * 0.42,
    2.85,
    0.475,
    0.74,
    0.415,
    0.142,
    pale,
    0.071,
    sign * 0.045
  )
  box(2.48 + sign * 1.17, 2.965, 0.02, 0.41, 0.465, 0.432, timber, 0.033)
  light(2.48 + sign * 1.17, 2.965, 0.45)
}
box(2.48, 1.52, 0.593, 1.81, 0.46, 0.048, accent, 0.024)
for (const y of [1.32, 1.72])
  box(2.48, y, 0.639, 1.78, 0.026, 0.008, fabric, 0.003)
for (let i = 0; i < 3; i++) {
  box(3.52 + i * 0.61, 0.342, 0, 0.6, 0.52, 1.01, timber, 0.014)
  if (i < 2) {
    box(3.52 + i * 0.61, 0.61, 0.48, 0.13, 0.018, 0.022, steel)
    box(4.75, 0.885 + i * 0.55, 0, 0.597, 0.54, 1.01, timber, 0.014)
    box(4.444, 0.885 + i * 0.55, 0.48, 0.018, 0.13, 0.022, steel)
  }
}
plant(0.66, 0.93, 0, 1.12)
// Study
room = 1
box(2, 4.89, 0.007, 2.37, 1.92, 0.023, rug, 0.009)
table(1.875, 3.86, 1.94, 0.807, 0.73)
box(1.83, 3.695, 0.73, 0.335, 0.23, 0.023, steel, 0.01)
box(1.83, 3.665, 0.75, 0.059, 0.06, 0.23, steel)
box(1.83, 3.693, 0.864, 1.058, 0.059, 0.528, ink, 0.026)
box(1.83, 3.728, 0.893, 0.993, 0.013, 0.474, screen)
box(1.83, 4.06, 0.735, 0.516, 0.163, 0.021, steel, 0.009)
for (let i = 0; i < 4; i++)
  box(1.83, 4.013 + i * 0.031, 0.757, 0.488, 0.008, 0.003, ink)
round(2.26, 4.062, 0.736, 0.059, 0.026, pale)
plant(1.13, 3.712, 0.731, 0.54)
books(2.581, 3.804, 0.73)
for (let i = 0; i < 5; i++) {
  const a = (i * tau) / 5,
    x = 1.84 + 0.26 * cos(a),
    y = 4.78 + 0.26 * sin(a)
  box((x + 1.84) / 2, (y + 4.78) / 2, 0.049, 0.267, 0.04, 0.034, steel, 0, a)
  round(x, y, 0.022, 0.038, 0.054, ink, 0.032, 10)
}
round(1.84, 4.78, 0.051, 0.068, 0.066, steel)
round(1.84, 4.78, 0.088, 0.041, 0.325, steel)
box(1.84, 4.78, 0.391, 0.586, 0.535, 0.13, fabric, 0.064, 0.15)
box(1.788, 5.024, 0.46, 0.566, 0.109, 0.546, ink, 0.053, 0.15)
for (const s of [-1, 1])
  box(
    1.84 + 0.272 * s,
    4.78 + 0.04 * s,
    0.467,
    0.052,
    0.32,
    0.164,
    steel,
    0.023,
    0.15
  )
box(2.35, 5.944, 0.036, 2.54, 0.394, 0.583, timber, 0.025)
for (let i = 0; i < 5; i++)
  box(1.344 + i * 0.503, 5.74, 0.075, 0.492, 0.031, 0.522, fabric)
plant(3.29, 5.94, 0.619, 0.7)
books(1.71, 5.94, 0.619)
light(2.73, 5.94, 0.619)
plant(0.92, 5.63, 0, 1.16)
// Living room. The two sofas have separate arms and backs, leaving the door side clear.
room = 2
function sofa(x: number, y: number, angle: number) {
  const part = (
    u: number,
    v: number,
    z: number,
    width: number,
    depth: number,
    height: number,
    m: number,
    radius: number,
    twist = 0
  ) =>
    box(
      x + u * cos(angle) - v * sin(angle),
      y + u * sin(angle) + v * cos(angle),
      z,
      width,
      depth,
      height,
      m,
      radius,
      angle + twist
    )
  part(0, 0, 0.07, 1.55, 0.65, 0.26, fabric, 0.066)
  part(0, 0.245, 0.26, 1.54, 0.165, 0.42, fabric, 0.073)
  for (const sign of [-1, 1]) {
    part(sign * 0.32, -0.071, 0.29, 0.624, 0.517, 0.14, pale, 0.065)
    part(sign * 0.317, 0.134, 0.404, 0.618, 0.151, 0.251, fabric, 0.072)
    part(sign * 0.703, -0.035, 0.252, 0.144, 0.57, 0.274, fabric, 0.062)
  }
  part(-0.448, -0.087, 0.416, 0.275, 0.268, 0.122, accent, 0.061, -0.28)
}
box(6.423, 1.832, 0.012, 2.182, 2.136, 0.025, rug, 0.012)
sofa(5.51, 1.423, PI / 2)
sofa(6.771, 2.667, 0)
round(6.59, 1.497, 0.055, 0.223, 0.24, steel, 0.19, 36)
round(6.59, 1.497, 0.297, 0.368, 0.055, timber, 0.368, 48)
books(6.506, 1.436, 0.352)
round(6.73, 1.61, 0.352, 0.063, 0.084, pale)
round(6.73, 1.61, 0.436, 0.05, 0.003, ink)
// TV on the top wall, across from the horizontal sofa.
box(6.9, 0.297, 0.057, 1.75, 0.416, 0.344, timber, 0.023)
for (let i = 0; i < 4; i++)
  box(6.256 + i * 0.43, 0.509, 0.091, 0.414, 0.017, 0.274, ink)
box(6.9, 0.276, 0.401, 0.61, 0.182, 0.036, steel)
box(6.9, 0.245, 0.43, 1.39, 0.054, 0.744, ink, 0.019)
box(6.9, 0.276, 0.47, 1.319, 0.01, 0.668, screen)
plant(7.983, 0.885, 0, 0.966)
plant(5.56, 2.716, 0, 1.02)
round(5.578, 0.345, 0.017, 0.151, 0.043, steel)
round(5.578, 0.345, 0.06, 0.02, 1.045, steel)
round(5.578, 0.345, 0.97, 0.183, 0.241, lamp, 0.137)
// Bathroom. Square shower enclosure and vanity share the kitchen wall.
room = 3
box(6.135, 5.32, 0.013, 0.916, 0.91, 0.078, pale, 0.03)
box(6.135, 5.32, 0.09, 0.821, 0.815, 0.006, stone)
round(6.364, 5.078, 0.096, 0.051, 0.008, steel)
for (const [x, y] of [
  [5.69, 4.885],
  [5.69, 5.756],
  [6.576, 5.756],
]) {
  box(x, y, 0.082, 0.032, 0.032, 0.94, steel)
}
for (const z of [0.095, 1.0]) {
  box(5.69, 5.32, z, 0.03, 0.899, 0.023, trim)
  box(6.135, 5.756, z, 0.917, 0.03, 0.023, trim)
}
pane(5.69, 4.885, 5.69, 5.756, 0.1, 1)
pane(5.69, 5.756, 6.576, 5.756, 0.1, 1)
box(5.666, 5.587, 0.418, 0.036, 0.026, 0.213, steel)
round(6.54, 5.295, 0.36, 0.019, 0.628, steel)
box(6.399, 5.295, 0.956, 0.309, 0.039, 0.035, steel)
round(6.265, 5.295, 0.917, 0.12, 0.04, steel)
round(6.265, 5.295, 0.957, 0.095, 0.006, trim)
box(6.326, 6.716, 0.032, 0.536, 1.12, 0.59, timber, 0.021)
box(6.326, 6.716, 0.618, 0.555, 1.144, 0.066, pale, 0.019)
round(6.277, 6.716, 0.683, 0.189, 0.085, pale, 0.212)
round(6.277, 6.716, 0.768, 0.17, 0.005, water)
round(6.533, 6.716, 0.681, 0.022, 0.24, steel)
box(6.447, 6.716, 0.898, 0.198, 0.04, 0.033, steel, 0.016)
// Kitchen, storage and hall
room = 4
for (let i = 0; i < 4; i++)
  box(7.027, 5.193 + 0.58 * i, 0.02, 0.527, 0.57, 0.746, timber, 0.012)
box(7.027, 6.053, 0.774, 0.561, 2.337, 0.064, pale, 0.02)
box(7.816, 6.973, 0.03, 0.997, 0.549, 0.741, timber)
box(7.823, 6.973, 0.77, 1.017, 0.572, 0.065, pale, 0.017)
box(7.02, 5.571, 0.839, 0.412, 0.53, 0.019, ink)
for (const i of [-1, 1])
  for (const j of [-1, 1])
    round(7.02 + 0.097 * i, 5.571 + 0.124 * j, 0.859, 0.082, 0.004, steel)
box(7.852, 6.988, 0.835, 0.568, 0.408, 0.017, steel, 0.008)
box(7.852, 6.988, 0.854, 0.485, 0.338, 0.006, water)
plant(7.047, 6.886, 0.838, 0.48)
round(7.853, 7.197, 0.84, 0.019, 0.243, steel)
box(7.853, 7.108, 1.064, 0.038, 0.214, 0.034, steel, 0.016)
round(7.853, 7.021, 0.995, 0.018, 0.092, steel)
for (let i = 0; i < 4; i++)
  box(7.304, 5.194 + i * 0.58, 0.61, 0.023, 0.204, 0.022, steel)
room = 5
for (let i = 0; i < 3; i++) {
  box(2.565 + i * 0.426, 6.864, 0.015, 0.401, 0.628, 0.404, timber, 0.02)
  box(2.565 + i * 0.426, 6.864, 0.42, 0.416, 0.64, 0.04, steel, 0.012)
  box(2.565 + i * 0.426, 6.864, 0.46, 0.056, 0.62, 0.005, timber)
}
room = 6
box(4.52, 5.108, 0.011, 0.683, 2.693, 0.021, rug, 0.009)
box(4.152, 5.72, 0.01, 0.275, 1.178, 0.506, timber, 0.014)
plant(4.154, 5.334, 0.52, 0.52)
books(4.16, 5.981, 0.523)

export const opaqueCount = indices.length
for (const panel of panes) {
  room = panel.room
  face(panel.points, panel.normal, clearGlass)
}
