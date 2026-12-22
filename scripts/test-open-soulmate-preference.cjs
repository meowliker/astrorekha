const assert = require('node:assert/strict');
const path = require('node:path');
const Module = require('node:module');
const { test } = require('node:test');

require('ts-node').register({ transpileOnly: true, compilerOptions: { module: 'CommonJS', moduleResolution: 'node' } });
const resolve = Module._resolveFilename;
Module._resolveFilename = function(name, parent, ...rest) {
  return resolve.call(this, name.startsWith('@/') ? path.join(__dirname, '../src', name.slice(2)) : name, parent, ...rest);
};

for (const market of ['India', 'US']) {
  const us = market === 'US';
  const chat = require(us ? '../src/app/us/soulmate/chat-data' : '../src/app/soulmate/chat-data');
  const { buildReportPlan } = require(us ? '../src/lib/us-soulmate-report-plan' : '../src/lib/soulmate-report-plan');
  const { buildSoulmateCart } = require(us ? '../src/lib/us-soulmate-cart' : '../src/lib/soulmate-cart');
  test(market + ' open preference follows the selected recipient through report preparation', () => {
    const initial = 'I’m open to both';
    for (const [label, expected] of [['For a man — draw a woman', 'woman'], ['For a woman — draw a man', 'man']]) {
      const preference = chat.preferenceOptions(initial).find(option => option.label === label).value;
      const answers = chat.sanitizeAnswers({
        name: 'Test', heart: chat.choices.heart[0], preferenceSelection: initial, preference,
        feeling: chat.choices.feeling[0], birthDate: '1990-04-01', ethnicity: chat.choices.ethnicity[0],
      });
      const transcript = chat.conversation(answers, null);
      assert.match(transcript.find(message => message.id === 'preference-confirmed').text, new RegExp('a ' + expected + '\\.'));
      const plan = buildReportPlan({
        id: (us ? 'us_sm_' : 'sm_') + 'a'.repeat(20), catalog_version: 2, answer_revision: 1,
        payment_status: 'paid', review_status: 'pending', fulfillment_status: 'queued', answers,
        entitlements: buildSoulmateCart('express', []).entitlements, scheduled_send_at: '2026-12-23T12:00:00Z',
      }, new Date('2026-12-22T12:00:00Z'));
      assert.equal(plan.profile.subject, expected);
    }
  });
}

test('account sketch uses profile gender only for the no-preference answer', () => {
  const { buildSoulmateSketchPrompt } = require('../src/lib/soulmate-sketch');
  for (const [gender, attracted_to, expected] of [
    ['male', 'any', 'woman'], ['female', 'any', 'man'], [null, 'any', 'person'],
    ['male', 'male', 'man'], ['female', 'female', 'woman'],
  ]) {
    const prompt = buildSoulmateSketchPrompt({ attracted_to }, { gender });
    assert.match(prompt, new RegExp('portrait of a young ' + expected + ','));
  }
});
