/* 聚点 · 城市探索打卡赛：纯算法模块（浏览器与 Node 共用，无依赖）
 *   eligible   哪些高德 POI 适合当打卡点（类型黑名单、评分、营业时间、夜间才去酒吧）
 *   buildQuest 选集合点和终点餐厅，把候选点分成两条不重叠、长度接近的分队路线
 *   taskFor    按地点类型给出任务卡（大模型不可用时的兜底）
 *   checkIn    定位打卡：距离打卡点 ≤ 80 米才算到
 *   parseNL    一句话需求的规则解析（大模型不可用时的兜底）
 *   sanitize*  校验大模型输出，只保留白名单字段、限制长度
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.JD_QUEST = api;
})(typeof self !== "undefined" ? self : this, function () {
  const R = 6371000, rad = Math.PI / 180;
  function meters(a, b) {
    const dLat = (b.lat - a.lat) * rad, dLng = (b.lng - a.lng) * rad;
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(h));
  }
  // 步行：直线 × 1.3 绕行系数，4.5 km/h；实时模式可用高德步行规划替换
  const WALK_DETOUR = 1.3, WALK_KMH = 4.5, DWELL = 25;
  const walkM = (a, b) => meters(a, b) * WALK_DETOUR;
  const walkMin = (a, b) => Math.max(1, Math.round(walkM(a, b) / 1000 / WALK_KMH * 60));

  // Web 墨卡托：经纬度 → 某缩放级别下的世界像素（与高德静态地图同一投影，坐标同为 GCJ-02）
  function merc(lng, lat, z) {
    const ws = 256 * 2 ** z, s = Math.sin(lat * rad);
    return { x: (lng + 180) / 360 * ws, y: (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * ws };
  }
  function toPx(p, center, zoom, size) {
    const a = merc(p.lng, p.lat, zoom), c = merc(center.lng, center.lat, zoom);
    return [a.x - c.x + size[0] / 2, a.y - c.y + size[1] / 2];
  }

  const CAT = { sight: "景点", cafe: "咖啡甜品", fun: "玩乐", shop: "逛逛", food: "美食" };
  const BAD = /培训|网吧|棋牌|麻将|写字楼|专卖店|体育用品|公司|生活服务|服装鞋帽|医院|诊所|酒店|宾馆|停车|售楼|中介|银行|彩票|洗浴|足疗|按摩|会所|学校|幼儿园|内部设施|购物相关|餐饮相关|体育休闲服务/;
  const CHAIN = /星巴克|瑞幸|肯德基|麦当劳|喜茶|奈雪|库迪|Manner|必胜客|汉堡王|蜜雪/;
  const brand = (n) => n.replace(/[（(].*?[)）]/g, "").replace(/\s/g, "");

  // 营业时间："10:00-22:00"、"周一至周日 09:00-21:00"、"11:00-14:00 17:00-02:00"；解析不了返回 null（未知）
  function openAt(open, hour) {
    if (!open) return null;
    const re = /(\d{1,2}):(\d{2})\s*-\s*(\d{1,2}):(\d{2})/g;
    let m, found = false;
    while ((m = re.exec(open))) {
      found = true;
      const s = +m[1] + m[2] / 60; let e = +m[3] + m[4] / 60;
      if (e <= s) e += 24;
      if ((hour >= s && hour + 0.5 <= e) || (hour + 24 >= s && hour + 24 + 0.5 <= e)) return true;
    }
    return found ? false : null;
  }

  function eligible(p, ctx = {}) {
    const hour = ctx.hour ?? 15;
    if (BAD.test(p.type + p.name)) return false;
    if (p.cat === "fun" && /酒吧/.test(p.type) && (hour < 18 || ctx.noAlcohol)) return false;
    if (p.rating != null && p.rating < 3.8) return false;
    if (p.cat !== "food" && p.cost != null && p.cost > (ctx.budget || 150) * 0.6) return false; // 打卡点花费不超过人均预算的 6 成，留给晚饭
    if (p.rating == null && p.cat !== "sight") return false;
    if (openAt(p.open, hour) === false) return false;
    return true;
  }
  // 单点质量：评分为主；景点没评分按 4.2；有照片、非连锁略加分
  function quality(p) {
    const r = p.rating ?? 4.2;
    return (r - 3.8) * 10 + (p.photo ? 1 : 0) + (CHAIN.test(p.name) ? -3 : 1);
  }

  // 3 个点的最短访问顺序（起点、终点固定），返回 {order, m}
  function bestOrder(start, stops, end) {
    const perms = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]].filter((pm) => pm.every((i) => i < stops.length));
    let best = null;
    for (const pm of stops.length === 3 ? perms : [[0, 1].slice(0, stops.length)]) {
      const seq = [start, ...pm.map((i) => stops[i]), end];
      let m = 0; for (let i = 1; i < seq.length; i++) m += walkM(seq[i - 1], seq[i]);
      if (!best || m < best.m) best = { order: pm.map((i) => stops[i]), m };
    }
    return best;
  }

  /* 选点与分队
   * area: { lng, lat, pois[] }   ctx: { hour, budget, people, target (每队步行米数，默认 2200), avoid: [正则字符串] }
   * 返回 { start, finish, teams: [{ stops, m, walk, total }], balance, pool }，选不出时返回 null
   */
  function buildQuest(area, ctx = {}) {
    const hour = ctx.hour ?? 15, target = ctx.target || 2200, budget = ctx.budget || 150;
    const avoid = (ctx.avoid || []).filter(Boolean).map((s) => new RegExp(s));
    const ok = area.pois.filter((p) => eligible(p, { ...ctx, hour }) && !avoid.some((r) => r.test(p.type + p.name + (p.tag || ""))));
    const center = { lng: area.lng, lat: area.lat };
    // 集合点：中心附近评分最高的景点或广场（大家都好找）
    const sights = ok.filter((p) => p.cat === "sight" && meters(p, center) < 700).sort((a, b) => quality(b) - quality(a));
    const named = sights.find((p) => brand(p.name) === brand(area.name) || p.name.startsWith(area.name.slice(0, 3)));
    const start = named || sights[0] || { name: area.name, lng: area.lng, lat: area.lat, cat: "sight", type: "集合点" };
    // 终点：两队走完后 ~2.5 小时的饭点，评分高、人均不超预算 30%、到时营业
    const endHour = Math.min(23, hour + 2.5);
    const foods = area.pois.filter((p) => p.cat === "food" && !BAD.test(p.type + p.name) && !CHAIN.test(p.name) && (p.rating ?? 0) >= 4 &&
      (p.cost == null || p.cost <= budget * 1.3) && openAt(p.open, endHour) !== false && !avoid.some((r) => r.test(p.type + p.name + (p.tag || ""))) &&
      meters(p, center) < 1100)
      .sort((a, b) => quality(b) - quality(a) - (meters(b, start) - meters(a, start)) / 800);
    const finish = foods[0];
    if (!finish) return null;
    // 候选打卡点：去掉集合点、同品牌只留一家，按质量取前 14 个，类别尽量多样
    const seen = new Set([brand(start.name)]);
    const pool = [];
    const byQ = ok.filter((p) => p.cat !== "food" && p.id !== start.id && meters(p, center) < 1100).sort((a, b) => quality(b) - quality(a));
    const perCat = {};
    for (const p of byQ) {
      const b = brand(p.name);
      if (seen.has(b) || (perCat[p.cat] || 0) >= 5) continue;
      seen.add(b); perCat[p.cat] = (perCat[p.cat] || 0) + 1; pool.push(p);
      if (pool.length >= 14) break;
    }
    if (pool.length < 6) return null;
    // 枚举不重叠的两组三点，打分：质量 + 类别多样 − 两队长度差 − 偏离目标长度
    const triples = [];
    for (let i = 0; i < pool.length; i++) for (let j = i + 1; j < pool.length; j++) for (let k = j + 1; k < pool.length; k++) {
      const s = [pool[i], pool[j], pool[k]], bo = bestOrder(start, s, finish);
      const cats = new Set(s.map((p) => p.cat)).size;
      triples.push({ ids: [i, j, k], ...bo, q: s.reduce((t, p) => t + quality(p), 0) + cats * 3 - Math.abs(bo.m - target) / 250 });
    }
    triples.sort((a, b) => b.q - a.q);
    const top = triples.slice(0, 160);
    let best = null;
    for (let a = 0; a < top.length; a++) for (let b = a + 1; b < top.length; b++) {
      const A = top[a], B = top[b];
      if (A.ids.some((x) => B.ids.includes(x))) continue;
      const gap = Math.abs(A.m - B.m) / Math.max(A.m, B.m);
      const s = A.q + B.q - gap * 40 - (gap > 0.15 ? 30 : 0);
      if (!best || s > best.s) best = { s, A, B, gap };
    }
    if (!best) return null;
    const team = (t) => {
      const seq = [start, ...t.order, finish];
      const legs = seq.slice(1).map((p, i) => walkMin(seq[i], p));
      const walk = legs.reduce((x, y) => x + y, 0);
      return { stops: t.order, m: Math.round(t.m), legs, walk, total: walk + DWELL * t.order.length };
    };
    return { start, finish, teams: [team(best.A), team(best.B)], balance: Math.round((1 - best.gap) * 100), pool: pool.length, hour, endHour };
  }

  // 分队：按顺序交替，保证人数差 ≤ 1；有“带娃”等偏好的人尽量分到较短的一队（P2 会用到）
  function splitTeams(members) {
    const A = [], B = [];
    members.forEach((m, i) => (i % 2 ? B : A).push(m));
    return [A, B];
  }

  // 任务卡模板（大模型不可用时使用）
  const TASKS = {
    sight: ["全队找一个最佳机位，拍一张“像明信片”的合照", "找到这里最老的一样东西，猜猜它有多少年了", "用一句话给这个地方写一条导游词，发到群里"],
    cafe: ["每人点一样没喝过的，互相盲猜对方点了什么", "问店员：这家店最受欢迎的是哪一款？", "拍一张全队举杯的照片，杯子要排成一排"],
    fun: ["来一局小比赛，输的人负责下一站的拍照", "录一段 10 秒的全队欢呼视频", "找到店里最有意思的一个角落，摆个造型拍照"],
    shop: ["每人选一件 30 元以内的小东西送给队友", "找一本书名最有意思的书，读出第一句话", "拍下最想带回家的一样东西"],
    food: ["终点集合！两队交换今天最好看的一张照片", "猜猜对方队完成了几个任务", "每人说一个今天的高光时刻"]
  };
  function taskFor(p, i = 0) { const l = TASKS[p.cat] || TASKS.sight; return l[i % l.length]; }

  function checkIn(pos, p, r = 80) { const d = Math.round(meters(pos, p)); return { ok: d <= r, d }; }

  // 沿折线按比例取点（演示模式下的“行进”）
  function along(pts, f) {
    const seg = []; let tot = 0;
    for (let i = 1; i < pts.length; i++) { const d = meters(pts[i - 1], pts[i]); seg.push(d); tot += d; }
    let want = Math.max(0, Math.min(1, f)) * tot;
    for (let i = 0; i < seg.length; i++) {
      if (want <= seg[i] || i === seg.length - 1) { const t = seg[i] ? Math.min(1, want / seg[i]) : 1; return { lng: pts[i].lng + (pts[i + 1].lng - pts[i].lng) * t, lat: pts[i].lat + (pts[i + 1].lat - pts[i].lat) * t, leg: i }; }
      want -= seg[i];
    }
    return { ...pts[pts.length - 1], leg: seg.length - 1 };
  }

  // ---------- 一句话需求 ----------
  const PREFS = [
    { id: "nospicy", re: /不(能|吃|太能吃)?辣/, label: "不吃辣", avoid: "川菜|湘菜|湖南|麻辣|火锅|串串|冒菜" },
    { id: "photo", re: /拍照|出片|摄影/, label: "想拍照" },
    { id: "kid", re: /带娃|孩子|小朋友|宝宝/, label: "带娃", avoid: "酒吧|KTV|网吧" },
    { id: "quiet", re: /安静|聊天|社恐|i人/, label: "想安静聊天" },
    { id: "nodrink", re: /不喝酒|不能喝|戒酒/, label: "不喝酒", avoid: "酒吧" },
    { id: "budget", re: /省钱|穷|学生/, label: "想省钱" }
  ];
  const CN = { 一: 1, 两: 2, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10 };
  function parseNL(t, areas = []) {
    const out = { people: 4, names: [], area: "", hour: 14, budget: 150, prefs: [], vibe: "" };
    const n = t.match(/(\d+|[一两二三四五六七八九十])\s*(个人|个|人|位)/); if (n) out.people = Math.max(2, Math.min(10, +n[1] || CN[n[1]] || 4));
    const b = t.match(/人均\s*(\d+)|预算\s*(\d+)|(\d+)\s*(块|元)/); if (b) out.budget = +(b[1] || b[2] || b[3]);
    if (/晚上|夜/.test(t)) out.hour = 18; else if (/上午|早上/.test(t)) out.hour = 10; else if (/中午/.test(t)) out.hour = 12; else if (/下午/.test(t)) out.hour = 14;
    const h = t.match(/(\d{1,2})\s*(点|:00)/); if (h) out.hour = +h[1] + (/晚上|下午/.test(t) && +h[1] < 12 ? 12 : 0);
    const a = areas.find((x) => t.includes(x.name) || (x.alias || []).some((y) => t.includes(y))); if (a) out.area = a.name;
    // “小王不吃辣，阿琳想拍照”：名字 + 偏好
    for (const seg of t.split(/[，,。；;、\s]+/)) {
      for (const p of PREFS) if (p.re.test(seg)) {
        const who = (seg.split(p.re)[0].replace(/(想|要|会|有点|比较|特别|很|也|都|还)+$/, "").match(/([一-龥]{1,3})$/) || [])[1];
        const name = who && !/有人|大家|我们|都|也|人均|想|要/.test(who) ? who.replace(/^(和|跟|还有)/, "") : "";
        out.prefs.push({ who: name || "有人", pref: p.id });
        if (name && !out.names.includes(name)) out.names.push(name);
      }
    }
    out.people = Math.max(out.people, out.names.length + 1);
    return out;
  }

  // ---------- 校验大模型输出 ----------
  const str = (x, n) => (typeof x === "string" ? x.replace(/[<>`]/g, "").trim().slice(0, n) : "");
  function sanitizeIntent(o, fallback) {
    const f = fallback || parseNL("");
    if (!o || typeof o !== "object") return f;
    const num = (x, lo, hi, d) => (Number.isFinite(+x) ? Math.max(lo, Math.min(hi, Math.round(+x))) : d);
    const ids = PREFS.map((p) => p.id);
    return {
      people: num(o.people, 2, 10, f.people), area: str(o.area, 30) || f.area, city: str(o.city, 12) || "",
      hour: num(o.hour, 6, 22, f.hour), budget: num(o.budget, 20, 1000, f.budget), vibe: str(o.vibe, 20),
      names: Array.isArray(o.names) ? o.names.map((x) => str(x, 6)).filter(Boolean).slice(0, 9) : f.names,
      prefs: Array.isArray(o.prefs) ? o.prefs.filter((p) => p && ids.includes(p.pref)).map((p) => ({ who: str(p.who, 6) || "有人", pref: p.pref })).slice(0, 12) : f.prefs
    };
  }
  function sanitizeStory(o, quest) {
    const n = quest ? quest.teams.reduce((t, x) => t + x.stops.length, 0) + 1 : 0;
    if (!o || typeof o !== "object") return null;
    const tasks = Array.isArray(o.tasks) ? o.tasks.slice(0, n).map((x) => ({ id: str(x && x.id, 20), task: str(x && x.task, 40), why: str(x && x.why, 40) })) : [];
    return { title: str(o.title, 20), intro: str(o.intro, 90), teamNames: Array.isArray(o.teamNames) ? o.teamNames.slice(0, 2).map((x) => str(x, 8)) : [], tasks };
  }

  return { meters, walkMin, merc, toPx, openAt, eligible, quality, buildQuest, splitTeams, taskFor, checkIn, along, parseNL, sanitizeIntent, sanitizeStory, PREFS, CAT, DWELL };
});
