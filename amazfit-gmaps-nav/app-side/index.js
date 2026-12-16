// Runs inside the Zepp app on the phone. It reads the Google Maps link the
// user pasted in the app's settings, works out the route and sends it to
// the watch over Bluetooth.

import { MessageBuilder } from '../shared/message'
import { parseGoogleMapsUrl, isShortLink, extractMapsUrl } from '../lib/gmaps'
import {
  fromOsrm,
  fromGoogleRoutes,
  osrmUrl,
  googleRoutesRequest,
  routeBBox,
  overpassQuery,
  roadsFromOverpass,
} from '../lib/route'
import { decodePolyline, haversine, formatDistance, formatDuration } from '../lib/geo'

const messageBuilder = new MessageBuilder()
const store = () => settings.settingsStorage

const ROUTE_KEYS = ['link', 'mode', 'apiKey', 'roads', 'refresh']
const USER_AGENT = 'AmazfitNav/1.0 (Zepp OS mini app)'

let cache = null // { ver, origin: {lat,lng}|null, route }
let building = null

function get(key, def) {
  const v = store().getItem(key)
  return v === null || v === undefined || v === '' ? def : v
}

function setStatus(text) {
  store().setItem('status', text)
}

function routeVersion() {
  return String(get('ver', '0'))
}

async function http(opts) {
  const res = await fetch(Object.assign({ method: 'GET' }, opts))
  let body = res.body
  if (typeof body === 'string') {
    try {
      body = JSON.parse(body)
    } catch (e) {
      // keep the text
    }
  }
  return { status: res.status, body, raw: res, url: res.url, headers: res.headers }
}

async function resolveShortLink(url) {
  const res = await http({ url, headers: { 'User-Agent': 'Mozilla/5.0' } })
  const full = extractMapsUrl({
    url: res.url,
    headers: res.headers,
    body: typeof res.body === 'string' ? res.body : JSON.stringify(res.body || ''),
  })
  if (!full) {
    throw new Error(
      'Không mở được link rút gọn. Hãy mở link trong trình duyệt, rồi sao chép địa chỉ đầy đủ (google.com/maps/dir/...) và dán lại.'
    )
  }
  return full
}

async function geocode(name, near) {
  const key = get('apiKey', '')
  if (key) {
    const url =
      'https://maps.googleapis.com/maps/api/geocode/json?language=vi&address=' +
      encodeURIComponent(name) +
      '&key=' +
      encodeURIComponent(key)
    const res = await http({ url })
    const r = res.body && res.body.results && res.body.results[0]
    if (r) return { lat: r.geometry.location.lat, lng: r.geometry.location.lng, name }
  }
  let url =
    'https://nominatim.openstreetmap.org/search?format=json&limit=1&accept-language=vi&q=' +
    encodeURIComponent(name)
  if (near) {
    const d = 0.5
    url +=
      '&viewbox=' +
      [near.lng - d, near.lat + d, near.lng + d, near.lat - d].map((x) => x.toFixed(4)).join(',')
  }
  const res = await http({ url, headers: { 'User-Agent': USER_AGENT } })
  const r = Array.isArray(res.body) && res.body[0]
  if (!r) throw new Error('Không tìm thấy địa điểm: ' + name)
  return { lat: parseFloat(r.lat), lng: parseFloat(r.lon), name }
}

function pickMode(parsedMode) {
  const m = get('mode', 'auto')
  if (m !== 'auto') return m
  return parsedMode || 'drive'
}

async function computeRoute(points, mode, destName) {
  const key = get('apiKey', '')
  const wps = points.slice(1)
  let route = null
  let note = ''
  if (key) {
    try {
      const req = googleRoutesRequest(mode, points, key)
      const res = await http(req)
      if (res.status !== 200) {
        const msg = res.body && res.body.error && res.body.error.message
        throw new Error(msg || 'HTTP ' + res.status)
      }
      route = fromGoogleRoutes(res.body, { mode, dest: destName, wps })
    } catch (e) {
      note = 'Google lỗi (' + (e.message || e) + '), dùng OpenStreetMap. '
    }
  }
  if (!route) {
    const res = await http({ url: osrmUrl(mode, points), headers: { 'User-Agent': USER_AGENT } })
    route = fromOsrm(res.body, { mode, dest: destName, wps })
  }
  if (get('roads', '1') === '1') {
    try {
      const q = overpassQuery(routeBBox(decodePolyline(route.poly), 400))
      if (q) {
        const res = await http({
          url: 'https://overpass-api.de/api/interpreter?data=' + encodeURIComponent(q),
          headers: { 'User-Agent': USER_AGENT },
        })
        if (res.status === 200 && res.body && res.body.elements) route.roads = roadsFromOverpass(res.body)
      }
    } catch (e) {
      note += 'Không tải được đường xung quanh. '
    }
  }
  route.note = note
  return route
}

