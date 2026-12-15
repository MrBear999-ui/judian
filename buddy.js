// 聚点 · 找搭子：选目的地 → 看看还有谁也要去 → 顺路匹配、途中汇合 → 临时群聊
// 示例模式下“同去的人”为模拟用户（algo.genGoers，按目的地确定性生成）；群聊保存在本机浏览器。
(function () {
  const D = window.JD_DATA, A = window.JD_ALGO, AM = window.JD_AMAP, U = window.JD_UI;
  const { esc, toast, avatar, proj, curve, W, H } = U;
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const calm = document.documentElement.classList.contains("calm");
  const MODE_NAME = { transit: "地铁公交", drive: "打车", bike: "骑行" };
  const TAGS = ["爱拍照", "i人慢热", "e人话多", "第一次去", "学生党", "上班族", "刚来深圳", "带零食", "AA制", "不喝酒"];
  const PICK_MAX = 5;

  const S = { dest: D.DESTS[0], from: "南方科技大学", time: D.DESTS[0].time, mode: "transit", tags: ["爱拍照"], verified: false,
    picked: [], goers: [], ranked: [], groups: [], plan: null, chat: null, ready: false };
  const place = (n) => D.PLACES.find((p) => p.name === n) || D.PLACES[0];
  const me = () => { const p = place(S.from); return { id: "me", name: "我", av: 0, area: p.name, lng: p.lng, lat: p.lat, time: S.time, tags: [S.dest.tag, ...S.tags], me: true }; };
  const hubOf = (id) => D.STATIONS.find((h) => h.id === id) || null;
  const destOf = (id) => D.DESTS.find((d) => d.id === id) || D.DESTS[0];

  // ---------- 切换「聚会选点 / 找搭子」 ----------
  function moveKnob() {
    const b = $(".modetabs button.on"), k = $("#modeKnob");
    if (b && k) { k.style.width = b.offsetWidth + "px"; k.style.transform = `translateX(${b.offsetLeft - 4}px)`; }
  }
  function setMode(m, quiet) {
    $$(".modetabs button").forEach((b) => b.classList.toggle("on", b.dataset.mode === m));
    $("#meetMain").hidden = m !== "meet";
    $("#buddyMain").hidden = m !== "buddy";
    $("#exploreMain").hidden = m !== "explore";
    document.body.classList.toggle("buddy-mode", m === "buddy");
    document.body.classList.toggle("explore-mode", m === "explore");
    if (m === "explore" && window.JD_EXPLORE_UI) window.JD_EXPLORE_UI.show();
    localStorage.setItem("jd_mode", m);
    moveKnob();
    if (m === "buddy") { if (!S.ready) { S.ready = true; renderStatic(); compute(); } else drawMap(); }
    if (!quiet) window.scrollTo({ top: 0, behavior: calm ? "auto" : "smooth" });
  }
  $$(".modetabs button").forEach((b) => b.addEventListener("click", () => setMode(b.dataset.mode)));
  window.addEventListener("resize", moveKnob);

  // ---------- 左侧表单 ----------
  function renderStatic() {
    $("#dests").innerHTML = D.DESTS.map((d, i) => `<button class="dest-t" data-d="${d.id}" style="animation-delay:${i * 50}ms">
      <img src="${d.img}" alt=""><b>${d.name}</b><span>${d.sub}</span><em>${d.tag}</em></button>`).join("");
    $("#bFrom").innerHTML = D.PLACES.map((p) => `<option${p.name === S.from ? " selected" : ""}>${p.name}</option>`).join("");
    $("#bTags").innerHTML = TAGS.map((t) => `<button data-t="${t}" class="${S.tags.includes(t) ? "on" : ""}">${t}</button>`).join("");
    syncForm();
  }
  function syncForm() {
    $$("#dests .dest-t").forEach((b) => b.classList.toggle("on", b.dataset.d === S.dest.id));
    $("#bTime").value = S.time;
    $$("#bMode button").forEach((b) => b.classList.toggle("on", b.dataset.v === S.mode));
  }
  $("#dests").addEventListener("click", (e) => {
    const b = e.target.closest("[data-d]"); if (!b || b.dataset.d === S.dest.id) return;
    S.dest = destOf(b.dataset.d); S.time = S.dest.time; S.picked = []; syncForm(); compute();
  });
  $("#bFrom").addEventListener("change", (e) => { S.from = e.target.value; compute(); });
  $("#bTime").addEventListener("change", (e) => { if (Number.isFinite(A.toMin(e.target.value))) { S.time = e.target.value; rank(); } });
  $("#bMode").addEventListener("click", (e) => { const b = e.target.closest("button"); if (!b) return; S.mode = b.dataset.v; syncForm(); compute(); });
  $("#bTags").addEventListener("click", (e) => {
    const b = e.target.closest("button"); if (!b) return;
    const t = b.dataset.t; S.tags = S.tags.includes(t) ? S.tags.filter((x) => x !== t) : [...S.tags, t].slice(-4);
    $$("#bTags button").forEach((x) => x.classList.toggle("on", S.tags.includes(x.dataset.t))); rank();
  });
  $("#bVerified").addEventListener("change", (e) => { S.verified = e.target.checked; rank(); });

  // ---------- 计算 ----------
  function compute() {
    const d = S.dest;
    S.goers = A.genGoers(D, d, 1);
    // 示例模式按距离估算；接入高德后：目的地用关键字搜索，每人到汇合点 / 目的地用路线规划
    AM.simulate("text", { keywords: d.name, city: "深圳", page_size: 1 }, 1);
    AM.simulate(S.mode, { origin: `${S.goers.length + 1} 个出发地`, destination: d.name, via: `${D.STATIONS.length} 个地铁站候选汇合点` }, (S.goers.length + 1) * 2);
    S.groups = A.genGroups(S.goers, d, D.STATIONS, S.mode);
    rank();
  }
  function rank() {
    const m = me(), d = S.dest;
    S.ranked = S.goers.filter((g) => !S.verified || g.verified).map((g) => ({ g, m: A.buddyMatch(m, g, d, D.STATIONS, S.mode) })).sort((a, b) => b.m.score - a.m.score);
    S.picked = S.picked.filter((id) => S.ranked.some((r) => r.g.id === id));
    replan(); render();
  }
  const pickedGoers = () => S.picked.map((id) => S.goers.find((g) => g.id === id)).filter(Boolean);
  function replan() { const pk = pickedGoers(); S.plan = pk.length ? A.meetPlan([me(), ...pk], S.dest, D.STATIONS, S.mode) : null; }

  // ---------- 渲染 ----------
  const ring = (v) => { const C = 2 * Math.PI * 20; return `<svg viewBox="0 0 48 48"><circle cx="24" cy="24" r="20" class="bgc"/><circle cx="24" cy="24" r="20" class="fg" stroke-dasharray="${C}" stroke-dashoffset="${C * (1 - v / 100)}"/></svg>`; };
  function render() {
    const d = S.dest, withHub = S.ranked.filter((r) => r.m.plan.hub).length;
    $("#bTitle").innerHTML = `${esc(d.name)} <em>· ${esc(d.sub)}</em>`;
    countTo($("#bsN"), S.ranked.length); countTo($("#bsHub"), withHub); countTo($("#bsGrp"), S.groups.length);
    $("#bListTitle").textContent = `也要去${d.name}的人`;
    renderGroups(); renderList(); renderBar(); drawMap();
  }
  function countTo(el, v) {
    if (calm) { el.textContent = v; return; }
    const from = +el.textContent || 0, t0 = performance.now();
    const step = (t) => { const k = Math.min(1, (t - t0) / 500); el.textContent = Math.round(from + (v - from) * (1 - Math.pow(1 - k, 3))); if (k < 1) requestAnimationFrame(step); };
    requestAnimationFrame(step);
  }
  function renderGroups() {
    const mine = loadGroups().filter((g) => g.dest === S.dest.id);
    $("#bGroups").innerHTML = mine.map((g) => `<div class="grp mine">
        <div class="grp-av">${g.members.slice(0, 4).map((m) => `<img src="${avatar(m.av)}" alt="">`).join("")}</div>
        <b>${esc(g.name)}</b><span>我的群 · ${g.members.length} 人 · ${g.msgs.length} 条消息</span>
        <button class="btn primary sm" data-open="${g.id}"><svg class="i"><use href="#i-chat"/></svg>继续聊</button></div>`).join("")
      + S.groups.map((g, i) => `<div class="grp" style="animation-delay:${i * 80}ms">
        <div class="grp-av">${g.members.map((m) => `<img src="${avatar(m.av)}" alt="">`).join("")}<i>+${g.cap - g.members.length}</i></div>
        <b>${esc(g.name)}</b>
        <span>${g.members.length}/${g.cap} 人 · ${g.plan.hub.name}集合 · 一起走 ${g.plan.together} 分钟</span>
        <div class="grp-from">${g.members.map((m) => esc(m.area)).join(" / ")} 出发</div>
        <button class="btn soft sm" data-join="${i}">加入这个局</button></div>`).join("")
      || `<p class="empty-log">这个目的地暂时没人在组局，自己发起一个吧</p>`;
  }
  function renderList() {
    const d = S.dest;
    $("#bList").innerHTML = S.ranked.map(({ g, m }, i) => {
      const on = S.picked.includes(g.id), p = m.plan;
      const line = p.hub ? `在 <b>${p.hub.name}</b> 汇合，你多花 ${p.extra[0]} 分钟、TA 多花 ${p.extra[1]} 分钟，之后一起走 <b>${p.together}</b> 分钟`
        : `方向不太顺，可以各自出发、在${esc(d.name)}门口见`;
      return `<div class="goer${on ? " on" : ""}" data-g="${g.id}" style="animation-delay:${Math.min(i, 10) * 45}ms">
        <img class="gav" src="${avatar(g.av)}" alt="">
        <div class="gmain">
          <div class="gname"><b>${esc(g.name)}</b>${g.verified ? `<span class="vf"><svg class="i"><use href="#i-shield"/></svg>实名</span>` : ""}<span class="gmeta">★ ${g.rating} · 同行 ${g.trips} 次</span></div>
          <div class="gline">${esc(g.area)}一带出发 · ${g.time} 到${m.dt ? `<em>（和你差 ${m.dt} 分钟）</em>` : ""}</div>
          <div class="gtags">${g.tags.map((t) => `<span class="${m.common.includes(t) ? "c" : ""}">${esc(t)}</span>`).join("")}</div>
          <div class="gplan${p.hub ? "" : " no"}"><svg class="i"><use href="#i-route"/></svg><span>${line}</span></div>
          <p class="gbio">“${esc(g.bio)}”</p>
        </div>
        <div class="gside">
          <div class="gscore">${ring(m.score)}<b>${m.score}</b></div><small>顺路分</small>
          <button class="btn ${on ? "primary" : "soft"} sm" data-pick="${g.id}">${on ? "已邀请" : "邀请同行"}</button>
        </div></div>`;
    }).join("") || `<p class="empty-log">没有符合条件的人，试试取消“只看实名认证”</p>`;
  }
  function renderBar() {
    const pk = pickedGoers(), bar = $("#bBar"), p = S.plan;
    bar.classList.toggle("on", pk.length > 0);
    $("#bBarAv").innerHTML = [me(), ...pk].map((g, i) => `<img src="${avatar(g.av)}" style="z-index:${9 - i}" alt="">`).join("");
    $("#bCreate").disabled = !pk.length;
    if (!pk.length) return;
    $("#bBarT").textContent = `你和 ${pk.map((g) => g.name).join("、")} 一起去`;
    $("#bBarS").textContent = p.hub ? `在${p.hub.name}汇合 · 每人最多多花 ${Math.max(...p.extra)} 分钟 · 一起走 ${p.together} 分钟` : `大家方向不同，在${S.dest.name}门口见`;
  }
  $("#bList").addEventListener("click", (e) => {
    const b = e.target.closest("[data-pick]"); if (!b) return;
    const id = b.dataset.pick;
    if (S.picked.includes(id)) S.picked = S.picked.filter((x) => x !== id);
    else if (S.picked.length >= PICK_MAX) return toast(`一次最多邀请 ${PICK_MAX} 人`, "users");
    else S.picked.push(id);
    replan(); renderList(); renderBar(); drawMap();
    const card = $(`.goer[data-g="${id}"]`); if (card && !calm) card.classList.add("pop");
  });
  $("#bGroups").addEventListener("click", (e) => {
    const j = e.target.closest("[data-join]"), o = e.target.closest("[data-open]");
    if (j) joinGroup(S.groups[+j.dataset.join]);
    if (o) openChat(loadGroups().find((g) => g.id === o.dataset.open));
  });

  // ---------- 地图 ----------
  function drawMap() {
    const svg = $("#bMap"); if (!svg || $("#buddyMain").hidden) return;
    const d = S.dest, [dx, dy] = proj(d), m = me(), pk = pickedGoers(), p = S.plan;
    let h = U.baseLayer();
    S.ranked.forEach(({ g }, i) => {
      if (S.picked.includes(g.id)) return;
      const [x, y] = proj(A.fuzz(g));
      h += `<g class="b-goer" data-g="${g.id}" style="animation-delay:${i * 35}ms"><circle cx="${x}" cy="${y}" r="13" fill="#94a3b8" opacity=".13"/><circle cx="${x}" cy="${y}" r="4.2" fill="#94a3b8" stroke="#fff" stroke-width="1.5"/></g>`;
    });
    const people = [m, ...pk], col = (i) => (i ? U.COLORS[(i % 7) + 1] : U.COLORS[0]);
    const to = p && p.hub ? proj(p.hub) : [dx, dy];
    people.forEach((g, i) => {
      const a = proj(g.me ? g : A.fuzz(g)), c = curve(a, to, i % 2 ? 0.12 : -0.12);
      h += `<path d="${c}" fill="none" stroke="#fff" stroke-width="6" stroke-linecap="round" opacity=".9"/>
        <path class="route" pathLength="1" style="animation-delay:${i * 90}ms" d="${c}" fill="none" stroke="${col(i)}" stroke-width="3" stroke-linecap="round"/>
        ${calm ? "" : `<circle r="4" fill="#fff" stroke="${col(i)}" stroke-width="2.4"><animateMotion dur="${2.2 + i * 0.3}s" repeatCount="indefinite" path="${c}"/></circle>`}`;
    });
    let top = "";
    if (p && p.hub) {
      const [hx, hy] = to, c = curve(to, [dx, dy], 0.08);
      h += `<path d="${c}" fill="none" stroke="#fff" stroke-width="10" stroke-linecap="round"/>
        <path class="route" pathLength="1" style="animation-delay:.5s" d="${c}" fill="none" stroke="#10b981" stroke-width="6" stroke-linecap="round"/>
        ${calm ? "" : `<path class="flow" d="${c}" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round"/>`}`;
      const lab = `汇合点 · ${p.hub.name}`, lw = lab.length * 12.5 + 20;
      top += `<g transform="translate(${hx},${hy})"><g class="b-hub"><rect x="-11" y="-11" width="22" height="22" rx="6" transform="rotate(45)" fill="#10b981" stroke="#fff" stroke-width="3" filter="url(#sh)"/>
        <rect x="${-lw / 2}" y="-46" width="${lw}" height="24" rx="12" fill="#047857" filter="url(#sh)"/><text y="-30" text-anchor="middle" fill="#fff" font-size="12.5" font-weight="700">${lab}</text></g></g>`;
    }
    const dl = d.name, dw = dl.length * 14 + 28;
    top += `<g transform="translate(${dx},${dy})"><g class="b-dest">
      ${calm ? "" : `<circle r="16" fill="none" stroke="#2563ff" stroke-width="2"><animate attributeName="r" from="16" to="50" dur="2.2s" repeatCount="indefinite"/><animate attributeName="opacity" from=".7" to="0" dur="2.2s" repeatCount="indefinite"/></circle>`}
      <image href="${d.img}" x="-38" y="-70" width="76" height="72" filter="url(#sh)"/>
      <rect x="${-dw / 2}" y="6" width="${dw}" height="26" rx="13" fill="url(#destG)" filter="url(#sh)"/><text y="24" text-anchor="middle" fill="#fff" font-size="13.5" font-weight="800">${esc(dl)}</text></g></g>`;
    people.forEach((g, i) => {
      const [x, y] = proj(g.me ? g : A.fuzz(g)), lab = g.me ? `我 · ${g.area}` : g.name, lw = lab.length * 11.5 + 16;
      top += `<g class="m-member" style="animation-delay:${i * 80}ms"><g transform="translate(${x},${y})"><circle r="16" fill="${col(i)}" stroke="#fff" stroke-width="2.5" filter="url(#sh)"/><circle r="12.6" fill="#eef3ff"/><image href="${avatar(g.av)}" x="-13" y="-13" width="26" height="26" clip-path="url(#avc)"/></g>
        <rect x="${x - lw / 2}" y="${y + 20}" width="${lw}" height="20" rx="10" fill="#fff" opacity=".94" filter="url(#sh)"/><text x="${x}" y="${y + 34}" text-anchor="middle" font-size="11.5" fill="#334155" font-weight="600">${esc(lab)}</text></g>`;
    });
    // 和「聚会选点」地图同在一页：给渐变、滤镜、裁剪的 id 加前缀，避免引用到被隐藏的那张图
    svg.innerHTML = (h + top).replace(/id="(\w+)"/g, 'id="b-$1"').replace(/url\(#(\w+)\)/g, "url(#b-$1)");
    svg.classList.add("intro");
  }
  $("#bMap").addEventListener("click", (e) => {
    const g = e.target.closest(".b-goer"); if (!g) return;
    const card = $(`.goer[data-g="${g.dataset.g}"]`); if (!card) return;
    card.scrollIntoView({ behavior: calm ? "auto" : "smooth", block: "center" });
    card.classList.remove("flash"); void card.offsetWidth; card.classList.add("flash");
  });

  // ---------- 临时群聊 ----------
  const loadGroups = () => { try { return JSON.parse(localStorage.getItem("jd_groups") || "[]"); } catch (e) { return []; } };
  const saveGroup = (g) => { const all = loadGroups().filter((x) => x.id !== g.id); all.unshift(g); localStorage.setItem("jd_groups", JSON.stringify(all.slice(0, 6))); };
  const pub = (g) => ({ name: g.name, av: g.av, area: g.area, lng: A.fuzz(g).lng, lat: A.fuzz(g).lat, tags: g.tags || [], bot: !g.me, me: !!g.me });
  function newGroup(people, name, hubId) {
    const d = S.dest, fixed = hubId && hubOf(hubId);
    const plan = fixed ? A.meetPlan(people, d, [fixed], S.mode, 99) : A.meetPlan(people, d, D.STATIONS, S.mode); // 加入已有的局：沿用它的集合点
    const hub = plan.hub;
    return { id: "g" + Date.now().toString(36), name, dest: d.id, hub: hub ? hub.id : "", time: S.time, mode: S.mode, created: Date.now(),
      members: people.map(pub), extra: plan.extra, leave: plan.leave, together: plan.together, msgs: [] };
  }
  $("#bCreate").addEventListener("click", () => {
    const pk = pickedGoers(); if (!pk.length) return;
    const g = newGroup([me(), ...pk], `${S.dest.name} ${S.time} 搭子群`);
    sys(g, `你创建了临时群「${g.name}」，邀请了 ${pk.map((x) => x.name).join("、")}`);
    sys(g, "🛡 群聊只在这次出行有效，活动结束 24 小时后自动解散。首次见面请在地铁站等公共场所汇合，不要透露精确住址。");
    saveGroup(g); openChat(g); greet(g);
  });
  function joinGroup(gr) {
    const g = newGroup([...gr.members, me()], gr.name, gr.plan.hub.id);
    g.time = gr.time;
    sys(g, `你加入了「${g.name}」`);
    sys(g, "🛡 群聊只在这次出行有效，活动结束 24 小时后自动解散。首次见面请在地铁站等公共场所汇合。");
    g.msgs.push({ who: 0, text: `欢迎欢迎！我们${g.time}在${hubOf(g.hub).name}集合～`, t: Date.now() });
    saveGroup(g); openChat(g); renderGroups();
    botSay(g, 1, "新朋友好呀👋", 1600);
  }
  const sys = (g, text) => g.msgs.push({ sys: 1, text, t: Date.now() });
  const meetTime = (g) => A.fmtMin(A.toMin(g.time) - (g.hub ? g.together : 0) - 5);
  const place2 = (g) => (g.hub ? hubOf(g.hub).name : destOf(g.dest).name + "门口");

  function openChat(g) {
    if (!g) return;
    S.chat = g;
    const d = destOf(g.dest), hub = hubOf(g.hub), at = hub || d;
    $("#chatAv").innerHTML = g.members.slice(0, 4).map((m) => `<img src="${avatar(m.av)}" alt="">`).join("");
    $("#chatName").textContent = g.name;
    $("#chatSub").textContent = `${g.members.length} 人 · 临时群 · 活动结束 24 小时后自动解散`;
    const nav = `https://uri.amap.com/marker?position=${at.lng},${at.lat}&name=${encodeURIComponent(place2(g))}&src=judian&coordinate=gaode&callnative=1`;
    $("#chatTrip").innerHTML = `<img src="${d.img}" alt="">
      <div class="trip-main"><b>${meetTime(g)} 在 ${esc(place2(g))} 集合</b><span>${hub ? `一起${MODE_NAME[g.mode] === "骑行" ? "骑" : "坐车"}去${esc(d.name)}，约 ${g.together} 分钟，${g.time} 到` : `${g.time} 到`}</span>
        <div class="trip-ms">${g.members.map((m, i) => `<span><img src="${avatar(m.av)}" alt="">${esc(m.me ? "我" : m.name)} · ${esc(m.area)}${g.leave && g.leave[i] != null ? ` · ${g.leave[i]} 分钟到` : ""}</span>`).join("")}</div></div>
      <div class="trip-act"><a class="btn primary sm" id="chatNav" href="${nav}" target="_blank" rel="noopener"><svg class="i"><use href="#i-nav"/></svg>高德导航到集合点</a>
        <button class="btn ghost sm" id="chatInvite"><svg class="i"><use href="#i-link"/></svg>邀请链接</button>
        <button class="btn ghost sm" id="chatNotice"><svg class="i"><use href="#i-copy"/></svg>复制群公告</button></div>`;
    $("#chatNav").addEventListener("click", () => AM.simulate("uri", { position: `${at.lng},${at.lat}`, name: place2(g) }, 1));
    $("#chatInvite").addEventListener("click", () => copy(inviteLink(g), "邀请链接已复制，发给朋友就能加入"));
    $("#chatNotice").addEventListener("click", () => copy(notice(g), "群公告已复制，可以贴到微信群"));
    renderMsgs(true);
    document.querySelector("#chatModal").classList.add("on"); document.body.style.overflow = "hidden";
    setTimeout(() => $("#chatInput").focus({ preventScroll: true }), 300);
  }
  function renderMsgs(jump) {
    const g = S.chat, box = $("#chatMsgs");
    box.innerHTML = g.msgs.map((m, i) => {
      if (m.sys) return `<div class="cm sys">${esc(m.text)}</div>`;
      const who = g.members[m.who] || g.members[0], mine = who.me;
      let body = `<p>${esc(m.text)}</p>`;
      if (m.poll) body = `<div class="poll"><b>🗳 ${esc(m.text)}</b>${m.poll.map((o, k) => { const n = o.v.length, tot = g.members.length; return `<button data-vote="${i}:${k}" class="${o.v.includes(myIdx(g)) ? "on" : ""}"><span style="width:${(n / tot) * 100}%"></span><em>${o.t}</em><i>${n} 票</i></button>`; }).join("")}</div>`;
      if (m.meal) body = `<p>${esc(m.text)}</p><button class="btn soft sm" data-meal="1"><svg class="i"><use href="#i-target"/></svg>用聚点选个大家都方便的餐厅</button>`;
      return `<div class="cm${mine ? " me" : ""}"><img src="${avatar(who.av)}" alt=""><div><span class="who">${esc(mine ? "我" : who.name)}</span>${body}</div></div>`;
    }).join("") + (S.typing != null ? `<div class="cm"><img src="${avatar(g.members[S.typing].av)}" alt=""><div><span class="who">${esc(g.members[S.typing].name)}</span><p class="typing"><i></i><i></i><i></i></p></div></div>` : "");
    box.scrollTo({ top: box.scrollHeight, behavior: jump || calm ? "auto" : "smooth" });
  }
  const myIdx = (g) => g.members.findIndex((m) => m.me);
  const bots = (g) => g.members.map((m, i) => i).filter((i) => !g.members[i].me);
  function say(text, extra = {}) { const g = S.chat; g.msgs.push({ who: myIdx(g), text, t: Date.now(), ...extra }); saveGroup(g); renderMsgs(); }
  function botSay(g, who, text, delay = 1200, extra = {}) {
    setTimeout(() => { if (S.chat !== g) return; S.typing = who; renderMsgs(); }, delay * 0.4);
    setTimeout(() => { S.typing = null; g.msgs.push({ who, text, t: Date.now(), ...extra }); saveGroup(g); if (S.chat === g) renderMsgs(); }, delay);
  }
  const REPLY = ["好呀～", "收到！{place}见", "我可能早到几分钟，到了在群里说一声", "+1 👍", "第一次和搭子出来，有点小紧张哈哈", "我带了点零食🍫 大家可以分着吃", "到了开个位置共享吧，好找人", "穿什么颜色衣服说一下，方便认人", "我{time}左右出门，差不多"];
  const fill = (s, g) => s.replace("{place}", place2(g)).replace("{time}", A.fmtMin(A.toMin(meetTime(g)) - 30));
  function greet(g) {
    bots(g).forEach((b, k) => botSay(g, b, fill(["大家好！我是" + g.members[b].name + "，" + (g.members[b].tags[0] || "") + "，多多关照～", "哈喽👋 {place}集合没问题", "终于有人一起了！"][k % 3], g), 1400 + k * 1500));
  }
  function botReply(g, n = 1) {
    const bs = bots(g).sort(() => Math.random() - 0.5).slice(0, n);
    bs.forEach((b, k) => botSay(g, b, fill(REPLY[Math.floor(Math.random() * REPLY.length)], g), 1300 + k * 1400));
  }

  $("#chatForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const v = $("#chatInput").value.trim(); if (!v || !S.chat) return;
    $("#chatInput").value = ""; say(v); botReply(S.chat, 1);
  });
  $("#chatQuick").addEventListener("click", (e) => {
    const b = e.target.closest("[data-q]"); if (!b || !S.chat) return;
    const g = S.chat, d = destOf(g.dest), meM = g.members[myIdx(g)];
    const q = b.dataset.q;
    if (q === "hi") { say(`大家好，我是${meM.area}这边的，${S.tags.slice(0, 2).join("、") || "随和"}，第一次一起出来请多关照～`); botReply(g, 2); }
    if (q === "loc") { say(`📍 我在${meM.area}附近（位置已模糊到约 1 公里），到${place2(g)}大概 ${g.leave ? g.leave[myIdx(g)] : "?"} 分钟`); botReply(g, 1); }
    if (q === "poll") {
      const t0 = A.toMin(meetTime(g)), opts = [-15, 0, 15].map((k) => ({ t: A.fmtMin(t0 + k), v: [] }));
      say("几点在" + place2(g) + "集合？", { poll: opts });
      const i = g.msgs.length - 1;
      bots(g).forEach((bi, k) => setTimeout(() => { const m = g.msgs[i]; if (!m) return; m.poll[k % 3 === 2 ? 0 : 1].v.push(bi); saveGroup(g); if (S.chat === g) renderMsgs(); }, 1200 + k * 900));
    }
    if (q === "ride") {
      const from = hubOf(g.hub) || meM, k = A.km(from, d) * 1.4, n = g.members.length, cars = Math.ceil(n / 4);
      const fare = Math.round(10 + 2.6 * k), per = Math.round((fare * cars) / n), save = ((n - cars) * k * A.CO2.drive).toFixed(1);
      say(`🚕 从${hubOf(g.hub) ? hubOf(g.hub).name : "各自出发地"}打车到${d.name}约 ${k.toFixed(1)} 公里，一辆车约 ¥${fare}。我们 ${n} 个人拼 ${cars} 辆车，每人约 ¥${per}，比各自打车少排放约 ${save} kg 二氧化碳`);
      botReply(g, 1);
    }
    if (q === "meal") { say(`结束后一起吃个饭？大家从${d.name}回去方向不同，用聚点找个对每个人都顺路的地方`, { meal: 1 }); botSay(g, bots(g)[0], "好啊！正好认识一下", 1500); }
    if (q === "safe") copy(`【聚点行程】我和 ${g.members.length - 1} 位搭子 ${meetTime(g)} 在${place2(g)}集合，一起去${d.name}，预计 ${g.time} 到。群名：${g.name}。`, "行程已复制，可以发给家人或朋友");
  });
  $("#chatMsgs").addEventListener("click", (e) => {
    const v = e.target.closest("[data-vote]"), meal = e.target.closest("[data-meal]"), g = S.chat;
    if (v) {
      const [i, k] = v.dataset.vote.split(":").map(Number), me = myIdx(g);
      g.msgs[i].poll.forEach((o) => (o.v = o.v.filter((x) => x !== me))); g.msgs[i].poll[k].v.push(me);
      saveGroup(g); renderMsgs();
    }
    if (meal && window.JD_APP) {
      // 把群成员（模糊后的出发地）带到「聚会选点」，回程从哪出发 = 各自出发地
      window.JD_APP.planMeal(g.members.map((m) => ({ name: m.me ? "我" : m.name, area: m.area, lng: m.lng, lat: m.lat })), "火锅");
      document.querySelector("#chatModal").classList.remove("on"); document.body.style.overflow = "";
      setMode("meet"); toast("已把群里的人带到聚会选点，点「找到最公平的聚点」就行", "users");
    }
  });

  // ---------- 邀请链接 / 群公告 ----------
  const b64 = (s) => btoa(unescape(encodeURIComponent(s))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const unb64 = (s) => decodeURIComponent(escape(atob(s.replace(/-/g, "+").replace(/_/g, "/"))));
  const inviteLink = (g) => `${location.origin}${location.pathname}#g=${b64(JSON.stringify({ d: g.dest, h: g.hub, t: g.time, n: "朋友", k: g.name }))}`;
  const notice = (g) => `【${g.name}】\n⏰ ${meetTime(g)} 在 ${place2(g)} 集合\n📍 目的地：${destOf(g.dest).name}（${g.time} 到）\n👥 ${g.members.map((m) => (m.me ? "我" : m.name)).join("、")}\n🛡 首次见面在公共场所汇合，有事群里说\n加入：${inviteLink(g)}`;
  function copy(text, ok) {
    const done = () => toast(ok, "copy");
    if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(text).then(done, fallback); else fallback();
    function fallback() { const t = document.createElement("textarea"); t.value = text; document.body.appendChild(t); t.select(); try { document.execCommand("copy"); } catch (e) {} t.remove(); done(); }
  }
  function tryInvite() {
    const m = location.hash.match(/^#g=([\w-]+)$/); if (!m) return false;
    try {
      const o = A.sanitizeGroup(JSON.parse(unb64(m[1])), D), hub = hubOf(o.h);
      history.replaceState(null, "", location.pathname);
      S.dest = destOf(o.d); S.time = o.t; setMode("buddy", true); syncForm();
      const host = { name: o.n, av: 2, area: hub ? hub.name.replace(/站$/, "") : S.dest.name, lng: (hub || S.dest).lng, lat: (hub || S.dest).lat, tags: [S.dest.tag] };
      const g = newGroup([host, me()], o.k, o.h); g.time = o.t;
      sys(g, `你通过邀请链接加入了「${g.name}」`);
      sys(g, "🛡 群聊只在这次出行有效，活动结束 24 小时后自动解散。首次见面请在公共场所汇合。");
      saveGroup(g); renderGroups(); openChat(g); botSay(g, 0, `欢迎！${meetTime(g)} ${place2(g)}见～`, 1500);
      return true;
    } catch (e) { toast("邀请链接无效或已过期", "x"); return false; }
  }

  // ---------- 启动 ----------
  window.JD_SET_MODE = setMode;
  // 默认进入「城市探索」；从邀请链接进来的按链接
  if (!tryInvite()) { const m0 = location.hash.startsWith("#join=") ? "meet" : localStorage.getItem("jd_mode") || "explore"; setMode(["meet", "buddy", "explore"].includes(m0) ? m0 : "explore", true); }
  requestAnimationFrame(moveKnob);
})();
