// たべもの探検隊 — 協力プレイ（同じ あいことばの iPad 2〜4台で、同じステージを いっしょに あそぶ）
// tools/add_coop.py が ゲーム本体の { } の中（さいご）に 入れる。ゲームの関数（startStage / damage / kill / update / drawUI / press）を包んで動く。
// 本体には add_coop.py が、小さな差しこみ（敵のねらい・やられたとき・なかまの表示・宝箱/でぐちの共有）を入れる。
//
// グループ：さそった人が「ホスト」。ホストが ステージを えらび、敵を 動かす。ほかの人（ゲスト）は ホストの 敵を まねする。
// Firebase：fam/<家族ID>/<ROOM>/
//   p/<me> = { n:名前, ch, sc:場所, w:グループのホストID, c:人数, v, t }   ← いる人の一覧（切れたら消える）
//   s/<me> = { run, j:JSON }  j = { p:自分, e:[敵], d:[たおした敵], x:[ホッチキスの たま] } ← グループのときだけ 1秒に10回
//   co/<push> = { to, from, ty, d:JSON, t }                         ← 合図（さそう・はじめる・こうげき・宝箱…）
(function(){
  'use strict';
  const TB = window.TB;
  if(!TB || !TB.rtdb || typeof startStage !== 'function') return;
  const db = TB.rtdb, ROOM = (TB.cfg && TB.cfg.room) || 'room', PROTO = 2, MAXN = 4;
  const me = Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-3);
  const now = () => Date.now();
  const r1 = v => Math.round(v * 10) / 10, r0 = v => Math.round(v);

  // mem: グループの ほかの人 { id: { n:名前, ps:さいごの ようす, at:受けとった時こく, q:かく用の すがた } }
  const CO = window.CO = {
    on: false, host: false, hostId: null, mem: {}, run: null,
    dead: {}, hits: [], peers: {},
    get guest(){ return this.on && !this.host && this.inRun(); },
  };
  let root = null, started = false;
  CO._dbg = (src, arg) => eval('(' + src + ')')(arg); // テスト用（ゲームの中の 変数を 見る）
  // ほかの しかけ（visit.js：ともだちの おうちに あそびにいく）が 使う
  CO.me = me; CO.ext = {}; CO.ref = () => root; CO.start = () => start();

  // ---------- 小さな道具 ----------
  function toast(t, ms){
    let d = document.getElementById('coToast');
    if(!d){ d = document.createElement('div'); d.id = 'coToast';
      d.style.cssText = 'position:fixed;left:50%;top:calc(64px + env(safe-area-inset-top,0px));transform:translateX(-50%);z-index:280;background:rgba(20,18,40,.88);color:#fff;font:900 18px "Zen Maru Gothic","Hiragino Maru Gothic ProN",sans-serif;padding:10px 18px;border-radius:16px;border:3px solid #ffe27a;pointer-events:none;max-width:90%;text-align:center;transition:opacity .3s';
      document.body.appendChild(d); }
    d.textContent = t; d.style.opacity = '1';
    clearTimeout(d._t); d._t = setTimeout(() => { d.style.opacity = '0'; }, ms || 3200);
  }
  CO.toast = toast;
  const esc = TB.esc || (t => String(t));
  const chName = k => (typeof CHAR !== 'undefined' && CHAR[k] ? CHAR[k].name : k);
  const fresh = p => p && now() - p.at < 20000;
  const ids = () => Object.keys(CO.mem);
  const names = () => ids().map(k => CO.mem[k].n).join('・');
  CO.count = () => CO.on ? ids().length + 1 : 1;
  const inRunM = m => !!(m && CO.run && m.ps && m.ps.run === CO.run && now() - m.at < 6000);
  // ステージに いっしょに いる なかま（かく用の すがた q を もっている）
  CO.here = () => scene === 'stage' && CO.run ? ids().map(k => CO.mem[k]).filter(m => inRunM(m) && m.q) : [];

  // ---------- つなぐ ----------
  async function start(){
    if(started) return; started = true;
    const fid = await TB.fid();
    if(!fid){ started = false; return; }
    root = db.ref('fam/' + fid + '/' + ROOM);
    const myP = root.child('p/' + me), myS = root.child('s/' + me);
    myP.onDisconnect().remove(); myS.onDisconnect().remove();
    window.addEventListener('pagehide', () => { try{ myP.remove(); myS.remove(); }catch(e){} });
    const pRef = root.child('p');
    const onP = s => { if(s.key === me) return; const v = s.val(); if(!v || v.v !== PROTO) return; CO.peers[s.key] = Object.assign({ at: now() }, v); refreshLobby(); };
    pRef.on('child_added', onP); pRef.on('child_changed', onP);
    pRef.on('child_removed', s => { delete CO.peers[s.key]; gone(s.key, 'いなくなったよ'); refreshLobby(); });
    const coRef = root.child('co');
    // 10分より古い合図を そうじ
    try{
      const C = '-0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ_abcdefghijklmnopqrstuvwxyz';
      let k = '', n = now() - 600000; for(let i = 0; i < 8; i++){ k = C.charAt(n % 64) + k; n = Math.floor(n / 64); }
      coRef.orderByKey().endAt(k).limitToFirst(200).get().then(s => { const u = {}; s.forEach(c => { u[c.key] = null; }); if(Object.keys(u).length) coRef.update(u).catch(()=>{}); }).catch(()=>{});
    }catch(e){}
    const startKey = coRef.push().key;
    coRef.orderByKey().startAt(startKey).on('child_added', s => { const v = s.val(); if(v && v.to === me) onMsg(v); });
    presence(true); setInterval(() => presence(), 5000);
  }
  let lastPres = '';
  function presence(force){
    if(!root) return;
    if(!force && now() - (presence.chk || 0) < 500) return; presence.chk = now();
    const d = { n: TB.name() || 'だれか', ch: (typeof SAVE !== 'undefined' && SAVE.ch) || 'bread', sc: scene === 'stage' && state === 'play' ? 'stage' : 'base', w: CO.on ? (CO.host ? me : CO.hostId) : '', c: CO.count(), v: PROTO };
    const k = JSON.stringify(d);
    if(!force && k === lastPres && now() - (presence.at || 0) < 4500) return;
    lastPres = k; presence.at = now();
    d.t = firebase.database.ServerValue.TIMESTAMP;
    root.child('p/' + me).set(d).catch(()=>{});
  }
  function send(to, ty, d){
    if(!root || !to) return;
    const r = root.child('co').push();
    r.set({ to, from: me, ty, d: JSON.stringify(d === undefined ? null : d), t: firebase.database.ServerValue.TIMESTAMP }).catch(()=>{});
    setTimeout(() => { r.remove().catch(()=>{}); }, 30000);
  }
  const sendAll = (ty, d) => { for(const k of ids()) send(k, ty, d); };
  CO.send = send;

  // ---------- グループ ----------
  function listen(k){
    const m = CO.mem[k]; if(!m || m.off || !root) return;
    const ref = root.child('s/' + k), h = s => onState(k, s.val());
    ref.on('value', h); m.off = () => ref.off('value', h);
  }
  function addMem(k, n){
    if(k === me) return;
    if(!CO.mem[k]) CO.mem[k] = { id: k, n: n || 'なかま', ps: null, at: 0, q: null };
    else if(n) CO.mem[k].n = n;
    listen(k);
  }
  function dropMem(k){ const m = CO.mem[k]; if(!m) return; m.off && m.off(); delete CO.mem[k]; }
  function setGroup(host, hostId, list){ // list: { id: 名前 }（自分も 入っていてよい）
    const was = CO.on;
    CO.on = true; CO.host = host; CO.hostId = hostId;
    for(const k of ids()) if(!(k in list)) dropMem(k);
    for(const k in list) addMem(k, list[k]);
    presence(true); refreshLobby();
    return !was;
  }
  function groupList(){ const o = { [me]: TB.name() || 'だれか' }; for(const k of ids()) o[k] = CO.mem[k].n; return o; }
  function leave(quiet){ CO.ready = false;
    if(!CO.on) return;
    if(!quiet) sendAll('bye');
    for(const k of ids()) dropMem(k);
    CO.on = false; CO.host = false; CO.hostId = null;
    if(root) root.child('s/' + me).remove().catch(()=>{});
    presence(true); refreshLobby();
  }
  function gone(k, why){
    const m = CO.mem[k]; if(!m) return;
    const n = m.n;
    if(!CO.host && k === CO.hostId){ leave(true); toast(n + ' が ' + why + '。ひとりで つづけよう', 4000); return; }
    dropMem(k);
    if(CO.host){ if(!ids().length) leave(true); else sendAll('grp', { list: groupList() }); }
    refreshLobby();
    toast(n + ' が ' + why + (CO.on ? '' : '。ひとりで つづけよう'), 4000);
  }

  // ---------- 合図 ----------
  function onMsg(m){
    const from = m.from; let d = {}; try{ d = JSON.parse(m.d) || {}; }catch(e){}
    if(CO.ext[m.ty]){ try{ CO.ext[m.ty](from, d); }catch(e){ console.warn(e); } return; }
    switch(m.ty){
      case 'inv':
        if(CO.on){ send(from, 'busy'); return; }
        askInvite(from, d.n || 'なかま'); return;
      case 'acc':
        if(CO.inviting && CO.inviting[from] && (!CO.on || CO.host)){
          delete CO.inviting[from];
          if(CO.count() >= MAXN){ send(from, 'full'); return; }
          const first = !CO.on;
          setGroup(true, me, Object.assign(groupList(), { [from]: d.n || 'なかま' }));
          sendAll('grp', { list: groupList() });
          toast('🤝 ' + (d.n || 'なかま') + ' が きたよ！（' + CO.count() + '人）' + (first ? '　冷蔵庫から ステージを えらんでね' : ''), 4000);
        }
        return;
      case 'no': if(CO.inviting && CO.inviting[from]){ delete CO.inviting[from]; toast((d.n || 'なかま') + ' は いまは あそべないみたい'); refreshLobby(); } return;
      case 'busy': if(CO.inviting && CO.inviting[from]){ delete CO.inviting[from]; toast('いまは ほかの グループで あそんでいるみたい'); refreshLobby(); } return;
      case 'grp': // ホストから：グループの メンバー
        if(CO.on && CO.host) return;
        if(CO.on && CO.hostId !== from) return;
        if(!CO.on && CO.joining !== from) return;
        CO.joining = null;
        if(!d.list || !(me in d.list)){ leave(true); return; }
        if(setGroup(false, from, d.list)) toast('🤝 ' + Object.keys(d.list).filter(k => k !== me).map(k => d.list[k]).join('・') + ' と いっしょ！ ' + (d.list[from] || '') + ' が ステージを えらぶのを まってね', 4500);
        return;
      case 'full': if(CO.joining === from){ CO.joining = null; toast('いっぱい（' + MAXN + '人まで）だったよ'); } return;
    }
    if(!CO.on || !CO.mem[from]) return;
    switch(m.ty){
      case 'bye': gone(from, 'やめたよ'); return;
      case 'start': if(from === CO.hostId) joinStart(d); return;
      case 'rdy': if(CO.host){ CO.rdy[from] = !!d.ok; if(d.ok) toast('✅ ' + CO.mem[from].n + ' の じゅんび OK！', 2500); } return;
      case 'old': toast(CO.mem[from].n + ' の iPad が ふるい ゲームの ままだよ（いっしょに 入れなかった）。むこうで ゲームを ひらきなおしてね', 6000); return;
      case 'nojoin': toast(CO.mem[from].n + ' は まだ ほかの ことを しているよ'); return;
      case 'hits': if(CO.host && d.run === CO.run) applyHits(d.h || []); return;
      case 'obj': if(d.run === CO.run) remoteObj(from, d.k, d.i); return;
      case 'chx': if(d.run === CO.run && CO.run && typeof chxMsg === 'function') chxMsg(d); return; // チョコケーキの かいふく・ふっかつ
      case 'left': if(d.run === CO.run && CO.run) toast('🏳 ' + CO.mem[from].n + ' が ステージを やめて 拠点に もどったよ', 4000); return;
    }
  }

  // ---------- ステージを いっしょに はじめる ----------
  CO.rdy = {}; CO.ready = false;
  CO.departLabel = function(sid){
    const nm = STAGES[sid] ? STAGES[sid].name : '';
    if(!CO.on) return null;
    if(!CO.host) return CO.ready ? 'じゅんび OK ✓（まってね）' : 'じゅんび OK！';
    const ks = ids(), n = ks.filter(k => CO.rdy[k]).length;
    return ks.length ? 'しゅっぱつ！（じゅんび ' + n + '/' + ks.length + '）' : null;
  };
  const oStart = startStage;
  startStage = function(id){
    const sid = typeof id === 'string' ? id : 's1';
    if(CO.on && CO.host && STAGES[sid]){
      const seed = 1 + Math.floor(Math.random() * 2147483000);
      srnd = seed; CO.run = seed; oStart(id); afterStart();
      sendAll('start', { id: sid, seed, v: typeof GAME_VER !== 'undefined' ? GAME_VER : 0 });
      return;
    }
    if(CO.on && !CO.host && CO.mem[CO.hostId]){
      // さそわれた人：しゅっぱつ ＝ じゅんび OK。ホストが しゅっぱつ したら いっしょに 入る
      CO.ready = !CO.ready;
      send(CO.hostId, 'rdy', { ok: CO.ready ? 1 : 0 });
      toast(CO.ready ? 'じゅんび OK！ ' + CO.mem[CO.hostId].n + ' が しゅっぱつ するのを まってね（この がめんの まま）' : 'じゅんび OK を とりけしたよ', 4000);
      if(typeof SFX !== 'undefined' && SFX.pop) SFX.pop();
      return;
    }
    CO.run = null; oStart(id);
  };
  function joinStart(d){
    if(!STAGES[d.id]){ send(CO.hostId, 'old', { v: typeof GAME_VER !== 'undefined' ? GAME_VER : 0 }); toast('この iPad には まだ その ステージが ないよ。ゲームを ひらきなおして あたらしく してね', 6000); return; }
    if(d.v && typeof GAME_VER !== 'undefined' && d.v !== GAME_VER) toast('ゲームの バージョンが ちがうよ（' + GAME_VER + ' と ' + d.v + '）。うまく いかない ときは 2だいとも ゲームを ひらきなおしてね', 6000);
    const hn = CO.mem[CO.hostId] ? CO.mem[CO.hostId].n : 'ホスト';
    if(scene !== 'base' || state !== 'play'){ send(CO.hostId, 'nojoin'); toast(hn + ' が ' + STAGES[d.id].name + ' に 入ったよ。拠点に もどったら つぎは いっしょに 入れるよ', 4500); return; }
    closeLobby(); document.querySelectorAll('.tbov').forEach(e => e.remove());
    srnd = d.seed; CO.run = d.seed; oStart(d.id); afterStart();
    banner = { t: 3, text: STAGES[d.id].name, sub: names() + ' と いっしょに ぼうけん！' };
  }
  function afterStart(){
    CO.ready = false; CO.rdy = {}; CO.P0 = null; CO.bossGot = {};
    if(CO.host){ const n = ids().length; for(const e of enemies) if(e.isBoss && n){ e.max = e.hp = Math.round(e.max * (1 + .5 * n)); } } // ボスは 人数で つよく
    enemies.forEach((e, i) => { e.cid = i; });
    objs.forEach((o, i) => { o.oid = i; });
    CO.dead = {}; CO.hits = []; CO.shotGot = {}; CO.sendT = 0;
    for(const k of ids()) CO.mem[k].q = null;
    P.downT = 0;
    presence(true);
  }
  CO.inRun = function(){
    if(!CO.on || !CO.run || scene !== 'stage') return false;
    if(!CO.host) return inRunM(CO.mem[CO.hostId]);
    return ids().some(k => inRunM(CO.mem[k]));
  };

  // ---------- なかまの ようす ----------
  function onState(k, w){
    const m = CO.mem[k]; if(!m) return;
    let v = null; try{ v = w && w.j ? JSON.parse(w.j) : null; }catch(e){}
    if(!v){ m.ps = null; return; }
    m.ps = v; m.at = now();
    if(v.run !== CO.run){ m.q = null; return; }
    const p = v.p; if(!p) return;
    let q = m.q;
    if(!q || q.ch !== p.ch){
      q = m.q = { x: p.x, y: p.y, vx: 0, vy: 0, face: 1, onGround: true, hp: 1, maxHp: 1, st: CHAR[p.ch] || CHAR.bread, ch: p.ch, inv: 0, walk: 0, atk: null, slide: 0, w: 44, h: 100, skewer: null, cface: 1, recoil: 0 };
    }
    q.tx = p.x; q.ty = p.y; q.vx = p.vx; q.vy = p.vy; q.at = now();
    q.face = p.f; q.onGround = !!p.og; q.hp = p.hp; q.maxHp = p.mh; q.walk = p.wk; q.slide = p.sl || 0; q.cling = p.cl || null; q.cface = p.cf || 1;
    q.ld = p.ld || ['knife', 'mayo']; q.isQ = 1; q.cos = p.co || ''; q.down = !!p.dn; q.dinv = p.iv || 0;
    q.shield = p.sh || 0; q.float = p.fl || 0; q.roll = p.ro || 0; q.diving = !!p.dv; q.skewer = p.sk ? { dead: false } : null;
    q.shots = p.pj || []; q.vw = p.vw || 0;
    if(p.a && typeof ATK !== 'undefined' && ATK[p.a[0]]){
      const ch = ATK[p.a[0]], a = ch[p.a[1]] || ch[0];
      if(!q.atk || q.atk.w !== p.a[0] || q.atk.step !== p.a[1] || Math.abs(q.atk.t - p.a[2]) > .15) q.atk = { w: p.a[0], a, t: p.a[2], ang: p.a[3], step: p.a[1], done: true, mi: 99 };
    } else if(q.atk && !p.a) q.atk = null;
  }
  function tickProxies(dt){
    for(const m of CO.here()){
      const q = m.q, age = Math.min(.2, (now() - q.at) / 1000);
      const gx = q.tx + q.vx * age, gy = q.ty + q.vy * age, k = Math.min(1, dt * 14);
      if(Math.hypot(gx - q.x, gy - q.y) > 600){ q.x = gx; q.y = gy; } else { q.x += (gx - q.x) * k; q.y += (gy - q.y) * k; }
      if(q.atk){ q.atk.t += dt; if(q.atk.t >= q.atk.a.dur) q.atk = null; }
      q.inv = q.down ? 1 : q.dinv;
    }
  }

  // ---------- 自分の ようすを 送る ----------
  function myState(){
    const a = P.atk && P.atk.a && P.atk.a.dur ? [P.atk.w, P.atk.step || 0, r1(P.atk.t), P.atk.ang === undefined ? null : r1(P.atk.ang)] : null;
    const pj = [];
    for(const p of projs){ if(pj.length >= 10) break; pj.push([r0(p.x), r0(p.y), p.boom ? 1 : p.kind ? 2 : 0]); }
    return { x: r0(P.x), y: r0(P.y), vx: r0(P.vx), vy: r0(P.vy), f: P.face, og: P.onGround ? 1 : 0, hp: Math.max(0, Math.ceil(P.hp)), mh: P.maxHp, ch: P.ch, co: (typeof SAVE !== 'undefined' && SAVE.cosw && SAVE.cosw[P.ch]) || '', wk: r1(P.walk || 0),
      sl: P.slide > 0 ? r1(P.slide) : 0, cl: P.cling || 0, cf: P.cface || 1, ld: LOADOUTS[lo], dn: P.downT > 0 ? 1 : 0, iv: P.inv > 0 ? r1(P.inv) : 0,
      sh: P.shield > 0 ? r1(P.shield) : 0, fl: P.float > 0 ? 1 : 0, ro: P.roll > 0 ? 1 : 0, dv: P.diving ? 1 : 0, sk: P.skewer ? 1 : 0, a, pj, vw: typeof wallNet === 'function' ? wallNet() : 0 };
  }
  function sendState(){
    if(!root || !CO.on || !CO.run || scene !== 'stage') return;
    const s = { run: CO.run, p: myState(), t: now() };
    if(CO.host){
      const here = CO.here();
      if(here.length){
        const e = [];
        for(const en of enemies){
          if(en.dead || en.cid === undefined) continue;
          let near = Math.abs(en.x - P.x) < 400 && Math.abs(en.y - P.y) < 400;
          for(const m of here) if(Math.abs(en.x - m.q.x) < 1700 && Math.abs(en.y - m.q.y) < 1100){ near = true; break; }
          if(!near) continue;
          const fl = (en.windup > 0 ? 1 : 0) | (en.lunge > 0 ? 2 : 0) | (en.stun > 0 ? 4 : 0) | (en.pin > 0 ? 8 : 0) | (en.frozen > 0 ? 16 : 0) | (en.skew ? 32 : 0) | (en.hang ? 64 : 0) | (en.falling ? 128 : 0) | (en.roll > 0 ? 256 : 0) | (en.spin > 0 ? 512 : 0);
          const row = [en.cid, r0(en.x), r0(en.y), en.face, fl, Math.max(0, Math.ceil(en.hp)), en.srot ? r1(en.srot) : 0];
          if(en.isBoss) row.push(en.st || 'idle', r1(en.open || 0), en.ph || 1, Math.round(en.max || 0), en.onGround ? 1 : 0);
          e.push(row);
        }
        s.e = e; s.d = Object.keys(CO.dead).map(k => [+k, CO.dead[k]]);
        if(typeof bossShots !== 'undefined' && bossShots.length) s.b = bossShots.filter(t => !t.dead).map(t => { if(!t.sid) t.sid = CO.shotN = (CO.shotN || 0) + 1; return [t.sid, r0(t.x), r0(t.y), r0(t.vx), r0(t.vy)]; });
        if(typeof eshots !== 'undefined') s.x = eshots.filter(t => !t.dead).map(t => { if(!t.sid) t.sid = CO.shotN = (CO.shotN || 0) + 1; return [t.sid, r0(t.x), r0(t.y), r0(t.vx), t.dmg | 0]; });
      }
    }
    // Firebase は 配列や null を 形を かえて しまうので、JSON の 文字に して 送る
    root.child('s/' + me).set({ run: CO.run, j: JSON.stringify(s) }).catch(()=>{});
    if(CO.hits.length && CO.hostId){ send(CO.hostId, 'hits', { run: CO.run, h: CO.hits }); CO.hits = []; }
  }

  // ---------- 敵（ゲストの iPad は、ホストの 敵を まねする） ----------
  CO.tgt = function(e, P0){
    CO.P0 = P0;
    if(!CO.host) return P0;
    let best = null, bd = Math.hypot(e.x - P0.x, e.y - P0.y) + (P0.downT > 0 ? 5000 : 0);
    for(const m of CO.here()){ const q = m.q; if(q.down) continue; const d = Math.hypot(e.x - q.x, e.y - q.y); if(d < bd){ bd = d; best = q; } }
    if(!best) return P0;
    const t = best.tp || (best.tp = {});
    Object.assign(t, { x: best.x, y: best.y, vx: best.vx, vy: best.vy, face: best.face, inv: 99, slide: 0, roll: 0, st: best.st, ch: best.ch, w: 44, h: 100, hp: 1, maxHp: 1, skewer: null, onGround: best.onGround, shield: 0 });
    return t;
  };
  // ---------- ボス（ハサミ将軍）：ゲストは ホストの うごきを まねして、自分に 当たる ところだけ 自分で しらべる ----------
  function puppetBoss(e, a){
    const st = a[7], prev = e.st;
    e.st = st; e.open = a[8]; if(a[10]) e.max = a[10]; e.hp = a[5];
    e.windup = st === 'wind' ? .4 : 0;
    if(a[9] === 2 && e.ph !== 2){ e.ph = 2; if(typeof banner !== 'undefined') banner = { t: 2.4, text: 'ハサミ将軍が おこった！', sub: 'うごきが はやく なるぞ' }; shake = 18; if(SFX.gong) SFX.gong(); }
    if(st === 'idle') bossTouch(e, 12); else if(st === 'dash') bossTouch(e, 18); else if(st === 'jump') bossTouch(e, 16);
    if(prev === 'jump' && st !== 'jump'){ // ちゃくち の しょうげきは
      shake = 22; if(SFX.gong) SFX.gong(); waves.push({ x: e.x, y: e.y - 4, r: 20, max: 300, life: .45, col: '#ffd27a', flat: 1 });
      if(P.onGround && Math.abs(P.x - e.x) < 280) hurtPlayer(14, Math.sign(P.x - e.x) || 1);
    }
  }
  function guestBossShots(s, dt){
    const got = CO.bossGot || (CO.bossGot = {}), have = {};
    for(const t of bossShots) if(t.sid) have[t.sid] = t;
    if(s && s.b) for(const [sid, x, y, vx, vy] of s.b){ if(got[sid] || have[sid]) continue; got[sid] = 1; bossShots.push({ sid, x, y, vx, vy, r: 0, t: 0 }); }
    for(const t of bossShots){ t.t += dt; t.vy += 1100 * dt; t.x += t.vx * dt; t.y += t.vy * dt; t.r += dt * 12;
      if(solidAt(t.x, t.y) || t.t > 3){ t.dead = 1; puff(t.x, t.y, '#fffdf6', 6, 160); }
      else if(Math.abs(t.x - P.x) < 34 && t.y > P.y - 110 && t.y < P.y){ if(hurtPlayer(10, Math.sign(t.vx) || 1) || P.inv > 0){ t.dead = 1; puff(t.x, t.y, '#fffdf6', 8, 200); } } }
    bossShots = bossShots.filter(t => !t.dead);
  }
  // ホストの iPad：ボスが ほかの 人を ねらって いても、ホスト自身にも 当たるように
  if(typeof bossTouch === 'function'){
    const oBT = bossTouch;
    bossTouch = function(e, d){
      oBT(e, d);
      const H = CO.P0; if(!CO.host || !H || H === P) return;
      const PT = P; P = H; try{ oBT(e, d); }finally{ P = PT; }
    };
  }
  CO.puppets = function(dt){
    const hm = CO.mem[CO.hostId], s = hm && hm.ps, map = {};
    if(s && s.e) for(const a of s.e) map[a[0]] = a;
    const dead = {}; if(s && s.d) for(const [k, dir] of s.d) dead[k] = dir;
    for(const e of enemies){
      e.t += dt; e.flash -= dt; e.squash = Math.max(0, e.squash - dt);
      if(e.dead){ if(P.skewer === e) P.skewer = null; continue; }
      if(e.cid !== undefined && dead[e.cid] !== undefined){ CO._k = 1; try{ kill(e, dead[e.cid] || 1); }finally{ CO._k = 0; } continue; }
      if(P.skewer === e){ const d = CH[P.ch]; e.x = P.x + P.face * (d.hw + 118) * K; e.y = P.y - (d.hh + 34 - 22) * K + e.h * .5; e.face = -P.face; continue; }
      const a = map[e.cid];
      if(!a){ if(e.fly) e.y = e.hy + Math.sin(e.t * 2) * 20; continue; }
      const k = Math.min(1, dt * 12);
      if(Math.hypot(a[1] - e.x, a[2] - e.y) > 500){ e.x = a[1]; e.y = a[2]; } else { e.x += (a[1] - e.x) * k; e.y += (a[2] - e.y) * k; }
      e.face = a[3]; e.windup = a[4] & 1 ? .3 : 0; e.lunge = a[4] & 2 ? .2 : 0; e.stun = a[4] & 4 ? .1 : 0; e.frozen = a[4] & 16 ? .1 : 0;
      e.hp = Math.min(e.hp, a[5]); e.vx = 0; e.vy = 0; e.onGround = true;
      e.hang = a[4] & 64 ? 1 : 0; e.falling = a[4] & 128 ? 1 : 0; e.roll = a[4] & 256 ? .2 : 0; e.spin = a[4] & 512 ? .2 : 0; e.srot = a[6] || 0;
      if(e.isBoss && a.length > 7) puppetBoss(e, a);
      else if(e.lunge > 0 || e.roll > 0 || e.spin > 0 || e.falling) touchPlayer(e);
    }
    if(typeof bossShots !== 'undefined') guestBossShots(s, dt);
    // ホッチキスの たま：ホストの たまを 写す（自分に 当たった たまは もう 出さない）
    if(s && typeof eshots !== 'undefined'){
      const got = CO.shotGot || (CO.shotGot = {}), have = {}, list = s.x || [];
      for(const t of eshots){ if(t.sid){ if(t.dead) got[t.sid] = 1; else have[t.sid] = t; } }
      const live = {};
      for(const [sid, x, y, vx, dmg] of list){
        live[sid] = 1; if(got[sid]) continue;
        const t = have[sid];
        if(t){ if(Math.abs(t.x - x) > 80) t.x = x; }
        else eshots.push({ sid, x, y, vx, t: 0, dmg });
      }
      for(const t of eshots) if(t.sid && !live[t.sid] && !t.dead && now() - hm.at < 1000) t.dead = 1;
    }
  };
  const oDamage = damage;
  damage = function(e, a, dir, fromShot){
    if(CO.guest && e && e.cid !== undefined && !e.dead){
      const hp = e.hp; e.hp = 1e9;
      try{ oDamage(e, a, dir, fromShot); }finally{ e.hp = hp; }
      CO.hits.push([e.cid, a.dmg | 0, r0(a.kb || 0), r0(a.lift || 0), a.big ? 1 : 0, dir < 0 ? -1 : 1]);
      return;
    }
    return oDamage(e, a, dir, fromShot);
  };
  const oKill = kill;
  kill = function(e, dir){
    if(CO.guest && !CO._k) return;
    if(CO.on && CO.host && CO.run && e && e.cid !== undefined) CO.dead[e.cid] = dir < 0 ? -1 : 1;
    return oKill(e, dir);
  };
  function applyHits(list){
    const by = {}; for(const e of enemies) if(e.cid !== undefined) by[e.cid] = e;
    for(const [cid, dmg, kb, lift, big, dir] of list){
      const e = by[cid]; if(!e || e.dead) continue;
      oDamage(e, { dmg, kb, lift, big: !!big, stop: 0, shake: 0 }, dir, 1);
    }
  }

  // ---------- 宝箱・おり・でぐちを 共有 ----------
  CO.obj = function(k, o){ if(CO.on && CO.run && o && o.oid !== undefined) sendAll('obj', { run: CO.run, k, i: o.oid }); };
  function remoteObj(from, k, i){
    const o = objs[i]; if(!o || scene !== 'stage') return;
    const who = CO.mem[from] ? CO.mem[from].n : 'なかま';
    if(k === 'chest' && !o.open){ o.rOpen = true; toast('🎁 ' + who + ' が たからばこを あけたよ'); }
    if(k === 'cage' && !o.broken){
      o.hp = 0; o.broken = true; o.freeT = 0; rescued = true; SFX.fanfare(); shake = 16;
      for(let j = 0; j < 40; j++) parts.push(part(o.x, o.y - 80, ['#ffe27a', '#ff8a8a', '#fff'][j % 3], 600));
      banner = { t: 3.2, text: CH[o.ally].name + 'を たすけた！', sub: who + ' が おりを こわしたよ' }; dropCoins(o.x, o.y - 80, 8);
    }
    if(k === 'exit'){
      for(const c of objs){
        if(c.type === 'chest' && c.big && !c.open) c.rOpen = true;
        if(c.type === 'cage' && !c.broken){ c.broken = true; c.freeT = 0; rescued = true; }
      }
      gotWeapon = gotWeapon || !!SAVE.cleared[stageId];
      o.rOpen = true;
    }
  }
  CO.cage = o => CO.obj('cage', o);
  CO.quitNotice = () => { if(CO.on && CO.run) sendAll('left', { run: CO.run }); CO.run = null; };

  // ---------- やられても ふっかつ ----------
  CO.buddy = function(pick){ // いちばん 近い（pick='top' なら いちばん 上の）げんきな なかま
    let best = null, bd = 1e9;
    for(const m of CO.here()){ if(m.q.down) continue; const d = pick === 'top' ? m.q.y : Math.hypot(m.q.x - P.x, m.q.y - P.y); if(d < bd){ bd = d; best = m; } }
    return best;
  };
  // チョコケーキ：そばの なかまを かいふく・ふっかつ（chars_ext.js の CHX）
  if(typeof CHX !== 'undefined') CHX.net = {
    near: r => CO.here().filter(m => Math.hypot(m.q.x - P.x, m.q.y - P.y) < r).map(m => ({ id: m.id, x: m.q.x, y: m.q.y, down: !!m.q.down })),
    send: (id, d) => send(id, 'chx', Object.assign({ run: CO.run }, d)),
    // かぼちゃの つるの かべ（chars_ext.js の allWalls / pumpMsg）
    walls: () => CO.here().filter(m => m.q.vw).map(m => ({ rid: m.id, a: m.q.vw })),
    guest: () => CO.guest,
    toHost: d => { if(CO.hostId) send(CO.hostId, 'chx', Object.assign({ run: CO.run }, d)); }
  };
  CO.down = function(){
    if(P.downT > 0) return true;
    if(!CO.inRun()) return false;
    P.downT = 5; P.hp = 0; P.inv = 6; P.atk = null; dropSkewer(); P.cling = null;
    SFX.hurt(); shake = Math.max(shake, 14);
    for(let i = 0; i < 30; i++) parts.push(part(P.x, P.y - 60, i % 2 ? '#fbf8f2' : '#b97a3a', 420));
    banner = { t: 2.5, text: 'やられた！', sub: '5びょうで なかまの そばに ふっかつ' };
    return true;
  };
  function tickDown(dt){
    if(!(P && P.downT > 0)) return;
    P.downT -= dt; P.atk = null; P.inv = Math.max(P.inv, .5);
    if(P.downT <= 0 && state === 'play'){
      P.downT = 0; P.hp = Math.ceil(P.maxHp * .6); P.inv = 2;
      const b = CO.buddy();
      if(b){ P.x = b.q.x; P.y = b.q.y - 4; }
      P.vx = 0; P.vy = 0; SFX.heal();
      for(let i = 0; i < 24; i++) parts.push(Object.assign(part(P.x, P.y - 60, '#9dff9d', 300), { g: -200 }));
      banner = { t: 2, text: 'ふっかつ！', sub: 'HP が すこし もどったよ' };
    }
  }
  const oPress = press;
  press = function(id){ if(P && P.downT > 0 && id !== 'jump') return; return oPress(id); };

  // ---------- 毎フレーム ----------
  const hooks = [];
  CO.onTick = f => hooks.push(f); // ほかの しかけ（のぼるステージ など）が 使う
  const oUpdate = update;
  update = function(dt){
    if(CO.on && scene === 'stage' && state === 'play'){ tickDown(dt); tickProxies(dt); }
    oUpdate(dt);
    if(scene === 'stage' && state === 'play') for(const f of hooks) try{ f(dt); }catch(e){ console.warn(e); }
    if(CO.on && scene === 'stage'){
      CO.sendT = (CO.sendT || 0) + dt;
      if(CO.sendT >= .1){ CO.sendT = 0; sendState(); }
    }
    presence();
  };

  // ---------- なかまを かく ----------
  const noAim = () => null;
  const COLS = ['#7fd4ff', '#ffb36b', '#b9f07a'];
  const colOf = m => COLS[Math.max(0, ids().indexOf(m.id)) % COLS.length];
  CO.drawPartner = function(){
    if(scene !== 'stage') return;
    for(const m of CO.here()){
      const q = m.q, sP = P, sL = LOADOUTS, sl = lo, sA = aimRaw;
      c.save();
      try{
        P = q; LOADOUTS = [q.ld]; lo = 0; aimRaw = noAim;
        if(q.down) c.globalAlpha = .35;
        drawFighter();
      }catch(e){ console.warn(e); }
      finally{ P = sP; LOADOUTS = sL; lo = sl; aimRaw = sA; c.restore(); }
      for(const s of q.shots || []){
        c.fillStyle = s[2] === 1 ? '#ffd34d' : '#fff6d8'; c.strokeStyle = 'rgba(60,40,20,.5)'; c.lineWidth = 2;
        c.beginPath(); c.arc(s[0], s[1], s[2] === 1 ? 16 : 9, 0, 7); c.fill(); c.stroke();
      }
      const d = CH[q.ch] || { hh: 60 };
      const ty = q.y - (d.hh + 34) * 2 * K - 40;
      c.font = '900 22px "Zen Maru Gothic",sans-serif'; c.textAlign = 'center'; c.lineWidth = 6; c.strokeStyle = '#1c1a17';
      const label = q.down ? '💤 ' + m.n : m.n;
      c.strokeText(label, q.x, ty); c.fillStyle = colOf(m); c.fillText(label, q.x, ty);
      c.fillStyle = 'rgba(20,18,40,.7)'; c.fillRect(q.x - 40, ty + 8, 80, 9);
      c.fillStyle = q.hp > q.maxHp * .3 ? '#3fbf6a' : '#e8413c'; c.fillRect(q.x - 39, ty + 9, 78 * Math.max(0, q.hp / (q.maxHp || 1)), 7);
    }
  };
  const oDrawUI = drawUI;
  drawUI = function(){
    oDrawUI();
    if(scene !== 'stage' || !CO.on) return;
    c.save();
    const here = CO.here();
    c.font = '900 15px "Zen Maru Gothic",sans-serif'; c.textAlign = 'left';
    let x = 290;
    for(const k of ids()){
      const m = CO.mem[k], hm = here.includes(m), q = m.q;
      const txt = '🤝 ' + m.n + (!hm ? '（ここには いないよ）' : q.down ? '（やられ中）' : '　HP ' + q.hp);
      const tw = c.measureText(txt).width + 24;
      if(x + tw > W - 200) break;
      c.fillStyle = 'rgba(20,18,40,.7)'; c.beginPath(); c.roundRect(x, 18, tw, 34, 17); c.fill();
      c.fillStyle = colOf(m); c.fillText(txt, x + 12, 41);
      x += tw + 8;
    }
    // 画面の そとに いる なかまには やじるし
    for(const m of here){
      const q = m.q, sx = (q.x - camX) * S, sy = (q.y - 60 - camY) * S;
      if(sx >= 0 && sx <= W && sy >= 0 && sy <= H) continue;
      const cx = W / 2, cy = H / 2, ang = Math.atan2(sy - cy, sx - cx);
      const mm = 60, ex = Math.max(mm, Math.min(W - mm, cx + Math.cos(ang) * W)), ey = Math.max(mm + 40, Math.min(H - mm, cy + Math.sin(ang) * H));
      c.save(); c.translate(ex, ey); c.rotate(ang);
      c.fillStyle = colOf(m); c.strokeStyle = '#1c1a17'; c.lineWidth = 3;
      c.beginPath(); c.moveTo(22, 0); c.lineTo(-12, -16); c.lineTo(-4, 0); c.lineTo(-12, 16); c.closePath(); c.fill(); c.stroke();
      c.restore();
    }
    c.restore();
  };

  // ---------- 拠点の「🤝 いっしょに」 ----------
  CO.label = () => CO.on ? '🤝 ' + CO.count() + '人で あそぶ' : '🤝 いっしょに';
  let lobby = null;
  CO.openLobby = function(){
    if(typeof SFX !== 'undefined') SFX.pop();
    start();
    closeLobby();
    lobby = TB.overlay('<div id="coBody"></div>');
    refreshLobby();
  };
  function closeLobby(){ if(lobby){ lobby.remove(); lobby = null; } }
  function refreshLobby(){
    if(!lobby) return;
    const b = lobby.querySelector('#coBody'); if(!b) return;
    let h = '<h2>🤝 いっしょに あそぶ</h2>';
    const canInvite = !CO.on || (CO.host && CO.count() < MAXN);
    if(!root){
      h += '<p>家族の あいことばを 入れると、ほかの iPad と いっしょに あそべるよ。<br><small>💾 セーブ の画面で 入れてね。</small></p>';
      b.innerHTML = h + '<div class="tbrow"><button class="tbb ok" id="coX">とじる</button></div>';
      b.querySelector('#coX').onclick = closeLobby; return;
    }
    if(CO.on){
      h += '<p><b>' + esc(names()) + '</b> と いっしょ だよ（' + CO.count() + '人）。</p>';
      h += CO.host ? '<p>冷蔵庫から ステージを えらぶと、みんな いっしょに 入るよ。</p>' : '<p>' + esc(CO.mem[CO.hostId] ? CO.mem[CO.hostId].n : 'ホスト') + ' が ステージを えらぶと、いっしょに 入るよ。<br><small>（拠点で まっていてね）</small></p>';
      h += '<p><small>てき・たからばこ・なかまの おりは みんなで いっしょ。お金は ひろった人の もの。やられても 5びょうで ふっかつ！</small></p>';
    }
    if(canInvite){
      const list = Object.keys(CO.peers).filter(k => fresh(CO.peers[k]) && !CO.mem[k]);
      if(!list.length) h += CO.on ? '<p><small>ほかに あそんでいる 家族は いないよ（' + MAXN + '人まで いっしょに あそべるよ）。</small></p>' : '<p>いま あそんでいる 家族が いないよ。</p><p><small>ほかの iPad で ゲームを ひらいてね（同じ あいことば）。ひらくと ここに 出てくるよ。' + MAXN + '人まで いっしょに あそべるよ。</small></p>';
      else {
        h += '<p>' + (CO.on ? 'もっと さそう？' : 'いっしょに あそぶ人を えらんでね（' + MAXN + '人まで）。') + '</p><div class="tbpl">';
        for(const k of list){
          const p = CO.peers[k], busy = !!p.w, wait = CO.inviting && CO.inviting[k], where = p.sc === 'stage' ? 'ステージに いるよ' : '拠点に いるよ';
          h += '<button class="tbb' + (wait ? ' pri' : '') + '" data-k="' + esc(k) + '"' + (busy ? ' disabled' : '') + '><b>' + esc(p.n) + '</b><span>' + esc(chName(p.ch)) + '・' + (busy ? 'ほかの グループで あそんでいるよ' : wait ? 'へんじを まっているよ…' : where) + '</span></button>';
        }
        h += '</div>';
      }
    } else if(CO.on && !CO.host) h += '<p><small>さそうのは ' + esc(CO.mem[CO.hostId] ? CO.mem[CO.hostId].n : 'ホスト') + ' だよ。</small></p>';
    b.innerHTML = h + '<div class="tbrow">' + (CO.on ? '<button class="tbb bad sm" id="coBye">いっしょを やめる</button>' : '') + '<button class="tbb ok" id="coX">とじる</button></div>';
    b.querySelectorAll('[data-k]').forEach(el => el.onclick = () => {
      const k = el.dataset.k; CO.inviting = CO.inviting || {}; CO.inviting[k] = 1; send(k, 'inv', { n: TB.name() || 'だれか' }); refreshLobby();
    });
    const by = b.querySelector('#coBye'); if(by) by.onclick = () => { leave(false); closeLobby(); toast('ひとりで あそぶよ'); };
    b.querySelector('#coX').onclick = closeLobby;
  }
  function askInvite(from, name){
    const ov = TB.overlay('<h2>🤝 さそわれたよ！</h2><p><b>' + esc(name) + '</b> が いっしょに あそぼうって。</p>' +
      '<div class="tbrow"><button class="tbb" id="coNo">いまは だめ</button><button class="tbb pri" id="coYes">いっしょに あそぶ！</button></div>');
    const t = setTimeout(() => { ov.remove(); }, 60000);
    ov.querySelector('#coYes').onclick = () => { clearTimeout(t); ov.remove(); if(CO.on) return; CO.joining = from; send(from, 'acc', { n: TB.name() || 'だれか' }); };
    ov.querySelector('#coNo').onclick = () => { clearTimeout(t); ov.remove(); send(from, 'no', { n: TB.name() || 'だれか' }); };
  }

  // あいことばが あれば、ひらいた ときから「いる」ことを 知らせる
  if(TB.on) setTimeout(() => { start().catch(e => console.warn('coop', e)); }, 1500);
})();
