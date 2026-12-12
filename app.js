/* 聚点 · 主逻辑 */
(function () {
  const D = window.JD_DATA;
  const $ = (s) => document.querySelector(s);
  const COLORS = ["#1f6fff", "#ff8a3d", "#18a058", "#a855f7", "#e5484d", "#00a2b8", "#c08400", "#ec4899"];
  const NAMES = ["我", "小林", "阿杰", "Momo", "大熊", "小雨", "阿凯", "豆豆"];
  const HOMES = ["宝安中心", "南方科技大学", "福田CBD", "龙华红山", "科技园", "华强北", "坂田", "前海"];
  const MODES = { transit: "地铁/公交", drive: "开车", bike: "骑行" };
  const DAYS = ["今天", "明天", "周一", "周二", "周三", "周四", "周五", "周六", "周日"];

  const state = {
    req: { people: 5, cat: "火锅", budget: 100, mode: "transit", hour: 19, day: "周六" },
    members: [],
    active: 0,
    results: null,
    sel: 0,
    live: false,
    cfg: JSON.parse(localStorage.getItem("jd_cfg") || "{}")
  };

  // ---------- 工具 ----------
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const placeBy = (n) => D.PLACES.find((p) => p.name === n);
  function toast(t) { const el = $("#toast"); el.textContent = t; el.classList.add("on"); clearTimeout(toast._t); toast._t = setTimeout(() => el.classList.remove("on"), 2200); }
  function km(a, b) {
    const R = 6371, r = Math.PI / 180;
    const dLat = (b.lat - a.lat) * r, dLng = (b.lng - a.lng) * r;
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(h));
  }
  // 示例模式：按距离和出行方式估算通勤时间（分钟）
  function estMinutes(a, b, mode, hour) {
    const d = km(a, b);
    if (mode === "drive") { const peak = [8, 9, 18, 19].includes(hour) ? 1.35 : 1; return Math.round(d * 1.4 / 26 * 60 * peak + 8); }
    if (mode === "bike") return Math.round(d * 1.25 / 13 * 60 + 2);
    if (d < 1.2) return Math.round(d / 4.5 * 60 + 2);
    return Math.round(d * 1.3 / 30 * 60 + 12);
  }
  function crowdAt(v, hour, day) {
    const curve = D.CATEGORIES[v.cat] ? D.CATEGORIES[v.cat].curve : D.CATEGORIES["火锅"].curve;
    const wk = ["周六", "周日"].includes(day) ? 1.12 : 1;
    return clamp((v.pop ?? 0.7) * curve[hour] * wk, 0, 1);
  }
  const queueMin = (c) => (c > 0.65 ? Math.round((c - 0.65) * 90) : 0);
  const crowdLabel = (c) => (c > 0.75 ? "拥挤" : c > 0.5 ? "较忙" : "宽松");
  function stats(times) {
    const max = Math.max(...times), min = Math.min(...times);
    const avg = times.reduce((s, x) => s + x, 0) / times.length;
    const std = Math.sqrt(times.reduce((s, x) => s + (x - avg) ** 2, 0) / times.length);
    const fair = clamp(Math.round(100 - (std / avg) * 130), 0, 100);
    return { max, min, avg, std, fair, sum: times.reduce((s, x) => s + x, 0) };
  }

  // ---------- 1. 一句话需求解析 ----------
  const CN = { 两: 2, 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10 };
  function parseNL(t) {
    const r = { ...state.req };
    let m = t.match(/(\d+|[两一二三四五六七八九十])\s*个?人/);
    if (m) r.people = clamp(isNaN(+m[1]) ? CN[m[1]] : +m[1], 2, 8);
    for (const [cat, c] of Object.entries(D.CATEGORIES)) if (c.kw.some((k) => t.includes(k))) { r.cat = cat; break; }
    m = t.match(/人均\s*(\d+)/) || t.match(/(\d+)\s*(块|元)/);
    if (m) r.budget = +m[1];
    if (/开车|自驾|打车/.test(t)) r.mode = "drive"; else if (/骑/.test(t)) r.mode = "bike"; else if (/地铁|公交/.test(t)) r.mode = "transit";
    m = t.match(/(\d{1,2})\s*[点:：]/);
    if (m) { let h = +m[1]; if (/下午|晚上|晚|傍晚/.test(t) && h < 12) h += 12; r.hour = clamp(h, 0, 23); }
    else if (/早茶|早上|上午/.test(t)) r.hour = 10; else if (/中午|午饭/.test(t)) r.hour = 12; else if (/下午/.test(t)) r.hour = 15; else if (/晚上|晚饭|夜宵/.test(t)) r.hour = /夜宵/.test(t) ? 22 : 19;
    m = t.match(/周[一二三四五六日天]|今天|明天|周末/);
    if (m) r.day = m[0] === "周天" ? "周日" : m[0] === "周末" ? "周六" : m[0];
    return r;
  }
  function renderChips() {
    const r = state.req;
    const opt = (arr, v) => arr.map((x) => `<option ${x == v ? "selected" : ""} value="${x}">${x}</option>`).join("");
    $("#chips").innerHTML = `
      <div class="chip"><label>人数</label><select data-k="people">${opt([2,3,4,5,6,7,8], r.people)}</select></div>
      <div class="chip"><label>品类</label><select data-k="cat">${opt(Object.keys(D.CATEGORIES), r.cat)}</select></div>
      <div class="chip"><label>人均</label><input data-k="budget" type="number" value="${r.budget}" style="width:56px"></div>
      <div class="chip"><label>出行</label><select data-k="mode">${Object.entries(MODES).map(([k, v]) => `<option ${k === r.mode ? "selected" : ""} value="${k}">${v}</option>`).join("")}</select></div>
      <div class="chip"><label>时间</label><select data-k="day">${opt(DAYS, r.day)}</select><select data-k="hour">${Array.from({ length: 24 }, (_, h) => `<option ${h === r.hour ? "selected" : ""} value="${h}">${h}:00</option>`).join("")}</select></div>`;
    $("#chips").querySelectorAll("[data-k]").forEach((el) => el.addEventListener("change", () => {
      const k = el.dataset.k; state.req[k] = ["people", "budget", "hour"].includes(k) ? +el.value : el.value;
      if (k === "people") syncMembers();
      drawMap();
    }));
  }

  // ---------- 2. 成员 ----------
  function newMember(i) {
    const p = placeBy(HOMES[i % HOMES.length]);
    return { name: NAMES[i % NAMES.length], place: p.name, lng: p.lng, lat: p.lat, addr: p.name };
  }
  function syncMembers() {
    const n = state.req.people;
    while (state.members.length < n) state.members.push(newMember(state.members.length));
    if (state.members.length > n) state.members.length = n;
    state.active = Math.min(state.active, n - 1);
    renderMembers();
  }
  function renderMembers() {
    const box = $("#members");
    box.innerHTML = state.members.map((m, i) => {
      const loc = state.live
        ? `<input data-i="${i}" data-f="addr" value="${m.addr || ""}" placeholder="输入出发地址">`
        : `<select data-i="${i}" data-f="place">${D.PLACES.map((p) => `<option ${p.name === m.place ? "selected" : ""}>${p.name}</option>`).join("")}${D.PLACES.some((p) => p.name === m.place) ? "" : `<option selected>${m.place}</option>`}</select>`;
      return `<div class="member ${i === state.active ? "active" : ""}" data-row="${i}">
        <div class="av" style="background:${COLORS[i % COLORS.length]}">${m.name.slice(0, 1)}</div>
        <input data-i="${i}" data-f="name" value="${m.name}">
        ${loc}
        <button class="x" data-del="${i}" title="移除">×</button></div>`;
    }).join("");
    box.querySelectorAll("[data-row]").forEach((row) => row.addEventListener("click", () => { state.active = +row.dataset.row; box.querySelectorAll(".member").forEach((r, j) => r.classList.toggle("active", j === state.active)); }));
    box.querySelectorAll("[data-f]").forEach((el) => el.addEventListener("change", () => {
      const m = state.members[+el.dataset.i], f = el.dataset.f;
      if (f === "place") { const p = placeBy(el.value); if (p) Object.assign(m, { place: p.name, addr: p.name, lng: p.lng, lat: p.lat }); }
      else m[f] = el.value;
      if (f === "addr") m.geo = null;
      drawMap();
    }));
    box.querySelectorAll("[data-del]").forEach((b) => b.addEventListener("click", (e) => {
      e.stopPropagation();
      if (state.members.length <= 2) return toast("至少需要 2 个人");
      state.members.splice(+b.dataset.del, 1); state.req.people = state.members.length; renderChips(); renderMembers(); drawMap();
    }));
  }

  // ---------- 3. 公平聚点算法 ----------
  // 代价 = 0.45×最远者时间 + 0.30×平均时间 + 0.25×时间标准差 + 排队惩罚 + 预算偏离惩罚 − 评分加成
  function scoreVenue(v, times, req) {
    const s = stats(times);
    const crowd = crowdAt(v, req.hour, req.day), q = queueMin(crowd);
    const budgetPen = req.budget && v.price ? Math.max(0, Math.abs(v.price - req.budget) / req.budget - 0.25) * 30 : 0;
    const rate = v.rating ? (v.rating - 4.3) * 6 : 0;
    const cost = 0.45 * s.max + 0.3 * s.avg + 0.25 * s.std + 0.8 * q + budgetPen - rate;
    return { v, times, ...s, crowd, queue: q, cost };
  }
  function pickTop(scored) {
    scored.sort((a, b) => a.cost - b.cost);
    const top = [], areas = new Set();
    for (const s of scored) { if (areas.has(s.v.area)) continue; top.push(s); areas.add(s.v.area); if (top.length === 3) break; }
    return top;
  }
  function solveDemo() {
    const req = state.req, ms = state.members;
    const cands = D.VENUES.filter((v) => v.cat === req.cat);
    const scored = cands.map((v) => scoreVenue(v, ms.map((m) => estMinutes(m, v, req.mode, req.hour)), req));
    const top = pickTop(scored.slice());
    // 对照组：大家最常见的做法——定在发起人家附近
    const host = ms[0];
    const baseV = cands.slice().sort((a, b) => km(host, a) - km(host, b))[0];
    const base = scored.find((s) => s.v === baseV);
    return { top, base, cands };
  }

  // ---------- 高德实时模式 ----------
  let AMapReady = null, amap = null;
  function loadAMap() {
    if (AMapReady) return AMapReady;
    const { key, sec } = state.cfg;
    if (!key) return Promise.reject(new Error("请先填写高德 Key"));
    window._AMapSecurityConfig = { securityJsCode: sec || "" };
    AMapReady = new Promise((res, rej) => {
      const s = document.createElement("script");
      s.src = `https://webapi.amap.com/maps?v=2.0&key=${encodeURIComponent(key)}&plugin=AMap.Geocoder,AMap.PlaceSearch,AMap.Transfer,AMap.Driving,AMap.Riding`;
      s.onload = () => (window.AMap ? res(window.AMap) : rej(new Error("高德 JS API 加载失败")));
      s.onerror = () => { AMapReady = null; rej(new Error("高德 JS API 加载失败，请检查网络和 Key")); };
      document.head.appendChild(s);
    });
    return AMapReady;
  }
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  function geocode(addr) {
    return new Promise((res) => {
      new AMap.Geocoder({ city: state.cfg.city || "深圳" }).getLocation(addr, (st, r) => {
        if (st === "complete" && r.geocodes && r.geocodes.length) { const l = r.geocodes[0].location; res({ lng: l.lng, lat: l.lat }); } else res(null);
      });
    });
  }
  function nearby(keyword, center, radius) {
    return new Promise((res) => {
      const ps = new AMap.PlaceSearch({ pageSize: 20, city: state.cfg.city || "深圳", citylimit: true, extensions: "all" });
      ps.searchNearBy(keyword, [center.lng, center.lat], radius, (st, r) => res(st === "complete" && r.poiList ? r.poiList.pois : []));
    });
  }
  function routeMinutes(a, b, mode) {
    return new Promise((res) => {
      const from = [a.lng, a.lat], to = [b.lng, b.lat];
      const done = (sec) => res(sec ? Math.round(sec / 60) : null);
      try {
        if (mode === "drive") new AMap.Driving({ policy: 0 }).search(from, to, (st, r) => done(st === "complete" && r.routes[0] && r.routes[0].time));
        else if (mode === "bike") new AMap.Riding({}).search(from, to, (st, r) => done(st === "complete" && r.routes[0] && r.routes[0].time));
        else new AMap.Transfer({ city: state.cfg.city || "深圳", policy: 0 }).search(from, to, (st, r) => done(st === "complete" && r.plans && r.plans[0] && r.plans[0].time));
      } catch (e) { res(null); }
    });
  }
  async function solveLive(progress) {
    await loadAMap();
    const req = state.req, ms = state.members;
    for (const m of ms) {
      if (!m.geo) { progress(`定位 ${m.name}：${m.addr}`); m.geo = await geocode(m.addr || m.place); }
      if (!m.geo) throw new Error(`没找到“${m.addr}”，换个更具体的地址试试`);
      m.lng = m.geo.lng; m.lat = m.geo.lat;
    }
    // 以成员的几何中心为圆心搜索候选
    const c = { lng: ms.reduce((s, m) => s + m.lng, 0) / ms.length, lat: ms.reduce((s, m) => s + m.lat, 0) / ms.length };
    progress(`在中心点附近搜索“${req.cat}”`);
    let pois = await nearby(req.cat, c, 5000);
    if (pois.length < 3) pois = pois.concat(await nearby(req.cat, c, 15000));
    const cands = pois.slice(0, 8).map((p, i) => ({
      id: p.id || "p" + i, name: p.name, cat: req.cat, area: (p.adname || "") + (p.business_area ? "·" + p.business_area : "") || p.address || p.name,
      lng: p.location.lng, lat: p.location.lat,
      price: p.biz_ext && +p.biz_ext.cost ? +p.biz_ext.cost : null,
      rating: p.biz_ext && +p.biz_ext.rating ? +p.biz_ext.rating : null, pop: 0.7
    }));
    if (!cands.length) throw new Error("附近没有搜到合适的场所");
    const scored = [];
    for (const v of cands) {
      const times = [];
      for (const m of ms) { progress(`规划路线：${m.name} → ${v.name}`); const t = await routeMinutes(m, v, req.mode); times.push(t ?? estMinutes(m, v, req.mode, req.hour)); await sleep(120); }
      scored.push(scoreVenue(v, times, req));
    }
    scored.forEach((s) => (s.v.area = s.v.area || s.v.name));
    const top = pickTop(scored.slice());
    const host = ms[0];
    const base = scored.slice().sort((a, b) => km(host, a.v) - km(host, b.v))[0];
    return { top, base, cands };
  }

  // ---------- 地图（示例模式：SVG 示意图） ----------
  const W = 800, H = 530, B = D.BOUNDS;
  const proj = (p) => [((p.lng - B.minLng) / (B.maxLng - B.minLng)) * W, ((B.maxLat - p.lat) / (B.maxLat - B.minLat)) * H];
  const unproj = (x, y) => ({ lng: B.minLng + (x / W) * (B.maxLng - B.minLng), lat: B.maxLat - (y / H) * (B.maxLat - B.minLat) });
  const SEA = [[113.80,22.46],[113.80,22.60],[113.84,22.56],[113.88,22.53],[113.90,22.50],[113.94,22.505],[113.98,22.51],[114.02,22.51],[114.07,22.515],[114.12,22.53],[114.18,22.54],[114.26,22.55],[114.26,22.46]];
  function drawMap() {
    if (state.live) return drawAMap();
    const svg = $("#svgMap");
    const pt = (a) => proj({ lng: a[0], lat: a[1] }).map((n) => n.toFixed(1)).join(",");
    let h = `<rect width="${W}" height="${H}" fill="#eef3fa"/>`;
    for (let x = 0; x < W; x += 40) h += `<line x1="${x}" y1="0" x2="${x}" y2="${H}" stroke="#e3eaf5"/>`;
    for (let y = 0; y < H; y += 40) h += `<line x1="0" y1="${y}" x2="${W}" y2="${y}" stroke="#e3eaf5"/>`;
    h += `<polygon points="${SEA.map(pt).join(" ")}" fill="#cfe2f6"/>`;
    h += `<text x="60" y="505" fill="#8fb0d4" font-size="14">深圳湾</text>`;
    D.METRO.forEach((l) => (h += `<polyline points="${l.pts.map(pt).join(" ")}" fill="none" stroke="${l.color}" stroke-width="3" opacity=".28" stroke-linecap="round"/>`));
    D.DISTRICTS.forEach((d) => { const [x, y] = proj(d); h += `<text x="${x}" y="${y}" text-anchor="middle" fill="#9aabc6" font-size="22" font-weight="700" opacity=".55">${d.name}</text>`; });
    D.VENUES.filter((v) => v.cat === state.req.cat).forEach((v) => { const [x, y] = proj(v); h += `<circle cx="${x}" cy="${y}" r="3" fill="#7d8fb0" opacity=".55"/>`; });
    const R = state.results;
    if (R) {
      const s = R.top[state.sel];
      state.members.forEach((m, i) => { const [x1, y1] = proj(m), [x2, y2] = proj(s.v); h += `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${COLORS[i % COLORS.length]}" stroke-width="2.5" stroke-dasharray="6 5" opacity=".8"/>`; });
      R.top.forEach((t, i) => {
        const [x, y] = proj(t.v), big = i === state.sel ? 1.35 : 1;
        h += `<g transform="translate(${x},${y}) scale(${big})"><rect x="-11" y="-11" width="22" height="22" transform="rotate(45)" fill="${i === state.sel ? "#00b3a4" : "#5b8def"}" stroke="#fff" stroke-width="2"/><text y="5" text-anchor="middle" fill="#fff" font-size="13" font-weight="700">${i + 1}</text></g>`;
        if (i === state.sel) h += `<text x="${x}" y="${y - 22}" text-anchor="middle" font-size="13" font-weight="700" fill="#15213a" stroke="#fff" stroke-width="4" paint-order="stroke">${t.v.name}</text>`;
      });
    }
    state.members.forEach((m, i) => {
      const [x, y] = proj(m);
      h += `<g><circle cx="${x}" cy="${y}" r="13" fill="${COLORS[i % COLORS.length]}" stroke="#fff" stroke-width="3"/><text x="${x}" y="${y + 5}" text-anchor="middle" fill="#fff" font-size="13" font-weight="700">${m.name.slice(0, 1)}</text>
        <text x="${x}" y="${y + 30}" text-anchor="middle" font-size="12" fill="#3a4a66" stroke="#fff" stroke-width="3" paint-order="stroke">${m.name}·${m.place}</text></g>`;
    });
    svg.innerHTML = h;
  }
  $("#svgMap").addEventListener("click", (e) => {
    if (state.live) return;
    const svg = $("#svgMap"), p = svg.createSVGPoint(); p.x = e.clientX; p.y = e.clientY;
    const q = p.matrixTransform(svg.getScreenCTM().inverse());
    const ll = unproj(q.x, q.y), m = state.members[state.active];
    const near = D.PLACES.slice().sort((a, b) => km(ll, a) - km(ll, b))[0];
    Object.assign(m, { lng: +ll.lng.toFixed(5), lat: +ll.lat.toFixed(5), place: near.name + "附近", addr: near.name });
    renderMembers(); drawMap(); toast(`已把 ${m.name} 的出发地设为 ${m.place}`);
  });
  function drawAMap() {
    if (!window.AMap) return;
    if (!amap) amap = new AMap.Map("amap", { zoom: 11, center: [114.0, 22.56] });
    amap.clearMap();
    const ov = [];
    state.members.forEach((m, i) => { if (m.lng) ov.push(new AMap.Marker({ position: [m.lng, m.lat], content: `<div style="background:${COLORS[i % COLORS.length]};color:#fff;border:3px solid #fff;border-radius:50%;width:28px;height:28px;display:grid;place-items:center;font-weight:700;box-shadow:0 2px 6px #0003">${m.name.slice(0, 1)}</div>`, offset: new AMap.Pixel(-14, -14) })); });
    const R = state.results;
    if (R) {
      const s = R.top[state.sel];
      state.members.forEach((m, i) => ov.push(new AMap.Polyline({ path: [[m.lng, m.lat], [s.v.lng, s.v.lat]], strokeColor: COLORS[i % COLORS.length], strokeStyle: "dashed", strokeWeight: 3 })));
      R.top.forEach((t, i) => ov.push(new AMap.Marker({ position: [t.v.lng, t.v.lat], label: i === state.sel ? { content: t.v.name, direction: "top" } : undefined, content: `<div style="background:${i === state.sel ? "#00b3a4" : "#5b8def"};color:#fff;width:24px;height:24px;transform:rotate(45deg);border:2px solid #fff;display:grid;place-items:center"><b style="transform:rotate(-45deg)">${i + 1}</b></div>`, offset: new AMap.Pixel(-12, -12) })));
    }
    amap.add(ov); if (ov.length) amap.setFitView(ov, false, [60, 60, 60, 60]);
  }

  // ---------- 结果展示 ----------
  function renderResults() {
    const R = state.results, req = state.req;
    $("#resultCard").style.display = "";
    $("#resultHint").textContent = `${req.day} ${req.hour}:00 · ${req.cat} · ${MODES[req.mode]} · 共比较 ${R.cands.length} 个候选`;
    const maxT = Math.max(...R.top.flatMap((t) => t.times), ...R.base.times);
    $("#results").innerHTML = R.top.map((t, i) => {
      const curve = D.CATEGORIES[t.v.cat].curve;
      const hours = Array.from({ length: 9 }, (_, k) => clamp(req.hour - 4 + k, 0, 23));
      const why = [];
      const far = state.members[t.times.indexOf(t.max)].name;
      why.push(`最远的是${far}，${t.max} 分钟就到`);
      why.push(`所有人通勤在 ${t.min}–${t.max} 分钟之间`);
      why.push(t.queue ? `${req.hour}:00 ${crowdLabel(t.crowd)}，预计排队 ${t.queue} 分钟` : `${req.hour}:00 ${crowdLabel(t.crowd)}，基本不用排队`);
      if (t.v.price) why.push(`人均约 ¥${t.v.price}${t.v.rating ? ` · 评分 ${t.v.rating}` : ""}`);
      return `<div class="res ${i === state.sel ? "sel" : ""}" data-sel="${i}">
        <div class="top"><div><span class="rank r${i + 1}">TOP ${i + 1}</span><h3 style="margin-top:6px">${D.CATEGORIES[t.v.cat].icon} ${t.v.name}</h3><div class="meta">${t.v.area}</div></div>
        <div class="fair">${t.fair}<small>公平指数</small></div></div>
        <div class="bars">${t.times.map((m, j) => `<div class="bar"><span>${state.members[j].name}</span><span class="t"><i style="width:${(m / maxT) * 100}%;background:${COLORS[j % COLORS.length]}"></i></span><b>${m} 分</b></div>`).join("")}</div>
        <div class="hint">到店热度（${hours[0]}:00–${hours[8]}:00）</div>
        <div class="crowd">${hours.map((hh) => `<i class="${hh === req.hour ? "now" : ""}" style="height:${Math.max(8, crowdAt(t.v, hh, req.day) * 100)}%" title="${hh}:00"></i>`).join("")}</div>
        <ul class="why">${why.map((w) => `<li>${w}</li>`).join("")}</ul></div>`;
    }).join("");
    $("#results").querySelectorAll("[data-sel]").forEach((el) => el.addEventListener("click", () => { state.sel = +el.dataset.sel; renderResults(); drawMap(); }));
    const b = R.base, t = R.top[state.sel];
    const savedMax = b.max - t.max, savedSum = b.sum - t.sum;
    $("#compare").innerHTML = `
      <div class="kpi ${savedMax > 0 ? "g" : ""}"><b>${savedMax > 0 ? "−" + savedMax : savedMax === 0 ? "0" : "+" + -savedMax} 分</b><span>最远的人少跑（对比约在发起人附近）</span></div>
      <div class="kpi ${savedSum > 0 ? "g" : ""}"><b>${savedSum > 0 ? "−" + savedSum : savedSum === 0 ? "0" : "+" + -savedSum} 分</b><span>全员通勤总时长</span></div>
      <div class="kpi ${t.fair > b.fair ? "g" : ""}"><b>${b.fair} → ${t.fair}</b><span>公平指数</span></div>
      <div class="kpi"><b>${t.queue} 分</b><span>到店预计排队</span></div>`;
    state.cmp = { savedMax, savedSum };
  }

  async function solve() {
    if (state.members.length < 2) return toast("至少需要 2 个人");
    const btn = $("#solveBtn"); btn.disabled = true;
    try {
      if (state.live) state.results = await solveLive((t) => (btn.textContent = "⏳ " + t));
      else state.results = solveDemo();
      state.sel = 0; renderResults(); drawMap();
      $("#resultCard").scrollIntoView({ behavior: "smooth", block: "start" });
    } catch (e) { toast(e.message || String(e)); }
    btn.disabled = false; btn.textContent = "📍 找到最公平的聚点";
  }

  // ---------- 分享卡 & 邀请 ----------
  const inviteCode = () => "JD-" + (Math.abs([...JSON.stringify(state.members.map((m) => m.name + m.lng))].reduce((h, c) => (h * 31 + c.charCodeAt(0)) | 0, 7)) % 1e6).toString().padStart(6, "0");
  function encodeState() {
    const o = { h: state.members[0].name, r: state.req, m: state.members.map(({ name, place, lng, lat, addr }) => ({ name, place, lng, lat, addr })) };
    return btoa(unescape(encodeURIComponent(JSON.stringify(o))));
  }
  const inviteLink = () => location.href.split("#")[0] + "#join=" + encodeState();
  function copy(text, ok) {
    (navigator.clipboard ? navigator.clipboard.writeText(text) : Promise.reject()).then(() => toast(ok)).catch(() => { const t = document.createElement("textarea"); t.value = text; document.body.appendChild(t); t.select(); document.execCommand("copy"); t.remove(); toast(ok); });
  }
  function roundRect(c, x, y, w, h, r) { c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath(); }
  function drawCard() {
    const cv = $("#shareCanvas"), c = cv.getContext("2d"), t = state.results.top[state.sel], req = state.req;
    const W2 = cv.width, H2 = cv.height, F = '"PingFang SC","Microsoft YaHei",sans-serif';
    const g = c.createLinearGradient(0, 0, W2, H2); g.addColorStop(0, "#1f6fff"); g.addColorStop(1, "#00b3a4");
    c.fillStyle = g; c.fillRect(0, 0, W2, H2);
    c.fillStyle = "#ffffff"; c.font = `800 40px ${F}`; c.fillText("聚点", 50, 80);
    c.font = `400 22px ${F}`; c.globalAlpha = 0.85; c.fillText("让每个人都不远", 150, 78); c.globalAlpha = 1;
    roundRect(c, 36, 120, W2 - 72, H2 - 160, 28); c.fillStyle = "#fff"; c.fill();
    c.fillStyle = "#5b6b86"; c.font = `400 24px ${F}`; c.fillText(`${req.day} ${req.hour}:00 · ${state.members.length} 人${req.cat}局`, 70, 180);
    c.fillStyle = "#15213a"; c.font = `800 38px ${F}`; c.fillText(t.v.name.length > 15 ? t.v.name.slice(0, 15) + "…" : t.v.name, 70, 236);
    c.fillStyle = "#5b6b86"; c.font = `400 22px ${F}`; c.fillText(`${t.v.area}${t.v.price ? " · 人均 ¥" + t.v.price : ""}${t.v.rating ? " · " + t.v.rating + " 分" : ""}`, 70, 274);
    c.fillStyle = "#00b3a4"; c.font = `800 86px ${F}`; c.fillText(String(t.fair), 70, 390);
    c.fillStyle = "#5b6b86"; c.font = `400 22px ${F}`; c.fillText("公平指数", 76, 424);
    c.fillStyle = "#15213a"; c.font = `600 26px ${F}`; c.fillText(`每个人 ${t.min}–${t.max} 分钟到`, 300, 360);
    c.fillStyle = "#18a058"; c.font = `600 22px ${F}`;
    if (state.cmp.savedMax > 0) c.fillText(`最远的人比原方案少跑 ${state.cmp.savedMax} 分钟`, 300, 400);
    const maxT = Math.max(...t.times), y0 = 480, rowH = Math.min(62, 330 / t.times.length);
    t.times.forEach((m, j) => {
      const y = y0 + j * rowH;
      c.fillStyle = COLORS[j % COLORS.length]; c.beginPath(); c.arc(90, y, 20, 0, 7); c.fill();
      c.fillStyle = "#fff"; c.font = `700 20px ${F}`; c.textAlign = "center"; c.fillText(state.members[j].name.slice(0, 1), 90, y + 7); c.textAlign = "left";
      c.fillStyle = "#15213a"; c.font = `400 20px ${F}`; c.fillText(state.members[j].name, 122, y + 7);
      roundRect(c, 220, y - 9, 380, 18, 9); c.fillStyle = "#eef2f9"; c.fill();
      roundRect(c, 220, y - 9, Math.max(18, (380 * m) / maxT), 18, 9); c.fillStyle = COLORS[j % COLORS.length]; c.fill();
      c.fillStyle = "#15213a"; c.font = `600 20px ${F}`; c.fillText(m + " 分", 615, y + 7);
    });
    c.strokeStyle = "#e3e9f3"; c.setLineDash([8, 8]); c.beginPath(); c.moveTo(70, 860); c.lineTo(W2 - 70, 860); c.stroke(); c.setLineDash([]);
    c.fillStyle = "#15213a"; c.font = `700 26px ${F}`; c.fillText("打开「聚点」输入邀请码加入", 70, 912);
    c.fillStyle = "#1f6fff"; c.font = `800 40px ${F}`; c.fillText(inviteCode(), 70, 966);
    c.fillStyle = "#8a97ad"; c.font = `400 18px ${F}`; c.fillText(state.live ? "基于高德实时 POI 与路线规划计算" : "示例数据演示 · 接入高德 Key 后实时计算", 70, 1000);
  }
  function shareMsg() {
    const t = state.results.top[state.sel], req = state.req;
    const far = state.members[t.times.indexOf(t.max)].name;
    return `【聚点】${req.day} ${req.hour}:00 ${req.cat}局定啦！\n📍 ${t.v.name}（${t.v.area}）\n🚇 大家${MODES[req.mode]}都在 ${t.min}–${t.max} 分钟内，最远的${far}也只要 ${t.max} 分钟\n⚖️ 公平指数 ${t.fair}${state.cmp.savedMax > 0 ? `，比约在发起人附近少让最远的人跑 ${state.cmp.savedMax} 分钟` : ""}\n${t.queue ? `⏳ 那个点预计排队 ${t.queue} 分钟，建议提前取号` : "✅ 那个时段不怎么排队"}\n👉 点开看各自路线 / 改出发地：${inviteLink()}`;
  }
  function openShare() {
    if (!state.results) return;
    drawCard(); $("#shareMsg").value = shareMsg(); $("#shareModal").classList.add("on");
    const fp = JSON.parse(localStorage.getItem("jd_fp") || '{"n":0,"s":0}');
    fp.n += 1; fp.s += Math.max(0, state.cmp.savedSum); localStorage.setItem("jd_fp", JSON.stringify(fp)); renderFootprint();
  }
  function renderFootprint() {
    const fp = JSON.parse(localStorage.getItem("jd_fp") || '{"n":0,"s":0}');
    $("#footprint").textContent = `我的聚点足迹：${fp.n} 次 · 为朋友省下 ${fp.s} 分钟`;
  }
  function tryJoin() {
    const m = location.hash.match(/#join=(.+)$/);
    if (!m) return false;
    try {
      const o = JSON.parse(decodeURIComponent(escape(atob(m[1]))));
      state.req = { ...state.req, ...o.r }; state.members = o.m;
      $("#joinHost").textContent = o.h; $("#joinbar").classList.add("on");
      return true;
    } catch (e) { return false; }
  }

  // ---------- 模式切换 & 设置 ----------
  async function setLive(on) {
    if (on && !state.cfg.key) { $("#settingsModal").classList.add("on"); return; }
    state.live = on; state.results = null; $("#resultCard").style.display = "none";
    $("#modeLive").classList.toggle("on", on); $("#modeDemo").classList.toggle("on", !on);
    $("#svgMap").style.display = on ? "none" : ""; $("#amap").style.display = on ? "block" : "none";
    $("#maptip").textContent = on ? "高德实时 · " + (state.cfg.city || "深圳") : "示例数据 · 深圳示意图";
    state.members.forEach((m) => (m.geo = null));
    renderMembers();
    if (on) { try { await loadAMap(); drawMap(); } catch (e) { toast(e.message); setLive(false); } }
    else drawMap();
  }

  // ---------- 绑定 ----------
  $("#parseBtn").onclick = () => { state.req = parseNL($("#nl").value); renderChips(); syncMembers(); drawMap(); toast("已识别需求，可以继续调整"); };
  $("#addMember").onclick = () => { if (state.members.length >= 8) return toast("最多 8 人"); state.members.push(newMember(state.members.length)); state.req.people = state.members.length; state.active = state.members.length - 1; renderChips(); renderMembers(); drawMap(); };
  $("#inviteBtn").onclick = () => copy(inviteLink(), "邀请链接已复制，发到群里吧");
  $("#solveBtn").onclick = solve;
  $("#shareBtn").onclick = openShare;
  $("#closeShare").onclick = () => $("#shareModal").classList.remove("on");
  $("#copyMsg").onclick = () => copy($("#shareMsg").value, "文案已复制");
  $("#dlCard").onclick = () => { const a = document.createElement("a"); a.download = "聚点分享卡.png"; a.href = $("#shareCanvas").toDataURL("image/png"); a.click(); };
  $("#joinBtn").onclick = () => {
    if (state.members.length >= 8) return toast("这个聚会已经满 8 人了");
    const i = state.members.length; state.members.push({ ...newMember(i), name: "新朋友" });
    state.req.people = state.members.length; state.active = i; renderChips(); renderMembers(); drawMap();
    $("#joinbar").classList.remove("on"); toast("改个名字，再选或点地图设置你的出发地");
  };
  $("#modeDemo").onclick = () => setLive(false);
  $("#modeLive").onclick = () => setLive(true);
  $("#openSettings").onclick = () => { $("#amapKey").value = state.cfg.key || ""; $("#amapSec").value = state.cfg.sec || ""; $("#amapCity").value = state.cfg.city || "深圳"; $("#settingsModal").classList.add("on"); };
  $("#closeSettings").onclick = () => $("#settingsModal").classList.remove("on");
  $("#saveSettings").onclick = () => {
    state.cfg = { key: $("#amapKey").value.trim(), sec: $("#amapSec").value.trim(), city: $("#amapCity").value.trim() || "深圳" };
    localStorage.setItem("jd_cfg", JSON.stringify(state.cfg)); AMapReady = null;
    $("#settingsModal").classList.remove("on"); if (state.cfg.key) setLive(true);
  };

  // ---------- 启动 ----------
  if (!tryJoin()) { state.req = parseNL($("#nl").value); syncMembers(); } else renderMembers();
  renderChips(); renderFootprint(); drawMap();
})();
