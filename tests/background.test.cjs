'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const Core = require('../assets/core.js');
const { context, fakeClock } = require('./helpers/app.cjs');

function fixture() {
  const clock = fakeClock();
  let now = 0, active = true;
  const classes = { contains: () => active, add() {}, remove() {} };
  const document = { hidden: false };
  const question = { a: 2n, b: 3n, op: '+', ans: 5n };
  const S = {
    queue: [question, question, question], i: 0, qid: 0, locked: true,
    limit: 1, hideAt: 0, tick: null, deadlineTimer: null, nextTimer: null,
    timeTotal: 0, timeCount: 0, fastest: Infinity, ok: 0, bad: 0, streak: 0, maxStreak: 0,
    records: [], reviewBuffer: Core.createRingBuffer(3), startClock: 0
  };
  const els = {
    drill: { classList: classes }, qcard: { classList: classes }, qMark: {},
    qExpr: { classList: classes }, answer: {}, timerText: { style: {} },
    scoreBig: {}, scoreSub: {}, kpiAvg: {}, kpiStreak: {}, kpiFast: {}, kpiTotal: {},
    wrongCard: { style: {} }, retryWrongBtn: { style: {} }
  };
  const ctx = context({
    Core, S, els, document, performance: { now: () => now },
    setTimeout: clock.setTimeout, clearTimeout: clock.clearTimeout,
    setInterval: clock.setTimeout, clearInterval: clock.clearTimeout,
    exprText: q => `${q.a} + ${q.b} =`, carryInfo: Core.carryInfo,
    fitEquation() {}, updateProgress() {}, scheduleHide() {}, hideEquation() {},
    markStatsDirty() {}, scheduleRecordsSave() {}, flushPersistence() {},
    adaptActive: () => false, fmtTime: String, setReviewMode() {}, renderReview() {},
    show(name) { active = name === 'drill'; }
  }, ['nextQuestion', 'currentTotal', 'startTimer', 'stopTimer', 'updateTimer', 'resolve', 'reconcileVisibility', 'finish']);
  ctx.nextQuestion();
  return { ctx, S, document, clock, els, setTime(value) { now = value; },
    runNext() { clock.run(S.nextTimer); } };
}

test('a background timeout settles only the visible question and starts a fresh timer on return', () => {
  const f = fixture();
  f.document.hidden = true;
  f.ctx.reconcileVisibility();
  f.setTime(1000);
  f.clock.run(f.S.deadlineTimer);
  f.runNext();
  assert.equal(f.S.records.length, 1);
  assert.equal(f.S.records[0].sec, 1);
  assert.equal(f.S.locked, true);
  assert.equal(f.clock.jobs.size, 0);
  f.setTime(60000);
  f.document.hidden = false;
  f.ctx.reconcileVisibility();
  assert.equal(f.S.i, 1);
  assert.equal(f.S.locked, false);
  assert.equal(f.S.t0, 60000);
  assert.equal(f.S.records.length, 1);
  f.ctx.reconcileVisibility();
  assert.equal(f.S.i, 1);
  assert.equal(f.els.timerText.textContent, '剩 1.0s');
});

test('hiding between submission and the next callback defers the next question', () => {
  const f = fixture();
  f.setTime(200);
  f.ctx.resolve(true, '5', false, false);
  f.document.hidden = true;
  f.ctx.reconcileVisibility();
  f.runNext();
  assert.equal(f.S.locked, true);
  assert.equal(f.S.records.length, 1);
  f.setTime(30000);
  f.document.hidden = false;
  f.ctx.reconcileVisibility();
  assert.equal(f.S.t0, 30000);
  assert.equal(f.S.ok, 1);
  assert.equal(f.S.bad, 0);
});

test('returning before the deadline keeps the original question deadline', () => {
  const f = fixture();
  f.document.hidden = true; f.ctx.reconcileVisibility();
  f.setTime(400);
  f.document.hidden = false; f.ctx.reconcileVisibility();
  assert.equal(f.S.i, 0);
  assert.equal(f.S.t0, 0);
  assert.equal(f.els.timerText.textContent, '剩 0.6s');
  f.setTime(1000); f.clock.run(f.S.deadlineTimer); f.runNext();
  assert.equal(f.S.records.length, 1);
  assert.equal(f.S.i, 1);
});

test('a throttled deadline on return records one timeout before advancing', () => {
  const f = fixture();
  f.document.hidden = true; f.ctx.reconcileVisibility();
  f.setTime(60000);
  f.document.hidden = false; f.ctx.reconcileVisibility(); f.runNext();
  assert.equal(f.S.records.length, 1);
  assert.equal(f.S.records[0].sec, 1);
  assert.equal(f.S.t0, 60000);
  assert.equal(f.S.i, 1);
});

test('ending a run while the next question waits prevents a visibility event from restarting it', () => {
  const f = fixture();
  f.document.hidden = true;
  f.setTime(1000); f.clock.run(f.S.deadlineTimer); f.runNext();
  f.ctx.finish();
  const qid = f.S.qid;
  f.document.hidden = false; f.ctx.reconcileVisibility();
  assert.equal(f.S.locked, true);
  assert.equal(f.S.qid, qid);
  assert.equal(f.clock.jobs.size, 0);
});

test('the last timed-out question completes the run on return without creating another question', () => {
  const f = fixture();
  f.S.queue.length = 1;
  f.document.hidden = true;
  f.setTime(1000); f.clock.run(f.S.deadlineTimer); f.runNext();
  f.document.hidden = false; f.ctx.reconcileVisibility();
  assert.equal(f.S.records.length, 1);
  assert.equal(f.S.locked, true);
  assert.equal(f.els.scoreSub.textContent, '答对 0 / 1 题');
  assert.equal(f.clock.jobs.size, 0);
});
