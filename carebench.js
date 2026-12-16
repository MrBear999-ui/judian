/* 聚点 · 「照顾每个人」对比实验（浏览器实验室与 Node 共用）
 * 在 3 个高德实测快照片区上随机生成多组聚会（4–7 人、上午/下午/晚上、约 6 成的人带一个偏好），
 * 同样的片区和人比较两种做法：
 *   不看偏好：只按评分选点，按顺序交替分队（Q.buildQuest + Q.splitTeams）
 *   聚点：    偏好加分、避开不合适的地点，按偏好分队（AI.plan + Q.assignTeams）
 * 用 Q.careReport 逐条判断每个人的每条偏好有没有被照顾到；同时看副作用：平均评分、终点人均、两队步行差。 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.JD_CAREBENCH = api;
})(typeof self !== "undefined" ? self : this, function () {
  function run(Q, AI, areas, { groups = 60, seed = 11 } = {}) {
    const rnd = ((s) => () => ((s = (s * 16807) % 2147483647) / 2147483647))(seed);
    const ids = Q.PREFS.map((p) => p.id);
    const per = Object.fromEntries(ids.map((id) => [id, { label: Q.PREF[id].label, ic: Q.PREF[id].ic, n: 0, base: 0, ours: 0 }]));
    const side = { base: { rating: [], cost: [], gap: [] }, ours: { rating: [], cost: [], gap: [] } };
    let base = 0, ours = 0, total = 0, n = 0;
    const avg = (l) => (l.length ? l.reduce((a, b) => a + b, 0) / l.length : 0);
    const note = (k, q) => {
      const stops = q.teams.flatMap((t) => t.stops).filter((p) => p.rating);
      side[k].rating.push(avg(stops.map((p) => p.rating)));
      if (q.finish.cost) side[k].cost.push(q.finish.cost);
      side[k].gap.push(Math.abs(q.teams[0].walk - q.teams[1].walk));
    };
    for (let k = 0; k < groups; k++) {
      const a = areas[k % areas.length], size = 4 + Math.floor(rnd() * 4), hour = [10, 14, 19][Math.floor(rnd() * 3)];
      const people = Array.from({ length: size }, (_, i) => ({ name: "p" + i, prefs: rnd() < 0.6 ? [ids[Math.floor(rnd() * ids.length)]] : [] }));
      const prefs = people.flatMap((p) => p.prefs);
      if (!prefs.length) continue;
      const intent = { hour, budget: 150, prefs: people.flatMap((p) => p.prefs.map((id) => ({ who: p.name, pref: id }))) };
      const q0 = Q.buildQuest(a, { hour, budget: 150 }), q1 = AI.plan(Q, a, intent, null);
      if (!q0 || !q1) continue;
      const r0 = Q.careReport(Q.splitTeams(people), q0), r1 = Q.careReport(Q.assignTeams(people, q1), q1);
      base += r0.ok; ours += r1.ok; total += prefs.length; n++;
      r0.items.forEach((x) => { per[x.pref].n++; per[x.pref].base += x.ok ? 1 : 0; });
      r1.items.forEach((x) => { per[x.pref].ours += x.ok ? 1 : 0; });
      note("base", q0); note("ours", q1);
    }
    const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);
    const S = (k) => ({ rating: +avg(side[k].rating).toFixed(2), cost: Math.round(avg(side[k].cost)), gap: +avg(side[k].gap).toFixed(1) });
    return {
      groups: n, prefs: total, base: pct(base, total), ours: pct(ours, total),
      byPref: ids.map((id) => ({ id, label: per[id].label, ic: per[id].ic, n: per[id].n, base: pct(per[id].base, per[id].n), ours: pct(per[id].ours, per[id].n) })),
      side: { base: S("base"), ours: S("ours") }, seed,
    };
  }
  return { run };
});
