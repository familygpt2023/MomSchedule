// 母の予定表：朝のきろくメールを送る Google Apps Script（ウェブアプリ）
// 予定表のサーバーが、件名と本文だけをここに送ってくる。パスワードや鍵はいらない。
// 宛先はこのスクリプトに固定してあるので、URLを知られても、この宛先にしか送れない。

var TO = 'Mainuka33678@gmail.com';   // 宛先（ここだけ変えれば、送り先が変わる）
var MAX_PER_DAY = 30;                // 1日に送れる上限（まちがい防止）

function doPost(e) {
  try {
    var body = JSON.parse(e.postData.contents);
    var subject = String(body.subject || '').slice(0, 120);
    var text = String(body.text || '').slice(0, 3000);
    if (!subject || !text) return out({ ok: false, error: '件名か本文が空です' });

    var props = PropertiesService.getScriptProperties();
    var today = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyy-MM-dd');
    var n = props.getProperty('day') === today ? Number(props.getProperty('count') || 0) : 0;
    if (n >= MAX_PER_DAY) return out({ ok: false, error: '1日の上限に達しました' });
    props.setProperties({ day: today, count: String(n + 1) });

    MailApp.sendEmail({ to: TO, subject: subject, body: text, name: '母の見守り' });
    return out({ ok: true });
  } catch (err) {
    return out({ ok: false, error: String(err).slice(0, 100) });
  }
}

// ブラウザでURLを開いたときの確認用（メールは送らない）
function doGet() { return out({ ok: true, info: '母の見守りメール' }); }

function out(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

// 最初に1回だけ、エディタでこの関数を実行する。メール送信の許可を出す画面が開く。
function authorize() {
  MailApp.sendEmail(TO, '【母の見守り】設定の確認', 'メール送信の許可ができました。');
}
