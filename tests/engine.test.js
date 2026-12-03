// Run with:  node tests/engine.test.js
const E = require('../js/engine.js');
const assert = require('assert');
let pass = 0, fail = 0;
function t(name, fn) { try { fn(); pass++; console.log('  ✓ ' + name); } catch (e) { fail++; console.log('  ✗ ' + name + '\n    ' + e.message); } }
const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-9, (msg || '') + ' expected ' + b + ', got ' + a);
const P = Object.fromEntries(E.presets().map(s => [s.id, s]));
let id = 0;
const C = (grade, credits, extra) => Object.assign({ id: 'c' + (++id), name: 'Course ' + id, grade, credits, status: 'completed', createdAt: id }, extra);

console.log('Grading systems');
t('all presets validate', () => Object.values(P).forEach(s => assert.deepStrictEqual(E.validateSystem(s), [], s.id)));
t('letter lookup is case-insensitive and handles unicode minus', () => {
  near(E.convert(P['us-letter-4'], 'b+').points, 3.3);
  near(E.convert(P['us-letter-4'], 'A−').points, 3.7);
  assert.strictEqual(E.convert(P['us-letter-4'], 'Z').valid, false);
});
t('percentage bands use inclusive lower bounds', () => {
  near(E.convert(P['us-pct-4'], 93).points, 4);
  near(E.convert(P['us-pct-4'], 92.99).points, 3.7);
  near(E.convert(P['us-pct-4'], 64.9).points, 0);
  assert.strictEqual(E.convert(P['us-pct-4'], 64.9).passed, false);
  assert.strictEqual(E.convert(P['us-pct-4'], 101).valid, false);
});
t('comma decimals accepted (8,5)', () => near(E.convert(P['br-10'], '8,5').points, 8.5));
t('linear conversion matches original app (grade × 0.4)', () => near(E.convert(P['ten-to-four-linear'], 7.5).points, 3));
t('linear failZero option', () => {
  const s = Object.assign({}, P['ten-to-four-linear'], { failZero: true });
  near(E.convert(s, 4.9).points, 0); near(E.convert(s, 5).points, 2);
});
t('5-point and 10-point tables', () => {
  near(E.convert(P['five-point'], 69.5).points, 4);
  near(E.convert(P['ten-point-cgpa'], 90).points, 10);
});
t('validation catches gaps and bad ranges', () => {
  const s = JSON.parse(JSON.stringify(P['us-pct-4'])); s.bands.pop();
  assert.ok(E.validateSystem(s).some(m => /lowest row/.test(m)));
  const s2 = Object.assign({}, P['br-10'], { passMark: 11 });
  assert.ok(E.validateSystem(s2).length > 0);
});

console.log('Weighted GPA');
t('Σ(points×credits)/Σcredits', () => {
  const r = E.computeGPA([C('A', 3), C('B', 4), C('C', 2)], P['us-letter-4']);
  near(r.gpa, (4 * 3 + 3 * 4 + 2 * 2) / 9); assert.strictEqual(r.totalWeight, 9); assert.strictEqual(r.earnedCredits, 9);
});
t('equal weighting', () => near(E.computeGPA([C('A', 3), C('C', 1)], P['us-letter-4'], { weighting: 'equal' }).gpa, 3));
t('custom weights (fallback to credits when blank)', () => {
  near(E.computeGPA([C('A', 3, { weight: 1 }), C('C', 1, { weight: 3 })], P['us-letter-4'], { weighting: 'custom' }).gpa, (4 + 6) / 4);
  near(E.computeGPA([C('A', 3), C('C', 1)], P['us-letter-4'], { weighting: 'custom' }).gpa, 14 / 4);
});
t('failed course counts in GPA but earns no credits', () => {
  const r = E.computeGPA([C('A', 3), C('F', 3)], P['us-letter-4']);
  near(r.gpa, 2); assert.strictEqual(r.earnedCredits, 3); assert.strictEqual(r.attemptedCredits, 6);
});
t('failed status with numeric passing grade still earns nothing; blank grade → lowest', () => {
  const r = E.computeGPA([C(80, 3, { status: 'failed' }), C('', 3, { status: 'failed' })], P['us-pct-4']);
  near(r.gpa, (2.7 * 3 + 0) / 6); assert.strictEqual(r.earnedCredits, 0);
});
t('grade below passing mark earns no credits (0–10, pass 5)', () => {
  const r = E.computeGPA([C(4, 4), C(8, 4)], P['br-10']);
  near(r.gpa, 6); assert.strictEqual(r.earnedCredits, 4);
});
t('withdrawn, ongoing excluded; pass/fail & transfer earn credits only', () => {
  const r = E.computeGPA([C('A', 3), C('', 3, { status: 'withdrawn' }), C('C', 3, { status: 'ongoing' }), C('', 2, { status: 'passfail' }), C('', 6, { status: 'transfer' })], P['us-letter-4']);
  near(r.gpa, 4); assert.strictEqual(r.earnedCredits, 11);
});
t('projection includes ongoing courses with expected grades', () => {
  near(E.computeGPA([C('A', 3), C('C', 3, { status: 'ongoing' })], P['us-letter-4'], { projection: true }).gpa, 3);
});
t('invalid grade for scale is excluded with reason', () => {
  const r = E.computeGPA([C('A', 3), C(95, 3)], P['us-letter-4']);
  near(r.gpa, 4); assert.ok(/not a grade/.test(r.rows[1].reason));
});
t('zero credits excluded; empty list → null', () => {
  assert.strictEqual(E.computeGPA([], P['us-letter-4']).gpa, null);
  near(E.computeGPA([C('A', 3), C('F', 0)], P['us-letter-4']).gpa, 4);
});

