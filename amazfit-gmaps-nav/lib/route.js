// Turn routing-service responses into the compact route the watch uses.
//
// Route model (sent over Bluetooth, kept small):
// {
//   v: 1, src: 'google' | 'osrm', mode, dist (m), dur (s), dest (name),
//   poly: encoded polyline of the whole route,
//   steps: [{ i: point index, m: maneuver code, t: text, d: metres of the step }],
//   wps: [[lat, lng], ...] remaining waypoints after the origin (for rerouting),
//   roads: { major: [encoded...], minor: [encoded...] }   (optional)
// }
//
// Maneuver codes (each has an icon on the watch):
//   S straight, L left, R right, SL/SR slight, HL/HR sharp, U u-turn,
//   RB roundabout, A arrive

import { haversine, simplifyIndices, encodePolyline, decodePolyline } from './geo.js'

export const MAX_POINTS = 700

const SIDE = { left: 'trái', right: 'phải' }

export function modifierCode(mod) {
  switch (mod) {
    case 'left':
      return 'L'
    case 'right':
      return 'R'
    case 'slight left':
      return 'SL'
    case 'slight right':
      return 'SR'
    case 'sharp left':
      return 'HL'
    case 'sharp right':
      return 'HR'
    case 'uturn':
      return 'U'
    default:
      return 'S'
  }
}

function turnPhrase(mod) {
  switch (mod) {
    case 'left':
      return 'Rẽ trái'
    case 'right':
      return 'Rẽ phải'
    case 'slight left':
      return 'Chếch sang trái'
    case 'slight right':
      return 'Chếch sang phải'
    case 'sharp left':
      return 'Rẽ gắt sang trái'
    case 'sharp right':
      return 'Rẽ gắt sang phải'
    case 'uturn':
      return 'Quay đầu'
    default:
      return 'Đi thẳng'
  }
}

function sideOf(mod) {
  if (!mod) return ''
  if (mod.indexOf('left') >= 0) return SIDE.left
  if (mod.indexOf('right') >= 0) return SIDE.right
  return ''
}

// Vietnamese instruction for one OSRM step.
export function osrmInstruction(step) {
  const man = step.maneuver || {}
  const type = man.type
  const mod = man.modifier
  const name = step.name || step.ref || ''
  const onto = name ? ' vào ' + name : ''
  switch (type) {
    case 'depart':
      return { m: 'S', t: name ? 'Bắt đầu đi trên ' + name : 'Bắt đầu đi' }
    case 'arrive':
      return { m: 'A', t: 'Đến nơi' + (sideOf(mod) ? ', điểm đến ở bên ' + sideOf(mod) : '') }
    case 'roundabout':
    case 'rotary':
    case 'roundabout turn': {
      const exit = man.exit ? ', đi lối ra thứ ' + man.exit : ''
      return { m: 'RB', t: 'Vào vòng xuyến' + exit + onto }
    }
    case 'exit roundabout':
    case 'exit rotary':
      return { m: modifierCode(mod), t: 'Ra khỏi vòng xuyến' + onto }
    case 'merge':
      return { m: modifierCode(mod), t: 'Nhập làn' + onto }
    case 'on ramp':
      return { m: modifierCode(mod), t: 'Đi vào đường dẫn' + (sideOf(mod) ? ' bên ' + sideOf(mod) : '') + onto }
    case 'off ramp':
      return { m: modifierCode(mod), t: 'Đi theo lối ra' + (sideOf(mod) ? ' bên ' + sideOf(mod) : '') + onto }
    case 'fork':
      return { m: modifierCode(mod), t: 'Đi theo nhánh ' + (sideOf(mod) || 'giữa') + onto }
    case 'end of road':
      return { m: modifierCode(mod), t: 'Cuối đường, ' + turnPhrase(mod).toLowerCase() + onto }
    case 'new name':
      return { m: 'S', t: 'Tiếp tục' + onto }
    case 'continue':
      if (!mod || mod === 'straight') return { m: 'S', t: 'Tiếp tục đi thẳng' + onto }
      return { m: modifierCode(mod), t: turnPhrase(mod) + ' để tiếp tục' + onto }
    default:
      return { m: modifierCode(mod), t: turnPhrase(mod) + onto }
  }
}

