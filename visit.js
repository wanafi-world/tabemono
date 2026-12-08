// たべもの探検隊 — ともだちの おうちに あそびにいく ＋ おもてなし（お茶・おかし）
// tools/add_coop.py が coop.js の あとに ゲーム本体の { } の中へ 入れる（本体の 変数・関数を そのまま 使う）。
//
// ながれ：
//   あそびにいく人（ゲスト）が 拠点の「🏠 あそびにいく」→ 家族の 名前を えらぶ → 'vreq'
//   その家の人（ホスト）に「ピンポーン」→ いれてあげる → 'vok'（家の データ SAVE.h3 と なかまの いばしょ）
//   ゲストは ホストの 家を 自分の 画面に つくって 歩ける（自分の セーブは さわらない。けんちく・家具・ぼうけんは かくす）
//   ホストは「🍵 おもてなし」で お茶や おかしを 出す（ゲストの ちかくの テーブルに のる）→ 'vsrv'
//   ゲストが タップして たべる → 'veat' → ホストが みんなに 'vgone'。たべると つぎの ぼうけんで HP が ふえる
// Firebase：fam/<家族ID>/<ROOM>/vs/<id> = { h:どの家（ホストの id）, x, z, f, m, k:キャラ, n:名前, t }  ← いっしょに いる人の いばしょ（1秒に5回）
//           合図は coop.js の co/<push>（CO.send / CO.ext）を 使う
(function(){
  'use strict';
  const CO = window.CO, TB = window.TB;
  if(!CO || !CO.send || !CO.ext || !TB || !TB.rtdb) return;
  if(typeof goBase !== 'function' || typeof loadH3 !== 'function' || typeof assignRes3 !== 'function' || typeof b3Tap !== 'function') return;
  const MAXG = 3, VPROTO = 1;
  const now = () => Date.now();
  const esc = TB.esc || (t => String(t));
  const toast = (t, ms) => CO.toast ? CO.toast(t, ms) : say(t);
  const myName = () => TB.name() || 'だれか';
  const chOk = k => (typeof CH !== 'undefined' && CH[k]) ? k : 'bread';
  const r2 = v => Math.round(v * 100) / 100;

  const VS = window.VS = {
    on: false, host: null, hostN: '', enterAt: 0, res: [], // ゲスト：いま あそびに きている 家
    guests: {},  // ホスト：{ id: { n, at } }
    pos: {},     // vs/<id> の さいごの ようす
    av: {},      // 画面に かく ほかの人 { id: { k, n, x, z, tx, tz, face, mv, t, obj } }
    items: {},   // おかし { id: { it, x, y, z, to, g, t } }
    fl: [],      // ふわっと 出る もじ
    pend: null,  // 'vreq' の へんじまち { to, n, t }
  };
  VS.hosting = () => !VS.on && Object.keys(VS.guests).length > 0;
  VS.house = () => VS.on ? VS.host : VS.hosting() ? CO.me : null;

  // ---------- おかしの しゅるい ----------
  const TREATS = {
    tea:     { n: 'おちゃ', e: '🍵' },
    juice:   { n: 'ジュース', e: '🧃' },
    milk:    { n: 'ホットミルク', e: '🥛' },
    cookie:  { n: 'クッキー', e: '🍪' },
    pudding: { n: 'プリン', e: '🍮' },
    dango:   { n: 'おだんご', e: '🍡' },
    candy:   { n: 'あめ', e: '🍬' },
    senbei:  { n: 'おせんべい', e: '🍘' },
  };
  const TABLEK = ['table', 'rtable', 'lowtbl', 'kotatsu', 'desk', 'bench'];
  function treatMesh(k){
    const g = new THREE.Group();
    const plate = () => g.add(at(cyl(.22, .19, .03, '#fbf8f2'), 0, .015, 0));
    if(k === 'tea'){ g.add(at(cyl(.2, .2, .025, '#fbf8f2'), 0, .013, 0)); g.add(at(cyl(.12, .09, .17, '#fffdf6'), 0, .11, 0)); g.add(at(cyl(.108, .108, .012, '#8fb84a'), 0, .19, 0)); }
    else if(k === 'juice'){ g.add(at(cyl(.09, .08, .27, '#ffa63a'), 0, .135, 0)); const s = at(box(.025, .22, .025, '#e8413c'), .04, .3, 0); s.rotation.z = -.3; g.add(s); }
    else if(k === 'milk'){ g.add(at(cyl(.11, .11, .2, '#f5c6a0'), 0, .1, 0)); g.add(at(cyl(.1, .1, .012, '#fffdf6'), 0, .2, 0)); g.add(at(box(.05, .12, .04, '#f5c6a0'), .13, .1, 0)); }
    else if(k === 'cookie'){ plate(); for(const [x, z, y] of [[-.08, -.04, .045], [.08, -.03, .045], [0, .07, .045], [0, 0, .075]]){ g.add(at(cyl(.075, .075, .03, '#d9a35b'), x, y, z)); g.add(at(sph(.016, '#5b3a1e'), x + .02, y + .018, z)); g.add(at(sph(.014, '#5b3a1e'), x - .025, y + .018, z + .02)); } }
    else if(k === 'pudding'){ plate(); g.add(at(cyl(.08, .11, .15, '#f7d460'), 0, .105, 0)); g.add(at(cyl(.081, .081, .025, '#8a4a1a'), 0, .19, 0)); g.add(at(sph(.035, '#e8413c'), 0, .23, 0)); }
    else if(k === 'dango'){ plate(); g.add(at(box(.46, .016, .016, '#d9b88a'), 0, .06, 0)); [['#f6a6b8', -.12], ['#fffdf6', 0], ['#9cd67a', .12]].forEach(([c2, x]) => g.add(at(sph(.065, c2), x, .075, 0))); }
    else if(k === 'candy'){ plate(); [['#ff7fb0', -.07, -.03], ['#7fc8ff', .08, .04]].forEach(([c2, x, z]) => { g.add(at(sph(.06, c2), x, .07, z)); for(const s of [-1, 1]){ const w = at(cyl(.045, .005, .07, c2, 10), x + s * .09, .07, z); w.rotation.z = s * Math.PI / 2; g.add(w); } }); }
    else if(k === 'senbei'){ plate(); g.add(at(cyl(.12, .12, .025, '#c98a4b'), -.04, .045, 0)); g.add(at(cyl(.12, .12, .025, '#b97a3b'), .05, .07, .02)); g.add(at(box(.07, .006, .14, '#24382a'), .05, .085, .02)); }
    g.scale.setScalar(2.2);
    return g;
  }

  // ---------- つなぐ（coop.js の root を 使う） ----------
  let listening = false, myRef = null;
  function root(){ return CO.ref && CO.ref(); }
  function listen(){
    const r = root(); if(listening || !r) return; listening = true;
    myRef = r.child('vs/' + CO.me);
    myRef.onDisconnect().remove();
    window.addEventListener('pagehide', () => { try{ myRef.remove(); }catch(e){} });
    const vs = r.child('vs');
    const on = s => { if(s.key === CO.me) return; const v = s.val(); if(!v || typeof v !== 'object') return; VS.pos[s.key] = Object.assign({ at: now() }, v); };
    vs.on('child_added', on); vs.on('child_changed', on);
    vs.on('child_removed', s => { delete VS.pos[s.key]; });
  }
  const send = (to, ty, d) => CO.send(to, ty, d);
  const sendGuests = (ty, d, but) => { for(const k in VS.guests) if(k !== but) send(k, ty, d); };

  // ---------- 家を 入れかえる（自分の セーブは さわらない） ----------
  function showHouse(h){
    const mine = SAVE.h3;
    try{ SAVE.h3 = JSON.parse(JSON.stringify(h)); loadH3(); } finally { SAVE.h3 = mine; }
    if(typeof buildLot === 'function') buildLot();
    rebuildHouse(); detectRooms3(); rebuildFurn();
    if(typeof applyCutaway === 'function') applyCutaway();
  }
  function dropSprite(o){ if(o && o.obj && R3){ R3.charG.remove(o.obj.sp, o.obj.sh); o.obj = null; } }
  // あそびに いっている あいだは、ホストの なかまが その家に いる（自分の なかま・へやの きろくは さわらない）
  const oAssign = assignRes3;
  assignRes3 = function(){
    if(!VS.on) return oAssign.apply(this, arguments);
    const old = residents;
    residents = (VS.res || []).filter(r => r && CH[r[0]]).map(([k, x, z]) => {
      const prev = old.find(o => o.k === k);
      const ch = prev || { k, face: 1, t: 0, path: [], wait: 2, x, z };
      const rr = typeof cellRoom !== 'undefined' && cellRoom.get(Math.floor(x) + ',' + Math.floor(z));
      ch.room = rr && rr.ok ? rr : null; ch.home = !!ch.room;
      if(!prev){ ch.x = x; ch.z = z; }
      return ch;
    });
    for(const o of old) if(!residents.includes(o)) dropSprite(o);
  };
  function houseInfo(){ return { h: SAVE.h3, res: residents.map(r => [r.k, r2(r.x), r2(r.z)]), n: myName(), k: SAVE.ch, vp: VPROTO }; }

  // ---------- ゲスト：あそびにいく ----------
  function enter(host, d){
    if(!R3 || scene !== 'base') return;
    VS.pend = null;
    endHosting('out');
    clearItems(); clearAv();
    if(typeof homePick !== 'undefined' && homePick && typeof endHomePick === 'function') endHomePick();
    if(mode3 !== 'live'){ if(mode3 === 'build' || mode3 === 'buy') exitMode3(); mode3 = 'live'; b3 = null; }
    modal = null;
    for(const r of residents) dropSprite(r);
    residents = [];
    VS.on = true; VS.host = host; VS.hostN = d.n || 'ともだち'; VS.res = d.res || []; VS.enterAt = now();
    showHouse(d.h);
    P3.x = LOTW + 2.5; P3.z = LOTD / 2 + 2.5; P3.path = [];
    cam3.tx = LOTW - 2; cam3.tz = LOTD / 2 + 2;
    held.clear(); joy = null;
    banner = { t: 3.5, text: VS.hostN + ' の おうち', sub: 'おじゃまします！' };
    if(typeof SFX !== 'undefined' && SFX.fanfare) SFX.fanfare();
    sendPos(true);
  }
  // あそびを おえる（家は goBase で 自分のに もどす）
  function cleanupVisit(){
    if(!VS.on) return;
    VS.on = false; VS.host = null; VS.res = [];
    clearItems(); clearAv();
    for(const r of residents) dropSprite(r);
    residents = [];
    try{ if(myRef) myRef.remove(); }catch(e){}
  }
  VS.goHome = function(why){
    if(!VS.on) return;
    const h = VS.host;
    if(why !== 'quiet') send(h, 'vbye', { n: myName() });
    cleanupVisit();
    goBase();
    if(why && why !== 'quiet') banner = { t: 3, text: 'おうちに かえったよ', sub: why };
  };
  const oGoBase = goBase;
  goBase = function(){ if(VS.on){ const h = VS.host; send(h, 'vbye', { n: myName() }); cleanupVisit(); } return oGoBase.apply(this, arguments); };
  // あそびに いっている あいだは、家の データを 自分の セーブに 書かない
  const oSaveH3 = saveH3;
  saveH3 = function(){ if(VS.on) return; const r = oSaveH3.apply(this, arguments); if(VS.hosting()) houseChanged(); return r; };
  let hcT = null;
  function houseChanged(){ clearTimeout(hcT); hcT = setTimeout(() => { if(VS.hosting()) sendGuests('vh', houseInfo()); }, 800); }

  // おうちの リスト
  let lob = null;
  VS.openList = function(){
    if(typeof SFX !== 'undefined') SFX.pop();
    CO.start(); listen();
    closeList();
    lob = TB.overlay('<div id="vsBody"></div>');
    refreshList();
    lob._iv = setInterval(refreshList, 1500);
  };
  function closeList(){ if(lob){ clearInterval(lob._iv); lob.remove(); lob = null; } }
  function refreshList(){
    if(!lob) return;
    const b = lob.querySelector('#vsBody'); if(!b) return;
    let h = '<h2>🏠 ともだちの おうちに あそびにいく</h2>';
    if(!root()){
      h += '<p>家族の あいことばを 入れると、ほかの iPad の おうちに あそびに いけるよ。<br><small>💾 セーブ の画面で 入れてね。</small></p>';
    } else {
      const list = Object.keys(CO.peers).filter(k => CO.peers[k] && now() - CO.peers[k].at < 20000);
      if(!list.length) h += '<p>いま ゲームを ひらいている 家族が いないよ。</p><p><small>ほかの iPad で ゲームを ひらいてね（同じ あいことば）。ひらくと ここに 出てくるよ。</small></p>';
      else {
        h += '<p>どの おうちに いく？（その iPad で「いれてあげる」を おすと 入れるよ）</p><div class="tbpl">';
        for(const k of list){
          const p = CO.peers[k], adv = p.sc === 'stage', wait = VS.pend && VS.pend.to === k;
          h += '<button class="tbb' + (wait ? ' pri' : '') + '" data-k="' + esc(k) + '"' + (adv ? ' disabled' : '') + '><b>🏠 ' + esc(p.n) + ' の おうち</b><span>' + (adv ? 'いまは ぼうけん中だよ' : wait ? 'ピンポーン… へんじを まっているよ' : 'あそびに いく！') + '</span></button>';
        }
        h += '</div>';
      }
    }
    h += '<div class="tbrow"><button class="tbb ok" id="vsX">とじる</button></div>';
    if(b._h === h) return; // かわらない ときは かきなおさない（タップが きえないように）
    b._h = h; b.innerHTML = h;
    b.querySelectorAll('[data-k]').forEach(el => el.onclick = () => {
      const k = el.dataset.k;
      VS.pend = { to: k, n: CO.peers[k] ? CO.peers[k].n : 'ともだち', t: now() };
      send(k, 'vreq', { n: myName(), k: SAVE.ch, vp: VPROTO });
      if(typeof SFX !== 'undefined') SFX.pop();
      refreshList();
    });
    b.querySelector('#vsX').onclick = closeList;
  }

  // ---------- ホスト：おきゃくさん ----------
  function ding(){
    try{ if(typeof AC !== 'undefined' && AC && typeof tone === 'function'){ const t = AC.currentTime; tone(t, .45, 'sine', 784, 784, .35); tone(t + .38, .8, 'sine', 622, 622, .35); } }catch(e){}
  }
  function hostBusy(){
    if(VS.on) return 'out';
    if(scene !== 'base' || state !== 'play' || !R3) return 'adv';
    if(Object.keys(VS.guests).length >= MAXG) return 'full';
    return null;
  }
  function askDoor(from, d){
    ding();
    const ov = TB.overlay('<h2>🔔 ピンポーン！</h2><p><b>' + esc(d.n || 'ともだち') + '</b> が あそびに きたよ！</p>' +
      '<div class="tbrow"><button class="tbb" id="vsNo">いまは だめ</button><button class="tbb pri" id="vsYes">🏠 いれてあげる！</button></div>');
    const t = setTimeout(() => { ov.remove(); send(from, 'vno', { n: myName(), why: 'late' }); }, 40000);
    ov.querySelector('#vsYes').onclick = () => {
      clearTimeout(t); ov.remove();
      const why = hostBusy(); if(why){ send(from, 'vno', { n: myName(), why }); return; }
      listen();
      VS.guests[from] = { n: d.n || 'ともだち', at: now() };
      send(from, 'vok', houseInfo());
      toast('🏠 ' + (d.n || 'ともだち') + ' が あそびに きたよ！「🍵 おもてなし」で おちゃや おかしを だしてあげよう', 5000);
      sendPos(true);
    };
    ov.querySelector('#vsNo').onclick = () => { clearTimeout(t); ov.remove(); send(from, 'vno', { n: myName(), why: 'no' }); };
  }
  function dropGuest(k, msg){
    const g = VS.guests[k]; if(!g) return;
    delete VS.guests[k];
    for(const id in VS.items) if(VS.items[id].to === k){ removeItem(id); sendGuests('vgone', { id }); }
    if(msg) toast(g.n + ' が ' + msg, 3500);
    if(!VS.hosting()){ clearAv(); try{ if(myRef) myRef.remove(); }catch(e){} }
  }
  function endHosting(why){
    if(!VS.hosting()) return;
    sendGuests('vend', { n: myName(), why });
    for(const k of Object.keys(VS.guests)) delete VS.guests[k];
    clearItems(); clearAv();
    try{ if(myRef) myRef.remove(); }catch(e){}
  }
  VS.endHosting = endHosting;

  // おもてなし：出す
  let srvN = 0, lastSrv = 0;
  function spotFor(gid){
    const p = gid === CO.me ? { x: P3.x, z: P3.z } : (VS.av[gid] || VS.pos[gid]);
    if(!p) return null;
    const gx = p.tx !== undefined ? p.tx : p.x, gz = p.tz !== undefined ? p.tz : p.z;
    // ちかくの テーブル
    let best = null, bd = 4.2;
    for(const o of H3.fu){
      if(!TABLEK.includes(o.k)) continue;
      const f = fpOf(o), cx = o.x + f.w / 2, cz = o.z + f.d / 2, d = Math.hypot(cx - gx, cz - gz);
      if(d < bd){ bd = d; best = o; }
    }
    if(best){
      const f = fpOf(best), cx = best.x + f.w / 2, cz = best.z + f.d / 2;
      let top = .9;
      try{ const g = R3.furnG.children.find(q => q.userData.furn === best); if(g) top = new THREE.Box3().setFromObject(g).max.y; }catch(e){}
      const on = Object.values(VS.items).filter(it => Math.hypot(it.x - cx, it.z - cz) < 1.2).length;
      const a = on * 2.1 + Math.atan2(gz - cz, gx - cx), rr = on ? Math.min(f.w, f.d) * .28 : Math.min(f.w, f.d) * .18;
      return { x: r2(cx + Math.cos(a) * rr), y: r2(top), z: r2(cz + Math.sin(a) * rr), tbl: 1 };
    }
    // テーブルが ない ときは、足もとの おぼんに
    const n = Object.values(VS.items).filter(it => it.to === gid).length;
    const a = n * 1.3 + .6;
    return { x: r2(gx + Math.cos(a) * 1.0), y: 0, z: r2(gz + Math.sin(a) * 1.0), tbl: 0 };
  }
  function serve(it, to){
    if(!VS.hosting() || !TREATS[it]) return;
    const list = to === '*' ? Object.keys(VS.guests) : [to];
    let n = 0;
    for(const gid of list){
      if(!VS.guests[gid]) continue;
      if(Object.values(VS.items).filter(x => x.to === gid).length >= 4){ toast(VS.guests[gid].n + ' の まえは もう いっぱいだよ'); continue; }
      const sp = spotFor(gid); if(!sp) continue;
      const id = CO.me.slice(0, 4) + (++srvN) + now().toString(36).slice(-3);
      const d = { id, it, x: sp.x, y: sp.y, z: sp.z, tray: sp.tbl ? 0 : 1, to: gid, tn: VS.guests[gid].n };
      addItem(d); sendGuests('vsrv', d); n++;
    }
    if(n){ lastSrv = now(); if(typeof SFX !== 'undefined' && SFX.pop) SFX.pop(); fl(P3.x, P3.z, 'どうぞ ' + TREATS[it].e); }
  }
  let menu = null;
  VS.openMenu = function(){
    if(!VS.hosting()) return;
    if(typeof SFX !== 'undefined') SFX.pop();
    if(menu) menu.remove();
    const gs = Object.keys(VS.guests);
    let h = '<h2>🍵 おもてなし</h2><p>なにを だす？（' + (gs.length > 1 ? 'えらんだ 人の ちかくの テーブルに のるよ' : esc(VS.guests[gs[0]].n) + ' の ちかくの テーブルに のるよ') + '）</p>';
    if(gs.length > 1){
      h += '<div class="tbrow" id="vsTo"><button class="tbb pri sm" data-to="*">みんなに</button>' + gs.map(k => '<button class="tbb sm" data-to="' + esc(k) + '">' + esc(VS.guests[k].n) + '</button>').join('') + '</div>';
    }
    h += '<div class="tbpl" style="display:grid;grid-template-columns:repeat(4,1fr);gap:8px">' + Object.keys(TREATS).map(k => '<button class="tbb" data-it="' + k + '" style="font-size:30px;padding:10px 4px"><b>' + TREATS[k].e + '</b><span>' + TREATS[k].n + '</span></button>').join('') + '</div>';
    h += '<div class="tbrow"><button class="tbb bad sm" id="vsEnd">またね（おわりにする）</button><button class="tbb ok" id="vsMx">とじる</button></div>';
    menu = TB.overlay(h);
    let to = '*';
    const mark = () => menu.querySelectorAll('[data-to]').forEach(e => e.classList.toggle('pri', e.dataset.to === to));
    menu.querySelectorAll('[data-to]').forEach(e => e.onclick = () => { to = e.dataset.to; mark(); });
    menu.querySelectorAll('[data-it]').forEach(e => e.onclick = () => { serve(e.dataset.it, gs.length > 1 ? to : gs[0]); });
    menu.querySelector('#vsMx').onclick = () => { menu.remove(); menu = null; };
    menu.querySelector('#vsEnd').onclick = () => { menu.remove(); menu = null; endHosting('bye'); toast('またね！ おきゃくさんは おうちに かえったよ'); };
  };

  // ---------- おかしの 3D ----------
  function itemG(){ if(!R3.visitG){ R3.visitG = new THREE.Group(); R3.sc.add(R3.visitG); } return R3.visitG; }
  function addItem(d){
    if(!R3 || !TREATS[d.it] || VS.items[d.id]) return;
    const g = new THREE.Group(), m = treatMesh(d.it);
    g.add(m);
    if(d.tray){ g.add(at(box(.85, .04, .6, '#c98a4b'), 0, .02, 0)); m.position.y = .04; }
    g.position.set(d.x, d.y, d.z);
    g.traverse(o => { o.userData.visitItem = d.id; });
    itemG().add(g);
    VS.items[d.id] = Object.assign({}, d, { g, t: 0 });
    fl(d.x, d.z, '✨', d.y + .6);
  }
  function removeItem(id){ const it = VS.items[id]; if(!it) return; if(R3 && R3.visitG){ R3.visitG.remove(it.g); freeTree(it.g); } delete VS.items[id]; }
  function clearItems(){ for(const id of Object.keys(VS.items)) removeItem(id); }
  function myItems(){ return Object.values(VS.items).filter(it => it.to === CO.me); }
  function eat(id){
    const it = VS.items[id]; if(!it || it.to !== CO.me || it.eating) return;
    it.eating = true;
    send(VS.host, 'veat', { id, n: myName() });
    removeItem(id);
    SAVE.vtreat = Math.min(3, (SAVE.vtreat | 0) + 1); saveGame();
    if(typeof SFX !== 'undefined' && SFX.heal) SFX.heal();
    fl(P3.x, P3.z, 'おいしい！ 💕', 2.3);
    toast(TREATS[it.it].e + ' ' + TREATS[it.it].n + ' を いただきました！　つぎの ぼうけんで HP +' + (SAVE.vtreat * 10) + '（さいだい +30）', 4000);
  }
  function eatNearest(){
    const l = myItems(); if(!l.length) return;
    l.sort((a, b) => Math.hypot(a.x - P3.x, a.z - P3.z) - Math.hypot(b.x - P3.x, b.z - P3.z));
    goEat(l[0]);
  }
  function goEat(it){
    if(Math.hypot(it.x - P3.x, it.z - P3.z) < 2.2){ eat(it.id); return; }
    if(typeof walkTo === 'function') walkTo(Math.floor(it.x), Math.floor(it.z), () => eat(it.id));
    else toast('もっと ちかくに いってね');
  }
  function fl(x, z, txt, y){ VS.fl.push({ x, z, y: y || 2.2, txt, t: 0 }); if(VS.fl.length > 12) VS.fl.shift(); }

  // ---------- 合図 ----------
  CO.ext.vreq = (from, d) => {
    listen();
    const why = hostBusy();
    if(why){ send(from, 'vno', { n: myName(), why }); return; }
    if(VS.guests[from]){ send(from, 'vok', houseInfo()); return; }
    askDoor(from, d);
  };
  CO.ext.vok = (from, d) => {
    if(!VS.pend || VS.pend.to !== from) return;
    if(scene !== 'base' || state !== 'play'){ send(from, 'vbye', { n: myName() }); VS.pend = null; return; }
    closeList();
    listen();
    enter(from, d);
  };
  CO.ext.vno = (from, d) => {
    if(!VS.pend || VS.pend.to !== from) return;
    VS.pend = null; refreshList();
    const n = d.n || 'ともだち';
    toast(d.why === 'adv' ? n + ' は いま ぼうけん中みたい' : d.why === 'out' ? n + ' は いま おでかけ中みたい' : d.why === 'full' ? n + ' の おうちは いま いっぱい（' + MAXG + '人まで）' : d.why === 'late' ? n + ' は いま いないみたい' : n + ' は いまは だめ みたい', 3500);
  };
  CO.ext.vbye = (from) => { if(VS.guests[from]) dropGuest(from, 'かえったよ。またね！'); };
  CO.ext.vend = (from, d) => {
    if(!VS.on || VS.host !== from) return;
    VS.goHome(d.why === 'adv' ? (d.n || 'ともだち') + ' が ぼうけんに でかけたよ' : d.why === 'out' ? (d.n || 'ともだち') + ' が おでかけ したよ' : 'またね！');
  };
  CO.ext.vh = (from, d) => { if(VS.on && VS.host === from && d.h){ VS.res = d.res || []; showHouse(d.h); } };
  CO.ext.vsrv = (from, d) => {
    if(!VS.on || VS.host !== from) return;
    addItem(d);
    if(d.to === CO.me){
      if(typeof SFX !== 'undefined' && SFX.coin) SFX.coin();
      toast(VS.hostN + ' が ' + TREATS[d.it].e + ' ' + TREATS[d.it].n + ' を だしてくれたよ！　タップして いただきます', 3500);
    }
  };
  CO.ext.veat = (from, d) => {
    const it = VS.items[d.id]; if(!VS.guests[from] || !it || it.to !== from) return;
    removeItem(d.id);
    sendGuests('vgone', { id: d.id, by: from, it: it.it }, from);
    fl(it.x, it.z, '💕', (it.y || 0) + .8);
    toast(VS.guests[from].n + ' が ' + TREATS[it.it].e + ' を おいしいって！', 2600);
    if(typeof SFX !== 'undefined' && SFX.heal) SFX.heal();
  };
  CO.ext.vgone = (from, d) => {
    if(!VS.on || VS.host !== from) return;
    const it = VS.items[d.id]; if(it) fl(it.x, it.z, '💕', (it.y || 0) + .8);
    removeItem(d.id);
  };

  // ---------- いばしょを 送る ----------
  let posT = 0, lastPos = '', lastPosAt = 0;
  function sendPos(force){
    const h = VS.house(); if(!h || !myRef || !P3) return;
    const d = { h, x: r2(P3.x), z: r2(P3.z), f: P3.face || 1, m: P3.path && P3.path.length ? 1 : 0, k: SAVE.ch, n: myName(), vp: VPROTO };
    const k = JSON.stringify(d);
    if(!force && k === lastPos && now() - lastPosAt < 3000) return;
    lastPos = k; lastPosAt = now();
    d.t = firebase.database.ServerValue.TIMESTAMP;
    myRef.set(d).catch(() => {});
  }

  // ---------- ほかの人を かく ----------
  function clearAv(){ for(const id of Object.keys(VS.av)){ dropSprite(VS.av[id]); delete VS.av[id]; } }
  function tickAv(dt){
    const h = VS.house();
    const want = {};
    if(h) for(const id in VS.pos){ const p = VS.pos[id]; if(id !== CO.me && p.h === h && now() - p.at < 15000 && (VS.on || VS.guests[id])) want[id] = p; }
    for(const id of Object.keys(VS.av)) if(!want[id]){ dropSprite(VS.av[id]); delete VS.av[id]; }
    if(!R3 || scene !== 'base') return;
    for(const id in want){
      const p = want[id], k = chOk(p.k);
      let a = VS.av[id];
      if(!a || a.k !== k){ if(a) dropSprite(a); a = VS.av[id] = { k, x: p.x, z: p.z, tx: p.x, tz: p.z, face: p.f || 1, t: 0, mv: false, obj: null }; }
      a.n = p.n || 'ともだち'; a.tx = p.x; a.tz = p.z; a.face = p.f || a.face;
      const dx = a.tx - a.x, dz = a.tz - a.z, d = Math.hypot(dx, dz);
      if(d > 8){ a.x = a.tx; a.z = a.tz; } else { const k2 = Math.min(1, dt * 7); a.x += dx * k2; a.z += dz * k2; }
      a.mv = d > .05 || !!p.m; a.t += dt;
      placeChar(a, a.x, a.z, a.t, a.face, a.mv);
    }
  }

  // ---------- 毎フレーム ----------
  const oUpdate = update;
  update = function(dt){
    oUpdate(dt);
    try{ tick(dt); }catch(e){ console.warn('visit', e); }
  };
  function tick(dt){
    // ステージに 入ったら おしまい
    if(scene !== 'base'){
      if(VS.on){ cleanupVisit(); try{ loadH3(); }catch(e){} }
      if(VS.hosting()) endHosting('adv');
    }
    if(VS.pend && now() - VS.pend.t > 45000){ toast((VS.pend.n || 'ともだち') + ' から へんじが なかったよ（ゲームが ふるいときは ひらきなおしてね）', 4000); VS.pend = null; refreshList(); }
    if(VS.on){
      hintT = 30;
      const hp = VS.pos[VS.host];
      const seen = hp ? hp.at : VS.enterAt;
      if(now() - Math.max(seen, VS.enterAt) > 25000 || (!CO.peers[VS.host] && now() - VS.enterAt > 15000)){ VS.goHome((VS.hostN || 'ともだち') + ' が いなくなったみたい'); return; }
    }
    if(VS.hosting()){
      for(const k of Object.keys(VS.guests)){
        const p = VS.pos[k], g = VS.guests[k];
        if(p && p.h === CO.me) g.at = Math.max(g.at, p.at);
        if(now() - g.at > 25000) dropGuest(k, 'かえったみたい');
      }
    }
    if(VS.house()){ posT += dt; if(posT >= .2){ posT = 0; sendPos(); } }
    if(scene === 'base' && R3){
      tickAv(dt);
      for(const id in VS.items){ const it = VS.items[id]; it.t += dt; const m = it.g.children[0]; if(m){ m.rotation.y = Math.sin(it.t * 1.6) * .25; } if(it.t < .5) it.g.scale.setScalar(.3 + it.t * 1.4); else it.g.scale.setScalar(1); }
    } else if(Object.keys(VS.av).length) clearAv();
    for(const f of VS.fl) f.t += dt;
    VS.fl = VS.fl.filter(f => f.t < 1.8);
  }

  // ---------- タップ ----------
  const oTap = b3Tap;
  b3Tap = function(x, y){
    if(R3 && scene === 'base' && mode3 === 'live' && R3.visitG && Object.keys(VS.items).length){
      const hit = pickAt(x, y, R3.visitG.children)[0];
      if(hit){
        const id = hit.object.userData.visitItem, it = VS.items[id];
        if(it && VS.on){ if(it.to === CO.me) goEat(it); else toast('それは ' + (it.tn || 'ともだち') + ' の だよ'); return; }
        if(it && !VS.on){ toast(TREATS[it.it].e + ' ' + (it.tn || 'おきゃくさん') + ' に だしたよ'); return; }
      }
    }
    if(VS.on) return; // あそびに いっている あいだは、冷蔵庫・おみせ・なかまの へや えらびは できない（あるくのは スティック）
    return oTap.apply(this, arguments);
  };

  // ---------- 画面の ボタン・名前 ----------
  VS.hideMenu = () => VS.on; // add_coop.py が けんちく などの ボタンと ぼうけんへ/おみせ の ラベルを かくすのに 使う
  VS.label = () => '🏠 あそびにいく';
  const oDraw = drawBase3UI;
  drawBase3UI = function(){
    oDraw.apply(this, arguments);
    if(!R3 || scene !== 'base' || mode3 === 'map') return;
    c.save();
    // なまえ
    c.textAlign = 'center'; c.lineWidth = 5; c.strokeStyle = '#1c1a17';
    for(const id in VS.av){
      const a = VS.av[id]; if(!a.obj) continue;
      const s = toScreen(a.x, 1.95, a.z);
      c.font = '900 16px "Zen Maru Gothic",sans-serif';
      const lab = (VS.on && id === VS.host ? '🏠 ' : '') + a.n;
      c.strokeText(lab, s.x, s.y); c.fillStyle = VS.on && id === VS.host ? '#ffe27a' : '#7fd4ff'; c.fillText(lab, s.x, s.y);
    }
    for(const f of VS.fl){
      const s = toScreen(f.x, f.y + f.t * .8, f.z);
      c.globalAlpha = Math.max(0, Math.min(1, (1.8 - f.t) * 2));
      c.font = '900 22px "Zen Maru Gothic",sans-serif';
      c.strokeText(f.txt, s.x, s.y); c.fillStyle = '#fff'; c.fillText(f.txt, s.x, s.y);
    }
    c.globalAlpha = 1;
    if(VS.on && mode3 === 'live'){
      // 上の おしらせ
      const t = '🏠 ' + VS.hostN + ' の おうちに あそびに きているよ';
      c.font = '900 17px "Zen Maru Gothic",sans-serif';
      const w = c.measureText(t).width + 36;
      c.fillStyle = 'rgba(28,26,40,.82)'; c.beginPath(); c.roundRect(W / 2 - w / 2, 58, w, 40, 20); c.fill();
      c.fillStyle = '#ffe27a'; c.fillText(t, W / 2, 85);
      c.restore();
      if(!modal){
        pill(W - 196, 80, 176, 52, '🏠 おうちに かえる', () => { if(typeof SFX !== 'undefined') SFX.pop(); VS.goHome('ただいま！'); }, { bg: '#e8541c', fs: 17, ring: '#fffdf6' });
        const mi = myItems();
        if(mi.length) pill(W / 2 - 130, H - 92, 260, 64, TREATS[mi[0].it].e + ' いただきます！' + (mi.length > 1 ? '（' + mi.length + '）' : ''), eatNearest, { bg: '#e86a9a', fs: 21, ring: '#fffdf6' });
      }
      return;
    }
    c.restore();
    if(VS.hosting() && mode3 === 'live' && !modal){
      const gs = Object.keys(VS.guests).map(k => VS.guests[k].n).join('・');
      c.save(); c.font = '900 16px "Zen Maru Gothic",sans-serif'; c.textAlign = 'center';
      const t = '🏠 おきゃくさん：' + gs, w = c.measureText(t).width + 36;
      c.fillStyle = 'rgba(28,26,40,.82)'; c.beginPath(); c.roundRect(W / 2 - w / 2, 58, w, 38, 19); c.fill();
      c.fillStyle = '#7fd4ff'; c.fillText(t, W / 2, 83); c.restore();
      pill(W / 2 - 120, H - 92, 240, 64, '🍵 おもてなし', VS.openMenu, { bg: '#3fa66a', fs: 22, ring: '#fffdf6' });
    }
  };

  // ---------- たべたら つぎの ぼうけんで HP アップ ----------
  if(typeof newRun === 'function'){
    const oNewRun = newRun;
    newRun = function(){
      const r = oNewRun.apply(this, arguments);
      const n = Math.min(3, SAVE.vtreat | 0);
      if(n > 0 && typeof P !== 'undefined' && P){
        P.maxHp += n * 10; P.hp += n * 10; SAVE.vtreat = 0; saveGame();
        setTimeout(() => toast('🍵 おもてなし パワー！ HP +' + (n * 10), 3500), 600);
      }
      return r;
    };
  }

  if(TB.on) setTimeout(() => { try{ listen(); }catch(e){} }, 2500);
})();
