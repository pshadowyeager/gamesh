// Chạy:  node test/azota.test.mjs   — kiểm thử azota.js + API /api/az/* trên Hub thật (RAM)
import assert from 'node:assert/strict';
import { decodeEnvelope, encodeAzotaPayload, extractQuestions, mathmlToLatex, prepareSaveResultPayload } from '../azota.js';
import { Hub } from '../worker.js';

let n = 0;
const ok = (name, fn) => Promise.resolve().then(fn).then(() => { n++; console.log('  ✓', name); }, e => { console.error('  ✗', name, '\n', e); process.exitCode = 1; });

console.log('azota.js — mã hóa / giải mã / trích xuất câu hỏi');

await ok('mã hóa & giải mã khứ hồi đủ 10 bảng (f = 0..9) với tiếng Việt + JSON', () => {
  const sample = {
    examObj: { id: 42, name: 'Đề kiểm tra Hóa học — Chương 1' },
    testingExamResultObj: { id: 9001, tenantId: '555', examId: 42 },
    questionObjs: [{ id: 101, answerType: 1, content: 'Câu hỏi mẫu α + β', answers: [{ alpha: 'A', key: 'B', content: 'Đáp án đúng' }] }]
  };
  for (let f = 0; f < 10; f++) {
    const enc = encodeAzotaPayload(sample, f);
    assert.equal(enc.keyHash, 'U5gleH2CsWW');
    const dec = decodeEnvelope(enc.content);
    assert.equal(dec.fIndex, f);
    assert.deepEqual(dec.obj, sample);
  }
});

