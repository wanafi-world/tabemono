# たべもの探検隊（GitHub Pages 版）

iPad で遊べる、たべものキャラの ぼうけんゲーム。

- 遊ぶ：GitHub Pages の URL を Safari で開き、「共有」→「ホーム画面に追加」。ホーム画面から開くと全画面になります。
- セーブ：はじめに「家族のあいことば」を入れると、Firebase Realtime Database にセーブが送られ、同じあいことばの iPad どうしで同じセーブが見えます（ログインなし。家族ID = SHA-256("tabemono-family:" + あいことば)）。
  - プレイヤーの名前ごとにセーブ。一覧 `fam/<家族ID>/m/<sid>`、中身 `fam/<家族ID>/s/<sid>`（JSON 文字列）。
  - この iPad の中にもすぐ保存し、クラウドへは 15秒まとめ送り＋アプリをとじる瞬間にすぐ送る。起動時に新しいほうを使う（両方にデータがあるときは聞く）。
  - データベースは「いきもの採集 3D」と同じもの（塩がちがうのでデータはまざらない）。別にしたいときは `firebase-config.js` を書きかえる。ルールは `database.rules.json`。
- 更新：ゲーム本体（プロジェクトの game/tabemono-game.html）を直したら
  1. `python3 tools/add_cloud_save.py ../game/tabemono-game.html index.html`
  2. `python3 tools/bump.py "変わったこと"`
  （協力プレイ：add_cloud_save.py のあとに `python3 tools/add_coop.py index.html --main`。--main は 本番で OK が出た coop_main.js だけを 入れる）
  3. commit → push。iPad に「🆕 新しい ゲームが あるよ」が出ます。

## テスト版（/test/）と 協力プレイ
- テスト版：`https://wanafi-world.github.io/tabemono/test/`。セーブは本番と別（この iPad の中は `tabemonot_*`、クラウドは `fam/<家族ID>/tm` と `ts`）。はじめて開くと本番のセーブを写して始まる。
- 作り方：`python3 tools/make_test.py ../game/test/tabemono-game-test.html "変わったこと"` → commit → push（test/index.html と test/version.json ができる）。
- のぼるステージ（`climb.js`、ステージID `cl`「ものさしの そら」、えんぴつの森の となり）：add_coop.py が coop.js と いっしょに 入れる。協力中は いちばん上の人から 画面ひとつぶん 下に おいていかれると ワープ。
- 協力プレイ（`coop.js`、4人まで）：`tools/add_coop.py` がゲーム本体の `{ }` の中に入れる（本体の変数を使うため）。拠点の「🤝 いっしょに」で同じあいことばの iPad をさそう → さそった人（ホスト）が冷蔵庫からステージを選ぶと、2台が同じ地図で始まる。
  - 敵はホストの iPad が動かし、もう1台はそのまねをする（こうげきはホストに送る）。宝箱・おり・でぐちは2人で共有。お金はひろった人のもの。やられても5秒で相方のそばにふっかつ。ボスのへやは まだひとりだけ。
  - 通信：`fam/<家族ID>/room_t/`（本番に入れたら `room`）の `p/<id>`（いる人）・`s/<id>`（1秒に10回の位置など。JSON文字列）・`co/<push>`（合図）。
