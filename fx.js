/* 聚点 · 动效层（只负责“好看”，不改业务状态；顶栏“动效”开关关掉时整体不运行） */
(function () {
  const reduce = document.documentElement.classList.contains("calm");
  const fine = matchMedia("(pointer: fine)").matches; // 有鼠标时才做跟随类效果
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const mb = $("#motionBtn");
  if (mb) {
    mb.classList.toggle("off", reduce); mb.title = reduce ? "动效已关闭，点击开启" : "动效已开启，点击关闭";
    mb.addEventListener("click", () => { localStorage.setItem("jd_motion", reduce ? "full" : "calm"); location.reload(); });
  }
  if (reduce) return;

  // 1. 背景里缓慢漂浮的生图小物件
  const bg = $(".bg");
  if (bg) {
    const items = ["cat_huoguo", "cat_kafei", "cat_yundong", "cat_riliao", "cat_zhuoyou", "logo"];
    const spots = [[6, 72], [88, 18], [93, 78], [3, 28], [48, 92], [70, 6]];
    items.forEach((n, i) => {
      const im = document.createElement("img");
      im.src = `assets/${n}.webp`; im.alt = ""; im.className = "drift";
      im.style.cssText = `left:${spots[i][0]}%;top:${spots[i][1]}%;animation-delay:${-i * 3.7}s;animation-duration:${18 + i * 3}s;width:${n === "logo" ? 46 : 54 + (i % 3) * 10}px`;
      bg.appendChild(im);
    });
  }

  // 2. 首页标题逐字浮现
  const h = $(".hero h2");
  if (h) {
    let k = 0;
    const split = (node) => [...node.childNodes].forEach((c) => {
      if (c.nodeType === 3) {
        const f = document.createDocumentFragment();
        [...c.textContent].forEach((ch) => { const s = document.createElement("span"); s.className = "ch"; s.textContent = ch; s.style.animationDelay = `${0.15 + k++ * 0.035}s`; f.appendChild(s); });
        c.replaceWith(f);
      } else split(c);
    });
    split(h);
  }

  // 3. 首页插画：跟随鼠标的视差 + 周围环绕的品类图标
  const hero = $(".hero"), img = $(".hero-img");
  if (hero && img) {
    const wrap = document.createElement("div"); wrap.className = "hero-art";
    img.replaceWith(wrap); wrap.appendChild(img);
    ["cat_kafei", "cat_huoguo", "cat_yundong", "cat_shaokao"].forEach((n, i) => {
      const o = document.createElement("img"); o.src = `assets/${n}.webp`; o.alt = ""; o.className = "orb o" + i; wrap.appendChild(o);
    });
    if (fine) {
      hero.addEventListener("pointermove", (e) => {
        const r = hero.getBoundingClientRect(), x = (e.clientX - r.left) / r.width - 0.5, y = (e.clientY - r.top) / r.height - 0.5;
        wrap.style.setProperty("--rx", `${(-y * 10).toFixed(2)}deg`); wrap.style.setProperty("--ry", `${(x * 14).toFixed(2)}deg`);
        wrap.style.setProperty("--tx", `${(x * 14).toFixed(1)}px`); wrap.style.setProperty("--ty", `${(y * 10).toFixed(1)}px`);
      });
      hero.addEventListener("pointerleave", () => ["--rx", "--ry", "--tx", "--ty"].forEach((v) => wrap.style.setProperty(v, "0")));
    }
  }

  // 4. 卡片 3D 倾斜 + 跟随光斑（结果卡、功能卡、指标卡、首页数字）
  if (fine) {
    const SEL = ".res, .feat, .kpi, .hero-stats > div, .bm-sum > div";
    let cur = null;
    document.addEventListener("pointermove", (e) => {
      const el = e.target.closest(SEL);
      if (cur && cur !== el) { cur.style.removeProperty("--tilt"); cur.classList.remove("lit"); }
      cur = el; if (!el) return;
      const r = el.getBoundingClientRect(), x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
      const amt = el.classList.contains("res") ? 5 : 8;
      el.style.setProperty("--mx", `${(x * 100).toFixed(1)}%`); el.style.setProperty("--my", `${(y * 100).toFixed(1)}%`);
      el.style.setProperty("--tilt", `perspective(900px) rotateX(${((0.5 - y) * amt).toFixed(2)}deg) rotateY(${((x - 0.5) * amt).toFixed(2)}deg)`);
      el.classList.add("lit");
    }, { passive: true });
  }

  // 5. 主按钮：磁吸 + 光泽扫过
  const cta = $("#solveBtn");
  if (cta && fine) {
    cta.addEventListener("pointermove", (e) => {
      const r = cta.getBoundingClientRect();
      cta.style.setProperty("--magx", `${((e.clientX - r.left - r.width / 2) * 0.06).toFixed(1)}px`);
      cta.style.setProperty("--magy", `${((e.clientY - r.top - r.height / 2) * 0.18).toFixed(1)}px`);
    });
    cta.addEventListener("pointerleave", () => { cta.style.setProperty("--magx", "0px"); cta.style.setProperty("--magy", "0px"); });
  }

  // 6. 滚动进入视野时浮现
  const io = new IntersectionObserver((es) => es.forEach((en) => { if (en.isIntersecting) { const t = en.target; t.classList.add("in"); io.unobserve(t); setTimeout(() => t.classList.remove("sr", "in"), 1000); } }), { threshold: 0.15 });
  const watch = () => $$(".feat, .kpi, .actionbar, .hero-stats > div").forEach((el) => { if (!el.classList.contains("sr")) { el.classList.add("sr"); io.observe(el); } });
  watch();

  // 7. 计算中：雷达外圈环绕的成员头像
  const radar = $(".radar");
  if (radar) [1, 2, 3, 4].forEach((n, i) => { const o = document.createElement("img"); o.src = `assets/av${n}.webp`; o.alt = ""; o.className = "orbit"; o.style.animationDelay = `${-i * 0.75}s`; radar.appendChild(o); });

  // 8. 出结果时：彩纸 + 生图小物件喷发，结果卡依次翻入
  const cv = document.createElement("canvas"); cv.className = "confetti"; document.body.appendChild(cv);
  const ctx = cv.getContext("2d"), dpr = Math.min(2, devicePixelRatio || 1);
  const icons = ["cat_huoguo", "cat_kafei", "cat_riliao", "cat_shaokao", "logo"].map((n) => { const i = new Image(); i.src = `assets/${n}.webp`; return i; });
  let parts = [], raf = 0;
  function burst(x, y) {
    cv.width = innerWidth * dpr; cv.height = innerHeight * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const cols = ["#2563ff", "#06b6d4", "#ff7a45", "#10b981", "#a855f7", "#facc15"];
    for (let i = 0; i < 90; i++) {
      const a = -Math.PI / 2 + (Math.random() - 0.5) * 2.2, v = 6 + Math.random() * 9;
      parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, g: 0.28, r: Math.random() * 6.28, vr: (Math.random() - 0.5) * 0.3, w: 6 + Math.random() * 6, h: 3 + Math.random() * 4, c: cols[i % cols.length], life: 0, img: i < 8 ? icons[i % icons.length] : null });
    }
    if (!raf) raf = requestAnimationFrame(tick);
  }
  function tick() {
    ctx.clearRect(0, 0, innerWidth, innerHeight);
    parts = parts.filter((p) => p.life < 140 && p.y < innerHeight + 60);
    parts.forEach((p) => {
      p.life++; p.vy += p.g; p.vx *= 0.985; p.x += p.vx; p.y += p.vy; p.r += p.vr;
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.r); ctx.globalAlpha = Math.max(0, 1 - p.life / 140);
      if (p.img && p.img.complete && p.img.naturalWidth) ctx.drawImage(p.img, -16, -16, 32, 32);
      else { ctx.fillStyle = p.c; ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h); }
      ctx.restore();
    });
    raf = parts.length ? requestAnimationFrame(tick) : 0;
    if (!raf) ctx.clearRect(0, 0, innerWidth, innerHeight);
  }
  const rc = $("#resultCard");
  if (rc) new MutationObserver(() => {
    if (rc.hidden) return;
    rc.classList.remove("enter"); void rc.offsetWidth; rc.classList.add("enter");
    setTimeout(() => { const b = $(".res.sel .ring") || rc; const r = b.getBoundingClientRect(); burst(r.left + r.width / 2, Math.min(innerHeight - 40, Math.max(80, r.top + r.height / 2))); }, 700);
    setTimeout(watch, 50);
  }).observe(rc, { attributes: true, attributeFilter: ["hidden"] });

  // 9. 场景按钮点击时图标弹一下
  document.addEventListener("click", (e) => {
    const p = e.target.closest(".preset"); if (!p) return;
    p.classList.remove("pop"); void p.offsetWidth; p.classList.add("pop");
  });
})();