await ok('MathML -> LaTeX & trích xuất câu hỏi + phát hiện bẫy phủ định (trừ "sai số")', () => {
  const mml = '<math xmlns="http://www.w3.org/1998/Math/MathML"><mfrac><mrow><mi>a</mi><mo>+</mo><mn>1</mn></mrow><msqrt><mi>b</mi></msqrt></mfrac><mo>+</mo><mover><mi>F</mi><mo>→</mo></mover></math>';
  const latex = mathmlToLatex(mml);
  assert.match(latex, /\\frac\{a\+1\}\{\\sqrt\{b\}\}/);
  assert.match(latex, /\\vec\{F\}/);

  const items = extractQuestions({
    questionObjs: [
      {
        id: 11,
        answerType: 1,
        groupInfo: { groupContent: '<p>Đoạn văn mẫu</p>' },
        content: `<p>Phát biểu nào sau đây <b>không đúng</b> về ${mml}?</p>`,
        answers: [
          { alpha: 'B', key: 'A', content: 'Ý thứ nhất' },
          { alpha: 'A', key: 'B', content: 'Ý thứ hai' }
        ]
      },
      {
        id: 12,
        answerType: 1,
        content: 'Sai số gián tiếp của phép đo là:',
        answers: [{ alpha: 'A', key: 'A', content: 'Tổng sai số tỉ đối' }]
      }
    ]
  });
  assert.equal(items.length, 2);
  assert.equal(items[0].hasNegativeTrap, true);
  assert.equal(items[0].options[0].label, 'A');
  assert.equal(items[0].options[0].text, 'Ý thứ hai');
  assert.match(items[0].question, /\\\(.*\\frac/);
  assert.equal(items[1].hasNegativeTrap, false);
});

await ok('đóng gói payload nộp bài (mỏ neo nội dung chống đảo đề + Đúng/Sai + điền số)', () => {
  const qMeta = [
    {
      n: 1,
      questionId: 1001,
      answerType: 1,
      question: 'Chọn từ đúng',
      rawAnswers: [
        { alpha: 'C', key: 'A', content: 'wrong' },
        { alpha: 'A', key: 'D', content: 'to come' }
      ]
    },
    {
      n: 2,
      questionId: 1002,
      answerType: 5,
      question: 'Đúng sai',
      rawAnswers: [
        { alpha: 'A', key: 'A', content: 'ý 1' },
        { alpha: 'B', key: 'B', content: 'ý 2' }
      ]
    },
    {
      n: 3,
      questionId: 1003,
      answerType: 4,
      question: 'Khối lượng 1,22 g/ml',
      rawAnswers: []
    }
  ];
  const prep = prepareSaveResultPayload({
    hashId: 'feudpe',
    examId: 77,
    studentExamId: '888',
    examResultId: '999',
    answersInput: [
      { n: 1, answer: 'A. to come' },
      { n: 2, answer: 'a: Đ, b: S' },
      { n: 3, answer: '1.03' }
    ],
    questionsMeta: qMeta,
    examSeconds: 185,
    fIndex: 4
  });
  assert.equal(prep.total_answered, 3);
  assert.equal(prep.exam_minutes, 3);
  const decoded = decodeEnvelope(prep.submit_body.content);
  assert.equal(decoded.fIndex, 4);
  assert.equal(decoded.obj.id, 999);
  assert.deepEqual(decoded.obj.answers[0], { questionId: 1001, answerContent: [{ index: 1, content: 'D', type: 'textarea' }] });
  assert.deepEqual(decoded.obj.answers[1].answerContent, [
    { index: 0, content: 'A', status: 'T', type: 'textarea' },
    { index: 1, content: 'B', status: 'F', type: 'textarea' }
  ]);
  assert.deepEqual(decoded.obj.answers[2], { questionId: 1003, answerContent: [{ index: 0, content: '1,03', type: 'textarea' }] });
});

console.log('worker.js — API /api/az/* trên Hub thật');
const USERS = {
  adm: { id: 'a1', n: 'Admin', adm: 1, mg: 0, ow: 1 },
  mem: { id: 'm1', n: 'Member', adm: 0, mg: 0, ow: 0 }
};
const hub = new Hub(null, {});
await hub.ready;
hub.elWho = async t => USERS[t] || null;

const callAz = async (path, o = {}) => {
  const init = { method: o.method || 'GET', headers: { 'x-sgt': o.tok || '', 'CF-Connecting-IP': '1.2.3.4' } };
  if (o.json) { init.method = 'POST'; init.headers['content-type'] = 'application/json'; init.body = JSON.stringify(o.json); }
  const r = await hub.azApi(new Request('https://x.test/api/az/' + path, init), new URL('https://x.test/api/az/' + path));
  return { st: r.status, j: await r.json() };
};

await ok('khách / chưa đăng nhập bị chặn (401) trên auth và mọi endpoint', async () => {
  assert.equal((await callAz('auth')).st, 401);
  assert.equal((await callAz('decode_envelope', { json: { content: 'abc' } })).st, 401);
  assert.equal((await callAz('prepare_submit_payload', { json: { hashId: 'abc', exam_result_id: '1' } })).st, 401);
});

await ok('member & admin xác thực thành công và giải mã + đóng gói nộp bài qua Worker', async () => {
  const authMem = await callAz('auth', { tok: 'mem' });
  assert.equal(authMem.st, 200);
  assert.equal(authMem.j.ok, true);
  assert.equal(authMem.j.user.n, 'Member');

  const encExam = encodeAzotaPayload({
    examObj: { id: 50, name: 'Bài test Worker' },
    testingExamResultObj: { id: 12345, tenantId: '678', examId: 50 },
    questionObjs: [{ id: 501, answerType: 1, content: '1 + 1 = ?', answers: [{ alpha: 'A', key: 'A', content: '2' }] }]
  }, 7);

  const dec = await callAz('decode_envelope', { tok: 'mem', json: { hashId: 'feudpe', content: encExam.content } });
  assert.equal(dec.st, 200);
  assert.equal(dec.j.ok, true);
  assert.equal(dec.j.name, 'Bài test Worker');
  assert.equal(dec.j.exam_result_id, 12345);
  assert.equal(dec.j.items.length, 1);

  const prep = await callAz('prepare_submit_payload', {
    tok: 'mem',
    json: { hashId: 'feudpe', exam_id: 50, student_exam_id: '678', exam_result_id: '12345', answers: [{ n: 1, answer: 'A. 2' }], questions_meta: dec.j.items, exam_seconds: 90 }
  });
  assert.equal(prep.st, 200);
  assert.equal(prep.j.ok, true);
  const subDec = decodeEnvelope(prep.j.payload.submit_body.content);
  assert.equal(subDec.fIndex, 7);
});

await ok('nhận diện allowAppOnly / password / classroom khi giải mã', async () => {
  const appOnly = encodeAzotaPayload({ errorMessage: 'lang_core_exam_only_allow_on_app', questionObjs: [] }, 2);
  const r1 = await callAz('decode_envelope', { tok: 'adm', json: { hashId: 'abc123', content: appOnly.content } });
  assert.equal(r1.j.ok, false);
  assert.equal(r1.j.need_app_fallback, true);

  const pwReq = encodeAzotaPayload({ errorMessage: 'lang_core_exam_password_invalid', questionObjs: [] }, 3);
  const r2 = await callAz('decode_envelope', { tok: 'adm', json: { hashId: 'abc123', content: pwReq.content } });
  assert.equal(r2.j.need_password, true);

  const clsReq = encodeAzotaPayload({ errorMessage: 'lang_core_must_in_classroom', questionObjs: [] }, 5);
  const r3 = await callAz('decode_envelope', { tok: 'adm', json: { hashId: 'abc123', content: clsReq.content } });
  assert.equal(r3.j.need_student_select, true);
});

console.log(`\n${n} kiểm thử azota.js đạt ✔`);
