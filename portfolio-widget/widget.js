// Danh mục chứng khoán: giá từ DNSE (Entrade), đề xuất theo quy tắc kỹ thuật đơn giản, chỉ để tham khảo.
// Danh mục (mã, khối lượng, giá vốn) đến từ data.json, cập nhật qua chat từ ảnh chụp màn hình.
const FROM = 1790000000;   // cố định: các phiên từ cuối tháng 9/2026
const API = s => "https://services.entrade.com.vn/chart-api/v2/ohlcs/stock?symbol=" + s + "&resolution=1D&from=" + FROM + "&to=4102444800";
const FULL = { maxWidth: "infinity", maxHeight: "infinity" };
const system = ({ ground = { light: "#FFFFFF", dark: "#1F1F1F" }, well = { light: "#F4F4F4", dark: "#2C2C2C" }, ink = { light: "#1A1A1A", dark: "#EFEFEF" }, gray = { light: "#1A1A1AB3", dark: "#EFEFEFB3" }, accent = ink, muted = { light: "#1A1A1A9E", dark: "#EFEFEF8C" } } = {}) => {
  const t = (s, font, weight, o = {}) => Text(String(s), { font, weight, color: ink, lineLimit: 1, ...o });
  return { ground, well, ink, gray, accent, muted, t, second: (s, font = 15, o = {}) => t(s, font, "regular", { color: gray, ...o }),
    round: (icon, label, action, args, o = {}) => Button({ action, args }, Icon(icon, { label, font: 17, color: gray, width: 32, height: 32, ...o })),
    root: { containerBackground: { linear: [ground, ground] }, tint: accent, color: ink, lineGap: 3, padding: 4, design: "rounded", ...FULL } }; };
const GROUND = "#0B0E13", INK = "#F2F4F7", DARK = "#0B0E13";
const UP = "#22D07D", DOWN = "#FF5468", REF = "#F7C531", TAKE = "#5BC8FF";
const { t, second, round, root, muted } = system({ ground: GROUND, well: "#1A1F28", ink: INK, gray: "#F2F4F7B3", muted: "#F2F4F78C", accent: UP });
const LEFT = { maxWidth: "infinity", frameAlign: "leading" };

const avg = a => a.reduce((s, v) => s + v, 0) / a.length;
const stats = j => {
  const c = j.c, n = c.length, k = Math.min(20, n), m = Math.min(14, n - 1);
  let tr = 0;
  for (let i = n - m; i < n; i++) tr += Math.max(j.h[i] - j.l[i], Math.abs(j.h[i] - c[i - 1]), Math.abs(j.l[i] - c[i - 1]));
  return { p: c[n - 1], prev: n > 1 ? c[n - 2] : c[n - 1], ma: avg(c.slice(-k)), hi: Math.max(...j.h.slice(-k)), lo: Math.min(...j.l.slice(-k)), atr: m > 0 ? tr / m : c[n - 1] * 0.03, spark: c.slice(-30) };
};
const tick = v => (v < 10 ? Math.round(v * 100) / 100 : Math.round(v * 10) / 10);
const num = v => v.toFixed(2);   // giá như trên bảng điện: 22.00
const lvl = v => (v < 10 ? v.toFixed(2) : v.toFixed(1));   // TP, CL theo bước 100 đ
const pct = x => (x > 0.0005 ? "+" : x < -0.0005 ? "-" : "") + Math.abs(x * 100).toFixed(1) + "%";
const tr = v => { const a = Math.abs(v) / 1e6, s = v > 0 ? "+" : v < 0 ? "-" : ""; return a >= 1000 ? (a / 1000).toFixed(2) + " tỷ" : a >= 100 ? a.toFixed(1) + " tr" : a.toFixed(2) + " tr"; };
const signed = v => (v > 0 ? "+" : v < 0 ? "-" : "") + tr(Math.abs(v));
const tone = x => (x > 0.0005 ? UP : x < -0.0005 ? DOWN : REF);

