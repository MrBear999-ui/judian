#!/usr/bin/env node
/* 聚点 · 命令行版：用高德 Web 服务 API 跑完整流程（与网页实时模式同一套算法 algo.js）
 *
 * 用法：
 *   AMAP_WEB_KEY=你的Web服务Key node cli/judian.mjs [任务文件.json]
 *   node cli/judian.mjs cli/tasks/1_火锅_5人_地铁.json --keyfile ../amap_key.local.txt   # 文件里写 WEB_KEY=...
 *
 * 任务文件：{ city, citycode, nl: "一句话需求", members: [{ name, addr }] }
 * 输出：终端打印 TOP 3 与两种常见做法的对比；cli/out/ 下写入 结果 JSON 和 调用日志 JSON（日志不含 Key）。
 *
 * 调用的高德 Web 服务（括号内为高德 MCP Server 中的对应工具）：
 *   /v3/geocode/geo（maps_geo） /v5/place/around（maps_around_search）
 *   /v5/direction/transit/integrated、/v5/direction/driving、/v5/direction/bicycling（maps_direction_*）
 */
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
globalThis.window = {};
require(join(here, "..", "data.js"));
const D = globalThis.window.JD_DATA;
const A = require(join(here, "..", "algo.js"));

// ---------- 参数与 Key ----------
const args = process.argv.slice(2);
const taskPath = args.find((a) => a.endsWith(".json")) || join(here, "tasks/1_火锅_5人_地铁.json");
const kf = args.includes("--keyfile") ? args[args.indexOf("--keyfile") + 1] : null;
let KEY = process.env.AMAP_WEB_KEY || "";
if (!KEY && kf) KEY = (readFileSync(kf, "utf8").match(/WEB_KEY\s*=\s*(\w+)/) || [])[1] || "";
if (!KEY) { console.error("缺少高德 Web 服务 Key：设置环境变量 AMAP_WEB_KEY，或用 --keyfile 指向写有 WEB_KEY=... 的文件"); process.exit(2); }
const task = JSON.parse(readFileSync(taskPath, "utf8"));

// ---------- 带日志、限速、重试的调用 ----------
const LOG = [];
const MCP = { geocode: "maps_geo", around: "maps_around_search", transit: "maps_direction_transit_integrated", drive: "maps_direction_driving", bike: "maps_direction_bicycling" };
const PATH = { geocode: "/v3/geocode/geo", around: "/v5/place/around", transit: "/v5/direction/transit/integrated", drive: "/v5/direction/driving", bike: "/v5/direction/bicycling" };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let last = 0;
async function amap(kind, params) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const wait = last + 340 - Date.now(); if (wait > 0) await sleep(wait); // 个人开发者 Key 有 QPS 限制
    last = Date.now();
    const t0 = performance.now();
    const url = "https://restapi.amap.com" + PATH[kind] + "?" + new URLSearchParams({ ...params, key: KEY });
    let j, err = null;
    try { j = await (await fetch(url)).json(); } catch (e) { err = e.message; }
    const ms = Math.round(performance.now() - t0);
    const ok = j && j.status === "1";
    LOG.push({ t: new Date().toLocaleTimeString("zh-CN", { hour12: false }), kind, api: PATH[kind], mcp: MCP[kind], params, status: ok ? "成功" : `失败：${err || j.info + " " + j.infocode}`, ms, live: true });
    if (ok) return j;
    if (j && /QPS|LIMIT/i.test(j.info) && attempt < 3) { await sleep(1200 * (attempt + 1)); continue; }
    return null;
  }
}
const ll = (s) => { const [lng, lat] = s.split(",").map(Number); return { lng, lat }; };
const fmt = (p) => `${p.lng.toFixed(6)},${p.lat.toFixed(6)}`;

// ---------- 1. 需求解析 ----------
const req = A.parseNL(task.nl, { people: task.members.length, cat: "火锅", budget: 100, mode: "transit", hour: 19, day: "周六" }, D.CATEGORIES);
req.people = task.members.length;
console.log(`\n需求：${task.nl}\n解析：${req.people} 人 · ${req.cat} · 人均 ${req.budget} · ${{ transit: "公交地铁", drive: "驾车", bike: "骑行" }[req.mode]} · ${req.day} ${req.hour}:00 · ${task.city}\n`);

// ---------- 2. 定位成员 ----------
const members = [];
for (const m of task.members) {
  const j = await amap("geocode", { address: m.addr, city: task.city });
  const g = j && j.geocodes && j.geocodes[0];
  if (!g) { console.error(`没找到地址：${m.addr}`); process.exit(1); }
  members.push({ name: m.name, addr: m.addr, ...ll(g.location) });
  console.log(`  定位 ${m.name.padEnd(4)} ${m.addr} → ${g.formatted_address}`);
}

// ---------- 3. 候选场所 ----------
const poiToVenue = (p) => ({ id: p.id, name: p.name, cat: req.cat, area: (p.business && p.business.business_area) || p.adname || p.name, zone: (p.business && p.business.business_area) || A.zoneOf(ll(p.location), p.adname), ...ll(p.location),
  price: p.business && +p.business.cost ? Math.round(+p.business.cost) : null, rating: p.business && +p.business.rating ? +p.business.rating : null, pop: 0.7 });
