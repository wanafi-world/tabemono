// たべもの探検隊 — 家族でつながるセーブ（Firebase Realtime Database）・プレイヤーの名前ごとのセーブ・「新しいゲームがあるよ」。
// ゲーム本体は saveGame() のたびに window.TB.persist(JSONの文字) を呼ぶだけ。読みこみは localStorage('tabemono_save') のまま。
// データを入れかえるときは localStorage に書いてからページを読みなおす。
//
// データの形（Firebase）：
//   fam/<家族ID>/m/<sid> = { name, money, clear, chars, savedAt, v, del? }   ← 一覧用の小さい情報
//   fam/<家族ID>/s/<sid> = { json, savedAt, name, v }                         ← セーブ全体（JSON 文字列）
// この iPad の中（localStorage）：
//   tabemono_save いま遊んでいるセーブ / tabemono_at その時こく / tabemono_slot sid / tabemono_slotname 名前
//   tabemono_s_<sid> 各プレイヤーの写し {name,json,savedAt} / tabemono_family あいことば
(function(){
  'use strict';
  // テスト版は window.TB_CFG = { prefix:'tabemonot', cloud:'t', room:'room_t', seedFrom:'tabemono' } で、本番とセーブを分ける
  const TCFG = window.TB_CFG || {};
  const P = TCFG.prefix || 'tabemono';
  const CS = TCFG.cloud || '';
  const K = { save: P+'_save', at: P+'_at', slot: P+'_slot', name: P+'_slotname', fam: 'tabemono_family', fresh: P+'_fresh', seen: P+'_seen_build' };
  const SALT = 'tabemono-family:';
  const MAX_LEN = 2000000;
  const DEBOUNCE = 15000;
  const cfg = window.FIREBASE_CONFIG;
  let rtdb = null;
  try{
    if(cfg && cfg.databaseURL && window.firebase){ firebase.initializeApp(cfg); rtdb = firebase.database(); }
  }catch(e){ console.warn('firebase init failed', e); rtdb = null; }

  // ---------- 小さな道具 ----------
  const lg = k => { try{ return localStorage.getItem(k); }catch(e){ return null; } };
  const ls = (k, v) => { try{ localStorage.setItem(k, v); return true; }catch(e){ return false; } };
  const lr = k => { try{ localStorage.removeItem(k); }catch(e){} };
  async function sha256(s){
    const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
    return Array.from(new Uint8Array(b)).map(x=>x.toString(16).padStart(2,'0')).join('');
  }
  const norm = s => String(s||'').normalize('NFKC').trim().replace(/\s+/g,'').toLowerCase();
  const withTimeout = (p, ms) => new Promise((res, rej)=>{
    const t = setTimeout(()=>rej(new Error('timeout')), ms);
    p.then(v=>{ clearTimeout(t); res(v); }, e=>{ clearTimeout(t); rej(e); });
  });
  const newSid = () => 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const hhmm = t => { if(!t) return ''; const d = new Date(t); return (d.getMonth()+1) + '/' + d.getDate() + ' ' + d.getHours() + ':' + String(d.getMinutes()).padStart(2,'0'); };
  const esc = t => String(t).replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
  function sum(json){ // セーブの中身から、見せる数字をとりだす
    let o = null; try{ o = JSON.parse(json); }catch(e){}
    if(!o || typeof o !== 'object') return { money: 0, clear: 0, chars: 1 };
    return { money: o.money|0, clear: o.cleared ? Object.keys(o.cleared).length : 0, chars: Array.isArray(o.chars) ? o.chars.length : 1 };
  }
  const sumText = (m, at) => '🪙' + (m.money|0) + '・クリア ' + (m.clear|0) + '・なかま ' + (m.chars|0) + (at ? '・' + hhmm(at) : '');

  // このファイルはゲームより先に読まれる。ゲームが動きだす前の「この iPad にセーブがあったか」をおぼえておく。
  // テスト版を はじめて ひらいたときは、本番の セーブを 写して はじめる
  if(TCFG.seedFrom && !lg(K.save) && !lg(K.slot)){
    const F = TCFG.seedFrom, j = lg(F + '_save');
    if(j){ ls(K.save, j); ls(K.at, lg(F + '_at') || String(Date.now())); if(lg(F + '_slot')){ ls(K.slot, lg(F + '_slot')); ls(K.name, lg(F + '_slotname') || ''); } }
  }
  const HAD_LOCAL = !!lg(K.save);
  const copyKey = sid => P + '_s_' + sid;
  function readCopy(sid){ try{ const o = JSON.parse(lg(copyKey(sid)) || 'null'); return o && o.json ? o : null; }catch(e){ return null; } }
  function localCopies(){
    const out = {};
    try{
      for(let i = 0; i < localStorage.length; i++){
        const k = localStorage.key(i);
        if(k && k.startsWith(P + '_s_')){ const sid = k.slice(P.length + 3); const o = readCopy(sid); if(o) out[sid] = o; }
      }
    }catch(e){}
    return out;
  }

  // ---------- 見た目 ----------
  const css = document.createElement('style');
  css.textContent = `
.tbov{position:fixed;inset:0;z-index:300;display:flex;align-items:center;justify-content:center;padding:16px;background:rgba(20,18,40,.72);font-family:"Zen Maru Gothic","Hiragino Maru Gothic ProN",sans-serif;font-weight:700;color:#1b1a18;-webkit-user-select:none;user-select:none}
.tbp{font-family:"Zen Maru Gothic","Hiragino Maru Gothic ProN",sans-serif;font-weight:700;color:#1b1a18;width:min(560px,100%);max-height:100%;overflow:auto;-webkit-overflow-scrolling:touch;touch-action:pan-y;background:#fffdf6;border:4px solid #1b1a18;border-radius:22px;padding:18px 20px;box-shadow:0 10px 0 rgba(0,0,0,.25);text-align:center}
.tbp h2{color:#1b1a18;margin:0 0 10px;font-size:24px;font-weight:900}
.tbp p{margin:6px 0;font-size:16px;line-height:1.6}
.tbp small{color:#6b5a4a}
.tbrow{display:flex;gap:10px;justify-content:center;flex-wrap:wrap;margin-top:12px}
.tbb{font:inherit;font-weight:900;font-size:18px;min-height:52px;padding:8px 18px;border-radius:16px;border:3px solid #1b1a18;background:#f3e7d3;color:#1b1a18;box-shadow:0 4px 0 rgba(0,0,0,.25);cursor:pointer}
.tbb:active{transform:translateY(3px);box-shadow:0 1px 0 rgba(0,0,0,.25)}
.tbb.pri{background:#2f6fd6;color:#fff}.tbb.ok{background:#3fa66a;color:#fff}.tbb.bad{background:#c0392b;color:#fff}.tbb.sm{font-size:15px;min-height:42px;padding:6px 12px}
.tbb:disabled{opacity:.5}
.tbpl{display:flex;flex-direction:column;gap:8px;margin-top:10px}
.tbpl .tbb{display:flex;align-items:center;justify-content:space-between;gap:10px;text-align:left}
.tbpl .tbb span{font-size:14px;font-weight:700;opacity:.85}
.tbin{font:inherit;font-size:22px;padding:10px 12px;border-radius:12px;border:3px solid #1b1a18;width:min(100%,360px);background:#fff;color:#1b1a18;-webkit-user-select:text;user-select:text;touch-action:auto}
.tbmsg{color:#c0392b;min-height:24px;margin-top:6px}
.tbst{font-size:14px;color:#4a4560;background:#f3e7d3;border-radius:12px;padding:8px 10px;margin:8px 0}
.tbsec{border-top:2px dashed #c7b9a8;margin-top:12px;padding-top:8px}
.tbcard{position:fixed;left:50%;top:calc(10px + env(safe-area-inset-top,0px));transform:translateX(-50%);z-index:290;width:min(440px,calc(100% - 24px));text-align:left}
.tbcard li{color:#1b1a18}.tbcard ul{margin:8px 0 4px;padding-left:20px;font-size:15px;line-height:1.6}
`;
  (document.head || document.documentElement).appendChild(css);
  function overlay(html, z){
    const ov = document.createElement('div'); ov.className = 'tbov'; if(z) ov.style.zIndex = z;
    ov.innerHTML = '<div class="tbp">' + html + '</div>';
    // ゲームのキー・タッチに流さない
    ['keydown','keyup','keypress','pointerdown','pointerup','touchstart','touchend','wheel'].forEach(t=>ov.addEventListener(t, e=>e.stopPropagation()));
    document.body.appendChild(ov);
    return ov;
  }
  const whenBody = () => new Promise(r => document.body ? r() : document.addEventListener('DOMContentLoaded', () => r(), { once: true }));

  // ---------- 家族のあいことば ----------
  function askFamily(){
    return new Promise(res=>{
      const ov = overlay('<h2>🔑 家族の あいことば</h2>'+
        '<p>家族の iPad どうしで セーブを つなぐための「あいことば」を 入れてね。<br><b>どの iPad にも 同じ あいことば</b>を 入れると、同じ セーブで あそべるよ。</p>'+
        '<p><small>6文字いじょう。家族だけが 知っている ことばに してね。あとから 💾セーブ の画面で 変えられるよ。</small></p>'+
        '<input class="tbin" id="tbFam" maxlength="60" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false">'+
        '<div class="tbmsg" id="tbFamMsg"></div>'+
        '<div class="tbrow"><button class="tbb pri" id="tbFamOk">✅ これにする</button><button class="tbb sm" id="tbFamSkip">あとで（この iPad だけに セーブ）</button></div>');
      const inp = ov.querySelector('#tbFam'), msg = ov.querySelector('#tbFamMsg');
      ov.querySelector('#tbFamOk').onclick = ()=>{
        const v = norm(inp.value);
        if(v.length < 6){ msg.textContent = '6文字いじょうに してね'; return; }
        ls(K.fam, v); ov.remove(); res(v);
      };
      ov.querySelector('#tbFamSkip').onclick = ()=>{ ov.remove(); res(null); };
      setTimeout(()=>{ try{ inp.focus(); }catch(e){} }, 50);
    });
  }
  let famP = null;
  function ready(){
    if(!rtdb) return Promise.resolve(null);
    if(!famP) famP = (async()=>{
      await whenBody();
      let v = lg(K.fam);
      if(!v) v = await askFamily();
      if(!v){ setStatus('skip'); return null; }
      const fid = await sha256(SALT + v);
      if(st.s === 'wait0') setStatus('ok');
      return fid;
    })();
    return famP;
  }

  // ---------- ようす ----------
  let st = { s: rtdb ? 'wait0' : 'off', at: 0 };
  function setStatus(s, at){ st = { s, at: at || st.at }; const el = document.getElementById('tbStatus'); if(el) el.textContent = statusText(); }
  function statusText(){
    switch(st.s){
      case 'off':  return '📱 この iPad の 中だけに セーブしているよ。';
      case 'skip': return '📱 この iPad の 中だけに セーブしているよ（あいことばが まだだよ）。';
      case 'wait0':return '☁️ 家族の セーブに つないでいるよ…';
      case 'ok':   return st.at ? '✅ クラウドに セーブずみ（' + hhmm(st.at) + '）' : '✅ 家族の セーブに つながっているよ。';
      case 'send': return '☁️ セーブを 送っているよ…';
      case 'err':  return '⏳ いまは 送れなかったよ。あとで もう一度 送るね。';
      case 'big':  return '⚠️ セーブが 大きすぎて クラウドに 送れないよ。';
    }
    return '';
  }

  // ---------- クラウドの読み書き ----------
  const cloudAt = {};
  async function cloudList(){
    const fid = await ready(); if(!fid) return null;
    try{
      const s = await withTimeout(rtdb.ref('fam/' + fid + '/' + CS + 'm').get(), 15000);
      const out = {}; s.forEach(c => { const v = c.val(); if(v && typeof v === 'object'){ out[c.key] = v; cloudAt[c.key] = v.savedAt || 0; } });
      if(st.s === 'err' || st.s === 'wait0') setStatus('ok');
      return out;
    }catch(e){ console.warn('list failed', e); setStatus('err'); return null; }
  }
  async function cloudGet(sid){
    const fid = await ready(); if(!fid) return null;
    try{
      const s = await withTimeout(rtdb.ref('fam/' + fid + '/' + CS + 's/' + sid).get(), 15000);
      const v = s.val(); if(!v || !v.json) return null;
      cloudAt[sid] = v.savedAt || 0;
      if(st.s === 'err' || st.s === 'wait0') setStatus('ok');
      return v;
    }catch(e){ console.warn('get failed', e); setStatus('err'); return null; }
  }
  // 送る（15秒まとめ送り＋とじる瞬間にすぐ）
  let pending = null, timer = null, sending = null;
  function queue(now){
    const sid = lg(K.slot); if(!rtdb || !sid) return Promise.resolve();
    const json = lg(K.save); if(!json) return Promise.resolve();
    const at = +lg(K.at) || Date.now();
    if(cloudAt[sid] === at) return Promise.resolve();
    pending = { sid, json, at, name: lg(K.name) || '' };
    if(now) return flush();
    if(!timer) timer = setTimeout(()=>{ timer = null; flush(); }, DEBOUNCE);
    return Promise.resolve();
  }
  function flush(){
    if(timer){ clearTimeout(timer); timer = null; }
    if(!rtdb || !pending) return sending || Promise.resolve();
    if(sending) return sending.then(()=>flush());
    sending = (async()=>{
      const fid = await ready(); if(!fid){ pending = null; return; }
      const o = pending; pending = null;
      if(cloudAt[o.sid] === o.at) return;
      if(o.json.length > MAX_LEN){ setStatus('big'); return; }
      const m = sum(o.json);
      const up = {};
      up[CS + 's/' + o.sid] = { json: o.json, savedAt: o.at, name: o.name, v: 1 };
      up[CS + 'm/' + o.sid] = { name: o.name, money: m.money, clear: m.clear, chars: m.chars, savedAt: o.at, v: 1 };
      setStatus('send');
      try{
        await withTimeout(rtdb.ref('fam/' + fid).update(up), 20000);
        cloudAt[o.sid] = o.at;
        setStatus('ok', Date.now());
      }catch(e){
        console.warn('save failed', e);
        if(!pending) pending = o;
        setStatus('err');
        if(!timer) timer = setTimeout(()=>{ timer = null; flush(); }, 30000);
      }
    })().finally(()=>{ sending = null; });
    return sending;
  }
  async function cloudRemove(sid){
    const fid = await ready(); if(!fid) return;
    const at = Date.now();
    try{
      await withTimeout(rtdb.ref('fam/' + fid).update({ [CS + 's/' + sid]: null, [CS + 'm/' + sid]: { del: true, savedAt: at, v: 1 } }), 20000);
      cloudAt[sid] = at;
    }catch(e){ console.warn('remove failed', e); setStatus('err'); }
  }
  document.addEventListener('visibilitychange', ()=>{ if(document.visibilityState === 'hidden') queue(true); });
  window.addEventListener('pagehide', ()=>{ queue(true); });

  // ---------- ゲームから呼ばれる ----------
  const TB = window.TB = { on: !!rtdb, locked: false, cfg: TCFG, rtdb, fid: () => ready(), name: () => lg(K.name) || '', slot: () => lg(K.slot) || '', overlay, esc };
  TB.persist = function(json){
    if(TB.locked) return;
    const at = Date.now();
    ls(K.at, String(at));
    const sid = lg(K.slot); if(!sid) return;
    ls(copyKey(sid), JSON.stringify({ name: lg(K.name) || '', json, savedAt: at }));
    queue(false);
  };
  TB.flush = () => queue(true);
  // せってい の「セーブを ぜんぶ けす」：いまの人のデータを はじめから にする（クラウドの古いデータを読みこまない）
  TB.wipe = function(){
    TB.locked = true;
    lr(K.save); ls(K.at, String(Date.now())); ls(K.fresh, '1');
    const sid = lg(K.slot); if(sid) lr(copyKey(sid));
    location.reload();
  };
  // データを入れかえて読みなおす
  function applyAndReload(sid, name, json, at){
    TB.locked = true;
    if(json) ls(K.save, json); else lr(K.save);
    ls(K.at, String(at || Date.now()));
    ls(K.slot, sid); ls(K.name, name);
    if(json) ls(copyKey(sid), JSON.stringify({ name, json, savedAt: at }));
    try{ sessionStorage.setItem(P + '_seen_cloud', sid + ':' + at); }catch(e){}
    setTimeout(()=>location.reload(), 150);
  }

  // ---------- プレイヤーの一覧 ----------
  async function players(){
    const cloud = await cloudList();
    const loc = localCopies();
    const out = {};
    for(const sid in loc){
      const c = loc[sid]; out[sid] = Object.assign({ sid, name: c.name, savedAt: c.savedAt || 0, local: true }, sum(c.json));
    }
    if(cloud) for(const sid in cloud){
      const m = cloud[sid];
      if(m.del){ if(out[sid]){ delete out[sid]; if(sid !== lg(K.slot)) lr(copyKey(sid)); } continue; }
      if(!out[sid] || (m.savedAt || 0) > out[sid].savedAt) out[sid] = { sid, name: m.name, savedAt: m.savedAt || 0, money: m.money, clear: m.clear, chars: m.chars, local: !!(out[sid]) };
      out[sid].cloud = true;
    }
    return { list: Object.values(out).sort((a, b) => b.savedAt - a.savedAt), cloudOk: !!cloud };
  }
  // そのプレイヤーのいちばん新しいデータ
  async function bestData(sid){
    const loc = readCopy(sid);
    const cl = await cloudGet(sid);
    if(cl && (!loc || (cl.savedAt || 0) > (loc.savedAt || 0))) return { json: cl.json, at: cl.savedAt || 0, name: cl.name || (loc && loc.name) || '' };
    if(loc) return { json: loc.json, at: loc.savedAt || 0, name: loc.name };
    return null;
  }

  // ---------- 「だれが あそぶ？」 ----------
  async function pickPlayer(opts){
    opts = opts || {};
    await whenBody();
    const ov = overlay('<h2>👤 だれが あそぶ？</h2><p id="tbPkMsg"><small>よみこんでいるよ…</small></p><div class="tbpl" id="tbPkList"></div>'+
      '<div class="tbrow"><button class="tbb ok" id="tbPkNew">＋ あたらしい人</button>' + (opts.cancel ? '<button class="tbb sm" id="tbPkX">もどる</button>' : '') + '</div>');
    if(opts.cancel) ov.querySelector('#tbPkX').onclick = () => ov.remove();
    const { list, cloudOk } = await players();
    const cur = lg(K.slot);
    const others = list.filter(p => p.sid !== cur);
    const msg = ov.querySelector('#tbPkMsg');
    const unnamed = opts.first && HAD_LOCAL;
    msg.innerHTML = (unnamed ? 'この iPad に いままでの データが あるよ。<br><b>「＋ あたらしい人」で 名前を つけると、その人の データに なるよ。</b>' : (others.length ? 'じぶんの 名前を えらんでね。' : 'はじめに 名前を 入れてね。')) +
      (rtdb && !cloudOk && st.s !== 'skip' ? '<br><small>（いまは クラウドに つながらないので、この iPad の 人だけ 出ているよ）</small>' : '');
    const box = ov.querySelector('#tbPkList');
    for(const p of others){
      const b = document.createElement('button'); b.className = 'tbb';
      b.innerHTML = '<b>' + esc(p.name || '（名前なし）') + '</b><span>' + esc(sumText(p, p.savedAt)) + '</span>';
      b.onclick = async () => {
        if(b.disabled) return; b.disabled = true;
        if(unnamed){ ov.remove(); askWhich(p); return; }
        if(cur) await queue(true).catch(()=>{});
        const d = await bestData(p.sid);
        if(!d){ b.disabled = false; b.querySelector('span').textContent = 'よみこめなかったよ。もう一度 おしてね'; return; }
        applyAndReload(p.sid, p.name || d.name, d.json, d.at);
      };
      box.appendChild(b);
    }
    ov.querySelector('#tbPkNew').onclick = () => { ov.remove(); askName(list, opts); };
  }
  // 名前のない データがある iPad で、クラウドの人をえらんだとき
  function askWhich(p){
    const loc = sum(lg(K.save)), at = +lg(K.at) || 0;
    const ov = overlay('<h2>☁️ どちらの データで あそぶ？</h2>'+
      '<p>「' + esc(p.name) + '」の データが クラウドに あるよ。<br>この iPad にも データが あるよ。<b>えらばなかった ほうは きえるよ。</b></p>'+
      '<div class="tbpl"><button class="tbb pri" id="tbWc"><b>☁️ クラウドの ' + esc(p.name) + '</b><span>' + esc(sumText(p, p.savedAt)) + '</span></button>'+
      '<button class="tbb" id="tbWl"><b>📱 この iPad の データ</b><span>' + esc(sumText(loc, at)) + '</span></button></div>');
    ov.querySelector('#tbWc').onclick = async () => {
      const d = await bestData(p.sid); if(!d){ ov.querySelector('#tbWc span').textContent = 'よみこめなかったよ'; return; }
      applyAndReload(p.sid, p.name, d.json, d.at);
    };
    ov.querySelector('#tbWl').onclick = () => {
      ov.remove();
      ls(K.slot, p.sid); ls(K.name, p.name);
      const json = lg(K.save); if(json) TB.persist(json);
      queue(true);
    };
  }
  function askName(list, opts){
    const ov = overlay('<h2>✏️ 名前を 入れてね</h2><p><small>10文字まで。ひらがなで いいよ。</small></p>'+
      '<input class="tbin" id="tbNm" maxlength="10" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false">'+
      '<div class="tbmsg" id="tbNmMsg"></div>'+
      '<div class="tbrow"><button class="tbb ok" id="tbNmOk">✅ これで はじめる</button><button class="tbb sm" id="tbNmX">もどる</button></div>');
    const inp = ov.querySelector('#tbNm'), msg = ov.querySelector('#tbNmMsg');
    ov.querySelector('#tbNmX').onclick = () => { ov.remove(); pickPlayer(opts); };
    ov.querySelector('#tbNmOk').onclick = () => {
      const name = String(inp.value || '').normalize('NFKC').trim().slice(0, 10);
      if(!name){ msg.textContent = '名前を 入れてね'; return; }
      if(list.some(p => norm(p.name) === norm(name))){ msg.textContent = 'その 名前は もう あるよ。ちがう 名前に してね'; return; }
      ov.remove();
      const sid = newSid();
      if(opts.first){
        // いま動いているゲームのデータ（いままでのデータ、または はじめから）を この人のものにする
        ls(K.slot, sid); ls(K.name, name);
        const json = lg(K.save); if(json) TB.persist(json);
        queue(true);
        toast('ようこそ、' + name + '！');
      }else{
        queue(true).catch(()=>{}).finally(() => { ls(K.fresh, '1'); applyAndReload(sid, name, null, Date.now()); });
      }
    };
    setTimeout(()=>{ try{ inp.focus(); }catch(e){} }, 50);
  }
  function toast(t){
    whenBody().then(()=>{
      const d = document.createElement('div');
      d.style.cssText = 'position:fixed;left:50%;bottom:24px;transform:translateX(-50%);z-index:310;background:rgba(28,26,23,.88);color:#fff;font:900 18px "Zen Maru Gothic",sans-serif;padding:10px 20px;border-radius:20px;pointer-events:none';
      d.textContent = t; document.body.appendChild(d); setTimeout(()=>d.remove(), 2600);
    });
  }

  // ---------- 起動したとき ----------
  async function syncCurrent(){
    const sid = lg(K.slot), name = lg(K.name) || '';
    if(lg(K.fresh)){ lr(K.fresh); queue(true); return; }
    const cl = await cloudGet(sid); if(!rtdb || !(await ready())) return;
    const localAt = +lg(K.at) || 0;
    if(cl && (cl.savedAt || 0) > localAt + 1000){
      let seen = null; try{ seen = sessionStorage.getItem(P + '_seen_cloud'); }catch(e){}
      if(seen === sid + ':' + cl.savedAt) return;
      if(!HAD_LOCAL){ applyAndReload(sid, name, cl.json, cl.savedAt); return; }
      const ov = overlay('<h2>☁️ どちらの データで あそぶ？</h2>'+
        '<p>' + esc(name) + ' の、<b>クラウドの データの ほうが あたらしい</b>よ。<br>ほかの iPad で あそんだのかな？</p>'+
        '<div class="tbpl"><button class="tbb pri" id="tbCc"><b>☁️ クラウド</b><span>' + esc(sumText(sum(cl.json), cl.savedAt)) + '</span></button>'+
        '<button class="tbb" id="tbCl"><b>📱 この iPad</b><span>' + esc(sumText(sum(lg(K.save)), localAt)) + '</span></button></div>');
      ov.querySelector('#tbCc').onclick = () => applyAndReload(sid, name, cl.json, cl.savedAt);
      ov.querySelector('#tbCl').onclick = () => {
        ov.remove();
        try{ sessionStorage.setItem(P + '_seen_cloud', sid + ':' + cl.savedAt); }catch(e){}
        const json = lg(K.save); if(json) TB.persist(json);
        queue(true);
      };
      return;
    }
    if(!cl || localAt > (cl.savedAt || 0)) queue(true);
  }
  async function boot(){
    await whenBody();
    if(!lg(K.slot)) await pickPlayer({ first: true });
    else await syncCurrent();
  }
  boot().catch(e => console.warn('boot failed', e));

  // ---------- 💾 セーブの画面 ----------
  const META = document.querySelector('meta[name="tabemono-build"]');
  const BUILD = META ? META.content : '';
  TB.open = function(){
    const name = lg(K.name) || '（名前なし）';
    const fam = rtdb ? (st.s === 'skip' ? '🔑 あいことばを 入れる' : '🔑 家族の あいことばを 変える') : '';
    const ov = overlay('<h2>💾 セーブ</h2>'+
      '<p>いま あそんでいる人：<b>' + esc(name) + '</b></p>'+
      '<div class="tbst" id="tbStatus">' + esc(statusText()) + '</div>'+
      '<div class="tbpl">'+
        '<button class="tbb pri" id="tbSw"><b>👤 プレイヤーを かえる</b></button>'+
        '<button class="tbb" id="tbDel"><b>🗑️ いらない セーブを けす</b></button>'+
        (fam ? '<button class="tbb" id="tbFm"><b>' + fam + '</b></button>' : '')+
        (BUILD ? '<button class="tbb" id="tbUp"><b>🔄 ゲームを 新しくする</b><span>セーブしてから よみなおす</span></button>' : '')+
      '</div><div id="tbDelBox"></div>'+
      '<div class="tbrow"><button class="tbb ok" id="tbX">とじる</button></div>'+
      (BUILD ? '<p><small>ばんごう ' + esc(BUILD) + '</small></p>' : ''));
    ov.querySelector('#tbX').onclick = () => ov.remove();
    queue(true);
    ov.querySelector('#tbSw').onclick = () => { ov.remove(); pickPlayer({ cancel: true }); };
    ov.querySelector('#tbDel').onclick = async () => {
      const box = ov.querySelector('#tbDelBox'); box.className = 'tbsec'; box.innerHTML = '<p><small>よみこんでいるよ…</small></p>';
      const { list } = await players(); const cur = lg(K.slot);
      const others = list.filter(p => p.sid !== cur);
      box.innerHTML = others.length ? '<p><small>2回 おすと きえるよ。この iPad と クラウドの 両方から きえるよ（いま あそんでいる人は けせないよ）。</small></p>' : '<p><small>けせる セーブは ないよ。</small></p>';
      const pl = document.createElement('div'); pl.className = 'tbpl'; box.appendChild(pl);
      for(const p of others){
        const b = document.createElement('button'); b.className = 'tbb';
        b.innerHTML = '<b>' + esc(p.name) + '</b><span>' + esc(sumText(p, p.savedAt)) + '</span>';
        b.onclick = async () => {
          if(!b.dataset.armed){ b.dataset.armed = '1'; b.classList.add('bad'); b.querySelector('span').textContent = 'もう一度 おすと きえるよ'; return; }
          b.disabled = true; lr(copyKey(p.sid)); await cloudRemove(p.sid); b.remove();
        };
        pl.appendChild(b);
      }
    };
    const fm = ov.querySelector('#tbFm');
    if(fm) fm.onclick = () => {
      if(st.s !== 'skip' && !fm.dataset.armed){ fm.dataset.armed = '1'; fm.querySelector('b').textContent = 'もう一度 おすと 変えられるよ'; return; }
      queue(true).catch(()=>{}).finally(() => { TB.locked = true; lr(K.fam); location.reload(); });
    };
    const up = ov.querySelector('#tbUp'); if(up) up.onclick = () => saveThenReload(newV);
  };

  // ---------- 新しいゲームがあるよ（version.json と比べる） ----------
  let shown = false, newV = '', newNotes = [], later = 0;
  function saveThenReload(v){
    const b = document.getElementById('tbUpd'); if(b){ b.textContent = 'セーブしてから 新しくしているよ…'; b.disabled = true; }
    const go = () => { TB.locked = true; location.replace(location.pathname + '?v=' + encodeURIComponent(v || Date.now().toString(36))); };
    withTimeout(queue(true), 8000).then(go, go);
  }
  function card(title, notes, btns){
    const old = document.getElementById('tbUpdCard'); if(old) old.remove();
    const d = document.createElement('div'); d.id = 'tbUpdCard'; d.className = 'tbp tbcard';
    const list = (notes && notes.length) ? '<ul>' + notes.map(n => '<li>' + esc(n) + '</li>').join('') + '</ul>' : '';
    d.innerHTML = '<h2 style="font-size:20px">' + esc(title) + '</h2>' + list + '<div class="tbrow" style="justify-content:flex-end"></div>';
    ['pointerdown','pointerup','touchstart','touchend'].forEach(t=>d.addEventListener(t, e=>e.stopPropagation()));
    const row = d.lastChild;
    btns.forEach(([label, cls, fn, id]) => { const b = document.createElement('button'); if(id) b.id = id; b.className = 'tbb sm ' + (cls || ''); b.textContent = label; b.onclick = () => fn(b); row.appendChild(b); });
    document.body.appendChild(d); return d;
  }
  const closeCard = () => { const c = document.getElementById('tbUpdCard'); if(c) c.remove(); };
  function showBtn(){
    if(shown || Date.now() < later) return; shown = true;
    card('🆕 新しい ゲームが あるよ', newNotes, [
      ['あとで', '', () => { closeCard(); shown = false; later = Date.now() + 10*60*1000; }],
      ['新しくする', 'pri', () => saveThenReload(newV), 'tbUpd']
    ]);
  }
  function whatsNew(j){
    const seen = lg(K.seen); ls(K.seen, BUILD);
    if(!seen || seen === BUILD || !j.notes || !j.notes.length) return;
    card('ゲームが 新しく なったよ', j.notes, [['OK', 'pri', closeCard]]);
  }
  let first = true;
  async function check(){
    if(!BUILD || BUILD === 'dev') return;
    try{
      const j = await fetch('version.json?t=' + Date.now(), { cache: 'no-store' }).then(r => r.json());
      if(j && j.v && j.v !== BUILD){ newV = j.v; newNotes = j.notes || []; showBtn(); }
      else if(j && j.v === BUILD && first){ first = false; whatsNew(j); }
    }catch(e){}
  }
  document.addEventListener('visibilitychange', () => { if(document.visibilityState === 'visible') check(); });
  setInterval(check, 5 * 60 * 1000);
  setTimeout(check, 8000);

  // ---------- 🔄 こうしんボタン（画面が かたまったとき用。HTMLなので ゲームが とまっても おせる）：本番・テスト ----------
  {
    const rb = document.createElement('button');
    rb.id = 'tbReload'; rb.textContent = '🔄';
    rb.style.cssText = 'position:fixed;left:50%;top:max(4px,env(safe-area-inset-top));transform:translateX(-50%);z-index:2147483000;width:40px;height:40px;border-radius:20px;border:2px solid rgba(255,255,255,.8);background:rgba(40,30,20,.35);font-size:20px;line-height:1;padding:0;color:#fff;-webkit-tap-highlight-color:transparent;touch-action:manipulation';
    ['pointerdown','pointerup','touchstart','touchend','mousedown','mouseup'].forEach(t => rb.addEventListener(t, e => e.stopPropagation()));
    rb.onclick = e => {
      e.stopPropagation();
      const cd = card('こうしん する？', ['画面が かたまった ときに おしてね', 'セーブしてから ゲームを よみこみなおすよ'], [
        ['やめる', '', closeCard],
        ['こうしん', 'pri', b => { b.textContent = 'セーブして こうしん中…'; b.disabled = true;
          const go = () => { TB.locked = true; location.replace(location.pathname + '?r=' + Date.now().toString(36)); };
          withTimeout(queue(true), 4000).then(go, go); }]
      ]);
      cd.style.zIndex = '2147483001'; cd.style.top = '52px';
    };
    const add = () => { if(!document.getElementById('tbReload')) document.body.appendChild(rb); };
    if(document.body) add(); else document.addEventListener('DOMContentLoaded', add);
  }
})();
