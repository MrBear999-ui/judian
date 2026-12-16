// 手机形态（参考阅历）：底部输入栏「左：示例 · 中：按住说话 · 右：键盘」，再下面是切换功能的导航栏。
// 按住录音，上滑取消，松手转写并直接办理；接了百炼 Key 用 qwen3-asr-flash 转写，没接时用浏览器自带的语音识别。
(function () {
  const $ = (s) => document.querySelector(s), $$ = (s) => [...document.querySelectorAll(s)];
  const toast = (m, ic) => window.JD_UI && window.JD_UI.toast(m, ic);
  const mq = matchMedia("(max-width:980px)");
  const L = $("#dkL"), M = $("#dkM"), R = $("#dkR"), F = $("#dkForm"), IN = $("#dkInput"), V = $("#vRec");
  const mode = () => (!$("#exploreMain").hidden ? "explore" : !$("#buddyMain").hidden ? "buddy" : "meet");
  const cfg = () => JSON.parse(localStorage.getItem("jd_cfg") || "{}");
  const dashKey = () => { const c = cfg(); return c.llmKey && /dashscope/.test(c.llmBase || "dashscope") ? c.llmKey : ""; };
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;

  const TXT = {
    explore: ["按住说想怎么玩", "说完松手，AI 马上排两队路线", "比如：5个人周六下午在南头古城玩，小王不吃辣"],
    meet: ["按住说聚会需求", "说完松手，马上找最公平的地方", "比如：周六晚上7点，5个人吃火锅，人均100"],
    buddy: ["按住说想去哪", "说完松手，帮你找顺路的人", "比如：周六早上6点去梧桐山"],
  };
  const SUB = { explore: "城市探索 · AI 分队打卡", meet: "聚会选点 · 每个人都不远", buddy: "找搭子 · 顺路一起出发" };

  // ---------- 导航栏：手机上把功能切换移到底部 ----------
  const tabs = $(".modetabs"), tabsHome = tabs.parentNode, tabsNext = tabs.nextSibling;
  function place() {
    if (mq.matches) { if (tabs.parentNode !== $("#mBottom")) $("#mBottom").appendChild(tabs); }
    else if (tabs.parentNode !== tabsHome) tabsHome.insertBefore(tabs, tabsNext);
    const xb = $("#xBar"), mc = $(".xmap-card");
    if (mq.matches) { if (xb.previousElementSibling !== mc) mc.after(xb); }
    else if (xb.parentNode !== $("#exploreMain")) $("#exploreMain").appendChild(xb);
  }
  mq.addEventListener("change", place); place();

  // ---------- 示例（左）与键盘（右） ----------
  let pi = 1;
  function example() {
    const m = mode();
    if (m === "buddy") { const d = $$("#dests .dest-t"); if (d.length) { d[pi++ % d.length].click(); $("#dests").scrollIntoView({ block: "nearest", behavior: "smooth" }); } return; }
    const b = $$(m === "explore" ? "#xPresets .preset" : "#presets .preset");
    if (b.length) { b[pi++ % b.length].click(); toast("换了一句示例，按住说话或点键盘改一改", "spark"); }
  }
  const curText = () => { const m = mode(); return m === "explore" ? $("#xNL").value : m === "meet" ? $("#nl").value : ""; };
  function typing(on, prefill) {
    F.hidden = !on; M.hidden = on; document.body.classList.toggle("dk-typing", on);
    if (on) { IN.value = prefill != null ? prefill : curText(); IN.placeholder = TXT[mode()][2]; IN.focus(); IN.setSelectionRange(IN.value.length, IN.value.length); }
    sync();
  }
  L.onclick = () => (F.hidden ? example() : typing(false));
  R.onclick = () => (F.hidden ? typing(true) : F.requestSubmit());
  F.onsubmit = (e) => { e.preventDefault(); const t = IN.value.trim(); if (!t) return toast("先说一句你们想怎么玩", "spark"); IN.blur(); typing(false); submit(t); };
  // 手机上点内容里的需求框，直接用底部键盘改
  ["#xNL", "#nl"].forEach((s) => $(s).addEventListener("pointerdown", (e) => { if (!mq.matches) return; e.preventDefault(); typing(true, $(s).value); }));

  // ---------- 办理：把一句话交给当前功能 ----------
  function submit(text) {
    const m = mode();
    if (m === "explore") {
      $("#xNL").value = text; $$("#xPresets .preset").forEach((x) => x.classList.remove("on"));
      window.JD_EXPLORE_UI && window.JD_EXPLORE_UI.go();
    } else if (m === "meet") {
      const nl = $("#nl"); nl.value = text; nl.dispatchEvent(new Event("input", { bubbles: true }));
      setTimeout(() => $("#solveBtn").click(), 350);
    } else {
      const D = window.JD_DATA, d = D && D.DESTS.find((x) => text.includes(x.name) || (x.short && text.includes(x.short)));
      if (d) $(`#dests .dest-t[data-d="${d.id}"]`).click();
      const tm = text.match(/(早上|上午|中午|下午|晚上)?\s*(\d{1,2})\s*[点:：时]\s*(半|\d{1,2})?/);
      if (tm) {
        let h = +tm[2]; const mi = tm[3] === "半" ? 30 : +(tm[3] || 0);
        if (/下午|晚上/.test(tm[1] || "") && h < 12) h += 12;
        const v = String(h).padStart(2, "0") + ":" + String(mi).padStart(2, "0"), t = $("#bTime"); t.value = v; t.dispatchEvent(new Event("change", { bubbles: true }));
      }
      toast(d || tm ? `已按「${text}」找顺路的人` : "没听出目的地，可以点上面的地点卡片", d || tm ? "check" : "pin");
    }
  }

  // ---------- 按住说话 ----------
  let pressing = false, y0 = 0, cancel = false, stream = null, rec = null, chunks = [], sr = null, srText = "", t0 = 0, raf = 0, ac = null, an = null, maxT = 0;
  const bars = Array.from({ length: 24 }, () => { const i = document.createElement("i"); $("#vWave").appendChild(i); return i; });
  function recUI(state, txt) {
    V.hidden = !state; V.className = "vrec " + (state || "");
    M.classList.toggle("rec", state === "on" || state === "cancel");
    if (txt != null) $("#vRecTxt").textContent = txt;
  }
  function loop() {
    const s = ((Date.now() - t0) / 1000) | 0;
    $("#vRecT").textContent = cancel ? "松开取消" : `${s}″ · 松手发送，上滑取消`;
    if (an) { const a = new Uint8Array(an.frequencyBinCount); an.getByteTimeDomainData(a); let p = 0; for (const v of a) p = Math.max(p, Math.abs(v - 128)); const lv = Math.min(1, p / 50);
      bars.forEach((b, i) => b.style.transform = `scaleY(${0.15 + lv * (0.5 + 0.5 * Math.abs(Math.sin(Date.now() / 140 + i)))})`); }
    raf = requestAnimationFrame(loop);
  }
  function stopAll() {
    cancelAnimationFrame(raf); clearTimeout(maxT);
    if (stream) stream.getTracks().forEach((t) => t.stop()); stream = null;
    if (ac) ac.close().catch(() => {}); ac = an = null;
  }
  async function begin() {
    if (!dashKey() && !SR) {
      toast("语音转写要先接入百炼 Key（左上菜单 → 接入高德与大模型），也可以点右边键盘打字", "spark"); return;
    }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { toast("这个浏览器不能录音，点右边键盘打字吧", "x"); return; }
    cancel = false; srText = ""; recUI("on", TXT[mode()][2]);
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); }
    catch (e) { recUI(null); toast("没拿到麦克风权限，可以点右边键盘打字", "x"); return; }
    if (!pressing) { stopAll(); recUI(null); toast("麦克风已打开，请重新按住说话", "check"); return; }
    try { ac = new (window.AudioContext || window.webkitAudioContext)(); an = ac.createAnalyser(); an.fftSize = 256; ac.createMediaStreamSource(stream).connect(an); } catch (e) { an = null; }
    if (dashKey()) { chunks = []; rec = new MediaRecorder(stream); rec.ondataavailable = (e) => e.data.size && chunks.push(e.data); rec.start(); }
    else {
      sr = new SR(); sr.lang = "zh-CN"; sr.interimResults = true; sr.continuous = true;
      sr.onresult = (ev) => { srText = Array.from(ev.results).map((r) => r[0].transcript).join(""); $("#vRecTxt").textContent = srText; };
      sr.onerror = () => {}; try { sr.start(); } catch (e) {}
    }
    t0 = Date.now(); loop(); maxT = setTimeout(() => { if (pressing) { pressing = false; end(); } }, 60000);
  }
  async function end() {
    if (!stream) return;
    const dur = Date.now() - t0, r = rec, s = sr; rec = sr = null;
    stopAll();
    if (cancel || dur < 600) {
      if (r && r.state !== "inactive") r.stop(); if (s) try { s.abort(); } catch (e) {}
      recUI(null); if (!cancel) toast("按住久一点再说", "spark"); return;
    }
    recUI("busy", "正在听写…"); $("#vRecT").textContent = "转写中";
    let text = "";
    try {
      if (r) {
        const blob = await new Promise((ok) => { r.onstop = () => ok(new Blob(chunks, { type: r.mimeType || "audio/webm" })); r.stop(); });
        text = await asr(blob);
      } else if (s) {
        await new Promise((ok) => { s.onend = ok; try { s.stop(); } catch (e) { ok(); } setTimeout(ok, 2500); });
        text = srText;
      }
    } catch (e) { recUI(null); toast("转写没成功：" + String(e.message || e).slice(0, 40) + "，可以点键盘打字", "x"); return; }
    text = (text || "").replace(/^[\s，。]+|[\s。]+$/g, "");
    if (!text) { recUI(null); toast("没听清，再说一次或点键盘打字", "spark"); return; }
    recUI("done", "「" + text + "」"); $("#vRecT").textContent = "听到了";
    setTimeout(() => recUI(null), 1400);
    submit(text);
  }
  async function asr(blob) {
    const c = cfg(), url = (c.llmBase || "https://dashscope.aliyuncs.com/compatible-mode/v1").replace(/\/$/, "") + "/chat/completions";
    const data = await new Promise((ok) => { const f = new FileReader(); f.onload = () => ok(f.result); f.readAsDataURL(blob); });
    const t = Date.now();
    const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + dashKey() },
      body: JSON.stringify({ model: "qwen3-asr-flash", messages: [{ role: "user", content: [{ type: "input_audio", input_audio: { data: data.replace(/;codecs=[^;,]+/, "") } }] }] }) });
    const j = await res.json().catch(() => ({}));
    if (window.JD_AMAP && window.JD_AMAP.record) try { window.JD_AMAP.record("llm", { model: "qwen3-asr-flash", 用途: "语音转写" }, res.ok ? "成功" : "失败", Date.now() - t, 1, true, { api: "百炼 qwen3-asr-flash" }); } catch (e) {}
    if (!res.ok) throw new Error((j.error && j.error.message) || "HTTP " + res.status);
    return ((j.choices && j.choices[0].message.content) || "").trim();
  }
  window.JD_VOICE = { submit, asr };
  M.addEventListener("pointerdown", (e) => {
    if (M.disabled || e.button > 0) return; e.preventDefault();
    pressing = true; y0 = e.clientY; M.setPointerCapture(e.pointerId); begin();
  });
  M.addEventListener("pointermove", (e) => { if (!pressing || !stream) return; const c = y0 - e.clientY > 60; if (c !== cancel) { cancel = c; recUI(c ? "cancel" : "on"); } });
  const up = () => { if (!pressing) return; pressing = false; end(); };
  M.addEventListener("pointerup", up); M.addEventListener("pointercancel", () => { cancel = true; up(); });
  M.addEventListener("contextmenu", (e) => e.preventDefault());
  document.addEventListener("visibilitychange", () => { if (document.hidden && pressing) { cancel = true; up(); } });

  // ---------- 状态同步 ----------
  const set = (el, k, v) => { if (el[k] !== v) el[k] = v; };
  let q = 0;
  function sync() {
    q = 0;
    const m = mode(), busy = m === "explore" && $("#xGo").disabled;
    set($("#dkT"), "textContent", busy ? "AI 正在规划…" : TXT[m][0]);
    set($("#dkS"), "textContent", busy ? "这一步要几十秒，请稍等" : TXT[m][1]);
    set(M, "disabled", busy);
    const ic = (b, h) => { const u = b.querySelector("use"); if (u.getAttribute("href") !== h) u.setAttribute("href", h); };
    if (F.hidden) { ic(L, m === "buddy" ? "#i-target" : "#i-dice"); L.title = m === "buddy" ? "换个目的地" : "换一句示例"; ic(R, "#i-kbd"); R.title = "打字输入"; }
    else { ic(L, "#i-mic"); L.title = "改回说话"; ic(R, "#i-up"); R.title = "发送"; }
    L.setAttribute("aria-label", L.title); R.setAttribute("aria-label", R.title);
    const p = $(".topbar .brand p"); if (p && mq.matches) set(p, "textContent", SUB[m]); else if (p) set(p, "textContent", "把聚会变成一场城市探索");
    $$(".dw-seg [data-go]").forEach((b) => b.classList.toggle("on", !!($(b.dataset.go) && $(b.dataset.go).classList.contains("on"))));
    const mo = $("#dwMotion"); if (mo) set(mo, "textContent", document.documentElement.classList.contains("calm") ? "已关闭，点一下打开" : "已开启，点一下关闭");
  }
  const later = () => { if (!q) q = requestAnimationFrame(sync); };
  new MutationObserver((ms) => { if (ms.some((r) => !$("#mBottom").contains(r.target) && !$(".topbar").contains(r.target))) later(); })
    .observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["hidden", "disabled", "class"] });
  $$(".modetabs button").forEach((b) => b.addEventListener("click", () => { if (!F.hidden) typing(false); setTimeout(sync, 0); }));

  // ---------- 左上角菜单 ----------
  const menu = $("#menuModal");
  $("#menuBtn").onclick = () => { sync(); menu.classList.add("on"); document.body.style.overflow = "hidden"; };
  menu.querySelectorAll("[data-go]").forEach((b) => b.addEventListener("click", () => {
    menu.classList.remove("on"); document.body.style.overflow = "";
    const t = $(b.dataset.go); if (t) setTimeout(() => t.click(), 180);
  }));
  menu.querySelector(".dw-full").hidden = !document.documentElement.classList.contains("framed");
  sync();
})();
