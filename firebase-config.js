// Firebase の住所。いまは「いきもの採集 3D」と同じデータベースを使う（塩がちがうので家族IDが別になり、データはまざらない）。
// たべもの探検隊用に新しく作ったら、下の2つを書きかえる。空にすると、ゲームはこの iPad の中だけにセーブする。
window.FIREBASE_CONFIG = {
  projectId: "ikimono3d",
  databaseURL: "https://ikimono3d-default-rtdb.asia-southeast1.firebasedatabase.app"
};
