import test from 'node:test'
import assert from 'node:assert/strict'
import { parseGoogleMapsUrl, parseDataBlob, extractMapsUrl } from '../lib/gmaps.js'
import { decodePolyline, encodePolyline, haversine, formatDistance, formatDuration, simplify } from '../lib/geo.js'
import { fromOsrm, fromGoogleRoutes, osrmUrl, overpassQuery, routeBBox, roadsFromOverpass, osrmInstruction } from '../lib/route.js'
import { prepareRoute, progress } from '../lib/nav.js'
import { clipSegment, projectRuns, makeCamera } from '../lib/view.js'

test('polyline round trip (Google sample)', () => {
  const pts = decodePolyline('_p~iF~ps|U_ulLnnqC_mqNvxq`@')
  assert.deepEqual(pts, [[38.5, -120.2], [40.7, -120.95], [43.252, -126.453]])
  assert.equal(encodePolyline(pts), '_p~iF~ps|U_ulLnnqC_mqNvxq`@')
})

test('dir link with coordinates', () => {
  const r = parseGoogleMapsUrl('https://www.google.com/maps/dir/21.0285,105.8542/21.0368,105.8346/@21.03,105.84,15z/data=!3m1!4b1!4m2!4m1!3e2')
  assert.deepEqual(r.waypoints, [{ lat: 21.0285, lng: 105.8542 }, { lat: 21.0368, lng: 105.8346 }])
  assert.equal(r.mode, 'walk')
})

test('dir link with names and data coordinates', () => {
  const url =
    'https://www.google.com/maps/dir/H%E1%BB%93+Ho%C3%A0n+Ki%E1%BA%BFm,+H%C3%A0+N%E1%BB%99i/L%C4%83ng+B%C3%A1c/@21.03,105.84,15z/' +
    'data=!3m1!4b1!4m14!4m13!1m5!1m1!1s0x3135ab:0x1!2m2!1d105.8522!2d21.0287!1m5!1m1!1s0x3135ab:0x2!2m2!1d105.8346!2d21.0368!3e0?entry=ttu'
  const r = parseGoogleMapsUrl(url)
  assert.equal(r.waypoints.length, 2)
  assert.equal(r.waypoints[0].name, 'Hồ Hoàn Kiếm, Hà Nội')
  assert.equal(r.waypoints[0].lat, 21.0287)
  assert.equal(r.waypoints[1].lng, 105.8346)
  assert.equal(r.waypoints[1].name, 'Lăng Bác')
  assert.equal(r.mode, 'drive')
})

test('dir link from "your location"', () => {
  const r = parseGoogleMapsUrl(
    'https://www.google.com/maps/dir//L%C4%83ng+B%C3%A1c/@21.03,105.83,14z/data=!4m8!4m7!1m0!1m5!1m1!1s0x1:0x2!2m2!1d105.83!2d21.03'
  )
  assert.deepEqual(r.waypoints[0], { current: true })
  assert.equal(r.waypoints[1].lat, 21.03)
})

test('url api link and plain coordinates', () => {
  const r = parseGoogleMapsUrl('https://www.google.com/maps/dir/?api=1&destination=10.77,106.70&travelmode=bicycling&waypoints=10.78,106.69')
  assert.equal(r.waypoints.length, 3)
  assert.ok(r.waypoints[0].current)
  assert.equal(r.mode, 'bike')
  const c = parseGoogleMapsUrl('21.0285, 105.8542 ; 21.03,105.85')
  assert.deepEqual(c.waypoints, [{ lat: 21.0285, lng: 105.8542 }, { lat: 21.03, lng: 105.85 }])
  const one = parseGoogleMapsUrl('21.03,105.85')
  assert.ok(one.waypoints[0].current)
})

test('place link and share text with short link', () => {
  const r = parseGoogleMapsUrl('https://www.google.com/maps/place/Ch%E1%BB%A3+B%E1%BA%BFn+Th%C3%A0nh/@10.77,106.69,17z/data=!3m1!4b1!4m6!3m5!1s0x1:0x2!8m2!3d10.7725!4d106.6980!16s')
  assert.equal(r.waypoints[1].lat, 10.7725)
  assert.equal(r.waypoints[1].name, 'Chợ Bến Thành')
  const s = parseGoogleMapsUrl('Chợ Bến Thành https://maps.app.goo.gl/AbCdEf123')
  assert.equal(s.error, 'short_link')
  assert.equal(s.url, 'https://maps.app.goo.gl/AbCdEf123')
})

test('extract full url from short-link response', () => {
  const body = '<html><a href="https://www.google.com/maps/dir/21.0,105.8/21.1,105.9/@21,105,12z/data=!4m2!4m1!3e0?g_st=ic">x</a>'
  assert.match(extractMapsUrl({ body }), /maps\/dir\/21\.0,105\.8/)
  assert.equal(extractMapsUrl({ url: 'https://www.google.com/maps/dir/a/b' }), 'https://www.google.com/maps/dir/a/b')
})

test('data blob parser nests messages', () => {
  const t = parseDataBlob('!4m5!4m4!1m0!1m1!1sx!3e1')
  assert.equal(t[0].children[0].children.length, 3)
})