// Đề xuất: lãi >= 50% chốt lời 1 phần; dưới MA20 và lỗ >= 10% cắt lỗ; trên MA20, lãi/lỗ trong -10%...20% mua thêm; còn lại giữ.
// CL: đáy 20 phiên hoặc giá - 2 ATR (cái nào cao hơn). TP: lãi thì giá + 3 ATR, lỗ thì đỉnh 20 phiên (cắt lỗ: bán khi hồi về MA20).
const VERDICT = { cut: { w: "Cắt lỗ", c: DOWN, o: 0 }, take: { w: "Chốt lời", c: TAKE, o: 1 }, buy: { w: "Mua thêm", c: UP, o: 2 }, hold: { w: "Giữ", c: "#F2F4F7B3", o: 3 } };
const advise = (h, q) => {
  const pl = q.p / h.cost - 1;
  let cl = Math.max(q.lo, q.p - 2 * q.atr);
  if (cl >= q.p * 0.99) cl = q.p - 2 * q.atr;
  const k = pl >= 0.5 ? "take" : q.p < q.ma && pl <= -0.1 ? "cut" : q.p > q.ma && pl > -0.1 && pl < 0.2 ? "buy" : "hold";
  const tp = k === "cut" ? Math.max(q.ma, q.p + q.atr) : pl >= 0 ? q.p + 3 * q.atr : Math.max(q.hi, q.p + 2 * q.atr);
  return { k, ...VERDICT[k], tp: tick(tp), cl: tick(Math.max(cl, 0.01)) };
};
const rowsOf = ctx => (ctx.state.hold || []).filter(h => ctx.state.q?.[h.s]).map(h => {
  const q = ctx.state.q[h.s], mv = h.q * q.p * 1000, cv = h.q * h.cost * 1000;
  return { ...h, ...q, mv, cv, gain: mv - cv, pl: q.p / h.cost - 1, day: q.p / q.prev - 1, a: advise(h, q) };
}).sort((x, y) => x.a.o - y.a.o || y.mv - x.mv);
const totals = rows => { const mv = rows.reduce((s, r) => s + r.mv, 0), cv = rows.reduce((s, r) => s + r.cv, 0); return { mv, cv, gain: mv - cv, pl: cv > 0 ? mv / cv - 1 : 0 }; };

// Motif: ô mã trên bảng điện, tô màu theo biến động trong phiên.
const chip = (r, w = 44) => t(r.s, 13, "bold", { color: DARK, background: tone(r.day), cornerRadius: 8, width: w, height: 24 });
const col = (a, b, o = {}, ao = {}, bo = {}) => VStack({ align: o.align || "leading", spacing: 4, ...o }, t(a, 13, "semibold", ao), second(b, 13, bo));
const row = (r, rh) => HStack({ spacing: 8, height: rh, maxWidth: "infinity" },
  chip(r),
  col(num(r.p), pct(r.day), { width: 50 }, { monospacedDigit: true }, { color: tone(r.day), monospacedDigit: true }),
  col(pct(r.pl), signed(r.gain), { width: 54 }, { color: tone(r.pl), privacy: true, monospacedDigit: true }, { privacy: true, monospacedDigit: true }),
  col(r.a.w, r.q + " cp", LEFT, { color: r.a.c }, { privacy: true }),
  col("TP " + lvl(r.a.tp), "CL " + lvl(r.a.cl), { align: "trailing", width: 62 }, { monospacedDigit: true }, { monospacedDigit: true }));
const heads = () => HStack({ spacing: 8, height: 16, maxWidth: "infinity" }, [["Mã", 44], ["Giá", 50], ["Lãi", 54]].map(([s, w]) => Text(s, { font: 13, color: muted, width: w, frameAlign: "leading", lineLimit: 1 })),
  Text("Đề xuất", { font: 13, color: muted, lineLimit: 1, ...LEFT }), Text("TP / CL", { font: 13, color: muted, width: 62, frameAlign: "trailing", lineLimit: 1 }));
