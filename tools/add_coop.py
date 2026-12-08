# ゲーム本体に「協力プレイ（coop.js）」の差しこみを入れる。add_cloud_save.py のあとに使う。
# 使いかた: python3 tools/add_coop.py <index.html>
# ゲーム本体は { … } の中に書かれているので、coop.js の中身を その中（さいご）に 入れる。
import sys, os
p = [a for a in sys.argv[1:] if not a.startswith('--')][0]
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
# --main：本番用。協力プレイは オーナーが OK した 版（coop_main.js、2人用）を 入れる。テスト版は coop.js（4人）。climb.js（のぼるステージ）は どちらにも 入る
MAIN = '--main' in sys.argv
coop = open(os.path.join(ROOT, 'coop_main.js' if MAIN else 'coop.js'), encoding='utf8').read()
climb = open(os.path.join(ROOT, 'climb.js'), encoding='utf8').read()  # のぼるステージは 本番にも 入れる（12/7 OK）
quit = open(os.path.join(ROOT, 'quit.js'), encoding='utf8').read()  # とちゅうで やめる（12/7 本番 OK）
# ともだちの おうちに あそびにいく（visit.js）
visit = open(os.path.join(ROOT, 'visit.js'), encoding='utf8').read()  # 本番にも 入れる（12/8 OK）
s = open(p, encoding='utf8').read()
def rep(old, new, what):
    global s
    if s.count(old) != 1: sys.exit(f'見つからない/2つ以上ある: {what} ({s.count(old)})')
    s = s.replace(old, new, 1)
# 敵：ホストは近いほうの人を ねらう。相方の iPad では ホストの 敵を まねする
rep("for(const e of enemies){\n  e.t+=dt;e.flash-=dt;",
    "const P0=P;if(window.CO&&CO.guest)CO.puppets(dt);else try{for(const e of enemies){P=P0;\n  e.t+=dt;e.flash-=dt;", 'enemy loop')
DECOY = "\n  {const _q=decoyTgt(e);if(_q)P=_q}if(e.hang){"  # ポップコーンの ぶんしん（chars_ext.js）：CO.tgt の あとで ぶんしんを ねらう
if s.count(DECOY) == 1:
    rep(DECOY, "\n  if(window.CO)P=CO.tgt(e,P0);{const _q=decoyTgt(e);if(_q)P=_q}if(e.hang){", 'enemy target')
elif s.count("\n  if(e.hang){") == 1:  # がびょうボム：真下の人に おちてくる
    rep("\n  if(e.hang){", "\n  if(window.CO)P=CO.tgt(e,P0);if(e.hang){", 'enemy target')
else:
    rep("const near=Math.abs(e.x-P.x)<VW*.75&&Math.abs(e.y-P.y)<600;",
        "if(window.CO)P=CO.tgt(e,P0);const near=Math.abs(e.x-P.x)<VW*.75&&Math.abs(e.y-P.y)<600;", 'enemy target')
if s.count("\n }\n if(PREAL){P=PREAL;PREAL=null}updMinions(dt);") == 1:  # ぶんしん：P を もとに もどす
    rep("\n }\n if(PREAL){P=PREAL;PREAL=null}updMinions(dt);", "\n }}finally{P=P0}\n if(PREAL){P=PREAL;PREAL=null}updMinions(dt);", 'enemy loop end')
else:
    rep("\n }\n updMinions(dt);", "\n }}finally{P=P0}\n updMinions(dt);", 'enemy loop end')
# やられても いっしょなら ふっかつ
rep("if(P.hp<=0&&state==='play'){state='dead'", "if(P.hp<=0&&state==='play'&&!(window.CO&&CO.down())){state='dead'", 'down')
# 相方を かく
rep("if(state!=='dead'&&!(scene==='base'&&build))drawFighter();",
    "if(state!=='dead'&&!(scene==='base'&&build))drawFighter();if(window.CO)CO.drawPartner();", 'draw partner')
# 宝箱・でぐち・おりを 共有
rep("if(o.type==='chest'&&!o.open&&near){o.open=true;o.openT=0;SFX.pop();",
    "if(o.type==='chest'&&!o.open&&(near||o.rOpen)){o.open=true;o.openT=0;SFX.pop();if(window.CO&&!o.rOpen)CO.obj('chest',o);", 'chest')
