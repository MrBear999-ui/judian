/* 聚点 · 主逻辑 */
(function () {
  const D = window.JD_DATA;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const ICON = (n, st = "") => `<svg class="i" ${st ? `style="${st}"` : ""}><use href="#i-${n}"/></svg>`;
  const COLORS = ["#2563ff", "#ff7a45", "#10b981", "#a855f7", "#f43f5e", "#06b6d4", "#eab308", "#ec4899"];
  const NAMES = ["我", "小林", "阿杰", "Momo", "大熊", "小雨", "阿凯", "豆豆"];
  const HOMES = ["宝安中心", "南方科技大学", "福田CBD", "龙华红山", "科技园", "华强北", "坂田", "前海"];
  const MODES = { transit: "地铁/公交", drive: "开车", bike: "骑行" };
  const DAYS = ["今天", "明天", "周一", "周二", "周三", "周四", "周五", "周六", "周日"];
  const PRESETS = [
    { t: "🍲 火锅局", s: "周六晚上7点，5个人想吃火锅，人均100左右，大家都坐地铁" },
    { t: "☕ 下午咖啡", s: "明天下午3点，3个人喝咖啡聊聊天，人均40，骑车过去" },
    { t: "🍢 夜宵撸串", s: "周五晚上10点，4个人吃夜宵烧烤，人均80，打车" },
    { t: "🥟 周末早茶", s: "周日上午10点，6个人去饮早茶，人均90，坐地铁" },
    { t: "🏸 约球", s: "周六下午5点，4个人打羽毛球，人均50，开车" }
  ];
  const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;

  const state = {
    req: { people: 5, cat: "火锅", budget: 100, mode: "transit", hour: 19, day: "周六" },
    members: [], active: 0, results: null, sel: 0, live: false, touched: false, justAdded: -1,
    cfg: JSON.parse(localStorage.getItem("jd_cfg") || "{}")
  };

  // ---------- 工具 ----------
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const placeBy = (n) => D.PLACES.find((p) => p.name === n);
  function toast(t, icon = "check") {
    const el = $("#toast"); el.querySelector("use").setAttribute("href", "#i-" + icon); el.querySelector("span").textContent = t;
    el.classList.add("on"); clearTimeout(toast._t); toast._t = setTimeout(() => el.classList.remove("on"), 2400);
  }
  function km(a, b) {
    const R = 6371, r = Math.PI / 180, dLat = (b.lat - a.lat) * r, dLng = (b.lng - a.lng) * r;
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(h));
  }
  function countUp(el, to, { from = 0, dur = 900, fmt = (v) => Math.round(v) } = {}) {
    if (reduceMotion) { el.textContent = fmt(to); return; }
    const t0 = performance.now();
    const step = (t) => { const k = clamp((t - t0) / dur, 0, 1), e = 1 - Math.pow(1 - k, 3); el.textContent = fmt(from + (to - from) * e); if (k < 1) requestAnimationFrame(step); };
    requestAnimationFrame(step);
  }

  // ---------- 通勤估算（示例模式） ----------
  function estMinutes(a, b, mode, hour) {
    const d = km(a, b);
    if (mode === "drive") { const peak = [8, 9, 18, 19].includes(hour) ? 1.35 : 1; return Math.round(d * 1.4 / 26 * 60 * peak + 8); }
    if (mode === "bike") return Math.round(d * 1.25 / 13 * 60 + 2);
    if (d < 1.2) return Math.round(d / 4.5 * 60 + 2);
    return Math.round(d * 1.3 / 30 * 60 + 12);
  }
  function crowdAt(v, hour, day) {
    const curve = (D.CATEGORIES[v.cat] || D.CATEGORIES["火锅"]).curve;
    const wk = ["周六", "周日"].includes(day) ? 1.12 : 1;
    return clamp((v.pop ?? 0.7) * curve[hour] * wk, 0, 1);
  }
  const queueMin = (c) => (c > 0.65 ? Math.round((c - 0.65) * 90) : 0);
  const crowdLvl = (c) => (c > 0.75 ? ["拥挤", "high"] : c > 0.5 ? ["较忙", "mid"] : ["宽松", "low"]);
  function stats(times) {
    const max = Math.max(...times), min = Math.min(...times), sum = times.reduce((s, x) => s + x, 0), avg = sum / times.length;
    const std = Math.sqrt(times.reduce((s, x) => s + (x - avg) ** 2, 0) / times.length);
    return { max, min, avg, std, sum, fair: clamp(Math.round(100 - (std / avg) * 130), 0, 100) };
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
  function renderChips(changed = []) {
    const r = state.req;
    const opt = (arr, v) => arr.map((x) => `<option ${x == v ? "selected" : ""} value="${x}">${x}</option>`).join("");
    const chip = (k, label, icon, inner, wide) => `<div class="chip ${wide ? "wide" : ""} ${changed.includes(k) || (k === "day" && changed.includes("hour")) ? "flash" : ""}"><label>${ICON(icon)}${label}</label>${inner}</div>`;
    $("#chips").innerHTML =
      chip("people", "人数", "users", `<select data-k="people">${[2, 3, 4, 5, 6, 7, 8].map((n) => `<option ${n === r.people ? "selected" : ""} value="${n}">${n} 人</option>`).join("")}</select>`) +
      chip("cat", "品类", "food", `<select data-k="cat">${Object.keys(D.CATEGORIES).map((c) => `<option ${c === r.cat ? "selected" : ""} value="${c}">${D.CATEGORIES[c].icon} ${c}</option>`).join("")}</select>`) +
      chip("budget", "人均 ¥", "wallet", `<input data-k="budget" type="number" min="0" step="10" value="${r.budget}">`) +
      chip("mode", "出行", "train", `<select data-k="mode">${Object.entries(MODES).map(([k, v]) => `<option ${k === r.mode ? "selected" : ""} value="${k}">${v}</option>`).join("")}</select>`) +
      chip("day", "时间", "cal", `<div class="two"><select data-k="day">${opt(DAYS, r.day)}</select><select data-k="hour">${Array.from({ length: 24 }, (_, h) => `<option ${h === r.hour ? "selected" : ""} value="${h}">${String(h).padStart(2, "0")}:00</option>`).join("")}</select></div>`, true);
    $$("#chips [data-k]").forEach((el) => el.addEventListener("change", () => {
      const k = el.dataset.k; state.req[k] = ["people", "budget", "hour"].includes(k) ? +el.value : el.value;
      if (k === "people") syncMembers();
      invalidate(); drawMap();
    }));
  }
  let parseTimer;
  function onNLInput(immediate) {
    const tag = $("#aiTag"); tag.classList.add("busy"); tag.lastChild.textContent = "识别中…";
    clearTimeout(parseTimer);
    parseTimer = setTimeout(() => {
      const before = { ...state.req }; state.req = parseNL($("#nl").value);
      const changed = Object.keys(state.req).filter((k) => state.req[k] !== before[k]);
      renderChips(changed);
      if (changed.includes("people")) syncMembers();
      if (changed.length) { invalidate(); drawMap(); }
      tag.classList.remove("busy"); tag.lastChild.textContent = changed.length ? `已更新 ${changed.length} 项` : "已自动识别";
      $$(".preset").forEach((p) => p.classList.toggle("on", p.dataset.s === $("#nl").value));
    }, immediate ? 0 : 420);
  }
  function renderPresets() {
    $("#presets").innerHTML = PRESETS.map((p) => `<button class="preset ${p.s === $("#nl").value ? "on" : ""}" data-s="${p.s}">${p.t}</button>`).join("");
    $$(".preset").forEach((b) => b.addEventListener("click", () => { $("#nl").value = b.dataset.s; onNLInput(true); }));
  }

  // ---------- 2. 成员 ----------
  function newMember(i) { const p = placeBy(HOMES[i % HOMES.length]); return { name: NAMES[i % NAMES.length], place: p.name, lng: p.lng, lat: p.lat, addr: p.name }; }
  function syncMembers() {
    const n = state.req.people;
    while (state.members.length < n) { state.members.push(newMember(state.members.length)); state.justAdded = state.members.length - 1; }
    if (state.members.length > n) state.members.length = n;
    state.active = Math.min(state.active, n - 1);
    renderMembers();
  }
  function renderMembers() {
    const box = $("#members");
    box.innerHTML = state.members.map((m, i) => {
      const known = D.PLACES.some((p) => p.name === m.place);
      const loc = state.live
        ? `<input data-i="${i}" data-f="addr" value="${esc(m.addr || "")}" placeholder="输入出发地址">`
        : `<select data-i="${i}" data-f="place">${known ? "" : `<option selected>${esc(m.place)}</option>`}${D.PLACES.map((p) => `<option ${p.name === m.place ? "selected" : ""}>${p.name}</option>`).join("")}</select>`;
      return `<div class="member ${i === state.active ? "active" : ""}" data-row="${i}" style="${i === state.justAdded ? "" : "animation:none"}">
        <div class="av" style="background:${COLORS[i % COLORS.length]};color:${COLORS[i % COLORS.length]}"><span style="color:#fff">${esc(m.name.slice(0, 1))}</span></div>
        <input class="nm" data-i="${i}" data-f="name" value="${esc(m.name)}" maxlength="8" aria-label="成员名字">
        <div class="loc">${ICON("pin")}${loc}</div>
        <button class="del" data-del="${i}" title="移除" aria-label="移除 ${esc(m.name)}">${ICON("x", "width:15px;height:15px")}</button></div>`;
    }).join("");
    state.justAdded = -1;
    $("#memberCount").textContent = `${state.members.length} 人`;
    $("#activeName").textContent = state.members[state.active] ? state.members[state.active].name : "";
    $$("[data-row]", box).forEach((row) => row.addEventListener("click", () => setActive(+row.dataset.row)));
    $$("[data-f]", box).forEach((el) => el.addEventListener("change", () => {
      const m = state.members[+el.dataset.i], f = el.dataset.f;
      if (f === "place") { const p = placeBy(el.value); if (p) Object.assign(m, { place: p.name, addr: p.name, lng: p.lng, lat: p.lat }); }
      else m[f] = el.value.trim() || m[f];
      if (f === "addr") m.geo = null;
      state.touched = true;
      if (f === "name") { renderMembers(); if (state.results) renderResults(true); drawMap(); return; }
      invalidate(); drawMap();
    }));
    $$("[data-del]", box).forEach((b) => b.addEventListener("click", (e) => {
      e.stopPropagation();
      if (state.members.length <= 2) return toast("至少需要 2 个人", "users");
      state.members.splice(+b.dataset.del, 1); state.req.people = state.members.length; state.active = Math.min(state.active, state.members.length - 1);
      renderChips(["people"]); renderMembers(); invalidate(); drawMap();
    }));
    updateStepper();
  }
  function setActive(i) {
    if (i === state.active) return;
    state.active = i; state.touched = true;
    $$(".member").forEach((r, j) => r.classList.toggle("active", j === i));
    $("#activeName").textContent = state.members[i].name;
    drawMap(); updateStepper();
  }

  // ---------- 3. 公平聚点算法 ----------
  // 代价 = 0.45×最远者时间 + 0.30×平均时间 + 0.25×时间标准差 + 0.8×排队分钟 + 预算偏离惩罚 − 评分加成
  function scoreVenue(v, times, req) {
    const s = stats(times), crowd = crowdAt(v, req.hour, req.day), q = queueMin(crowd);
    const budgetPen = req.budget && v.price ? Math.max(0, Math.abs(v.price - req.budget) / req.budget - 0.25) * 30 : 0;
    const rate = v.rating ? (v.rating - 4.3) * 6 : 0;
    return { v, times, ...s, crowd, queue: q, cost: 0.45 * s.max + 0.3 * s.avg + 0.25 * s.std + 0.8 * q + budgetPen - rate };
  }
  function pickTop(scored) {
    scored.sort((a, b) => a.cost - b.cost);
    const top = [], areas = new Set();
    for (const s of scored) { if (areas.has(s.v.area)) continue; top.push(s); areas.add(s.v.area); if (top.length === 3) break; }
    return top;
  }
  function solveDemo() {
    const req = state.req, ms = state.members, cands = D.VENUES.filter((v) => v.cat === req.cat);
    const scored = cands.map((v) => scoreVenue(v, ms.map((m) => estMinutes(m, v, req.mode, req.hour)), req));
    const top = pickTop(scored.slice());
    const host = ms[0], baseV = cands.slice().sort((a, b) => km(host, a) - km(host, b))[0];
    return { top, base: scored.find((s) => s.v === baseV), cands };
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
  const city = () => state.cfg.city || "深圳";
  const geocode = (addr) => new Promise((res) => new AMap.Geocoder({ city: city() }).getLocation(addr, (st, r) => {
    if (st === "complete" && r.geocodes && r.geocodes.length) { const l = r.geocodes[0].location; res({ lng: l.lng, lat: l.lat }); } else res(null);
  }));
  const nearby = (kw, c, radius) => new Promise((res) => new AMap.PlaceSearch({ pageSize: 20, city: city(), citylimit: true, extensions: "all" })
    .searchNearBy(kw, [c.lng, c.lat], radius, (st, r) => res(st === "complete" && r.poiList ? r.poiList.pois : [])));
  function routeMinutes(a, b, mode) {
    return new Promise((res) => {
      const from = [a.lng, a.lat], to = [b.lng, b.lat], done = (sec) => res(sec ? Math.round(sec / 60) : null);
      try {
        if (mode === "drive") new AMap.Driving({ policy: 0 }).search(from, to, (st, r) => done(st === "complete" && r.routes[0] && r.routes[0].time));
        else if (mode === "bike") new AMap.Riding({}).search(from, to, (st, r) => done(st === "complete" && r.routes[0] && r.routes[0].time));
        else new AMap.Transfer({ city: city(), policy: 0 }).search(from, to, (st, r) => done(st === "complete" && r.plans && r.plans[0] && r.plans[0].time));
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
    const c = { lng: ms.reduce((s, m) => s + m.lng, 0) / ms.length, lat: ms.reduce((s, m) => s + m.lat, 0) / ms.length };
    progress(`在大家中间搜索「${req.cat}」`);
    let pois = await nearby(req.cat, c, 5000);
    if (pois.length < 3) pois = pois.concat(await nearby(req.cat, c, 15000));
    const cands = pois.slice(0, 8).map((p, i) => ({
      id: p.id || "p" + i, name: p.name, cat: req.cat, area: p.business_area || p.adname || p.address || p.name,
      lng: p.location.lng, lat: p.location.lat,
      price: p.biz_ext && +p.biz_ext.cost ? +p.biz_ext.cost : null, rating: p.biz_ext && +p.biz_ext.rating ? +p.biz_ext.rating : null, pop: 0.7
    }));
    if (!cands.length) throw new Error("附近没有搜到合适的场所");
    const scored = [];
    for (const v of cands) {
      const times = [];
      for (const m of ms) { progress(`规划路线：${m.name} → ${v.name}`); const t = await routeMinutes(m, v, req.mode); times.push(t ?? estMinutes(m, v, req.mode, req.hour)); await sleep(120); }
      scored.push(scoreVenue(v, times, req));
    }
    const top = pickTop(scored.slice()), host = ms[0];
    return { top, base: scored.slice().sort((a, b) => km(host, a.v) - km(host, b.v))[0], cands };
  }

  // ---------- 地图（示例模式：SVG 风格化地图） ----------
  const W = 800, H = 530, B = D.BOUNDS;
  const proj = (p) => [((p.lng - B.minLng) / (B.maxLng - B.minLng)) * W, ((B.maxLat - p.lat) / (B.maxLat - B.minLat)) * H];
  const unproj = (x, y) => ({ lng: B.minLng + (x / W) * (B.maxLng - B.minLng), lat: B.maxLat - (y / H) * (B.maxLat - B.minLat) });
  const SEA = [[113.78,22.44],[113.78,22.61],[113.84,22.565],[113.875,22.535],[113.895,22.505],[113.915,22.488],[113.94,22.50],[113.975,22.508],[114.01,22.508],[114.05,22.512],[114.09,22.52],[114.125,22.532],[114.17,22.54],[114.22,22.548],[114.28,22.552],[114.28,22.44]];
  const ROADS = [[[113.86,22.575],[113.93,22.548],[114.0,22.541],[114.06,22.54],[114.13,22.548]],[[113.90,22.60],[113.97,22.575],[114.04,22.566],[114.12,22.57],[114.2,22.6]],[[113.97,22.70],[113.99,22.62],[114.0,22.56],[114.0,22.51]],[[114.08,22.72],[114.07,22.63],[114.06,22.53]]];
  let firstDraw = true;
  function curve(a, b, k) {
    const [x1, y1] = a, [x2, y2] = b, mx = (x1 + x2) / 2, my = (y1 + y2) / 2, dx = x2 - x1, dy = y2 - y1;
    return `M${x1.toFixed(1)},${y1.toFixed(1)} Q${(mx - dy * k).toFixed(1)},${(my + dx * k).toFixed(1)} ${x2.toFixed(1)},${y2.toFixed(1)}`;
  }
  function drawMap() {
    if (state.live) return drawAMap();
    const svg = $("#svgMap"), pt = (a) => proj({ lng: a[0], lat: a[1] }).map((n) => n.toFixed(1)).join(",");
    let h = `<defs>
      <linearGradient id="water" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#c4dcf8"/><stop offset="1" stop-color="#9cc3f0"/></linearGradient>
      <pattern id="dots" width="16" height="16" patternUnits="userSpaceOnUse"><circle cx="2" cy="2" r="1" fill="#dde4f0"/></pattern>
      <linearGradient id="destG" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#2563ff"/><stop offset="1" stop-color="#06b6d4"/></linearGradient>
      <filter id="sh" x="-50%" y="-50%" width="200%" height="200%"><feDropShadow dx="0" dy="3" stdDeviation="3" flood-color="#0f1b33" flood-opacity=".25"/></filter>
    </defs>
    <rect width="${W}" height="${H}" fill="#f6f8fc"/><rect width="${W}" height="${H}" fill="url(#dots)"/>
    <polygon points="${SEA.map(pt).join(" ")}" fill="url(#water)" stroke="#fff" stroke-width="3" stroke-linejoin="round"/>
    <text x="70" y="500" fill="#ffffff" opacity=".85" font-size="13" letter-spacing="6" font-weight="600">深 圳 湾</text>`;
    ROADS.forEach((r) => (h += `<polyline points="${r.map(pt).join(" ")}" fill="none" stroke="#fff" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/><polyline points="${r.map(pt).join(" ")}" fill="none" stroke="#e6ebf4" stroke-width="2" stroke-linecap="round"/>`));
    D.METRO.forEach((l) => (h += `<polyline points="${l.pts.map(pt).join(" ")}" fill="none" stroke="${l.color}" stroke-width="3" opacity=".22" stroke-linecap="round" stroke-linejoin="round"/>`));
    D.DISTRICTS.forEach((d) => { const [x, y] = proj(d); h += `<text x="${x}" y="${y}" text-anchor="middle" fill="#c9d3e3" font-size="19" font-weight="800" letter-spacing="8">${d.name}</text>`; });
    D.VENUES.filter((v) => v.cat === state.req.cat).forEach((v, i) => { const [x, y] = proj(v); h += `<circle class="cand" style="animation-delay:${(i % 20) * 30}ms" cx="${x}" cy="${y}" r="3.2" fill="#94a3b8" opacity=".6"/>`; });

    const R = state.results;
    let top = "";
    if (R) {
      const s = R.top[state.sel], dp = proj(s.v);
      state.members.forEach((m, i) => {
        const d = curve(proj(m), dp, i % 2 ? 0.14 : -0.14), c = COLORS[i % COLORS.length];
        h += `<path d="${d}" fill="none" stroke="#fff" stroke-width="6" stroke-linecap="round" opacity=".9"/>
          <path class="route" pathLength="1" style="animation-delay:${i * 90}ms" d="${d}" fill="none" stroke="${c}" stroke-width="3.2" stroke-linecap="round"/>
          ${reduceMotion ? "" : `<circle r="4.5" fill="#fff" stroke="${c}" stroke-width="2.5"><animateMotion dur="${2.4 + i * 0.25}s" repeatCount="indefinite" path="${d}" keyPoints="0;1" keyTimes="0;1" calcMode="spline" keySplines=".4 0 .2 1"/></circle>`}`;
      });
      R.top.forEach((t, i) => {
        if (i === state.sel) return;
        const [x, y] = proj(t.v);
        h += `<g class="dest" transform="translate(${x},${y})" data-pick="${i}" style="cursor:pointer"><rect x="-10" y="-10" width="20" height="20" rx="5" transform="rotate(45)" fill="#fff" stroke="#7aa2ff" stroke-width="2.5" filter="url(#sh)"/><text y="4.5" text-anchor="middle" fill="#2563ff" font-size="12" font-weight="800">${i + 1}</text></g>`;
      });
      const [x, y] = dp, label = s.v.name, lw = label.length * 13 + 28;
      top = `<g transform="translate(${x},${y})">
        ${reduceMotion ? "" : `<circle r="14" fill="none" stroke="#06b6d4" stroke-width="2"><animate attributeName="r" from="14" to="46" dur="2s" repeatCount="indefinite"/><animate attributeName="opacity" from=".7" to="0" dur="2s" repeatCount="indefinite"/></circle>
        <circle r="14" fill="none" stroke="#2563ff" stroke-width="2"><animate attributeName="r" from="14" to="46" dur="2s" begin="1s" repeatCount="indefinite"/><animate attributeName="opacity" from=".6" to="0" dur="2s" begin="1s" repeatCount="indefinite"/></circle>`}
        <g class="dest"><rect x="-15" y="-15" width="30" height="30" rx="8" transform="rotate(45)" fill="url(#destG)" stroke="#fff" stroke-width="3" filter="url(#sh)"/><text y="5" text-anchor="middle" fill="#fff" font-size="14" font-weight="800">${state.sel + 1}</text></g>
        <g class="dest" style="animation-delay:.25s"><rect x="${-lw / 2}" y="-58" width="${lw}" height="30" rx="15" fill="#0f1b33" filter="url(#sh)"/><path d="M-6,-29 L0,-22 L6,-29z" fill="#0f1b33"/><text y="-38" text-anchor="middle" fill="#fff" font-size="13" font-weight="700">${esc(label)}</text></g>
      </g>`;
    }
    state.members.forEach((m, i) => {
      const [x, y] = proj(m), c = COLORS[i % COLORS.length], act = i === state.active && !state.live;
      const lab = `${m.name} · ${m.place}`, lw = lab.length * 11.5 + 16;
      h += `<g class="m-member" style="animation-delay:${i * 80}ms" data-member="${i}">
        ${act ? `<circle cx="${x}" cy="${y}" r="20" fill="${c}" opacity=".18"/>` : ""}
        <circle cx="${x}" cy="${y}" r="14" fill="${c}" stroke="#fff" stroke-width="3" filter="url(#sh)"/>
        <text x="${x}" y="${y + 4.8}" text-anchor="middle" fill="#fff" font-size="13" font-weight="800">${esc(m.name.slice(0, 1))}</text>
        <rect x="${x - lw / 2}" y="${y + 19}" width="${lw}" height="20" rx="10" fill="#fff" opacity=".92" filter="url(#sh)"/>
        <text x="${x}" y="${y + 33}" text-anchor="middle" font-size="11.5" fill="#334155" font-weight="600">${esc(lab)}</text></g>`;
    });
    svg.innerHTML = h + top;
    svg.classList.toggle("intro", firstDraw); firstDraw = false;
    $$("[data-pick]", svg).forEach((g) => g.addEventListener("click", (e) => { e.stopPropagation(); selectResult(+g.dataset.pick); }));
  }
  $("#svgMap").addEventListener("click", (e) => {
    if (state.live) return;
    const svg = $("#svgMap"), p = svg.createSVGPoint(); p.x = e.clientX; p.y = e.clientY;
    const q = p.matrixTransform(svg.getScreenCTM().inverse()), ll = unproj(q.x, q.y), m = state.members[state.active];
    const near = D.PLACES.slice().sort((a, b) => km(ll, a) - km(ll, b))[0];
    Object.assign(m, { lng: +ll.lng.toFixed(5), lat: +ll.lat.toFixed(5), place: near.name + "附近", addr: near.name });
    state.touched = true; renderMembers(); invalidate(); drawMap();
    svg.insertAdjacentHTML("beforeend", `<circle class="clickripple" cx="${q.x}" cy="${q.y}" r="16" fill="none" stroke="${COLORS[state.active % COLORS.length]}" stroke-width="3"/>`);
    toast(`${m.name} 的出发地改到了 ${m.place}`, "pin");
  });
  function drawAMap() {
    if (!window.AMap) return;
    if (!amap) amap = new AMap.Map("amap", { zoom: 11, center: [114.0, 22.56], mapStyle: "amap://styles/whitesmoke" });
    amap.clearMap();
    const ov = [];
    state.members.forEach((m, i) => { if (m.lng) ov.push(new AMap.Marker({ position: [m.lng, m.lat], content: `<div style="background:${COLORS[i % COLORS.length]};color:#fff;border:3px solid #fff;border-radius:50%;width:30px;height:30px;display:grid;place-items:center;font-weight:800;box-shadow:0 4px 10px #0f1b3340">${esc(m.name.slice(0, 1))}</div>`, offset: new AMap.Pixel(-15, -15) })); });
    const R = state.results;
    if (R) {
      const s = R.top[state.sel];
      state.members.forEach((m, i) => ov.push(new AMap.Polyline({ path: [[m.lng, m.lat], [s.v.lng, s.v.lat]], strokeColor: COLORS[i % COLORS.length], strokeWeight: 4, strokeOpacity: 0.9, lineJoin: "round", showDir: true })));
      R.top.forEach((t, i) => ov.push(new AMap.Marker({ position: [t.v.lng, t.v.lat], label: i === state.sel ? { content: esc(t.v.name), direction: "top" } : undefined, content: `<div style="background:${i === state.sel ? "linear-gradient(135deg,#2563ff,#06b6d4)" : "#fff"};color:${i === state.sel ? "#fff" : "#2563ff"};width:26px;height:26px;border-radius:7px;transform:rotate(45deg);border:2.5px solid ${i === state.sel ? "#fff" : "#7aa2ff"};display:grid;place-items:center;box-shadow:0 4px 10px #0f1b3340"><b style="transform:rotate(-45deg)">${i + 1}</b></div>`, offset: new AMap.Pixel(-13, -13) })));
    }
    amap.add(ov); if (ov.length) amap.setFitView(ov, false, [80, 80, 80, 80]);
  }

  // ---------- 结果 ----------
  function invalidate() {
    if (!state.results) return;
    state.results = null; $("#resultCard").hidden = true; $("#emptyCard").hidden = false;
    $("#ctaTitle").textContent = "重新计算聚点"; $("#ctaSub").textContent = "需求或出发地变了，再算一次";
    updateStepper();
  }
  function selectResult(i) {
    state.sel = i;
    $$(".res").forEach((el, j) => el.classList.toggle("sel", j === i));
    renderKpis(); drawMap();
  }
  function renderResults(quiet) {
    const R = state.results, req = state.req;
    $("#resultCard").hidden = false; $("#emptyCard").hidden = true;
    $("#resultHint").textContent = `${req.day} ${String(req.hour).padStart(2, "0")}:00 · ${D.CATEGORIES[req.cat].icon} ${req.cat} · ${MODES[req.mode]} · 从 ${R.cands.length} 个候选里挑出`;
    const maxT = Math.max(...R.top.flatMap((t) => t.times), 1);
    const C = 2 * Math.PI * 26;
    $("#results").innerHTML = R.top.map((t, i) => {
      const hours = Array.from({ length: 9 }, (_, k) => clamp(req.hour - 4 + k, 0, 23));
      const [lvl, cls] = crowdLvl(t.crowd), far = state.members[t.times.indexOf(t.max)].name;
      const why = [`最远的${far}也只要 ${t.max} 分钟`, `大家通勤都在 ${t.min}–${t.max} 分钟之间`, t.queue ? `到店预计排队 ${t.queue} 分钟，建议提前取号` : `那个时段基本不用排队`];
      return `<article class="res ${i === state.sel ? "sel" : ""}" data-sel="${i}" style="${quiet ? "animation:none" : ""}" tabindex="0">
        <div class="hd">
          <div style="min-width:0"><span class="tag ${i === 0 ? "best" : ""}">${i === 0 ? ICON("spark", "width:12px;height:12px") + " 最公平" : "备选 " + (i + 1)}</span>
            <h3>${D.CATEGORIES[t.v.cat].icon} ${esc(t.v.name)}</h3>
            <div class="meta"><span>${esc(t.v.area)}</span>${t.v.price ? `<span>¥${t.v.price}/人</span>` : ""}${t.v.rating ? `<span class="star">★ ${t.v.rating}</span>` : ""}</div></div>
          <div class="ring"><svg viewBox="0 0 62 62"><circle class="bgc" cx="31" cy="31" r="26"/><circle class="fg" cx="31" cy="31" r="26" stroke-dasharray="${C}" stroke-dashoffset="${quiet ? C * (1 - t.fair / 100) : C}" data-off="${C * (1 - t.fair / 100)}"/></svg>
            <div class="val"><div><b data-count="${t.fair}">${quiet ? t.fair : 0}</b><small>公平指数</small></div></div></div>
        </div>
        <div class="bars">${t.times.map((m, j) => `<div class="bar ${m === t.max ? "max" : ""}"><span class="d" style="background:${COLORS[j % COLORS.length]}">${esc(state.members[j].name.slice(0, 1))}</span><span class="n">${esc(state.members[j].name)}</span><span class="t"><i data-w="${(m / maxT) * 100}" style="background:${COLORS[j % COLORS.length]};${quiet ? `width:${(m / maxT) * 100}%` : ""}"></i></span><b>${m} 分</b></div>`).join("")}</div>
        <div>
          <div class="crowd-box">
            <div class="crowd-top"><span>${ICON("flame", "width:13px;height:13px;vertical-align:-2px")} 到店热度</span><span><b>${String(req.hour).padStart(2, "0")}:00</b> <span class="lvl ${cls}">${lvl}</span></span></div>
            <div class="crowd">${hours.map((hh) => `<i class="${hh === req.hour ? "now" : ""}" data-h="${Math.max(8, crowdAt(t.v, hh, req.day) * 100)}" style="${quiet ? `height:${Math.max(8, crowdAt(t.v, hh, req.day) * 100)}%` : ""}"></i>`).join("")}</div>
            <div class="crowd-x"><span>${hours[0]}:00</span><span>${hours[8]}:00</span></div>
          </div>
          <ul class="why">${why.map((w) => `<li>${ICON("check")}<span>${w}</span></li>`).join("")}</ul>
        </div>
      </article>`;
    }).join("");
    $$(".res").forEach((el) => { el.addEventListener("click", () => selectResult(+el.dataset.sel)); el.addEventListener("keydown", (e) => { if (e.key === "Enter") selectResult(+el.dataset.sel); }); });
    if (!quiet) requestAnimationFrame(() => requestAnimationFrame(() => {
      $$(".bar .t i").forEach((el, k) => setTimeout(() => (el.style.width = el.dataset.w + "%"), 120 + k * 25));
      $$(".crowd i").forEach((el, k) => setTimeout(() => (el.style.height = el.dataset.h + "%"), 300 + k * 18));
      $$(".ring .fg").forEach((el) => (el.style.strokeDashoffset = el.dataset.off));
      $$(".ring [data-count]").forEach((el) => countUp(el, +el.dataset.count, { dur: 1200 }));
    }));
    renderKpis(quiet);
  }
  function renderKpis(quiet) {
    const R = state.results, b = R.base, t = R.top[state.sel];
    const savedMax = b.max - t.max, savedSum = b.sum - t.sum;
    state.cmp = { savedMax, savedSum };
    const sign = (v) => (v > 0 ? "−" : v < 0 ? "+" : "");
    const kpi = (cls, icon, bg, fg, val, label) => `<div class="kpi ${cls}" style="${quiet ? "animation:none" : ""}"><div class="k-ic" style="background:${bg};color:${fg}">${ICON(icon, "width:16px;height:16px")}</div><b>${val}</b><span>${label}</span></div>`;
    $("#kpis").innerHTML =
      kpi("hero", "target", "", "", `<span data-c="${Math.abs(savedMax)}" data-p="${sign(savedMax)}">0</span><small>分钟</small>`, "最远的人少跑（对比约在发起人附近）") +
      kpi(savedSum > 0 ? "g" : "", "route", "#e7fbf6", "#10b981", `<span data-c="${Math.abs(savedSum)}" data-p="${sign(savedSum)}">0</span><small>分钟</small>`, "全员通勤总时长") +
      kpi(t.fair > b.fair ? "g" : "", "scale", "#eef3ff", "#2563ff", `${b.fair} → <span data-c="${t.fair}" data-p="">0</span>`, "公平指数") +
      kpi("", "clock", "#fff1ea", "#ff7a45", `<span data-c="${t.queue}" data-p="">0</span><small>分钟</small>`, "到店预计排队");
    $$("#kpis [data-c]").forEach((el) => countUp(el, +el.dataset.c, { dur: quiet ? 1 : 1000, fmt: (v) => el.dataset.p + Math.round(v) }));
  }

  // ---------- 计算 ----------
  async function solve() {
    if (state.members.length < 2) return toast("至少需要 2 个人", "users");
    const btn = $("#solveBtn"), loader = $("#loader"), stepEl = $("#loaderStep");
    btn.disabled = true; btn.classList.add("loading"); $("#ctaTitle").textContent = "正在计算…";
    if (window.innerWidth <= 980) $("#mapWrap").scrollIntoView({ behavior: "smooth", block: "center" });
    loader.classList.add("on");
    try {
      if (state.live) state.results = await solveLive((t) => (stepEl.textContent = t));
      else {
        const n = D.VENUES.filter((v) => v.cat === state.req.cat).length;
        for (const s of [`规划 ${state.members.length} 个人的路线…`, `评估 ${n} 个候选场所…`, `叠加 ${state.req.hour}:00 前后的到店热度…`, "计算每个地方的公平指数…"]) { stepEl.textContent = s; await sleep(reduceMotion ? 0 : 360); }
        state.results = solveDemo();
      }
      state.sel = 0; loader.classList.remove("on");
      renderResults(); drawMap(); updateStepper();
      $("#ctaTitle").textContent = "重新计算聚点"; $("#ctaSub").textContent = "改了需求或出发地后再算一次";
      setTimeout(() => $("#resultCard").scrollIntoView({ behavior: "smooth", block: "start" }), window.innerWidth <= 980 ? 900 : 350);
    } catch (e) { loader.classList.remove("on"); toast(e.message || String(e), "x"); $("#ctaTitle").textContent = "找到最公平的聚点"; }
    btn.disabled = false; btn.classList.remove("loading");
  }

  // ---------- 分享卡 & 邀请 ----------
  const inviteCode = () => "JD-" + (Math.abs([...JSON.stringify(state.members.map((m) => m.name + m.lng))].reduce((h, c) => (h * 31 + c.charCodeAt(0)) | 0, 7)) % 1e6).toString().padStart(6, "0");
  const encodeState = () => btoa(unescape(encodeURIComponent(JSON.stringify({ h: state.members[0].name, r: state.req, m: state.members.map(({ name, place, lng, lat, addr }) => ({ name, place, lng, lat, addr })) }))));
  const inviteLink = () => location.href.split("#")[0] + "#join=" + encodeState();
  function copy(text, ok) {
    const fallback = () => { const t = document.createElement("textarea"); t.value = text; document.body.appendChild(t); t.select(); document.execCommand("copy"); t.remove(); toast(ok); };
    (navigator.clipboard ? navigator.clipboard.writeText(text) : Promise.reject()).then(() => toast(ok)).catch(fallback);
  }
  function rr(c, x, y, w, h, r) { c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath(); }
  function drawCard() {
    const cv = $("#shareCanvas"), c = cv.getContext("2d"), t = state.results.top[state.sel], req = state.req, W2 = cv.width, H2 = cv.height;
    const F = '"PingFang SC","HarmonyOS Sans SC","Microsoft YaHei",sans-serif';
    let g = c.createLinearGradient(0, 0, W2, H2); g.addColorStop(0, "#0f1b33"); g.addColorStop(0.6, "#1e3a8a"); g.addColorStop(1, "#0e7490");
    c.fillStyle = g; c.fillRect(0, 0, W2, H2);
    [[640, 90, 160, 0.07], [80, 1000, 220, 0.06], [700, 760, 90, 0.05]].forEach(([x, y, r, a]) => { c.fillStyle = `rgba(255,255,255,${a})`; c.beginPath(); c.arc(x, y, r, 0, 7); c.fill(); });
    c.strokeStyle = "rgba(255,255,255,.12)"; c.lineWidth = 3; c.setLineDash([10, 12]);
    c.beginPath(); c.moveTo(-20, 200); c.quadraticCurveTo(300, 40, 760, 150); c.stroke(); c.setLineDash([]);
    g = c.createLinearGradient(50, 50, 110, 110); g.addColorStop(0, "#2563ff"); g.addColorStop(1, "#06b6d4");
    rr(c, 50, 52, 60, 60, 18); c.fillStyle = g; c.fill();
    c.fillStyle = "#fff"; c.beginPath(); c.arc(80, 83, 10, 0, 7); c.fill();
    [[64, 66], [96, 68], [68, 100]].forEach(([x, y]) => { c.beginPath(); c.arc(x, y, 5, 0, 7); c.globalAlpha = 0.85; c.fill(); c.globalAlpha = 1; });
    c.font = `800 40px ${F}`; c.fillText("聚点", 128, 96);
    c.font = `400 22px ${F}`; c.fillStyle = "rgba(255,255,255,.7)"; c.fillText("让每个人都不远", 220, 94);
    const X = 40, Y = 150, CW = W2 - 80, CH = 790;
    c.save(); c.shadowColor = "rgba(0,0,0,.35)"; c.shadowBlur = 40; c.shadowOffsetY = 18; rr(c, X, Y, CW, CH, 32); c.fillStyle = "#fff"; c.fill(); c.restore();
    c.fillStyle = "#64748b"; c.font = `500 24px ${F}`; c.fillText(`${req.day} ${String(req.hour).padStart(2, "0")}:00 · ${state.members.length} 人${req.cat}局`, 80, 212);
    c.fillStyle = "#0f1b33"; c.font = `800 42px ${F}`;
    let line1 = t.v.name, line2 = "";
    while (c.measureText(line1).width > 440 && line1.length > 1) { line2 = line1.slice(-1) + line2; line1 = line1.slice(0, -1); }
    c.fillText(line1, 80, 270); if (line2) c.fillText(line2, 80, 322);
    const metaY = line2 ? 366 : 314;
    c.fillStyle = "#64748b"; c.font = `400 22px ${F}`; c.fillText(`${t.v.area}${t.v.price ? " · ¥" + t.v.price + "/人" : ""}${t.v.rating ? " · ★ " + t.v.rating : ""}`, 80, metaY);
    const cx = 600, cy = 280, R = 70;
    c.lineWidth = 14; c.strokeStyle = "#eef2f9"; c.beginPath(); c.arc(cx, cy, R, 0, 7); c.stroke();
    g = c.createLinearGradient(cx - R, cy - R, cx + R, cy + R); g.addColorStop(0, "#2563ff"); g.addColorStop(1, "#06b6d4");
    c.strokeStyle = g; c.lineCap = "round"; c.beginPath(); c.arc(cx, cy, R, -Math.PI / 2, -Math.PI / 2 + (Math.PI * 2 * t.fair) / 100); c.stroke(); c.lineCap = "butt";
    c.fillStyle = "#0f1b33"; c.textAlign = "center"; c.font = `800 46px ${F}`; c.fillText(String(t.fair), cx, cy + 12);
    c.fillStyle = "#94a3b8"; c.font = `500 18px ${F}`; c.fillText("公平指数", cx, cy + 40); c.textAlign = "left";
    let hy = metaY + 34;
    if (state.cmp.savedMax > 0) {
      rr(c, 80, hy, CW - 80, 58, 16); c.fillStyle = "#e7fbf6"; c.fill();
      c.fillStyle = "#059669"; c.font = `700 23px ${F}`; c.fillText(`✓ 最远的人比约在发起人附近少跑 ${state.cmp.savedMax} 分钟`, 104, hy + 37);
      hy += 82;
    } else hy += 12;
    c.fillStyle = "#0f1b33"; c.font = `700 24px ${F}`; c.fillText(`每个人 ${t.min}–${t.max} 分钟到`, 80, hy + 10);
    const maxT = Math.max(...t.times), rowH = Math.min(58, (Y + CH - 190 - hy) / t.times.length);
    t.times.forEach((m, j) => {
      const y = hy + 56 + j * rowH, col = COLORS[j % COLORS.length];
      c.fillStyle = col; c.beginPath(); c.arc(100, y, 20, 0, 7); c.fill();
      c.fillStyle = "#fff"; c.font = `800 19px ${F}`; c.textAlign = "center"; c.fillText(state.members[j].name.slice(0, 1), 100, y + 7); c.textAlign = "left";
      c.fillStyle = "#334155"; c.font = `500 20px ${F}`; c.fillText(state.members[j].name.slice(0, 5), 132, y + 7);
      rr(c, 232, y - 8, 340, 16, 8); c.fillStyle = "#f0f3fa"; c.fill();
      rr(c, 232, y - 8, Math.max(16, (340 * m) / maxT), 16, 8); c.fillStyle = col; c.fill();
      c.fillStyle = m === t.max ? "#ff7a45" : "#0f1b33"; c.font = `700 20px ${F}`; c.fillText(m + " 分", 590, y + 7);
    });
    const by = Y + CH - 130;
    c.strokeStyle = "#e2e8f0"; c.lineWidth = 2; c.setLineDash([8, 8]); c.beginPath(); c.moveTo(80, by); c.lineTo(W2 - 80, by); c.stroke(); c.setLineDash([]);
    c.fillStyle = "#64748b"; c.font = `500 20px ${F}`; c.fillText("打开「聚点」输入邀请码，加上你的出发地", 80, by + 44);
    rr(c, 80, by + 62, 300, 52, 14); g = c.createLinearGradient(80, 0, 380, 0); g.addColorStop(0, "#eef3ff"); g.addColorStop(1, "#e6fbf8"); c.fillStyle = g; c.fill();
    c.fillStyle = "#2563ff"; c.font = `800 30px ${F}`; c.fillText(inviteCode(), 100, by + 99);
    c.fillStyle = "rgba(255,255,255,.85)"; c.font = `600 24px ${F}`; c.textAlign = "center";
    c.fillText("一句话约人，谁都不远", W2 / 2, 1010);
    c.fillStyle = "rgba(255,255,255,.55)"; c.font = `400 18px ${F}`;
    c.fillText(state.live ? "基于高德实时 POI 与路线规划计算" : "示例数据演示 · 接入高德 Key 后实时计算", W2 / 2, 1048); c.textAlign = "left";
  }
  function shareMsg() {
    const t = state.results.top[state.sel], req = state.req, far = state.members[t.times.indexOf(t.max)].name;
    return `【聚点】${req.day} ${req.hour}:00 ${req.cat}局定啦！\n📍 ${t.v.name}（${t.v.area}）\n🚇 大家${MODES[req.mode]}都在 ${t.min}–${t.max} 分钟内，最远的${far}也只要 ${t.max} 分钟\n⚖️ 公平指数 ${t.fair}${state.cmp.savedMax > 0 ? `，比约在发起人附近少让最远的人跑 ${state.cmp.savedMax} 分钟` : ""}\n${t.queue ? `⏳ 那个点预计排队 ${t.queue} 分钟，建议提前取号` : "✅ 那个时段不怎么排队"}\n👉 点开看各自路线 / 改出发地：${inviteLink()}`;
  }
  function openModal(id) { $("#" + id).classList.add("on"); document.body.style.overflow = "hidden"; }
  function closeModal(id) { $("#" + id).classList.remove("on"); document.body.style.overflow = ""; }
  function openShare() {
    if (!state.results) return;
    drawCard(); $("#shareMsg").value = shareMsg(); openModal("shareModal");
    const fp = JSON.parse(localStorage.getItem("jd_fp") || '{"n":0,"s":0}');
    fp.n += 1; fp.s += Math.max(0, state.cmp.savedSum); localStorage.setItem("jd_fp", JSON.stringify(fp)); renderFootprint(true);
  }
  function renderFootprint(anim) {
    const fp = JSON.parse(localStorage.getItem("jd_fp") || '{"n":0,"s":0}');
    $("#footprint").innerHTML = `${ICON("spark", "width:14px;height:14px;color:#2563ff")}聚点足迹 <b data-v="${fp.n}">${fp.n}</b> 次 · 为朋友省 <b data-v="${fp.s}">${fp.s}</b> 分钟`;
    if (anim) $$("#footprint b").forEach((el) => countUp(el, +el.dataset.v, { from: 0, dur: 800 }));
  }
  function tryJoin() {
    const m = location.hash.match(/#join=(.+)$/);
    if (!m) return false;
    try {
      const o = JSON.parse(decodeURIComponent(escape(atob(m[1]))));
      state.req = { ...state.req, ...o.r }; state.members = o.m;
      $("#joinHost").textContent = o.h; $("#joinbar").hidden = false;
      return true;
    } catch (e) { return false; }
  }
  function updateStepper() {
    const s = state.results ? 3 : state.touched ? 2 : 1;
    [1, 2, 3].forEach((i) => { const el = $("#st" + i); el.classList.toggle("on", i === s); el.classList.toggle("done", i < s); });
  }

  // ---------- 模式切换 ----------
  function moveKnob() { const on = $(".seg button.on"), k = $("#segKnob"); k.style.left = on.offsetLeft + "px"; k.style.width = on.offsetWidth + "px"; }
  async function setLive(on) {
    if (on && !state.cfg.key) { openSettings(); return; }
    state.live = on; state.results = null; $("#resultCard").hidden = true; $("#emptyCard").hidden = false;
    $("#modeLive").classList.toggle("on", on); $("#modeDemo").classList.toggle("on", !on); moveKnob();
    $("#svgMap").style.display = on ? "none" : ""; $("#amap").style.display = on ? "block" : "none";
    $("#maptip").innerHTML = `<span class="live-dot"></span>${on ? "高德实时 · " + esc(city()) : "示例数据 · 深圳"}`;
    $("#mapHint").hidden = on;
    state.members.forEach((m) => (m.geo = null));
    renderMembers(); updateStepper();
    if (on) { try { await loadAMap(); drawMap(); } catch (e) { toast(e.message, "x"); setLive(false); } }
    else drawMap();
  }
  function openSettings() { $("#amapKey").value = state.cfg.key || ""; $("#amapSec").value = state.cfg.sec || ""; $("#amapCity").value = city(); openModal("settingsModal"); }

  // ---------- 绑定 ----------
  $("#nl").addEventListener("input", () => onNLInput());
  $("#addMember").onclick = () => {
    if (state.members.length >= 8) return toast("最多 8 人一起算", "users");
    state.members.push(newMember(state.members.length)); state.justAdded = state.active = state.members.length - 1;
    state.req.people = state.members.length; state.touched = true;
    renderChips(["people"]); renderMembers(); invalidate(); drawMap();
    const inp = $$(".member .nm")[state.active]; if (inp) { inp.focus(); inp.select(); }
  };
  $("#inviteBtn").onclick = () => copy(inviteLink(), "邀请链接已复制，发到群里吧");
  $("#solveBtn").onclick = solve;
  $("#shareBtn").onclick = openShare;
  $("#openAmap").onclick = () => {
    const t = state.results && state.results.top[state.sel]; if (!t) return;
    window.open(`https://uri.amap.com/marker?position=${t.v.lng},${t.v.lat}&name=${encodeURIComponent(t.v.name)}&src=judian&coordinate=gaode&callnative=1`, "_blank", "noopener");
    if (!state.live) toast("示例场所为模拟数据，高德地图中显示的是该位置", "nav");
  };
  $("#copyMsg").onclick = () => copy($("#shareMsg").value, "文案已复制，粘贴到群聊就行");
  $("#dlCard").onclick = () => { const a = document.createElement("a"); a.download = "聚点分享卡.png"; a.href = $("#shareCanvas").toDataURL("image/png"); a.click(); toast("分享卡已保存", "download"); };
  $("#joinBtn").onclick = () => {
    if (state.members.length >= 8) return toast("这个聚会已经满 8 人了", "users");
    const i = state.members.length; state.members.push({ ...newMember(i), name: "新朋友" });
    state.req.people = state.members.length; state.active = state.justAdded = i; state.touched = true;
    renderChips(["people"]); renderMembers(); drawMap(); $("#joinbar").hidden = true;
    toast("改个名字，再选或点地图设置你的出发地", "pin");
    const inp = $$(".member .nm")[i]; if (inp) { inp.focus(); inp.select(); }
  };
  $("#modeDemo").onclick = () => setLive(false);
  $("#modeLive").onclick = () => setLive(true);
  $("#openSettings").onclick = openSettings;
  $("#saveSettings").onclick = () => {
    state.cfg = { key: $("#amapKey").value.trim(), sec: $("#amapSec").value.trim(), city: $("#amapCity").value.trim() || "深圳" };
    localStorage.setItem("jd_cfg", JSON.stringify(state.cfg)); AMapReady = null; closeModal("settingsModal");
    if (state.cfg.key) setLive(true);
  };
  $$("[data-close]").forEach((b) => b.addEventListener("click", () => closeModal(b.dataset.close)));
  $$(".modal").forEach((m) => m.addEventListener("click", (e) => { if (e.target === m) closeModal(m.id); }));
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") $$(".modal.on").forEach((m) => closeModal(m.id)); });
  document.addEventListener("pointerdown", (e) => {
    const b = e.target.closest(".btn,.cta"); if (!b || reduceMotion) return;
    const r = b.getBoundingClientRect(), s = Math.max(r.width, r.height), sp = document.createElement("span");
    sp.className = "ripple"; sp.style.cssText = `width:${s}px;height:${s}px;left:${e.clientX - r.left - s / 2}px;top:${e.clientY - r.top - s / 2}px`;
    b.appendChild(sp); setTimeout(() => sp.remove(), 650);
  });
  window.addEventListener("resize", moveKnob);

  // ---------- 启动 ----------
  if (!tryJoin()) { state.req = parseNL($("#nl").value); syncMembers(); } else renderMembers();
  renderPresets(); renderChips(); renderFootprint(); drawMap(); updateStepper();
  requestAnimationFrame(moveKnob);
})();
