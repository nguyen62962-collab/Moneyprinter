// Map projection for the watch screen: lat/lng -> pixels, rotated so the
// direction of travel points up, clipped to the visible rectangle.

import { makeProjector } from './geo.js'

const RAD = Math.PI / 180

export function makeCamera({ lat, lng, heading, scale, ax, ay }) {
  const proj = makeProjector(lat, lng)
  const c = Math.cos(heading * RAD)
  const s = Math.sin(heading * RAD)
  return {
    lat,
    lng,
    scale,
    toScreen(pLat, pLng) {
      const [x, y] = proj.toXY(pLat, pLng)
      const rx = x * c - y * s
      const ry = x * s + y * c
      return [ax + rx * scale, ay - ry * scale]
    },
  }
}

// Liang-Barsky. Returns [x1,y1,x2,y2] or null.
export function clipSegment(x1, y1, x2, y2, r) {
  let t0 = 0
  let t1 = 1
  const dx = x2 - x1
  const dy = y2 - y1
  const p = [-dx, dx, -dy, dy]
  const q = [x1 - r.x0, r.x1 - x1, y1 - r.y0, r.y1 - y1]
  for (let i = 0; i < 4; i++) {
    if (p[i] === 0) {
      if (q[i] < 0) return null
    } else {
      const t = q[i] / p[i]
      if (p[i] < 0) {
        if (t > t1) return null
        if (t > t0) t0 = t
      } else {
        if (t < t0) return null
        if (t < t1) t1 = t
      }
    }
  }
  return [x1 + t0 * dx, y1 + t0 * dy, x1 + t1 * dx, y1 + t1 * dy]
}

// Project a polyline and split it into runs that lie inside `rect`.
// Each run is [{x,y}, ...] with integer coordinates, ready for addLine().
export function projectRuns(points, cam, rect, from = 0, to = points.length - 1) {
  const runs = []
  let run = null
  let prev = null
  for (let i = from; i <= to; i++) {
    const cur = cam.toScreen(points[i][0], points[i][1])
    if (prev) {
      const seg = clipSegment(prev[0], prev[1], cur[0], cur[1], rect)
      if (seg) {
        const a = { x: Math.round(seg[0]), y: Math.round(seg[1]) }
        const b = { x: Math.round(seg[2]), y: Math.round(seg[3]) }
        if (!run) {
          run = [a]
          runs.push(run)
        } else {
          const last = run[run.length - 1]
          if (last.x !== a.x || last.y !== a.y) {
            // the segment re-entered the rectangle: start a new run
            run = [a]
            runs.push(run)
          }
        }
        const last = run[run.length - 1]
        if (last.x !== b.x || last.y !== b.y) run.push(b)
        // if the segment was cut at its end it leaves the rectangle
        if (seg[2] !== cur[0] || seg[3] !== cur[1]) run = null
      } else {
        run = null
      }
    }
    prev = cur
  }
  return runs.filter((r) => r.length >= 2)
}

// Rough lat/lng box that covers the screen, to skip roads far away.
export function viewBox(lat, lng, radiusM) {
  const dLat = radiusM / 111320
  const dLng = radiusM / (111320 * Math.max(0.2, Math.cos(lat * RAD)))
  return [lat - dLat, lng - dLng, lat + dLat, lng + dLng]
}

export function boxesOverlap(a, b) {
  return !(a[2] < b[0] || a[0] > b[2] || a[3] < b[1] || a[1] > b[3])
}

// Camera that fits the whole route on screen, north up.
export function overviewCamera(points, rect) {
  let s = 90
  let n = -90
  let w = 180
  let e = -180
  for (const p of points) {
    if (p[0] < s) s = p[0]
    if (p[0] > n) n = p[0]
    if (p[1] < w) w = p[1]
    if (p[1] > e) e = p[1]
  }
  const lat = (s + n) / 2
  const lng = (w + e) / 2
  const proj = makeProjector(lat, lng)
  const [x0, y0] = proj.toXY(s, w)
  const [x1, y1] = proj.toXY(n, e)
  const wM = Math.max(30, x1 - x0)
  const hM = Math.max(30, y1 - y0)
  const pad = 0.86
  const scale = Math.min(((rect.x1 - rect.x0) * pad) / wM, ((rect.y1 - rect.y0) * pad) / hM)
  return makeCamera({
    lat,
    lng,
    heading: 0,
    scale,
    ax: (rect.x0 + rect.x1) / 2,
    ay: (rect.y0 + rect.y1) / 2,
  })
}