const hero = (s, w) => VStack({ align: "leading", spacing: 2, width: w, frameAlign: "leading" },
  second("Giá trị danh mục", 15),
  t(tr(s.mv), 34, "bold", { contentTransition: "numericText", accentable: true, privacy: true }),
  t("Lãi " + signed(s.gain) + " · " + pct(s.pl), 15, "semibold", { color: tone(s.pl), privacy: true, padding: { top: 4 } }));
const spark = (r, h) => {
  const lo = Math.min(...r.spark), hi = Math.max(...r.spark), near = r.cost >= lo * 0.9 && r.cost <= hi * 1.1;
  return VStack({ align: "leading", spacing: 4, maxWidth: "infinity" },
    HStack({ spacing: 6 }, t(r.s, 13, "semibold"), second(pct(r.spark[r.spark.length - 1] / r.spark[0] - 1), 13, { color: tone(r.spark[r.spark.length - 1] / r.spark[0] - 1) })),
    Chart({ type: "line", data: r.spark, color: tone(r.spark[r.spark.length - 1] / r.spark[0] - 1), lineWidth: 2.5, mark: { at: -1, dot: 6 }, goal: near ? r.cost : undefined, xAxis: false, yAxis: false, height: h, maxWidth: "infinity", label: "Giá 30 phiên" }));
};
const sparks = (rows, h) => VStack({ align: "leading", spacing: 8, maxWidth: "infinity" },
  t("30 phiên gần nhất", 15, "semibold"), second("Nét đứt: giá vốn", 13, { color: muted }),
  Grid({ hSpacing: 16, vSpacing: 12 }, [0, 2].map(i => GridRow(rows.slice(i, i + 2).map(r => spark(r, h))))));
const refresh = (side = "topTrailing") => round("arrow-clockwise", "Làm mới giá", "refresh", undefined, { frameAlign: side });

