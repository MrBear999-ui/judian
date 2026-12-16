#!/usr/bin/env node
/* 把 cli/out/explore_*.json（城市探索智能体的真实运行记录）汇总成 cli/out/explore_summary.json，给网页「实验室 → 真实城市实测」读 */
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
const out = join(dirname(fileURLToPath(import.meta.url)), "out");
const runs = readdirSync(out).filter((f) => /^explore_\d+\.json$/.test(f)).sort().map((f) => {
  const d = JSON.parse(readFileSync(join(out, f), "utf8")), q = d.quest || {}, log = d.log || [];
  const amap = log.filter((x) => x.kind !== "llm"), ok = amap.filter((x) => /成功/.test(x.status));
  return {
    file: f, time: d.time, nl: d.nl, city: d.city, live: d.live, area: (d.intent && d.intent.area) || "", people: d.intent && d.intent.people,
    weather: d.weather ? `${d.weather.weather} ${d.weather.temp}°C` : "", candidates: d.candidates,
    amap: { calls: amap.length, ok: ok.length, ms: Math.round(amap.reduce((t, x) => t + (x.ms || 0), 0)), apis: [...new Set(amap.map((x) => x.mcp || x.kind))] },
    llm: d.llm || null, title: d.story && d.story.title,
    start: q.start && q.start.name, finish: q.finish && { name: q.finish.name, rating: q.finish.rating, cost: q.finish.cost },
    teams: (q.teams || []).map((t, i) => ({ name: (d.story && d.story.teamNames && d.story.teamNames[i]) || `第${i + 1}队`, stops: t.stops.map((p) => ({ name: p.name, rating: p.rating, cat: p.cat })), walk: t.walk, km: t.km })),
    care: d.care ? { ok: d.care.items.filter((x) => x.ok).length, total: d.care.items.length, items: d.care.items.map((x) => ({ who: x.who, label: x.label, ok: x.ok, note: x.note })) } : null,
  };
});
writeFileSync(join(out, "explore_summary.json"), JSON.stringify({ made: new Date().toISOString(), runs }, null, 1));
runs.forEach((r) => console.log(r.city, r.area, "高德", r.amap.calls, "次", r.llm ? `大模型 ${r.llm.calls} 次 ${r.llm.tokens} tokens` : "", r.care ? `照顾 ${r.care.ok}/${r.care.total}` : ""));
