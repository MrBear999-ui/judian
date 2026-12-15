// 聚点 · 示例数据（深圳）
// 说明：示例模式下的地点坐标为真实地名的近似位置；场馆名称、价格、评分、
// 热度曲线均为模拟数据，仅用于演示算法。接入高德 Key 后切换为实时数据。

window.JD_DATA = (function () {
  // 地图范围（示意图投影用）
  const BOUNDS = { minLng: 113.80, maxLng: 114.26, minLat: 22.46, maxLat: 22.74 };

  // 成员可选的常用地点
  const PLACES = [
    { name: "南方科技大学", lng: 113.999, lat: 22.596 },
    { name: "深圳大学", lng: 113.936, lat: 22.533 },
    { name: "科技园", lng: 113.953, lat: 22.540 },
    { name: "福田CBD", lng: 114.055, lat: 22.533 },
    { name: "宝安中心", lng: 113.884, lat: 22.555 },
    { name: "龙华红山", lng: 114.025, lat: 22.657 },
    { name: "华强北", lng: 114.087, lat: 22.546 },
    { name: "罗湖东门", lng: 114.120, lat: 22.546 },
    { name: "前海", lng: 113.900, lat: 22.522 },
    { name: "坂田", lng: 114.068, lat: 22.640 },
    { name: "西丽", lng: 113.956, lat: 22.584 },
    { name: "大学城", lng: 113.973, lat: 22.590 },
    { name: "车公庙", lng: 114.025, lat: 22.535 },
    { name: "龙岗大运", lng: 114.215, lat: 22.700 },
    { name: "蛇口", lng: 113.915, lat: 22.485 }
  ];

  // 候选商圈
  const AREAS = [
    { name: "车公庙", lng: 114.025, lat: 22.535, pop: 0.85 },
    { name: "后海", lng: 113.943, lat: 22.517, pop: 0.95 },
    { name: "南山中心", lng: 113.930, lat: 22.528, pop: 0.8 },
    { name: "西丽", lng: 113.956, lat: 22.584, pop: 0.6 },
    { name: "上沙", lng: 114.040, lat: 22.523, pop: 0.55 },
    { name: "大学城", lng: 113.973, lat: 22.590, pop: 0.45 },
    { name: "华强北", lng: 114.087, lat: 22.546, pop: 0.9 },
    { name: "梅林", lng: 114.040, lat: 22.573, pop: 0.5 },
    { name: "塘朗", lng: 114.006, lat: 22.583, pop: 0.4 },
    { name: "宝安中心", lng: 113.880, lat: 22.553, pop: 0.75 },
    { name: "民治", lng: 114.045, lat: 22.620, pop: 0.6 },
    { name: "高新园", lng: 113.947, lat: 22.546, pop: 0.7 },
    { name: "白石洲", lng: 113.966, lat: 22.540, pop: 0.65 },
    { name: "香蜜湖", lng: 114.020, lat: 22.553, pop: 0.55 },
    { name: "深圳北站", lng: 114.030, lat: 22.610, pop: 0.7 },
    { name: "东门", lng: 114.120, lat: 22.546, pop: 0.95 }
  ];

  // 品类：关键词、店名、基准人均、24 小时热度曲线
  const dinner = [0.05,0.03,0.02,0.01,0.01,0.01,0.02,0.05,0.1,0.15,0.25,0.6,0.85,0.6,0.3,0.25,0.35,0.6,0.95,1.0,0.85,0.6,0.35,0.15];
  const cafe =   [0.02,0.01,0.01,0.01,0.01,0.02,0.05,0.25,0.5,0.65,0.75,0.7,0.6,0.75,0.95,1.0,0.9,0.7,0.5,0.4,0.3,0.2,0.1,0.05];
  const night =  [0.7,0.5,0.3,0.15,0.05,0.02,0.02,0.02,0.02,0.02,0.05,0.1,0.15,0.1,0.1,0.1,0.15,0.3,0.55,0.75,0.9,1.0,0.95,0.85];
  const play =   [0.3,0.15,0.05,0.02,0.01,0.01,0.01,0.02,0.05,0.1,0.25,0.35,0.4,0.5,0.65,0.75,0.75,0.7,0.8,0.9,1.0,0.95,0.75,0.5];
  const morning =[0.02,0.01,0.01,0.01,0.05,0.2,0.5,0.85,1.0,0.95,0.85,0.8,0.75,0.5,0.35,0.3,0.3,0.4,0.6,0.65,0.5,0.3,0.15,0.05];
  const sport =  [0.05,0.02,0.01,0.01,0.01,0.05,0.3,0.45,0.4,0.45,0.55,0.4,0.3,0.3,0.4,0.55,0.7,0.85,0.95,1.0,0.9,0.7,0.4,0.15];

  const CATEGORIES = {
    "火锅": { kw: ["火锅", "涮"], names: ["老灶火锅", "山城小馆火锅", "牛油印象火锅"], price: 110, curve: dinner, icon: "🍲", types: "050117", img: "assets/cat_huoguo.webp" },
    "咖啡": { kw: ["咖啡", "下午茶", "奶茶", "喝东西"], names: ["拾光咖啡", "转角咖啡", "豆仓咖啡"], price: 40, curve: cafe, icon: "☕", types: "050500", img: "assets/cat_kafei.webp" },
    "烧烤": { kw: ["烧烤", "夜宵", "撸串", "宵夜"], names: ["炭语烧烤", "夜宵研究所"], price: 90, curve: night, icon: "🍢", img: "assets/cat_shaokao.webp" },
    "桌游": { kw: ["桌游", "剧本杀", "KTV", "唱歌", "K歌"], names: ["方块桌游", "声浪KTV"], price: 80, curve: play, icon: "🎲", img: "assets/cat_zhuoyou.webp" },
    "粤菜": { kw: ["早茶", "粤菜", "茶餐厅", "饮茶"], names: ["老广早茶", "港记茶餐厅"], price: 85, curve: morning, icon: "🥟", img: "assets/cat_yuecai.webp" },
    "西餐": { kw: ["西餐", "牛排", "披萨", "意面"], names: ["橄榄树西餐", "炉边披萨"], price: 150, curve: dinner, icon: "🍝", img: "assets/cat_xican.webp" },
    "日料": { kw: ["日料", "寿司", "居酒屋"], names: ["鮨一日料", "小町居酒屋"], price: 160, curve: dinner, icon: "🍣", img: "assets/cat_riliao.webp" },
    "运动": { kw: ["羽毛球", "篮球", "运动", "打球", "健身"], names: ["飞羽羽毛球馆", "城市篮球公园"], price: 50, curve: sport, icon: "🏸", img: "assets/cat_yundong.webp" }
  };

  // 伪随机（固定种子，保证每次演示一致）
  let seed = 20261213;
  const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };

  const VENUES = [];
  AREAS.forEach((a) => {
    Object.entries(CATEGORIES).forEach(([cat, c]) => {
      c.names.forEach((n) => {
        if (rnd() < 0.45) return; // 不是每个商圈都有每家
        VENUES.push({
          id: "v" + VENUES.length,
          name: n + "·" + a.name + "店",
          cat,
          area: a.name,
          lng: +(a.lng + (rnd() - 0.5) * 0.008).toFixed(5),
          lat: +(a.lat + (rnd() - 0.5) * 0.006).toFixed(5),
          price: Math.round(c.price * (0.75 + rnd() * 0.55)),
          rating: +(3.9 + rnd() * 1.0).toFixed(1),
          pop: Math.min(1, a.pop * (0.7 + rnd() * 0.5))
        });
      });
    });
  });

  // 示意地铁线（用于底图装饰，非精确走向）
  const METRO = [
    { name: "1号线", color: "#2fa84f", pts: [[113.82,22.63],[113.88,22.565],[113.93,22.528],[113.97,22.54],[114.025,22.535],[114.06,22.538],[114.12,22.546]] },
    { name: "4号线", color: "#d2232a", pts: [[114.06,22.515],[114.06,22.545],[114.045,22.575],[114.03,22.61],[114.025,22.66],[114.035,22.70]] },
    { name: "5号线", color: "#8e4f9e", pts: [[113.90,22.50],[113.915,22.54],[113.95,22.58],[113.99,22.59],[114.03,22.61],[114.10,22.61],[114.13,22.57]] },
    { name: "3号线", color: "#00a2e1", pts: [[114.06,22.535],[114.12,22.56],[114.17,22.63],[114.22,22.70]] }
  ];

  const DISTRICTS = [
    { name: "南山", lng: 113.93, lat: 22.555 }, { name: "福田", lng: 114.05, lat: 22.555 },
    { name: "罗湖", lng: 114.13, lat: 22.575 }, { name: "宝安", lng: 113.86, lat: 22.60 },
    { name: "龙华", lng: 114.03, lat: 22.68 }, { name: "龙岗", lng: 114.21, lat: 22.66 }
  ];

  // ---------- 找搭子 ----------
  // 热门目的地（坐标为真实地点的近似位置；“同去的人”在示例模式下为模拟用户）
  const DESTS = [
    { id: "wts", name: "梧桐山", sub: "好汉坡登顶看日出", tag: "爬山", lng: 114.205, lat: 22.582, time: "06:00", img: "assets/dest_wts.webp" },
    { id: "szw", name: "深圳湾公园", sub: "沿海骑行看日落", tag: "骑行", lng: 113.955, lat: 22.505, time: "17:30", img: "assets/dest_szw.webp" },
    { id: "hlgw", name: "欢乐港湾", sub: "坐摩天轮看夜景", tag: "拍照", lng: 113.878, lat: 22.560, time: "19:00", img: "assets/dest_hlgw.webp" },
    { id: "cj", name: "深圳湾体育中心", sub: "周六晚上的演唱会", tag: "演唱会", lng: 113.943, lat: 22.521, time: "19:30", img: "assets/dest_cj.webp" },
    { id: "oct", name: "华侨城创意园", sub: "逛展 + 喝咖啡", tag: "看展", lng: 113.995, lat: 22.540, time: "14:00", img: "assets/dest_oct.webp" },
    { id: "lhs", name: "莲花山公园", sub: "放风筝 · 野餐", tag: "野餐", lng: 114.057, lat: 22.562, time: "15:00", img: "assets/dest_lhs.webp" }
  ];
  // 汇合点候选：地铁站（近似坐标）
  const STATIONS = [
    { id: "bazx", name: "宝安中心站", lng: 113.884, lat: 22.556 }, { id: "qhw", name: "前海湾站", lng: 113.896, lat: 22.534 },
    { id: "hh", name: "后海站", lng: 113.943, lat: 22.519 }, { id: "sd", name: "深大站", lng: 113.936, lat: 22.541 },
    { id: "gxy", name: "高新园站", lng: 113.947, lat: 22.545 }, { id: "sjzc", name: "世界之窗站", lng: 113.973, lat: 22.537 },
    { id: "cgm", name: "车公庙站", lng: 114.024, lat: 22.536 }, { id: "hzzx", name: "会展中心站", lng: 114.055, lat: 22.537 },
    { id: "sng", name: "少年宫站", lng: 114.057, lat: 22.556 }, { id: "hql", name: "华强路站", lng: 114.086, lat: 22.543 },
    { id: "lj", name: "老街站", lng: 114.117, lat: 22.545 }, { id: "szbz", name: "深圳北站", lng: 114.030, lat: 22.610 },
    { id: "hs", name: "红山站", lng: 114.026, lat: 22.653 }, { id: "xl", name: "西丽站", lng: 113.956, lat: 22.584 },
    { id: "dxc", name: "大学城站", lng: 113.973, lat: 22.590 }, { id: "tl", name: "塘朗站", lng: 114.006, lat: 22.583 },
    { id: "bj", name: "布吉站", lng: 114.119, lat: 22.604 }, { id: "dy", name: "大运站", lng: 114.215, lat: 22.699 },
    { id: "skg", name: "蛇口港站", lng: 113.912, lat: 22.483 }, { id: "ttw", name: "太安站", lng: 114.142, lat: 22.565 }
  ];
  const BUDDY = {
    names: ["阿May", "小鱼", "Kevin", "橙子", "老周", "Luna", "阿哲", "七七", "Tony", "糖糖", "大白", "小鹿", "Ivy", "三三", "Leo", "木木", "阿凯", "豆豆"],
    tags: ["i人慢热", "e人话多", "爱拍照", "第一次去", "去过好几次", "学生党", "上班族", "刚来深圳", "会开车", "带零食", "AA制", "不喝酒"],
    bios: ["想找人一起，一个人去有点无聊", "求个能帮忙拍照的搭子，我也帮你拍", "刚来深圳不认识人，想多认识点朋友", "周末想出门走走，节奏随意", "约过几次了，靠谱守时", "可以顺路一起坐地铁过去"]
  };

  return { BOUNDS, PLACES, AREAS, CATEGORIES, VENUES, METRO, DISTRICTS, DESTS, STATIONS, BUDDY };
})();
