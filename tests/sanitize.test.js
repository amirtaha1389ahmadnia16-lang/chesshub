import test from 'node:test';
import assert from 'node:assert/strict';
import { sanitizeHtml, safeUrl } from '../server/sanitize.js';

const bad = (html) => sanitizeHtml(html);

test('script/style/iframe با محتوایشان حذف می‌شوند', () => {
  assert.equal(bad('a<script>alert(1)</script>b'), 'ab');
  assert.equal(bad('<style>body{x:y}</style>t'), 't');
  assert.equal(bad('<iframe src="https://evil"></iframe>ok'), 'ok');
  assert.equal(bad('<svg onload=alert(1)><circle/></svg>x'), 'x');
});

test('event handlerها و attributeهای ناشناخته حذف می‌شوند', () => {
  const out = bad('<img src="/a.png" onerror="alert(1)" id=x data-a=1>');
  assert.ok(!/onerror|id=|data-/.test(out), out);
  assert.match(out, /src="\/a\.png"/);
  assert.ok(!/onclick/.test(bad('<p onclick="x()">t</p>')));
});

test('scheme خطرناک در href/src (حتی با entity و فاصله) رد می‌شود', () => {
  for (const u of ['javascript:alert(1)', 'JaVaScRiPt:alert(1)', ' java\tscript:alert(1)', 'jav&#x61;script:alert(1)', 'java&Tab;script:alert(1)', 'vbscript:x', 'data:text/html;base64,PHNjcmlwdD4=']) {
    assert.ok(!/href=/.test(bad(`<a href="${u}">x</a>`)), 'href ' + u);
    assert.ok(!/src=/.test(bad(`<img src="${u}">`)), 'src ' + u);
  }
  assert.match(bad('<a href="https://example.com/x?a=1&b=2">l</a>'), /href="https:\/\/example\.com\/x\?a=1&amp;b=2"/);
  assert.match(bad('<a href="https://example.com">l</a>'), /rel="noopener noreferrer nofollow ugc"/);
  assert.match(bad('<img src="data:image/png;base64,iVBORw0KGgo=">'), /src="data:image\/png/);
});

test('style: فقط propertyهای مجاز و بدون url()/expression', () => {
  const out = bad('<p style="margin: 0.3rem 0px; position:fixed; background:url(http://x/y); color:red; width:expression(alert(1))">t</p>');
  assert.match(out, /margin: 0\.3rem 0px/);
  assert.match(out, /color: red/);
  assert.ok(!/position|url|expression/.test(out), out);
});

test('خروجی متوازن است و < بی‌صاحب escape می‌شود', () => {
  assert.equal(bad('<b>bold<i>it'), '<b>bold<i>it</i></b>');
  assert.equal(bad('1 < 2 and 3 > 2'), '1 &lt; 2 and 3 &gt; 2');
  assert.ok(!bad('<<script>script>alert(1)<</script>/script>').includes('<script'));
});

test('محتوای مشروع درس (جدول، کد، نقل‌قول، فارسی) سالم می‌ماند', () => {
  const html = '<h3>عنوان</h3><p dir="rtl" style="margin: 0.3rem 0px;">متن <strong>مهم</strong> و <code>e4</code></p><table><thead><tr><th>الف</th></tr></thead><tbody><tr><td colspan="2">ب</td></tr></tbody></table><blockquote>نقل</blockquote><hr><ul><li>یک</li></ul>';
  assert.equal(sanitizeHtml(html).replace(/ style="[^"]*"/, ''), html.replace(/ style="[^"]*"/, '').replace('<hr>', '<hr>'));
});

test('safeUrl', () => {
  assert.equal(safeUrl('javascript:1', 'link'), null);
  assert.equal(safeUrl('/img/a.png', 'img'), '/img/a.png');
  assert.equal(safeUrl('mailto:a@b.co', 'img'), null);
});
