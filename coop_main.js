// たべもの探検隊 — 協力プレイ（同じ あいことばの iPad 2台で、同じステージを いっしょに あそぶ）
// tools/add_coop.py が ゲーム本体の { } の中（さいご）に 入れる。ゲームの関数（startStage / damage / kill / update / drawUI / press）を包んで動く。
// 本体には tools/add_coop.py が、小さな差しこみ（敵のねらい・やられたとき・相方の表示・宝箱/でぐちの共有）を入れる。
//
// Firebase：fam/<家族ID>/<ROOM>/
//   p/<me> = { n:名前, ch, sc:場所, w:いっしょの相手, v, t }   ← いる人の一覧（切れたら消える）
//   s/<me> = { run, p:{自分の位置など}, e:[[敵], …], d:[たおした敵] }  ← いっしょのときだけ 1秒に10回
//   co/<push> = { to, from, ty, d, t }                         ← 合図（さそう・はじめる・こうげき・宝箱…）
(function(){
  'use strict';
  const TB = window.TB;
  if(!TB || !TB.rtdb || typeof startStage !== 'function') return;
  const db = TB.rtdb, ROOM = (TB.cfg && TB.cfg.room) || 'room', PROTO = 1;
  const me = Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-3);
  const now = () => Date.now();
  const r1 = v => Math.round(v * 10) / 10, r0 = v => Math.round(v);

  const CO = window.CO = {
    on: false, host: false, partner: null, pname: '', run: null,
    proxy: null, ps: null, psAt: 0, dead: {}, hits: [], peers: {},
    get guest(){ return this.on && !this.host && this.inRun(); },
  };
  let root = null, started = false;
  CO._dbg = (src, arg) => eval('(' + src + ')')(arg); // テスト用（ゲームの中の 変数を 見る）

  // ---------- 小さな道具 ----------
  function toast(t, ms){
    let d = document.getElementById('coToast');
    if(!d){ d = document.createElement('div'); d.id = 'coToast';
      d.style.cssText = 'position:fixed;left:50%;top:calc(64px + env(safe-area-inset-top,0px));transform:translateX(-50%);z-index:280;background:rgba(20,18,40,.88);color:#fff;font:900 18px "Zen Maru Gothic","Hiragino Maru Gothic ProN",sans-serif;padding:10px 18px;border-radius:16px;border:3px solid #ffe27a;pointer-events:none;max-width:90%;text-align:center;transition:opacity .3s';
      document.body.appendChild(d); }
    d.textContent = t; d.style.opacity = '1';
    clearTimeout(d._t); d._t = setTimeout(() => { d.style.opacity = '0'; }, ms || 3200);
  }
  const esc = TB.esc || (t => String(t));
  const chName = k => (typeof CHAR !== 'undefined' && CHAR[k] ? CHAR[k].name : k);
  const fresh = p => p && now() - p.at < 20000;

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
    pRef.on('child_removed', s => { delete CO.peers[s.key]; if(s.key === CO.partner) unpair('いなくなったよ'); refreshLobby(); });
    const coRef = root.child('co');
    // 10分より古い合図を そうじ
    try{
      const C = '-0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ_abcdefghijklmnopqrstuvwxyz';
      let k = '', n = now() - 600000; for(let i = 0; i < 8; i++){ k = C.charAt(n % 64) + k; n = Math.floor(n / 64); }
      coRef.orderByKey().endAt(k).limitToFirst(200).get().then(s => { const u = {}; s.forEach(c => { u[c.key] = null; }); if(Object.keys(u).length) coRef.update(u).catch(()=>{}); }).catch(()=>{});
    }catch(e){}
    const startKey = coRef.push().key;
    coRef.orderByKey().startAt(startKey).on('child_added', s => { const v = s.val(); if(v && v.to === me) onMsg(v); });
    presence(); setInterval(presence, 5000);
  }
  let lastPres = '';
  function presence(force){
    if(!root) return;
    if(!force && now() - (presence.chk || 0) < 500) return; presence.chk = now();
    const d = { n: TB.name() || 'だれか', ch: (typeof SAVE !== 'undefined' && SAVE.ch) || 'bread', sc: scene === 'stage' && state === 'play' ? 'stage' : 'base', w: CO.partner || '', v: PROTO };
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

  // ---------- ペア ----------
  function pair(pid, host, name){
    CO.on = true; CO.host = host; CO.partner = pid; CO.pname = name || (CO.peers[pid] && CO.peers[pid].n) || 'なかま';
    CO.ps = null; CO.proxy = null;
    if(root){ const ref = root.child('s/' + pid); CO._off && CO._off(); const h = s => onState(s.val()); ref.on('value', h); CO._off = () => ref.off('value', h); }
    presence(true); refreshLobby();
    toast('🤝 ' + CO.pname + ' と いっしょに あそぶよ！' + (host ? '　冷蔵庫から ステージを えらんでね' : '　' + CO.pname + ' が ステージを えらぶのを まってね'), 4500);
  }
  function unpair(why, quiet){
    CO.ready = false; CO.rdy = false;
    if(!CO.on) return;
    const n = CO.pname;
    if(!quiet && CO.partner) send(CO.partner, 'bye');
    CO._off && CO._off(); CO._off = null;
    CO.on = false; CO.host = false; CO.partner = null; CO.ps = null; CO.proxy = null;
    if(root) root.child('s/' + me).remove().catch(()=>{});
    presence(true); refreshLobby();
    if(why) toast(n + ' が ' + why + '。ひとりで つづけよう', 4000);
  }

  // ---------- 合図 ----------
  function onMsg(m){
    const from = m.from; let d = {}; try{ d = JSON.parse(m.d) || {}; }catch(e){}
    switch(m.ty){
      case 'inv':
        if(CO.on){ send(from, 'busy'); return; }
        askInvite(from, d.n || 'なかま'); return;
      case 'acc': if(!CO.on && CO.inviting === from){ CO.inviting = null; closeLobby(); pair(from, true, d.n); } return;
      case 'no': if(CO.inviting === from){ CO.inviting = null; toast((d.n || 'なかま') + ' は いまは あそべないみたい'); refreshLobby(); } return;
      case 'busy': if(CO.inviting === from){ CO.inviting = null; toast('いまは ほかの人と あそんでいるみたい'); refreshLobby(); } return;
    }
    if(from !== CO.partner) return;
    switch(m.ty){
      case 'bye': unpair('やめたよ', true); return;
      case 'start': joinStart(d); return;
      case 'rdy': if(CO.host){ CO.rdy = !!d.ok; if(d.ok) toast('✅ ' + CO.pname + ' の じゅんび OK！', 2500); } return;
      case 'old': toast(CO.pname + ' の iPad が ふるい ゲームの ままだよ（いっしょに 入れなかった）。むこうで ゲームを ひらきなおしてね', 6000); return;
      case 'nojoin': toast(CO.pname + ' は まだ ほかの ことを しているよ（ひとりで スタート）'); return;
      case 'hits': if(CO.host && d.run === CO.run) applyHits(d.h || []); return;
      case 'obj': if(d.run === CO.run) remoteObj(d.k, d.i); return;
      case 'chx': if(d.run === CO.run && CO.run && typeof chxMsg === 'function') chxMsg(d); return; // チョコケーキの かいふく・ふっかつ
      case 'left': if(d.run === CO.run && CO.run) toast('🏳 ' + CO.pname + ' が ステージを やめて 拠点に もどったよ', 4000); return;
    }
  }

  // ---------- ステージを いっしょに はじめる ----------
  CO.ready = false; CO.rdy = false;
  CO.departLabel = function(){
    if(!CO.on) return null;
    if(!CO.host) return CO.ready ? 'じゅんび OK ✓（まってね）' : 'じゅんび OK！';
    return 'しゅっぱつ！（じゅんび ' + (CO.rdy ? 1 : 0) + '/1）';
  };
  const oStart = startStage;
  startStage = function(id){
    const sid = typeof id === 'string' ? id : 's1';
    if(CO.on && CO.host && STAGES[sid]){
      if(STAGES[sid].boss){ CO.run = null; toast('ボスの へやは ひとりで いどもう（いっしょは まだ できないよ）', 4000); oStart(id); return; }
      const seed = 1 + Math.floor(Math.random() * 2147483000);
      srnd = seed; CO.run = seed; oStart(id); afterStart();
      send(CO.partner, 'start', { id: sid, seed, v: typeof GAME_VER !== 'undefined' ? GAME_VER : 0 });
      return;
    }
    if(CO.on && !CO.host && CO.partner){
      // さそわれた人：しゅっぱつ ＝ じゅんび OK。ホストが しゅっぱつ したら いっしょに 入る
      CO.ready = !CO.ready;
      send(CO.partner, 'rdy', { ok: CO.ready ? 1 : 0 });
      toast(CO.ready ? 'じゅんび OK！ ' + CO.pname + ' が しゅっぱつ するのを まってね（この がめんの まま）' : 'じゅんび OK を とりけしたよ', 4000);
      if(typeof SFX !== 'undefined' && SFX.pop) SFX.pop();
      return;
    }
    CO.run = null; oStart(id);
  };
  function joinStart(d){
    if(!STAGES[d.id]){ send(CO.partner, 'old', { v: typeof GAME_VER !== 'undefined' ? GAME_VER : 0 }); toast('この iPad には まだ その ステージが ないよ。ゲームを ひらきなおして あたらしく してね', 6000); return; }
    if(d.v && typeof GAME_VER !== 'undefined' && d.v !== GAME_VER) toast('ゲームの バージョンが ちがうよ（' + GAME_VER + ' と ' + d.v + '）。うまく いかない ときは 2だいとも ゲームを ひらきなおしてね', 6000);
    if(scene !== 'base' || state !== 'play'){ send(CO.partner, 'nojoin'); toast(CO.pname + ' が ' + STAGES[d.id].name + ' に 入ったよ。拠点に もどったら つぎは いっしょに 入れるよ', 4500); return; }
    closeLobby();
    srnd = d.seed; CO.run = d.seed; oStart(d.id); afterStart();
    banner = { t: 3, text: STAGES[d.id].name, sub: CO.pname + ' と いっしょに ぼうけん！' };
  }
  function afterStart(){
    CO.ready = false; CO.rdy = false;
    enemies.forEach((e, i) => { e.cid = i; });
    objs.forEach((o, i) => { o.oid = i; });
    CO.dead = {}; CO.hits = []; CO.shotGot = {}; CO.proxy = null; CO.sendT = 0;
    P.downT = 0;
    presence(true);
  }
  CO.inRun = function(){ return !!(CO.on && CO.run && scene === 'stage' && CO.ps && CO.ps.run === CO.run && now() - CO.psAt < 6000); };

  // ---------- 相方の ようす ----------
  function onState(w){
    let v = null; try{ v = w && w.j ? JSON.parse(w.j) : null; }catch(e){}
    if(!v){ CO.ps = null; return; }
    CO.ps = v; CO.psAt = now();
    if(v.run !== CO.run){ CO.proxy = null; return; }
    const p = v.p; if(!p) return;
    let q = CO.proxy;
    if(!q || q.ch !== p.ch){
      q = CO.proxy = { x: p.x, y: p.y, vx: 0, vy: 0, face: 1, onGround: true, hp: 1, maxHp: 1, st: CHAR[p.ch] || CHAR.bread, ch: p.ch, inv: 0, walk: 0, atk: null, slide: 0, w: 44, h: 100, skewer: null, cface: 1, recoil: 0 };
    }
    q.tx = p.x; q.ty = p.y; q.vx = p.vx; q.vy = p.vy; q.at = now();
    q.face = p.f; q.onGround = !!p.og; q.hp = p.hp; q.maxHp = p.mh; q.walk = p.wk; q.slide = p.sl || 0; q.cling = p.cl || null; q.cface = p.cf || 1;
    q.ld = p.ld || ['knife', 'mayo']; q.down = !!p.dn; q.dinv = p.iv || 0;
    q.shield = p.sh || 0; q.float = p.fl || 0; q.roll = p.ro || 0; q.diving = !!p.dv; q.skewer = p.sk ? { dead: false } : null;
    q.shots = p.pj || [];
    if(p.a && typeof ATK !== 'undefined' && ATK[p.a[0]]){
      const ch = ATK[p.a[0]], a = ch[p.a[1]] || ch[0];
      if(!q.atk || q.atk.w !== p.a[0] || q.atk.step !== p.a[1] || Math.abs(q.atk.t - p.a[2]) > .15) q.atk = { w: p.a[0], a, t: p.a[2], ang: p.a[3], step: p.a[1], done: true, mi: 99 };
    } else if(q.atk && !p.a) q.atk = null;
  }
  function tickProxy(dt){
    const q = CO.proxy; if(!q || !CO.inRun()) return;
    const age = Math.min(.2, (now() - q.at) / 1000);
    const gx = q.tx + q.vx * age, gy = q.ty + q.vy * age, k = Math.min(1, dt * 14);
    if(Math.hypot(gx - q.x, gy - q.y) > 600){ q.x = gx; q.y = gy; } else { q.x += (gx - q.x) * k; q.y += (gy - q.y) * k; }
    if(q.atk){ q.atk.t += dt; if(q.atk.t >= q.atk.a.dur) q.atk = null; }
    q.inv = q.down ? 1 : q.dinv; // 点めつ
  }

  // ---------- 自分の ようすを 送る ----------
  function myState(){
    const a = P.atk && P.atk.a && P.atk.a.dur ? [P.atk.w, P.atk.step || 0, r1(P.atk.t), P.atk.ang === undefined ? null : r1(P.atk.ang)] : null;
    const pj = [];
    for(const p of projs){ if(pj.length >= 10) break; pj.push([r0(p.x), r0(p.y), p.boom ? 1 : p.kind ? 2 : 0]); }
    return { x: r0(P.x), y: r0(P.y), vx: r0(P.vx), vy: r0(P.vy), f: P.face, og: P.onGround ? 1 : 0, hp: Math.max(0, Math.ceil(P.hp)), mh: P.maxHp, ch: P.ch, wk: r1(P.walk || 0),
      sl: P.slide > 0 ? r1(P.slide) : 0, cl: P.cling || 0, cf: P.cface || 1, ld: LOADOUTS[lo], dn: P.downT > 0 ? 1 : 0, iv: P.inv > 0 ? r1(P.inv) : 0,
      sh: P.shield > 0 ? r1(P.shield) : 0, fl: P.float > 0 ? 1 : 0, ro: P.roll > 0 ? 1 : 0, dv: P.diving ? 1 : 0, sk: P.skewer ? 1 : 0, a, pj };
  }
  function sendState(){
    if(!root || !CO.on || !CO.run || scene !== 'stage') return;
    const s = { run: CO.run, p: myState(), t: now() };
    if(CO.host && CO.proxy){
      const q = CO.proxy, e = [];
      for(const en of enemies){
        if(en.dead || en.cid === undefined) continue;
        if(Math.abs(en.x - q.x) > 1700 && Math.abs(en.x - P.x) > 400) continue;
        if(Math.abs(en.y - q.y) > 1100 && Math.abs(en.y - P.y) > 400) continue;
        const fl = (en.windup > 0 ? 1 : 0) | (en.lunge > 0 ? 2 : 0) | (en.stun > 0 ? 4 : 0) | (en.pin > 0 ? 8 : 0) | (en.frozen > 0 ? 16 : 0) | (en.skew ? 32 : 0) | (en.hang ? 64 : 0) | (en.falling ? 128 : 0) | (en.roll > 0 ? 256 : 0) | (en.spin > 0 ? 512 : 0);
        e.push([en.cid, r0(en.x), r0(en.y), en.face, fl, Math.max(0, Math.ceil(en.hp)), en.srot ? r1(en.srot) : 0]);
      }
      s.e = e; s.d = Object.keys(CO.dead).map(k => [+k, CO.dead[k]]);
      if(typeof eshots !== 'undefined') s.x = eshots.filter(t => !t.dead).map(t => { if(!t.sid) t.sid = CO.shotN = (CO.shotN || 0) + 1; return [t.sid, r0(t.x), r0(t.y), r0(t.vx), t.dmg | 0]; });
    }
    // Firebase は 配列や null を 形を かえて しまうので、JSON の 文字に して 送る
    root.child('s/' + me).set({ run: CO.run, j: JSON.stringify(s) }).catch(()=>{});
    if(CO.hits.length){ send(CO.partner, 'hits', { run: CO.run, h: CO.hits }); CO.hits = []; }
  }

  // ---------- 敵（相方の iPad は、ホストの 敵を まねする） ----------
  CO.tgt = function(e, P0){
    const q = CO.proxy;
    if(!q || q.down || !CO.host || !CO.inRun()) return P0;
    const d0 = Math.hypot(e.x - P0.x, e.y - P0.y) + (P0.downT > 0 ? 5000 : 0), d1 = Math.hypot(e.x - q.x, e.y - q.y);
    if(d1 >= d0) return P0;
    const t = CO.tproxy || (CO.tproxy = {});
    Object.assign(t, { x: q.x, y: q.y, vx: q.vx, vy: q.vy, face: q.face, inv: 99, slide: 0, roll: 0, st: q.st, ch: q.ch, w: 44, h: 100, hp: 1, maxHp: 1, skewer: null, onGround: q.onGround, shield: 0 });
    return t;
  };
  CO.puppets = function(dt){
    const s = CO.ps, map = {};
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
      if(e.lunge > 0 || e.roll > 0 || e.spin > 0 || e.falling) touchPlayer(e);
    }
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
      for(const t of eshots) if(t.sid && !live[t.sid] && !t.dead && now() - CO.psAt < 1000) t.dead = 1;
    }
  };
  const oDamage = damage;
  damage = function(e, a, dir, fromShot){
    if(CO.guest && e && e.cid !== undefined && !e.dead && !e.isBoss){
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
  CO.obj = function(k, o){ if(CO.on && CO.run && CO.partner && o && o.oid !== undefined) send(CO.partner, 'obj', { run: CO.run, k, i: o.oid }); };
  function remoteObj(k, i){
    const o = objs[i]; if(!o || scene !== 'stage') return;
    if(k === 'chest' && !o.open){ o.rOpen = true; toast('🎁 ' + CO.pname + ' が たからばこを あけたよ'); }
    if(k === 'cage' && !o.broken){
      o.hp = 0; o.broken = true; o.freeT = 0; rescued = true; SFX.fanfare(); shake = 16;
      for(let j = 0; j < 40; j++) parts.push(part(o.x, o.y - 80, ['#ffe27a', '#ff8a8a', '#fff'][j % 3], 600));
      banner = { t: 3.2, text: CH[o.ally].name + 'を たすけた！', sub: CO.pname + ' が おりを こわしたよ' }; dropCoins(o.x, o.y - 80, 8);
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
  CO.quitNotice = () => { if(CO.on && CO.run && CO.partner) send(CO.partner, 'left', { run: CO.run }); CO.run = null; };

  // ---------- やられても ふっかつ ----------
  // チョコケーキ：そばの なかまを かいふく・ふっかつ（chars_ext.js の CHX）
  if(typeof CHX !== 'undefined') CHX.net = {
    near: r => { const q = CO.proxy; return (q && CO.partner && CO.inRun() && Math.hypot(q.x - P.x, q.y - P.y) < r) ? [{ id: CO.partner, x: q.x, y: q.y, down: !!q.down }] : []; },
    send: (id, d) => send(id, 'chx', Object.assign({ run: CO.run }, d))
  };
  CO.down = function(){
    if(P.downT > 0) return true;
    if(!CO.inRun()) return false;
    P.downT = 5; P.hp = 0; P.inv = 6; P.atk = null; dropSkewer(); P.cling = null;
    SFX.hurt(); shake = Math.max(shake, 14);
    for(let i = 0; i < 30; i++) parts.push(part(P.x, P.y - 60, i % 2 ? '#fbf8f2' : '#b97a3a', 420));
    banner = { t: 2.5, text: 'やられた！', sub: '5びょうで ' + CO.pname + ' の そばに ふっかつ' };
    return true;
  };
  function tickDown(dt){
    if(!(P && P.downT > 0)) return;
    P.downT -= dt; P.atk = null; P.inv = Math.max(P.inv, .5);
    if(P.downT <= 0 && state === 'play'){
      P.downT = 0; P.hp = Math.ceil(P.maxHp * .6); P.inv = 2;
      const q = CO.inRun() && CO.proxy;
      if(q && !q.down){ P.x = q.x; P.y = q.y - 4; }
      P.vx = 0; P.vy = 0; SFX.heal();
      for(let i = 0; i < 24; i++) parts.push(Object.assign(part(P.x, P.y - 60, '#9dff9d', 300), { g: -200 }));
      banner = { t: 2, text: 'ふっかつ！', sub: 'HP が すこし もどったよ' };
    }
  }
  const oPress = press;
  press = function(id){ if(P && P.downT > 0 && id !== 'jump') return; return oPress(id); };

  // ---------- 毎フレーム ----------
  const oUpdate = update;
  update = function(dt){
    if(CO.on && scene === 'stage' && state === 'play'){ tickDown(dt); tickProxy(dt); }
    oUpdate(dt);
    if(CO.on && scene === 'stage'){
      CO.sendT = (CO.sendT || 0) + dt;
      if(CO.sendT >= .1){ CO.sendT = 0; sendState(); }
    }
    presence();
  };

  // ---------- 相方を かく ----------
  const noAim = () => null;
  CO.drawPartner = function(){
    const q = CO.proxy; if(!q || scene !== 'stage' || !CO.inRun()) return;
    const sP = P, sL = LOADOUTS, sl = lo, sA = aimRaw;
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
    const label = q.down ? '💤 ' + CO.pname : CO.pname;
    c.strokeText(label, q.x, ty); c.fillStyle = '#7fd4ff'; c.fillText(label, q.x, ty);
    c.fillStyle = 'rgba(20,18,40,.7)'; c.fillRect(q.x - 40, ty + 8, 80, 9);
    c.fillStyle = q.hp > q.maxHp * .3 ? '#3fbf6a' : '#e8413c'; c.fillRect(q.x - 39, ty + 9, 78 * Math.max(0, q.hp / (q.maxHp || 1)), 7);
  };
  const oDrawUI = drawUI;
  drawUI = function(){
    oDrawUI();
    if(scene !== 'stage' || !CO.on) return;
    c.save();
    const q = CO.proxy, inr = CO.inRun();
    c.font = '900 15px "Zen Maru Gothic",sans-serif'; c.textAlign = 'left';
    const txt = inr ? '🤝 ' + CO.pname + (q && q.down ? '（やられ中）' : '　HP ' + (q ? q.hp : '')) : '🤝 ' + CO.pname + '（ここには いないよ）';
    const tw = c.measureText(txt).width + 24;
    c.fillStyle = 'rgba(20,18,40,.7)'; c.beginPath(); c.roundRect(290, 18, tw, 34, 17); c.fill();
    c.fillStyle = '#7fd4ff'; c.fillText(txt, 302, 41);
    // 画面の そとに いるときは やじるし
    if(q && inr){
      const sx = (q.x - camX) * S, sy = (q.y - 60 - camY) * S;
      if(sx < 0 || sx > W || sy < 0 || sy > H){
        const cx = W / 2, cy = H / 2, ang = Math.atan2(sy - cy, sx - cx);
        const m = 60, ex = Math.max(m, Math.min(W - m, cx + Math.cos(ang) * W)), ey = Math.max(m + 40, Math.min(H - m, cy + Math.sin(ang) * H));
        c.translate(ex, ey); c.rotate(ang);
        c.fillStyle = '#7fd4ff'; c.strokeStyle = '#1c1a17'; c.lineWidth = 3;
        c.beginPath(); c.moveTo(22, 0); c.lineTo(-12, -16); c.lineTo(-4, 0); c.lineTo(-12, 16); c.closePath(); c.fill(); c.stroke();
      }
    }
    c.restore();
  };

  // ---------- 拠点の「🤝 いっしょに」 ----------
  CO.label = () => CO.on ? '🤝 ' + CO.pname : '🤝 いっしょに';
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
    if(!root){
      h += '<p>家族の あいことばを 入れると、ほかの iPad と いっしょに あそべるよ。<br><small>💾 セーブ の画面で 入れてね。</small></p>';
      b.innerHTML = h + '<div class="tbrow"><button class="tbb ok" id="coX">とじる</button></div>';
    } else if(CO.on){
      h += '<p><b>' + esc(CO.pname) + '</b> と いっしょ だよ。</p>';
      h += CO.host ? '<p>冷蔵庫から ステージを えらぶと、' + esc(CO.pname) + ' も いっしょに 入るよ。</p>' : '<p>' + esc(CO.pname) + ' が ステージを えらぶと、いっしょに 入るよ。<br><small>（拠点で まっていてね）</small></p>';
      h += '<p><small>てき・たからばこ・なかまの おりは 2人で いっしょ。お金は ひろった人の もの。やられても 5びょうで ふっかつ！</small></p>';
      b.innerHTML = h + '<div class="tbrow"><button class="tbb bad sm" id="coBye">いっしょを やめる</button><button class="tbb ok" id="coX">とじる</button></div>';
      b.querySelector('#coBye').onclick = () => { unpair(null); closeLobby(); toast('ひとりで あそぶよ'); };
    } else {
      const list = Object.keys(CO.peers).filter(k => fresh(CO.peers[k]));
      if(!list.length){
        h += '<p>いま あそんでいる 家族が いないよ。</p><p><small>もう1台の iPad で ゲームを ひらいてね（同じ あいことば）。ひらくと ここに 出てくるよ。</small></p>';
      } else {
        h += '<p>いっしょに あそぶ人を えらんでね。</p><div class="tbpl">';
        for(const k of list){
          const p = CO.peers[k], busy = !!p.w, where = p.sc === 'stage' ? 'ステージに いるよ' : '拠点に いるよ';
          h += '<button class="tbb' + (CO.inviting === k ? ' pri' : '') + '" data-k="' + esc(k) + '"' + (busy ? ' disabled' : '') + '><b>' + esc(p.n) + '</b><span>' + esc(chName(p.ch)) + '・' + (busy ? 'ほかの人と あそんでいるよ' : CO.inviting === k ? 'へんじを まっているよ…' : where) + '</span></button>';
        }
        h += '</div>';
      }
      b.innerHTML = h + '<div class="tbrow"><button class="tbb ok" id="coX">とじる</button></div>';
      b.querySelectorAll('[data-k]').forEach(el => el.onclick = () => {
        const k = el.dataset.k; CO.inviting = k; send(k, 'inv', { n: TB.name() || 'だれか' }); refreshLobby();
      });
    }
    b.querySelector('#coX').onclick = closeLobby;
  }
  function askInvite(from, name){
    const ov = TB.overlay('<h2>🤝 さそわれたよ！</h2><p><b>' + esc(name) + '</b> が いっしょに あそぼうって。</p>' +
      '<div class="tbrow"><button class="tbb" id="coNo">いまは だめ</button><button class="tbb pri" id="coYes">いっしょに あそぶ！</button></div>');
    const t = setTimeout(() => { ov.remove(); }, 60000);
    ov.querySelector('#coYes').onclick = () => { clearTimeout(t); ov.remove(); send(from, 'acc', { n: TB.name() || 'だれか' }); pair(from, false, name); };
    ov.querySelector('#coNo').onclick = () => { clearTimeout(t); ov.remove(); send(from, 'no', { n: TB.name() || 'だれか' }); };
  }

  // あいことばが あれば、ひらいた ときから「いる」ことを 知らせる
  if(TB.on) setTimeout(() => { start().catch(e => console.warn('coop', e)); }, 1500);
})();
