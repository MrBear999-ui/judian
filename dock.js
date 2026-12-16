// 手机形态的固定底栏（参考阅历）：左小按钮 · 中间主操作 · 右小按钮；中间按钮代理当前模式原来的主按钮
(function () {
  const $ = (s) => document.querySelector(s);
  const T = (s) => ($(s) ? $(s).textContent.trim() : "");
  const L = $("#dkL"), M = $("#dkM"), R = $("#dkR");
  const mode = () => (!$("#exploreMain").hidden ? "explore" : !$("#buddyMain").hidden ? "buddy" : "meet");
  const focusIn = (sel) => { const el = $(sel); if (!el) return; el.scrollIntoView({ block: "center", behavior: "smooth" }); setTimeout(() => el.focus({ preventScroll: true }), 350); };
  let pi = 0;
  const SIDE = {
    explore: [["#i-dice", "换个玩法", () => { const b = document.querySelectorAll("#xPresets button"); if (b.length) { b[pi++ % b.length].click(); focusIn("#xNL"); } }],
              ["#i-kbd", "打字说需求", () => focusIn("#xNL")]],
    meet: [["#i-plus", "添加成员", () => { $("#addMember").click(); $("#members").scrollIntoView({ block: "center", behavior: "smooth" }); }],
           ["#i-kbd", "打字说需求", () => focusIn("#nl")]],
    buddy: [["#i-target", "换目的地", () => $("#dests").scrollIntoView({ block: "center", behavior: "smooth" })],
            ["#i-pin", "改出发地", () => focusIn("#bFrom")]],
  };
  function main(m) {
    if (m === "explore") {
      const bar = $("#xBar");
      if (bar && !bar.hidden) {
        const go = $("#xQuestGo"), sub = T("#xBar .bbar-t span");
        return go.hidden ? { btn: null, t: T("#xBarT"), s: sub } : { btn: go, t: T("#xQuestGoT"), s: T("#xBarT") + (sub ? " · " + sub : "") };
      }
      return { btn: $("#xGo"), t: T("#xGoT"), s: "一句话 → AI 调高德 → 两队打卡路线" };
    }
    if (m === "meet") return { btn: $("#solveBtn"), t: T("#ctaTitle"), s: T("#ctaSub") };
    const b = $("#bCreate");
    return { btn: b, t: b.disabled ? T("#bBarT") : "建临时群聊", s: b.disabled ? T("#bBarS") : T("#bBarT") };
  }
  const set = (el, k, v) => { if (el[k] !== v) el[k] = v; };
  let cur = null, raf = 0;
  function sync() {
    raf = 0;
    const m = mode(), x = main(m);
    cur = x.btn;
    set($("#dkT"), "textContent", x.t || "");
    set($("#dkS"), "textContent", x.s || "");
    set(M, "disabled", !x.btn || x.btn.disabled);
    M.classList.toggle("busy", !!(x.btn && x.btn.classList.contains("loading")));
    const sd = SIDE[m];
    [L, R].forEach((b, i) => { const [ic, lb] = sd[i]; const u = b.querySelector("use"); if (u.getAttribute("href") !== ic) u.setAttribute("href", ic); set(b, "title", lb); b.setAttribute("aria-label", lb); });
    document.querySelectorAll(".dw-seg [data-go]").forEach((b) => b.classList.toggle("on", !!($(b.dataset.go) && $(b.dataset.go).classList.contains("on"))));
    const mo = $("#dwMotion"); if (mo) set(mo, "textContent", document.documentElement.classList.contains("calm") ? "已关闭，点一下打开" : "已开启，点一下关闭");
  }
  const later = () => { if (!raf) raf = requestAnimationFrame(sync); };
  new MutationObserver((ms) => { if (ms.some((r) => !$("#dock").contains(r.target))) later(); })
    .observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ["hidden", "disabled", "class"] });
  M.onclick = () => cur && !cur.disabled && cur.click();
  L.onclick = () => SIDE[mode()][0][2]();
  R.onclick = () => SIDE[mode()][1][2]();
  // 右上角 +：回到顶部，开一个新的局
  $("#newBtn").onclick = () => {
    const m = mode();
    window.scrollTo({ top: 0, behavior: "smooth" });
    if (m !== "buddy") setTimeout(() => { const t = $(m === "explore" ? "#xNL" : "#nl"); t.focus(); t.select(); }, 400);
  };
  // 左上角菜单
  const menu = $("#menuModal");
  $("#menuBtn").onclick = () => { sync(); menu.classList.add("on"); document.body.style.overflow = "hidden"; };
  menu.querySelectorAll("[data-go]").forEach((b) => b.addEventListener("click", () => {
    menu.classList.remove("on"); document.body.style.overflow = "";
    const t = $(b.dataset.go); if (t) setTimeout(() => t.click(), 180);
  }));
  if (document.documentElement.classList.contains("framed")) menu.querySelector(".dw-full").hidden = false; else menu.querySelector(".dw-full").hidden = true;
  sync();
})();
