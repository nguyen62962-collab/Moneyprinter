// Turn-by-turn state on the watch: where on the route am I, what is next.
// Pure logic (unit-tested in Node); the page feeds it GPS fixes.

import { decodePolyline, makeProjector, haversine } from './geo.js'

export const OFF_ROUTE_M = 50
export const ARRIVED_M = 25

export function prepareRoute(route) {
  const pts = decodePolyline(route.poly)
  const cum = new Array(pts.length)
  cum[0] = 0
  for (let i = 1; i < pts.length; i++) {
    cum[i] = cum[i - 1] + haversine(pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1])
  }
  const roads = { major: [], minor: [] }
  if (route.roads) {
    for (const key of ['major', 'minor']) {
      for (const enc of route.roads[key] || []) {
        const p = decodePolyline(enc)
        roads[key].push({ pts: p, box: boxOf(p) })
      }
    }
  }
  return {
    route,
    pts,
    cum,
    total: cum[cum.length - 1] || 0,
    steps: route.steps || [],
    roads,
    lastSeg: 0,
  }
}

function boxOf(pts) {
  let s = 90
  let n = -90
  let w = 180
  let e = -180
  for (const p of pts) {
    if (p[0] < s) s = p[0]
    if (p[0] > n) n = p[0]
    if (p[1] < w) w = p[1]
    if (p[1] > e) e = p[1]
  }
  return [s, w, n, e]
}

// Project (lat,lng) onto the route. Searches near the last match first so the
// position does not jump to another part of a route that loops back.
export function locate(nav, lat, lng) {
  const { pts, cum } = nav
  const proj = makeProjector(lat, lng)
  function scan(a, b) {
    let best = null
    for (let i = Math.max(0, a); i < Math.min(pts.length - 1, b); i++) {
      const A = proj.toXY(pts[i][0], pts[i][1])
      const B = proj.toXY(pts[i + 1][0], pts[i + 1][1])
      const dx = B[0] - A[0]
      const dy = B[1] - A[1]
      const len2 = dx * dx + dy * dy
      let t = len2 ? (-A[0] * dx - A[1] * dy) / len2 : 0
      t = t < 0 ? 0 : t > 1 ? 1 : t
      const x = A[0] + t * dx
      const y = A[1] + t * dy
      const d = Math.sqrt(x * x + y * y)
      if (!best || d < best.d) {
        best = { seg: i, t, d, along: cum[i] + t * (cum[i + 1] - cum[i]) }
      }
    }
    return best
  }
  let best = scan(nav.lastSeg - 5, nav.lastSeg + 60)
  if (!best || best.d > 40) {
    const all = scan(0, pts.length)
    if (all && (!best || all.d < best.d)) best = all
  }
  if (!best) best = { seg: 0, t: 0, d: Infinity, along: 0 }
  nav.lastSeg = best.seg
  return best
}

// Everything the screen needs for one GPS fix.
export function progress(nav, lat, lng) {
  const loc = locate(nav, lat, lng)
  const remaining = Math.max(0, nav.total - loc.along)
  const steps = nav.steps
  let next = null
  let nextIndex = -1
  for (let k = 0; k < steps.length; k++) {
    const s = steps[k]
    const at = nav.cum[Math.min(s.i, nav.cum.length - 1)]
    if (at > loc.along + 3 && s.m !== undefined) {
      if (k === 0 && steps.length > 1 && at < 15) continue
      next = s
      nextIndex = k
      break
    }
  }
  if (!next && steps.length) {
    nextIndex = steps.length - 1
    next = steps[nextIndex]
  }
  const toNext = next ? Math.max(0, nav.cum[Math.min(next.i, nav.cum.length - 1)] - loc.along) : remaining
  const r = nav.route
  const eta = r.dist > 0 ? (r.dur * remaining) / r.dist : 0
  return {
    loc,
    offRoute: loc.d > OFF_ROUTE_M,
    remaining,
    eta,
    next,
    nextIndex,
    toNext,
    arrived: remaining < ARRIVED_M && loc.d < OFF_ROUTE_M,
  }
}

// Direction of travel along the route at the matched point (degrees).
export function routeBearing(nav, seg) {
  const { pts } = nav
  const i = Math.min(Math.max(seg, 0), pts.length - 2)
  if (i < 0) return 0
  const a = pts[i]
  const b = pts[i + 1]
  const y = Math.sin(((b[1] - a[1]) * Math.PI) / 180) * Math.cos((b[0] * Math.PI) / 180)
  const x =
    Math.cos((a[0] * Math.PI) / 180) * Math.sin((b[0] * Math.PI) / 180) -
    Math.sin((a[0] * Math.PI) / 180) * Math.cos((b[0] * Math.PI) / 180) * Math.cos(((b[1] - a[1]) * Math.PI) / 180)
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360
}

// Turn alerts: vibrate when crossing these distances before a maneuver.
export function alertThresholds(mode) {
  if (mode === 'walk') return [60, 15]
  if (mode === 'bike') return [150, 30]
  return [400, 60]
}
