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
  g.JD_MAP = { create };
})(window);
