// 社区数据：去过的地方、动态（文字/照片/视频）、点赞、关注、找搭子标记、聊天
// 现在是纯前端：你发布的内容存在本机（文字在 localStorage，照片视频在 IndexedDB）；
// 「示例用户」的动态和标记是演示数据，界面上都标了「示例」。接后端时只需替换这一层。
(function (g) {
  const KEY = "jd_soc";
  const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { return {}; } };
  const S = Object.assign({ visited: {}, posts: [], liked: {}, follow: {}, plans: [], chats: {} }, load());
  const save = () => localStorage.setItem(KEY, JSON.stringify(S));
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

  // ---------- 照片、视频：IndexedDB ----------
  let dbp = null;
  const db = () => dbp || (dbp = new Promise((ok, no) => { const r = indexedDB.open("jd_media", 1); r.onupgradeneeded = () => r.result.createObjectStore("m"); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); }));
  const tx = async (mode, fn) => { const d = await db(); return new Promise((ok, no) => { const t = d.transaction("m", mode), q = fn(t.objectStore("m")); t.oncomplete = () => ok(q && q.result); t.onerror = () => no(t.error); }); };
  const urls = {};
  async function putMedia(file) { const id = "m" + uid(); await tx("readwrite", (s) => s.put(file, id)); urls[id] = URL.createObjectURL(file); return { id, type: file.type.startsWith("video") ? "video" : "image" }; }
  async function mediaURL(id) { if (urls[id]) return urls[id]; const b = await tx("readonly", (s) => s.get(id)); return b ? (urls[id] = URL.createObjectURL(b)) : ""; }

  // ---------- 示例用户（演示数据，确定性生成） ----------
  const D = g.JD_DATA, NAMES = D.BUDDY.names, TAGS = D.BUDDY.tags;
  const hash = (s) => { let h = 2166136261; for (const c of String(s)) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; };
  const users = NAMES.map((n, i) => ({ id: "u" + i, name: n, av: i, tag: TAGS[i % TAGS.length], demo: true }));
  const user = (id) => (id === "me" ? { id: "me", name: "我", av: 5, me: true } : users[+String(id).slice(1)] || users[0]);
  const LINES = {
    sight: ["下午光线特别好，随手拍都出片", "人不算多，慢慢逛一个小时刚好", "有点晒，记得带伞和水", "适合带朋友第一次来，故事挺多"],
    cafe: ["靠窗位置很舒服，适合坐下来聊天", "招牌拿铁不错，甜品一般", "周末要排一会儿，工作日去更好", "店不大但很安静，音乐好听"],
    fun: ["几个人一起玩很热闹，推荐", "价格还行，玩一次挺尽兴", "晚上去氛围更好", "适合团建，老板很热情"],
    shop: ["小店很多，能逛很久", "有几家文创挺有意思", "东西不便宜，看看就好", "拍照的角落不少"],
    food: ["分量足，几个人点四五个菜刚好", "味道在线，就是要排队", "适合聚餐，包间要提前订", "环境不错，人均和高德写的差不多"],
  };
  function demoPosts(poi) {
    const h = hash(poi.id), n = poi.rating >= 4.3 ? 2 + (h % 2) : poi.rating >= 4 ? h % 3 : h % 2, out = [], L = LINES[poi.cat] || LINES.sight;
    for (let i = 0; i < n; i++) {
      const hh = hash(poi.id + i), stars = Math.max(3, Math.min(5, Math.round((poi.rating || 4.2) + ((hh % 5) - 2) * 0.3)));
      out.push({ id: `d-${poi.id}-${i}`, poi: poi.id, user: "u" + (hh % users.length), text: L[(hh >>> 3) % L.length], stars, media: [], ts: Date.now() - ((hh % 40) + 1) * 3600e3 * 6, likes: 3 + (hh % 120), demo: true });
    }
    return out;
  }
  const postsOf = (poi) => [...S.posts.filter((p) => p.poi === poi.id), ...demoPosts(poi)].sort((a, b) => likes(b) - likes(a) || b.ts - a.ts);
  const likes = (p) => (p.likes || 0) + (S.liked[p.id] ? 1 : 0);
  function like(id) { S.liked[id] ? delete S.liked[id] : (S.liked[id] = 1); save(); return !!S.liked[id]; }
  function follow(uid2) { S.follow[uid2] ? delete S.follow[uid2] : (S.follow[uid2] = 1); save(); g.dispatchEvent(new Event("jd:follow")); return !!S.follow[uid2]; }
  // 第一次打开时默认关注 2 位示例用户，方便看到「关注的人去过」；随时可以取消
  if (!S.seeded) { S.seeded = 1; ["u2", "u7"].forEach((id) => (S.follow[id] = 1)); save(); }
  // 我关注的人里，谁在这个地点发过动态（去过、评价过）
  const followedAt = (poi) => [...new Set(postsOf(poi).filter((p) => S.follow[p.user]).map((p) => p.user))].map(user);
  async function post(poi, { text, stars, files }) {
    const media = []; for (const f of files || []) media.push(await putMedia(f));
    const p = { id: "p" + uid(), poi: poi.id, poiName: poi.name, user: "me", text, stars, media, ts: Date.now(), likes: 0 };
    S.posts.unshift(p); S.visited[poi.id] = S.visited[poi.id] || Date.now(); save(); return p;
  }
  function visit(poi, on = true) { on ? (S.visited[poi.id] = S.visited[poi.id] || Date.now()) : delete S.visited[poi.id]; save(); }

  // ---------- 找搭子标记 ----------
  const DAYS = ["今天", "明天", "周六", "周日"], SLOTS = { 上午: "09:00-12:00", 下午: "14:00-18:00", 晚上: "19:00-22:00" };
  function demoPlans() {
    const spots = [...D.DESTS.map((d) => ({ name: d.name, lng: d.lng, lat: d.lat, what: d.tag })), ...D.PLACES.slice(0, 10).map((p) => ({ name: p.name, lng: p.lng, lat: p.lat, what: "逛逛" }))];
    return spots.slice(0, 14).map((s, i) => {
      const h = hash(s.name), slot = Object.keys(SLOTS)[h % 3];
      return { id: "dp" + i, user: "u" + ((h >>> 2) % users.length), name: s.name, lng: s.lng + ((h % 7) - 3) * 0.002, lat: s.lat + (((h >>> 4) % 7) - 3) * 0.002, day: DAYS[(h >>> 5) % 4], slot, what: s.what, note: D.BUDDY.bios[(h >>> 7) % D.BUDDY.bios.length], want: 1 + (h % 4), demo: true };
    });
  }
  const plans = () => [...S.plans, ...demoPlans()];
  function addPlan(p) { const x = { id: "pl" + uid(), user: "me", want: 1, ts: Date.now(), ...p }; S.plans.unshift(x); save(); return x; }
  function removePlan(id) { S.plans = S.plans.filter((p) => p.id !== id); save(); }
  const chat = (pid) => S.chats[pid] || [];
  function say(pid, from, text) { (S.chats[pid] = S.chats[pid] || []).push({ from, text, ts: Date.now() }); save(); }
  const REPLY = ["好呀！{slot}我都有空，到了在{name}门口集合？", "可以的～你大概几个人？我这边就我自己", "我第一次去，你熟吗？熟的话跟你走", "行，我建个群拉你，出发前一天再确认下时间", "我会带点零食和水，AA 就行"];
  const autoReply = (p, n) => REPLY[(hash(p.id) + n) % REPLY.length].replace("{slot}", p.day + p.slot).replace("{name}", p.name);

  function stats() {
    const mine = S.posts.length, got = S.posts.reduce((t, p) => t + likes(p), 0);
    return { visited: Object.keys(S.visited).length, posts: mine, follow: Object.keys(S.follow).length, liked: got, plans: S.plans.length };
  }
  g.JD_SOC = { S, save, user, users, postsOf, followedAt, likes, like, follow, post, visit, mediaURL, plans, addPlan, removePlan, chat, say, autoReply, DAYS, SLOTS, stats, hash };
})(window);