widget = {
  layout: 2,
  initialState: { hold: [], q: {}, at: 0 },
  refreshMinutes: 15,
  async load(ctx) {
    const d = storage.get("data", null), list = (d?.holdings || []).filter(h => /^[A-Z0-9]{3,10}$/.test(h?.s || "") && h.q > 0 && h.cost > 0);
    const got = await Promise.all(list.map(async h => {
      const r = await fetch(API(h.s));
      if (!r.ok) throw new Error("HTTP " + r.status + " for prices: " + (await r.text()).slice(0, 200));
      const j = await r.json();
      if (!j?.c?.length || !j.h?.length || !j.l?.length) throw new Error("no prices for " + h.s);
      return [h.s, stats(j)];
    }));
    ctx.state.hold = list.map(h => ({ s: h.s, q: h.q, cost: h.cost }));
    ctx.state.q = Object.fromEntries(got);
    ctx.state.at = ctx.now;
  },
  leftOut: { small: ["refresh"] },
  actions: { async refresh(ctx) { await widget.load(ctx); } },
  render(ctx) {
    const f = ctx.family, W = ctx.width, ch = ctx.height - 40, base = { ...root, align: "leading", spacing: 0 };
    const rows = rowsOf(ctx);
    if (!rows.length) return VStack({ ...base, align: "center", spacing: 12 }, Icon("chart-line", { font: 44, color: UP, label: "Cổ phiếu" }),
      t(!(ctx.state.hold || []).length && ctx.state.at ? "Chưa có danh mục" : ctx.loadError ? "Chưa có giá" : "Đang lấy giá", 17, "semibold", { lineLimit: 2, textAlign: "center" }));
    const s = totals(rows), old = ctx.state.at && ctx.now - ctx.state.at > 30 * 60000;
    const ago = old ? Text({ date: ctx.state.at, style: "relative", font: 13, color: muted, lineLimit: 1 }) : null;
    if (f === "small") return VStack({ ...base, padding: { horizontal: 4, bottom: 4 } }, List({ id: "small", spacing: 0 },
      Header({ height: 32 }, t("Danh mục", 15, "semibold", { minScale: 0.8, ...LEFT })),
      rows.map(r => VStack({ align: "leading", spacing: 4, height: ch - 28, maxWidth: "infinity" },
        HStack({ spacing: 8 }, chip(r), t(r.a.w, 15, "semibold", { color: r.a.c })),
        t("Lãi " + pct(r.pl), 20, "bold", { color: tone(r.pl), privacy: true, padding: { top: 4 } }),
        Spacer({ minLength: 0 }),
        HStack({ maxWidth: "infinity" }, t("TP " + lvl(r.a.tp), 13, "semibold"), Spacer({ minLength: 4 }), second("CL " + lvl(r.a.cl), 13))))));
    if (f === "medium") return ZStack({ ...base, align: "topTrailing", padding: { horizontal: 4, bottom: 4 } },
      List({ id: "medium", spacing: 0 },
        Header({ height: 32, padding: { trailing: 32 } }, t("Danh mục " + pct(s.pl), 15, "semibold", { minScale: 0.8, privacy: true, ...LEFT })),
        rows.map(r => row(r, (ctx.height - 68) / 2))),
      HStack({ height: 32 }, refresh("trailing")));
    const top = (btn = true) => HStack({ align: "top", spacing: 8, height: 88, maxWidth: "infinity" }, hero(s), Spacer({ minLength: 0 }), VStack({ align: "trailing", spacing: 4 }, btn ? refresh() : null, ago));
    const list = (h, id) => { const rh = Math.max(48, Math.min(56, (h - 22) / Math.min(rows.length, 6))); return VStack({ align: "leading", spacing: 6, maxWidth: "infinity", maxHeight: "infinity" }, heads(), List({ id, spacing: 0 }, rows.map(r => row(r, rh)))); };
    if (f === "large") return VStack(base, top(), Spacer({ minLength: 12, maxHeight: 12 }), list(ch - 100, "large"));
    if (f === "extraWide") { const cw = (W - 40 - 32) / 2;
      return HStack({ ...base, align: "top", spacing: 32 }, VStack({ align: "leading", spacing: 16, width: cw, maxHeight: "infinity" }, top(false), sparks(rows, (ch - 88 - 16 - 58 - 24) / 2 - 20)), VStack({ width: cw, spacing: 6, maxHeight: "infinity" }, HStack({ height: 32, maxWidth: "infinity" }, t("Đề xuất cho " + rows.length + " mã", 17, "semibold", LEFT), refresh("trailing")), list(ch - 38, "wide"))); }
    const lh = 22 + Math.min(rows.length, 4) * 50;
    return VStack(base, top(), Spacer({ minLength: 12, maxHeight: 12 }), VStack({ height: lh, maxWidth: "infinity" }, list(lh, "xl")), Spacer({ minLength: 16, maxHeight: 16 }),
      sparks(rows, (ch - 88 - 12 - lh - 16 - 58 - 12) / 2 - 20));
  },
  extraWide: ctx => widget.render(ctx),
  lockScreen: {
    circular: ctx => { const rows = rowsOf(ctx), s = totals(rows);
      return VStack({ spacing: 0 }, Text("Lãi", { font: 13, color: "secondary" }), Text(rows.length ? pct(s.pl) : "--", { font: 15, weight: "semibold", lineLimit: 1, minScale: 0.6, privacy: true })); },
    rectangular: ctx => { const rows = rowsOf(ctx), s = totals(rows), act = rows.find(r => r.a.k !== "hold");
      return VStack({ align: "leading", spacing: 0, maxWidth: "infinity", frameAlign: "leading" },
        Text("Danh mục " + (rows.length ? tr(s.mv) : ""), { font: 15, weight: "semibold", lineLimit: 1, minScale: 0.6, privacy: true }),
        Text(rows.length ? "Lãi " + signed(s.gain) + " · " + pct(s.pl) : "Đang lấy giá", { font: 15, lineLimit: 1, minScale: 0.6, privacy: true }),
        Text(act ? act.s + ": " + act.a.w : rows.length ? "Giữ cả danh mục" : "", { font: 15, color: "secondary", lineLimit: 1, minScale: 0.6 })); },
    inline: ctx => { const rows = rowsOf(ctx); return Text(rows.length ? "Danh mục " + pct(totals(rows).pl) : "Danh mục", { lineLimit: 1, privacy: true }); },
  },
};