console.log('Retakes');
const r1 = C('F', 3, { code: 'MAT101', termOrder: 0 }), r2 = C('B', 3, { code: 'mat101', termOrder: 1 }), other = C('A', 3, { code: 'HIS1', termOrder: 0 });
t('latest attempt replaces earlier', () => { const r = E.computeGPA([r1, r2, other], P['us-letter-4'], { retake: 'latest' }); near(r.gpa, 3.5); assert.strictEqual(r.earnedCredits, 6); });
t('highest attempt', () => { const hi = C('D', 3, { code: 'MAT101', termOrder: 2 }); near(E.computeGPA([r1, r2, hi, other], P['us-letter-4'], { retake: 'highest' }).gpa, 3.5); });
t('all attempts count', () => near(E.computeGPA([r1, r2, other], P['us-letter-4'], { retake: 'all' }).gpa, 7 / 3));

console.log('Timeline');
t('term and cumulative GPA', () => {
  const terms = [{ id: 't2', name: 'S2', order: 1, year: '2024' }, { id: 't1', name: 'S1', order: 0, year: '2024' }];
  const cs = [C('A', 3, { termId: 't1', termOrder: 0 }), C('C', 3, { termId: 't1', termOrder: 0 }), C('B', 6, { termId: 't2', termOrder: 1 })];
  const tl = E.timeline(cs, terms, P['us-letter-4'], {});
  assert.strictEqual(tl[0].term.id, 't1'); near(tl[0].gpa, 3); near(tl[1].gpa, 3); near(tl[1].cumulative, 3);
  const yr = E.byYear(cs, terms, P['us-letter-4'], {}); assert.strictEqual(yr.length, 1); near(yr[0].gpa, 3);
});

console.log('Goal calculator');
t('spec example: 3.45 over 90 cr, 30 remaining, target 3.70 → impossible on 4.0', () => {
  const g = E.goal(3.45, 90, 30, 3.70, P['us-letter-4']);
  near(g.required, 4.45); assert.strictEqual(g.achievable, false); assert.strictEqual(g.status, 'impossible');
  near(g.maxAchievable, (3.45 * 90 + 4 * 30) / 120);
  near(g.weightNeededAtMax, 90 * 0.25 / 0.3);
});
t('achievable target maps to a grade', () => {
  const g = E.goal(3.0, 60, 60, 3.3, P['us-letter-4']);
  near(g.required, 3.6); assert.strictEqual(g.requiredGrade.label, 'A-');
});
t('already guaranteed', () => assert.strictEqual(E.goal(3.9, 100, 10, 3.5, P['us-letter-4']).status, 'guaranteed'));
t('target above scale', () => assert.strictEqual(E.goal(3, 10, 10, 4.5, P['us-letter-4']).status, 'above-scale'));
t('native scale inverse', () => near(E.gradeForPoints(P['br-10'], 7.25).grade, 7.25));
t('percentage table inverse returns cut-off', () => assert.strictEqual(E.gradeForPoints(P['us-pct-4'], 3.1).grade, 87));
t('project()', () => near(E.project(3.45, 90, 20, 4), (3.45 * 90 + 80) / 110));

console.log('Formatting');
t('round vs truncate', () => { assert.strictEqual(E.fmt(3.456, 2), '3.46'); assert.strictEqual(E.fmt(3.456, 2, 'truncate'), '3.45'); assert.strictEqual(E.fmt(1.005, 2), '1.01'); });

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
