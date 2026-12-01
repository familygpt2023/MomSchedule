// 母の予定表：できたことのお知らせメールを送る Google Apps Script（ウェブアプリ）
// 予定表のサーバーが、件名と本文だけをここに送ってくる。パスワードや鍵はいらない。
// 宛先はこのスクリプトに固定してあるので、URLを知られても、この宛先にしか送れない。

// 宛先（ここだけ変えれば、送り先が変わる）。1つずつ「'…'」で囲み、「,」（カンマ）で区切る。「;」ではない。
var TO_LIST = [
  'Mainuka33678@gmail.com',
  'Ayakosv@gmail.com'
];
var MAX_PER_DAY = 30;   // 1日に受け付ける上限（まちがい防止）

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

    var r = sendAll(subject, text);
    // 1人でも届けば成功。全員に失敗したときだけ、エラーとして返す（サーバーが10分後にやり直す）
    return r.sent > 0 ? out({ ok: true, sent: r.sent, failed: r.failed }) : out({ ok: false, error: r.errors.join(' / ').slice(0, 150) });
  } catch (err) {
    return out({ ok: false, error: String(err).slice(0, 100) });
  }
}

// 1人ずつ送る（1つの宛先がまちがっていても、ほかの人には届く）
function sendAll(subject, text) {
  var sent = 0, failed = 0, errors = [];
  TO_LIST.forEach(function (to) {
    try {
      MailApp.sendEmail({ to: to, subject: subject, body: text, name: '母の見守り' });
      sent++;
    } catch (err) {
      failed++;
      errors.push(to + ': ' + String(err).slice(0, 60));
    }
  });
  return { sent: sent, failed: failed, errors: errors };
}

// ブラウザでURLを開いたときの確認用（メールは送らない）
function doGet() { return out({ ok: true, info: '母の見守りメール', to: TO_LIST.length + '件' }); }

function out(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

// 貼り付けたあとに、エディタでこの関数を実行する。許可の画面が出たら許可する。
// 全員に確認メールが届けば、コードも宛先も正しい。
function authorize() {
  var r = sendAll('【母の見守り】設定の確認', 'メール送信の許可ができました。');
  Logger.log('送れた: ' + r.sent + '件 / 失敗: ' + r.failed + '件 ' + r.errors.join(' | '));
}