rep("if(o.type==='exit'&&near&&rescued&&gotWeapon&&state==='play'&&!enemies.some(e=>e.isBoss&&!e.dead)){state='clear';",
    "if(o.type==='exit'&&(near||o.rOpen)&&rescued&&gotWeapon&&state==='play'&&!enemies.some(e=>e.isBoss&&!e.dead)){if(window.CO&&!o.rOpen)CO.obj('exit',o);state='clear';", 'exit')
rep("if(o.hp<=0){o.broken=true;o.freeT=0;rescued=true;", "if(o.hp<=0){o.broken=true;o.freeT=0;rescued=true;if(window.CO)CO.cage(o);", 'cage')
# 拠点の ボタン
rep("if(window.TB)pill(W-196,396,176,40,'💾 セーブ',()=>{SFX.pop();TB.open()},{bg:'#2f6fd6',fs:15});",
    "if(window.TB)pill(W-196,396,176,40,'💾 セーブ',()=>{SFX.pop();TB.open()},{bg:'#2f6fd6',fs:15});if(window.CO)pill(W-196,442,176,40,CO.label(),()=>CO.openLobby(),{bg:CO.on?'#1f8a7a':'#3fa66a',fs:15});if(window.VS)pill(W-196,488,176,40,VS.label(),()=>VS.openList(),{bg:'#c98a4b',fs:15});", 'coop button')
# あそびに いっている あいだは、けんちく などの ボタンと「ぼうけんへ」「おみせ」を かくす
rep("if(!modal&&!homePick){pill(W-196,80,", "if(!modal&&!homePick&&!(window.VS&&VS.hideMenu())){pill(W-196,80,", 'visit hide menu')
rep("if(mode3==='live'&&!modal&&!homePick){const f=toScreen(", "if(mode3==='live'&&!modal&&!homePick&&!(window.VS&&VS.hideMenu())){const f=toScreen(", 'visit hide labels')
# 画面を すこし 引く（720 → 860）
# ボス：たまと ちゃくちの しょうげきは ホスト自身（P0）にも 当たる（ねらわれて いる 人は ゲストの iPad が しらべる）
if s.count("\n for(const s of bossShots){s.t+=dt;") == 1:
    rep("\n for(const s of bossShots){s.t+=dt;", "\n const PT_=P;if(window.CO&&CO.P0)P=CO.P0;for(const s of bossShots){s.t+=dt;", 'boss shots P0')
    rep("\n bossShots=bossShots.filter(s=>!s.dead)}", "\n P=PT_;bossShots=bossShots.filter(s=>!s.dead)}", 'boss shots P0 end')
    rep("if(P.onGround&&Math.abs(P.x-e.x)<280)hurtPlayer(14,Math.sign(P.x-e.x)||1);",
        "{const PT_=P;if(window.CO&&CO.P0)P=CO.P0;if(P.onGround&&Math.abs(P.x-e.x)<280)hurtPlayer(14,Math.sign(P.x-e.x)||1);P=PT_}", 'boss land P0')
# 準備画面：さそわれた人は「じゅんび OK」、さそった人は じゅんびの 人数を 見ながら しゅっぱつ
rep("pill(36,bh-78,262,60,STAGES[modal.stage||'s1'].name+'へ しゅっぱつ！',",
    "pill(36,bh-78,262,60,(window.CO&&CO.departLabel&&CO.departLabel(modal.stage||'s1'))||STAGES[modal.stage||'s1'].name+'へ しゅっぱつ！',", 'depart label')
if "const T=48,CW=30,CHT=15,VHT=720," in s:  # ゲーム本体に まだ 入っていなければ
    rep("const T=48,CW=30,CHT=15,VHT=720,", "const T=48,CW=30,CHT=15,VHT=860,", 'zoom out')
# coop.js を ゲーム本体の { } の さいごに 入れる
END = '\n}\n</script>'
i = s.rfind(END)
if i < 0 or s.count('window.__s={') != 1 or i < s.index('window.__s={'): sys.exit('ゲーム本体の おわりが 見つからない')
s = s[:i] + '\n/* ---------- 協力プレイ（coop.js） ---------- */\n' + coop + ('\n/* ---------- のぼるステージ（climb.js） ---------- */\n' + climb if climb else '') + ('\n/* ---------- とちゅうで やめる（quit.js） ---------- */\n' + quit if quit else '') + ('\n/* ---------- ともだちの おうちに あそびにいく（visit.js） ---------- */\n' + visit if visit else '') + s[i:]
open(p, 'w', encoding='utf8').write(s)
print('coop ok', len(s))
