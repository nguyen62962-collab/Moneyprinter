// Parse the many shapes of Google Maps links into a list of waypoints.
// Pure functions: unit-tested with Node (see test/).
//
// A waypoint is one of
//   { lat, lng, name? }   coordinates known
//   { name }              place name that still has to be geocoded
//   { current: true }     "Your location" (empty origin in Google Maps)

const MODE_BY_CODE = { 0: 'drive', 1: 'bike', 2: 'walk', 3: 'drive', 9: 'motorbike' }
const MODE_BY_WORD = {
  driving: 'drive',
  drive: 'drive',
  walking: 'walk',
  walk: 'walk',
  bicycling: 'bike',
  bicycle: 'bike',
  bike: 'bike',
  transit: 'drive',
  two_wheeler: 'motorbike',
  twowheeler: 'motorbike',
  motorbike: 'motorbike',
  motorcycle: 'motorbike',
}

const COORD_RE = /^\s*(-?\d{1,2}(?:\.\d+)?)\s*,\s*(-?\d{1,3}(?:\.\d+)?)\s*$/

export function isShortLink(url) {
  return /^(https?:\/\/)?(maps\.app\.goo\.gl|goo\.gl\/maps|g\.co\/kgs)\//i.test(url.trim())
}

function safeDecode(s) {
  try {
    return decodeURIComponent(s.replace(/\+/g, ' '))
  } catch (e) {
    return s.replace(/\+/g, ' ')
  }
}

export function parseCoord(text) {
  const m = COORD_RE.exec(text || '')
  if (!m) return null
  const lat = parseFloat(m[1])
  const lng = parseFloat(m[2])
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return null
  return { lat, lng }
}

function textToWaypoint(text) {
  const t = (text || '').trim()
  if (!t) return { current: true }
  const c = parseCoord(t)
  if (c) return c
  if (/^(my location|vị trí của bạn|vị trí hiện tại|your location)$/i.test(t)) return { current: true }
  return { name: t }
}

function getQuery(url) {
  const q = {}
  const i = url.indexOf('?')
  if (i < 0) return q
  const str = url.slice(i + 1).split('#')[0]
  for (const part of str.split('&')) {
    if (!part) continue
    const eq = part.indexOf('=')
    const k = eq < 0 ? part : part.slice(0, eq)
    const v = eq < 0 ? '' : part.slice(eq + 1)
    q[safeDecode(k)] = safeDecode(v)
  }
  return q
}

// Google's "data=" blob is a flattened protobuf: !<field><type><value>.
// Type "m" is a message whose value is the number of tokens nested in it.
export function parseDataBlob(data) {
  const tokens = data.split('!').filter(Boolean)
  let pos = 0
  function readNodes(count) {
    const nodes = []
    let consumed = 0
    while (consumed < count && pos < tokens.length) {
      const tok = tokens[pos++]
      consumed++
      const m = /^(\d+)([a-z])(.*)$/.exec(tok)
      if (!m) continue
      const node = { f: +m[1], t: m[2], v: m[3] }
      if (node.t === 'm') {
        const n = parseInt(node.v, 10) || 0
        const before = pos
        node.children = readNodes(n)
        consumed += pos - before
      }
      nodes.push(node)
    }
    return nodes
  }
  return readNodes(Infinity)
}

function child(node, f, t) {
  return (node.children || []).find((c) => c.f === f && c.t === t)
}

// Finds the directions message (data=...!4m..!4m..) and returns
// { waypoints: [{lat,lng}|null], mode }
function directionsFromData(data) {
  const tree = parseDataBlob(data)
  let found = null
  function walk(nodes) {
    for (const n of nodes) {
      if (found) return
      if (n.t === 'm' && n.children) {
        const hasWp = n.children.some((c) => c.f === 1 && c.t === 'm')
        const hasMode = n.children.some((c) => c.f === 3 && c.t === 'e')
        if (n.f === 4 && (hasWp || hasMode)) {
          found = n
          return
        }
        walk(n.children)
      }
    }
  }
  walk(tree)
  if (!found) return null
  const waypoints = []
  let mode = null
  for (const c of found.children) {
    if (c.f === 1 && c.t === 'm') {
      const coords = child(c, 2, 'm')
      const lng = coords && child(coords, 1, 'd')
      const lat = coords && child(coords, 2, 'd')
      waypoints.push(lat && lng ? { lat: parseFloat(lat.v), lng: parseFloat(lng.v) } : null)
    } else if (c.f === 3 && c.t === 'e') {
      mode = MODE_BY_CODE[c.v] || null
    }
  }
  return { waypoints, mode }
}

