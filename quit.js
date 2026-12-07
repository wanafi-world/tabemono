// たべもの探検隊 — ステージの とちゅうで やめる（🏳 ボタン → たしかめて 拠点へ。ひろった お金・かけらは もっていける）
// tools/add_coop.py が ゲーム本体の { } の中に 入れる。協力プレイ中なら なかまに「やめたよ」と しらせる（なかまは そのまま つづけられる）。
(function(){
  'use strict';
  if(typeof drawBgmBtn !== 'function' || typeof goBase !== 'function') return;
  let ov = null;
  function close(){ if(ov){ ov.remove(); ov = null; } }
  function quit(){
    close();
    if(scene !== 'stage' || state !== 'play') return;
    if(window.CO && CO.quitNotice) CO.quitNotice();
    saveGame(); SFX.pop();
    goBase();
    banner = { t: 3, text: 'ステージを やめたよ', sub: 'ひろった お金は もってかえったよ' };
  }
  function ask(){
    if(scene !== 'stage' || state !== 'play') return;
    if(window.TB && TB.overlay){
      close();
      const co = window.CO && CO.on && CO.inRun && CO.inRun();
      ov = TB.overlay('<h2>🏳 ステージを やめる？</h2><p>拠点に もどるよ。<br>ここまでに ひろった お金と かけらは もっていけるよ。</p>' +
        (co ? '<p><small>なかまは そのまま つづけられるよ。</small></p>' : '') +
        '<div class="tbrow"><button class="tbb ok" id="qtNo">つづける</button><button class="tbb bad" id="qtYes">やめて もどる</button></div>');
      ov.querySelector('#qtNo').onclick = () => { SFX.pop(); close(); };
      ov.querySelector('#qtYes').onclick = quit;
      return;
    }
    // TB が ないとき（claude.ai 版）：2回 おすと やめる
    if(ask.armed && performance.now() - ask.armed < 2500){ ask.armed = 0; quit(); return; }
    ask.armed = performance.now(); banner = { t: 2.5, text: 'もう一度 🏳 を おすと やめるよ', sub: 'ひろった お金は もっていけるよ' };
  }
  const oBgm = drawBgmBtn;
  drawBgmBtn = function(){
    oBgm();
    if(!(state === 'play' && !modal && scene === 'stage')){ close(); return; }
    const x = W - 262, y = 46, r = 21;
    c.save(); c.setTransform(DPR, 0, 0, DPR, 0, 0);
    c.fillStyle = ask.armed && performance.now() - ask.armed < 2500 ? 'rgba(192,57,43,.85)' : 'rgba(20,18,40,.55)';
    c.beginPath(); c.arc(x, y, r, 0, 7); c.fill();
    c.strokeStyle = '#fff'; c.lineWidth = 2.6; c.lineCap = 'round';
    c.beginPath(); c.moveTo(x - 7, y + 12); c.lineTo(x - 7, y - 12); c.stroke();
    c.fillStyle = '#fff'; c.beginPath(); c.moveTo(x - 6, y - 12); c.lineTo(x + 11, y - 7); c.lineTo(x - 6, y - 1); c.closePath(); c.fill();
    c.restore();
    uiBtns.push({ x: x - r - 4, y: y - r - 4, w: r * 2 + 8, h: r * 2 + 8, fn: ask });
  };
})();
