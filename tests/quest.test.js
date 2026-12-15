// 聚点 · 城市探索打卡赛：算法与 AI 链路单元测试（数据为 explore_data.js 里的高德实测快照，不联网）
// 运行：node tests/quest.test.js（Node 18+，无第三方依赖）
const assert = require("node:assert/strict");
const path = require("node:path");
const Q = require(path.join(__dirname, "..", "quest.js"));
const AI = require(path.join(__dirname, "..", "ai.js"));
const E = require(path.join(__dirname, "..", "explore_data.js"));

let pass = 0;
const tests = [];
const test = (name, fn) => tests.push([name, fn]);

test("营业时间解析：普通、跨午夜、多段、未知", () => {
  assert.equal(Q.openAt("10:00-22:00", 14), true);
  assert.equal(Q.openAt("10:00-22:00", 22), false);
  assert.equal(Q.openAt("18:00-02:00", 23), true);
  assert.equal(Q.openAt("11:00-14:00 17:00-21:00", 15), false);
  assert.equal(Q.openAt("周一至周日 09:00-21:00", 19), true);
  assert.equal(Q.openAt("", 14), null);
});
test("打卡点过滤：培训机构、低分、下午的酒吧、超预算都不要", () => {
  const base = { cat: "fun", type: "娱乐场所", name: "某地", rating: 4.5, cost: 50, open: "" };
  assert.ok(Q.eligible(base, { hour: 14 }));
  assert.ok(!Q.eligible({ ...base, type: "培训机构" }, { hour: 14 }));
  assert.ok(!Q.eligible({ ...base, rating: 3.2 }, { hour: 14 }));
  assert.ok(!Q.eligible({ ...base, type: "酒吧" }, { hour: 14 }));
  assert.ok(Q.eligible({ ...base, type: "酒吧" }, { hour: 20 }));
  assert.ok(!Q.eligible({ ...base, type: "酒吧" }, { hour: 20, noAlcohol: true }));
  assert.ok(!Q.eligible({ ...base, cost: 400 }, { hour: 14, budget: 150 }));
});
test("三个实测片区都能编出两队路线：不重叠、长度差 ≤ 15%、每队 3 站", () => {
  for (const a of E.areas) for (const hour of [10, 14, 19]) {
    const q = Q.buildQuest(a, { hour, budget: 150 });
    assert.ok(q, `${a.name} ${hour} 点没有结果`);
    const [A, B] = q.teams;
    assert.equal(A.stops.length, 3); assert.equal(B.stops.length, 3);
    assert.ok(!A.stops.some((p) => B.stops.includes(p)), "两队有重复打卡点");
    assert.ok(Math.abs(A.m - B.m) / Math.max(A.m, B.m) <= 0.15, `${a.name} 两队长度差太大`);
    assert.equal(q.finish.cat, "food");
    for (const p of [...A.stops, ...B.stops]) assert.ok(Q.eligible(p, { hour, budget: 150 }), p.name + " 不合格");
  }
});
test("偏好过滤：不吃辣时终点不是川湘菜/火锅，带娃时没有酒吧和 KTV", () => {
  for (const a of E.areas) {
    const q = Q.buildQuest(a, { hour: 19, budget: 150, avoid: ["川菜|湘菜|湖南|麻辣|火锅|串串|冒菜", "酒吧|KTV|网吧|密室"] });
    assert.ok(q);
    assert.ok(!/川菜|湘菜|湖南|麻辣|火锅|串串|冒菜/.test(q.finish.type + q.finish.name));
    for (const p of q.teams.flatMap((t) => t.stops)) assert.ok(!/酒吧|KTV/.test(p.type + p.name), p.name);
  }
});
test("定位打卡：80 米内算到，之外不算", () => {
  const p = { lng: 113.9242, lat: 22.5375 };
  assert.equal(Q.checkIn({ lng: 113.9246, lat: 22.5377 }, p).ok, true);
  assert.equal(Q.checkIn({ lng: 113.9262, lat: 22.5375 }, p).ok, false);
});
test("墨卡托投影：中心点落在图片中央，东边在右、北边在上", () => {
  const c = { lng: 113.92, lat: 22.53 };
  assert.deepEqual(Q.toPx(c, c, 16, [1024, 1024]).map(Math.round), [512, 512]);
  const [x, y] = Q.toPx({ lng: 113.925, lat: 22.535 }, c, 16, [1024, 1024]);
  assert.ok(x > 512 && y < 512);
});
test("一句话解析（规则兜底）：人数、片区、预算、谁有什么偏好", () => {
  const r = Q.parseNL("5个人周六下午在南头古城玩，人均150，小王不吃辣，阿琳想拍照，老陈带娃", E.areas);
  assert.equal(r.people, 5); assert.equal(r.area, "南头古城"); assert.equal(r.budget, 150); assert.equal(r.hour, 14);
  assert.deepEqual(r.prefs, [{ who: "小王", pref: "nospicy" }, { who: "阿琳", pref: "photo" }, { who: "老陈", pref: "kid" }]);
});
test("大模型输出校验：越界数字被截断、未知偏好被丢弃、HTML 被去掉", () => {
  const r = Q.sanitizeIntent({ people: 99, hour: 30, budget: "abc", area: "<img src=x>南头", prefs: [{ who: "<b>王</b>", pref: "photo" }, { who: "x", pref: "hack" }] }, Q.parseNL(""));
  assert.equal(r.people, 10); assert.equal(r.hour, 22); assert.equal(r.budget, 150);
  assert.ok(!/[<>]/.test(r.area + r.prefs[0].who)); assert.equal(r.prefs.length, 1);
  assert.equal(Q.sanitizeStory("not an object"), null);
});