const GOOGLE_MANEUVER = {
  TURN_LEFT: 'L',
  TURN_RIGHT: 'R',
  TURN_SLIGHT_LEFT: 'SL',
  TURN_SLIGHT_RIGHT: 'SR',
  TURN_SHARP_LEFT: 'HL',
  TURN_SHARP_RIGHT: 'HR',
  UTURN_LEFT: 'U',
  UTURN_RIGHT: 'U',
  RAMP_LEFT: 'SL',
  RAMP_RIGHT: 'SR',
  FORK_LEFT: 'SL',
  FORK_RIGHT: 'SR',
  ROUNDABOUT_LEFT: 'RB',
  ROUNDABOUT_RIGHT: 'RB',
  ROUNDABOUT_CLOCKWISE: 'RB',
  ROUNDABOUT_COUNTERCLOCKWISE: 'RB',
  STRAIGHT: 'S',
  MERGE: 'S',
  DEPART: 'S',
  NAME_CHANGE: 'S',
  FERRY: 'S',
  FERRY_TRAIN: 'S',
}

// Index of the route point closest to (lat, lng), searching forward from `from`.
function nearestIndex(points, lat, lng, from) {
  let best = from
  let bestD = Infinity
  for (let i = from; i < points.length; i++) {
    const d = haversine(points[i][0], points[i][1], lat, lng)
    if (d < bestD) {
      bestD = d
      best = i
    }
    // Stop once we are clearly moving away after a close match.
    if (bestD < 5 && d > 200) break
  }
  return best
}

// points: [[lat,lng]...]; rawSteps: [{lat,lng,m,t,d}]
function finish({ points, rawSteps, dist, dur, src, mode, dest, wps }) {
  let from = 0
  const stepIdx = rawSteps.map((s) => {
    const i = nearestIndex(points, s.lat, s.lng, from)
    from = i
    return i
  })
  // Simplify, but always keep the points where a step starts.
  let tol = 2
  let kept
  for (;;) {
    kept = simplifyIndices(points, tol)
    const set = new Set(kept)
    stepIdx.forEach((i) => set.add(i))
    kept = Array.from(set).sort((a, b) => a - b)
    if (kept.length <= MAX_POINTS || tol > 200) break
    tol *= 1.6
  }
  const remap = new Map()
  kept.forEach((orig, j) => remap.set(orig, j))
  const pts = kept.map((i) => points[i])
  const steps = rawSteps.map((s, k) => ({
    i: remap.get(stepIdx[k]),
    m: s.m,
    t: s.t,
    d: Math.round(s.d || 0),
  }))
  return {
    v: 1,
    src,
    mode,
    dist: Math.round(dist),
    dur: Math.round(dur),
    dest: dest || '',
    poly: encodePolyline(pts),
    steps,
    wps: (wps || []).map((w) => [+w.lat.toFixed(6), +w.lng.toFixed(6)]),
  }
}

export function fromOsrm(json, { mode, dest, wps } = {}) {
  if (!json || json.code !== 'Ok' || !json.routes || !json.routes.length) {
    throw new Error((json && (json.message || json.code)) || 'Không tìm được tuyến đường')
  }
  const r = json.routes[0]
  const points = decodePolyline(r.geometry, 5)
  const rawSteps = []
  for (const leg of r.legs || []) {
    const legSteps = leg.steps || []
    legSteps.forEach((st, k) => {
      const ins = osrmInstruction(st)
      // Intermediate "arrive"/"depart" pairs at waypoints are merged into one.
      if (ins.m === 'A' && leg !== r.legs[r.legs.length - 1]) ins.t = 'Đến điểm dừng'
      if (st.maneuver.type === 'depart' && rawSteps.length) return
      const [lng, lat] = st.maneuver.location
      rawSteps.push({ lat, lng, m: ins.m, t: ins.t, d: st.distance })
      void k
    })
  }
  return finish({ points, rawSteps, dist: r.distance, dur: r.duration, src: 'osrm', mode, dest, wps })
}

function parseSeconds(s) {
  if (typeof s === 'number') return s
  return parseFloat(String(s || '0').replace('s', '')) || 0
}

export function fromGoogleRoutes(json, { mode, dest, wps } = {}) {
  if (!json || !json.routes || !json.routes.length) {
    const msg = json && json.error && json.error.message
    throw new Error(msg || 'Google không trả về tuyến đường')
  }
  const r = json.routes[0]
  const points = decodePolyline(r.polyline.encodedPolyline, 5)
  const rawSteps = []
  const legs = r.legs || []
  legs.forEach((leg, li) => {
    ;(leg.steps || []).forEach((st, k) => {
      const nav = st.navigationInstruction || {}
      const loc = (st.startLocation && st.startLocation.latLng) || {}
      let m = GOOGLE_MANEUVER[nav.maneuver] || 'S'
      let t = (nav.instructions || '').replace(/\n/g, ' ')
      if (!t) t = m === 'S' ? 'Tiếp tục' : 'Rẽ'
      if (li > 0 && k === 0) {
        m = 'A'
        t = 'Đến điểm dừng. ' + t
      }
      rawSteps.push({ lat: loc.latitude, lng: loc.longitude, m, t, d: st.distanceMeters || 0 })
    })
  })
  const last = points[points.length - 1]
  rawSteps.push({ lat: last[0], lng: last[1], m: 'A', t: 'Đến nơi', d: 0 })
  return finish({
    points,
    rawSteps,
    dist: r.distanceMeters || 0,
    dur: parseSeconds(r.duration),
    src: 'google',
    mode,
    dest,
    wps,
  })
}

