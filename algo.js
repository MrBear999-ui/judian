/* 聚点 · 算法模块（纯函数，不碰 DOM，浏览器和 Node 都能用）
 * 浏览器里挂在 window.JD_ALGO；Node 里 require("./algo.js")，tests/algo.test.js 用它跑单元测试和基准实验。
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.JD_ALGO = api;
})(typeof self !== "undefined" ? self : this, function () {
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const MODES = ["transit", "drive", "bike"];

  // 球面距离（公里）
  function km(a, b) {
    const R = 6371, r = Math.PI / 180, dLat = (b.lat - a.lat) * r, dLng = (b.lng - a.lng) * r;
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(h));
  }

  // 示例模式的通勤估算：直线距离 × 绕行系数 ÷ 平均速度 + 固定耗时（等车、停车、步行接驳）
  // 实时模式用高德路线规划的真实耗时，这里只在接口失败时兜底
  const DETOUR = { drive: 1.4, bike: 1.25, transit: 1.3 };
  function estMinutes(a, b, mode, hour) {
    const d = km(a, b);
    if (mode === "drive") { const peak = [8, 9, 18, 19].includes(hour) ? 1.35 : 1; return Math.round(d * DETOUR.drive / 26 * 60 * peak + 8); }
    if (mode === "bike") return Math.round(d * DETOUR.bike / 13 * 60 + 2);
    if (d < 1.2) return Math.round(d / 4.5 * 60 + 2); // 很近就走路
    return Math.round(d * DETOUR.transit / 30 * 60 + 12);
  }

  // 到店热度：场所基础人气 × 品类 24 小时曲线 × 周末系数
  function crowdAt(v, hour, day, CATS) {
    const curve = (CATS[v.cat] || CATS[Object.keys(CATS)[0]]).curve;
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

  // 偏好滑杆：0 = 最照顾最远的人（默认），100 = 只看大家总时间最短
  const W_FAIR = { max: 0.45, avg: 0.30, std: 0.25 }, W_FAST = { max: 0.10, avg: 0.85, std: 0.05 };
  function weightsFor(pref = 0) {
    const k = clamp(pref, 0, 100) / 100, mix = (a, b) => +(a + (b - a) * k).toFixed(3);
    return { max: mix(W_FAIR.max, W_FAST.max), avg: mix(W_FAIR.avg, W_FAST.avg), std: mix(W_FAIR.std, W_FAST.std) };
  }

  // 代价 = w1×最远者时间 + w2×平均时间 + w3×时间标准差 + 0.8×排队分钟 + 预算偏离惩罚 − 评分加成（越小越好）
  function scoreVenue(v, times, req, CATS, w = W_FAIR) {
    const s = stats(times), crowd = crowdAt(v, req.hour, req.day, CATS), q = queueMin(crowd);
    const budgetPen = req.budget && v.price ? Math.max(0, Math.abs(v.price - req.budget) / req.budget - 0.25) * 30 : 0;
    const rate = v.rating ? (v.rating - 4.3) * 6 : 0;
    return { v, times, ...s, crowd, queue: q, cost: w.max * s.max + w.avg * s.avg + w.std * s.std + 0.8 * q + budgetPen - rate };
  }

  // 前三名来自不同商圈，给大家真正不同的选择（实时数据没有商圈时用 zone：行政区 + 约 2.5 公里网格）
  const zoneOf = (p, adname) => `${adname || ""}|${Math.round(p.lng * 40)}|${Math.round(p.lat * 40)}`;
  function pickTop(scored, n = 3) {
    const top = [], areas = new Set();
    for (const s of scored.slice().sort((a, b) => a.cost - b.cost)) { const k = s.v.zone || s.v.area; if (areas.has(k)) continue; top.push(s); areas.add(k); if (top.length === n) break; }
    return top;
  }

  // 实时模式找候选：在几何中心，以及“中心往离中心最远的两个人方向挪 35%”的两个点各搜一次，
  // 避免候选全挤在中心 2 公里内，也给离得远的人一些“往我这边靠”的选择
  function searchCenters(ms) {
    const c = centroid(ms), far = ms.slice().sort((a, b) => km(c, b) - km(c, a)).slice(0, 2);
    return [c, ...far.map((m) => ({ lng: c.lng + (m.lng - c.lng) * 0.35, lat: c.lat + (m.lat - c.lat) * 0.35 }))];
  }
  // 多组搜索结果去重后按 zone 轮流取，得到分散的 n 个候选
  function diversify(lists, n = 10) {
    const seen = new Set(), byZone = new Map();
    lists.flat().forEach((v) => { if (seen.has(v.id)) return; seen.add(v.id); const k = v.zone || v.area; if (!byZone.has(k)) byZone.set(k, []); byZone.get(k).push(v); });
    const out = [], qs = [...byZone.values()];
    while (out.length < n && qs.some((q) => q.length)) qs.forEach((q) => { if (q.length && out.length < n) out.push(q.shift()); });
    return out;
  }
  // ---------- 找搭子：顺路匹配 ----------
  const rng = (seed) => () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  const OVH = { transit: 12, drive: 8, bike: 2 }; // 每段行程的固定开销（进出站、候车、找车位），汇合后的第二段不重复计
  const toMin = (t) => { const m = String(t).match(/^(\d{1,2}):(\d{2})$/); return m ? +m[1] * 60 + +m[2] : NaN; };
  const fmtMin = (m) => `${String(Math.floor(((m % 1440) + 1440) % 1440 / 60)).padStart(2, "0")}:${String(((m % 60) + 60) % 60).padStart(2, "0")}`;
  // 多人去同一个目的地：在地铁站里找一个汇合点，每人绕路不超过 maxExtra 分钟，汇合后一起走的时间尽量长
  function meetPlan(people, dest, hubs, mode = "transit", maxExtra = 15) {
    const t = (a, b) => estMinutes(a, b, mode, 10);
    const direct = people.map((p) => t(p, dest));
    let best = { hub: null, extra: people.map(() => 0), together: 0, direct, val: 0 }; // 默认：各自出发，在目的地门口汇合
    hubs.forEach((h) => {
      const together = Math.max(0, t(h, dest) - OVH[mode]);
      const extra = people.map((p, i) => Math.max(0, t(p, h) + together - direct[i]));
      const mx = Math.max(...extra);
      if (mx > maxExtra || together < 8) return;
      const val = together - 1.5 * mx - 0.5 * extra.reduce((s, x) => s + x, 0) / people.length;
      if (val > best.val) best = { hub: h, extra, together, direct, val };
    });
    best.leave = people.map((p, i) => (best.hub ? t(p, best.hub) : direct[i])); // 每人从家到汇合点（或目的地）要多久
    return best;
  }
  // 我和某位同去的人有多合适：一起走的比例、各自绕路、到达时间差、共同标签
  function buddyMatch(me, o, dest, hubs, mode) {
    const plan = meetPlan([me, o], dest, hubs, mode);
    const dt = Math.abs(toMin(o.time) - toMin(me.time));
    const share = plan.hub ? plan.together / Math.max(...plan.direct) : 0;
    const mx = Math.max(...plan.extra);
    const common = me.tags.filter((x) => o.tags.includes(x));
    const s = 45 * share + 20 * (1 - mx / 15) * (plan.hub ? 1 : 0.4) + 20 * Math.max(0, 1 - dt / 90) + 15 * Math.min(1, common.length / 2);
    return { score: Math.round(clamp(s, 0, 100)), plan, dt, share, common };
  }
  // 示例模式下“也要去的人”：按目的地和种子确定性生成，便于复现
  function genGoers(D, dest, seed = 1, n = 16) {
    const r = rng(seed * 7919 + dest.id.charCodeAt(0) * 131 + dest.id.length), B = D.BUDDY, base = toMin(dest.time);
    const pick = (arr) => arr[Math.floor(r() * arr.length)];
    const names = B.names.slice().sort(() => r() - 0.5);
    return Array.from({ length: n }, (_, i) => {
      const pl = pick(D.PLACES), tags = new Set([dest.tag]);
      while (tags.size < 3) tags.add(pick(B.tags));
      if (r() < 0.4) tags.delete(dest.tag);
      return {
        id: `${dest.id}-${i}`, name: names[i % names.length] + (i >= names.length ? i : ""), av: 1 + Math.floor(r() * 5),
        lng: +(pl.lng + (r() - 0.5) * 0.03).toFixed(4), lat: +(pl.lat + (r() - 0.5) * 0.02).toFixed(4), area: pl.name,
        time: fmtMin(base + pick([0, 0, 0, 15, -15, 30, 60, -30])), tags: [...tags], bio: pick(B.bios),
        verified: r() < 0.75, trips: Math.floor(r() * 9), rating: +(4.5 + r() * 0.5).toFixed(1)
      };
    });
  }
  // 正在组的局：把顺路的几个人拼成一组
  function genGroups(goers, dest, hubs, mode) {
    const used = new Set(), out = [];
    goers.forEach((g) => {
      if (used.has(g.id) || out.length >= 3) return;
      const mates = goers.filter((o) => o.id !== g.id && !used.has(o.id) && o.time === g.time).map((o) => ({ o, m: buddyMatch(g, o, dest, hubs, mode) }))
        .filter((x) => x.m.plan.hub).sort((a, b) => b.m.score - a.m.score).slice(0, 2).map((x) => x.o);
      if (mates.length < 1) return;
      const ms = [g, ...mates], plan = meetPlan(ms, dest, hubs, mode);
      if (!plan.hub) return;
      ms.forEach((x) => used.add(x.id));
      out.push({ id: `grp-${g.id}`, members: ms, plan, time: g.time, cap: ms.length + 2 + (out.length % 2), name: `${g.time} ${plan.hub.name}出发 · ${dest.tag}小分队` });
    });
    return out;
  }
  // 位置模糊：展示给陌生人时只到约 1 公里
  const fuzz = (p) => ({ lng: Math.round(p.lng * 100) / 100, lat: Math.round(p.lat * 100) / 100 });
  // 群邀请链接只接受白名单里的目的地 / 汇合点和合法时间
  function sanitizeGroup(o, D) {
    if (!o || typeof o !== "object") throw new Error("bad payload");
    const d = D.DESTS.find((x) => x.id === o.d);
    if (!d) throw new Error("unknown dest");
    const h = o.h ? D.STATIONS.find((x) => x.id === o.h) : null;
    if (o.h && !h) throw new Error("unknown hub");
    if (!Number.isFinite(toMin(o.t))) throw new Error("bad time");
    const str = (x, n) => String(x ?? "").replace(/[<>"'`&\\]/g, "").trim().slice(0, n);
    return { d: d.id, h: h ? h.id : "", t: fmtMin(toMin(o.t)), n: str(o.n, 12) || "朋友", k: str(o.k, 24) || `${d.name}搭子群` };
  }
  const centroid = (ms) => ({ lng: ms.reduce((s, m) => s + m.lng, 0) / ms.length, lat: ms.reduce((s, m) => s + m.lat, 0) / ms.length });

  // 示例模式求解。基线 = 发起人（第 1 个成员）附近最近的同品类场所，也就是大家平时最常见的约法
  function solve(D, members, req, w = W_FAIR) {
    const cands = D.VENUES.filter((v) => v.cat === req.cat);
    const scored = cands.map((v) => scoreVenue(v, members.map((m) => estMinutes(m, v, req.mode, req.hour)), req, D.CATEGORIES, w));
    const top = pickTop(scored);
    const host = members[0], c = centroid(members);
    const nearest = (p) => scored.slice().sort((a, b) => km(p, a.v) - km(p, b.v))[0];
    return { top, base: nearest(host), center: nearest(c), cands, scored };
  }

  // 碳排放估算（kg CO₂ / 人·公里）：私家车按单人出行约 0.17，公交地铁约 0.04，骑行 0
  const CO2 = { drive: 0.17, transit: 0.04, bike: 0 };
  const tripKm = (members, v, mode) => members.reduce((s, m) => s + km(m, v) * DETOUR[mode], 0);
  function carbon(members, pick, base, mode) {
    const k = tripKm(members, pick.v, mode), kb = tripKm(members, base.v, mode);
    const vsBase = (kb - k) * CO2[mode];                  // 和约在发起人附近相比（同一出行方式）
    const vsDrive = mode === "drive" ? 0 : k * (CO2.drive - CO2[mode]); // 和大家都开车去同一个地方相比
    return { km: +k.toFixed(1), kg: +(k * CO2[mode]).toFixed(2), vsBase: +vsBase.toFixed(2), vsDrive: +vsDrive.toFixed(2) };
  }

  // ---------- 一句话需求解析（本地规则 NLU，毫秒级、不联网、不传数据） ----------
  const CN = { 两: 2, 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10 };
  function parseNL(t, base, CATS) {
    // 语音转写常把数字写成汉字：五个人、人均一百、晚上七点
    const D = { 零: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
    const cn = (w) => {
      let m = w.match(/^(.)?百(.)?(十)?(.)?$/);
      if (m) { const h = (D[m[1]] ?? 1) * 100; if (!m[2]) return h; if (m[3]) return h + D[m[2]] * 10 + (D[m[4]] || 0); return h + (m[2] === "零" ? D[m[4]] || 0 : D[m[2]] * 10); }
      m = w.match(/^(.)?十(.)?$/); if (m) return (m[1] ? D[m[1]] : 1) * 10 + (m[2] ? D[m[2]] : 0);
      return w.length === 1 ? D[w] : NaN;
    };
    const NUM = "[零一二两三四五六七八九十百]{1,5}";
    t = String(t).replace(new RegExp(`(人均|预算|每人)(${NUM})`, "g"), (x, p, w) => p + (Number.isFinite(cn(w)) ? cn(w) : w))
      .replace(new RegExp(`(${NUM})(?=个人|个|人|位|块|元|点|小时)`, "g"), (w) => (Number.isFinite(cn(w)) ? cn(w) : w));
    const r = { ...base };
    let m = t.match(/(\d+|[两一二三四五六七八九十])\s*个?人/);
    if (m) r.people = clamp(isNaN(+m[1]) ? CN[m[1]] : +m[1], 2, 8);
    for (const [cat, c] of Object.entries(CATS)) if (c.kw.some((k) => t.includes(k))) { r.cat = cat; break; }
    m = t.match(/人均\s*(\d+)/) || t.match(/(\d+)\s*(块|元)/);
    if (m) r.budget = clamp(+m[1], 0, 2000);
    if (/开车|自驾|打车/.test(t)) r.mode = "drive"; else if (/骑/.test(t)) r.mode = "bike"; else if (/地铁|公交/.test(t)) r.mode = "transit";
    m = t.match(/(\d{1,2})\s*[点:：]/);
    if (m) { let h = +m[1]; if (/下午|晚上|晚|傍晚/.test(t) && h < 12) h += 12; r.hour = clamp(h, 0, 23); }
    else if (/早茶|早上|上午/.test(t)) r.hour = 10; else if (/中午|午饭/.test(t)) r.hour = 12; else if (/下午/.test(t)) r.hour = 15; else if (/晚上|晚饭|夜宵/.test(t)) r.hour = /夜宵/.test(t) ? 22 : 19;
    m = t.match(/周[一二三四五六日天]|今天|明天|周末/);
    if (m) r.day = m[0] === "周天" ? "周日" : m[0] === "周末" ? "周六" : m[0];
    return r;
  }

  // 校验邀请链接里带来的数据：链接可能被人改过，只收白名单里的值
  const DAYS = ["今天", "明天", "周一", "周二", "周三", "周四", "周五", "周六", "周日"];
  function sanitizeShared(o, D) {
    if (!o || typeof o !== "object" || !Array.isArray(o.m)) throw new Error("bad payload");
    const B = D.BOUNDS, num = (x, a, b, d) => (Number.isFinite(+x) ? clamp(+x, a, b) : d);
    const str = (x, n) => String(x ?? "").replace(/[<>"'`&\\]/g, "").trim().slice(0, n);
    const r = o.r || {};
    const req = {
      people: clamp(o.m.length, 2, 8),
      cat: Object.prototype.hasOwnProperty.call(D.CATEGORIES, r.cat) ? r.cat : Object.keys(D.CATEGORIES)[0],
      budget: Math.round(num(r.budget, 0, 2000, 100)),
      mode: MODES.includes(r.mode) ? r.mode : "transit",
      hour: Math.round(num(r.hour, 0, 23, 19)),
      day: DAYS.includes(r.day) ? r.day : "周六"
    };
    const members = o.m.slice(0, 8).map((m, i) => ({
      name: str(m.name, 8) || "朋友" + (i + 1),
      place: str(m.place, 20) || "未命名地点",
      addr: str(m.addr, 40),
      lng: num(m.lng, B.minLng - 1, B.maxLng + 1, (B.minLng + B.maxLng) / 2),
      lat: num(m.lat, B.minLat - 1, B.maxLat + 1, (B.minLat + B.maxLat) / 2)
    }));
    if (members.length < 2) throw new Error("too few");
    return { host: str(o.h, 8) || "朋友", req, members };
  }

  // ---------- 基准实验：随机生成 n 组聚会，比较三种选点方式 ----------
  // A 约在发起人附近（最常见的做法） B 约在大家几何中心最近的店（直觉上的"中间点"） C 聚点算法
  function benchmark(D, n = 300, seed = 7) {
    let s = seed;
    const rnd = () => { s = (s * 1103515245 + 12345) % 2147483648; return s / 2147483648; };
    const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
    const cats = Object.keys(D.CATEGORIES), hours = [10, 12, 15, 19, 21], days = ["周三", "周五", "周六", "周日"];
    const acc = { host: [], center: [], ours: [] };
    for (let i = 0; i < n; i++) {
      const k = 3 + Math.floor(rnd() * 4), used = new Set(), members = [];
      while (members.length < k) {
        const p = pick(D.PLACES); if (used.has(p.name)) continue; used.add(p.name);
        members.push({ lng: p.lng + (rnd() - 0.5) * 0.02, lat: p.lat + (rnd() - 0.5) * 0.015 });
      }
      const cat = pick(cats);
      const req = { people: k, cat, budget: D.CATEGORIES[cat].price, mode: pick(["transit", "transit", "drive", "bike"]), hour: pick(hours), day: pick(days) };
      const R = solve(D, members, req);
      if (!R.top.length) continue;
      [["host", R.base], ["center", R.center], ["ours", R.top[0]]].forEach(([key, x]) => acc[key].push(x));
    }
    const mean = (a, f) => +(a.reduce((t, x) => t + f(x), 0) / a.length).toFixed(1);
    const sum = (key) => ({
      n: acc[key].length,
      max: mean(acc[key], (x) => x.max), avg: mean(acc[key], (x) => x.avg), gap: mean(acc[key], (x) => x.max - x.min),
      fair: mean(acc[key], (x) => x.fair), queue: mean(acc[key], (x) => x.queue)
    });
    const out = { host: sum("host"), center: sum("center"), ours: sum("ours") };
    // 最远者至少少跑 10 分钟的场景占比（对比发起人附近）
    out.winRate = Math.round((acc.ours.filter((x, i) => acc.host[i].max - x.max >= 10).length / acc.ours.length) * 100);
    out.notWorse = Math.round((acc.ours.filter((x, i) => x.max <= acc.center[i].max).length / acc.ours.length) * 100);
    return out;
  }

  return { clamp, zoneOf, rng, toMin, fmtMin, meetPlan, buddyMatch, genGoers, genGroups, fuzz, sanitizeGroup, searchCenters, diversify, km, estMinutes, crowdAt, queueMin, crowdLvl, stats, weightsFor, scoreVenue, pickTop, centroid, solve, carbon, CO2, parseNL, sanitizeShared, benchmark, W_FAIR, W_FAST };
});
