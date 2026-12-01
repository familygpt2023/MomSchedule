# MomSchedule

iPad常時表示用の予定表（Googleカレンダー／ToDoを読み取り専用で表示）。Renderの Web Service で動かします。

- 起動: `node server.mjs`（Node 20以上、依存パッケージなし）
- 必要な環境変数: `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` / `GOOGLE_REFRESH_TOKEN` / `ACCESS_KEY` / `TZ=Asia/Tokyo`
- 画面: `https://<サービス>.onrender.com/?key=<ACCESS_KEY>`

## 毎日タブ（くすり・体重・血圧・数独）

- 記録はiPadに保存し、サーバー（`/api/records`）にもコピーを置きます。ご家族の端末からも見られます。
- きろくのページ: `/log?key=<ACCESS_KEY>`、数独: `/sudoku?key=<ACCESS_KEY>`

## できたことのお知らせメール

次のことが記録されると、Mainuka33678@gmail.com と Ayakosv@gmail.com にメールで知らせます。

- 朝・夜・寝る前のくすり／体重／血圧／数独の完成
- 「やること」（Googleのタスク）のチェック

続けて記録したときに何通も届かないよう、最後の記録から3分たってから、まとめて1通送ります。同じことは二度送りません。
10時〜13時のあいだに、朝のくすり・体重・血圧がそろっていなければ、足りない分を書いて1通だけ送ります（直近10分に記録があるときは送りません）。

送信は Google Apps Script のウェブアプリ（`apps-script/Code.gs`）に任せます。パスワードや鍵はいりません。
宛先はスクリプトに固定してあるので、URLを知られても、その宛先にしか送れません（1日30通まで）。

1. https://script.google.com で「新しいプロジェクト」を作り、`apps-script/Code.gs` の中身を貼り付けて保存する
2. 関数 `authorize` を選んで「実行」する。許可の画面が出たら許可する（「詳細」→「安全ではないページに移動」）。確認のメールが1通届く
3. 「デプロイ」→「新しいデプロイ」→ 種類「ウェブアプリ」→ 実行ユーザー「自分」、アクセスできるユーザー「全員」→「デプロイ」。出てきた `https://script.google.com/macros/s/…/exec` をコピーする
4. Render の Environment に `MAIL_URL` として、そのURLを登録する（再デプロイされる）
5. 確認: `curl -X POST "https://<サービス>.onrender.com/api/mail-test?key=<ACCESS_KEY>"` でテストメールが届く

| 環境変数 | 意味 |
|---|---|
| `MAIL_URL` | Apps Script ウェブアプリのURL。無いとメールは送られません（画面と記録は動きます） |
| `MAIL_DRY=1` | 送らずに、ログだけ出す（動作確認用） |

宛先を変えるときは、`Code.gs` の `TO_LIST`（1つずつ「'…'」で囲み、「,」カンマで区切る。「;」は使えません）を書き換えて、「デプロイを管理」から新しいバージョンで更新します（URLは変わりません）。
