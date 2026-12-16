// 聚点 · Service Worker：离线可打开（页面外壳 + 示例数据 + 图片）
// 页面、脚本、样式：网络优先（有新版本马上用），断网时用缓存；图片：缓存优先。
// 只缓存本站的 GET 请求；高德、大模型等外部接口一律直连，不缓存。
const CACHE = "judian-v7";
const CORE = ["./", "index.html", "app.html", "dock.js", "mapview.js", "social.js", "views.js", "style.css", "data.js", "algo.js", "amap.js", "app.js", "explore_data.js", "quest.js", "ai.js", "carebench.js", "explore.js", "buddy.js", "fx.js",
  "manifest.webmanifest", "assets/logo.webp", "assets/explore_hero.webp", "assets/area_nantou.webp", "assets/area_shekou.webp", "assets/area_oct.webp", "assets/icon-192.png"];
self.addEventListener("install", (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(CORE)).then(() => self.skipWaiting())); });
self.addEventListener("activate", (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener("fetch", (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== location.origin) return;
  const isImg = /\.(webp|png|jpg|jpeg|svg)$/.test(u.pathname);
  if (isImg) {
    e.respondWith(caches.match(e.request, { ignoreSearch: true }).then((r) => r || fetch(e.request).then((res) => { if (res.ok) { const cp = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, cp)); } return res; })));
    return;
  }
  e.respondWith(fetch(e.request).then((res) => { if (res.ok) { const cp = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, cp)); } return res; })
    .catch(() => caches.match(e.request, { ignoreSearch: true }).then((r) => r || caches.match("app.html"))));
});
