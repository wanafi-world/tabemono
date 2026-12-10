// テスト版（/test/）か ?debug のときだけ、エラーを 画面の 上に 赤い わくで 出す（古い iPad で 黒い画面になる原因さがし用）
(function(){
  var on = /\/test\//.test(location.pathname) || /[?&]debug/.test(location.search);
  if(!on) return;
  var box = null, n = 0, seen = {};
  function show(t){
    if(n >= 8 || seen[t]) return; seen[t] = 1; n++;
    var add = function(){
      if(!box){
        box = document.createElement('div');
        box.style.cssText = 'position:fixed;left:6px;right:6px;top:6px;z-index:99999;background:#b00020;color:#fff;font:13px/1.35 monospace;padding:8px 10px;border-radius:8px;white-space:pre-wrap;word-break:break-all;max-height:60vh;overflow:auto;-webkit-user-select:text;user-select:text';
        box.textContent = '⚠ エラー（この画面を しゃしんに とって おくってね）\n' + navigator.userAgent + '\n' + screen.width + 'x' + screen.height + ' dpr' + (window.devicePixelRatio||1) + '\n';
        var x = document.createElement('button'); x.textContent = '×'; x.style.cssText = 'position:absolute;right:4px;top:2px;background:none;border:0;color:#fff;font-size:20px';
        x.onclick = function(){ box.style.display = 'none'; }; box.appendChild(x);
        document.body.appendChild(box);
      }
      box.appendChild(document.createTextNode('\n• ' + t));
    };
    if(document.body) add(); else document.addEventListener('DOMContentLoaded', add);
  }
  window.addEventListener('error', function(e){
    if(e && e.target && e.target !== window && (e.target.src || e.target.href)){ show('よみこめない: ' + (e.target.src || e.target.href)); return; }
    var f = String(e.filename || '').split('/').pop();
    show((e.message || 'error') + ' @' + f + ':' + e.lineno + ':' + e.colno + (e.error && e.error.stack ? '\n  ' + String(e.error.stack).split('\n').slice(0, 4).join('\n  ') : ''));
  }, true);
  window.addEventListener('unhandledrejection', function(e){
    var r = e && e.reason; show('promise: ' + (r && (r.stack || r.message) || r));
  });
  var ce = console.error, cw = console.warn;
  console.error = function(){ try{ show('console.error: ' + [].map.call(arguments, function(a){ return a && a.stack || a && a.message || String(a); }).join(' ')); }catch(_){} return ce.apply(console, arguments); };
  console.warn = function(){ try{ var s = [].map.call(arguments, function(a){ return a && a.stack || a && a.message || String(a); }).join(' '); if(/fail|error|webgl|context/i.test(s)) show('console.warn: ' + s); }catch(_){} return cw.apply(console, arguments); };
  // WebGL が つかえるか
  try{ var c = document.createElement('canvas'); var g = c.getContext('webgl2') || c.getContext('webgl'); if(!g) show('WebGL が つかえない'); else c = null; }catch(e){ show('WebGL しらべ: ' + e.message); }
})();
