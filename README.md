# 競馬ウィンドウ（KeibaWindow）

中央競馬の日に使うものを1つの窓に並べる Windows アプリ。

- 左上：映像（YouTube などの URL を貼る。★で登録。「ブラウザで開く」で、いつものブラウザに渡せる）。
- 左下：その日の全レースと、即PATの締切（発走1分前）までの残り時間。締切の近い順。5分前で黄、2分前で赤。
- 中央：Claude の画面（予想ノートと、競馬場ごとのチャットをタブで並べる）。
- 右：即PAT。ログイン状態は保存しない（閉じると消える）。INET-ID・加入者番号・P-ARS番号だけは、Windows の暗号化で保護して保存でき、「IDを入力」で入力欄に入る。暗証番号は保存しない。

このアプリは投票の入力や購入を行わない。即PATの画面を表示するだけで、操作は本人が行う。

## 入れ方

[Releases](https://github.com/tanakasaburouta10-crypto/KeibaWindow/releases/latest) から `KeibaWindow-Setup-<版>.exe` をダウンロードして実行する。
署名のない自作アプリなので、「WindowsによってPCが保護されました」と出たら「詳細情報」→「実行」。

## 自動更新

起動時に1回、新しい版があるかを確認し、あれば裏でダウンロードする。勝手には再起動しない。
左下に「再起動して更新」ボタンが出るので、押すと新しい版に入れ替わる。押さなければ、次にアプリを閉じたときに入る。

## 作り方

```
npm ci
npm start        # 起動
```

配布用のインストーラーは GitHub Actions が作る。`package.json` の `version` を上げて main に push すると、
Windows でビルドして、その版の Release にインストーラーと更新用のファイル（`latest.yml`）を置く。

## 構成

- `main.js` … 窓、発走時刻の取得（netkeiba の開催一覧を1ページ読む）、IDの保存、自動更新
- `preload.js` … 画面側に渡す機能の窓口
- `extract.js` … 開催一覧のページからレースと発走時刻を取り出すスクリプト
- `ipatfill.js` … 即PATのログイン画面に、保存したIDを入れるスクリプト（暗証番号は入れない。ログインも押さない）
- `app/` … 画面（index.html / style.css / renderer.js）
- `test/hook.js` … 動作確認用（配布物には入らない）
- `.github/workflows/release.yml` … ビルドと公開