// ---- request builders -------------------------------------------------------

export function osrmUrl(mode, points) {
  const coords = points.map((p) => p.lng.toFixed(6) + ',' + p.lat.toFixed(6)).join(';')
  const q = '?overview=full&geometries=polyline&steps=true'
  if (mode === 'walk') return 'https://routing.openstreetmap.de/routed-foot/route/v1/foot/' + coords + q
  if (mode === 'bike') return 'https://routing.openstreetmap.de/routed-bike/route/v1/bike/' + coords + q
  // drive and motorbike
  return 'https://router.project-osrm.org/route/v1/driving/' + coords + q
}

const GOOGLE_MODE = { drive: 'DRIVE', motorbike: 'TWO_WHEELER', bike: 'BICYCLE', walk: 'WALK' }

export function googleRoutesRequest(mode, points, apiKey) {
  const ll = (p) => ({ location: { latLng: { latitude: p.lat, longitude: p.lng } } })
  const travelMode = GOOGLE_MODE[mode] || 'DRIVE'
  const body = {
    origin: ll(points[0]),
    destination: ll(points[points.length - 1]),
    travelMode,
    languageCode: 'vi',
    units: 'METRIC',
  }
  if (points.length > 2) body.intermediates = points.slice(1, -1).map(ll)
  if (travelMode === 'DRIVE' || travelMode === 'TWO_WHEELER') body.routingPreference = 'TRAFFIC_AWARE'
  return {
    url: 'https://routes.googleapis.com/directions/v2:computeRoutes',
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Goog-Api-Key': apiKey,
      'X-Goog-FieldMask':
        'routes.distanceMeters,routes.duration,routes.polyline.encodedPolyline,' +
        'routes.legs.steps.distanceMeters,routes.legs.steps.startLocation,' +
        'routes.legs.steps.navigationInstruction',
    },
    body: JSON.stringify(body),
  }
}

// ---- surrounding roads from OpenStreetMap (Overpass) ------------------------

const MAJOR = 'motorway|trunk|primary|secondary|motorway_link|trunk_link|primary_link|secondary_link'
const MINOR = 'tertiary|tertiary_link|residential|unclassified|living_street|pedestrian'

export function routeBBox(points, marginM) {
  let s = 90
  let n = -90
  let w = 180
  let e = -180
  for (const [lat, lng] of points) {
    if (lat < s) s = lat
    if (lat > n) n = lat
    if (lng < w) w = lng
    if (lng > e) e = lng
  }
  const dLat = marginM / 111320
  const dLng = marginM / (111320 * Math.cos(((s + n) / 2) * (Math.PI / 180)))
  return { s: s - dLat, w: w - dLng, n: n + dLat, e: e + dLng }
}

export function bboxAreaKm2(b) {
  const h = haversine(b.s, b.w, b.n, b.w) / 1000
  const w = haversine(b.s, b.w, b.s, b.e) / 1000
  return h * w
}

// Returns null when the area is too big to be worth downloading.
export function overpassQuery(b) {
  const area = bboxAreaKm2(b)
  if (area > 2500) return null
  const classes = area > 60 ? MAJOR : MAJOR + '|' + MINOR
  const box = [b.s, b.w, b.n, b.e].map((x) => x.toFixed(5)).join(',')
  return '[out:json][timeout:25];way["highway"~"^(' + classes + ')$"](' + box + ');out geom;'
}

export const MAX_ROAD_POINTS = 3500

export function roadsFromOverpass(json) {
  const major = []
  const minor = []
  let total = 0
  const ways = (json && json.elements) || []
  const majorRe = new RegExp('^(' + MAJOR + ')$')
  // major roads first so they survive the point budget
  ways.sort((a, b) => {
    const ma = majorRe.test((a.tags || {}).highway) ? 0 : 1
    const mb = majorRe.test((b.tags || {}).highway) ? 0 : 1
    return ma - mb
  })
  for (const way of ways) {
    if (!way.geometry || way.geometry.length < 2) continue
    const pts = way.geometry.map((g) => [g.lat, g.lon])
    const idx = simplifyIndices(pts, 6)
    if (total + idx.length > MAX_ROAD_POINTS) break
    total += idx.length
    const enc = encodePolyline(idx.map((i) => pts[i]))
    if (majorRe.test((way.tags || {}).highway)) major.push(enc)
    else minor.push(enc)
  }
  return { major, minor, n: total }
}
