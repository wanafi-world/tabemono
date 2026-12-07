// たべもの探検隊 — のぼるステージ「ものさしの そら」（上へ上へ のぼって、てっぺんの でぐちへ）
// tools/add_coop.py が coop.js と いっしょに ゲーム本体の { } の中に 入れる。
// 協力プレイでは、いちばん 上の なかまから 画面ひとつぶん より 下に おいていかれると、その なかまの そばへ ワープする。
(function(){
  'use strict';
  if(typeof STAGES === 'undefined' || typeof gen !== 'function') return;
  STAGES.cl = { name: 'ものさしの そら', time: 240, ally: null, weap: 'ice', gx: 1, gy: 7, hpm: 1.2, more: 0, clip: .4, climb: 1,
    pool: 'eraser:3,pencil:2,clip:3,glue:2,tape:1', dmgm: 1.1, spdm: 1.05 };
  if(typeof STAGE_THEME !== 'undefined') STAGE_THEME.cl = 'ruler';
  if(typeof MNODES !== 'undefined'){
    MNODES.cl = { x: -2.7, z: -2.5, st: 'cl', name: 'ものさしの そら' };
    if(typeof MEDGES !== 'undefined') MEDGES.push(['s1', 'cl']);
  }
  if(typeof nodeOpen === 'function'){
    const oOpen = nodeOpen;
    nodeOpen = function(id){ if(id === 'cl') return !!(SAVE.cleared || {}).s1; return oOpen(id); };
  }

  function genClimb(){
    WW = GX * CW; WH = GY * CHT; tiles = new Uint8Array(WW * WH).fill(1); rooms = []; objs = []; lamps = [];
    for(let cy = 0; cy < GY; cy++) rooms.push({ cx: 0, cy, links: [] });
    for(let cy = 0; cy < GY - 1; cy++){ rooms[cy].links.push(rooms[cy + 1]); rooms[cy + 1].links.push(rooms[cy]); }
    const roomAt = row => rooms[Math.max(0, Math.min(GY - 1, Math.floor(row / CHT)))];
    for(let y = 1; y <= WH - 3; y++) for(let x = 1; x <= WW - 2; x++) setT(x, y, 0);
    startCell = { x: 0, y: GY - 1 };
    const bottom = WH - 2, top = 6;
    // てっぺん：はばいっぱいの 足場
    for(let x = 1; x <= WW - 2; x++) setT(x, top, 2);
    // 足場：3マスごとに 上へ。前の だんの どれかから とどく ところに かならず 1つ
    let prev = [{ a: 1, b: WW - 2 }];
    const rows = [];
    for(let row = bottom - 3; row > top + 2; row -= 3){
      const segs = [], n = 1 + Math.floor(SR() * 2) + (SR() < .25 ? 1 : 0);
      const p = prev[Math.floor(SR() * prev.length)], pc = (p.a + p.b) / 2;
      const w0 = 4 + Math.floor(SR() * 3), c0 = Math.max(2 + w0 / 2, Math.min(WW - 3 - w0 / 2, pc + (SR() * 14 - 7)));
      segs.push({ a: Math.round(c0 - w0 / 2), b: Math.round(c0 - w0 / 2) + w0 - 1 });
      for(let i = 1; i < n; i++){
        const w = 3 + Math.floor(SR() * 4), a = 2 + Math.floor(SR() * (WW - 4 - w));
        if(segs.some(s => a <= s.b + 2 && a + w - 1 >= s.a - 2)) continue;
        segs.push({ a, b: a + w - 1 });
      }
      // 5だんに 1つは ひろい 休けい所
      if(rows.length % 5 === 4){ const a = 3 + Math.floor(SR() * 6); segs.push({ a, b: Math.min(WW - 3, a + 14), rest: 1 }); }
      for(const s of segs) for(let x = s.a; x <= s.b; x++) setT(x, row, 2);
      rows.push({ row, segs });
      prev = segs;
    }
    // かべの でっぱり（ときどき）
    for(const r of rows) if(SR() < .3){ const left = SR() < .5, w = 2 + Math.floor(SR() * 2); for(let x = 0; x < w; x++) setT(left ? 1 + x : WW - 2 - x, r.row + 1, 1); }
    for(let cy = 0; cy < GY; cy++) lamps.push({ x: (4 + Math.floor(SR() * 4)) * T, y: (cy * CHT + 1) * T }, { x: (WW - 8 + Math.floor(SR() * 4)) * T, y: (cy * CHT + 1) * T });
    // てっぺん：でぐちと 大きな たからばこ
    objs.push({ type: 'exit', x: (WW - 5) * T, y: top * T, r: roomAt(top) });
    objs.push({ type: 'chest', x: 6 * T, y: top * T, big: true, open: false, r: roomAt(top) });
    // とちゅう：たからばこ・たべもの・てき
    enemies = [];
    rows.forEach((r, i) => {
      const s = r.segs[Math.floor(SR() * r.segs.length)], mx = (s.a + s.b + 1) / 2 * T;
      if(s.rest || SR() < .12) objs.push({ type: 'chest', x: mx, y: r.row * T, big: false, open: false, r: roomAt(r.row) });
      else if(SR() < .12) objs.push({ type: 'food', x: mx, y: r.row * T - 20, r: roomAt(r.row) });
      if(i < 2) return;
      const ne = (SR() < .55 ? 1 : 0) + (s.rest ? 1 : 0);
      for(let k = 0; k < ne; k++){
        let kind = pickEnemy(); if(kind === 'tack' || kind === 'compass' || kind === 'stapler') kind = 'eraser';
        const ss = r.segs[Math.floor(SR() * r.segs.length)], ex = (ss.a + .5 + SR() * (ss.b - ss.a)) * T;
        spawn(kind, ex, kind === 'clip' ? r.row * T - 220 - SR() * 80 : r.row * T);
      }
    });
    visited = new Set(['0,' + (GY - 1)]);
    return { sx: (WW / 2) * T, sy: bottom * T };
  }
  const oGen = gen;
  gen = function(){ return STG && STG.climb ? genClimb() : oGen(); };

  // 協力：おいていかれたら いちばん 上の なかまの ところへ（coop.js の 4人版・2人版 どちらでも 動く）
  function topBuddy(){
    const CO = window.CO; if(!CO || !CO.inRun || !CO.inRun()) return null;
    if(CO.buddy) return CO.buddy('top');
    const q = CO.proxy; return q && !q.down ? { q, n: CO.pname || 'なかま' } : null;
  }
  const oUpd = update;
  update = function(dt){
    oUpd(dt);
    if(scene !== 'stage' || state !== 'play' || !STG || !STG.climb || !(P.hp > 0) || P.downT > 0) return;
    const b = topBuddy(); if(!b) return;
    if(P.y - b.q.y > VHT * 1.15){
      P.x = b.q.x; P.y = b.q.y - 4; P.vx = 0; P.vy = 0; P.inv = Math.max(P.inv, 1.2); P.cling = null;
      SFX.heal(); for(let i = 0; i < 20; i++) parts.push(Object.assign(part(P.x, P.y - 60, '#bfe8ff', 300), { g: -200 }));
      banner = { t: 2, text: '⬆ ひっぱりあげ！', sub: b.n + ' の そばへ ワープしたよ' };
    }
  };
})();