// a 3-point L-shaped OSRM response: go north 1.1 km then east
const A = [21.0, 105.8]
const B = [21.01, 105.8]
const Cc = [21.01, 105.81]
const osrmJson = {
  code: 'Ok',
  routes: [
    {
      distance: 2150,
      duration: 300,
      geometry: encodePolyline([A, [21.005, 105.8], B, [21.01, 105.805], Cc]),
      legs: [
        {
          steps: [
            { name: 'Phố Huế', distance: 1100, maneuver: { type: 'depart', location: [A[1], A[0]] } },
            { name: 'Tràng Tiền', distance: 1050, maneuver: { type: 'turn', modifier: 'right', location: [B[1], B[0]] } },
            { name: '', distance: 0, maneuver: { type: 'arrive', location: [Cc[1], Cc[0]] } },
          ],
        },
      ],
    },
  ],
}

test('osrm -> route model and navigation progress', () => {
  const route = fromOsrm(osrmJson, { mode: 'drive', dest: 'Nhà hát', wps: [{ lat: Cc[0], lng: Cc[1] }] })
  assert.equal(route.steps.length, 3)
  assert.equal(route.steps[1].t, 'Rẽ phải vào Tràng Tiền')
  assert.equal(route.steps[1].m, 'R')
  assert.equal(route.steps[2].m, 'A')
  const nav = prepareRoute(route)
  const pts = nav.pts
  assert.deepEqual(pts[route.steps[1].i], B)

  // halfway up the first leg, 10 m off the line
  const p = progress(nav, 21.005, 105.8001)
  assert.equal(p.offRoute, false)
  assert.equal(p.next.m, 'R')
  assert.ok(Math.abs(p.toNext - 556) < 10, 'toNext ' + p.toNext)
  assert.ok(p.remaining > 1550 && p.remaining < 1700)
  assert.ok(p.eta > 200 && p.eta < 260)

  const far = progress(nav, 21.005, 105.803)
  assert.equal(far.offRoute, true)

  const done = progress(nav, Cc[0], Cc[1] - 0.0001)
  assert.equal(done.arrived, true)
})

test('google routes -> route model', () => {
  const json = {
    routes: [
      {
        distanceMeters: 2150,
        duration: '320s',
        polyline: { encodedPolyline: encodePolyline([A, B, Cc]) },
        legs: [
          {
            steps: [
              { distanceMeters: 1100, startLocation: { latLng: { latitude: A[0], longitude: A[1] } }, navigationInstruction: { maneuver: 'DEPART', instructions: 'Đi về hướng Bắc' } },
              { distanceMeters: 1050, startLocation: { latLng: { latitude: B[0], longitude: B[1] } }, navigationInstruction: { maneuver: 'TURN_RIGHT', instructions: 'Rẽ phải vào\nTràng Tiền' } },
            ],
          },
        ],
      },
    ],
  }
  const r = fromGoogleRoutes(json, { mode: 'motorbike', dest: 'X' })
  assert.equal(r.dur, 320)
  assert.deepEqual(r.steps.map((s) => s.m), ['S', 'R', 'A'])
  assert.equal(r.steps[1].t, 'Rẽ phải vào Tràng Tiền')
  assert.equal(r.src, 'google')
})

test('instructions and request urls', () => {
  assert.equal(osrmInstruction({ name: 'X', maneuver: { type: 'roundabout', exit: 2 } }).t, 'Vào vòng xuyến, đi lối ra thứ 2 vào X')
  assert.match(osrmUrl('walk', [{ lat: 1, lng: 2 }, { lat: 3, lng: 4 }]), /routed-foot.*2\.000000,1\.000000;4\.000000,3\.000000/)
  const q = overpassQuery(routeBBox([A, Cc], 400))
  assert.match(q, /residential/)
  assert.equal(overpassQuery({ s: 10, w: 105, n: 11, e: 106 }), null)
  const roads = roadsFromOverpass({
    elements: [
      { tags: { highway: 'residential' }, geometry: [{ lat: 21, lon: 105.8 }, { lat: 21.001, lon: 105.8 }] },
      { tags: { highway: 'primary' }, geometry: [{ lat: 21, lon: 105.8 }, { lat: 21, lon: 105.801 }] },
    ],
  })
  assert.equal(roads.major.length, 1)
  assert.equal(roads.minor.length, 1)
})

test('format helpers', () => {
  assert.equal(formatDistance(247), '250 m')
  assert.equal(formatDistance(43), '45 m')
  assert.equal(formatDistance(3420), '3,4 km')
  assert.equal(formatDuration(725), '12 phút')
  assert.equal(formatDuration(5400), '1 giờ 30 phút')
  assert.ok(Math.abs(haversine(21, 105.8, 21.01, 105.8) - 1112) < 2)
  assert.equal(simplify([[0, 0], [0, 0.00001], [0, 0.001]], 5).length, 2)
})

test('clipping and heading-up projection', () => {
  const rect = { x0: 0, y0: 0, x1: 100, y1: 100 }
  assert.deepEqual(clipSegment(-50, 50, 150, 50, rect), [0, 50, 100, 50])
  assert.equal(clipSegment(-50, -50, -10, -10, rect), null)
  // heading east: a point 100 m east must be straight up from the anchor
  const cam = makeCamera({ lat: 21, lng: 105.8, heading: 90, scale: 1, ax: 200, ay: 300 })
  const [x, y] = cam.toScreen(21, 105.8 + 100 / (111195 * Math.cos((21 * Math.PI) / 180)))
  assert.ok(Math.abs(x - 200) < 1 && Math.abs(y - 200) < 1, x + ',' + y)
  const runs = projectRuns([[21, 105.79], [21, 105.81]], makeCamera({ lat: 21, lng: 105.8, heading: 0, scale: 0.1, ax: 50, ay: 50 }), rect)
  assert.equal(runs.length, 1)
  assert.deepEqual(runs[0], [{ x: 0, y: 50 }, { x: 100, y: 50 }])
})