// AI 链路：用一个“假大模型”按脚本返回，验证工具调用循环、补齐与兜底
test("AI 链路：大模型漏调的类别会被自动补齐，任务卡缺失时用模板", async () => {
  let n = 0;
  const fake = async (messages, o) => {
    n++;
    if (o.json && /需求理解/.test(messages[0].content)) return { msg: { content: JSON.stringify({ people: 4, area: "华侨城创意园", hour: 15, budget: 120, prefs: [] }) }, usage: { total_tokens: 10 }, ms: 1, model: "fake" };
    if (o.tools && !messages.some((m) => m.role === "tool")) return { msg: { role: "assistant", content: "", tool_calls: [
      { id: "1", type: "function", function: { name: "maps_geo", arguments: JSON.stringify({ address: "华侨城创意园" }) } },
      { id: "2", type: "function", function: { name: "maps_around_search", arguments: JSON.stringify({ location: "113.993477,22.537349", radius: 1200, types: AI.TYPES.cafe.types }) } }] }, usage: {}, ms: 1, model: "fake" };
    if (o.tools) return { msg: { role: "assistant", content: "适合" }, usage: {}, ms: 1, model: "fake" };
    return { msg: { content: JSON.stringify({ title: "测试赛", tasks: [] }) }, usage: {}, ms: 1, model: "fake" };
  };
  const log = [];
  const R = await AI.run({ nl: "4个人去华侨城", Q, tools: AI.snapshotTools({ E, log: (e) => log.push(e), Q }), chat: fake, areas: E.areas });
  assert.equal(R.area.name, "华侨城创意园");
  assert.equal(new Set(log.filter((e) => e.mcp === "maps_around_search").map((e) => e.params.types)).size, 5, "五类都应查到");
  assert.ok(log.some((e) => e.mcp === "maps_weather"));
  assert.equal(R.story.title, "测试赛");
  assert.ok(Object.values(R.story.tasks).every((t) => t.task && !t.ai));
  assert.equal(R.steps.map((s) => s.status).join(), "done,done,done,done");
});
test("AI 链路：没有大模型时全走规则和模板，仍然出结果", async () => {
  const R = await AI.run({ nl: "6个人晚上去蛇口海上世界，不喝酒", Q, tools: AI.snapshotTools({ E, Q }), chat: null, areas: E.areas });
  assert.equal(R.intent.people, 6); assert.equal(R.area.name, "蛇口海上世界");
  for (const p of R.quest.teams.flatMap((t) => t.stops)) assert.ok(!/酒吧/.test(p.type), p.name);
});

