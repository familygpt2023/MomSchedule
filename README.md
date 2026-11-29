# MomSchedule

iPad常時表示用の予定表（Googleカレンダー／ToDoを読み取り専用で表示）。Renderの Web Service で動かします。

- 起動: `node server.mjs`（Node 20以上、依存パッケージなし）
- 必要な環境変数: `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` / `GOOGLE_REFRESH_TOKEN` / `ACCESS_KEY` / `TZ=Asia/Tokyo`
- 画面: `https://<サービス>.onrender.com/?key=<ACCESS_KEY>`

## 毎日タブ（くすり・体重・血圧・数独）

- 記録はiPadに保存し、サーバー（`/api/records`）にもコピーを置きます。ご家族の端末からも見られます。
- きろくのページ: `/log?key=<ACCESS_KEY>`、数独: `/sudoku?key=<ACCESS_KEY>`

## 朝のきろくメール

朝のくすり・体重・血圧の3つがそろうと、`MAIL_TO`（省略時 Mainuka33678@gmail.com）に1通送ります。
10時になってもそろわないときは、そろっていない分を書いて1通送ります。1日1通です。

Render の無料プランは SMTP が使えないため、HTTPSで送れる [Resend](https://resend.com) を使います。

1. Resend に、**宛先と同じメールアドレス（Mainuka33678@gmail.com）**で登録する（無料。登録したアドレス宛てだけ、独自ドメインなしで送れます）
2. Resend の API Keys で鍵を作る
3. Render の Environment に `RESEND_API_KEY` として登録して、再デプロイする
4. 確認: `curl -X POST "https://<サービス>.onrender.com/api/mail-test?key=<ACCESS_KEY>"` でテストメールが届く

| 環境変数 | 意味 |
|---|---|
| `RESEND_API_KEY` | Resend の鍵。無いとメールは送られません（画面と記録は動きます） |
| `MAIL_TO` | 宛先（省略時 Mainuka33678@gmail.com） |
| `MAIL_FROM` | 差出人（省略時 `母の見守り <onboarding@resend.dev>`） |
| `MAIL_DRY=1` | 送らずに、ログだけ出す（動作確認用） |
