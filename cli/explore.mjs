#!/usr/bin/env node
/* 聚点 · 城市探索智能体（命令行）：一句话 → 大模型理解 → 大模型调用高德工具取数 → 算法编排两队路线 → 大模型写任务卡
 * 与网页用的是同一套 ai.js / quest.js。
 *
 * 用法：
 *   node cli/explore.mjs "5个人周六下午在南头古城玩，人均150，小王不吃辣，阿琳想拍照" --keyfile ../amap_key.local.txt --llmfile ../llm_key.local.txt
 *   选项：--city 广州（换城市） --no-llm（不用大模型，全走规则和模板） --demo（不联网，用 explore_data.js 快照）
 * Key：高德 Web 服务 Key（WEB_KEY= 或环境变量 AMAP_WEB_KEY）；大模型 Key（DASHSCOPE_KEY= 或环境变量 DASHSCOPE_API_KEY），
 *      可用 --model 指定模型（默认 qwen-plus），--base 指定 OpenAI 兼容地址。
 * 输出：终端打印每一步；cli/out/explore_<时间>.json 保存需求、每一步、路线、任务卡、高德调用日志与大模型用量（不含任何 Key）。
 */
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const Q = require(join(here, "..", "quest.js"));
const AI = require(join(here, "..", "ai.js"));
const E = require(join(here, "..", "explore_data.js"));

const args = process.argv.slice(2);
const opt = (k, d) => (args.includes(k) ? args[args.indexOf(k) + 1] : d);
const flag = (k) => args.includes(k);
const valueOf = new Set(["--keyfile", "--llmfile", "--city", "--model", "--base"].flatMap((k) => (args.includes(k) ? [args[args.indexOf(k) + 1]] : [])));
const nl = args.find((a) => !a.startsWith("--") && !valueOf.has(a)) || "5个人周六下午在南头古城玩，人均150，小王不吃辣，阿琳想拍照，老陈带娃";
const readKey = (file, re) => { try { return (readFileSync(file, "utf8").match(re) || [])[1] || ""; } catch (e) { return ""; } };

const LOG = [];
const log = (e) => { LOG.push({ t: new Date().toLocaleTimeString("zh-CN", { hour12: false }), ...e }); };
let tools;
if (flag("--demo")) tools = AI.snapshotTools({ E, log, Q });
else {
  const key = process.env.AMAP_WEB_KEY || (opt("--keyfile") && readKey(opt("--keyfile"), /WEB_KEY\s*=\s*(\w+)/));
  if (!key) { console.error("缺少高德 Web 服务 Key：AMAP_WEB_KEY=... 或 --keyfile；不联网试用加 --demo"); process.exit(2); }
  tools = AI.restTools({ key, city: opt("--city", "深圳"), log });
}
let chat = null;
if (!flag("--no-llm")) {
  const key = process.env.DASHSCOPE_API_KEY || (opt("--llmfile") && readKey(opt("--llmfile"), /DASHSCOPE_KEY\s*=\s*(\S+)/));
  if (key) chat = AI.openaiChat({ base: opt("--base", "https://dashscope.aliyuncs.com/compatible-mode/v1"), key, model: opt("--model", "qwen-plus") });
  else console.warn("（没有大模型 Key，改用规则解析和模板任务卡；加 --llmfile 或设 DASHSCOPE_API_KEY）");
}

const ICON = { run: "…", done: "✓", fail: "✗" };
const printed = new Map();
const t0 = Date.now();
console.log("一句话：" + nl + "\n");
try {
  const R = await AI.run({ nl, Q, tools, chat, areas: E.areas, city: opt("--city", ""), onStep: (st) => {
    const k = printed.get(st.id);
    if (k === undefined) console.log(`【${st.title}】（${st.by}）`);
    for (const l of st.lines.slice(k || 0)) console.log("   " + l);
    printed.set(st.id, st.lines.length);
  } });
  const q = R.quest;
  console.log(`\n=== ${R.story.title} ===\n${R.story.intro}\n集合：${q.start.name}   终点：${q.finish.name}（${q.finish.rating ?? "-"}分 ¥${q.finish.cost ?? "-"}）`);
  q.teams.forEach((t, i) => {
    console.log(`\n${R.story.teamNames[i]}：步行 ${t.m} 米 · 约 ${t.total} 分钟`);
    t.stops.forEach((p, j) => { const s = R.story.tasks[p.id]; console.log(`  ${j + 1}. ${p.name}（${Q.CAT[p.cat]} · ${p.rating ?? "-"}分${p.cost ? " · ¥" + p.cost : ""}）\n     任务：${s.task}${s.ai ? "" : "（模板）"}\n     理由：${s.why}`); });
  });
  // 照顾每个人：按偏好分队并逐条检查（与网页同一套规则）
  const it = R.intent, names = ["我", ...it.names.filter((n) => n !== "我")];
  while (names.length < it.people) names.push("同伴" + names.length);
  const people = names.slice(0, it.people).map((n) => ({ name: n, prefs: [...new Set(it.prefs.filter((p) => p.who === n || (n === "我" && !names.includes(p.who))).map((p) => p.pref))] }));
  const teams = Q.assignTeams(people, q, it.budget), care = Q.careReport(teams, q, it.budget);
  console.log(`\n照顾每个人 ${care.ok}/${care.total}${q.relaxed.length ? "（放宽了：" + q.relaxed.join("、") + "）" : ""}`);
  teams.forEach((t, i) => console.log(`  ${R.story.teamNames[i]}：${t.map((p) => p.name).join("、")}`));
  care.items.forEach((x) => console.log(`  ${x.ok ? "✓" : "✗"} ${x.who} ${x.label}：${x.note}`));
  R.care = { teams: teams.map((t) => t.map((p) => p.name)), ...care };
  console.log(`\n用时 ${((Date.now() - t0) / 1000).toFixed(1)} 秒 · 高德调用 ${LOG.length} 次（成功 ${LOG.filter((e) => e.status === "成功" || !e.live).length}）· 大模型 ${R.llm.calls} 次 / ${R.llm.tokens} tokens`);
  mkdirSync(join(here, "out"), { recursive: true });
  const slim = (p) => ({ id: p.id, name: p.name, cat: p.cat, type: p.type, lng: p.lng, lat: p.lat, rating: p.rating, cost: p.cost, open: p.open });
  const file = join(here, "out", `explore_${new Date().toISOString().replace(/[-:T]/g, "").slice(0, 14)}.json`);
  writeFileSync(file, JSON.stringify({ nl, time: new Date().toISOString(), city: opt("--city", "深圳"), live: R.live, intent: R.intent, weather: R.weather,
    steps: R.steps.map(({ id, title, by, status, lines }) => ({ id, title, by, status, lines })),
    quest: { start: slim(q.start), finish: slim(q.finish), balance: q.balance, pool: q.pool, avoid: q.avoid, rain: q.rain, teams: q.teams.map((t) => ({ m: t.m, walk: t.walk, total: t.total, stops: t.stops.map(slim) })) },
    story: R.story, care: R.care, llm: R.llm, candidates: R.area.pois.length, log: LOG }, null, 1));
  console.log("已保存 " + file.replace(join(here, ".."), "聚点"));
} catch (e) { console.error("\n失败：" + e.message); process.exit(1); }