test("照顾规则：适合拍照 / 带娃 / 安静的地点能认出来", () => {
  assert.ok(Q.serves({ cat: "sight", type: "旅游景点", name: "南头古城" }, "photo"));
  assert.ok(Q.serves({ cat: "sight", type: "博物馆", name: "南山博物馆" }, "kid"));
  assert.ok(Q.serves({ cat: "cafe", type: "咖啡厅", name: "某咖啡" }, "quiet"));
  assert.ok(!Q.serves({ cat: "fun", type: "KTV", name: "纯K" }, "quiet"));
  assert.ok(Q.serves({ cat: "cafe", type: "甜品店", name: "x", cost: 30 }, "budget", 150));
});
test("分队：人数差 ≤ 1，带娃的人分到能照顾到他的一队", () => {
  const a = E.areas[0], q = Q.buildQuest(a, { hour: 14, budget: 150, prefs: ["kid", "quiet"] });
  const people = [{ name: "我", prefs: [] }, { name: "老陈", prefs: ["kid"] }, { name: "小林", prefs: ["quiet"] }, { name: "阿杰", prefs: [] }, { name: "小雨", prefs: [] }];
  const teams = Q.assignTeams(people, q);
  assert.ok(Math.abs(teams[0].length - teams[1].length) <= 1);
  assert.equal(teams.flat().length, 5);
  const r = Q.careReport(teams, q);
  const alt = Q.careReport(Q.splitTeams(people), q);
  assert.ok(r.ok >= alt.ok, "按偏好分队不应比交替分队差");
});
test("放宽：条件凑不齐时逐个放宽并记录", () => {
  const tiny = { ...E.areas[0], pois: E.areas[0].pois.filter((p) => p.cat !== "food" || /川菜|湘菜|火锅/.test(p.type)) };
  const q = AI.plan(Q, tiny, { hour: 14, budget: 150, prefs: [{ who: "小王", pref: "nospicy" }] }, null);
  if (q) assert.deepEqual(q.relaxed, ["不吃辣"]);
});

// 照顾率对比：同样的片区和人，「不看偏好选点 + 交替分队」vs 聚点（偏好加分 + 按偏好分队）
const bench = (() => {
  const rnd = ((s) => () => ((s = (s * 16807) % 2147483647) / 2147483647))(11);
  const ids = Q.PREFS.map((p) => p.id);
  let base = 0, ours = 0, total = 0, n = 0;
  for (let k = 0; k < 60; k++) {
    const a = E.areas[k % 3], size = 4 + Math.floor(rnd() * 4), hour = [10, 14, 19][Math.floor(rnd() * 3)];
    const people = Array.from({ length: size }, (_, i) => ({ name: "p" + i, prefs: rnd() < 0.6 ? [ids[Math.floor(rnd() * ids.length)]] : [] }));
    const prefs = people.flatMap((p) => p.prefs);
    if (!prefs.length) continue;
    const intent = { hour, budget: 150, prefs: people.flatMap((p) => p.prefs.map((id) => ({ who: p.name, pref: id }))) };
    const q0 = Q.buildQuest(a, { hour, budget: 150 }), q1 = AI.plan(Q, a, intent, null);
    if (!q0 || !q1) continue;
    base += Q.careReport(Q.splitTeams(people), q0).ok; ours += Q.careReport(Q.assignTeams(people, q1), q1).ok; total += prefs.length; n++;
  }
  return { n, total, base: Math.round(base / total * 100), ours: Math.round(ours / total * 100) };
})();
test(`照顾率：聚点 ${bench.ours}% > 不看偏好 ${bench.base}%（${bench.n} 组随机聚会，${bench.total} 条偏好）`, () => assert.ok(bench.ours > bench.base));

(async () => {
  console.log("城市探索打卡赛");
  for (const [name, fn] of tests) {
    try { await fn(); pass++; console.log("  ✓", name); } catch (e) { console.error("  ✗", name, "\n   ", e.message); process.exitCode = 1; }
  }
  console.log(`\n${pass}/${tests.length} 项通过${process.exitCode ? "，有失败" : ""}`);
})();
