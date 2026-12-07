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
  3. commit → push。iPad に「🆕 新しい ゲームが あるよ」が出ます。
