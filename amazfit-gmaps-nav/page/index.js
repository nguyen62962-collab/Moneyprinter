// Navigation screen, styled after a phone navigation app:
//  green banner with the next turn on top, the map with the route in the
//  middle (heading up), ETA sheet at the bottom.

import { readFileSync, writeFileSync } from '../shared/fs'
import { prepareRoute, progress, routeBearing, alertThresholds } from '../lib/nav'
import { makeCamera, projectRuns, viewBox, boxesOverlap, overviewCamera } from '../lib/view'
import { formatDistance, formatDuration, formatClock, haversine, bearing } from '../lib/geo'

const ROUTE_FILE = 'route.json'

const C = {
  bg: 0x242f3e,
  roadMinor: 0x3a4655,
  roadMajor: 0x5d6b7c,
  routeOutline: 0x1558c7,
  route: 0x4f8ff7,
  passed: 0x8d96a0,
  banner: 0x137333,
  bannerOff: 0x5f6368,
  sheet: 0xffffff,
  eta: 0x188038,
  etaLate: 0xc5221f,
  info: 0x5f6368,
  white: 0xffffff,
  pill: 0x202124,
}

// pixels per metre; the last entry is the north-up overview of the whole route
const ZOOMS = [2.0, 1.0, 0.45, 0.2, 'overview']
const ZOOM_NAMES = ['150 m', '300 m', '700 m', '1,5 km', 'Toàn tuyến']

const { messageBuilder } = getApp()._options.globalData
const globalData = getApp()._options.globalData

const { width: W, height: H } = hmSetting.getDeviceInfo()
const BANNER_H = Math.round(H * 0.36)
const SHEET_Y = Math.round(H * 0.8)
const AX = Math.round(W / 2)
const AY = Math.round(H * 0.66)
const CLIP = { x0: -4, y0: -4, x1: W + 4, y1: H + 4 }
const MAP_RECT = { x0: 80, y0: BANNER_H + 60, x1: W - 80, y1: SHEET_Y - 16 }

function toDegrees(v) {
  if (v === null || v === undefined) return NaN
  if (typeof v === 'number') return v
  if (typeof v === 'string') return parseFloat(v)
  // Zepp OS 1.0 returns DMS: { degrees, minutes, seconds, direction }
  let d = (+v.degrees || 0) + (+v.minutes || 0) / 60 + (+v.seconds || 0) / 3600
  if (v.direction === 'S' || v.direction === 'W') d = -d
  return d
}

function smoothAngle(prev, next, k) {
  if (prev === null) return next
  let d = ((next - prev + 540) % 360) - 180
  return (prev + d * k + 360) % 360
}

