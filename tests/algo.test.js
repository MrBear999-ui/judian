// 聚点 · 算法单元测试 + 基准实验复现
// 运行：node tests/algo.test.js（Node 18+，无第三方依赖）
const assert = require("node:assert/strict");
const path = require("node:path");
global.window = {};
require(path.join(__dirname, "..", "data.js"));
const D = window.JD_DATA;
const A = require(path.join(__dirname, "..", "algo.js"));

let pass = 0;
const test = (name, fn) => { try { fn(); pass++; console.log("  ✓", name); } catch (e) { console.error("  ✗", name, "\n   ", e.message); process.exitCode = 1; } };
const P = (n) => D.PLACES.find((p) => p.name === n);

console.log("需求解析");
test("火锅局：人数/品类/预算/出行/时间都能识别", () => {
  const r = A.parseNL("周六晚上7点，5个人想吃火锅，人均100左右，大家都坐地铁", { people: 2, cat: "咖啡", budget: 0, mode: "bike", hour: 0, day: "今天" }, D.CATEGORIES);
  assert.deepEqual(r, { people: 5, cat: "火锅", budget: 100, mode: "transit", hour: 19, day: "周六" });
});
test("中文数字与“下午”换算", () => {
  const r = A.parseNL("明天下午3点三个人喝咖啡，骑车", { people: 5, cat: "火锅", budget: 100, mode: "transit", hour: 19, day: "周六" }, D.CATEGORIES);
  assert.equal(r.people, 3); assert.equal(r.cat, "咖啡"); assert.equal(r.hour, 15); assert.equal(r.mode, "bike"); assert.equal(r.day, "明天");
});
test("人数被限制在 2–8", () => {
  assert.equal(A.parseNL("20个人吃火锅", { people: 5 }, D.CATEGORIES).people, 8);
});

console.log("公平指标与打分");
test("通勤完全相同 → 公平指数 100", () => assert.equal(A.stats([30, 30, 30]).fair, 100));
test("差距越大公平指数越低", () => assert.ok(A.stats([10, 60]).fair < A.stats([30, 40]).fair));
test("权重滑杆两端与中点", () => {
  assert.deepEqual(A.weightsFor(0), A.W_FAIR); assert.deepEqual(A.weightsFor(100), A.W_FAST);
  const m = A.weightsFor(50); assert.ok(m.max < A.W_FAIR.max && m.max > A.W_FAST.max);
});
test("前三名来自不同商圈", () => {
  const ms = ["南方科技大学", "福田CBD", "宝安中心", "华强北"].map(P);
  const R = A.solve(D, ms, { people: 4, cat: "火锅", budget: 100, mode: "transit", hour: 19, day: "周六" });
  assert.equal(R.top.length, 3); assert.equal(new Set(R.top.map((t) => t.v.area)).size, 3);
});
test("聚点首选的最远者通勤不长于发起人附近方案", () => {
  const ms = ["前海", "龙华红山", "华强北", "坂田"].map(P);
  const R = A.solve(D, ms, { people: 4, cat: "火锅", budget: 100, mode: "transit", hour: 19, day: "周六" });
  assert.ok(R.top[0].max <= R.base.max);
});
test("偏好调到“总时间最短”后，首选的平均通勤不变长", () => {
  const ms = ["前海", "龙华红山", "华强北", "坂田", "南方科技大学"].map(P), req = { people: 5, cat: "咖啡", budget: 40, mode: "transit", hour: 15, day: "周三" };
  const fair = A.solve(D, ms, req, A.weightsFor(0)).top[0], fast = A.solve(D, ms, req, A.weightsFor(100)).top[0];
  assert.ok(fast.avg <= fair.avg + 1e-9);
});
test("碳排放：骑行为 0，公交比开车少", () => {
  const ms = ["前海", "华强北"].map(P), v = { v: D.VENUES[0] };
  assert.equal(A.carbon(ms, v, v, "bike").kg, 0);
  assert.ok(A.carbon(ms, v, v, "transit").vsDrive > 0);
});

