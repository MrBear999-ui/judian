// 可拖动、可缩放的地图：底图（高德静态图或城市示意图）+ 路线层 + 点位层
// 单指拖动、双指或滚轮缩放；点到点位回调 onMarker，点到空白回调 onTap（给出内容坐标）
(function (g) {
  function create(el, opt = {}) {
    el.classList.add("mv");
    el.innerHTML = `<div class="mv-layer"><div class="mv-base"></div><svg class="mv-ov"></svg><div class="mv-pins"></div></div>`;
    const layer = el.querySelector(".mv-layer"), base = el.querySelector(".mv-base"), ov = el.querySelector(".mv-ov"), pins = el.querySelector(".mv-pins");
    let W = 1024, H = 1024, k = 1, x = 0, y = 0, minK = 0.5;
    const apply = () => {
      const r = el.getBoundingClientRect();
      k = Math.min(Math.max(k, minK), 5);
      x = Math.min(0, Math.max(r.width - W * k, x)); y = Math.min(0, Math.max(r.height - H * k, y));
      if (W * k < r.width) x = (r.width - W * k) / 2; if (H * k < r.height) y = (r.height - H * k) / 2;
      layer.style.transform = `translate(${x}px,${y}px) scale(${k})`;
      el.style.setProperty("--k", k);
      el.classList.toggle("zoomed", k > minK * 1.8);
    };
    const fitMin = () => { const r = el.getBoundingClientRect(); if (r.width && r.height) minK = Math.max(r.width / W, r.height / H); };
    function setBase(html, w, h) {
      W = w; H = h; layer.style.width = w + "px"; layer.style.height = h + "px";
      base.innerHTML = html; ov.setAttribute("viewBox", `0 0 ${w} ${h}`); ov.setAttribute("width", w); ov.setAttribute("height", h);
      fitMin(); k = minK; x = 0; y = 0; apply();
    }
    // 把内容坐标 (cx,cy) 放到视图中间，缩放到 kk 倍的最小缩放
    function focus(cx, cy, kk = 1.6, smooth = true) {
      const r = el.getBoundingClientRect(); fitMin(); k = minK * kk; x = r.width / 2 - cx * k; y = r.height * 0.42 - cy * k;
      layer.classList.toggle("anim", smooth); apply(); setTimeout(() => layer.classList.remove("anim"), 450);
    }
    function fit(pts, pad = 60) {
      if (!pts.length) return;
      const r = el.getBoundingClientRect(); fitMin();
      const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
      const bw = Math.max(...xs) - Math.min(...xs) + pad * 2, bh = Math.max(...ys) - Math.min(...ys) + pad * 2;
      k = Math.min(Math.max(Math.min(r.width / bw, r.height / bh), minK), 5); x = r.width / 2 - ((Math.max(...xs) + Math.min(...xs)) / 2) * k; y = r.height / 2 - ((Math.max(...ys) + Math.min(...ys)) / 2) * k;
      layer.classList.add("anim"); apply(); setTimeout(() => layer.classList.remove("anim"), 450);
    }
    function setPins(list) {
      pins.innerHTML = list.map((m, i) => `<button class="pin ${m.cls || ""}" data-i="${i}" style="left:${m.x}px;top:${m.y}px">${m.html}</button>`).join("");
      pins._list = list;
    }
    const setOverlay = (svg) => (ov.innerHTML = svg);
    // ---- 手势 ----
    const P = new Map(); let moved = 0, last = null, pinch = null, downT = null;
    el.addEventListener("pointerdown", (e) => {
      try { el.setPointerCapture(e.pointerId); } catch (er) {} P.set(e.pointerId, [e.clientX, e.clientY]); moved = 0; downT = e.target;
      if (P.size === 2) { const [a, b] = [...P.values()]; pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), k, x, y, cx: (a[0] + b[0]) / 2, cy: (a[1] + b[1]) / 2 }; }
      last = [e.clientX, e.clientY];
    });
    el.addEventListener("pointermove", (e) => {
      if (!P.has(e.pointerId)) return; P.set(e.pointerId, [e.clientX, e.clientY]);
      const r = el.getBoundingClientRect();
      if (P.size === 2 && pinch) {
        const [a, b] = [...P.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]);
        const nk = Math.min(Math.max(pinch.k * d / pinch.d, minK), 5), cx = pinch.cx - r.left, cy = pinch.cy - r.top;
        x = cx - (cx - pinch.x) * nk / pinch.k; y = cy - (cy - pinch.y) * nk / pinch.k; k = nk; moved = 99; apply(); return;
      }
      const dx = e.clientX - last[0], dy = e.clientY - last[1]; last = [e.clientX, e.clientY];
      moved += Math.abs(dx) + Math.abs(dy); if (moved > 6) { x += dx; y += dy; apply(); }
    });
    const up = (e) => {
      if (!P.has(e.pointerId)) return; P.delete(e.pointerId); if (P.size < 2) pinch = null;
      if (P.size || moved > 6) return;
      const pin = downT && downT.closest && downT.closest(".pin");
      if (pin && opt.onMarker) return opt.onMarker(pins._list[+pin.dataset.i], +pin.dataset.i);
      const r = el.getBoundingClientRect();
      opt.onTap && opt.onTap((e.clientX - r.left - x) / k, (e.clientY - r.top - y) / k);
    };
    el.addEventListener("pointerup", up); el.addEventListener("pointercancel", (e) => { P.delete(e.pointerId); pinch = null; });
    el.addEventListener("wheel", (e) => {
      e.preventDefault(); const r = el.getBoundingClientRect(), cx = e.clientX - r.left, cy = e.clientY - r.top;
      const nk = Math.min(Math.max(k * (e.deltaY < 0 ? 1.15 : 1 / 1.15), minK), 5);
      x = cx - (cx - x) * nk / k; y = cy - (cy - y) * nk / k; k = nk; apply();
    }, { passive: false });
    new ResizeObserver(() => { const old = minK; fitMin(); k = k * (minK / old); apply(); }).observe(el);
    return { setBase, setPins, setOverlay, focus, fit, get k() { return k; }, el };
  }

  // ---- 实时瓦片地图：高德矢量底图瓦片，任意方向拖动、3~19 级缩放；点位用经纬度（GCJ-02）----
  const TILE = (z, x, y) => `https://wprd0${1 + ((x + y) & 3)}.is.autonavi.com/appmaptile?x=${x}&y=${y}&z=${z}&lang=zh_cn&size=1&scl=2&style=7&ltype=11`;
  const mx = (lng) => (lng + 180) / 360;
  const my = (lat) => { const s = Math.sin((Math.max(-85, Math.min(85, lat)) * Math.PI) / 180); return 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI); };
  const lngOf = (x) => x * 360 - 180, latOf = (y) => (Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180) / Math.PI;
  function tiles(el, opt = {}) {
    el.classList.add("mv", "mvt");
    el.innerHTML = `<div class="mv-tiles"><div class="mv-back"></div><div class="mv-cur"></div></div><div class="mv-pins"></div><a class="mv-attr" href="https://www.amap.com" target="_blank" rel="noopener">© 高德地图</a>`;
    const back = el.querySelector(".mv-back"), cur = el.querySelector(".mv-cur"), pins = el.querySelector(".mv-pins");
    const MINZ = opt.minZ || 3, MAXZ = opt.maxZ || 19;
    let cx = mx(opt.lng || 113.93), cy = my(opt.lat || 22.53), z = opt.zoom || 15, W = 0, H = 0, zi = -1, list = [], anim = 0, moveT = 0, pend = null;
    const S = () => 256 * 2 ** z;
    const toScr = (lng, lat) => [W / 2 + (mx(lng) - cx) * S(), H / 2 + (my(lat) - cy) * S()];
    const toLL = (sx, sy) => ({ lng: lngOf(cx + (sx - W / 2) / S()), lat: latOf(cy + (sy - H / 2) / S()) });
    const imgs = new Map();
    function place(im) {
      const [tz, tx, ty] = im._k, f = 2 ** (z - tz), sz = 256 * f;
      im.style.transform = `translate(${W / 2 + (tx * 256 - cx * 256 * 2 ** tz) * f}px,${H / 2 + (ty * 256 - cy * 256 * 2 ** tz) * f}px)`;
      im.style.width = im.style.height = sz + 0.5 + "px";
    }
    function render() {
      const r = el.getBoundingClientRect(); W = r.width; H = r.height; if (!W) return;
      if (pend) { const a = pend; pend = null; return fit(...a); } // 隐藏时要求的取景，等显示出来再做
      z = Math.min(MAXZ, Math.max(MINZ, z)); cy = Math.min(0.98, Math.max(0.02, cy));
      const nz = Math.min(18, Math.max(MINZ, Math.round(z)));
      if (nz !== zi) { // 换级：当前层先留作背景，新层加载完再清掉，避免闪白
        back.innerHTML = ""; [...cur.children].forEach((im) => back.appendChild(im)); imgs.clear(); zi = nz;
      }
      const n = 2 ** zi, f = 2 ** (z - zi), tsz = 256 * f, ox = cx * 256 * n, oy = cy * 256 * n;
      const x0 = Math.floor((ox - W / 2 / f) / 256), x1 = Math.floor((ox + W / 2 / f) / 256), y0 = Math.max(0, Math.floor((oy - H / 2 / f) / 256)), y1 = Math.min(n - 1, Math.floor((oy + H / 2 / f) / 256));
      const want = new Set();
      for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) {
        const k = `${zi}/${x}/${y}`; want.add(k);
        if (!imgs.has(k)) { const im = new Image(); im._k = [zi, x, y]; im.alt = ""; im.draggable = false; im.decoding = "async";
          im.onerror = () => { if (!im._r) { im._r = 1; return setTimeout(() => (im.src = TILE(zi, ((x % n) + n) % n, y).replace(/wprd0\d/, "wprd0" + (1 + ((x + y + 1) & 3)))), 600); } im.onload(); };
          im.onload = () => { im.classList.add("ok"); if (![...imgs.values()].some((i) => !i.classList.contains("ok"))) back.innerHTML = ""; };
          im.src = TILE(zi, ((x % n) + n) % n, y); imgs.set(k, im); cur.appendChild(im); }
      }
      for (const [k, im] of imgs) if (!want.has(k)) { im.remove(); imgs.delete(k); }
      imgs.forEach(place); [...back.children].forEach(place);
      // 图标大小跟着缩放连续变化：refZ 级时原大，每缩小一级乘 2^-pinK；低于 hideZ 淡出消失
      const ps = Math.min(1, 2 ** ((z - (opt.refZ ?? 16)) * (opt.pinK ?? 0.4))), hz = opt.hideZ ?? 12, op = Math.max(0, Math.min(1, (z - hz) / 0.6));
      pins.style.opacity = op; pins.style.visibility = op ? "" : "hidden"; pins.style.pointerEvents = op > 0.5 ? "" : "none";
      const els = pins.children;
      for (let i = 0; i < list.length; i++) { const m = list[i], [sx, sy] = toScr(m.lng, m.lat), e = els[i];
        const out = !op || sx < -80 || sy < -80 || sx > W + 80 || sy > H + 80; e.style.display = out ? "none" : "";
        if (!out) e.style.transform = `translate(${sx.toFixed(1)}px,${sy.toFixed(1)}px) translate(-50%,-50%) scale(${m.fixed ? 1 : ps.toFixed(3)})`; }
      el.classList.toggle("zoomed", z >= (opt.labelZ || 16)); el.classList.toggle("far", z < (opt.farZ || 13.5));
      el.style.setProperty("--z", z.toFixed(2));
      clearTimeout(moveT); moveT = setTimeout(() => opt.onMove && opt.onMove(api), 220);
    }
    function setPins(l) {
      list = l.filter((m) => m.lng != null);
      pins.innerHTML = list.map((m, i) => `<button class="pin ${m.cls || ""}" data-i="${i}">${m.html}</button>`).join("");
      render();
    }
    function setView(lng, lat, zz = z, smooth = true) {
      cancelAnimationFrame(anim);
      const tx = mx(lng), ty = my(lat), tz = Math.min(MAXZ, Math.max(MINZ, zz));
      if (!smooth || !W) { cx = tx; cy = ty; z = tz; return render(); }
      const a = { cx, cy, z }, t0 = performance.now(), D = 420;
      const step = (t) => { const p = Math.min(1, (t - t0) / D), e = 1 - (1 - p) ** 3;
        z = a.z + (tz - a.z) * e; const s = 2 ** (z - a.z), s1 = 2 ** (tz - a.z); // 平移按缩放插值，避免缩放时漂
        const w = s1 === 1 ? e : (1 - 1 / s) / (1 - 1 / s1); cx = a.cx + (tx - a.cx) * w; cy = a.cy + (ty - a.cy) * w;
        render(); if (p < 1) anim = requestAnimationFrame(step); };
      anim = requestAnimationFrame(step);
    }
    function fit(pts, pad = 60, maxZ = 17) {
      if (!pts.length) return; const r = el.getBoundingClientRect(); if (!r.width || !r.height) { pend = [pts, pad, maxZ]; return; } W = r.width; H = r.height; pend = null;
      const xs = pts.map((p) => mx(p.lng)), ys = pts.map((p) => my(p.lat)), dx = Math.max(...xs) - Math.min(...xs), dy = Math.max(...ys) - Math.min(...ys);
      const zz = Math.min(maxZ, Math.log2(Math.min((W - pad * 2) / Math.max(dx, 1e-9), (H - pad * 2) / Math.max(dy, 1e-9)) / 256));
      setView(lngOf((Math.max(...xs) + Math.min(...xs)) / 2), latOf((Math.max(...ys) + Math.min(...ys)) / 2), zz);
    }
    function zoomAt(nz, sx, sy) { const ll = toLL(sx, sy); z = Math.min(MAXZ, Math.max(MINZ, nz)); cx = mx(ll.lng) - (sx - W / 2) / S(); cy = my(ll.lat) - (sy - H / 2) / S(); render(); }
    // ---- 手势：单指拖动带惯性，双指缩放，滚轮缩放，双击放大 ----
    const P = new Map(); let moved = 0, last = null, pinch = null, downT = null, vel = [0, 0], lastT = 0, lastTap = 0;
    el.addEventListener("pointerdown", (e) => {
      if (e.target.closest(".mv-attr")) return; cancelAnimationFrame(anim);
      try { el.setPointerCapture(e.pointerId); } catch (er) {} P.set(e.pointerId, [e.clientX, e.clientY]); moved = 0; downT = e.target; vel = [0, 0]; lastT = performance.now();
      if (P.size === 2) { const [a, b] = [...P.values()]; pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), z }; }
      last = [e.clientX, e.clientY];
    });
    el.addEventListener("pointermove", (e) => {
      if (!P.has(e.pointerId)) return; P.set(e.pointerId, [e.clientX, e.clientY]);
      const r = el.getBoundingClientRect();
      if (P.size === 2 && pinch) { const [a, b] = [...P.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]);
        moved = 99; zoomAt(pinch.z + Math.log2(d / pinch.d), (a[0] + b[0]) / 2 - r.left, (a[1] + b[1]) / 2 - r.top); return; }
      if (P.size > 1) return;
      const dx = e.clientX - last[0], dy = e.clientY - last[1], t = performance.now(); last = [e.clientX, e.clientY];
      moved += Math.abs(dx) + Math.abs(dy);
      if (moved > 6) { cx -= dx / S(); cy -= dy / S(); const dt = Math.max(8, t - lastT); vel = [dx / dt, dy / dt]; lastT = t; render(); }
    });
    const up = (e) => {
      if (!P.has(e.pointerId)) return; P.delete(e.pointerId);
      if (P.size === 1 && pinch) { pinch = null; last = [...P.values()][0]; return; } pinch = null;
      if (P.size) return;
      if (moved > 6) { // 惯性
        if (performance.now() - lastT > 80 || moved === 99) return;
        let [vx, vy] = vel; const glide = () => { vx *= 0.92; vy *= 0.92; cx -= (vx * 16) / S(); cy -= (vy * 16) / S(); render(); if (Math.hypot(vx, vy) > 0.02) anim = requestAnimationFrame(glide); };
        anim = requestAnimationFrame(glide); return;
      }
      const pin = downT && downT.closest && downT.closest(".pin"), r = el.getBoundingClientRect();
      if (pin && opt.onMarker) return opt.onMarker(list[+pin.dataset.i], +pin.dataset.i);
      const now = performance.now();
      if (now - lastTap < 300) { lastTap = 0; const ll = toLL(e.clientX - r.left, e.clientY - r.top); const sx = e.clientX - r.left, sy = e.clientY - r.top; const a = z, t0 = now;
        const step = (t) => { const p = Math.min(1, (t - t0) / 260); zoomAt(a + p, sx, sy); if (p < 1) anim = requestAnimationFrame(step); }; anim = requestAnimationFrame(step); return; }
      lastTap = now; const ll = toLL(e.clientX - r.left, e.clientY - r.top);
      opt.onTap && setTimeout(() => { if (lastTap === now) opt.onTap(ll); }, opt.tapDelay ?? 0);
    };
    el.addEventListener("pointerup", up); el.addEventListener("pointercancel", (e) => { P.delete(e.pointerId); pinch = null; });
    el.addEventListener("wheel", (e) => { e.preventDefault(); cancelAnimationFrame(anim); const r = el.getBoundingClientRect(); zoomAt(z - Math.max(-1, Math.min(1, e.deltaY / 240)), e.clientX - r.left, e.clientY - r.top); }, { passive: false });
    new ResizeObserver(render).observe(el);
    const api = { setPins, setView, fit, render, el, toLL, get zoom() { return z; }, get center() { return { lng: lngOf(cx), lat: latOf(cy) }; },
      bounds() { const a = toLL(0, 0), b = toLL(W, H); return { minLng: a.lng, maxLng: b.lng, maxLat: a.lat, minLat: b.lat }; } };
    el._map = api;
    return api;
  }
  g.JD_MAP = { create, tiles };
})(window);