Page({
  state: {
    nav: null,
    pos: null, // { lat, lng, t }
    heading: null,
    speed: 0,
    zoom: 1,
    lastRender: 0,
    renderedKey: '',
    alerted: {},
    offCount: 0,
    rerouting: false,
    lastReroute: 0,
    fetching: false,
    needGps: false,
    pillUntil: 0,
    showSteps: false,
    arrived: false,
  },

  onInit() {
    hmSetting.setBrightScreen(1800)
    hmApp.setScreenKeep && hmApp.setScreenKeep(true)

    this.geo = hmSensor.createSensor(hmSensor.id.GEOLOCATION)
    this.geo.start()
    try {
      this.compass = hmSensor.createSensor(hmSensor.id.COMPASS)
      this.compass.start()
    } catch (e) {
      this.compass = null
    }
    this.vibrate = hmSensor.createSensor(hmSensor.id.VIBRATE)

    this.onCall = ({ payload }) => {
      const msg = messageBuilder.buf2Json(payload)
      if (msg && msg.type === 'ROUTE_CHANGED') this.requestRoute(false)
    }
    messageBuilder.on('call', this.onCall)
  },

  build() {
    this.createWidgets()

    // Route kept from last time, so navigation works without the phone.
    const saved = globalData.nav ? globalData.nav.route : this.loadRoute()
    if (saved) this.setRoute(saved, false)
    else this.showNoRoute('Đang kết nối điện thoại…')

    this.render(true)
    this.requestRoute(false)
    this.timer = timer.createTimer(500, 1000, () => this.tick(), {})
  },

  onDestroy() {
    this.timer && timer.stopTimer(this.timer)
    this.geo && this.geo.stop()
    this.compass && this.compass.stop()
    this.vibrate && this.vibrate.stop()
    messageBuilder.off && messageBuilder.off('call', this.onCall)
    hmSetting.setBrightScreenCancel()
  },

  // ---------------------------------------------------------------- widgets
  createWidgets() {
    const w = (type, props) => hmUI.createWidget(type, props)
    const POLY = hmUI.widget.GRADKIENT_POLYLINE

    this.bgRect = w(hmUI.widget.FILL_RECT, { x: 0, y: 0, w: W, h: H, color: C.bg })
    this.bgRect.addEventListener(hmUI.event.CLICK_UP, () => this.cycleZoom())

    const line = (color, width) => w(POLY, { x: 0, y: 0, w: W, h: H, line_color: color, line_width: width })
    this.lnMinor = line(C.roadMinor, 5)
    this.lnMajor = line(C.roadMajor, 9)
    this.lnPassed = line(C.passed, 9)
    this.lnOutline = line(C.routeOutline, 17)
    this.lnRoute = line(C.route, 11)

    this.destPin = w(hmUI.widget.IMG, { x: -100, y: -100, src: 'dest_pin.png' })
    this.posImg = w(hmUI.widget.IMG, {
      x: AX - 32,
      y: AY - 32,
      w: 64,
      h: 64,
      pos_x: 0,
      pos_y: 0,
      center_x: 32,
      center_y: 32,
      angle: 0,
      src: 'pos_arrow.png',
    })

    // top banner
    this.banner = w(hmUI.widget.FILL_RECT, { x: 0, y: 0, w: W, h: BANNER_H, color: C.banner })
    this.manImg = w(hmUI.widget.IMG, { x: AX - 36, y: 14, src: 'man_S.png' })
    this.distText = w(hmUI.widget.TEXT, {
      x: 40,
      y: 84,
      w: W - 80,
      h: 40,
      color: C.white,
      text_size: 34,
      align_h: hmUI.align.CENTER_H,
      align_v: hmUI.align.CENTER_V,
      text_style: hmUI.text_style.NONE,
      text: '',
    })
    this.instrText = w(hmUI.widget.TEXT, {
      x: 26,
      y: 122,
      w: W - 52,
      h: BANNER_H - 124,
      color: C.white,
      text_size: 22,
      align_h: hmUI.align.CENTER_H,
      align_v: hmUI.align.TOP,
      text_style: hmUI.text_style.WRAP,
      text: '',
    })

    // bottom sheet
    this.sheet = w(hmUI.widget.FILL_RECT, { x: 0, y: SHEET_Y, w: W, h: H - SHEET_Y, color: C.sheet })
    this.etaText = w(hmUI.widget.TEXT, {
      x: 60,
      y: SHEET_Y + 4,
      w: W - 120,
      h: 38,
      color: C.eta,
      text_size: 30,
      align_h: hmUI.align.CENTER_H,
      align_v: hmUI.align.CENTER_V,
      text_style: hmUI.text_style.NONE,
      text: '',
    })
    this.infoText = w(hmUI.widget.TEXT, {
      x: 90,
      y: SHEET_Y + 42,
      w: W - 180,
      h: 30,
      color: C.info,
      text_size: 22,
      align_h: hmUI.align.CENTER_H,
      align_v: hmUI.align.CENTER_V,
      text_style: hmUI.text_style.NONE,
      text: '',
    })

    // status pill (GPS, syncing, rerouting, zoom)
    this.pillBg = w(hmUI.widget.FILL_RECT, {
      x: 70,
      y: BANNER_H + 10,
      w: W - 140,
      h: 40,
      radius: 20,
      color: C.pill,
    })
    this.pillText = w(hmUI.widget.TEXT, {
      x: 74,
      y: BANNER_H + 10,
      w: W - 148,
      h: 40,
      color: C.white,
      text_size: 20,
      align_h: hmUI.align.CENTER_H,
      align_v: hmUI.align.CENTER_V,
      text_style: hmUI.text_style.ELLIPSIS,
      text: '',
    })
    this.setPill('')

    // buttons
    const btn = (x, y, src, fn) => {
      const b = w(hmUI.widget.IMG, { x, y, src })
      b.addEventListener(hmUI.event.CLICK_UP, fn)
      return b
    }
    btn(14, BANNER_H + 60, 'btn_list.png', () => this.toggleSteps(true))
    btn(26, BANNER_H + 128, 'btn_sync.png', () => this.requestRoute(true))
    btn(W - 70, BANNER_H + 90, 'btn_zoom.png', () => this.cycleZoom())

    this.createStepsOverlay()
  },

  createStepsOverlay() {
    const w = (type, props) => hmUI.createWidget(type, props)
    this.ov = []
    const bg = w(hmUI.widget.FILL_RECT, { x: 0, y: 0, w: W, h: H, color: 0x000000 })
    bg.addEventListener(hmUI.event.CLICK_UP, () => this.toggleSteps(false))
    this.ov.push(bg)
    const title = w(hmUI.widget.TEXT, {
      x: 0,
      y: 22,
      w: W,
      h: 36,
      color: 0x8ab4f8,
      text_size: 24,
      align_h: hmUI.align.CENTER_H,
      align_v: hmUI.align.CENTER_V,
      text: 'Các bước tiếp theo',
    })
    this.ov.push(title)
    this.ovRows = []
    const ROW_H = 84
    for (let k = 0; k < 4; k++) {
      const y = 64 + k * ROW_H
      const left = Math.round(W * 0.2)
      const icon = w(hmUI.widget.IMG, { x: left, y: y + 6, src: 'man_S.png' })
      const dist = w(hmUI.widget.TEXT, {
        x: left + 80,
        y,
        w: W - left - 80 - 40,
        h: 30,
        color: 0xffffff,
        text_size: 24,
        text: '',
      })
      const txt = w(hmUI.widget.TEXT, {
        x: left + 80,
        y: y + 30,
        w: W - left - 80 - 40,
        h: ROW_H - 32,
        color: 0xbdc1c6,
        text_size: 19,
        text_style: hmUI.text_style.WRAP,
        text: '',
      })
      this.ovRows.push({ icon, dist, txt })
      this.ov.push(icon, dist, txt)
    }
    const hint = w(hmUI.widget.TEXT, {
      x: 0,
      y: H - 50,
      w: W,
      h: 30,
      color: 0x9aa0a6,
      text_size: 18,
      align_h: hmUI.align.CENTER_H,
      text: 'Chạm để quay lại bản đồ',
    })
    this.ov.push(hint)
    this.ov.forEach((x) => x.setProperty(hmUI.prop.VISIBLE, false))
  },

  toggleSteps(show) {
    const nav = this.state.nav
    if (show && !nav) return
    this.state.showSteps = show
    if (show) {
      const p = globalData.progress
      const start = p && p.nextIndex >= 0 ? p.nextIndex : 0
      this.ovRows.forEach((row, k) => {
        const s = nav.steps[start + k]
        const visible = !!s
        row.icon.setProperty(hmUI.prop.VISIBLE, visible)
        row.dist.setProperty(hmUI.prop.VISIBLE, visible)
        row.txt.setProperty(hmUI.prop.VISIBLE, visible)
        if (!s) return
        row.icon.setProperty(hmUI.prop.SRC, 'man_' + s.m + '.png')
        const at = nav.cum[Math.min(s.i, nav.cum.length - 1)]
        const from = p ? p.loc.along : 0
        row.dist.setProperty(hmUI.prop.TEXT, k === 0 || p ? formatDistance(Math.max(0, at - from)) : '')
        row.txt.setProperty(hmUI.prop.TEXT, s.t)
      })
      this.ov.slice(0, 2).forEach((x) => x.setProperty(hmUI.prop.VISIBLE, true))
      this.ov[this.ov.length - 1].setProperty(hmUI.prop.VISIBLE, true)
    } else {
      this.ov.forEach((x) => x.setProperty(hmUI.prop.VISIBLE, false))
    }
  },

  setPill(text, ms) {
    const show = !!text
    this.pillBg.setProperty(hmUI.prop.VISIBLE, show)
    this.pillText.setProperty(hmUI.prop.VISIBLE, show)
    if (show) this.pillText.setProperty(hmUI.prop.TEXT, text)
    this.state.pillUntil = ms ? Date.now() + ms : 0
  },

  // ------------------------------------------------------------- route data
  loadRoute() {
    try {
      const txt = readFileSync(ROUTE_FILE)
      return txt ? JSON.parse(txt) : null
    } catch (e) {
      return null
    }
  },

  setRoute(route, save) {
    const nav = prepareRoute(route)
    // where each remaining waypoint sits along the route, for rerouting
    nav.wpAlong = (route.wps || []).map((wp) => {
      let best = 0
      let bestD = Infinity
      for (let i = 0; i < nav.pts.length; i++) {
        const d = haversine(nav.pts[i][0], nav.pts[i][1], wp[0], wp[1])
        if (d < bestD) {
          bestD = d
          best = i
        }
      }
      return nav.cum[best]
    })
    this.state.nav = nav
    this.state.alerted = {}
    this.state.arrived = false
    this.state.offCount = 0
    globalData.nav = nav
    if (save) {
      try {
        writeFileSync(ROUTE_FILE, JSON.stringify(route))
      } catch (e) {
        // not fatal: the route still works until the app is closed
      }
    }
    if (route.mode === 'walk') this.state.zoom = 0
    this.state.renderedKey = ''
  },

  requestRoute(force) {
    if (this.state.fetching) return
    this.state.fetching = true
    if (force || !this.state.nav) this.setPill('Đang đồng bộ với điện thoại…')
    const pos = this.state.pos
    const nav = this.state.nav
    messageBuilder
      .request(
        {
          method: 'GET_ROUTE',
          params: {
            pos: pos ? { lat: pos.lat, lng: pos.lng } : null,
            ver: nav && !force ? nav.route.ver : null,
            force: !!force,
          },
        },
        { timeout: 90000 }
      )
      .then((res) => this.onRouteResponse(res, force))
      .catch(() => {
        if (!this.state.nav) this.showNoRoute('Không kết nối được điện thoại. Mở ứng dụng Zepp trên điện thoại rồi bấm ⟳.')
        else if (force) this.setPill('Không kết nối được điện thoại', 4000)
      })
      .finally(() => {
        this.state.fetching = false
      })
  },

  onRouteResponse(res, force) {
    res = res || {}
    this.state.needGps = false
    if (res.status === 'ok' && res.route) {
      this.setRoute(res.route, true)
      this.setPill('Đã nhận tuyến mới', 3000)
      this.render(true)
    } else if (res.status === 'unchanged') {
      this.setPill(force ? 'Tuyến đã là mới nhất' : '', force ? 3000 : 0)
    } else if (res.status === 'need_gps') {
      this.state.needGps = true
      this.setPill('Chờ GPS để tính tuyến từ vị trí của bạn…')
    } else if (res.status === 'no_link') {
      if (!this.state.nav)
        this.showNoRoute('Mở Zepp → Thiết bị → Ứng dụng → Bản đồ → Cài đặt, rồi dán link chỉ đường Google Maps.')
      else this.setPill('Chưa có link mới trong Zepp', 3000)
    } else {
      const msg = res.message || 'Lỗi không rõ'
      if (!this.state.nav) this.showNoRoute(msg)
      else this.setPill(msg, 5000)
    }
  },

  reroute(pos) {
    const st = this.state
    const nav = st.nav
    if (!nav || st.rerouting || Date.now() - st.lastReroute < 20000) return
    const p = globalData.progress
    const along = p ? p.loc.along : 0
    const wps = (nav.route.wps || []).filter((_, k) => nav.wpAlong[k] > along + 30)
    if (!wps.length) return
    st.rerouting = true
    st.lastReroute = Date.now()
    this.setPill('Đang tìm lại đường…')
    messageBuilder
      .request(
        {
          method: 'GET_ROUTE',
          params: {
            reroute: true,
            pos: { lat: pos.lat, lng: pos.lng },
            wps,
            mode: nav.route.mode,
            dest: nav.route.dest,
            ver: nav.route.ver,
          },
        },
        { timeout: 60000 }
      )
      .then((res) => {
        if (res && res.status === 'ok' && res.route) {
          this.setRoute(res.route, true)
          this.setPill('Đã tìm lại đường', 2500)
          this.render(true)
        } else {
          this.setPill('Không tìm lại được đường', 3000)
        }
      })
      .catch(() => this.setPill('Lệch tuyến · không có kết nối điện thoại', 4000))
      .finally(() => {
        st.rerouting = false
      })
  },

  showNoRoute(msg) {
    this.banner.setProperty(hmUI.prop.MORE, { color: C.bannerOff })
    this.manImg.setProperty(hmUI.prop.SRC, 'man_S.png')
    this.distText.setProperty(hmUI.prop.TEXT, 'Chưa có tuyến')
    this.instrText.setProperty(hmUI.prop.TEXT, '')
    this.etaText.setProperty(hmUI.prop.TEXT, '')
    this.infoText.setProperty(hmUI.prop.TEXT, '')
    this.setPill(msg)
  },

  // ------------------------------------------------------------------ input
  cycleZoom() {
    if (this.state.showSteps) return
    this.state.zoom = (this.state.zoom + 1) % ZOOMS.length
    this.setPill('Thu phóng: ' + ZOOM_NAMES[this.state.zoom], 1500)
    this.render(true)
  },

  readGps() {
    if (!this.geo || this.geo.getStatus() !== 'A') return null
    const lat = toDegrees(this.geo.getLatitude())
    const lng = toDegrees(this.geo.getLongitude())
    if (!isFinite(lat) || !isFinite(lng) || (lat === 0 && lng === 0)) return null
    return { lat, lng, t: Date.now() }
  },

  tick() {
    const st = this.state
    if (st.pillUntil && Date.now() > st.pillUntil) this.setPill('')

    const fix = this.readGps()
    if (fix) {
      const prev = st.pos
      if (prev) {
        const d = haversine(prev.lat, prev.lng, fix.lat, fix.lng)
        const dt = Math.max(0.5, (fix.t - prev.t) / 1000)
        st.speed = st.speed * 0.6 + (d / dt) * 0.4
      } else if (!st.nav || st.needGps) {
        this.setPill('Đã có GPS', 1500)
      }
      // course over ground, measured over at least 8 m to ignore GPS jitter
      const ref = st.courseRef
      if (!ref) st.courseRef = fix
      else if (haversine(ref.lat, ref.lng, fix.lat, fix.lng) > 8) {
        st.course = bearing(ref.lat, ref.lng, fix.lat, fix.lng)
        st.courseRef = fix
      }
      st.pos = fix
      if (st.needGps && !st.fetching) this.requestRoute(false)
    } else if (!st.pos && !st.pillUntil && !st.fetching) {
      this.setPill('Đang tìm tín hiệu GPS…')
    }

    // heading: GPS course when moving, compass when (almost) standing still
    let h = null
    if (st.speed > 1.8 && st.course !== undefined) h = st.course
    else if (this.compass && this.compass.getStatus && this.compass.getStatus()) {
      const a = this.compass.getDirectionAngle()
      if (isFinite(a)) h = a
    }
    if (h === null && st.course !== undefined) h = st.course
    if (h !== null) st.heading = smoothAngle(st.heading, h, 0.5)

    if (!st.nav || !st.pos) {
      this.render(false)
      return
    }

    const p = progress(st.nav, st.pos.lat, st.pos.lng)
    globalData.progress = p

    // turn alerts
    if (p.next && !st.arrived) {
      const [far, near] = alertThresholds(st.nav.route.mode)
      const key = p.nextIndex
      const a = st.alerted[key] || 0
      if (a < 1 && p.toNext <= far && p.toNext > near) {
        st.alerted[key] = 1
        this.buzz(24)
      } else if (a < 2 && p.toNext <= near) {
        st.alerted[key] = 2
        this.buzz(25)
      }
    }

    if (p.arrived && !st.arrived) {
      st.arrived = true
      this.buzz(25)
    }

    if (p.offRoute && !p.arrived) {
      st.offCount++
      if (st.offCount >= 4) this.reroute(st.pos)
    } else {
      st.offCount = 0
    }

    this.updatePanels(p)
    this.render(false)
  },

  buzz(scene) {
    try {
      this.vibrate.stop()
      this.vibrate.scene = scene
      this.vibrate.start()
    } catch (e) {
      // vibration is a nice-to-have
    }
  },

  updatePanels(p) {
    const st = this.state
    const nav = st.nav
    if (st.arrived) {
      this.banner.setProperty(hmUI.prop.MORE, { color: C.banner })
      this.manImg.setProperty(hmUI.prop.SRC, 'man_A.png')
      this.distText.setProperty(hmUI.prop.TEXT, 'Đã đến nơi')
      this.instrText.setProperty(hmUI.prop.TEXT, nav.route.dest || '')
      this.etaText.setProperty(hmUI.prop.TEXT, '0 phút')
      this.infoText.setProperty(hmUI.prop.TEXT, formatClock(new Date()))
      return
    }
    const next = p.next || { m: 'S', t: '' }
    this.banner.setProperty(hmUI.prop.MORE, { color: p.offRoute ? C.bannerOff : C.banner })
    this.manImg.setProperty(hmUI.prop.SRC, 'man_' + next.m + '.png')
    this.distText.setProperty(hmUI.prop.TEXT, formatDistance(p.toNext))
    this.instrText.setProperty(hmUI.prop.TEXT, p.offRoute ? 'Bạn đang đi lệch tuyến' : next.t)

    const arrive = new Date(Date.now() + p.eta * 1000)
    this.etaText.setProperty(hmUI.prop.TEXT, formatDuration(p.eta))
    this.infoText.setProperty(hmUI.prop.TEXT, formatDistance(p.remaining) + ' · ' + formatClock(arrive))
  },

  // ------------------------------------------------------------------- map
  render(force) {
    const st = this.state
    const nav = st.nav
    const now = Date.now()
    if (!force && now - st.lastRender < 900) return

    const overview = ZOOMS[st.zoom] === 'overview' || (!st.pos && nav)
    const heading = st.heading === null ? 0 : st.heading
    const key = overview
      ? 'ov' + st.zoom + (st.pos ? st.pos.lat.toFixed(5) + st.pos.lng.toFixed(5) : '') + Math.round(heading / 5)
      : [st.zoom, st.pos ? st.pos.lat.toFixed(5) : '', st.pos ? st.pos.lng.toFixed(5) : '', Math.round(heading / 3)].join('|')
    if (!force && key === st.renderedKey) return
    st.renderedKey = key
    st.lastRender = now

    const clear = () => [this.lnMinor, this.lnMajor, this.lnPassed, this.lnOutline, this.lnRoute].forEach((l) => l.clear())
    if (!nav) {
      clear()
      this.destPin.setProperty(hmUI.prop.MORE, { x: -100, y: -100 })
      this.posImg.setProperty(hmUI.prop.VISIBLE, !!st.pos)
      return
    }

    let cam
    if (overview) {
      cam = overviewCamera(nav.pts, MAP_RECT)
    } else {
      // heading-up; before we have a heading, follow the route direction
      const mapHeading = st.heading !== null ? st.heading : routeBearing(nav, nav.lastSeg)
      cam = makeCamera({ lat: st.pos.lat, lng: st.pos.lng, heading: mapHeading, scale: ZOOMS[st.zoom], ax: AX, ay: AY })
    }

    clear()

    // surrounding roads, skipping those far off screen
    const radius = Math.max(W, H) / cam.scale
    const vb = viewBox(cam.lat, cam.lng, radius)
    for (const [list, widget] of [
      [nav.roads.minor, this.lnMinor],
      [nav.roads.major, this.lnMajor],
    ]) {
      if (overview && widget === this.lnMinor && nav.roads.minor.length > 150) continue
      for (const road of list) {
        if (!boxesOverlap(road.box, vb)) continue
        for (const run of projectRuns(road.pts, cam, CLIP)) widget.addLine({ data: run, count: run.length })
      }
    }

    // route: grey behind us, blue ahead
    const p = globalData.progress
    const split = p && !overview ? p.loc.seg + 1 : 0
    if (split > 0) {
      for (const run of projectRuns(nav.pts, cam, CLIP, 0, split)) {
        this.lnPassed.addLine({ data: run, count: run.length })
      }
    }
    const aheadFrom = Math.max(0, split - 1)
    const ahead = projectRuns(nav.pts, cam, CLIP, aheadFrom, nav.pts.length - 1)
    if (split > 0 && ahead.length && p) {
      // start the blue line exactly at the matched position
      const a = nav.pts[p.loc.seg]
      const b = nav.pts[Math.min(p.loc.seg + 1, nav.pts.length - 1)]
      const s = cam.toScreen(a[0] + (b[0] - a[0]) * p.loc.t, a[1] + (b[1] - a[1]) * p.loc.t)
      ahead[0][0] = { x: Math.round(s[0]), y: Math.round(s[1]) }
    }
    for (const run of ahead) {
      this.lnOutline.addLine({ data: run, count: run.length })
      this.lnRoute.addLine({ data: run, count: run.length })
    }

    // destination pin
    const end = nav.pts[nav.pts.length - 1]
    const ds = cam.toScreen(end[0], end[1])
    const onScreen = ds[0] > -40 && ds[0] < W + 40 && ds[1] > -10 && ds[1] < H + 60
    this.destPin.setProperty(hmUI.prop.MORE, {
      x: onScreen ? Math.round(ds[0] - 20) : -100,
      y: onScreen ? Math.round(ds[1] - 52) : -100,
    })

    // position marker
    if (st.pos) {
      const ps = overview ? cam.toScreen(st.pos.lat, st.pos.lng) : [AX, AY]
      const angle = overview && st.heading !== null ? Math.round(st.heading) : 0
      const dot = st.heading === null && !overview
      this.posImg.setProperty(hmUI.prop.MORE, {
        x: Math.round(ps[0] - 32),
        y: Math.round(ps[1] - 32),
        w: 64,
        h: 64,
        pos_x: dot ? 14 : 0,
        pos_y: dot ? 14 : 0,
        center_x: 32,
        center_y: 32,
        angle,
        src: dot ? 'pos_dot.png' : 'pos_arrow.png',
      })
      this.posImg.setProperty(hmUI.prop.VISIBLE, true)
    } else {
      this.posImg.setProperty(hmUI.prop.VISIBLE, false)
    }
  },
})
