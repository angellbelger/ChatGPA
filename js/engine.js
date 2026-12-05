/*
 * ChatGPA — calculation engine
 * Pure functions only (no DOM). Loaded in the browser as window.GPAEngine
 * and in Node via require() for the test-suite in /tests.
 *
 * Core idea: a course stores its RAW grade exactly as the institution reports it
 * (e.g. 8.7, 91, "B+"). A grading system converts that raw grade into GPA points.
 * GPA = Σ(points × weight) ÷ Σ(weight), where weight is credit hours,
 * 1 (equal weighting) or a custom per-course weight.
 */
(function (root) {
  'use strict';

  // ---------------------------------------------------------------- presets
  var PRESETS = [
    {
      id: 'us-letter-4', name: 'US 4.0 — letter grades (+/−)', inputType: 'letter', method: 'table',
      gpaMax: 4, description: 'Common US scale. A+ is capped at 4.0 at most universities; edit if yours awards 4.3.',
      bands: [
        { label: 'A+', points: 4.0, pass: true }, { label: 'A', points: 4.0, pass: true },
        { label: 'A-', points: 3.7, pass: true }, { label: 'B+', points: 3.3, pass: true },
        { label: 'B', points: 3.0, pass: true }, { label: 'B-', points: 2.7, pass: true },
        { label: 'C+', points: 2.3, pass: true }, { label: 'C', points: 2.0, pass: true },
        { label: 'C-', points: 1.7, pass: true }, { label: 'D+', points: 1.3, pass: true },
        { label: 'D', points: 1.0, pass: true }, { label: 'D-', points: 0.7, pass: true },
        { label: 'F', points: 0, pass: false }
      ]
    },
    {
      id: 'us-pct-4', name: 'US 4.0 — from percentage (0–100)', inputType: 'numeric', method: 'table',
      inputMin: 0, inputMax: 100, passMark: 65, gpaMax: 4,
      description: 'Typical percentage cut-offs. Cut-offs differ between institutions — check your syllabus.',
      bands: [
        { label: 'A', min: 93, points: 4.0 }, { label: 'A-', min: 90, points: 3.7 },
        { label: 'B+', min: 87, points: 3.3 }, { label: 'B', min: 83, points: 3.0 },
        { label: 'B-', min: 80, points: 2.7 }, { label: 'C+', min: 77, points: 2.3 },
        { label: 'C', min: 73, points: 2.0 }, { label: 'C-', min: 70, points: 1.7 },
        { label: 'D+', min: 67, points: 1.3 }, { label: 'D', min: 65, points: 1.0 },
        { label: 'F', min: 0, points: 0 }
      ]
    },
    {
      id: 'br-10', name: 'Brazil 0–10 — weighted average (CR)', inputType: 'numeric', method: 'native',
      inputMin: 0, inputMax: 10, passMark: 5, gpaMax: 10,
      description: 'The weighted average of 0–10 grades itself (Coeficiente de Rendimento). Passing mark varies (5.0, 6.0, 7.0) — set yours.',
      bands: []
    },
    {
      id: 'ten-to-four-linear', name: '0–10 → 4.0 linear (grade × 0.4)', inputType: 'numeric', method: 'linear',
      inputMin: 0, inputMax: 10, passMark: 5, gpaMax: 4, failZero: false,
      description: 'Proportional conversion used by the first version of this app. An approximation only — not an official equivalence.',
      bands: []
    },
    {
      id: 'five-point', name: '5.0 scale — from percentage (A–F)', inputType: 'numeric', method: 'table',
      inputMin: 0, inputMax: 100, passMark: 40, gpaMax: 5,
      description: '5-point scale common in Nigerian and some other universities (A 70+, B 60+, C 50+, D 45+, E 40+).',
      bands: [
        { label: 'A', min: 70, points: 5 }, { label: 'B', min: 60, points: 4 },
        { label: 'C', min: 50, points: 3 }, { label: 'D', min: 45, points: 2 },
        { label: 'E', min: 40, points: 1 }, { label: 'F', min: 0, points: 0 }
      ]
    },
    {
      id: 'ten-point-cgpa', name: '10-point CGPA — from percentage', inputType: 'numeric', method: 'table',
      inputMin: 0, inputMax: 100, passMark: 40, gpaMax: 10,
      description: '10-point grade-point scale (O/A+/A/B+/B/C/P/F) used by many Indian universities.',
      bands: [
        { label: 'O', min: 90, points: 10 }, { label: 'A+', min: 80, points: 9 },
        { label: 'A', min: 70, points: 8 }, { label: 'B+', min: 60, points: 7 },
        { label: 'B', min: 50, points: 6 }, { label: 'C', min: 45, points: 5 },
        { label: 'P', min: 40, points: 4 }, { label: 'F', min: 0, points: 0 }
      ]
    },
    {
      id: 'pct-100', name: '100-point — weighted percentage average', inputType: 'numeric', method: 'native',
      inputMin: 0, inputMax: 100, passMark: 40, gpaMax: 100,
      description: 'Weighted average of percentage marks (e.g. Irish/UK modules, pass usually 40). Not a GPA scale — it is a percentage average.',
      bands: []
    }
  ];

  var STATUSES = {
    completed: { label: 'Completed', inGPA: true, earns: true },
    failed: { label: 'Failed', inGPA: true, earns: false },
    ongoing: { label: 'In progress', inGPA: false, earns: false, projectable: true },
    planned: { label: 'Planned', inGPA: false, earns: false, projectable: true },
    passfail: { label: 'Pass (no grade)', inGPA: false, earns: true },
    transfer: { label: 'Transfer credit', inGPA: false, earns: true },
    withdrawn: { label: 'Withdrawn', inGPA: false, earns: false },
    incomplete: { label: 'Incomplete', inGPA: false, earns: false }
  };

  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function isNum(v) { return typeof v === 'number' && isFinite(v); }
  function toNum(v) {
    if (isNum(v)) return v;
    if (typeof v !== 'string') return NaN;
    var s = v.trim().replace(',', '.');
    if (s === '' || !/^[-+]?\d*\.?\d+$/.test(s)) return NaN;
    return parseFloat(s);
  }
  function normLabel(s) { return String(s == null ? '' : s).trim().toUpperCase().replace(/−|–/g, '-'); }

  /** Classification of a grading system for display. */
  function systemKind(sys) {
    if (sys.method === 'native') return sys.gpaMax === 100 ? 'Percentage average' : 'Grade average (' + sys.inputMin + '–' + sys.inputMax + ')';
    return 'GPA scale (0–' + sys.gpaMax + ')';
  }

  /** Validate a grading system definition; returns array of error strings. */
  function validateSystem(sys) {
    var e = [];
    if (!sys || !sys.name) e.push('Name is required.');
    if (!isNum(sys.gpaMax) || sys.gpaMax <= 0) e.push('Maximum GPA must be a positive number.');
    if (sys.inputType === 'numeric') {
      if (!isNum(sys.inputMin) || !isNum(sys.inputMax) || sys.inputMax <= sys.inputMin) e.push('Grade range: maximum must be greater than minimum.');
      if (!isNum(sys.passMark) || sys.passMark < sys.inputMin || sys.passMark > sys.inputMax) e.push('Passing grade must lie inside the grade range.');
    }
    if (sys.method === 'table') {
      if (!sys.bands || !sys.bands.length) e.push('The conversion table needs at least one row.');
      var seen = {};
      (sys.bands || []).forEach(function (b, i) {
        if (!String(b.label || '').trim()) e.push('Row ' + (i + 1) + ': label is required.');
        if (!isNum(b.points) || b.points < 0 || b.points > sys.gpaMax + 1e-9) e.push('Row ' + (i + 1) + ': points must be between 0 and ' + sys.gpaMax + '.');
        if (sys.inputType === 'numeric' && (!isNum(b.min) || b.min < sys.inputMin || b.min > sys.inputMax)) e.push('Row ' + (i + 1) + ': minimum grade must be inside the grade range.');
        var k = sys.inputType === 'numeric' ? 'm' + b.min : normLabel(b.label);
        if (seen[k]) e.push('Row ' + (i + 1) + ': duplicate ' + (sys.inputType === 'numeric' ? 'minimum grade.' : 'label.'));
        seen[k] = 1;
      });
      if (sys.inputType === 'numeric' && sys.bands && sys.bands.length) {
        var lowest = Math.min.apply(null, sys.bands.map(function (b) { return b.min; }));
        if (lowest > sys.inputMin) e.push('The lowest row must start at the minimum grade (' + sys.inputMin + ') so every grade maps to a row.');
      }
    }
    if (sys.method === 'native' && sys.inputType !== 'numeric') e.push('A grade-average scale needs numeric grades.');
    if (sys.method === 'linear' && sys.inputType !== 'numeric') e.push('Linear conversion needs numeric grades.');
    return e;
  }

  function sortedBands(sys) {
    var b = (sys.bands || []).slice();
    if (sys.inputType === 'numeric') b.sort(function (a, c) { return c.min - a.min; });
    return b;
  }

  /**
   * Convert a raw grade into GPA points under a system.
   * Returns { valid, points, label, passed, rule, error }.
   */
  function convert(sys, raw) {
    if (raw === null || raw === undefined || String(raw).trim() === '') return { valid: false, empty: true, error: 'No grade' };
    if (sys.inputType === 'letter') {
      var key = normLabel(raw);
      var band = (sys.bands || []).filter(function (b) { return normLabel(b.label) === key; })[0];
      if (!band) return { valid: false, error: '“' + raw + '” is not a grade on ' + sys.name };
      return { valid: true, points: band.points, label: band.label, passed: !!band.pass, rule: band.label + ' = ' + band.points + ' pts' };
    }
    var g = toNum(raw);
    if (!isNum(g)) return { valid: false, error: '“' + raw + '” is not a number' };
    if (g < sys.inputMin - 1e-9 || g > sys.inputMax + 1e-9) return { valid: false, error: g + ' is outside ' + sys.inputMin + '–' + sys.inputMax };
    var passed = g >= sys.passMark - 1e-9;
    if (sys.method === 'native') {
      return { valid: true, points: g, label: fmt(g, 2), passed: passed, rule: 'grade counted as-is' };
    }
    if (sys.method === 'linear') {
      var p = (g - sys.inputMin) / (sys.inputMax - sys.inputMin) * sys.gpaMax;
      var rule = '(' + g + ' − ' + sys.inputMin + ') ÷ ' + (sys.inputMax - sys.inputMin) + ' × ' + sys.gpaMax;
      if (sys.failZero && !passed) { p = 0; rule = 'below passing mark → 0'; }
      return { valid: true, points: p, label: fmt(g, 2), passed: passed, rule: rule };
    }
    var bands = sortedBands(sys);
    for (var i = 0; i < bands.length; i++) {
      if (g >= bands[i].min - 1e-9) {
        return { valid: true, points: bands[i].points, label: bands[i].label, passed: passed, rule: '≥ ' + bands[i].min + ' → ' + bands[i].label + ' (' + bands[i].points + ')' };
      }
    }
    return { valid: false, error: 'No table row covers ' + g };
  }

  /**
   * Inverse: the lowest raw grade (and label) that yields at least `points`.
   * Returns null when no grade on the scale reaches it.
   */
  function gradeForPoints(sys, points) {
    if (points <= 0) points = 0;
    if (sys.method === 'native') {
      if (points > sys.inputMax + 1e-9) return null;
      return { grade: Math.max(points, sys.inputMin), label: fmt(Math.max(points, sys.inputMin), 2) };
    }
    if (sys.method === 'linear') {
      if (points > sys.gpaMax + 1e-9) return null;
      var g = sys.inputMin + points / sys.gpaMax * (sys.inputMax - sys.inputMin);
      if (sys.failZero && points > 0 && g < sys.passMark) g = sys.passMark;
      return { grade: g, label: fmt(g, 2) };
    }
    var cands = (sys.bands || []).filter(function (b) { return b.points >= points - 1e-9; });
    if (!cands.length) return null;
    cands.sort(function (a, b) { return a.points - b.points || (isNum(a.min) ? a.min - b.min : 0); });
    var best = cands[0];
    return { grade: isNum(best.min) ? best.min : best.label, label: best.label, points: best.points };
  }

  function fmt(n, d, mode) {
    if (!isNum(n)) return '—';
    d = d == null ? 2 : d;
    var f = Math.pow(10, d);
    var v = mode === 'truncate' ? Math.floor(n * f + 1e-9) / f : Math.round((n + Number.EPSILON) * f) / f;
    return v.toFixed(d);
  }

  function courseKey(c) {
    var k = String(c.code || '').trim();
    if (!k) k = String(c.name || '').trim();
    return k.toLowerCase().replace(/\s+/g, ' ');
  }

  function weightOf(c, mode) {
    if (mode === 'equal') return 1;
    if (mode === 'custom') { var w = toNum(c.weight); return isNum(w) ? w : (toNum(c.credits) || 0); }
    var cr = toNum(c.credits);
    return isNum(cr) ? cr : 0;
  }

  /**
   * Compute a weighted GPA.
   * courses: [{id,name,code,grade,credits,weight,status,termOrder,createdAt,points?}]
   *   `points` (optional) bypasses conversion — used by hypothetical "credit blocks".
   * opts: { weighting:'credits'|'equal'|'custom', retake:'all'|'latest'|'highest',
   *         projection:boolean (include ongoing/planned that have a grade) }
   */
  function computeGPA(courses, sys, opts) {
    opts = opts || {};
    var mode = opts.weighting || 'credits';
    var rows = courses.map(function (c) {
      var st = STATUSES[c.status] || STATUSES.completed;
      var r = { course: c, counted: false, reason: '', points: null, weight: weightOf(c, mode), credits: toNum(c.credits) || 0, conv: null, passed: false };
      if (isNum(c.points)) r.conv = { valid: true, points: c.points, label: fmt(c.points, 2) + ' pts', passed: c.points > 0, rule: 'hypothetical average' };
      else r.conv = convert(sys, c.grade);
      var inGPA = st.inGPA || (opts.projection && st.projectable);
      if (!inGPA) { r.reason = st.label + ' — not in GPA'; r.passed = st.earns; return r; }
      if (!r.conv.valid) {
        if (c.status === 'failed' && r.conv.empty) {
          // failed with no grade recorded: lowest grade on the scale
          var low = lowestPoints(sys);
          r.conv = { valid: true, points: low, label: 'F', passed: false, rule: 'failed, no grade → ' + low };
        } else { r.reason = r.conv.empty ? (st.projectable ? 'No expected grade' : 'No grade') : r.conv.error; return r; }
      }
      r.points = r.conv.points;
      r.passed = c.status === 'failed' ? false : r.conv.passed;
      if (!(r.weight > 0)) { r.reason = 'Zero weight'; return r; }
      r.counted = true;
      return r;
    });

    // Retake policy — among counted attempts sharing a course code (or name).
    var policy = opts.retake || 'latest';
    var groups = {};
    rows.forEach(function (r) {
      if (!r.counted) return;
      var k = courseKey(r.course);
      (groups[k] = groups[k] || []).push(r);
    });
    if (policy !== 'all') {
      Object.keys(groups).forEach(function (k) {
        var g = groups[k];
        if (g.length < 2) return;
        var keep = g.slice().sort(function (a, b) {
          if (policy === 'highest') return b.points - a.points || order(b) - order(a);
          return order(b) - order(a);
        })[0];
        g.forEach(function (r) { if (r !== keep) { r.counted = false; r.reason = 'Replaced by retake'; r.superseded = true; } });
      });
    }

    var sumW = 0, sumWP = 0, attempted = 0, earned = 0, n = 0, hi = null, lo = null;
    rows.forEach(function (r) {
      if (!r.counted) return;
      r.product = r.points * r.weight;
      sumW += r.weight; sumWP += r.product; attempted += r.credits; n++;
      if (!hi || r.points > hi.points) hi = r;
      if (!lo || r.points < lo.points) lo = r;
    });
    // Earned credits: passing attempts; a course passed more than once earns once.
    var earnedByKey = {};
    rows.forEach(function (r) {
      var st = STATUSES[r.course.status] || STATUSES.completed;
      if (r.superseded && policy !== 'all') { /* credits handled by the kept attempt */ }
      var earns = (st.inGPA && r.conv && r.conv.valid && r.passed && r.course.status !== 'failed') || (!st.inGPA && st.earns);
      if (!earns) return;
      if (policy === 'all') { earned += r.credits; return; }
      var k = courseKey(r.course);
      earnedByKey[k] = Math.max(earnedByKey[k] || 0, r.credits);
    });
    Object.keys(earnedByKey).forEach(function (k) { earned += earnedByKey[k]; });

    return {
      gpa: sumW > 0 ? sumWP / sumW : null,
      totalWeight: sumW, totalWeighted: sumWP, attemptedCredits: attempted, earnedCredits: earned,
      counted: n, rows: rows, highest: hi, lowest: lo, gpaMax: sys.gpaMax
    };
  }

  function order(r) { var c = r.course; return (isNum(c.termOrder) ? c.termOrder : -1) * 1e13 + (c.createdAt || 0); }
  function lowestPoints(sys) {
    if (sys.method === 'table') return Math.min.apply(null, (sys.bands || [{ points: 0 }]).map(function (b) { return b.points; }));
    if (sys.method === 'native') return sys.inputMin;
    return 0;
  }

  /**
   * Per-term and cumulative GPA through each term.
   * terms: [{id,name,year,order}] ; courses carry termId.
   */
  function timeline(courses, terms, sys, opts) {
    var sorted = terms.slice().sort(function (a, b) { return a.order - b.order; });
    var out = [];
    var acc = [];
    sorted.forEach(function (t) {
      var inTerm = courses.filter(function (c) { return c.termId === t.id; });
      acc = acc.concat(inTerm);
      var term = computeGPA(inTerm, sys, opts); // retake policy applies only within the term
      var cum = computeGPA(acc, sys, opts);
      out.push({ term: t, gpa: term.gpa, credits: term.attemptedCredits, earned: cum.earnedCredits, counted: term.counted, cumulative: cum.gpa, cumWeight: cum.totalWeight, courses: inTerm.length });
    });
    return out;
  }

  function byYear(courses, terms, sys, opts) {
    var years = [];
    var map = {};
    terms.slice().sort(function (a, b) { return a.order - b.order; }).forEach(function (t) {
      var y = String(t.year || 'No year');
      if (!map[y]) { map[y] = []; years.push(y); }
      map[y].push(t.id);
    });
    return years.map(function (y) {
      var cs = courses.filter(function (c) { return map[y].indexOf(c.termId) >= 0; });
      var r = computeGPA(cs, sys, opts);
      return { year: y, gpa: r.gpa, credits: r.attemptedCredits, counted: r.counted };
    });
  }

  /**
   * Goal: average needed over `remaining` future weight to reach `target`.
   * current: present GPA (points); done: weight already counted.
   */
  function goal(current, done, remaining, target, sys) {
    var max = sys.gpaMax, min = lowestPoints(sys);
    var res = { target: target, current: current, done: done, remaining: remaining, gpaMax: max };
    if (!(remaining > 0)) {
      res.status = 'no-remaining';
      res.achievable = current != null && current >= target - 1e-9;
      res.maxAchievable = current; res.minAchievable = current;
      return res;
    }
    var cur = current == null ? 0 : current;
    var d = current == null ? 0 : done;
    var total = d + remaining;
    res.required = (target * total - cur * d) / remaining;
    res.maxAchievable = (cur * d + max * remaining) / total;
    res.minAchievable = (cur * d + min * remaining) / total;
    if (target > max + 1e-9) { res.status = 'above-scale'; res.achievable = false; }
    else if (res.required > max + 1e-9) { res.status = 'impossible'; res.achievable = false; }
    else if (res.required <= min + 1e-9) { res.status = 'guaranteed'; res.achievable = true; }
    else { res.status = 'possible'; res.achievable = true; }
    res.requiredGrade = res.achievable ? gradeForPoints(sys, Math.max(res.required, min)) : null;
    // Credits that would be needed at the maximum grade, if impossible with the given remaining weight
    if (res.status === 'impossible' && current != null && max > target) {
      res.weightNeededAtMax = d * (target - cur) / (max - target);
    }
    return res;
  }

  /** Cumulative GPA after adding `w` weight at `p` points. */
  function project(current, done, w, p) {
    var cur = current == null ? 0 : current, d = current == null ? 0 : done;
    return d + w > 0 ? (cur * d + p * w) / (d + w) : null;
  }

  /** Proportional (linear) position of a grade between two ranges — approximation only. */
  function proportional(value, fromMin, fromMax, toMin, toMax) {
    return toMin + (value - fromMin) / (fromMax - fromMin) * (toMax - toMin);
  }

  var Engine = {
    PRESETS: PRESETS, STATUSES: STATUSES,
    presets: function () { return clone(PRESETS); },
    convert: convert, gradeForPoints: gradeForPoints, computeGPA: computeGPA, timeline: timeline, byYear: byYear,
    goal: goal, project: project, proportional: proportional, validateSystem: validateSystem, systemKind: systemKind,
    sortedBands: sortedBands, fmt: fmt, toNum: toNum, courseKey: courseKey, lowestPoints: lowestPoints, normLabel: normLabel
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = Engine;
  else root.GPAEngine = Engine;
})(this);
