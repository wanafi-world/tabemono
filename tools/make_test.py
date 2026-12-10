# テスト版（/test/）を作る。本番とは セーブ（この iPad の中 と クラウド）・協力プレイの部屋を 分ける。
# はじめて テスト版を ひらくと、本番の セーブを 写して はじまる。
# 使いかた: python3 tools/make_test.py <テスト版のゲームhtml> "変わったこと" …
import sys, os, re, json, time, subprocess
root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
src = sys.argv[1]; notes = sys.argv[2:]
os.makedirs(os.path.join(root, 'test'), exist_ok=True)
out = os.path.join(root, 'test', 'index.html')
subprocess.run([sys.executable, os.path.join(root, 'tools', 'add_cloud_save.py'), src, out], check=True)
subprocess.run([sys.executable, os.path.join(root, 'tools', 'add_coop.py'), out], check=True)
s = open(out, encoding='utf8').read()
# ゲームの中の localStorage の名前を テスト用に
s = re.sub(r"'tabemono_(save|ver|money)'", r"'tabemonot_\1'", s)
# 上の フォルダの ファイルを 使う
for f in ['manifest.webmanifest', 'icon-180.png', 'icon-192.png', 'lib/firebase-app-compat.js', 'lib/firebase-database-compat.js', 'lib/three-r128.min.js', 'firebase-config.js', 'fb-shim.js']:
    s = s.replace(f'="{f}', f'="../{f}')
s = s.replace('<script src="../lib/firebase-app-compat.js', '<script src="../errshow.js?v=1"></script>\n<script src="../lib/firebase-app-compat.js', 1)
s = s.replace('<script src="../fb-shim.js', '<script>window.TB_CFG={prefix:"tabemonot",cloud:"t",room:"room_t",seedFrom:"tabemono"}</script>\n<script src="../fb-shim.js', 1)
s = s.replace('<title>たべもの探検隊</title>', '<title>たべもの探検隊 テスト版</title>', 1)
s = s.replace('content="たべもの探検隊">', 'content="探検隊テスト">', 1)
v = time.strftime('%Y%m%d-%H%M', time.gmtime())
s = re.sub(r'<meta name="tabemono-build" content="[^"]*">', f'<meta name="tabemono-build" content="t{v}">', s, count=1)
s = re.sub(r'src="(\.\./(?:firebase-config|fb-shim)\.js)(\?v=[^"]*)?"', lambda m: f'src="{m.group(1)}?v=t{v}"', s)
open(out, 'w', encoding='utf8').write(s)
vp = os.path.join(root, 'test', 'version.json')
if not notes:
    try: notes = json.load(open(vp, encoding='utf8')).get('notes', [])
    except Exception: notes = []
json.dump({'v': 't' + v, 'notes': notes}, open(vp, 'w', encoding='utf8'), ensure_ascii=False)
print('test ok', 't' + v, len(s))