export function parseGoogleMapsUrl(input) {
  let url = (input || '').trim()
  // People often paste "Title https://maps.app.goo.gl/xxx" from the share sheet.
  const embedded = /(https?:\/\/[^\s]+)/.exec(url)
  if (embedded) url = embedded[1]

  // Plain coordinates, "lat,lng" or "lat,lng ; lat,lng ; ..."
  if (!/^https?:|^geo:/i.test(url)) {
    const parts = (input || '').split(/\s*(?:;|->|→|\n)\s*/).filter((p) => p.trim())
    if (!parts.length) return { error: 'empty' }
    const wps = parts.map(textToWaypoint)
    if (wps.length === 1) wps.unshift({ current: true })
    return { waypoints: wps, mode: null }
  }

  if (/^geo:/i.test(url)) {
    const c = parseCoord(url.slice(4).split(/[?;]/)[0])
    if (!c) return { error: 'unsupported' }
    return { waypoints: [{ current: true }, c], mode: null }
  }

  if (isShortLink(url)) return { error: 'short_link', url }

  const q = getQuery(url)
  const pathPart = url.replace(/^https?:\/\/[^/]+/, '').split('?')[0]

  // 1) URL API: /maps/dir/?api=1&origin=..&destination=..&waypoints=a|b&travelmode=..
  if (q.destination || q.daddr) {
    const wps = []
    wps.push(textToWaypoint(q.origin || q.saddr || ''))
    if (q.waypoints) q.waypoints.split('|').forEach((w) => wps.push(textToWaypoint(w)))
    const daddr = (q.destination || q.daddr).split(/\s+to:\s*/)
    daddr.forEach((d) => wps.push(textToWaypoint(d)))
    const mode = MODE_BY_WORD[(q.travelmode || '').toLowerCase()] || dirflgMode(q.dirflg)
    return { waypoints: wps, mode }
  }

  // 2) /maps/dir/A/B/C/@lat,lng,z/data=...
  const dirIdx = pathPart.indexOf('/dir/')
  if (dirIdx >= 0) {
    const rest = pathPart.slice(dirIdx + 5)
    const segs = []
    let data = ''
    for (const seg of rest.split('/')) {
      if (seg.startsWith('@')) continue
      if (seg.startsWith('data=')) {
        data = seg.slice(5)
        continue
      }
      if (seg.startsWith('am=') || seg.startsWith('entry=')) continue
      segs.push(safeDecode(seg))
    }
    // a trailing empty string comes from a trailing slash, drop it
    while (segs.length > 2 && segs[segs.length - 1] === '') segs.pop()
    const fromData = data ? directionsFromData(data) : null
    const n = Math.max(segs.length, fromData ? fromData.waypoints.length : 0)
    const wps = []
    for (let i = 0; i < n; i++) {
      const seg = segs[i] !== undefined ? segs[i] : ''
      const base = textToWaypoint(seg)
      const dc = fromData && fromData.waypoints[i]
      if (dc) wps.push({ lat: dc.lat, lng: dc.lng, name: base.name })
      else wps.push(base)
    }
    if (wps.length === 1) wps.unshift({ current: true })
    if (wps.length < 2) return { error: 'no_destination' }
    return { waypoints: wps, mode: (fromData && fromData.mode) || null }
  }

  // 3) A single place: /maps/place/Name/@..../data=...!3dLAT!4dLNG
  const pin = /!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/.exec(url)
  const placeIdx = pathPart.indexOf('/place/')
  const placeName = placeIdx >= 0 ? safeDecode(pathPart.slice(placeIdx + 7).split('/')[0]) : ''
  if (pin) {
    const dest = { lat: parseFloat(pin[1]), lng: parseFloat(pin[2]) }
    if (placeName && !parseCoord(placeName)) dest.name = placeName
    return { waypoints: [{ current: true }, dest], mode: null }
  }
  if (placeName) return { waypoints: [{ current: true }, textToWaypoint(placeName)], mode: null }

  // 4) ?q=lat,lng or ?q=name, ?ll=lat,lng
  if (q.q || q.query || q.ll) {
    return { waypoints: [{ current: true }, textToWaypoint(q.q || q.query || q.ll)], mode: null }
  }

  // 5) Only a viewport /@lat,lng,zoom: use its centre as the destination
  const at = /\/@(-?\d+\.\d+),(-?\d+\.\d+)/.exec(url)
  if (at) {
    return {
      waypoints: [{ current: true }, { lat: parseFloat(at[1]), lng: parseFloat(at[2]) }],
      mode: null,
    }
  }
  return { error: 'unsupported' }
}

function dirflgMode(flag) {
  if (flag === 'w') return 'walk'
  if (flag === 'b') return 'bike'
  if (flag === 'd') return 'drive'
  return null
}

// Short links redirect to the full URL. The phone's fetch may or may not follow
// the redirect, so look for a usable Maps URL anywhere in the response.
export function extractMapsUrl(res) {
  if (!res) return null
  const candidates = []
  if (res.url) candidates.push(res.url)
  const h = res.headers || {}
  const loc = h.location || h.Location
  if (loc) candidates.push(loc)
  let body = typeof res.body === 'string' ? res.body : ''
  if (body) {
    body = body
      .replace(/\\u0026/g, '&')
      .replace(/\\u003d/g, '=')
      .replace(/\\\//g, '/')
      .replace(/&amp;/g, '&')
    const re = /https?:\/\/(?:www\.)?google\.[a-z.]+\/maps\/(?:dir|place|search)\/[^"'\s<>\\]+/g
    let m
    while ((m = re.exec(body))) candidates.push(m[0])
    const re2 = /https?:\/\/maps\.google\.[a-z.]+\/maps\?[^"'\s<>\\]+/g
    while ((m = re2.exec(body))) candidates.push(m[0])
  }
  for (const c of candidates) {
    if (/google\.[a-z.]+\/maps/.test(c) && !isShortLink(c)) return c
  }
  return null
}
