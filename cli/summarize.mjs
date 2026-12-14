// 把 cli/out/ 里每次实测的结果和调用日志汇总成 cli/out/summary.json，网页「实验室 → 高德实测」读取它
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const out = join(dirname(fileURLToPath(import.meta.url)), "out");
const files = readdirSync(out);
const latest = new Map(); // 同一个任务只取最新一次
files.filter((f) => f.startsWith("result_")).sort().forEach((f) => { const r = JSON.parse(readFileSync(join(out, f), "utf8")); latest.set(r.task.nl, { f, r }); });
let calls = 0, ok = 0;
const runs = [...latest.values()].map(({ f, r }) => {
  const log = JSON.parse(readFileSync(join(out, f.replace("result_", "amap_calls_")), "utf8"));
  calls += log.length; ok += log.filter((e) => e.status === "成功").length;
  return { nl: r.task.nl, members: r.task.members, req: r.req, top: r.top, host: r.baseline_host, center: r.baseline_center, calls: log.length, log: f.replace("result_", "amap_calls_") };
});
writeFileSync(join(out, "summary.json"), JSON.stringify({ generated: new Date().toISOString(), calls, ok, runs }, null, 2));
console.log(`summary.json：${runs.length} 个任务，调用 ${calls} 次，成功 ${ok} 次`);
runs.forEach((r) => r.host && console.log(`  ${r.nl}\n    最远 ${r.host.max}→${r.top[0].max}  快慢差 ${r.host.max - Math.min(...r.host.times)}→${r.top[0].max - Math.min(...r.top[0].times)}  公平 ${r.host.fair}→${r.top[0].fair}  （几何中心：最远 ${r.center.max} 公平 ${r.center.fair}）`));
