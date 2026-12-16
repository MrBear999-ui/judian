// 聚点 · 城市探索打卡赛（界面）
// 一句话 → AI 链路（ai.js：理解 / 调高德取数 / 算法编排 / 写任务卡）→ 两队路线 → 打卡赛（演示行进 + 定位打卡）→ 战报
// 数据：示例模式读 explore_data.js（高德 Web 服务实测快照）；填了高德 Web 服务 Key 时实时调用高德。
// AI：填了大模型 Key（OpenAI 兼容，如阿里百炼）时由大模型驱动；否则走规则解析和任务模板，界面上标明。
(function () {
  const Q = window.JD_QUEST, AI = window.JD_AI, E = window.JD_EXPLORE, D = window.JD_DATA, A = window.JD_ALGO, AM = window.JD_AMAP;
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const calm = () => document.documentElement.classList.contains("calm") || matchMedia("(prefers-reduced-motion: reduce)").matches;
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const toast = (t, ic) => (window.JD_UI ? window.JD_UI.toast(t, ic) : alert(t));
  const TEAM = [{ c: "#2563ff", soft: "#e8efff" }, { c: "#ff7a45", soft: "#fff0e8" }];
  const CAT_IC = { sight: "🏛️", cafe: "☕", fun: "🎯", shop: "📚", food: "🍽️" };
  const PRESETS = [
    { t: "带娃周末", nl: "5个人周六下午在南头古城玩，人均150，小王不吃辣，阿琳想拍照，老陈带娃" },
    { t: "文艺下午", nl: "4个人周日下午去华侨城创意园逛逛，人均120，都想拍照，小林想安静聊天" },
    { t: "海边夜游", nl: "6个人周五晚上7点去蛇口海上世界，人均200，阿杰不喝酒" }
  ];
  const cfg = () => JSON.parse(localStorage.getItem("jd_cfg") || "{}");
  const hasLLM = () => !!cfg().llmKey, hasWeb = () => !!cfg().webKey;

  const S = { R: null, busy: false, teams: [[], []], people: [], care: { items: [], ok: 0, total: 0 }, origins: {}, race: null, ready: false };

  // ---------- 调用日志：写进「实验室 → 调用日志」 ----------
  const KIND = { maps_geo: "geocode", maps_around_search: "around", maps_weather: "weather" };
  function logAmap(e) { AM.record(KIND[e.mcp] || "around", e.params, e.status, e.ms || 0, e.n || 0, e.live, { api: "REST " + e.api, rest: e.api, mcp: e.mcp }); }
  function chatWithLog(c) {
    const chat = AI.openaiChat({ base: c.llmBase || "https://dashscope.aliyuncs.com/compatible-mode/v1", key: c.llmKey, model: c.llmModel || "qwen-plus" });
    return async (messages, o) => {
      try {
        const r = await chat(messages, o);
        AM.record("llm", { model: r.model, mode: o.tools ? "工具调用" : "JSON 输出", tools: (r.msg.tool_calls || []).map((x) => x.function.name).join(",") || undefined }, "成功", r.ms, r.usage.total_tokens || 0, true, { api: "大模型 " + r.model });
        return r;
      } catch (e) { AM.record("llm", { model: c.llmModel || "qwen-plus" }, "失败：" + e.message, 0, 0, true); throw e; }
    };
  }

  // ---------- 静态部分 ----------
  function renderStatic() {
    $("#xPresets").innerHTML = PRESETS.map((p, i) => `<button class="preset${i === 0 ? " on" : ""}" data-i="${i}">${esc(p.t)}</button>`).join("");
    $$("#xPresets .preset").forEach((b) => b.onclick = () => { $$("#xPresets .preset").forEach((x) => x.classList.toggle("on", x === b)); $("#xNL").value = PRESETS[+b.dataset.i].nl; });
    $("#xNL").value = PRESETS[0].nl;
    const n = E.areas.reduce((t, a) => t + a.pois.length, 0);
    $("#xsArea").textContent = $("#xsArea2").textContent = E.areas.length; $("#xsPoi").textContent = $("#xsPoi2").textContent = n; $("#xsRated").textContent = $("#xsRated2").textContent = Math.round(E.areas.reduce((t, a) => t + a.pois.filter((p) => p.rating).length, 0) / n * 100) + "%";
    renderSrc(); drawMap(null);
  }
  function renderSrc() {
    const c = cfg();
    $("#xSrc").innerHTML = `
      <button class="src ${hasWeb() ? "on" : ""}" data-set="web"><i></i><span><b>${hasWeb() ? "高德实时" : "高德实测快照"}</b><small>${hasWeb() ? "实时调用 Web 服务 · " + esc(c.city || "深圳") : E.fetched + " 采集 · 3 个片区"}</small></span></button>
      <button class="src ${hasLLM() ? "on" : ""}" data-set="llm"><i></i><span><b>${hasLLM() ? "AI · " + esc(c.llmModel || "qwen-plus") : "AI 未接入"}</b><small>${hasLLM() ? "大模型理解、调工具、写任务" : "当前用规则和模板 · 点此接入"}</small></span></button>`;
    $$("#xSrc .src").forEach((b) => b.onclick = () => $("#openSettings").click());
  }

  // ---------- AI 流程面板 ----------
  const ST_IC = { run: '<span class="spin"></span>', done: '<svg class="i"><use href="#i-check"/></svg>', fail: '<svg class="i"><use href="#i-x"/></svg>', wait: "" };
  const STEP_DEF = [["parse", "理解需求"], ["gather", "调用高德取数"], ["plan", "算法编排路线"], ["story", "AI 写任务卡"]];
  function renderSteps(steps = []) {
    $("#xSteps").innerHTML = STEP_DEF.map(([id, title], i) => {
      const s = steps.find((x) => x.id === id) || { status: "wait", lines: [], by: "" };
      return `<li class="xs ${s.status}"><span class="xs-ic">${ST_IC[s.status] || i + 1}</span><div><b>${title}<em>${esc(s.by || "")}</em></b>${s.lines.length ? `<ul>${s.lines.map((l) => `<li>${esc(l)}</li>`).join("")}</ul>` : ""}</div></li>`;
    }).join("");
    const box = $("#xSteps"); box.scrollTop = box.scrollHeight;
  }

  // ---------- 运行 ----------
  async function go() {
    if (S.busy) return;
    const nl = $("#xNL").value.trim(); if (!nl) return toast("先说一句你们想怎么玩", "spark");
    S.busy = true; stopRace();
    const btn = $("#xGo"); btn.classList.add("loading"); btn.disabled = true; $("#xGoT").textContent = "AI 正在规划…";
    $("#xFlowCard").hidden = false; renderSteps([]);
    const c = cfg();
    const tools = hasWeb() ? AI.restTools({ key: c.webKey, city: c.city || "深圳", log: logAmap }) : AI.snapshotTools({ E, log: logAmap, Q });
    const chat = hasLLM() ? chatWithLog(c) : null;
    const t0 = performance.now();
    try {
      const R = await AI.run({ nl, Q, tools, chat, areas: E.areas, city: hasWeb() ? c.city || "" : "", onStep: (st, steps) => renderSteps(steps) });
      R.sec = Math.round((performance.now() - t0) / 100) / 10;
      S.R = R; S.mapLogged = ""; setupTeams(); renderResult();
      $("#xStat").innerHTML = `用时 ${R.sec} 秒 · 高德 ${AM.log.filter((e) => e.mcp && e.mcp.startsWith("maps_")).length} 次 · ${R.llm.calls ? `大模型 ${R.llm.calls} 次 / ${R.llm.tokens} tokens` : "未使用大模型"}`;
      setTimeout(() => document.querySelector(".xmap-card").scrollIntoView({ behavior: calm() ? "auto" : "smooth", block: "start" }), 250);
    } catch (e) { toast(e.message, "x"); }
    S.busy = false; btn.classList.remove("loading"); btn.disabled = false; $("#xGoT").textContent = "重新规划";
  }

  // ---------- 队伍 ----------
  function setupTeams() {
    const it = S.R.intent;
    const names = ["我", ...it.names.filter((n) => n !== "我")];
    const filler = ["阿杰", "小雨", "大熊", "Momo", "小周", "安安", "老K", "七七", "豆豆"];
    while (names.length < it.people) names.push(filler.find((n) => !names.includes(n)));
    // “有人想拍照”“大家都想拍照”这类没点名的偏好：算在“我”头上
    const named = new Set(names);
    S.people = names.slice(0, it.people).map((n) => ({ name: n, prefs: [...new Set(it.prefs.filter((p) => p.who === n || (n === "我" && !named.has(p.who))).map((p) => p.pref))] }));
    regroup();
    // 默认出发地：离集合点由近到远错开分配（用户可改）
    const near = D.PLACES.slice().sort((a, b) => Q.meters(a, S.R.quest.start) - Q.meters(b, S.R.quest.start)).slice(0, 10);
    S.people.forEach((p, i) => { if (!S.origins[p.name]) S.origins[p.name] = near[(i * 2 + 1) % near.length].name; });
  }
  // 按偏好分队，并算照顾报告
  function regroup() {
    S.teams = Q.assignTeams(S.people, S.R.quest, S.R.intent.budget);
    S.care = Q.careReport(S.teams, S.R.quest, S.R.intent.budget);
  }
  // 改了偏好：在本地重新编排（不再调用高德和大模型）；新出现的地点用任务模板
  function replanLocal() {
    const R = S.R;
    R.intent.prefs = S.people.flatMap((p) => p.prefs.map((id) => ({ who: p.name, pref: id })));
    const q = AI.plan(Q, R.area, R.intent, R.weather);
    if (!q) return toast("这些偏好在这个片区凑不齐，换个片区试试", "x");
    const before = new Set(R.quest.teams.flatMap((t) => t.stops.map((p) => p.id)).concat(R.quest.finish.id));
    R.quest = q;
    let fresh = 0;
    [...q.teams.flatMap((t) => t.stops), q.finish].forEach((p, i) => { if (!R.story.tasks[p.id]) { fresh++; R.story.tasks[p.id] = { task: Q.taskFor(p, i), why: p.rating ? `高德评分 ${p.rating}${p.cost ? "，人均 ¥" + p.cost : ""}` : Q.CAT[p.cat], ai: false }; } });
    const changed = [...q.teams.flatMap((t) => t.stops), q.finish].filter((p) => !before.has(p.id)).length;
    regroup(); renderResult();
    toast(changed ? `已按新偏好重排：换了 ${changed} 个地点${fresh && S.R.llm.calls ? "（新地点用模板任务，点「重新规划」可让 AI 重写）" : ""}` : "已按新偏好重新分队，路线不用变", "check");
  }
  function renderTeams() {
    const q = S.R.quest, hour = S.R.intent.hour;
    const all = S.teams.flat();
    const mins = all.map((p) => A.estMinutes(D.PLACES.find((x) => x.name === S.origins[p.name]) || D.PLACES[0], q.start, "transit", hour));
    const mx = Math.max(...mins), mn = Math.min(...mins);
    const careOf = (name, id) => S.care.items.find((x) => x.who === name && x.pref === id);
    $("#xTeams").innerHTML = S.teams.map((t, ti) => `<div class="xt" style="--tc:${TEAM[ti].c};--ts:${TEAM[ti].soft}">
      <div class="xt-h"><b>${esc(S.R.story.teamNames[ti])}</b><span>${t.length} 人 · 步行 ${(q.teams[ti].m / 1000).toFixed(1)} km</span></div>
      ${t.map((p) => { const k = all.indexOf(p); return `<div class="xm" data-who="${esc(p.name)}"><span class="xm-av">${esc(p.name.slice(-1))}</span><div class="xm-t"><b>${esc(p.name)}${p.prefs.map((x) => { const c = careOf(p.name, x); return `<em class="${c && c.ok ? "ok" : "no"}" title="${esc(c ? c.note : "")}">${Q.PREF[x].ic} ${esc(Q.PREF[x].label)}${c && c.ok ? " ✓" : ""}</em>`; }).join("")}<button class="xm-edit" aria-label="改偏好">${p.prefs.length ? "改" : "+ 偏好"}</button></b>
        <label>从 <select data-who="${esc(p.name)}">${D.PLACES.map((x) => `<option${x.name === S.origins[p.name] ? " selected" : ""}>${esc(x.name)}</option>`).join("")}</select> 出发</label>
        <div class="xm-prefs" hidden>${Q.PREFS.map((x) => `<button data-p="${x.id}" class="${p.prefs.includes(x.id) ? "on" : ""}">${x.ic} ${esc(x.label)}</button>`).join("")}</div></div>
        <span class="xm-min${mins[k] === mx && mx - mn > 20 ? " far" : ""}">${mins[k]}<small>分钟</small></span></div>`; }).join("")}</div>`).join("");
    $("#xFair").innerHTML = `到集合点「${esc(q.start.name)}」：最远 <b>${mx}</b> 分钟，最快最慢差 <b>${mx - mn}</b> 分钟${mx > 60 ? " · 有人超过 1 小时，考虑换个片区" : " · 都在 1 小时内 ✓"}<small>示例估算（地铁公交），接入高德后用真实路线时间</small>`;
    $$("#xTeams select").forEach((s) => s.onchange = () => { S.origins[s.dataset.who] = s.value; renderTeams(); });
    $$("#xTeams .xm-edit").forEach((b) => b.onclick = () => { const box = b.closest(".xm").querySelector(".xm-prefs"); box.hidden = !box.hidden; });
    $$("#xTeams .xm-prefs button").forEach((b) => b.onclick = () => {
      const who = b.closest(".xm").dataset.who, p = S.people.find((x) => x.name === who), id = b.dataset.p;
      p.prefs = p.prefs.includes(id) ? p.prefs.filter((x) => x !== id) : [...p.prefs, id].slice(-2);
      replanLocal();
      const box = $(`#xTeams .xm[data-who="${CSS.escape(who)}"] .xm-prefs`); if (box) box.hidden = false;
    });
  }
  // 照顾每个人：逐条说明谁的什么偏好、在哪里照顾到了；没照顾到的说明原因和取舍
  function renderCare() {
    const c = S.care, q = S.R.quest;
    const el = $("#xCare");
    if (!c.total) { el.innerHTML = `<div class="xc-h"><b>照顾每个人</b><span>还没有人提偏好 · 在左边「分队与出发地」里给每个人加 1–2 个</span></div>`; return; }
    const pct = Math.round(c.ok / c.total * 100);
    el.innerHTML = `<div class="xc-h"><b>照顾每个人</b><span class="xc-rate" style="--p:${pct}"><i></i><em>${c.ok}/${c.total}</em></span><span>${c.ok === c.total ? "每个人的讲究都照顾到了" : `有 ${c.total - c.ok} 条没照顾到，原因如下`}</span></div>
      <ul>${c.items.map((x) => `<li class="${x.ok ? "ok" : "no"}" style="--tc:${TEAM[x.team].c}"><span class="xc-ic">${x.ic}</span><b>${esc(x.who)}</b><span class="xc-l">${esc(x.label)}</span><span class="xc-n">${x.ok ? "✓ " : "✗ "}${esc(x.note)}</span></li>`).join("")}</ul>
      ${q.relaxed && q.relaxed.length ? `<p class="xc-relax">⚠️ 条件太多，片区里凑不齐，放宽了：${esc(q.relaxed.join("、"))}</p>` : ""}`;
  }

  // ---------- 结果 ----------
  function renderResult() {
    const R = S.R, q = R.quest, st = R.story;
    $("#xHero").hidden = true; $("#xQuestCard").hidden = false; $("#xTeamCard").hidden = false; $("#xBar").hidden = false; requestAnimationFrame(() => $("#xBar").classList.add("on")); $("#xRaceCard").hidden = true;
    const w = R.weather;
    $("#xTitle").textContent = st.title;
    $("#xIntro").textContent = st.intro;
    $("#xMeta").innerHTML = `${w ? `<span class="pill">${/雨/.test(w.weather) ? "🌧" : /晴/.test(w.weather) ? "☀️" : "⛅"} ${esc(w.weather)} ${w.temp}℃</span>` : ""}
      <span class="pill">🚩 集合 <b>${esc(q.start.name)}</b></span><span class="pill">🍽️ 终点 <b>${esc(q.finish.name)}</b>${q.finish.rating ? ` · ${q.finish.rating}分` : ""}${q.finish.cost ? ` · ¥${q.finish.cost}` : ""}</span>
      <span class="pill">⚖️ 两队均衡度 <b>${q.balance}</b></span>${S.care.total ? `<span class="pill">💛 照顾到 <b>${S.care.ok}/${S.care.total}</b></span>` : ""}<span class="pill">${R.live ? "高德实时数据" : "高德实测快照 · " + esc(E.fetched)}</span>`;
    $("#xRoutes").innerHTML = q.teams.map((t, ti) => `<div class="xr" style="--tc:${TEAM[ti].c};--ts:${TEAM[ti].soft}">
      <div class="xr-h"><span class="xr-dot"></span><b>${esc(st.teamNames[ti])}</b><small>${S.teams[ti].map((p) => esc(p.name)).join("、")} · ${(t.m / 1000).toFixed(1)} km · 步行 ${t.walk} 分钟 · 全程约 ${Math.round(t.total / 5) * 5} 分钟</small></div>
      <ol>${t.stops.map((p, i) => stopCard(p, i, t.legs[i], ti)).join("")}
        <li class="xr-end"><span class="xr-n">🍽️</span><div><b>${esc(q.finish.name)}</b><small>两队在这里会合 · 步行 ${t.legs[3]} 分钟</small>${careChips(q.finish, ti, true)}</div></li></ol></div>`).join("");
    $("#xFinishTask").innerHTML = `<b>终点任务</b>${esc(st.tasks[q.finish.id].task)}`;
    renderCare(); renderTeams(); drawMap(R);
    $$(".xr-ph img").forEach((im) => im.onerror = () => im.parentNode.classList.add("noimg"));
  }
  // 这个地点照顾到了本队哪些人的什么偏好
  function careChips(p, ti, finish) {
    const out = [];
    for (const m of S.teams[ti]) for (const id of m.prefs) {
      if (finish ? id === "nospicy" && !new RegExp(Q.PREF.nospicy.avoid).test(p.type + p.name + (p.tag || "")) : Q.serves(p, id, S.R.intent.budget)) out.push(`<span class="xr-care">${Q.PREF[id].ic} ${esc(m.name)}${esc(Q.PREF[id].label)}</span>`);
    }
    return out.length ? `<div class="xr-cares">${out.join("")}</div>` : "";
  }
  function stopCard(p, i, leg, ti) {
    const t = S.R.story.tasks[p.id];
    const img = p.photo ? p.photo.replace(/^http:/, "https:") : "";
    return `<li class="xr-s" style="--d:${i * 80}ms"><span class="xr-n">${i + 1}</span>
      <div class="xr-ph${img ? "" : " noimg"}">${img ? `<img src="${esc(img)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : ""}<i>${CAT_IC[p.cat] || "📍"}</i></div>
      <div class="xr-b"><b>${esc(p.name)}</b><small>${esc(Q.CAT[p.cat])} · ${p.rating ? p.rating + " 分" : "景点"}${p.cost ? " · ¥" + p.cost : ""} · 步行 ${leg} 分钟</small>
      <p class="xr-task"><span>${t.ai ? "AI 任务" : "任务"}</span>${esc(t.task)}</p><p class="xr-why">${esc(t.why)}</p>${careChips(p, ti)}</div></li>`;
  }

  // ---------- 地图：高德静态底图 + SVG 叠加 ----------
  const SIZE = [1024, 1024];
  function drawMap(R) {
    const svg = $("#xMap");
    const area = R ? R.area : E.areas[0];
    const snap = R ? E.areas.find((a) => a.id === area.snapshot || (Math.abs(a.lng - area.lng) < 1e-4 && Math.abs(a.lat - area.lat) < 1e-4)) : E.areas[0];
    const center = snap || area, zoom = E.zoom || 16;
    const px = (p) => Q.toPx(p, center, zoom, SIZE);
    let pts = [];
    let h = "";
    // 实时模式且片区不在快照里：现场请求高德静态地图做底图（Key 只在本机浏览器里使用）
    const liveImg = !snap && R && R.live && cfg().webKey ? `https://restapi.amap.com/v3/staticmap?${new URLSearchParams({ location: `${area.lng.toFixed(6)},${area.lat.toFixed(6)}`, zoom, size: "1024*1024", scale: 2, key: cfg().webKey })}` : "";
    if (liveImg && !S.mapLogged) { S.mapLogged = area.name; AM.record("weather", { location: `${area.lng.toFixed(5)},${area.lat.toFixed(5)}`, zoom, size: "1024*1024" }, "已请求", 0, 1, true, { api: "REST 静态地图", rest: "/v3/staticmap", mcp: "—（静态地图）" }); }
    const img = (snap && snap.img) || liveImg;
    h += img ? `<image href="${esc(img)}" x="0" y="0" width="1024" height="1024" preserveAspectRatio="none" class="x-base"/>`
      : `<rect width="1024" height="1024" fill="#eef2f8"/><g stroke="#dfe6f2" stroke-width="1">${Array.from({ length: 17 }, (_, i) => `<path d="M${i * 64} 0V1024M0 ${i * 64}H1024"/>`).join("")}</g>`;
    h += `<rect width="1024" height="1024" fill="rgba(244,246,252,.18)"/>`;
    if (!R) {
      // 未规划：展示片区候选点（按类别着色）
      const pois = snap.pois.filter((p) => Q.eligible(p, { hour: 14 }));
      h += pois.map((p, i) => { const [x, y] = px(p); return `<circle class="x-poi" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="5" style="--d:${(i % 40) * 25}ms" fill="${{ sight: "#10b981", cafe: "#a16207", fun: "#8b5cf6", shop: "#0ea5e9", food: "#f43f5e" }[p.cat]}"/>`; }).join("");
      svg.innerHTML = h; svg.setAttribute("viewBox", "112 112 800 800");
      $("#xMapTip").innerHTML = `<span class="live-dot"></span>${esc(snap.name)} · ${pois.length} 个合格的高德实测地点`;
      return;
    }
    const q = R.quest;
    q.teams.forEach((t, ti) => {
      const seq = [q.start, ...t.stops, q.finish].map(px);
      pts.push(...seq);
      const d = seq.map(([x, y], i) => (i ? "L" : "M") + x.toFixed(1) + " " + y.toFixed(1)).join("");
      h += `<path d="${d}" class="x-route" pathLength="1" style="--tc:${TEAM[ti].c};--d:${ti * 350}ms" id="xRoute${ti}"/>`;
    });
    q.teams.forEach((t, ti) => t.stops.forEach((p, i) => { const [x, y] = px(p); h += `<g class="x-pin" transform="translate(${x.toFixed(1)} ${y.toFixed(1)})" data-id="${esc(p.id)}"><g style="--d:${500 + ti * 300 + i * 120}ms"><circle r="17" fill="${TEAM[ti].c}" stroke="#fff" stroke-width="4"/><text y="6" text-anchor="middle">${i + 1}</text></g></g>`; }));
    const [sx, sy] = px(q.start), [fx, fy] = px(q.finish);
    h += `<g class="x-flag" transform="translate(${sx.toFixed(1)} ${sy.toFixed(1)})"><g><circle r="24" fill="#10b981" stroke="#fff" stroke-width="5"/><text y="8" text-anchor="middle" font-size="22">🚩</text></g></g>`;
    h += `<g class="x-flag" transform="translate(${fx.toFixed(1)} ${fy.toFixed(1)})"><g><circle r="24" fill="#0f1b33" stroke="#fff" stroke-width="5"/><text y="8" text-anchor="middle" font-size="22">🍽️</text></g></g>`;
    h += `<g id="xRunners"></g>`;
    svg.innerHTML = h;
    // 视野：框住所有点，按容器比例留边
    const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
    let x0 = Math.min(...xs) - 70, x1 = Math.max(...xs) + 70, y0 = Math.min(...ys) - 90, y1 = Math.max(...ys) + 60;
    const box = svg.getBoundingClientRect(), ar = box.width && box.height ? box.width / box.height : 1.4;
    let w = x1 - x0, hh = y1 - y0;
    if (w / hh < ar) { const nw = hh * ar; x0 -= (nw - w) / 2; w = nw; } else { const nh = w / ar; y0 -= (nh - hh) / 2; hh = nh; }
    svg.setAttribute("viewBox", `${x0.toFixed(0)} ${y0.toFixed(0)} ${w.toFixed(0)} ${hh.toFixed(0)}`);
    $("#xMapTip").innerHTML = `<span class="live-dot"></span>${esc(area.name)} · ${R.live ? "高德实时" : "高德实测快照"} · 底图 © 高德地图`;
    $$("#xMap .x-pin").forEach((g) => g.onclick = () => { const el = [...$$(".xr-s")].find((li) => li.innerHTML.includes(g.dataset.id)); });
  }

  // ---------- 打卡赛 ----------
  function startRace() {
    if (!S.R) return;
    stopRace();
    const q = S.R.quest, st = S.R.story;
    // 每队的时间线（分钟）：走路 → 停留做任务 → 走路 …；两队速度有些随机差异
    const rnd = A.rng(Date.now() % 100000);
    const lines = q.teams.map((t, ti) => {
      const speed = 0.9 + rnd() * 0.25, ev = []; let m = 0;
      const seq = [q.start, ...t.stops, q.finish];
      for (let i = 1; i < seq.length; i++) {
        const walk = t.legs[i - 1] * speed;
        ev.push({ type: "walk", from: i - 1, to: i, t0: m, t1: m + walk }); m += walk;
        if (i < seq.length - 1) { const dw = Q.DWELL * (0.7 + rnd() * 0.5); ev.push({ type: "stay", at: i, t0: m, t1: m + dw }); m += dw; }
      }
      return { ti, seq, ev, end: m, done: new Set(), score: 0, finished: false };
    });
    const total = Math.max(...lines.map((l) => l.end));
    S.race = { lines, total, t: 0, speed: 1, last: performance.now(), feed: [], startHour: S.R.intent.hour, raf: 0, first: -1 };
    $("#xRaceCard").hidden = false; $("#xQuestGo").hidden = true; $("#xBarT").textContent = "比赛进行中";
    $("#xFeed").innerHTML = ""; feed(`🚩 ${st.teamNames[0]} 和 ${st.teamNames[1]} 从「${q.start.name}」出发！`, -1);
    document.querySelector(".xmap-card").scrollIntoView({ behavior: calm() ? "auto" : "smooth", block: "start" });
    tick();
  }
  function stopRace() { if (S.race) cancelAnimationFrame(S.race.raf); S.race = null; }
  const clock = (m) => { const t = S.race.startHour * 60 + m; return `${String(Math.floor(t / 60) % 24).padStart(2, "0")}:${String(Math.floor(t % 60)).padStart(2, "0")}`; };
  function feed(text, ti, extra = "") {
    const el = document.createElement("li");
    el.className = "xf" + (ti >= 0 ? " t" + ti : " sys");
    el.innerHTML = `<time>${S.race ? clock(S.race.t) : ""}</time><p>${text}</p>${extra}`;
    $("#xFeed").prepend(el);
  }
  function tick() {
    const R = S.race; if (!R) return;
    const now = performance.now(), dt = Math.min(0.1, (now - R.last) / 1000); R.last = now;
    // 演示：1 秒 ≈ 4 分钟（可加速）
    R.t = Math.min(R.total, R.t + dt * 4 * R.speed);
    const q = S.R.quest, st = S.R.story;
    const center = E.areas.find((a) => a.id === S.R.area.snapshot) || S.R.area;
    let run = "";
    R.lines.forEach((L) => {
      const e = L.ev.find((x) => R.t >= x.t0 && R.t < x.t1) || L.ev[L.ev.length - 1];
      let pos;
      if (e.type === "walk") { const f = Math.min(1, (R.t - e.t0) / (e.t1 - e.t0)); const a = L.seq[e.from], b = L.seq[e.to]; pos = { lng: a.lng + (b.lng - a.lng) * f, lat: a.lat + (b.lat - a.lat) * f }; }
      else pos = L.seq[e.at];
      // 到点打卡
      L.ev.forEach((x) => {
        if (x.type === "stay" && R.t >= x.t0 && !L.done.has(x.at)) {
          L.done.add(x.at); L.score += 15;
          const p = L.seq[x.at];
          feed(`<b>${esc(st.teamNames[L.ti])}</b> 打卡「${esc(p.name)}」 +10`, L.ti);
          setTimeout(() => S.race && feed(`<b>${esc(st.teamNames[L.ti])}</b> 完成任务：${esc(st.tasks[p.id].task)} +5`, L.ti, `<span class="xf-ph">📸 照片已上传（演示）</span>`), 900);
          $$(`#xMap .x-pin[data-id="${CSS.escape(p.id)}"]`).forEach((g) => g.classList.add("hit"));
        }
      });
      if (!L.finished && R.t >= L.end) {
        L.finished = true;
        if (R.first < 0) { R.first = L.ti; L.score += 20; feed(`🏁 <b>${esc(st.teamNames[L.ti])}</b> 第一个到达终点「${esc(q.finish.name)}」 +20`, L.ti); }
        else feed(`🏁 <b>${esc(st.teamNames[L.ti])}</b> 到达终点`, L.ti);
      }
      const [x, y] = Q.toPx(pos, center, E.zoom || 16, SIZE);
      run += `<g class="x-run" transform="translate(${x.toFixed(1)} ${y.toFixed(1)})"><circle r="26" fill="${TEAM[L.ti].c}" opacity=".18" class="pulse"/><circle r="13" fill="${TEAM[L.ti].c}" stroke="#fff" stroke-width="4"/><text y="5" text-anchor="middle">${esc(st.teamNames[L.ti].slice(0, 1))}</text></g>`;
    });
    const g = $("#xRunners"); if (g) g.innerHTML = run;
    $("#xClock").textContent = clock(R.t);
    $("#xBoard").innerHTML = R.lines.map((L) => `<div class="xb" style="--tc:${TEAM[L.ti].c};--ts:${TEAM[L.ti].soft}"><b>${esc(st.teamNames[L.ti])}</b><span class="xb-s">${L.score}</span><span class="xb-p"><i style="width:${Math.min(100, R.t / L.end * 100).toFixed(1)}%"></i></span><small>${L.done.size}/3 打卡${L.finished ? " · 已到终点" : ""}</small></div>`).join("");
    if (R.t >= R.total) { setTimeout(() => S.race && finishRace(), 1500); return; }
    R.raf = requestAnimationFrame(tick);
  }
  function finishRace() {
    const R = S.race; if (!R) return;
    feed(`🎉 比赛结束！${esc(S.R.story.tasks[S.R.quest.finish.id].task)}`, -1);
    $("#xBarT").textContent = "比赛结束"; $("#xQuestGo").hidden = false; $("#xQuestGoT").textContent = "再比一场";
    openReport();
  }
  // 定位打卡：浏览器定位 → 距离下一个打卡点 ≤ 80 米才算
  function locate() {
    if (!S.R) return;
    if (!navigator.geolocation) return toast("这个浏览器不支持定位", "x");
    const all = S.R.quest.teams.flatMap((t) => t.stops).concat([S.R.quest.start, S.R.quest.finish]);
    navigator.geolocation.getCurrentPosition((pos) => {
      // 浏览器定位是 WGS-84，高德是 GCJ-02；国内大约偏 300–500 米，这里做近似换算
      const g = wgs2gcj(pos.coords.longitude, pos.coords.latitude);
      const near = all.map((p) => ({ p, ...Q.checkIn(g, p) })).sort((a, b) => a.d - b.d)[0];
      if (near.ok) { toast(`打卡成功：${near.p.name}（距离 ${near.d} 米）`, "check"); if (S.race) feed(`📍 实地定位打卡「${esc(near.p.name)}」，距离 ${near.d} 米 ✓`, -1); }
      else toast(`离最近的打卡点「${near.p.name}」还有 ${near.d > 5000 ? (near.d / 1000).toFixed(1) + " 公里" : near.d + " 米"}，到 80 米内再试`, "pin");
    }, (err) => toast(err.code === 1 ? "没有定位权限：请在浏览器里允许定位" : "定位失败，请到室外再试", "x"), { enableHighAccuracy: true, timeout: 10000 });
  }
  function wgs2gcj(lng, lat) {
    const a = 6378245, ee = 0.00669342162296594323, PI = Math.PI;
    const tl = (x, y) => -100 + 2 * x + 3 * y + 0.2 * y * y + 0.1 * x * y + 0.2 * Math.sqrt(Math.abs(x)) + (20 * Math.sin(6 * x * PI) + 20 * Math.sin(2 * x * PI)) * 2 / 3 + (20 * Math.sin(y * PI) + 40 * Math.sin(y / 3 * PI)) * 2 / 3 + (160 * Math.sin(y / 12 * PI) + 320 * Math.sin(y * PI / 30)) * 2 / 3;
    const tg = (x, y) => 300 + x + 2 * y + 0.1 * x * x + 0.1 * x * y + 0.1 * Math.sqrt(Math.abs(x)) + (20 * Math.sin(6 * x * PI) + 20 * Math.sin(2 * x * PI)) * 2 / 3 + (20 * Math.sin(x * PI) + 40 * Math.sin(x / 3 * PI)) * 2 / 3 + (150 * Math.sin(x / 12 * PI) + 300 * Math.sin(x / 30 * PI)) * 2 / 3;
    let dLat = tl(lng - 105, lat - 35), dLng = tg(lng - 105, lat - 35);
    const r = lat / 180 * PI; let m = Math.sin(r); m = 1 - ee * m * m; const sm = Math.sqrt(m);
    dLat = dLat * 180 / ((a * (1 - ee)) / (m * sm) * PI); dLng = dLng * 180 / (a / sm * Math.cos(r) * PI);
    return { lng: lng + dLng, lat: lat + dLat };
  }

  // ---------- 战报 ----------
  function openReport() {
    const R = S.R, q = R.quest, st = R.story, race = S.race;
    const W = 1080, H = 1440, cv = document.createElement("canvas"); cv.width = W; cv.height = H;
    const c = cv.getContext("2d");
    const g = c.createLinearGradient(0, 0, W, H); g.addColorStop(0, "#0f1b33"); g.addColorStop(0.55, "#1e3a8a"); g.addColorStop(1, "#0e7490"); c.fillStyle = g; c.fillRect(0, 0, W, H);
    c.globalAlpha = 0.18; [[180, 200, 260, "#60a5fa"], [900, 420, 300, "#22d3ee"], [600, 1250, 340, "#ff7a45"]].forEach(([x, y, r, col]) => { c.fillStyle = col; c.beginPath(); c.arc(x, y, r, 0, 7); c.fill(); }); c.globalAlpha = 1;
    const F = '"PingFang SC","Microsoft YaHei",sans-serif';
    c.fillStyle = "rgba(255,255,255,.7)"; c.font = `600 30px ${F}`; c.fillText("聚点 · 城市探索战报", 72, 110);
    c.fillStyle = "#fff"; c.font = `800 76px ${F}`; c.fillText(st.title, 72, 210);
    c.font = `400 30px ${F}`; c.fillStyle = "rgba(255,255,255,.8)"; c.fillText(`${R.area.name} · ${R.weather ? R.weather.weather + " " + R.weather.temp + "℃ · " : ""}${new Date().toLocaleDateString("zh-CN")}`, 72, 262);
    const win = race ? race.first : -1;
    q.teams.forEach((t, ti) => {
      const x = 72 + ti * 478, y = 320, L = race && race.lines[ti];
      c.fillStyle = "rgba(255,255,255,.1)"; rr(c, x, y, 450, 640, 36); c.fill();
      c.fillStyle = TEAM[ti].c; rr(c, x + 30, y + 32, 16, 54, 8); c.fill();
      c.fillStyle = "#fff"; c.font = `800 44px ${F}`; c.fillText(st.teamNames[ti], x + 64, y + 76);
      if (ti === win) { c.font = `700 26px ${F}`; c.fillStyle = "#fde047"; c.fillText("🏆 先到终点", x + 260, y + 74); }
      c.font = `900 120px ${F}`; c.fillStyle = "#fff"; c.fillText(String(L ? L.score : 0), x + 30, y + 220);
      c.font = `400 26px ${F}`; c.fillStyle = "rgba(255,255,255,.75)"; c.fillText(`分 · 步行 ${(t.m / 1000).toFixed(1)} km`, x + 36, y + 264);
      c.font = `400 26px ${F}`; c.fillStyle = "rgba(255,255,255,.85)"; c.fillText(S.teams[ti].map((p) => p.name).join("、").slice(0, 16), x + 36, y + 312);
      t.stops.forEach((p, i) => {
        const yy = y + 380 + i * 82;
        c.fillStyle = TEAM[ti].c; c.beginPath(); c.arc(x + 54, yy - 10, 20, 0, 7); c.fill();
        c.fillStyle = "#fff"; c.font = `700 22px ${F}`; c.textAlign = "center"; c.fillText(i + 1, x + 54, yy - 2); c.textAlign = "left";
        c.font = `600 27px ${F}`; c.fillText(clip(c, p.name, 340), x + 88, yy - 12);
        c.font = `400 21px ${F}`; c.fillStyle = "rgba(255,255,255,.65)"; c.fillText(clip(c, "✓ " + st.tasks[p.id].task, 340), x + 88, yy + 20);
      });
    });
    c.fillStyle = "rgba(255,255,255,.1)"; rr(c, 72, 1000, 936, 200, 36); c.fill();
    c.fillStyle = "#fff"; c.font = `700 32px ${F}`; c.fillText(`🍽️ 终点会合：${clip(c, q.finish.name, 700)}`, 108, 1066);
    c.font = `400 26px ${F}`; c.fillStyle = "rgba(255,255,255,.8)";
    const okc = S.care.items.filter((x) => x.ok).map((x) => `${x.who}${x.label}`);
    c.fillText(clip(c, S.care.total ? `照顾到 ${S.care.ok}/${S.care.total}：` + okc.join("、") : "6 个打卡点 · 全部来自高德实测数据", 860), 108, 1118);
    c.fillText(clip(c, `${q.finish.rating ? "高德评分 " + q.finish.rating : ""}${q.finish.cost ? " · 人均 ¥" + q.finish.cost : ""}`, 860), 108, 1162);
    c.fillStyle = "rgba(255,255,255,.55)"; c.font = `400 24px ${F}`; c.fillText("聚点 · 把聚会变成一场城市探索 · 地点数据来自高德", 72, 1300);
    c.fillText(location.origin + location.pathname.replace(/app\.html$/, ""), 72, 1342);
    $("#xReportImg").src = cv.toDataURL("image/png");
    $("#xReportTxt").value = `【${st.title}】${R.area.name}城市探索赛结束！\n${q.teams.map((t, ti) => `${st.teamNames[ti]}：${race ? race.lines[ti].score : 0} 分（${t.stops.map((p) => p.name).join(" → ")}）`).join("\n")}\n终点一起吃：${q.finish.name}\n用「聚点」把下次聚会也变成一场探索 👉 ${location.origin + location.pathname}`;
    window.JD_UI && document.getElementById("reportModal").classList.add("on");
  }
  function rr(c, x, y, w, h, r) { c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath(); }
  function clip(c, s, w) { s = String(s); if (c.measureText(s).width <= w) return s; while (s.length > 1 && c.measureText(s + "…").width > w) s = s.slice(0, -1); return s + "…"; }

  // ---------- 事件 ----------
  function show() {
    if (!S.ready) { S.ready = true; renderStatic(); renderSteps([]); }
    else { renderSrc(); if (S.R) drawMap(S.R); }
  }
  $("#xGo").onclick = go;
  $("#xNL").addEventListener("keydown", (e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) go(); });
  $("#xQuestGo").onclick = startRace;
  $("#xLocate").onclick = locate;
  $("#xFast").onclick = () => { if (S.race) { S.race.speed = S.race.speed === 1 ? 4 : 1; $("#xFast").classList.toggle("on", S.race.speed > 1); } };
  $("#xEnd").onclick = () => { if (S.race) { S.race.t = S.race.total - 0.01; } };
  $("#xReportDl").onclick = () => { const a = document.createElement("a"); a.href = $("#xReportImg").src; a.download = "聚点战报.png"; a.click(); };
  $("#xReportCopy").onclick = () => { const t = $("#xReportTxt"); (navigator.clipboard ? navigator.clipboard.writeText(t.value) : Promise.reject()).catch(() => { t.select(); document.execCommand("copy"); }).finally(() => toast("战报文案已复制", "copy")); };
  $("#xLog").onclick = () => { const b = document.querySelector('[data-lab]'); b && b.click(); setTimeout(() => { const t = document.querySelector('.lab-tabs [data-tab="log"]'); t && t.click(); }, 60); };
  window.addEventListener("resize", () => { if (S.R && !$("#exploreMain").hidden) drawMap(S.R); });
  window.addEventListener("jd:cfg", renderSrc);

  window.JD_EXPLORE_UI = { show, state: S, go, wgs2gcj };
})();
