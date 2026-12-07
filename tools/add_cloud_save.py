# ゲーム本体（プロジェクトの game/tabemono-game.html）に「家族でつながるセーブ」と iPad アプリ用のタグを足して index.html を作る。
# 使いかた: python3 tools/add_cloud_save.py <入力html> <出力index.html>
# ゲームを直したら、これで index.html を作りなおし → python3 tools/bump.py "変わったこと" → commit → push。
import sys, re

src, dst = sys.argv[1], sys.argv[2]
s = open(src, encoding='utf8').read()

def rep(old, new, what):
    global s
    if s.count(old) != 1:
        sys.exit(f'見つからない/2つ以上ある: {what} ({s.count(old)})')
    s = s.replace(old, new, 1)

HEAD = '''<!doctype html>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no,viewport-fit=cover">
<meta name="tabemono-build" content="dev">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="black">
<meta name="apple-mobile-web-app-title" content="たべもの探検隊">
<meta name="theme-color" content="#1d2140">
<link rel="manifest" href="manifest.webmanifest">
<link rel="apple-touch-icon" href="icon-180.png">
<link rel="icon" type="image/png" href="icon-192.png">
<script src="lib/firebase-app-compat.js"></script>
<script src="lib/firebase-database-compat.js"></script>
<script src="firebase-config.js?v=dev"></script>
<script src="fb-shim.js?v=dev"></script>
<title>たべもの探検隊</title>
'''
m = re.match(r'\s*<title>[^<]*</title>\n', s)
assert m, '先頭が <title> ではない'
s = HEAD + s[m.end():]

# three.js：同じフォルダの lib を先に使い、なければ cdnjs
rep('<script src="https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js"></script>',
    '<script src="lib/three-r128.min.js"></script>\n<script>window.THREE||document.write(\'<script src="https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js"><\\/script>\')</script>',
    'three.js')

# セーブのたびに TB.persist へ（データ入れかえ中は書かない）
rep("let saveT=0;function saveGame(){SAVE.money=money;try{localStorage.setItem('tabemono_save',JSON.stringify(SAVE))}catch(e){}}",
    "let saveT=0;function saveGame(){if(window.TB&&TB.locked)return;SAVE.money=money;let j='';try{j=JSON.stringify(SAVE);localStorage.setItem('tabemono_save',j)}catch(e){}if(j&&window.TB)TB.persist(j)}",
    'saveGame')

# せってい の「セーブを ぜんぶ けす」は、いまの人を はじめからにする
rep("['セーブを ぜんぶ けす',()=>{try{localStorage.removeItem('tabemono_save')}catch(e){}location.reload()},1]",
    "['セーブを ぜんぶ けす',()=>{if(window.TB&&TB.wipe)return TB.wipe();try{localStorage.removeItem('tabemono_save')}catch(e){}location.reload()},1]",
    'admin wipe')

# 拠点の右の ボタンに「💾 セーブ」
rep("pill(W-196,350,176,40,'⚙ せってい',openAdmin,{bg:'#4a4560',fs:15});",
    "pill(W-196,350,176,40,'⚙ せってい',openAdmin,{bg:'#4a4560',fs:15});if(window.TB)pill(W-196,396,176,40,'💾 セーブ',()=>{SFX.pop();TB.open()},{bg:'#2f6fd6',fs:15});",
    'save button')

open(dst, 'w', encoding='utf8').write(s)
print('ok', len(s))
