// 三个玩法的新界面（手机优先）
// 城市探索：附近地图 + 探索点位（已探索/未探索）→ 点开看详情、人流估计、照片视频、大家的评价；去过可以发、点赞、关注
// 聚会选点：跟 AI 对话，按说的内容推荐游玩路线并画在地图上
// 找搭子：地图上标「想去哪、什么时间」，看别人的标记，点开直接聊天
(function () {
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const UI = window.JD_UI, Q = window.JD_QUEST, E = window.JD_EXPLORE, AI = window.JD_AI, D = window.JD_DATA, SOC = window.JD_SOC, AM = window.JD_AMAP;
  const esc = UI.esc, toast = UI.toast;
  const cfg = () => JSON.parse(localStorage.getItem("jd_cfg") || "{}");
  const EMO = { sight: "🏛️", cafe: "☕", fun: "🎡", shop: "🛍️", food: "🍜" };
  const TEAM = [{ c: "#2563ff" }, { c: "#ff7a45" }];
  const ago = (t) => { const m = (Date.now() - t) / 6e4; return m < 1 ? "刚刚" : m < 60 ? `${m | 0} 分钟前` : m < 1440 ? `${(m / 60) | 0} 小时前` : `${(m / 1440) | 0} 天前`; };
  const av = (u) => UI.avatar(u.av);
  const stars = (n) => "★★★★★".slice(0, n) + "☆☆☆☆☆".slice(0, 5 - n);
  const V = { mode: "explore", busy: false };

  // ---------- 通用底部弹层 ----------
  const sheet = $("#sheet"), sheetC = $("#sheetC");
  function openSheet(html, mount, tall) {
    sheetC.innerHTML = html; sheet.hidden = false; sheet.classList.toggle("tall", !!tall);
    requestAnimationFrame(() => sheet.classList.add("on")); sheetC.scrollTop = 0; mount && mount(sheetC);
  }
  function closeSheet() { sheet.classList.remove("on"); setTimeout(() => { if (!sheet.classList.contains("on")) sheet.hidden = true; }, 300); $$("video", sheetC).forEach((v) => v.pause()); }
  $(".bs-bg", sheet).onclick = closeSheet;
  let sy = null; $(".bs-h", sheet).addEventListener("pointerdown", (e) => (sy = e.clientY));
  addEventListener("pointerup", (e) => { if (sy != null && e.clientY - sy > 60) closeSheet(); sy = null; });

  // ---------- 布局：视图夹在顶栏和底栏之间 ----------
  function measure() {
    const tb = $(".topbar").getBoundingClientRect().height, bb = $("#mBottom").getBoundingClientRect().height;
    document.documentElement.style.setProperty("--tb", tb + "px"); document.documentElement.style.setProperty("--bb", bb + "px");
  }
  new ResizeObserver(measure).observe($("#mBottom")); new ResizeObserver(measure).observe($(".topbar"));

  // =====================================================================
  // 城市探索
  // =====================================================================
  const EX = { ai: +(localStorage.getItem("jd_ex_area") || 0) % E.areas.length, sets: [], pois: [], me: null, onlyNew: false, onlyFol: false, hit: null };
  const A0 = E.areas[EX.ai];
  const exMap = JD_MAP.tiles($("#exMap"), { lng: A0.lng, lat: A0.lat, zoom: 16, refZ: 16, pinK: 0.4, hideZ: 12, farZ: 13.5, onMarker: (m) => m.poi && openPlace(m.poi), onTap: () => { if (EX.hit) { EX.hit = null; drawExplore(); } }, onMove: hud });
  const pickPois = (all) => {
    const BAD = /培训|网吧|棋牌|写字楼|公司|医院|诊所|酒店|宾馆|停车|售楼|中介|银行|学校|幼儿园|内部设施|购物相关|餐饮相关/;
    const ok = all.filter((p) => !BAD.test(p.type || "") && (p.rating || 0) >= 3.8);
    const out = []; Object.keys(EMO).forEach((c) => out.push(...ok.filter((p) => p.cat === c).sort((a, b) => Q.quality(b) - Q.quality(a)).slice(0, 9)));
    return out;
  };
  // 已加载的点位集合：3 个高德实测快照片区 + 在实时模式下加载过的「这一片」
  function addSet(a, live) {
    const id = live ? `live-${a.lng.toFixed(3)},${a.lat.toFixed(3)}` : a.name;
    if (EX.sets.some((s) => s.id === id)) return;
    EX.sets.push({ id, name: a.name, lng: a.lng, lat: a.lat, live });
    const seen = new Set(EX.pois.map((p) => p.id)); pickPois(a.pois).forEach((p) => !seen.has(p.id) && EX.pois.push(p));
  }
  E.areas.forEach((a) => addSet(a, false));
  // 把视图对准一个示例片区：按这一片的点位取景
  const goArea = (a) => { const ps = EX.pois.filter((p) => Q.meters(a, p) < 1500); ps.length ? exMap.fit(ps, 40, 16.3) : exMap.setView(a.lng, a.lat, 16); };
  const nearestSet = (pt) => EX.sets.map((s) => ({ s, d: Q.meters(pt, s) })).sort((x, y) => x.d - y.d)[0];
  function drawExplore() {
    const vis = SOC.S.visited, fol = {};
    EX.pois.forEach((p) => { const f = SOC.followedAt(p); if (f.length) fol[p.id] = f; });
    EX.fol = fol;
    const list = EX.pois.filter((p) => (!EX.onlyNew || !vis[p.id]) && (!EX.onlyFol || fol[p.id]));
    const pins = list.map((p) => { const done = !!vis[p.id], dim = EX.hit && !EX.hit.has(p.id), f = fol[p.id];
      return { lng: p.lng, lat: p.lat, poi: p, cls: `pm ${done ? "done" : "new"}${f ? " fol" : ""}${dim ? " dim" : ""}${EX.hit && !dim ? " hit" : ""}`,
        html: `<span class="pm-c">${done ? "✓" : EMO[p.cat] || "📍"}</span>${f ? `<i class="pm-f">${f.slice(0, 2).map((u) => `<img src="${av(u)}" alt="">`).join("")}${f.length}</i>` : ""}<b class="pm-n">${esc(p.name.replace(/[(（].*$/, ""))}</b>` }; });
    if (EX.me) pins.push({ lng: EX.me.lng, lat: EX.me.lat, cls: "me", fixed: 1, html: "<i></i>" });
    exMap.setPins(pins); hud();
  }
  // 地图挪动后：左上角显示这一片的名字，右上角是「这一片」的探索进度
  function hud() {
    const c = exMap.center, b = exMap.bounds(), vis = SOC.S.visited, n0 = nearestSet(c);
    const inView = EX.pois.filter((p) => p.lng > b.minLng && p.lng < b.maxLng && p.lat > b.minLat && p.lat < b.maxLat);
    const here = n0 && n0.d < 1800 ? n0.s : null;
    $("#exArea").innerHTML = `<span class="live-dot"></span>${esc(here ? here.name : EX.me && Q.meters(c, EX.me) < 1500 ? "我附近" : "地图")}<small>${here ? (here.live ? "高德实时" : "高德实测快照") : "高德实时地图"}</small>`;
    const n = inView.filter((p) => vis[p.id]).length, t = inView.length;
    $("#exProg").innerHTML = `<span class="xring" style="--p:${t ? (n / t) * 100 : 0}"></span><span><b>这一片 ${n}/${t}</b><small>${EX.onlyNew ? "只看未探索 · 点一下看全部" : "已探索 · 点一下只看未探索"}</small></span>`;
    const fu = [...new Set(Object.values(EX.fol || {}).flat())], fp = Object.keys(EX.fol || {}).length;
    const fb = $("#exFol"); fb.hidden = !fp; fb.classList.toggle("on", EX.onlyFol);
    fb.innerHTML = `<span class="avs">${fu.slice(0, 3).map((u) => `<img src="${av(u)}" alt="">`).join("")}</span>${EX.onlyFol ? `只看关注的人去过 · ${fp} 处` : `关注的人去过 ${fp} 处`}`;
    const far = !here && exMap.zoom >= 12.5;
    const hb = $("#exHere"); hb.hidden = !far; hb.textContent = cfg().webKey ? "🔍 加载这一片的地点" : `这一片还没有点位 · 去${E.areas[EX.ai].name}看看`;
  }
  $("#exProg").onclick = () => { EX.onlyNew = !EX.onlyNew; drawExplore(); };
  $("#exFol").onclick = () => {
    EX.onlyFol = !EX.onlyFol; EX.hit = null; drawExplore();
    if (EX.onlyFol) { const ps = EX.pois.filter((p) => EX.fol[p.id]), c = exMap.center, near = ps.filter((p) => Q.meters(c, p) < 2500); exMap.fit(near.length ? near : ps, 70, 16.5); toast("粉色标记 = 你关注的人去过，数字是几个人", "check"); }
  };
  $("#exHere").onclick = async () => {
    if (!cfg().webKey) return goArea(E.areas[EX.ai]);
    const c = exMap.center, hb = $("#exHere"); hb.textContent = "加载中…"; hb.disabled = true;
    try { addSet(await liveArea(c.lng, c.lat), true); drawExplore(); toast("已加载这一片的高德实时地点", "check"); } catch (e) { toast("高德取数没成功：" + e.message, "x"); }
    hb.disabled = false; hud();
  };
  $("#exArea").onclick = () => {
    EX.ai = (EX.ai + 1) % E.areas.length; localStorage.setItem("jd_ex_area", EX.ai);
    const a = E.areas[EX.ai]; goArea(a); toast(`去「${a.name}」`, "pin");
  };
  async function locate(user) {
    if (!navigator.geolocation) return user && toast("这个浏览器拿不到位置", "x");
    const pos = await new Promise((ok) => navigator.geolocation.getCurrentPosition(ok, () => ok(null), { enableHighAccuracy: true, timeout: 8000, maximumAge: 60000 }));
    if (!pos) return user && toast("没拿到位置：请允许定位，或者先看示例片区", "pin");
    const [lng, lat] = JD_EXPLORE_UI.wgs2gcj(pos.coords.longitude, pos.coords.latitude);
    EX.me = { lng, lat }; drawExplore(); exMap.setView(lng, lat, 16);
    const near = nearestSet(EX.me);
    if (near.d < 1500) return toast(`你在「${near.s.name}」附近`, "pin");
    if (cfg().webKey) { try { addSet(await liveArea(lng, lat), true); drawExplore(); return toast("已显示你附近的高德实时地点", "pin"); } catch (e) { return toast("高德取数没成功：" + e.message, "x"); } }
    toast(`你附近还没有离线点位（最近的示例片区「${near.s.name}」在 ${(near.d / 1000).toFixed(1)} 公里外）。在菜单里接入高德 Key 就能加载身边的地点`, "pin");
  }
  addEventListener("jd:follow", () => drawExplore());
  const GROUPS = { sight: "110000|140100|140200|140400|140500|140600", cafe: "050500|050800|050900", fun: "080300|080500|080600", shop: "061205|060900|061000", food: "050100|050200|050300" };
  async function liveArea(lng, lat) {
    const key = cfg().webKey, pois = [];
    for (const [cat, types] of Object.entries(GROUPS)) {
      const t = performance.now(), u = `https://restapi.amap.com/v5/place/around?${new URLSearchParams({ key, location: `${lng.toFixed(6)},${lat.toFixed(6)}`, radius: 1200, types, show_fields: "business,photos", page_size: 25 })}`;
      const j = await fetch(u).then((r) => r.json());
      AM.record("around", { types, radius: 1200 }, j.status === "1" ? "成功" : "失败：" + j.info, performance.now() - t, (j.pois || []).length, true, { api: "REST /v5/place/around", mcp: "maps_around_search" });
      if (j.status !== "1") throw new Error(j.info);
      (j.pois || []).forEach((p) => { const [a, b] = p.location.split(",").map(Number), bz = p.business || {};
        pois.push({ id: p.id, name: p.name, cat, type: p.type, lng: a, lat: b, rating: +bz.rating || null, cost: +bz.cost || null, open: bz.opentime_today || bz.opentime_week || "", photo: (p.photos && p.photos[0] && p.photos[0].url) || "", photos: (p.photos || []).map((x) => x.url), addr: p.address || "" }); });
      await new Promise((r) => setTimeout(r, 340));
    }
    return { id: "live", name: "我附近", lng, lat, pois };
  }

  // ---- 人流估计：按地点类型和时段推算（不是实时客流）----
  const PEAK = { food: [[12, 1.4, 1], [18.5, 1.6, 1]], cafe: [[15, 2.6, 1], [10.5, 1.6, 0.5]], sight: [[15, 2.8, 1], [10, 1.8, 0.7]], fun: [[20, 2.4, 1], [15, 2, 0.6]], shop: [[19, 2.6, 1], [14, 2, 0.7]] };
  function crowd(p) {
    const wk = [0, 6].includes(new Date().getDay()) ? 1.2 : 1, pk = PEAK[p.cat] || PEAK.sight;
    return Array.from({ length: 24 }, (_, h) => { const o = Q.openAt(p.open, h); if (o === false) return 0;
      return Math.min(1, (0.05 + pk.reduce((t, [c, w, a]) => t + a * Math.exp(-((h - c) ** 2) / (2 * w * w)), 0)) * wk * (0.75 + ((p.rating || 4.2) - 3.8) * 0.4)); });
  }
  function openPlace(p) {
    const vis = SOC.S.visited[p.id], fo = SOC.followedAt(p), posts = SOC.postsOf(p).sort((a, b) => !!SOC.S.follow[b.user] - !!SOC.S.follow[a.user]), cr = crowd(p), h = new Date().getHours(), now = cr[h];
    const lvl = now === 0 ? "现在没营业" : now < 0.35 ? "现在人少" : now < 0.7 ? "现在人适中" : "现在比较忙";
    const photos = [...(p.photos && p.photos.length ? p.photos : p.photo ? [p.photo] : [])];
    openSheet(`
      <div class="pl-ph">${photos.map((u, i) => `<img src="${esc(u)}" data-f="a${i}" alt="" onerror="this.remove()">`).join("")}<span class="pl-mine"></span>${photos.length ? "" : `<div class="pl-noph">${EMO[p.cat] || "📍"}</div>`}</div>
      <div class="pl-h"><div><h3>${esc(p.name)}</h3><p>${Q.CAT[p.cat] || "地点"}${p.rating ? ` · <b class="st">★ ${p.rating}</b>` : ""}${p.cost ? ` · 人均 ¥${p.cost}` : ""}${p.open ? ` · ${esc(p.open)}` : ""}</p>${p.addr ? `<small>${esc(p.addr)}</small>` : ""}</div>
        <span class="pl-tag ${vis ? "done" : ""}">${vis ? "✓ 已探索" : "未探索"}</span></div>
      ${fo.length ? `<div class="pl-fol"><span class="avs">${fo.map((u) => `<img src="${av(u)}" alt="">`).join("")}</span>你关注的 ${fo.map((u) => esc(u.name)).join("、")} 去过</div>` : ""}
      <div class="pl-crowd"><div class="pl-ch"><b>人流估计</b><span>${lvl}</span></div>
        <div class="cbars">${cr.map((v, i) => `<i class="${i === h ? "now" : ""}" style="--v:${Math.max(0.04, v)}"></i>`).join("")}</div>
        <div class="pl-ax"><span>0点</span><span>6</span><span>12</span><span>18</span><span>24</span></div>
        <small>按地点类型、营业时间和评分估算，不是实时客流</small></div>
      <div class="pl-act"><button class="btn primary" id="plPost">${vis ? "再发一条" : "我去过，发一条"}</button><a class="btn ghost" href="https://uri.amap.com/marker?position=${p.lng},${p.lat}&name=${encodeURIComponent(p.name)}&coordinate=gaode&callnative=1" target="_blank" rel="noopener">导航</a></div>
      <h4 class="pl-sub">大家怎么说 <small>${posts.length} 条 · 示例用户为演示数据，你发的存在本机</small></h4>
      <div class="pl-posts">${posts.map(postHTML).join("") || `<p class="pl-empty">还没有人说过，去过的话做第一个</p>`}</div>`,
    (c) => {
      $("#plPost", c).onclick = () => compose(p);
      bindPosts(c, p);
      $$(".pl-ph img", c).forEach((im) => im.onclick = () => openFeed(p, im.dataset.f));
      // 自己发过的照片视频也放进顶部相册
      const mine = SOC.S.posts.filter((x) => x.poi === p.id && x.media.length);
      Promise.all(mine.flatMap((x) => x.media.map(async (m) => ({ m, u: await SOC.mediaURL(m.id), x })))).then((arr) => {
        $(".pl-mine", c).outerHTML = arr.map(({ m, u, x }) => m.type === "video" ? `<video src="${u}" data-f="${x.id}:${m.id}" muted playsinline></video>` : `<img src="${u}" data-f="${x.id}:${m.id}" alt="">`).join("");
        $$(".pl-ph [data-f]", c).forEach((im) => im.onclick = () => openFeed(p, im.dataset.f));
        $(".pl-noph", c) && arr.length && $(".pl-noph", c).remove();
      });
    }, true);
  }
  function postHTML(x) {
    const u = SOC.user(x.user), liked = !!SOC.S.liked[x.id], fo = !!SOC.S.follow[u.id];
    return `<div class="po" data-id="${x.id}"><img class="po-av" src="${av(u)}" alt="">
      <div class="po-b"><div class="po-h"><b>${esc(u.name)}</b>${fo ? `<span class="pf-tag">关注</span>` : ""}${x.demo ? "<em>示例</em>" : ""}${u.me ? "" : `<button class="fo ${fo ? "on" : ""}" data-u="${u.id}">${fo ? "已关注" : "+ 关注"}</button>`}</div>
        <div class="po-s">${stars(x.stars || 4)}</div><p>${esc(x.text)}</p>
        ${x.media.length ? `<div class="po-m">${x.media.map((m) => `<span class="po-th" data-f="${x.id}:${m.id}" data-m="${m.id}" data-t="${m.type}"></span>`).join("")}</div>` : ""}
        <div class="po-f"><span>${ago(x.ts)}</span><button class="lk ${liked ? "on" : ""}" data-id="${x.id}">♥ <span>${SOC.likes(x)}</span></button></div></div></div>`;
  }
  function bindPosts(c, p) {
    $$(".lk", c).forEach((b) => b.onclick = () => { const on = SOC.like(b.dataset.id), x = findPost(p, b.dataset.id); b.classList.toggle("on", on); b.querySelector("span").textContent = SOC.likes(x); b.classList.add("pop"); setTimeout(() => b.classList.remove("pop"), 400); });
    $$(".fo", c).forEach((b) => b.onclick = () => { const on = SOC.follow(b.dataset.u); $$(`.fo[data-u="${b.dataset.u}"]`, c).forEach((x) => { x.classList.toggle("on", on); x.textContent = on ? "已关注" : "+ 关注"; }); toast(on ? `已关注 ${SOC.user(b.dataset.u).name}` : "已取消关注", on ? "check" : "x"); });
    $$(".po-th", c).forEach(async (t) => { const u = await SOC.mediaURL(t.dataset.m); t.innerHTML = t.dataset.t === "video" ? `<video src="${u}" muted playsinline></video><i>▶</i>` : `<img src="${u}" alt="">`; t.onclick = () => openFeed(p, t.dataset.f); });
  }
  const findPost = (p, id) => SOC.postsOf(p).find((x) => x.id === id);

  // ---- 像抖音一样上下滑的全屏浏览 ----
  async function openFeed(p, start) {
    const items = (p.photos && p.photos.length ? p.photos : p.photo ? [p.photo] : []).map((u, i) => ({ key: "a" + i, type: "image", src: u, credit: "高德地图 · 商家图片" }));
    for (const x of SOC.postsOf(p)) for (const m of x.media) items.push({ key: `${x.id}:${m.id}`, type: m.type, src: await SOC.mediaURL(m.id), post: x });
    if (!items.length) return;
    const f = $("#feed");
    f.innerHTML = `<button class="fd-x" aria-label="关闭">✕</button>` + items.map((it) => {
      const x = it.post, u = x && SOC.user(x.user), fo = u && SOC.S.follow[u.id];
      return `<section class="fd" data-k="${it.key}">${it.type === "video" ? `<video src="${it.src}" loop playsinline></video>` : `<img src="${esc(it.src)}" alt="">`}
        <div class="fd-r">${u ? `<div class="fd-av"><img src="${av(u)}" alt="">${u.me ? "" : `<button class="fd-fo ${fo ? "on" : ""}" data-u="${u.id}">${fo ? "✓" : "+"}</button>`}</div>
          <button class="fd-lk ${SOC.S.liked[x.id] ? "on" : ""}" data-id="${x.id}"><b>♥</b><span>${SOC.likes(x)}</span></button>` : ""}</div>
        <div class="fd-t"><b>${u ? "@" + esc(u.name) : esc(it.credit)}</b><p>${x ? esc(x.text) : ""}</p><small>📍 ${esc(p.name)}</small></div><i class="fd-heart">♥</i></section>`;
    }).join("");
    f.hidden = false; requestAnimationFrame(() => f.classList.add("on"));
    const sec = $(`.fd[data-k="${CSS.escape(start || "")}"]`, f); if (sec) f.scrollTop = sec.offsetTop;
    const like = (b, force) => { const id = b.dataset.id; if (force && SOC.S.liked[id]) return; const on = SOC.like(id); b.classList.toggle("on", on); b.querySelector("span").textContent = SOC.likes(findPost(p, id)); };
    $$(".fd-lk", f).forEach((b) => b.onclick = () => like(b));
    $$(".fd-fo", f).forEach((b) => b.onclick = () => { const on = SOC.follow(b.dataset.u); $$(`.fd-fo[data-u="${b.dataset.u}"]`, f).forEach((x) => { x.classList.toggle("on", on); x.textContent = on ? "✓" : "+"; }); toast(on ? "已关注" : "已取消关注", on ? "check" : "x"); });
    $$(".fd", f).forEach((s) => { let t = 0; s.addEventListener("click", (e) => { if (e.target.closest("button")) return; const n = Date.now(); if (n - t < 300) { const b = $(".fd-lk", s); if (b) { like(b, true); const h = $(".fd-heart", s); h.classList.remove("go"); void h.offsetWidth; h.classList.add("go"); } } else { const v = $("video", s); if (v) v.paused ? v.play() : v.pause(); } t = n; }); });
    const io = new IntersectionObserver((es) => es.forEach((e) => { const v = $("video", e.target); if (v) e.isIntersecting ? v.play().catch(() => {}) : v.pause(); }), { root: f, threshold: 0.6 });
    $$(".fd", f).forEach((s) => io.observe(s));
    $(".fd-x", f).onclick = () => { io.disconnect(); $$("video", f).forEach((v) => v.pause()); f.classList.remove("on"); setTimeout(() => { f.hidden = true; f.innerHTML = ""; }, 250); openPlace(p); };
  }
  function compose(p) {
    let st = 5, files = [];
    openSheet(`<div class="cp"><div class="cp-h"><button class="cp-back">‹</button><b>${esc(p.name)}</b></div>
      <div class="cp-st">${[1, 2, 3, 4, 5].map((i) => `<button data-s="${i}" class="on">★</button>`).join("")}<span>很棒</span></div>
      <textarea id="cpT" rows="4" maxlength="300" placeholder="说说这里怎么样：好不好玩、人多不多、适合几个人来…"></textarea>
      <div class="cp-m" id="cpM"><label class="cp-add">＋<small>照片/视频</small><input type="file" accept="image/*,video/*" multiple hidden id="cpF"></label></div>
      <button class="btn primary cp-go" id="cpGo">发布，并标记为已探索</button><small class="cp-note">内容先保存在这台手机上</small></div>`, (c) => {
      const W = ["", "不推荐", "一般", "还行", "不错", "很棒"];
      $$(".cp-st button", c).forEach((b) => b.onclick = () => { st = +b.dataset.s; $$(".cp-st button", c).forEach((x) => x.classList.toggle("on", +x.dataset.s <= st)); $(".cp-st span", c).textContent = W[st]; });
      $("#cpF", c).onchange = (e) => {
        for (const f of e.target.files) { if (files.length >= 6) break; if (f.size > 80e6) { toast("单个文件请小于 80MB", "x"); continue; } files.push(f);
          const u = URL.createObjectURL(f), el = document.createElement("span"); el.className = "cp-th"; el.innerHTML = f.type.startsWith("video") ? `<video src="${u}" muted></video><i>▶</i>` : `<img src="${u}" alt="">`; $(".cp-add", c).before(el); }
        e.target.value = "";
      };
      $(".cp-back", c).onclick = () => openPlace(p);
      $("#cpGo", c).onclick = async () => {
        const text = $("#cpT", c).value.trim(); if (!text && !files.length) return toast("写一句或者传张照片吧", "spark");
        $("#cpGo", c).disabled = true;
        try { await SOC.post(p, { text: text || "打卡 ✓", stars: st, files }); } catch (e) { $("#cpGo", c).disabled = false; return toast("保存失败：" + e.message, "x"); }
        drawExplore(); openPlace(p); toast("已发布，这里点亮了 ✓", "check");
      };
    }, true);
  }
  function exploreSearch(text) {
    const KW = { cafe: /咖啡|甜品|奶茶|喝|坐/, food: /吃|饭|餐|火锅|美食|小吃/, fun: /玩|游戏|密室|电玩|KTV|娱乐/, shop: /逛|买|街|商场|文创/, sight: /景点|拍照|公园|博物馆|古|看/ };
    const cats = Object.keys(KW).filter((c) => KW[c].test(text));
    const words = text.replace(/附近|有没有|哪里|什么|好玩的|想|找|去|一下|的/g, " ").split(/[\s，,。]+/).filter((w) => w.length >= 2);
    const c0 = exMap.center, hit = EX.pois.filter((p) => Q.meters(c0, p) < 3000).filter((p) => cats.includes(p.cat) || words.some((w) => p.name.includes(w) || (p.type || "").includes(w)));
    if (!hit.length) return toast(`这片没找到和「${text}」有关的点`, "pin");
    EX.hit = new Set(hit.map((p) => p.id)); EX.onlyNew = false; EX.onlyFol = false; drawExplore(); exMap.fit(hit, 80, 17);
    toast(`找到 ${hit.length} 个，点空白处取消筛选`, "check");
  }

  // =====================================================================
  // 聚会选点：AI 对话
  // =====================================================================
  const CH = { last: "", rs: [] }, list = $("#chatList");
  const SUG = ["5个人周六下午在南头古城玩，人均150，小王不吃辣", "4个人周日晚上去蛇口海上世界，Momo想安静聊天", "带娃周末去华侨城创意园，人均100"];
  function hello() {
    list.innerHTML = `<div class="vc-hello"><img src="assets/logo.webp" alt=""><h2>想怎么聚？</h2><p>说说几个人、去哪一带、什么时候、预算，谁有什么讲究。我来调高德找地方、排路线。</p>
      <div class="vc-sug">${SUG.map((s) => `<button>${esc(s)}</button>`).join("")}</div></div>`;
    $$(".vc-sug button", list).forEach((b) => b.onclick = () => send(b.textContent));
    CH.last = ""; CH.rs = [];
  }
  const bubble = (cls, html) => { const d = document.createElement("div"); d.className = "vc-msg " + cls; d.innerHTML = html; list.appendChild(d); list.scrollTop = list.scrollHeight; return d; };
  function merge(text) {
    if (!CH.last) return text;
    const names = E.areas.map((a) => a.name.replace("世界", "")).concat(["古城", "蛇口", "华侨城", "海上世界"]);
    const fresh = /\d+\s*个?人|[两三四五六七八九十]个人/.test(text) && names.some((n) => text.includes(n));
    if (fresh) return text;
    let prev = CH.last; if (names.some((n) => text.includes(n))) E.areas.forEach((a) => { prev = prev.replace(a.name, "").replace(a.name.replace("世界", ""), ""); });
    return prev + "。补充：" + text;
  }
  const KIND = { maps_text_search: "geocode", maps_geo: "geocode", maps_around_search: "around", maps_weather: "weather" };
  const logAmap = (e) => AM.record(KIND[e.mcp] || "around", e.params, e.status, e.ms || 0, e.n || 0, e.live, { api: "REST " + e.api, rest: e.api, mcp: e.mcp });
  function llmChat(c) {
    const chat = AI.openaiChat({ base: c.llmBase || "https://dashscope.aliyuncs.com/compatible-mode/v1", key: c.llmKey, model: c.llmModel || "qwen-plus" });
    return async (m, o) => { try { const r = await chat(m, o); AM.record("llm", { model: r.model, mode: o.tools ? "工具调用" : "JSON 输出" }, "成功", r.ms, r.usage.total_tokens || 0, true, { api: "大模型" }); return r; }
      catch (e) { AM.record("llm", { model: c.llmModel }, "失败：" + e.message, 0, 0, true, { api: "大模型" }); throw e; } };
  }
  const STEP = { parse: "理解你的需求", gather: "调用高德找地方", plan: "编排两队路线", story: "写打卡任务" };
  async function send(text) {
    if (V.busy) return toast("上一条还在规划，稍等", "spark");
    if ($(".vc-hello", list)) list.innerHTML = "";
    bubble("me", esc(text));
    const nl = merge(text), think = bubble("ai think", `<span class="dots"><i></i><i></i><i></i></span><span class="tt">正在理解你的需求…</span>`);
    V.busy = true; window.dispatchEvent(new Event("jd:busy"));
    const c = cfg(), tools = c.webKey ? AI.restTools({ key: c.webKey, city: c.city || "深圳", log: logAmap }) : AI.snapshotTools({ E, log: logAmap, Q });
    const t0 = performance.now();
    try {
      const R = await AI.run({ nl, Q, tools, chat: c.llmKey ? llmChat(c) : null, areas: E.areas, city: c.webKey ? c.city || "" : "", onStep: (st) => { $(".tt", think).textContent = (STEP[st.id] || "处理中") + (st.status === "done" ? " ✓" : "…"); list.scrollTop = list.scrollHeight; } });
      R.sec = Math.round((performance.now() - t0) / 100) / 10; CH.last = nl; CH.rs.push(R);
      think.remove(); renderPlan(R, CH.rs.length - 1);
    } catch (e) { think.classList.remove("think"); think.innerHTML = `没规划出来：${esc(e.message)}。换个说法试试，比如「4个人周六下午去南头古城」`; }
    V.busy = false; window.dispatchEvent(new Event("jd:busy"));
  }
  function teamsOf(R) {
    const it = R.intent, names = ["我", ...it.names.filter((n) => n !== "我")], fill = ["阿杰", "小雨", "大熊", "Momo", "小周", "安安", "老K", "七七", "豆豆"];
    while (names.length < it.people) names.push(fill.find((n) => !names.includes(n)));
    const named = new Set(names), people = names.slice(0, it.people).map((n) => ({ name: n, prefs: [...new Set(it.prefs.filter((p) => p.who === n || (n === "我" && !named.has(p.who))).map((p) => p.pref))] }));
    const teams = Q.assignTeams(people, R.quest, it.budget); return { teams, care: Q.careReport(teams, R.quest, it.budget) };
  }
  function routeSVG(R, area, pad) {
    const q = R.quest, P = (p) => Q.toPx(p, area, 16, [1024, 1024]);
    const pts = [q.start, ...q.teams.flatMap((t) => t.stops), q.finish].map(P);
    let s = q.teams.map((t, ti) => `<polyline points="${[q.start, ...t.stops, q.finish].map((p) => P(p).join(",")).join(" ")}" fill="none" stroke="${TEAM[ti].c}" stroke-width="7" stroke-linecap="round" stroke-linejoin="round" opacity=".9"/>`).join("");
    q.teams.forEach((t, ti) => t.stops.forEach((p, i) => { const [x, y] = P(p); s += `<circle cx="${x}" cy="${y}" r="19" fill="${TEAM[ti].c}" stroke="#fff" stroke-width="4"/><text x="${x}" y="${y + 7}" text-anchor="middle" font-size="20" font-weight="800" fill="#fff">${i + 1}</text>`; }));
    const [sx, sy] = P(q.start), [fx, fy] = P(q.finish);
    s += `<circle cx="${sx}" cy="${sy}" r="17" fill="#10b981" stroke="#fff" stroke-width="4"/><text x="${sx}" y="${sy + 6}" text-anchor="middle" font-size="16">🚩</text><circle cx="${fx}" cy="${fy}" r="17" fill="#0f1b33" stroke="#fff" stroke-width="4"/><text x="${fx}" y="${fy + 6}" text-anchor="middle" font-size="16">🍽</text>`;
    const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
    return { svg: s, box: [Math.min(...xs) - pad, Math.min(...ys) - pad, Math.max(...xs) - Math.min(...xs) + pad * 2, Math.max(...ys) - Math.min(...ys) + pad * 2], pts };
  }
  // 路线底图：离线快照里有这个片区就用快照（中心也用快照的），否则接了 Key 用高德静态图
  const baseOf = (R) => { const snap = E.areas.find((x) => Q.meters(x, R.area) < 1500); return snap && (!R.live || !cfg().webKey) ? snap : R.area; };
  const areaImg = (a) => a.img || (cfg().webKey ? `https://restapi.amap.com/v3/staticmap?${new URLSearchParams({ location: `${a.lng.toFixed(6)},${a.lat.toFixed(6)}`, zoom: 16, size: "1024*1024", scale: 2, key: cfg().webKey })}` : "");
  function renderPlan(R, idx) {
    const q = R.quest, st = R.story, { teams, care } = teamsOf(R), A = baseOf(R), r = routeSVG(R, A, 70), img = areaImg(A);
    let [bx, by, bw, bh] = r.box; const ar = 16 / 10; if (bw / bh < ar) { const nw = bh * ar; bx -= (nw - bw) / 2; bw = nw; } else { const nh = bw / ar; by -= (nh - bh) / 2; bh = nh; }
    const w = R.weather, careBad = care.items.filter((x) => !x.ok);
    const d = bubble("ai plan", `<div class="ai-card">
      <b class="ai-t">${esc(st.title)}</b><p>${esc(st.intro)}</p>
      <button class="ai-map" data-i="${idx}"><svg viewBox="${bx} ${by} ${bw} ${bh}">${img ? `<image href="${esc(img)}" width="1024" height="1024"/>` : `<rect width="1024" height="1024" fill="#eef2f8"/>`}${r.svg}</svg><span>点开看大地图</span></button>
      ${q.teams.map((t, ti) => `<div class="ai-team"><i style="background:${TEAM[ti].c}"></i><div><b>${esc(st.teamNames[ti])}</b><small>${teams[ti].map((p) => esc(p.name)).join("、")} · 步行 ${t.walk} 分钟</small><p>${t.stops.map((p) => esc(p.name.replace(/[(（].*$/, ""))).join(" → ")}</p></div></div>`).join("")}
      <div class="ai-fin">🍽️ 终点 <b>${esc(q.finish.name)}</b>${q.finish.rating ? ` · ★${q.finish.rating}` : ""}${q.finish.cost ? ` · ¥${q.finish.cost}` : ""}</div>
      ${care.total ? `<div class="ai-care">💛 照顾到 ${care.ok}/${care.total}${careBad.length ? `：${careBad.map((x) => esc(x.who + x.label)).join("、")} 没完全照顾到` : "，每个人的讲究都考虑了"}</div>` : ""}
      ${w ? `<div class="ai-w">${/雨/.test(w.weather) ? "🌧" : /晴/.test(w.weather) ? "☀️" : "⛅"} ${esc(w.weather)} ${w.temp}℃${q.relaxed && q.relaxed.length ? " · 放宽了：" + esc(q.relaxed.join("、")) : ""}</div>` : ""}
      <small class="ai-src">${R.sec < 1 ? "不到 1" : R.sec} 秒 · 高德${R.live ? "实时数据" : "实测快照"} · ${R.llm.calls ? `大模型 ${R.llm.calls} 次` : "未接大模型，用的规则和模板"}</small></div>
      <div class="vc-sug in">${["换个片区", "预算再低一点", "再加一个人，不吃辣"].map((s) => `<button>${s}</button>`).join("")}</div>`);
    $(".ai-map", d).onclick = () => mapFull(R, teams);
    $$(".vc-sug button", d).forEach((b) => b.onclick = () => send(b.textContent === "换个片区" ? `换成${E.areas.find((a) => a.name !== R.area.name).name}` : b.textContent));
  }
  let mf = null;
  function mapFull(R, teams) {
    const box = $("#mapFull"); box.hidden = false; requestAnimationFrame(() => box.classList.add("on"));
    if (!mf) mf = JD_MAP.create($("#mfMap"), { onMarker: (m) => m.p && toast(`${m.p.name}${m.task ? "｜任务：" + m.task : ""}`, "flag") });
    const A = baseOf(R), img = areaImg(A), r = routeSVG(R, A, 80), q = R.quest, st = R.story, P = (p) => Q.toPx(p, A, 16, [1024, 1024]);
    mf.setBase(img ? `<img src="${esc(img)}" alt="" draggable="false">` : `<div class="mv-blank"></div>`, 1024, 1024);
    mf.setOverlay(r.svg);
    mf.setPins(q.teams.flatMap((t) => t.stops).concat([q.start, q.finish]).map((p) => { const [x, y] = P(p); return { x, y, p, task: st.tasks[p.id] && st.tasks[p.id].task, cls: "hot", html: "" }; }));
    setTimeout(() => mf.fit(r.pts, 60), 60);
    $(".mf-leg", box).innerHTML = q.teams.map((t, ti) => `<span><i style="background:${TEAM[ti].c}"></i>${esc(st.teamNames[ti])}</span>`).join("") + `<span>🚩 集合</span><span>🍽 终点</span>`;
    $(".mf-x", box).onclick = () => { box.classList.remove("on"); setTimeout(() => (box.hidden = true), 250); };
  }

  // =====================================================================
  // 找搭子：地图标记 + 聊天
  // =====================================================================
  let picking = null;
  const bdMap = JD_MAP.tiles($("#bdMap"), { lng: 114.03, lat: 22.57, zoom: 11, labelZ: 99, farZ: 10, refZ: 12.5, pinK: 0.35, hideZ: 8.5, onMarker: (m) => m.plan && openPlan(m.plan), onTap: (ll) => { if (picking) { const pk = picking; picking = null; document.body.classList.remove("bd-pick"); composePlan(ll, pk); } } });
  function drawBuddy() {
    const ps = SOC.plans();
    bdMap.setPins(ps.map((p) => { const u = SOC.user(p.user);
      return { lng: p.lng, lat: p.lat, plan: p, cls: `bdm${p.user === "me" ? " mine" : ""}`, html: `<img src="${av(u)}" alt=""><em>${esc(p.day + p.slot)}</em>` }; }));
    const mine = ps.filter((p) => p.user === "me").length;
    $("#bdTip").innerHTML = `<span class="live-dot"></span><b>${ps.length - mine} 个人在约</b><small>${mine ? `你发了 ${mine} 个 · ` : ""}点头像聊天，左下角 📍 发起</small>`;
  }
  const nearPlace = (pt) => { const all = [...D.DESTS, ...D.PLACES]; const n = all.map((p) => ({ p, d: Q.meters(pt, p) })).sort((a, b) => a.d - b.d)[0]; return n && n.d < 3000 ? n.p.name : ""; };
  function composePlan(pt, pre = {}) {
    let day = pre.day || "周六", slot = pre.slot || "下午";
    openSheet(`<div class="cp"><div class="cp-h"><b>发起一个约</b></div>
      <label class="cp-l">在哪<input id="ppN" value="${esc(pre.name || nearPlace(pt) || "")}" placeholder="地点名称，比如：深圳湾公园"></label>
      <div class="cp-l">哪天<div class="chipr" id="ppD">${SOC.DAYS.map((d) => `<button class="${d === day ? "on" : ""}">${d}</button>`).join("")}</div></div>
      <div class="cp-l">时间段<div class="chipr" id="ppS">${Object.keys(SOC.SLOTS).map((s) => `<button class="${s === slot ? "on" : ""}">${s}<small>${SOC.SLOTS[s]}</small></button>`).join("")}</div></div>
      <label class="cp-l">想玩什么<input id="ppW" value="${esc(pre.what || "")}" placeholder="爬山 / 拍照 / 骑车 / 吃饭…"></label>
      <button class="btn primary cp-go" id="ppGo">发布到地图</button><small class="cp-note">别人点你的头像就能找你聊天</small></div>`, (c) => {
      const chips = (id, set) => $$(`#${id} button`, c).forEach((b) => b.onclick = () => { $$(`#${id} button`, c).forEach((x) => x.classList.toggle("on", x === b)); set(b.firstChild.textContent); });
      chips("ppD", (v) => (day = v)); chips("ppS", (v) => (slot = v));
      $("#ppGo", c).onclick = () => { const name = $("#ppN", c).value.trim() || "地图上的点", what = $("#ppW", c).value.trim();
        const p = SOC.addPlan({ name, lng: pt.lng, lat: pt.lat, day, slot, what, note: what ? `想找人一起${what}` : "找个搭子一起" });
        drawBuddy(); closeSheet(); toast("已发布到地图", "check"); setTimeout(() => openPlan(p), 350); };
    });
  }
  function openPlan(p) {
    const u = SOC.user(p.user), mine = p.user === "me", fo = SOC.S.follow[u.id];
    openSheet(`<div class="pp"><div class="pp-u"><img src="${av(u)}" alt=""><div><b>${esc(u.name)}</b>${p.demo ? "<em>示例</em>" : ""}<small>${esc(u.tag || "")}</small></div>${mine ? "" : `<button class="fo ${fo ? "on" : ""}" data-u="${u.id}">${fo ? "已关注" : "+ 关注"}</button>`}</div>
      <h3>想去 ${esc(p.name)}</h3>
      <div class="pp-r"><span>🗓 ${esc(p.day)} ${esc(p.slot)}</span><span>🕒 ${SOC.SLOTS[p.slot] || ""}</span>${p.what ? `<span>🎯 ${esc(p.what)}</span>` : ""}</div>
      <p>${esc(p.note || "")}</p><small class="pp-w">${p.want} 人想一起</small>
      ${mine ? `<button class="btn ghost cp-go" id="ppDel">删掉这个标记</button>` : `<button class="btn primary cp-go" id="ppChat">💬 和 ${esc(u.name)} 聊聊</button>`}</div>`, (c) => {
      const f = $(".fo", c); if (f) f.onclick = () => { const on = SOC.follow(f.dataset.u); f.classList.toggle("on", on); f.textContent = on ? "已关注" : "+ 关注"; };
      if (mine) $("#ppDel", c).onclick = () => { SOC.removePlan(p.id); drawBuddy(); closeSheet(); toast("已删除", "check"); };
      else $("#ppChat", c).onclick = () => openChat(p);
    });
  }
  function openChat(p) {
    const u = SOC.user(p.user);
    const msgs = () => SOC.chat(p.id).map((m) => `<div class="cm ${m.from === "me" ? "me" : ""}">${m.from === "me" ? "" : `<img src="${av(u)}" alt="">`}<span>${esc(m.text)}</span></div>`).join("") || `<p class="cm-tip">打个招呼吧，比如「我也想${esc(p.day + p.slot)}去${esc(p.name)}！」</p>`;
    openSheet(`<div class="ct"><div class="cp-h"><button class="cp-back">‹</button><b>${esc(u.name)}</b><small>${esc(p.name)} · ${esc(p.day + p.slot)}${p.demo ? " · 示例用户会自动回复" : ""}</small></div>
      <div class="ct-l" id="ctL">${msgs()}</div>
      <form class="ct-in" id="ctF"><input id="ctI" autocomplete="off" enterkeyhint="send" placeholder="说点什么…"><button class="btn primary">发送</button></form></div>`, (c) => {
      const L = $("#ctL", c), redraw = () => { L.innerHTML = msgs(); L.scrollTop = L.scrollHeight; };
      redraw();
      $(".cp-back", c).onclick = () => openPlan(p);
      $("#ctF", c).onsubmit = (e) => { e.preventDefault(); const t = $("#ctI", c).value.trim(); if (!t) return; $("#ctI", c).value = ""; SOC.say(p.id, "me", t); redraw();
        if (p.demo) { const n = SOC.chat(p.id).filter((m) => m.from !== "me").length; setTimeout(() => { SOC.say(p.id, p.user, SOC.autoReply(p, n)); if (!sheet.hidden) redraw(); }, 1100); } };
    }, true);
  }
  function buddyText(text) {
    const all = [...D.DESTS, ...D.PLACES], hit = all.find((p) => text.includes(p.name) || text.includes(p.name.replace(/公园|大学|中心|广场$/, "")));
    const day = (text.match(/今天|明天|周六|周日/) || [/周末|星期六|礼拜六/.test(text) ? "周六" : /星期天|礼拜天|星期日/.test(text) ? "周日" : ""])[0];
    const slot = /早上|上午|早/.test(text) ? "上午" : /晚上|夜/.test(text) ? "晚上" : /下午|中午/.test(text) ? "下午" : "";
    const what = (text.match(/(爬山|骑车|骑行|拍照|跑步|吃饭|看日出|看日落|露营|逛街|喝咖啡|徒步|看展|打球|野餐)/) || [""])[0];
    if (hit) { const p = SOC.addPlan({ name: hit.name, lng: hit.lng, lat: hit.lat, day: day || "周六", slot: slot || "下午", what, note: what ? `想找人一起${what}` : "找个搭子一起" }); drawBuddy(); bdMap.setView(p.lng, p.lat, 14); toast(`已在「${hit.name}」发起：${p.day}${p.slot}`, "check"); setTimeout(() => openPlan(p), 500); }
    else { picking = { day, slot, what }; document.body.classList.add("bd-pick"); toast("没听出地点，点一下地图上想去的位置", "pin"); }
  }

  // =====================================================================
  // 模式切换、底栏接口
  // =====================================================================
  function show(m) {
    V.mode = m; closeSheet();
    $("#vExplore").hidden = m !== "explore"; $("#vChat").hidden = m !== "meet"; $("#vBuddy").hidden = m !== "buddy";
    measure();
    if (m === "buddy") { drawBuddy(); if (!V.bdInit) { V.bdInit = 1; requestAnimationFrame(() => { bdMap.fit(SOC.plans(), 50, 13); }); } }
  }
  $$(".modetabs button").forEach((b) => b.addEventListener("click", () => show(b.dataset.mode)));
  window.JD_VIEWS = {
    get busy() { return V.busy; },
    submit(m, text) { if (m === "explore") exploreSearch(text); else if (m === "meet") send(text); else buddyText(text); },
    left(m) {
      if (m === "explore") return locate(true);
      if (m === "meet") { if (V.busy) return; hello(); return toast("开了一个新对话", "plus"); }
      picking = {}; document.body.classList.add("bd-pick"); toast("点一下地图上你想去的地方", "pin");
    },
    show, openPlace, stats: SOC.stats,
  };
  // 我的足迹（菜单里）
  window.JD_VIEWS.mine = () => {
    const s = SOC.stats(), mine = SOC.S.posts;
    openSheet(`<div class="mine"><div class="pp-u"><img src="${UI.avatar(5)}" alt=""><div><b>我</b><small>内容保存在这台手机上</small></div></div>
      <div class="mine-s"><div><b>${s.visited}</b>探索过</div><div><b>${s.posts}</b>发布</div><div><b>${s.liked}</b>获赞</div><div><b>${s.follow}</b>关注</div><div><b>${s.plans}</b>约人</div></div>
      <h4 class="pl-sub">我发过的</h4>${mine.map((x) => `<div class="mine-p"><b>${esc(x.poiName || "")}</b><span>${stars(x.stars)}</span><p>${esc(x.text)}</p><small>${ago(x.ts)} · ♥ ${SOC.likes(x)}${x.media.length ? ` · ${x.media.length} 个照片/视频` : ""}</small></div>`).join("") || `<p class="pl-empty">还没发过。在「城市探索」里点开去过的地方，发第一条</p>`}
      ${s.follow ? `<h4 class="pl-sub">我关注的</h4><div class="mine-f">${Object.keys(SOC.S.follow).map((id) => { const u = SOC.user(id); return `<span><img src="${av(u)}" alt="">${esc(u.name)}</span>`; }).join("")}</div>` : ""}</div>`, null, true);
  };

  // ---------- 启动 ----------
  hello();
  drawExplore(); requestAnimationFrame(() => goArea(A0));
  const cur = $(".modetabs button.on"); show(cur ? cur.dataset.mode : "explore");
  setTimeout(() => locate(false), 600);
  window.addEventListener("jd:cfg", () => { hud(); if (cfg().webKey && EX.me) locate(true); });
})();