// Build the route from the link in settings. `pos` is the watch position, used
// when the link starts at "Your location".
async function routeFromLink(pos) {
  let link = get('link', '')
  if (!link) throw new Error('Chưa có link. Mở Zepp → ứng dụng Bản đồ → Cài đặt và dán link Google Maps.')
  let parsed = parseGoogleMapsUrl(link)
  if (parsed.error === 'short_link' || isShortLink(link)) {
    link = await resolveShortLink(parsed.url || link)
    parsed = parseGoogleMapsUrl(link)
  }
  if (parsed.error) throw new Error('Link không hợp lệ. Hãy dán link chỉ đường từ Google Maps.')

  const points = []
  let destName = ''
  for (const wp of parsed.waypoints) {
    if (wp.current) {
      if (!pos) return { needGps: true }
      points.push({ lat: pos.lat, lng: pos.lng })
    } else if (wp.lat !== undefined) {
      points.push(wp)
    } else {
      points.push(await geocode(wp.name, points[points.length - 1] || pos))
    }
    destName = wp.name || ''
  }
  if (!destName) {
    const d = points[points.length - 1]
    destName = d.lat.toFixed(5) + ', ' + d.lng.toFixed(5)
  }
  const usesCurrent = parsed.waypoints.some((w) => w.current)
  const route = await computeRoute(points, pickMode(parsed.mode), destName)
  return { route, origin: usesCurrent ? points[0] : null }
}

function summary(route) {
  const src = route.src === 'google' ? 'Google' : 'OpenStreetMap'
  return (
    '✓ ' +
    formatDistance(route.dist) +
    ' · ' +
    formatDuration(route.dur) +
    ' → ' +
    route.dest +
    ' (' +
    src +
    ')' +
    (route.note ? '\n' + route.note : '')
  )
}

async function buildAndCache(pos) {
  const ver = routeVersion()
  const r = await routeFromLink(pos)
  if (r.needGps) return r
  cache = { ver, origin: r.origin, route: r.route }
  r.route.ver = ver
  setStatus(summary(r.route) + '\nĐã sẵn sàng gửi lên đồng hồ.')
  return r
}

function cacheUsable(pos) {
  if (!cache || cache.ver !== routeVersion()) return false
  if (!cache.origin) return true
  return !!pos && haversine(pos.lat, pos.lng, cache.origin.lat, cache.origin.lng) < 300
}

async function handleGetRoute(params) {
  const pos = params.pos || null
  if (pos) store().setItem('lastPos', JSON.stringify(pos))

  // Off route: new route from where the watch is to the remaining waypoints.
  if (params.reroute && pos && params.wps && params.wps.length) {
    const points = [pos].concat(params.wps.map((w) => ({ lat: w[0], lng: w[1] })))
    const route = await computeRoute(points, params.mode || pickMode(null), params.dest || '')
    route.ver = params.ver || routeVersion()
    return { status: 'ok', route }
  }

  const ver = routeVersion()
  if (!get('link', '')) return { status: 'no_link' }
  if (!params.force && params.ver === ver) return { status: 'unchanged' }
  if (cacheUsable(pos)) return { status: 'ok', route: Object.assign({}, cache.route, { ver }) }

  if (!building) building = buildAndCache(pos).finally(() => (building = null))
  const r = await building
  if (r.needGps) return { status: 'need_gps' }
  return { status: 'ok', route: Object.assign({}, r.route, { ver }) }
}

function onSettingChanged(key) {
  if (ROUTE_KEYS.indexOf(key) < 0) return
  store().setItem('ver', String(Date.now()))
  cache = null
  if (!get('link', '')) {
    setStatus('Chưa có link.')
    return
  }
  setStatus('Đang tính tuyến đường…')
  let lastPos = null
  try {
    lastPos = JSON.parse(get('lastPos', 'null'))
  } catch (e) {
    lastPos = null
  }
  buildAndCache(lastPos)
    .then((r) => {
      if (r.needGps) {
        setStatus('Link hợp lệ. Mở ứng dụng trên đồng hồ để lấy vị trí GPS và tính tuyến từ chỗ bạn đứng.')
      }
      // Tell the watch, if the app is open on it.
      messageBuilder.call({ type: 'ROUTE_CHANGED', ver: routeVersion() })
    })
    .catch((e) => setStatus('✗ ' + (e.message || String(e))))
}

AppSideService({
  onInit() {
    messageBuilder.listen(() => {})

    settings.settingsStorage.addListener('change', ({ key }) => onSettingChanged(key))

    messageBuilder.on('request', (ctx) => {
      const payload = messageBuilder.buf2Json(ctx.request.payload)
      if (payload.method !== 'GET_ROUTE') return
      handleGetRoute(payload.params || {})
        .then((data) => ctx.response({ data }))
        .catch((e) => {
          const message = e && e.message ? e.message : String(e)
          setStatus('✗ ' + message)
          ctx.response({ data: { status: 'error', message } })
        })
    })
  },
  onRun() {},
  onDestroy() {},
})
