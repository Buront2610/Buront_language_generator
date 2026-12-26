# ブロント語生成器

「私は喫茶店でいつものを頼んだ。私の怒りが頂点に達した。水が出てきたからだ。」

こんな原文で **ブロント語に変換** を押してみます。

> 俺は喫茶店でいつものを頼んだ<br>
> 俺の怒りが有頂天になった<br>
> 何故なら水が出てきたからだ

では、隣の席の **常連** にも聞いてみましょう。

> 俺は近所の喫茶店の常連だからな<br>
> 何も言わなくてもいつものが出てくる<br>
> 水だ

いつもの、出てますね。

掲示板のログに残る言い回しを使って、日本語の文章をブロント語に変換するアプリです。解析も変換も手元の PC で行います。

## 起動する

Windows では Node.js 24 と uv を用意して、このフォルダで PowerShell を開きます。初回のセットアップにはネット接続が必要です。

```powershell
.\setup.ps1
npm start
```

ブラウザーで [変換画面](http://127.0.0.1:4173/) を開いてください。次からは `start.bat` でも起動できます。通常の起動と変換はオフラインで動きます。

<details>
<summary>macOS / Linux での手動セットアップ</summary>

```sh
npm ci
uv venv --python 3.11.15 .venv
uv pip install --python .venv/bin/python --require-hashes -r services/japanese-analysis/requirements.lock.txt
npm run build
npm run build:assets
npm run diagnose
npm start
```

日本語の解析には Python 3.11 と GiNZA を使います。既存の環境を使う場合は `BURONT_PYTHON` に Python の実行ファイルを指定できます。

</details>

## 店が閉まっていたら

例文の **喫茶店** と **常連** で冒頭のやりとりを試せます。今度は **閉店** を選んで、**ブロント語に変換** を押してみてください。

> 俺は近所の喫茶店に出向いた<br>
> 俺の怒りが有頂天になった<br>
> 何故なら店が閉まっていたからだ

これで水も出ません。

同じ原文で、濃さを **標準** から **控えめ** に変えてみてください。「怒りが有頂天」のような決まった言い回しは標準以上で使います。**濃いめ** では「しかし」で始まる文など、話のつなぎ方も変わります。

結果は最大三案です。案を選んで **原文との対応・検査** を開くと、変えたところに色がつきます。**登録構文の変更箇所** や **語句の変更箇所** には、変換の手がかりになったログの用例が出ます。

- 原文は 5,000 字まで。入力後は Ctrl + Enter でも変換できます。
- 人物、数値、否定、話の順番などを保って全文を変換します。使える表現が見つからなければ原文を返します。特定の「系列」を選ぶと、その系列に出典のある表現だけを使います。
- 新しい出来事の追加や一句の創作は未対応です。API で未対応の方式を指定すると `unsupported_generation_mode` が返ります。
- ブラウザーへの入力保存は初期状態でオフです。再現資料には原文が入ります。履歴と評価を書き出すと、保存した候補や比較に使った原文も含まれます。

## 二案を読み比べる

案が二つ以上あるときは **二案を比較評価する** で、順位を伏せて読み比べられます。語り口（S）と一句としての魅力（Q）の自動採点は、評価モデルが未学習の間は `null` です。

[人間チェック](http://127.0.0.1:4173/#review) は別途用意した比較セットを読む画面です。セットがある場合だけ使えます。保存した判定はこの PC で再開できます。

## 開発用メモ

画面を変更したら `npm run build:web` を実行してブラウザーを再読み込みします。生成処理も変えたら `npm run build` の後にサーバーを再起動してください。起動しないときは `npm run diagnose` で環境を確認できます。

```sh
npm run typecheck
npm test
```

- [画面](apps/web/src) と [ローカル API](apps/server) から [日本語解析](services/japanese-analysis) と [生成処理](packages/core/engine.ts) を呼び出します。[入出力の型](packages/contracts) と [検証処理](packages/core/semantic.ts) も参照してください。
- [登録構文の実装記録](docs/construction-repair-20261002.md) と [一般文・長文の改善記録](docs/grounded-discourse-20261002.md) に、対応している表現と検証の限界をまとめています。
- フォルダ直下の `index.html` は比較・回帰テスト用の旧版です。[旧版のファイル構成](docs/legacy-readme.md#ファイル構成) も残しています。

<details>
<summary>ログや語録を更新するとき</summary>

```sh
npm run build:corpus
npm run build:quotes
npm run build:assets
```

`build:quotes` では元サイトから語録を取得し、URL、取得時刻、元データの SHA-256 を記録します。手元の別のログは `node scripts/prepare-corpora.js "path/to/burontlog.txt"` で指定できます。原文の利用条件は個別に確認してください。

</details>