const types = D.CATEGORIES[req.cat].types; // 有高德 POI 分类码的品类用分类过滤，结果更准
const around = async (c, radius, size = 20) => ((await amap("around", { keywords: req.cat, ...(types ? { types } : {}), location: fmt(c), radius, page_size: size, sortrule: "weight", show_fields: "business" })) || {}).pois || [];
const c = A.centroid(members), lists = [];
for (const p of A.searchCenters(members)) lists.push((await around(p, 3000, 12)).map(poiToVenue));
if (lists.flat().length < 3) lists.push((await around(c, 15000)).map(poiToVenue));
const cands = A.diversify(lists, 10);
// 基线 A：发起人附近最近的同品类店（大家最常见的约法）
const hostPoi = (await around(members[0], 3000, 5))[0];
const hostVenue = hostPoi ? poiToVenue(hostPoi) : null;
console.log(`\n  在大家中间找到 ${cands.length} 个候选；发起人附近最近的是「${hostVenue ? hostVenue.name : "无"}」`);

// ---------- 4. 路线规划 ----------
const kind = req.mode === "drive" ? "drive" : req.mode === "bike" ? "bike" : "transit";
async function minutes(a, v) {
  const p = { origin: fmt(a), destination: fmt(v) };
  let sec = null;
  if (kind === "transit") { const j = await amap("transit", { ...p, city1: task.citycode, city2: task.citycode, show_fields: "cost" }); const t = j && j.route && j.route.transits && j.route.transits[0]; sec = t && t.cost && +t.cost.duration; }
  else if (kind === "drive") { const j = await amap("drive", { ...p, show_fields: "cost" }); const t = j && j.route && j.route.paths && j.route.paths[0]; sec = t && t.cost && +t.cost.duration; }
  else { const j = await amap("bike", p); const t = j && j.route && j.route.paths && j.route.paths[0]; sec = t && +t.duration; }
  return sec ? Math.round(sec / 60) : A.estMinutes(a, v, req.mode, req.hour); // 接口没结果时（例如很近、无需换乘）用估算兜底
}
const score = async (v) => { const times = []; for (const m of members) times.push(await minutes(m, v)); return A.scoreVenue(v, times, req, D.CATEGORIES); };
const scored = [];
for (const v of cands) { scored.push(await score(v)); process.stdout.write(`\r  路线规划 ${scored.length}/${cands.length} 个候选`); }
console.log("");
const top = A.pickTop(scored);
const center = scored.slice().sort((a, b) => A.km(c, a.v) - A.km(c, b.v))[0];
const host = hostVenue ? (scored.find((s) => s.v.id === hostVenue.id) || await score(hostVenue)) : null;

// ---------- 5. 输出 ----------
const row = (label, s) => ({ 方案: label, 场所: s.v.name, 商圈: s.v.area, "最远(分)": s.max, "平均(分)": Math.round(s.avg), "差距(分)": s.max - s.min, 公平指数: s.fair, "人均": s.v.price ?? "-", 评分: s.v.rating ?? "-" });
console.log("\nTOP 3（每人通勤分钟）：");
top.forEach((t, i) => console.log(`  ${i + 1}. ${t.v.name}（${t.v.area}）  ` + members.map((m, j) => `${m.name} ${t.times[j]}`).join(" · ") + `  公平指数 ${t.fair}`));
console.log("\n和常见做法比：");
console.table([host && row("约在发起人附近", host), row("几何中心最近的店", center), row("聚点首选", top[0])].filter(Boolean));
if (host) { const dm = host.max - top[0].max; console.log(`  对比发起人附近：最远者${dm >= 0 ? "少跑 " + dm : "多跑 " + -dm} 分钟，快慢差距 ${host.max - host.min} → ${top[0].max - top[0].min} 分钟，公平指数 ${host.fair} → ${top[0].fair}`); }
const ok = LOG.filter((e) => e.status === "成功").length;
console.log(`\n高德调用 ${LOG.length} 次，成功 ${ok} 次，平均耗时 ${Math.round(LOG.reduce((s, e) => s + e.ms, 0) / LOG.length)} ms`);

const out = join(here, "out"); mkdirSync(out, { recursive: true });
const d = new Date(), z = (x) => String(x).padStart(2, "0");
const stamp = `${d.getFullYear()}${z(d.getMonth() + 1)}${z(d.getDate())}_${z(d.getHours())}${z(d.getMinutes())}`;
const strip = (s) => s && { venue: s.v, times: s.times, max: s.max, avg: +s.avg.toFixed(1), fair: s.fair, queue: s.queue, cost: +s.cost.toFixed(2) };
writeFileSync(join(out, `result_${stamp}.json`), JSON.stringify({ task, req, members, top: top.map(strip), baseline_host: strip(host), baseline_center: strip(center) }, null, 2));
writeFileSync(join(out, `amap_calls_${stamp}.json`), JSON.stringify(LOG, null, 2));
console.log(`结果与调用日志已写入 cli/out/（*_${stamp}.json）\n`);
