/* 聚点 · 高德能力接入模块
 * 用到的高德能力（JS API 2.0 插件），以及它们在高德 Web 服务 / 高德 MCP Server 里的对应接口：
 *   地理编码   AMap.Geocoder.getLocation      ↔ /v3/geocode/geo            ↔ MCP maps_geo
 *   周边搜索   AMap.PlaceSearch.searchNearBy  ↔ /v5/place/around           ↔ MCP maps_around_search
 *   公交规划   AMap.Transfer.search           ↔ /v5/direction/transit/integrated ↔ MCP maps_direction_transit_integrated
 *   驾车规划   AMap.Driving.search            ↔ /v5/direction/driving      ↔ MCP maps_direction_driving
 *   骑行规划   AMap.Riding.search             ↔ /v5/direction/bicycling    ↔ MCP maps_direction_bicycling
 *   唤起导航   uri.amap.com/marker（URI API）
 * 每次调用都记进 JD_AMAP.log（接口、参数、状态、耗时、返回条数），页面「实验室 → 调用日志」可查看、导出 JSON。
 */
(function () {
  const log = [];
  const MAP = {
    text: { api: "AMap.PlaceSearch.search", rest: "/v5/place/text", mcp: "maps_text_search" },
    geocode: { api: "AMap.Geocoder.getLocation", rest: "/v3/geocode/geo", mcp: "maps_geo" },
    around: { api: "AMap.PlaceSearch.searchNearBy", rest: "/v5/place/around", mcp: "maps_around_search" },
    transit: { api: "AMap.Transfer.search", rest: "/v5/direction/transit/integrated", mcp: "maps_direction_transit_integrated" },
    drive: { api: "AMap.Driving.search", rest: "/v5/direction/driving", mcp: "maps_direction_driving" },
    bike: { api: "AMap.Riding.search", rest: "/v5/direction/bicycling", mcp: "maps_direction_bicycling" },
    uri: { api: "URI API marker", rest: "uri.amap.com/marker", mcp: "—" },
    weather: { api: "REST 天气查询", rest: "/v3/weather/weatherInfo", mcp: "maps_weather" },
    llm: { api: "大模型", rest: "OpenAI 兼容 /chat/completions", mcp: "—（AI 链路）" }
  };
  const listeners = [];
  function record(kind, params, status, ms, n, live, extra) {
    const e = { t: new Date().toLocaleTimeString("zh-CN", { hour12: false }), kind, ...MAP[kind], ...(extra || {}), params, status, ms: Math.round(ms), n, live };
    log.push(e); if (log.length > 500) log.shift();
    listeners.forEach((f) => f(e));
    return e;
  }
  // 包一层：计时、记状态
  function call(kind, params, run) {
    const t0 = performance.now();
    return run().then((r) => { record(kind, params, r.ok ? "成功" : "无结果", performance.now() - t0, r.n || 0, true); return r.value; })
      .catch((e) => { record(kind, params, "失败：" + (e.message || e), performance.now() - t0, 0, true); return null; });
  }

  let ready = null, cfg = {};
  function load(c) {
    cfg = c || cfg;
    if (ready) return ready;
    if (!cfg.key) return Promise.reject(new Error("请先填写高德 Key"));
    window._AMapSecurityConfig = { securityJsCode: cfg.sec || "" };
    ready = new Promise((res, rej) => {
      const s = document.createElement("script");
      s.src = `https://webapi.amap.com/maps?v=2.0&key=${encodeURIComponent(cfg.key)}&plugin=AMap.Geocoder,AMap.PlaceSearch,AMap.Transfer,AMap.Driving,AMap.Riding`;
      s.onload = () => (window.AMap ? res(window.AMap) : rej(new Error("高德 JS API 加载失败")));
      // 加载失败时高德会返回 JSON 说明原因，读出来给用户一个能照着改的提示
      s.onerror = () => {
        ready = null;
        const tips = { INVALID_USER_DOMAIN: `这个 Key 设置了域名白名单，请在高德控制台把「${location.hostname}」加进白名单`, INVALID_USER_KEY: "Key 不对，请确认是「Web端(JS API)」类型的 Key", USERKEY_PLAT_NOMATCH: "Key 类型不对：这里需要「Web端(JS API)」Key，不是 Web 服务 Key", INVALID_USER_SCODE: "安全密钥不对，请检查 securityJsCode", DAILY_QUERY_OVER_LIMIT: "今日调用量已用完" };
        fetch(s.src).then((r) => r.json()).then((j) => rej(new Error(`高德返回 ${j.info}：${tips[j.info] || "请检查 Key 和安全密钥"}`)))
          .catch(() => rej(new Error("高德 JS API 加载失败，请检查网络")));
      };
      document.head.appendChild(s);
    });
    return ready;
  }
  const reset = () => { ready = null; };
  const city = () => cfg.city || "深圳";

  const geocode = (addr) => call("geocode", { address: addr, city: city() }, () => new Promise((res) =>
    new AMap.Geocoder({ city: city() }).getLocation(addr, (st, r) => {
      const ok = st === "complete" && r.geocodes && r.geocodes.length;
      res({ ok, n: ok ? r.geocodes.length : 0, value: ok ? { lng: r.geocodes[0].location.lng, lat: r.geocodes[0].location.lat } : null });
    })));

  const nearby = (kw, c, radius, type) => call("around", { keywords: kw, ...(type ? { types: type } : {}), location: `${c.lng.toFixed(5)},${c.lat.toFixed(5)}`, radius, city: city(), page_size: 12 }, () => new Promise((res) =>
    new AMap.PlaceSearch({ pageSize: 12, city: city(), citylimit: true, extensions: "all", ...(type ? { type } : {}) }).searchNearBy(kw, [c.lng, c.lat], radius, (st, r) => {
      const pois = st === "complete" && r.poiList ? r.poiList.pois : [];
      res({ ok: pois.length > 0, n: pois.length, value: pois });
    }))).then((v) => v || []);

  function route(a, b, mode) {
    const kind = mode === "drive" ? "drive" : mode === "bike" ? "bike" : "transit";
    const from = [a.lng, a.lat], to = [b.lng, b.lat];
    const params = { origin: from.map((x) => x.toFixed(5)).join(","), destination: to.map((x) => x.toFixed(5)).join(","), ...(kind === "transit" ? { city: city(), strategy: 0 } : kind === "drive" ? { strategy: 0 } : {}) };
    return call(kind, params, () => new Promise((res) => {
      const done = (sec) => res({ ok: !!sec, n: sec ? 1 : 0, value: sec ? Math.round(sec / 60) : null });
      try {
        if (kind === "drive") new AMap.Driving({ policy: 0 }).search(from, to, (st, r) => done(st === "complete" && r.routes[0] && r.routes[0].time));
        else if (kind === "bike") new AMap.Riding({}).search(from, to, (st, r) => done(st === "complete" && r.routes[0] && r.routes[0].time));
        else new AMap.Transfer({ city: city(), policy: 0 }).search(from, to, (st, r) => done(st === "complete" && r.plans && r.plans[0] && r.plans[0].time));
      } catch (e) { done(null); }
    }));
  }

  // 示例模式不联网，但把“同样的任务在实时模式会调用哪些接口、带什么参数”也记下来，方便对照
  function simulate(kind, params, n) { return record(kind, params, "示例模式 · 本地估算", 0, n, false); }

  window.JD_AMAP = { load, reset, geocode, nearby, route, simulate, record, log, MAP, onLog: (f) => listeners.push(f), city };
})();
