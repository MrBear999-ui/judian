#!/usr/bin/env node
/* 聚点 · 探索区快照：用高德 Web 服务把几个适合步行游玩的片区“拍”下来，给网页示例模式用
 *
 * 用法：node cli/snapshot.mjs --keyfile ../amap_key.local.txt [--city 深圳]
 * 片区清单在 AREAS 里，换城市时改这里即可（地址会先经过地理编码）。
 *
 * 每个片区调用：
 *   /v3/geocode/geo（maps_geo）                  片区中心
 *   /v5/place/around（maps_around_search）× 5 组  景点文化 / 咖啡甜品 / 休闲娱乐 / 书店文创 / 餐饮
 *   /v3/staticmap                                静态底图（下载为 assets/area_*.png，不含 Key；网页用的是转成 webp 的同一张图）
 * 输出：explore_data.js（window.JD_EXPLORE）和 cli/out/snapshot_log.json（调用日志，不含 Key）
 */
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const opt = (k, d) => (args.includes(k) ? args[args.indexOf(k) + 1] : d);
let KEY = process.env.AMAP_WEB_KEY || "";
if (!KEY && opt("--keyfile")) KEY = (readFileSync(opt("--keyfile"), "utf8").match(/WEB_KEY\s*=\s*(\w+)/) || [])[1] || "";
if (!KEY) { console.error("缺少高德 Web 服务 Key：AMAP_WEB_KEY=... 或 --keyfile 文件"); process.exit(2); }
const CITY = opt("--city", "深圳");

const AREAS = [
  { id: "nantou", name: "南头古城", addr: "深圳市南山区南头古城", tag: "古城·文创·小吃" },
  { id: "shekou", name: "蛇口海上世界", addr: "深圳市南山区海上世界", tag: "海边·夜景·市集" },
  { id: "oct", name: "华侨城创意园", addr: "深圳市南山区华侨城创意文化园", tag: "艺术·咖啡·书店" }
];
// 片区玩法分组：高德 POI 分类编码 → 聚点类别
const GROUPS = [
  { cat: "sight", types: "110000|140100|140200|140400|140500|140600", note: "景点、博物馆、展览馆、美术馆、图书馆、文化宫" },
  { cat: "cafe", types: "050500|050800|050900", note: "咖啡、甜品、冷饮" },
  { cat: "fun", types: "080300|080500|080600", note: "娱乐场所、休闲场所、影剧院" },
  { cat: "shop", types: "061205|060900|061000", note: "书店、文创、特色商店" },
  { cat: "food", types: "050100|050200|050300", note: "中餐、外国菜、快餐（终点吃饭）" }
];
const RADIUS = 1200, ZOOM = 16, SIZE = [1024, 1024];

const LOG = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let last = 0;
async function get(path, params, mcp, binary = false) {
  for (let i = 0; i < 4; i++) {
    const w = last + 340 - Date.now(); if (w > 0) await sleep(w); last = Date.now();
    const t0 = performance.now();
    const res = await fetch("https://restapi.amap.com" + path + "?" + new URLSearchParams({ ...params, key: KEY }));
    const ms = Math.round(performance.now() - t0);
    if (binary) {
      const ok = res.ok && (res.headers.get("content-type") || "").startsWith("image");
      LOG.push({ api: path, mcp, params, status: ok ? "成功" : "失败", ms });
      return ok ? Buffer.from(await res.arrayBuffer()) : null;
    }
    const j = await res.json();
    const ok = j.status === "1";
    LOG.push({ api: path, mcp, params, status: ok ? "成功" : `失败：${j.info}`, ms, n: ok ? (j.pois || j.geocodes || []).length : 0 });
    if (ok) return j;
    if (/QPS|LIMIT/i.test(j.info)) { await sleep(1200 * (i + 1)); continue; }
    return null;
  }
}
const num = (x) => (x === undefined || x === null || x === "" || Array.isArray(x) ? null : Number(x));

const out = { city: CITY, fetched: new Date().toISOString().slice(0, 10), source: "高德 Web 服务 /v5/place/around 实测快照", zoom: ZOOM, size: SIZE, areas: [] };
for (const a of AREAS) {
  const g = await get("/v3/geocode/geo", { address: a.addr, city: CITY }, "maps_geo");
  if (!g || !g.geocodes.length) { console.error("地理编码失败", a.name); continue; }
  const [lng, lat] = g.geocodes[0].location.split(",").map(Number);
  const pois = new Map();
  for (const grp of GROUPS) {
    for (const page of [1, 2]) {
      const j = await get("/v5/place/around", { location: `${lng},${lat}`, radius: RADIUS, types: grp.types, sortrule: "weight", page_size: 25, page_num: page, show_fields: "business,photos" }, "maps_around_search");
      if (!j) break;
      for (const p of j.pois) {
        if (pois.has(p.id)) continue;
        const b = p.business || {};
        const [plng, plat] = p.location.split(",").map(Number);
        pois.set(p.id, {
          id: p.id, name: p.name, cat: grp.cat, type: (p.type || "").split(";").pop(), typecode: p.typecode,
          lng: plng, lat: plat, rating: num(b.rating), cost: num(b.cost), open: typeof b.opentime_today === "string" ? b.opentime_today : (typeof b.opentime_week === "string" ? b.opentime_week : ""),
          tag: typeof b.keytag === "string" ? b.keytag : (typeof b.rectag === "string" ? b.rectag : ""),
          photo: (p.photos && p.photos[0] && p.photos[0].url) || "", addr: typeof p.address === "string" ? p.address : ""
        });
      }
      if (j.pois.length < 25) break;
    }
  }
  const img = await get("/v3/staticmap", { location: `${lng},${lat}`, zoom: ZOOM, size: SIZE.join("*"), scale: 2 }, "—（静态地图）", true);
  if (img) writeFileSync(join(here, "..", "assets", `area_${a.id}.png`), img);
  const list = [...pois.values()];
  out.areas.push({ ...a, lng, lat, img: img ? `assets/area_${a.id}.png` : "", pois: list });
  console.log(a.name, lng, lat, "POI", list.length, Object.fromEntries(GROUPS.map((g) => [g.cat, list.filter((p) => p.cat === g.cat).length])), "有评分", list.filter((p) => p.rating).length);
}
writeFileSync(join(here, "..", "explore_data.js"),
  "// 由 cli/snapshot.mjs 生成：高德 Web 服务实测快照，供示例模式使用（实时模式会重新调用高德）\n" +
  "(function (g) { g.JD_EXPLORE = " + JSON.stringify(out) + ";\n  if (typeof module === \"object\" && module.exports) module.exports = g.JD_EXPLORE; })(typeof window !== \"undefined\" ? window : globalThis);\n");
mkdirSync(join(here, "out"), { recursive: true });
writeFileSync(join(here, "out", "snapshot_log.json"), JSON.stringify(LOG, null, 1));
console.log("调用", LOG.length, "次，成功", LOG.filter((e) => e.status === "成功").length);
