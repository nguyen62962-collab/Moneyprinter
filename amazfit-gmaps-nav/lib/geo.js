// Pure geometry helpers shared by the watch app and the phone side service.
// No Zepp OS APIs here, so this file is unit-tested with plain Node.

export const R_EARTH = 6371008.8
const RAD = Math.PI / 180

export function haversine(lat1, lng1, lat2, lng2) {
  const dLat = (lat2 - lat1) * RAD
  const dLng = (lng2 - lng1) * RAD
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1 * RAD) * Math.cos(lat2 * RAD) * Math.sin(dLng / 2) * Math.sin(dLng / 2)
  return 2 * R_EARTH * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
}

// Initial bearing in degrees, 0 = north, clockwise.
export function bearing(lat1, lng1, lat2, lng2) {
  const p1 = lat1 * RAD
  const p2 = lat2 * RAD
  const dl = (lng2 - lng1) * RAD
  const y = Math.sin(dl) * Math.cos(p2)
  const x = Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl)
  return (Math.atan2(y, x) / RAD + 360) % 360
}

// Local flat projection (metres) around a reference latitude. Good enough for
// the few kilometres a watch screen shows.
export function makeProjector(lat0, lng0) {
  const kx = Math.cos(lat0 * RAD) * R_EARTH * RAD
  const ky = R_EARTH * RAD
  return {
    toXY(lat, lng) {
      return [(lng - lng0) * kx, (lat - lat0) * ky]
    },
  }
}

// Google encoded polyline <-> [[lat, lng], ...]
export function decodePolyline(str, precision = 5) {
  const factor = Math.pow(10, precision)
  const out = []
  let index = 0
  let lat = 0
  let lng = 0
  while (index < str.length) {
    let result = 0
    let shift = 0
    let b
    do {
      b = str.charCodeAt(index++) - 63
      result |= (b & 0x1f) << shift
      shift += 5
    } while (b >= 0x20)
    lat += result & 1 ? ~(result >> 1) : result >> 1
    result = 0
    shift = 0
    do {
      b = str.charCodeAt(index++) - 63
      result |= (b & 0x1f) << shift
      shift += 5
    } while (b >= 0x20)
    lng += result & 1 ? ~(result >> 1) : result >> 1
    out.push([lat / factor, lng / factor])
  }
  return out
}

function encodeValue(v) {
  v = v < 0 ? ~(v << 1) : v << 1
  let s = ''
  while (v >= 0x20) {
    s += String.fromCharCode((0x20 | (v & 0x1f)) + 63)
    v >>= 5
  }
  return s + String.fromCharCode(v + 63)
}

export function encodePolyline(points, precision = 5) {
  const factor = Math.pow(10, precision)
  let pLat = 0
  let pLng = 0
  let s = ''
  for (const [lat, lng] of points) {
    const iLat = Math.round(lat * factor)
    const iLng = Math.round(lng * factor)
    s += encodeValue(iLat - pLat) + encodeValue(iLng - pLng)
    pLat = iLat
    pLng = iLng
  }
  return s
}

// Douglas-Peucker in metres. Returns the indices that are kept.
export function simplifyIndices(points, toleranceM) {
  const n = points.length
  if (n <= 2) return points.map((_, i) => i)
  const proj = makeProjector(points[0][0], points[0][1])
  const xy = points.map((p) => proj.toXY(p[0], p[1]))
  const keep = new Uint8Array(n)
  keep[0] = 1
  keep[n - 1] = 1
  const stack = [[0, n - 1]]
  const tol2 = toleranceM * toleranceM
  while (stack.length) {
    const [a, b] = stack.pop()
    let maxD = -1
    let idx = -1
    for (let i = a + 1; i < b; i++) {
      const d = segDist2(xy[i], xy[a], xy[b])
      if (d > maxD) {
        maxD = d
        idx = i
      }
    }
    if (idx >= 0 && maxD > tol2) {
      keep[idx] = 1
      stack.push([a, idx], [idx, b])
    }
  }
  const out = []
  for (let i = 0; i < n; i++) if (keep[i]) out.push(i)
  return out
}

export function simplify(points, toleranceM) {
  return simplifyIndices(points, toleranceM).map((i) => points[i])
}

function segDist2(p, a, b) {
  const dx = b[0] - a[0]
  const dy = b[1] - a[1]
  const len2 = dx * dx + dy * dy
  let t = len2 ? ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2 : 0
  t = t < 0 ? 0 : t > 1 ? 1 : t
  const x = a[0] + t * dx - p[0]
  const y = a[1] + t * dy - p[1]
  return x * x + y * y
}

export function formatDistance(m) {
  if (m == null || !isFinite(m)) return '--'
  if (m < 1000) {
    const r = m < 100 ? Math.round(m / 5) * 5 : Math.round(m / 10) * 10
    return r + ' m'
  }
  const km = m / 1000
  return (km < 10 ? km.toFixed(1) : String(Math.round(km))).replace('.', ',') + ' km'
}

export function formatDuration(sec) {
  if (sec == null || !isFinite(sec)) return '--'
  const min = Math.max(1, Math.round(sec / 60))
  if (min < 60) return min + ' phút'
  const h = Math.floor(min / 60)
  const m = min % 60
  return m ? h + ' giờ ' + m + ' phút' : h + ' giờ'
}

export function formatClock(date) {
  const h = date.getHours()
  const m = date.getMinutes()
  return h + ':' + (m < 10 ? '0' : '') + m
}
