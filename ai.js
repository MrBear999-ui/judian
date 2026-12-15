/* 聚点 · AI 链路（浏览器与 Node 共用）
 *
 *   ① 理解  大模型把一句话解析成结构化需求（人数、片区、时间、预算、每个人的偏好），失败时用规则解析兜底
 *   ② 取数  大模型通过函数调用使用高德工具：maps_geo / maps_around_search / maps_weather（与高德 MCP Server 同名）
 *           代码检查五类玩法是否都取到，缺的自动补调；所有调用写入调用日志
 *   ③ 编排  算法（quest.js）选集合点、终点餐厅，分成两条长度接近的分队路线；下雨时避开户外，按偏好过滤
 *   ④ 创作  大模型为每个打卡点写任务卡和推荐理由、给两队起名；输出经白名单校验，失败用模板兜底
 *
 * 工具有两套实现，接口相同：
 *   restTools      调高德 Web 服务 REST（CLI 与网页“高德实时”共用，浏览器可直接跨域调用）
 *   snapshotTools  读 explore_data.js 里的高德实测快照（网页示例模式，不联网）
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.JD_AI = api;
})(typeof self !== "undefined" ? self : this, function () {
  // 片区玩法分类 → 高德 POI 分类编码（与 cli/snapshot.mjs 一致）
  const TYPES = {
    sight: { types: "110000|140100|140200|140400|140500|140600", label: "景点、博物馆、展览馆、美术馆、图书馆" },
    cafe: { types: "050500|050800|050900", label: "咖啡、甜品、冷饮" },
    fun: { types: "080300|080500|080600", label: "娱乐场所、休闲场所、影剧院" },
    shop: { types: "061205|060900|061000", label: "书店、文创、特色商店" },
    food: { types: "050100|050200|050300", label: "中餐、外国菜、快餐" }
  };
  const catOfTypes = (t) => (Object.entries(TYPES).find(([, v]) => v.types === t || v.types.split("|").some((x) => (t || "").split("|").includes(x))) || ["sight"])[0];

  const TOOL_SCHEMAS = [
    { type: "function", function: { name: "maps_text_search", description: "高德关键字搜索：按地名/地标名找到这个地方（名称、经纬度、行政区编码 adcode），找片区时优先用它", parameters: { type: "object", properties: { keywords: { type: "string", description: "地名或地标，如 华侨城创意园" }, city: { type: "string", description: "城市名，如 深圳" } }, required: ["keywords"] } } },
    { type: "function", function: { name: "maps_geo", description: "高德地理编码：把地名或地址转成经纬度和行政区编码 adcode", parameters: { type: "object", properties: { address: { type: "string", description: "地名或地址，如 南头古城" }, city: { type: "string", description: "城市名，如 深圳" } }, required: ["address"] } } },
    { type: "function", function: { name: "maps_around_search", description: "高德周边搜索：在某个经纬度附近按 POI 分类搜索，返回名称、评分、人均、营业时间", parameters: { type: "object", properties: { location: { type: "string", description: "经度,纬度" }, radius: { type: "integer", description: "半径（米），建议 1200" }, types: { type: "string", description: "高德 POI 分类编码，多个用 | 分隔" } }, required: ["location", "types"] } } },
    { type: "function", function: { name: "maps_weather", description: "高德天气：查询实时天气", parameters: { type: "object", properties: { city: { type: "string", description: "城市 adcode（来自 maps_geo）或城市名" } }, required: ["city"] } } }
  ];

  // ---------- 大模型（OpenAI 兼容接口：阿里百炼 / DeepSeek 等） ----------
  function openaiChat({ base, key, model, fetchImpl }) {
    const f = fetchImpl || fetch;
    return async function chat(messages, { tools, json } = {}) {
      const t0 = Date.now();
      const body = { model, messages, temperature: 0.4, ...(tools ? { tools, parallel_tool_calls: true } : {}), ...(json ? { response_format: { type: "json_object" } } : {}) };
      const r = await f(base.replace(/\/$/, "") + "/chat/completions", { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + key }, body: JSON.stringify(body) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(`大模型返回 ${r.status}：${(j.error && j.error.message) || "请求失败"}`.slice(0, 160));
      return { msg: j.choices[0].message, usage: j.usage || {}, ms: Date.now() - t0, model };
    };
  }

  // ---------- 高德工具：REST 实现 ----------
  const num = (x) => (x === undefined || x === null || x === "" || Array.isArray(x) ? null : Number(x));
  const s = (x) => (typeof x === "string" ? x : "");
  function normPoi(p, cat) {
    const b = p.business || {};
    const [lng, lat] = p.location.split(",").map(Number);
    return { id: p.id, name: p.name, cat, type: (p.type || "").split(";").pop(), typecode: p.typecode, lng, lat, rating: num(b.rating), cost: num(b.cost),
      open: s(b.opentime_today) || s(b.opentime_week), tag: s(b.keytag) || s(b.rectag), photo: (p.photos && p.photos[0] && p.photos[0].url) || "", addr: s(p.address) };
  }
  function restTools({ key, city = "深圳", log, fetchImpl }) {
    const f = fetchImpl || fetch;
    let last = 0;
    async function get(path, params, mcp) {
      for (let i = 0; i < 4; i++) {
        const w = last + 340 - Date.now(); if (w > 0) await new Promise((r) => setTimeout(r, w)); // 个人 Key 的 QPS 限制
        last = Date.now();
        const t0 = Date.now();
        let j = null, err = "";
        try { j = await (await f("https://restapi.amap.com" + path + "?" + new URLSearchParams({ ...params, key }))).json(); } catch (e) { err = e.message; }
        const ok = j && j.status === "1";
        const n = ok ? (j.pois || j.geocodes || j.lives || []).length : 0;
        log && log({ kind: mcp, api: path, mcp, params, status: ok ? "成功" : "失败：" + (err || (j && j.info)), ms: Date.now() - t0, n, live: true });
        if (ok) return j;
        if (j && /QPS|LIMIT/i.test(j.info) && i < 3) { await new Promise((r) => setTimeout(r, 1200 * (i + 1))); continue; }
        return null;
      }
    }
    return {
      live: true,
      async maps_text_search({ keywords, city: c }) {
        const j = await get("/v5/place/text", { keywords, region: c || city, city_limit: "true", page_size: 5 }, "maps_text_search");
        const p = j && j.pois && j.pois[0];
        if (!p) return { error: "没有找到这个地点" };
        const [lng, lat] = p.location.split(",").map(Number);
        return { name: p.name, formatted: [p.cityname, p.adname, s(p.address)].filter(Boolean).join(""), lng, lat, adcode: p.adcode, city: s(p.cityname) || c || city, type: p.type };
      },
      async maps_geo({ address, city: c }) {
        const j = await get("/v3/geocode/geo", { address, city: c || city }, "maps_geo");
        if (!j || !j.geocodes.length) return { error: "没有找到这个地点" };
        const g = j.geocodes[0], [lng, lat] = g.location.split(",").map(Number);
        return { name: address, formatted: g.formatted_address, lng, lat, adcode: g.adcode, city: s(g.city) || c || city };
      },
      async maps_around_search({ location, radius = 1200, types }) {
        const cat = catOfTypes(types), out = [];
        for (const page of [1, 2]) {
          const j = await get("/v5/place/around", { location, radius: Math.min(3000, radius), types, sortrule: "weight", page_size: 25, page_num: page, show_fields: "business,photos" }, "maps_around_search");
          if (!j) break;
          out.push(...j.pois.map((p) => normPoi(p, cat)));
          if (j.pois.length < 25) break;
        }
        return { cat, pois: out };
      },
      async maps_weather({ city: c }) {
        const j = await get("/v3/weather/weatherInfo", { city: c, extensions: "base" }, "maps_weather");
        const l = j && j.lives && j.lives[0];
        return l ? { weather: l.weather, temp: +l.temperature, wind: l.winddirection + "风" + l.windpower + "级", humidity: +l.humidity, time: l.reporttime } : { error: "天气查询失败" };
      }
    };
  }

  // ---------- 高德工具：快照实现（示例模式） ----------
  function snapshotTools({ E, log, Q }) {
    const rec = (mcp, api, params, n) => log && log({ kind: mcp, api, mcp, params, status: "示例模式 · 高德实测快照", ms: 0, n, live: false });
    const findArea = (q) => E.areas.find((a) => q && (q.includes(a.name) || a.name.includes(q) || (a.alias || []).some((x) => q.includes(x))));
    const t = {
      live: false,
      async maps_geo({ address }) {
        const a = findArea(address) || E.areas[0];
        rec("maps_geo", "/v3/geocode/geo", { address }, 1);
        return { name: a.name, formatted: a.addr, lng: a.lng, lat: a.lat, adcode: "440305", city: E.city, snapshot: a.id, ...(findArea(address) ? {} : { note: "示例模式只有 " + E.areas.map((x) => x.name).join("、") + "，已换成 " + a.name }) };
      },
      async maps_around_search({ location, radius = 1200, types }) {
        const [lng, lat] = String(location).split(",").map(Number), cat = catOfTypes(types);
        const a = E.areas.slice().sort((x, y) => Q.meters(x, { lng, lat }) - Q.meters(y, { lng, lat }))[0];
        const pois = a.pois.filter((p) => p.cat === cat && Q.meters(p, { lng, lat }) <= radius);
        rec("maps_around_search", "/v5/place/around", { location, radius, types }, pois.length);
        return { cat, pois };
      },
      async maps_weather({ city }) { rec("maps_weather", "/v3/weather/weatherInfo", { city }, 1); return { weather: "多云", temp: 24, wind: "东南风≤3级", humidity: 62, time: "示例" }; }
    };
    t.maps_text_search = async ({ keywords, city }) => {
      const a = findArea(keywords);
      rec("maps_text_search", "/v5/place/text", { keywords, region: city || E.city }, a ? 1 : 0);
      const x = a || E.areas[0];
      return { name: x.name, formatted: x.addr, lng: x.lng, lat: x.lat, adcode: "440305", city: E.city, snapshot: x.id, ...(a ? {} : { note: "示例模式只有 " + E.areas.map((y) => y.name).join("、") + "，已换成 " + x.name }) };
    };
    return t;
  }

  // ---------- 提示词 ----------
  const PARSE_SYS = `你是「聚点」的需求理解模块。把用户的一句话解析成 JSON，字段：
people 人数(整数) ; names 提到的人名数组 ; area 想去的片区或地标(原文) ; city 城市(没说就空) ; hour 出发时刻(0-23 整数，下午默认14，晚上默认18) ; budget 人均预算(整数，没说为150) ; vibe 想要的氛围(≤8字) ;
prefs 偏好数组，每项 {who: 人名或"有人", pref: 下列之一}：nospicy(不吃辣) photo(想拍照/出片) kid(带娃) quiet(想安静聊天) nodrink(不喝酒) budget(想省钱)。
只输出 JSON。`;
  const GATHER_SYS = (it, cityHint) => `你是「聚点」的出行规划智能体，要为一场城市探索打卡赛收集片区数据。需求：${it.people}人，片区「${it.area || "（用户没说，选一个适合步行游玩的街区）"}」${cityHint ? "，城市：" + cityHint : ""}，${it.hour}点出发，人均预算${it.budget}元。
请按顺序使用工具：
1. maps_text_search 按片区名找到片区中心（地名不明确时再用 maps_geo）。
2. maps_around_search 以片区中心为 location、radius=1200，分别搜索下面五类（每类一次调用，types 用给出的编码，可以并行）：
${Object.entries(TYPES).map(([k, v]) => `   - ${k}：${v.label}，types="${v.types}"`).join("\n")}
3. maps_weather 查询天气（city 用上一步返回的 adcode）。
全部完成后，用一句话（不超过 40 字）总结这个片区适不适合这群人，不要再调用工具。`;
  const STORY_SYS = `你是「聚点」的活动策划。根据给定的两条分队打卡路线，为每个打卡点写一张任务卡，输出 JSON：
{"title": 活动名(≤12字), "intro": 一句开场白(≤60字，提到天气或片区特色), "teamNames": [两个队名，各≤6字],
 "tasks": [{"id": 打卡点id, "task": 现场就能完成的小任务(≤30字，要具体、好玩、安全，和这个地方的特色有关), "why": 为什么选这里(≤30字，可引用评分、人均、偏好)}]}
任务不要涉及喝酒、花大钱或打扰他人，不要假设店家会提供道具或服务，理由里不要提到给定偏好以外的人群（比如没人带娃就不要说“亲子”）。有人带娃时任务要适合小朋友；有人想拍照时多安排拍照任务。只输出 JSON。`;

  const OUTDOOR = "公园|广场|海滩|滨海|步道|绿道|山";

  /* 编排（网页里改偏好后也直接调用它在本地重排，不再联网）
   * 硬约束：偏好要避开的类型、下雨避开户外；选不出时按“下雨 → 偏好（后提到的先放宽）”逐个放宽并记下来
   * 软目标：照顾到偏好的地点加分（quest.js serves） */
  function plan(Q, area, intent, weather) {
    const rain = !!(weather && /雨|雪|雷/.test(weather.weather));
    const ids = intent.prefs.map((p) => p.pref);
    const hard = [...[...new Set(ids)].filter((id) => Q.PREF[id] && Q.PREF[id].avoid).map((id) => ({ key: id, re: Q.PREF[id].avoid, label: Q.PREF[id].label }))];
    if (rain) hard.unshift({ key: "rain", re: OUTDOOR, label: "下雨避开户外" });
    const relaxed = [];
    let cons = hard.slice(), quest = null;
    for (;;) {
      quest = Q.buildQuest(area, { hour: intent.hour, budget: intent.budget, prefs: ids, avoid: cons.map((c) => c.re), noAlcohol: ids.includes("nodrink") || ids.includes("kid") });
      if (quest || !cons.length) break;
      const drop = cons.find((c) => c.key === "rain") || cons[cons.length - 1];
      relaxed.push(drop.label); cons = cons.filter((c) => c !== drop);
    }
    if (!quest) return null;
    return Object.assign(quest, { avoid: cons.map((c) => c.re), relaxed, rain });
  }

  /* 运行整条链路
   * opts: { nl, Q, tools, chat (可空，空则全部走规则/模板), areas (规则解析用的片区名单), city, onStep(step) }
   * 返回 { intent, area, weather, quest, story, steps, llm: {calls, tokens} }
   */
  async function run({ nl, Q, tools, chat, areas = [], city = "", onStep = () => {} }) {
    const steps = [], llm = { calls: 0, tokens: 0, ms: 0, model: "" };
    const step = (id, patch) => { let st = steps.find((x) => x.id === id); if (!st) steps.push((st = { id, lines: [] })); Object.assign(st, patch); onStep(st, steps); return st; };
    const line = (id, text) => { const st = steps.find((x) => x.id === id); st.lines.push(text); onStep(st, steps); };
    const useLLM = async (messages, o) => { const r = await chat(messages, o); llm.calls++; llm.tokens += r.usage.total_tokens || 0; llm.ms += r.ms; llm.model = r.model; return r; };

    // ① 理解
    step("parse", { title: "理解需求", status: "run", by: chat ? "大模型" : "规则" });
    const rule = Q.parseNL(nl, areas);
    let intent = rule;
    if (chat) {
      try {
        const r = await useLLM([{ role: "system", content: PARSE_SYS }, { role: "user", content: nl }], { json: true });
        intent = Q.sanitizeIntent(JSON.parse(r.msg.content), rule);
        line("parse", `${r.model} · ${r.ms} ms · ${r.usage.total_tokens || "?"} tokens`);
      } catch (e) { line("parse", "大模型解析失败，改用规则：" + e.message); step("parse", { by: "规则（兜底）" }); }
    }
    if (!intent.area && rule.area) intent.area = rule.area;
    const prefTxt = intent.prefs.map((p) => `${p.who}${(Q.PREFS.find((x) => x.id === p.pref) || {}).label}`).join("、");
    line("parse", `${intent.people} 人 · ${intent.area || "片区待定"} · ${intent.hour} 点 · 人均 ¥${intent.budget}${prefTxt ? " · " + prefTxt : ""}`);
    step("parse", { status: "done" });

    // ② 取数：大模型调用高德工具
    step("gather", { title: "调用高德取数", status: "run", by: chat ? "大模型 + 高德工具" : "固定流程" });
    const got = { geo: null, cats: {}, weather: null };
    async function exec(name, args) {
      if (name === "maps_geo" || name === "maps_text_search") {
        const q = args.keywords || args.address || "";
        const r = await tools[name]({ city: city || intent.city, ...args });
        if (!r.error && !got.geo) got.geo = r;
        line("gather", `${name}「${q}」→ ${r.error || (r.name && r.name !== q ? r.name + " " : "") + r.lng.toFixed(4) + "," + r.lat.toFixed(4)}${r.note ? "（" + r.note + "）" : ""}`);
        return r;
      }
      if (name === "maps_around_search") {
        const r = await tools.maps_around_search(args);
        got.cats[r.cat] = (got.cats[r.cat] || []).concat(r.pois);
        const top = r.pois.filter((p) => p.rating).sort((a, b) => b.rating - a.rating).slice(0, 5);
        line("gather", `maps_around_search ${Q.CAT[r.cat]} → ${r.pois.length} 个`);
        return { 类别: Q.CAT[r.cat], 数量: r.pois.length, 有评分: r.pois.filter((p) => p.rating).length, 评分最高: top.map((p) => `${p.name} ${p.rating}分${p.cost ? " ¥" + p.cost : ""}`) };
      }
      if (name === "maps_weather") { const r = await tools.maps_weather(args); if (!r.error) got.weather = r; line("gather", `maps_weather → ${r.error || r.weather + " " + r.temp + "℃"}`); return r; }
      return { error: "未知工具" };
    }
    let summary = "";
    if (chat) {
      const msgs = [{ role: "system", content: GATHER_SYS(intent, city || intent.city) }, { role: "user", content: "开始" }];
      try {
        for (let round = 0; round < 6; round++) {
          const r = await useLLM(msgs, { tools: TOOL_SCHEMAS });
          msgs.push(r.msg);
          const calls = r.msg.tool_calls || [];
          if (!calls.length) { summary = (r.msg.content || "").slice(0, 80); break; }
          for (const c of calls) {
            let args = {}; try { args = JSON.parse(c.function.arguments || "{}"); } catch (e) {}
            const res = await exec(c.function.name, args);
            msgs.push({ role: "tool", tool_call_id: c.id, content: JSON.stringify(res).slice(0, 1500) });
          }
        }
      } catch (e) { line("gather", "大模型工具调用中断，改用固定流程补齐：" + e.message); }
    }
    // 安全网：缺什么补什么（记为“补齐”）
    if (!got.geo) await exec("maps_text_search", { keywords: intent.area || (areas[0] && areas[0].name) || "市中心" });
    if (!got.geo) await exec("maps_geo", { address: intent.area || "市中心" });
    if (!got.geo) { step("gather", { status: "fail" }); throw new Error("找不到这个片区，换个说法试试"); }
    const loc = `${got.geo.lng},${got.geo.lat}`;
    for (const [cat, t] of Object.entries(TYPES)) if (!got.cats[cat]) { if (chat) line("gather", "补齐 " + Q.CAT[cat]); await exec("maps_around_search", { location: loc, radius: 1200, types: t.types }); }
    if (!got.weather) await exec("maps_weather", { city: got.geo.adcode || city || intent.city || "深圳" });
    if (summary) line("gather", "AI 小结：" + summary);
    step("gather", { status: "done" });

    // ③ 编排
    step("plan", { title: "算法编排路线", status: "run", by: "聚点算法" });
    const seen = new Set(), pois = [];
    for (const l of Object.values(got.cats)) for (const p of l) if (!seen.has(p.id)) { seen.add(p.id); pois.push(p); }
    const area = { name: got.geo.name, lng: got.geo.lng, lat: got.geo.lat, pois, snapshot: got.geo.snapshot || "" };
    const quest = plan(Q, area, intent, got.weather);
    if (!quest) { step("plan", { status: "fail" }); throw new Error("这个片区可玩的点太少，换个片区试试"); }
    const rain = quest.rain, avoid = quest.avoid;
    if (quest.relaxed.length) line("plan", "条件太多选不出，放宽了：" + quest.relaxed.join("、"));
    line("plan", `候选 ${pois.length} 个 → 合格 ${quest.pool} 个 → 两队各 ${quest.teams[0].stops.length} 站，步行 ${quest.teams[0].m} / ${quest.teams[1].m} 米，均衡度 ${quest.balance}`);
    if (rain) line("plan", "天气有雨：已避开公园、广场等户外点");
    if (avoid.length) line("plan", "按偏好避开：" + avoid.filter((a) => a !== OUTDOOR).join("|").split("|").filter(Boolean).slice(0, 6).join("、"));
    if (intent.prefs.length) line("plan", "照顾偏好：" + [...new Set(intent.prefs.map((p) => p.pref))].map((id) => Q.PREF[id].label).join("、") + " —— 合适的地点加分，分队时把人分到合适的一队");
    step("plan", { status: "done" });

    // ④ 创作
    step("story", { title: "AI 写任务卡", status: "run", by: chat ? "大模型" : "模板" });
    const all = [...quest.teams.flatMap((t) => t.stops), quest.finish];
    let story = null;
    if (chat) {
      try {
        const brief = { 人数: intent.people, 偏好: prefTxt || "无", 天气: got.weather ? got.weather.weather + got.weather.temp + "℃" : "未知", 片区: area.name,
          打卡点: all.map((p) => ({ id: p.id, 名称: p.name, 类型: p.type, 评分: p.rating, 人均: p.cost, 标签: p.tag })) };
        const r = await useLLM([{ role: "system", content: STORY_SYS }, { role: "user", content: JSON.stringify(brief) }], { json: true });
        story = Q.sanitizeStory(JSON.parse(r.msg.content), quest);
        line("story", `${r.model} · ${r.ms} ms · ${story.tasks.length} 张任务卡`);
      } catch (e) { line("story", "大模型创作失败，改用模板：" + e.message); }
    }
    const byId = Object.fromEntries(((story && story.tasks) || []).map((t) => [t.id, t]));
    // 大模型偶尔写错 id：按顺序对位补上（打卡点列表的顺序与提示里一致）
    all.forEach((p, i) => { const t = story && story.tasks[i]; if (!byId[p.id] && t && t.task && !all.some((x) => x.id === t.id)) byId[p.id] = t; });
    story = {
      title: (story && story.title) || area.name + "探索赛",
      intro: (story && story.intro) || `${got.weather ? got.weather.weather + " " + got.weather.temp + "℃，" : ""}两队从${quest.start.name}出发，各打卡 3 个地方，在${quest.finish.name}会合吃饭。`,
      teamNames: story && story.teamNames && story.teamNames.length === 2 && story.teamNames.every(Boolean) ? story.teamNames : ["蓝鲸队", "橙子队"],
      tasks: Object.fromEntries(all.map((p, i) => [p.id, { task: (byId[p.id] && byId[p.id].task) || Q.taskFor(p, i), why: (byId[p.id] && byId[p.id].why) || (p.rating ? `高德评分 ${p.rating}${p.cost ? "，人均 ¥" + p.cost : ""}` : Q.CAT[p.cat]), ai: !!(byId[p.id] && byId[p.id].task) }]))
    };
    if (!chat) line("story", "未接入大模型：使用内置任务模板");
    step("story", { status: "done" });

    return { intent, area, weather: got.weather, quest, story, steps, llm, live: !!tools.live };
  }

  return { run, plan, openaiChat, restTools, snapshotTools, TOOL_SCHEMAS, TYPES };
});