console.log("邀请链接安全校验");
test("脚本注入被清洗，非法品类/出行方式回落默认", () => {
  const o = A.sanitizeShared({ h: "<img src=x onerror=alert(1)>", r: { cat: "<script>", mode: "rocket", budget: "1\" onfocus=alert(1)", hour: 99, day: "x" },
    m: [{ name: "<b>坏人</b>", place: "\"><svg onload=alert(1)>", lng: "abc", lat: 22.5 }, { name: "小林", place: "科技园", lng: 113.95, lat: 22.54 }] }, D);
  assert.ok(!/[<>"]/.test(o.host + o.members.map((m) => m.name + m.place).join("")));
  assert.equal(o.req.cat, Object.keys(D.CATEGORIES)[0]); assert.equal(o.req.mode, "transit");
  assert.equal(o.req.budget, 100); assert.equal(o.req.hour, 23); assert.equal(o.req.day, "周六");
  assert.ok(Number.isFinite(o.members[0].lng));
});
test("少于 2 人或格式不对直接拒绝", () => {
  assert.throws(() => A.sanitizeShared({ m: [{ name: "a" }] }, D));
  assert.throws(() => A.sanitizeShared("oops", D));
});
test("超过 8 人只保留前 8 个", () => {
  const m = Array.from({ length: 12 }, (_, i) => ({ name: "p" + i, lng: 114, lat: 22.6 }));
  assert.equal(A.sanitizeShared({ m }, D).members.length, 8);
});

console.log("基准实验（300 组随机聚会，固定种子）");
console.log("找搭子 · 顺路匹配");
const WTS = D.DESTS.find((d) => d.id === "wts"), ST = D.STATIONS;
test("同一方向的两个人会在途中汇合，每人绕路不超过 15 分钟", () => {
  const p = A.meetPlan([P("南方科技大学"), P("大学城")], WTS, ST, "transit");
  assert.ok(p.hub, "应找到汇合点"); assert.ok(Math.max(...p.extra) <= 15); assert.ok(p.together >= 8);
});
test("方向相反的两个人不硬凑，直接在目的地汇合", () => {
  const p = A.meetPlan([P("宝安中心"), P("龙岗大运")], D.DESTS.find((d) => d.id === "hlgw"), ST, "transit");
  assert.equal(p.hub, null); assert.deepEqual(p.extra, [0, 0]);
});
test("顺路分：同路同时间 > 同路但差两小时", () => {
  const me = { ...P("南方科技大学"), time: "06:00", tags: ["爬山"] };
  const a = A.buddyMatch(me, { ...P("大学城"), time: "06:00", tags: ["爬山"] }, WTS, ST, "transit");
  const b = A.buddyMatch(me, { ...P("大学城"), time: "08:00", tags: ["爬山"] }, WTS, ST, "transit");
  assert.ok(a.score > b.score);
});
test("同去的人按种子可复现，位置模糊到约 1 公里", () => {
  assert.deepEqual(A.genGoers(D, WTS, 3), A.genGoers(D, WTS, 3));
  const f = A.fuzz({ lng: 113.99912, lat: 22.59634 }); assert.deepEqual(f, { lng: 114, lat: 22.6 });
});
test("组局：每个局都有汇合点，且一个人只在一个局里", () => {
  const gs = A.genGroups(A.genGoers(D, WTS, 1), WTS, ST, "transit"), ids = gs.flatMap((g) => g.members.map((m) => m.id));
  assert.ok(gs.length >= 1 && gs.every((g) => g.plan.hub)); assert.equal(new Set(ids).size, ids.length);
});
test("群邀请链接：未知目的地 / 汇合点被拒，文字里的 HTML 被去掉", () => {
  assert.throws(() => A.sanitizeGroup({ d: "x", t: "06:00" }, D));
  assert.throws(() => A.sanitizeGroup({ d: "wts", h: "nope", t: "06:00" }, D));
  assert.throws(() => A.sanitizeGroup({ d: "wts", t: "<b>" }, D));
  const g = A.sanitizeGroup({ d: "wts", h: "tl", t: "6:00", n: "<img src=x onerror=alert(1)>", k: "日出\"小队" }, D);
  assert.equal(g.t, "06:00"); assert.ok(!/[<>"]/.test(g.n + g.k));
});

const b = A.benchmark(D, 300, 7);
test("结果可复现", () => assert.deepEqual(A.benchmark(D, 300, 7), b));
test("最远者通勤：聚点 < 几何中心 < 发起人附近", () => assert.ok(b.ours.max < b.center.max && b.center.max < b.host.max));
test("公平指数：聚点最高", () => assert.ok(b.ours.fair > b.center.fair && b.ours.fair > b.host.fair));
console.table({ 发起人附近: b.host, 几何中心: b.center, 聚点: b.ours });
console.log(`  最远者通勤 −${Math.round((1 - b.ours.max / b.host.max) * 100)}%（对比发起人附近），${b.winRate}% 的场景最远者少跑 ≥10 分钟；${b.notWorse}% 的场景不差于几何中心`);
console.log(`\n${pass} 项通过${process.exitCode ? "，有失败" : ""}`);
