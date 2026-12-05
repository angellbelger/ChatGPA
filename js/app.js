/*
 * ChatGPA — application layer (state, persistence, rendering, interactions).
 * All maths lives in engine.js; all chart drawing in charts.js.
 */
(function () {
  'use strict';
  var E = window.GPAEngine, Ch = window.Charts, esc = Ch.esc;
  var KEY = 'smartgpa.v2'; // storage keys keep the original name so existing data still loads
  // Chart colours come from the active theme (validated pairs in style.css).
  var S1, S2, BAD;
  function themeColors() {
    var cs = getComputedStyle(document.documentElement);
    S1 = cs.getPropertyValue('--c-term').trim(); S2 = cs.getPropertyValue('--c-cum').trim(); BAD = cs.getPropertyValue('--bad').trim();
  }

  // ================================================================= state
  function defaults() {
    return {
      version: 2,
      systems: E.presets().map(function (s) { s.builtIn = true; return s; }),
      activeSystemId: 'us-letter-4',
      settings: { weighting: 'credits', retake: 'latest', decimals: 2, rounding: 'round', programCredits: null, target: null },
      terms: [], courses: [],
      sim: { overrides: {}, extras: [] },
      ui: { tab: 'courses', group: 'term', lastTerm: '', lastStatus: 'completed', lastCredits: 3, goalRemaining: null, impactCredits: 3, fYear: '', fTerm: '', cvValue: '', cvFrom: '' },
      lastBackup: null
    };
  }
  var state = load();
  function load() {
    var d = defaults();
    try {
      var raw = localStorage.getItem(KEY);
      if (!raw) return d;
      return merge(d, JSON.parse(raw));
    } catch (e) { console.warn('ChatGPA: could not read saved data', e); return d; }
  }
  function merge(d, s) {
    if (!s || typeof s !== 'object') return d;
    var out = d;
    if (Array.isArray(s.systems) && s.systems.length) out.systems = s.systems;
    // make sure every built-in preset still exists (e.g. after an update)
    E.presets().forEach(function (p) { if (!out.systems.some(function (x) { return x.id === p.id; })) { p.builtIn = true; out.systems.push(p); } });
    if (s.activeSystemId && out.systems.some(function (x) { return x.id === s.activeSystemId; })) out.activeSystemId = s.activeSystemId;
    out.settings = Object.assign(d.settings, s.settings || {});
    out.terms = Array.isArray(s.terms) ? s.terms.filter(function (t) { return t && t.id; }) : [];
    out.courses = Array.isArray(s.courses) ? s.courses.filter(function (c) { return c && c.id; }) : [];
    out.sim = s.sim && typeof s.sim === 'object' ? { overrides: s.sim.overrides || {}, extras: s.sim.extras || [] } : d.sim;
    out.ui = Object.assign(d.ui, s.ui || {});
    out.lastBackup = s.lastBackup || null;
    return out;
  }
  var saveTimer;
  function save() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(function () {
      try { localStorage.setItem(KEY, JSON.stringify(state)); }
      catch (e) { toast('Could not save in this browser (storage full or blocked). Export a backup.'); }
    }, 120);
  }
  function commit() { save(); render(); }

  // ================================================================ helpers
  function $(s, r) { return (r || document).querySelector(s); }
  function $$(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  function uid() { return (window.crypto && crypto.randomUUID) ? crypto.randomUUID() : 'id' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }
  function sys() { return state.systems.filter(function (s) { return s.id === state.activeSystemId; })[0] || state.systems[0]; }
  function dec() { return +state.settings.decimals || 2; }
  function g(n) { return E.fmt(n, dec(), state.settings.rounding); }
  function num(v) { var n = E.toNum(v); return isFinite(n) ? n : null; }
  function credFmt(n) { return (Math.round(n * 100) / 100).toString(); }
  function sortedTerms() { return state.terms.slice().sort(function (a, b) { return a.order - b.order; }); }
  function termById(id) { return state.terms.filter(function (t) { return t.id === id; })[0]; }
  function decorate(list) {
    var ord = {}; state.terms.forEach(function (t) { ord[t.id] = t.order; });
    return list.map(function (c) { return Object.assign({}, c, { termOrder: ord[c.termId] != null ? ord[c.termId] : -1 }); });
  }
  function opts(extra) { return Object.assign({ weighting: state.settings.weighting, retake: state.settings.retake }, extra || {}); }
  function calc(list, extra) { return E.computeGPA(decorate(list || state.courses), sys(), opts(extra)); }
  function isAverage() { return sys().method === 'native'; }
  function unitWord() { return state.settings.weighting === 'equal' ? 'courses' : (state.settings.weighting === 'custom' ? 'weight units' : 'credits'); }
  function gradeHint() { var s = sys(); return s.inputType === 'letter' ? s.bands.map(function (b) { return b.label; }).slice(0, 4).join(', ') + '…' : s.inputMin + '–' + s.inputMax; }
  function trend(a, b) {
    if (a == null || b == null) return '';
    var d = a - b;
    if (Math.abs(d) < Math.pow(10, -dec()) / 2) return '<span class="delta flat">= no change</span>';
    return '<span class="delta ' + (d > 0 ? 'up' : 'down') + '">' + (d > 0 ? '▲ +' : '▼ −') + g(Math.abs(d)) + '</span>';
  }

  var toastTimer;
  function toast(msg, actionLabel, action) {
    var t = $('#toast');
    t.innerHTML = '<span>' + esc(msg) + '</span>' + (actionLabel ? '<button type="button" class="link">' + esc(actionLabel) + '</button>' : '');
    if (actionLabel) $('button', t).onclick = function () { action(); t.classList.remove('on'); };
    t.classList.add('on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.remove('on'); }, actionLabel ? 7000 : 3500);
  }

  // ================================================================ render
  function render() {
    themeColors();
    renderTop();
    renderHero();
    renderStats();
    renderWarn();
    renderPickers();
    var tab = state.ui.tab;
    $$('.tabs [role=tab]').forEach(function (b) { var on = b.dataset.tab === tab; b.setAttribute('aria-selected', on); b.tabIndex = on ? 0 : -1; });
    $$('.panel').forEach(function (p) { p.hidden = p.id !== 'panel-' + tab; });
    ({ courses: renderCourses, insights: renderInsights, goal: renderGoal, whatif: renderSim, convert: renderConvert, scale: renderScale })[tab]();
  }

  function renderTop() {
    var s = sys();
    $('#scalePill').innerHTML = '<span class="dot"></span>' + esc(s.name);
    var b = state.lastBackup;
    $('#backupNote').textContent = b ? 'Last backup: ' + new Date(b).toLocaleString() : (state.courses.length ? 'Not backed up yet — export a JSON backup to keep your history safe.' : '');
  }

  function renderHero() {
    var s = sys(), r = calc(), tl = E.timeline(decorate(state.courses), state.terms, s, opts());
    $('#heroLabel').textContent = isAverage() ? (s.gpaMax === 100 ? 'Cumulative weighted average (%)' : 'Cumulative weighted average') : 'Cumulative GPA';
    $('#gpaValue').textContent = r.gpa == null ? '—' : g(r.gpa);
    $('#gpaValue').classList.toggle('is-empty', r.gpa == null);
    $('#gpaScale').textContent = '/ ' + E.fmt(s.gpaMax, s.gpaMax >= 10 ? 0 : 1);
    var withData = tl.filter(function (x) { return x.gpa != null; });
    var sub = '';
    if (r.gpa == null) sub = state.courses.length ? 'No graded courses count yet. Add grades to completed courses.' : 'Add your first course below — the GPA updates instantly.';
    else {
      var last = withData[withData.length - 1], prev = withData[withData.length - 2];
      sub = credFmt(r.totalWeight) + ' ' + unitWord() + ' counted across ' + r.counted + ' course' + (r.counted === 1 ? '' : 's');
      if (last) sub += '<br>Latest semester <b>' + esc(last.term.name) + '</b>: ' + g(last.gpa) + ' ' + (prev ? trend(last.gpa, prev.gpa) + ' <span class="muted">vs ' + esc(prev.term.name) + '</span>' : '');
    }
    $('#heroSub').innerHTML = sub;
    $('#explainBtn').hidden = r.gpa == null;

    var target = num(state.settings.target);
    var vals = withData.map(function (x) { return x.gpa; }).concat(withData.map(function (x) { return x.cumulative; }));
    if (target != null) vals.push(target);
    var lo = vals.length ? Math.min.apply(null, vals) : 0, step = s.gpaMax / 20;
    var yMin = Math.max(E.lowestPoints(s) || 0, Math.floor((lo - s.gpaMax * 0.08) / step) * step);
    $('#trendNote').textContent = withData.length > 1 ? (withData[withData.length - 1].cumulative >= withData[0].cumulative ? 'Cumulative trend: improving' : 'Cumulative trend: declining') : '';
    Ch.line($('#trendChart'), {
      label: 'GPA per semester and cumulative GPA',
      emptyText: 'Assign courses to semesters to see your progression',
      series: [
        { name: 'Semester GPA', color: S1, data: tl.map(function (x) { return { x: x.term.name, y: x.gpa, id: x.term.id, note: x.term.year + ' · ' + credFmt(x.credits) + ' credits' }; }) },
        { name: 'Cumulative', color: S2, data: tl.map(function (x) { return { x: x.term.name, y: x.cumulative }; }) }
      ],
      yMin: yMin, yMax: s.gpaMax, refs: target != null ? [{ y: target, label: 'Target ' + g(target) }] : [], fmt: g, height: 230,
      onPoint: function (id) { state.ui.tab = 'courses'; state.ui.group = 'term'; save(); render(); var el = document.getElementById('term-' + id); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
    });
  }

  function renderStats() {
    var r = calc(), s = sys(), p = num(state.settings.programCredits), target = num(state.settings.target);
    var ongoing = state.courses.filter(function (c) { return c.status === 'ongoing'; }).length;
    var items = [];
    var cred = '<b>' + credFmt(r.earnedCredits) + '</b>' + (p ? '<span class="of">/ ' + credFmt(p) + '</span>' : '');
    items.push('<div class="stat stat-ring">' + (p ? Ch.ring(r.earnedCredits / p, 38, 4, Math.round(r.earnedCredits / p * 100) + '% of program') : '') +
      '<div><span class="k">Credits earned</span><span class="v">' + cred + '</span><span class="s">' + (p ? Math.round(Math.min(1, r.earnedCredits / p) * 100) + '% of program' : '<button type="button" class="link" data-goto="scale">Set program total</button>') + '</span></div></div>');
    items.push('<div class="stat"><span class="k">Courses</span><span class="v"><b>' + state.courses.length + '</b></span><span class="s">' + (ongoing ? ongoing + ' in progress' : credFmt(r.attemptedCredits) + ' credits attempted') + '</span></div>');
    items.push('<div class="stat"><span class="k">Semesters</span><span class="v"><b>' + state.terms.length + '</b></span><span class="s">' + uniqueYears().length + ' academic year' + (uniqueYears().length === 1 ? '' : 's') + '</span></div>');
    items.push('<div class="stat"><span class="k">Highest</span><span class="v"><b>' + (r.highest ? esc(r.highest.conv.label) : '—') + '</b></span><span class="s" title="' + (r.highest ? esc(r.highest.course.name) : '') + '">' + (r.highest ? esc(r.highest.course.name) : 'no graded courses') + '</span></div>');
    items.push('<div class="stat"><span class="k">Lowest</span><span class="v"><b>' + (r.lowest ? esc(r.lowest.conv.label) : '—') + '</b></span><span class="s" title="' + (r.lowest ? esc(r.lowest.course.name) : '') + '">' + (r.lowest ? esc(r.lowest.course.name) : '—') + '</span></div>');
    var gap = '';
    if (target != null && r.gpa != null) gap = r.gpa >= target - 1e-9 ? '✓ reached' : g(target - r.gpa) + ' to go';
    items.push('<div class="stat"><span class="k">Target</span><span class="v"><b>' + (target != null ? g(target) : '—') + '</b></span><span class="s">' + (target != null ? gap : '<button type="button" class="link" data-goto="goal">Set a target</button>') + '</span></div>');
    $('#stats').innerHTML = items.join('');
  }
  function uniqueYears() { var y = []; sortedTerms().forEach(function (t) { if (y.indexOf(String(t.year)) < 0) y.push(String(t.year)); }); return y; }

  function renderWarn() {
    var r = calc();
    var bad = r.rows.filter(function (x) { return x.conv && !x.conv.valid && !x.conv.empty; });
    var w = $('#scaleWarn');
    w.hidden = !bad.length;
    if (bad.length) w.innerHTML = '⚠ <b>' + bad.length + ' course' + (bad.length > 1 ? 's have grades' : ' has a grade') + ' that don’t fit ' + esc(sys().name) + '</b> and ' + (bad.length > 1 ? 'are' : 'is') + ' left out of the GPA (e.g. ' + esc(bad[0].course.name) + ': ' + esc(bad[0].conv.error) + '). Switch scale or edit the grades.';
  }

  function renderPickers() {
    var s = sys();
    $('#gradeList').innerHTML = s.inputType === 'letter' ? s.bands.map(function (b) { return '<option value="' + esc(b.label) + '">'; }).join('') : '';
    ['#qGrade', '#eGrade', '#sGrade'].forEach(function (id) {
      var el = $(id); el.placeholder = gradeHint(); el.inputMode = s.inputType === 'letter' ? 'text' : 'decimal';
    });
    var terms = sortedTerms();
    var opts = '<option value="">No semester</option>' + terms.map(function (t) { return '<option value="' + esc(t.id) + '">' + esc(t.name) + ' · ' + esc(t.year) + '</option>'; }).join('');
    var q = $('#qTerm'); q.innerHTML = opts + '<option value="__new">＋ New semester…</option>';
    q.value = state.ui.lastTerm === 'none' ? '' : termById(state.ui.lastTerm) ? state.ui.lastTerm : (terms.length ? terms[terms.length - 1].id : '');
    $('#eTerm').innerHTML = opts;
    var st = Object.keys(E.STATUSES).map(function (k) { return '<option value="' + k + '">' + E.STATUSES[k].label + '</option>'; }).join('');
    if (!$('#qStatus').options.length) { $('#qStatus').innerHTML = st; $('#eStatus').innerHTML = st; $('#statusFilter').innerHTML = '<option value="">All statuses</option>' + st; }
    $('#qStatus').value = state.ui.lastStatus || 'completed';
    $('#codeList').innerHTML = state.courses.filter(function (c) { return c.code; }).map(function (c) { return '<option value="' + esc(c.code) + '">' + esc(c.name) + '</option>'; }).join('');
  }

  // ================================================================ courses
  var ICON = {
    edit: '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16v4Z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/></svg>',
    dup: '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><rect x="8" y="8" width="12" height="12" rx="2" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" fill="none" stroke="currentColor" stroke-width="1.7"/></svg>',
    del: '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M5 7h14M10 7V4h4v3m-7 0 1 13h8l1-13" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/></svg>',
    up: '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="m6 15 6-6 6 6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
    down: '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="m6 9 6 6 6-6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
    note: '<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path d="M5 4h14v12l-4 4H5V4Zm10 16v-4h4M8 9h8M8 13h5" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>'
  };

  function renderCourses() {
    $$('.seg [data-group]').forEach(function (b) { b.setAttribute('aria-checked', b.dataset.group === state.ui.group); });
    var list = $('#courseList');
    if (!state.courses.length && !state.terms.length) {
      list.innerHTML = '<div class="empty"><img class="empty-logo" src="images/chatgpa-logo.png" alt="ChatGPA"><h3>Start your academic record</h3><p>Add courses with the form above — your GPA, semester trend and credits update as you type. Choose your institution’s grading system under <button type="button" class="link" data-goto="scale">Scale &amp; settings</button> first if it isn’t ' + esc(sys().name) + '.</p><p><button type="button" class="btn" data-act="sample">Explore with sample data</button></p></div>';
      return;
    }
    var q = $('#search').value.trim().toLowerCase(), sf = $('#statusFilter').value;
    var r = calc(), rowById = {};
    r.rows.forEach(function (x) { rowById[x.course.id] = x; });
    function match(c) {
      if (sf && c.status !== sf) return false;
      if (!q) return true;
      return [c.name, c.code, c.notes, c.grade].join(' ').toLowerCase().indexOf(q) >= 0;
    }
    var groups = [];
    if (state.ui.group === 'year') {
      uniqueYears().forEach(function (y) {
        var ids = state.terms.filter(function (t) { return String(t.year) === y; }).map(function (t) { return t.id; });
        groups.push({ key: 'y' + y, title: y, kind: 'year', courses: state.courses.filter(function (c) { return ids.indexOf(c.termId) >= 0; }) });
      });
    } else {
      sortedTerms().forEach(function (t) { groups.push({ key: t.id, title: t.name, sub: t.year, kind: 'term', term: t, courses: state.courses.filter(function (c) { return c.termId === t.id; }) }); });
    }
    var orphans = state.courses.filter(function (c) { return !termById(c.termId); });
    if (orphans.length) groups.push({ key: 'none', title: 'No semester', kind: 'none', courses: orphans });

    var html = groups.map(function (gr, gi) {
      var shown = gr.courses.filter(match);
      if ((q || sf) && !shown.length) return '';
      var gs = calc(gr.courses);
      var head = '<header class="g-head"' + (gr.kind === 'term' ? ' id="term-' + esc(gr.key) + '"' : '') + '>' +
        '<div class="g-title"><h3>' + esc(gr.title) + '</h3>' + (gr.sub ? '<span class="muted">' + esc(gr.sub) + '</span>' : '') + '</div>' +
        '<div class="g-meta"><span class="g-gpa" title="GPA for this group">' + (gs.gpa == null ? '—' : g(gs.gpa)) + '</span><span class="muted">' + credFmt(gr.courses.reduce(function (a, c) { return a + (+c.credits || 0); }, 0)) + ' cr · ' + gr.courses.length + ' course' + (gr.courses.length === 1 ? '' : 's') + '</span></div>' +
        '<div class="g-act">' +
        (gs.gpa != null ? '<button type="button" class="link" data-act="explain-group" data-key="' + esc(gr.key) + '" data-kind="' + gr.kind + '">Breakdown</button>' : '') +
        (gr.kind === 'term' ? '<button type="button" class="icon" data-act="term-up" data-id="' + esc(gr.key) + '" aria-label="Move ' + esc(gr.title) + ' earlier"' + (gi === 0 ? ' disabled' : '') + '>' + ICON.up + '</button>' +
          '<button type="button" class="icon" data-act="term-down" data-id="' + esc(gr.key) + '" aria-label="Move ' + esc(gr.title) + ' later"' + (gi === state.terms.length - 1 ? ' disabled' : '') + '>' + ICON.down + '</button>' +
          '<button type="button" class="icon" data-act="term-edit" data-id="' + esc(gr.key) + '" aria-label="Rename ' + esc(gr.title) + '">' + ICON.edit + '</button>' +
          '<button type="button" class="icon" data-act="term-del" data-id="' + esc(gr.key) + '" aria-label="Delete ' + esc(gr.title) + '">' + ICON.del + '</button>' : '') +
        '</div></header>';
      var rows = shown.slice().sort(function (a, b) { return (termById(a.termId) || { order: 1e9 }).order - (termById(b.termId) || { order: 1e9 }).order || a.createdAt - b.createdAt; }).map(function (c) { return courseRow(c, rowById[c.id], gr.kind === 'year'); }).join('');
      if (!rows) rows = '<p class="g-empty">No courses yet — pick “' + esc(gr.title) + '” in the form above and add one.</p>';
      return '<section class="group">' + head + '<div class="rows">' + rows + '</div></section>';
    }).join('');
    list.innerHTML = html || '<div class="empty"><p>No courses match your search.</p></div>';
  }

  function courseRow(c, row, showTerm) {
    var st = E.STATUSES[c.status] || E.STATUSES.completed;
    var conv = row && row.conv;
    var grade, pts = '', contrib;
    if (conv && conv.valid) {
      grade = '<b>' + esc(sys().inputType === 'letter' || sys().method === 'table' ? conv.label : c.grade) + '</b>';
      if (sys().method === 'table' && sys().inputType === 'numeric') grade = '<b>' + esc(c.grade) + '</b><span class="lbl">' + esc(conv.label) + '</span>';
      pts = isAverage() ? '' : g(conv.points) + ' pts';
    } else grade = '<b class="muted">' + (c.grade ? esc(c.grade) : '—') + '</b>';
    if (row && row.counted) contrib = '<span title="' + esc(g(row.points) + ' × ' + credFmt(row.weight) + ' (' + state.settings.weighting + ')') + '">' + g(row.product) + '</span>';
    else contrib = '<span class="muted small">' + esc(row ? row.reason : '') + '</span>';
    var t = termById(c.termId);
    var cls = 'course' + (c.status === 'failed' || (row && row.counted && !row.passed) ? ' is-fail' : '') + (row && !row.counted ? ' is-out' : '');
    return '<div class="' + cls + '" data-id="' + esc(c.id) + '">' +
      '<div class="c-main"><span class="c-name">' + esc(c.name) + '</span>' +
      (c.code ? '<span class="c-code">' + esc(c.code) + '</span>' : '') +
      (c.status !== 'completed' ? '<span class="tag tag-' + esc(c.status) + '">' + esc(st.label) + '</span>' : '') +
      (row && row.counted && !row.passed && c.status !== 'failed' ? '<span class="tag tag-failed">Below pass</span>' : '') +
      (c.notes ? '<span class="c-note" title="' + esc(c.notes) + '">' + ICON.note + '</span>' : '') +
      (showTerm && t ? '<span class="muted small">' + esc(t.name) + '</span>' : '') + '</div>' +
      '<div class="c-grade">' + grade + (pts ? '<span>' + pts + '</span>' : '') + '</div>' +
      '<div class="c-cred"><b>' + credFmt(+c.credits || 0) + '</b><span>cr</span></div>' +
      '<div class="c-contrib">' + contrib + '</div>' +
      '<div class="c-act">' +
      '<button type="button" class="icon" data-act="edit" aria-label="Edit ' + esc(c.name) + '">' + ICON.edit + '</button>' +
      '<button type="button" class="icon" data-act="dup" aria-label="Duplicate ' + esc(c.name) + '">' + ICON.dup + '</button>' +
      '<button type="button" class="icon" data-act="del" aria-label="Delete ' + esc(c.name) + '">' + ICON.del + '</button>' +
      '</div></div>';
  }

  /** Validate course fields. Returns error string or ''. */
  function checkCourse(c) {
    if (!c.name) return 'Give the course a name.';
    if (c.credits == null || c.credits < 0) return 'Credits must be a number of 0 or more.';
    if (c.weight != null && c.weight < 0) return 'Custom weight must be 0 or more.';
    var needsGrade = c.status === 'completed';
    var gradeOptional = ['ongoing', 'planned', 'failed'].indexOf(c.status) >= 0;
    if (!String(c.grade || '').trim()) return needsGrade ? 'Completed courses need a grade (' + gradeHint() + ').' : '';
    if (!gradeOptional && !needsGrade) return '';
    var r = E.convert(sys(), c.grade);
    if (!r.valid) return r.error + '. Valid grades: ' + gradeHint() + '.';
    return '';
  }

  var seq = 0;
  function addCourse(fields) {
    var c = Object.assign({ id: uid(), createdAt: Date.now() * 1000 + (seq++ % 1000) }, fields);
    state.courses.push(c);
    return c;
  }

  // ================================================================ explain
  function explain(list, title, extra) {
    var r = calc(list, extra), s = sys(), mode = state.settings.weighting;
    var wl = { credits: 'credit hours', equal: 'equal weight (1 per course)', custom: 'custom weight' }[mode];
    var counted = r.rows.filter(function (x) { return x.counted; }), out = r.rows.filter(function (x) { return !x.counted; });
    var h = '<p class="formula">' + (isAverage() ? 'Average' : 'GPA') + ' = Σ(points × weight) ÷ Σ(weight) = <b>' + g(r.totalWeighted) + '</b> ÷ <b>' + credFmt(r.totalWeight) + '</b> = <b class="accent">' + (r.gpa == null ? '—' : g(r.gpa)) + '</b></p>' +
      '<p class="muted">Scale: ' + esc(s.name) + ' (' + esc(E.systemKind(s)) + '). Weight: ' + wl + '. Retakes: ' + esc($('#setRetake option[value=' + state.settings.retake + ']').textContent.toLowerCase()) + '. Values are kept at full precision and only rounded for display.</p>' +
      '<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Course</th><th>Grade</th><th>Conversion</th><th class="n">Points</th><th class="n">× Weight</th><th class="n">= Contribution</th></tr></thead><tbody>' +
      counted.map(function (x) { return '<tr><td>' + esc(x.course.name) + (x.course.code ? ' <span class="muted">' + esc(x.course.code) + '</span>' : '') + '</td><td>' + esc(x.course.grade == null || x.course.grade === '' ? x.conv.label : x.course.grade) + '</td><td class="muted small">' + esc(x.conv.rule) + '</td><td class="n">' + E.fmt(x.points, 4).replace(/\.?0+$/, '') + '</td><td class="n">' + credFmt(x.weight) + '</td><td class="n">' + E.fmt(x.product, 4).replace(/\.?0+$/, '') + '</td></tr>'; }).join('') +
      '</tbody><tfoot><tr><td colspan="4">Total</td><td class="n">' + credFmt(r.totalWeight) + '</td><td class="n">' + E.fmt(r.totalWeighted, 4).replace(/\.?0+$/, '') + '</td></tr></tfoot></table></div>' +
      '<p class="muted">Credits attempted (in GPA): ' + credFmt(r.attemptedCredits) + ' · Credits earned (passed, incl. pass/fail & transfer): ' + credFmt(r.earnedCredits) + '</p>';
    if (out.length) h += '<h4>Not counted</h4><ul class="plain">' + out.map(function (x) { return '<li>' + esc(x.course.name) + ' — <span class="muted">' + esc(x.reason) + '</span></li>'; }).join('') + '</ul>';
    $('#explainTitle').textContent = title;
    $('#explainBody').innerHTML = h;
    $('#explainDialog').showModal();
  }

  // ================================================================ insights
  function renderInsights() {
    var s = sys(), years = uniqueYears();
    if (years.indexOf(state.ui.fYear) < 0) state.ui.fYear = '';
    $('#fYear').innerHTML = '<option value="">All years</option>' + years.map(function (y) { return '<option>' + esc(y) + '</option>'; }).join('');
    $('#fYear').value = state.ui.fYear;
    var terms = sortedTerms().filter(function (t) { return !state.ui.fYear || String(t.year) === state.ui.fYear; });
    if (!terms.some(function (t) { return t.id === state.ui.fTerm; })) state.ui.fTerm = '';
    $('#fTerm').innerHTML = '<option value="">All semesters</option>' + terms.map(function (t) { return '<option value="' + esc(t.id) + '">' + esc(t.name) + '</option>'; }).join('');
    $('#fTerm').value = state.ui.fTerm;
    var ids = state.ui.fTerm ? [state.ui.fTerm] : terms.map(function (t) { return t.id; });
    var sel = state.courses.filter(function (c) { return (!state.ui.fYear && !state.ui.fTerm) ? true : ids.indexOf(c.termId) >= 0; });
    var r = calc(sel);
    $('#fNote').textContent = sel.length + ' courses · ' + (r.gpa == null ? 'no GPA' : (isAverage() ? 'average ' : 'GPA ') + g(r.gpa));

    var tl = E.timeline(decorate(state.courses), state.terms, s, opts());
    var target = num(state.settings.target);
    Ch.bars($('#cTerms'), {
      label: 'GPA per semester', emptyText: 'Create semesters and assign courses',
      items: tl.filter(function (x) { return !state.ui.fYear || String(x.term.year) === state.ui.fYear; }).map(function (x) {
        return { label: x.term.name, value: x.gpa, id: x.term.id, sub: x.term.year + ' · ' + credFmt(x.credits) + ' credits · cumulative ' + g(x.cumulative), color: x.term.id === state.ui.fTerm ? S2 : S1 };
      }), max: s.gpaMax, fmt: g, refs: target != null ? [{ y: target, label: 'Target' }] : [],
      onClick: function (id) { state.ui.fTerm = state.ui.fTerm === id ? '' : id; save(); renderInsights(); }
    });
    var yr = E.byYear(decorate(state.courses), state.terms, s, opts());
    Ch.bars($('#cYears'), {
      label: 'GPA per academic year', emptyText: 'Give your semesters an academic year',
      items: yr.map(function (y) { return { label: y.year, value: y.gpa, sub: credFmt(y.credits) + ' credits in GPA', color: y.year === state.ui.fYear ? S2 : S1, id: y.year }; }),
      max: s.gpaMax, fmt: g, onClick: function (y) { state.ui.fYear = state.ui.fYear === y ? '' : y; state.ui.fTerm = ''; save(); renderInsights(); }
    });
    // distribution
    var counted = r.rows.filter(function (x) { return x.counted; });
    var dist = [];
    if (s.method === 'table') {
      var seen = {};
      E.sortedBands(s).forEach(function (b) { if (!seen[b.label]) { seen[b.label] = 1; dist.push({ label: b.label, value: 0, pts: b.points }); } });
      counted.forEach(function (x) { dist.forEach(function (d) { if (d.label === x.conv.label) d.value++; }); });
      $('#cDistNote').textContent = 'Courses per grade, for the selection';
    } else {
      var lo = s.inputMin, hi = s.inputMax, n = 10, w = (hi - lo) / n;
      for (var i = n - 1; i >= 0; i--) dist.push({ label: E.fmt(lo + i * w, w < 1 ? 1 : 0) + '–' + E.fmt(lo + (i + 1) * w, w < 1 ? 1 : 0), value: 0, a: lo + i * w });
      counted.forEach(function (x) { var gr = E.toNum(x.course.grade); var k = Math.min(n - 1, Math.floor((gr - lo) / w)); dist[n - 1 - k].value++; });
      $('#cDistNote').textContent = 'Courses per grade range, for the selection';
    }
    Ch.bars($('#cDist'), { label: 'Grade distribution', emptyText: 'No graded courses in this selection', items: counted.length ? dist.map(function (d) { return { label: d.label, value: d.value, sub: d.value + ' course' + (d.value === 1 ? '' : 's') }; }) : [], fmt: function (v) { return String(Math.round(v)); } });
    // credits
    var p = num(state.settings.programCredits);
    var maxE = tl.length ? tl[tl.length - 1].earned : 0;
    $('#cCredNote').textContent = p ? 'Earned credits after each semester · program total ' + credFmt(p) : 'Earned credits after each semester';
    Ch.line($('#cCredits'), {
      label: 'Credit accumulation', emptyText: 'Create semesters to see credit accumulation',
      series: [{ name: 'Credits earned', color: S1, fill: true, data: tl.map(function (x) { return { x: x.term.name, y: x.earned, note: credFmt(x.credits) + ' credits in this semester' }; }) }],
      yMin: 0, yMax: Math.max(p || 0, maxE, 1) * 1.08, refs: p ? [{ y: p, label: 'Graduation ' + credFmt(p) }] : [], fmt: credFmt, tickFmt: function (v) { return Math.round(v); }, height: 220
    });
    // course performance
    Ch.bars($('#cCourses'), {
      label: 'Grade points per course', horizontal: true, emptyText: 'No graded courses in this selection', max: s.gpaMax, fmt: g,
      items: counted.slice().sort(function (a, b) { return b.points - a.points; }).map(function (x) {
        var t = termById(x.course.termId);
        return { label: x.course.name, value: x.points, sub: (x.conv.label !== String(x.course.grade) ? x.course.grade + ' → ' + x.conv.label + ' · ' : '') + credFmt(x.credits) + ' cr' + (t ? ' · ' + t.name : ''), color: x.passed ? S1 : BAD };
      })
    });
    $('#insightTable').innerHTML = '<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Semester</th><th>Year</th><th class="n">Semester GPA</th><th class="n">Cumulative</th><th class="n">Credits in GPA</th><th class="n">Earned to date</th></tr></thead><tbody>' +
      tl.map(function (x) { return '<tr><td>' + esc(x.term.name) + '</td><td>' + esc(x.term.year) + '</td><td class="n">' + g(x.gpa) + '</td><td class="n">' + g(x.cumulative) + '</td><td class="n">' + credFmt(x.credits) + '</td><td class="n">' + credFmt(x.earned) + '</td></tr>'; }).join('') + '</tbody></table></div>';
  }

  // ================================================================ goal
  function goalInputs() {
    var r = calc();
    var use = $('#gUseRecords').checked;
    var cur = use ? r.gpa : num($('#gCurrent').value);
    var done = use ? r.totalWeight : num($('#gDone').value) || 0;
    return { cur: cur, done: done, rem: num($('#gRemaining').value), target: num($('#gTarget').value), r: r };
  }
  function renderGoal() {
    var s = sys(), r = calc(), p = num(state.settings.programCredits);
    var u = unitWord();
    $('#gRemainingLabel').textContent = 'Remaining ' + u;
    $('#gDoneLabel').textContent = 'Completed ' + u + ' (counted in GPA)';
    $('#gTarget').max = s.gpaMax;
    if (document.activeElement !== $('#gTarget')) $('#gTarget').value = state.settings.target != null ? state.settings.target : '';
    if (document.activeElement !== $('#gRemaining')) {
      var rem = state.ui.goalRemaining != null ? state.ui.goalRemaining : (p && state.settings.weighting === 'credits' ? Math.max(0, p - r.earnedCredits) : 30);
      $('#gRemaining').value = rem;
    }
    if ($('#gUseRecords').checked) {
      $('#gCurrent').value = r.gpa == null ? '' : +r.gpa.toFixed(4);
      $('#gDone').value = r.totalWeight;
    }
    $('#gCurrent').disabled = $('#gDone').disabled = $('#gUseRecords').checked;
    $('#gImpactCr').value = state.ui.impactCredits;
    updateGoal();
  }
  function updateGoal() {
    var s = sys(), i = goalInputs(), out = $('#goalOut'), u = unitWord();
    var min = E.lowestPoints(s), max = s.gpaMax;
    var sl = $('#gSlider'); sl.min = min; sl.max = max; sl.step = max >= 10 ? 0.1 : 0.01;
    if (i.target == null) {
      out.innerHTML = '<div class="verdict"><p class="muted">Enter a target ' + (isAverage() ? 'average' : 'GPA') + ' to see what you need.</p></div>';
    } else if (i.rem == null) {
      out.innerHTML = '<div class="verdict"><p class="muted">Enter how many ' + u + ' you still have to take.</p></div>';
    } else {
      var res = E.goal(i.cur, i.done, i.rem, i.target, s), h = '';
      var formula = '<p class="formula small">Required = (target × (done + remaining) − current × done) ÷ remaining = (' + g(i.target) + ' × ' + credFmt(i.done + i.rem) + ' − ' + g(i.cur || 0) + ' × ' + credFmt(i.done) + ') ÷ ' + credFmt(i.rem) + ' = <b>' + (res.required == null ? '—' : g(res.required)) + '</b></p>';
      if (res.status === 'possible') {
        h = '<div class="verdict ok"><span class="v-icon" aria-hidden="true">✓</span><div><p class="v-title">Achievable</p><p>You need an average of <b class="big">' + g(res.required) + '</b> points over your remaining ' + credFmt(i.rem) + ' ' + u + (res.requiredGrade && s.method === 'table' ? ' — e.g. <b>' + esc(res.requiredGrade.label) + '</b>' + (s.inputType === 'numeric' ? ' (≥ ' + esc(res.requiredGrade.grade) + ')' : '') + ' or better in every course, or any mix that averages ' + g(res.required) : (res.requiredGrade && s.method === 'linear' ? ' — a grade of about <b>' + esc(res.requiredGrade.label) + '</b> on average' : '')) + '.</p></div></div>';
      } else if (res.status === 'guaranteed') {
        h = '<div class="verdict ok"><span class="v-icon" aria-hidden="true">✓</span><div><p class="v-title">Already secured</p><p>Even with the lowest possible grades you would finish at <b>' + g(res.minAchievable) + '</b>, which is at or above your target.</p></div></div>';
      } else if (res.status === 'above-scale') {
        h = '<div class="verdict bad"><span class="v-icon" aria-hidden="true">✕</span><div><p class="v-title">Not possible on this scale</p><p>The target ' + g(i.target) + ' is above the scale maximum of ' + g(max) + '.</p></div></div>';
      } else if (res.status === 'impossible') {
        h = '<div class="verdict bad"><span class="v-icon" aria-hidden="true">✕</span><div><p class="v-title">Not reachable with ' + credFmt(i.rem) + ' ' + u + '</p><p>You would need an average of <b>' + g(res.required) + '</b>, but the maximum is ' + g(max) + '. Even with perfect grades your cumulative tops out at <b class="big">' + g(res.maxAchievable) + '</b>.' +
          (res.weightNeededAtMax ? ' Reaching ' + g(i.target) + ' with straight maximum grades would take about <b>' + credFmt(Math.ceil(res.weightNeededAtMax * 10) / 10) + ' ' + u + '</b>.' : '') + '</p></div></div>';
      } else {
        h = '<div class="verdict"><p>No remaining ' + u + ': your ' + (isAverage() ? 'average' : 'GPA') + ' stays at ' + g(i.cur) + (res.achievable ? ' — target reached.' : ' — below target.') + '</p></div>';
      }
      out.innerHTML = h + (res.required != null ? formula : '') +
        (res.maxAchievable != null && res.status !== 'no-remaining' ? '<div class="range"><span>Possible final range</span><b>' + g(res.minAchievable) + ' – ' + g(res.maxAchievable) + '</b></div>' : '');
      if (!sl.dataset.touched) sl.value = res.required != null ? Math.min(max, Math.max(min, res.required)) : (i.cur || max * 0.75);
    }
    // slider scenario
    var avg = +sl.value, rem = i.rem || 0;
    var after = E.project(i.cur, i.done, rem, avg);
    $('#gSliderOut').innerHTML = g(avg) + ' <span class="muted">avg</span>';
    $('#gSliderNote').innerHTML = rem > 0 ? 'Averaging <b>' + g(avg) + '</b> ' + (s.method === 'table' && E.gradeForPoints(s, avg) ? '(≈ ' + esc(E.gradeForPoints(s, avg).label) + ') ' : '') + 'over ' + credFmt(rem) + ' ' + u + ' → projected cumulative <b class="accent">' + g(after) + '</b> ' + trend(after, i.cur) : 'Set remaining ' + u + ' to simulate.';
    var steps = 10, pts = [];
    for (var k = 0; k <= steps; k++) { var a = min + (max - min) * k / steps; pts.push({ x: E.fmt(a, max >= 10 ? 1 : 2), y: rem > 0 ? E.project(i.cur, i.done, rem, a) : null, note: 'future average ' + g(a) }); }
    var refs = [];
    if (i.target != null) refs.push({ y: i.target, label: 'Target ' + g(i.target) });
    Ch.line($('#cGoal'), { label: 'Projected cumulative GPA by future average', emptyText: 'Enter remaining ' + u, series: [{ name: 'Projected cumulative', color: S1, data: pts }], yMin: min, yMax: max, refs: refs, fmt: g, height: 200 });
    // impact table
    var cr = num($('#gImpactCr').value) || 0, rows = [];
    if (s.method === 'table') {
      var seen = {};
      E.sortedBands(s).forEach(function (b) { var k2 = b.label; if (!seen[k2]) { seen[k2] = 1; rows.push({ label: b.label + (b.min != null && s.inputType === 'numeric' ? ' (≥' + b.min + ')' : ''), pts: b.points }); } });
    } else {
      for (var j = 10; j >= 0; j--) { var gr = s.inputMin + (s.inputMax - s.inputMin) * j / 10; var cv = E.convert(s, gr); rows.push({ label: E.fmt(gr, s.inputMax > 10 ? 0 : 1), pts: cv.points }); }
    }
    $('#impactTable').innerHTML = i.cur == null ? '<p class="muted">Add graded courses to see the impact of the next one.</p>' :
      '<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Grade</th><th class="n">Points</th><th class="n">New ' + (isAverage() ? 'average' : 'GPA') + '</th><th class="n">Change</th></tr></thead><tbody>' +
      rows.map(function (x) { var ng = E.project(i.cur, i.done, cr, x.pts); return '<tr><td>' + esc(x.label) + '</td><td class="n">' + g(x.pts) + '</td><td class="n">' + g(ng) + '</td><td class="n">' + trend(ng, i.cur) + '</td></tr>'; }).join('') + '</tbody></table></div>';
  }

  // ================================================================ what-if
  function simCourses() {
    var ov = state.sim.overrides;
    var list = state.courses.map(function (c) {
      var o = ov[c.id] || {};
      var copy = Object.assign({}, c);
      if (o.grade != null && o.grade !== '') { copy.grade = o.grade; if (c.status === 'failed' && E.convert(sys(), o.grade).passed) copy.status = 'completed'; }
      if (o.include === false) copy.status = 'withdrawn';
      return copy;
    });
    var maxOrder = state.terms.reduce(function (m, t) { return Math.max(m, t.order); }, 0) + 1;
    state.sim.extras.forEach(function (x, i) {
      list.push({ id: x.id, name: x.name, code: x.code, grade: x.grade, points: x.points, credits: x.credits, status: 'completed', termId: '__sim', createdAt: 9e15 + i, _order: maxOrder });
    });
    return list;
  }
  function simCalc() {
    var ord = {}; state.terms.forEach(function (t) { ord[t.id] = t.order; });
    var list = simCourses().map(function (c) { return Object.assign({}, c, { termOrder: c.termId === '__sim' ? c._order : (ord[c.termId] != null ? ord[c.termId] : -1) }); });
    return E.computeGPA(list, sys(), opts({ projection: true }));
  }
  function renderSim() {
    $('#simPolicy').textContent = $('#setRetake option[value=' + state.settings.retake + ']').textContent.toLowerCase();
    $('#bPointsLabel').textContent = 'Average ' + (isAverage() ? 'grade' : 'GPA points') + ' (0–' + sys().gpaMax + ')';
    $('#bPoints').max = sys().gpaMax;
    if (!$('#bPoints').value) $('#bPoints').value = sys().gpaMax;
    renderSimCompare();
    var r = simCalc(), byId = {};
    r.rows.forEach(function (x) { byId[x.course.id] = x; });
    var rows = state.courses.slice().sort(function (a, b) { return (termById(a.termId) || { order: 1e9 }).order - (termById(b.termId) || { order: 1e9 }).order || a.createdAt - b.createdAt; }).map(function (c) {
      var o = state.sim.overrides[c.id] || {}, x = byId[c.id], t = termById(c.termId);
      var changed = (o.grade != null && o.grade !== '') || o.include === false;
      return '<div class="sim-row' + (changed ? ' changed' : '') + '" data-id="' + esc(c.id) + '">' +
        '<label class="sim-inc"><input type="checkbox" data-sim="include"' + (o.include === false ? '' : ' checked') + ' aria-label="Include ' + esc(c.name) + '"></label>' +
        '<div class="c-main"><span class="c-name">' + esc(c.name) + '</span>' + (c.code ? '<span class="c-code">' + esc(c.code) + '</span>' : '') + (c.status !== 'completed' ? '<span class="tag tag-' + esc(c.status) + '">' + esc(E.STATUSES[c.status].label) + '</span>' : '') + (t ? '<span class="muted small">' + esc(t.name) + '</span>' : '') + '</div>' +
        '<div class="sim-actual"><span class="muted small">Actual</span> ' + (c.grade ? esc(c.grade) : '—') + '</div>' +
        '<div class="sim-grade"><input data-sim="grade" list="gradeList" value="' + esc(o.grade || '') + '" placeholder="' + esc(c.grade || (E.STATUSES[c.status].projectable ? 'expected' : '—')) + '" aria-label="Hypothetical grade for ' + esc(c.name) + '"></div>' +
        '<div class="sim-res small">' + simResult(x) + '</div></div>';
    }).join('');
    var extras = state.sim.extras.map(function (e) {
      var x = byId[e.id];
      return '<div class="sim-row hypo" data-extra="' + esc(e.id) + '"><span class="sim-inc"><span class="tag tag-hypo">Hypothetical</span></span>' +
        '<div class="c-main"><span class="c-name">' + esc(e.name) + '</span>' + (e.code ? '<span class="c-code">' + esc(e.code) + '</span>' : '') + '</div>' +
        '<div class="sim-actual muted small">' + credFmt(e.credits) + ' cr</div>' +
        '<div class="sim-grade">' + (e.points != null ? g(e.points) + ' avg' : esc(e.grade)) + '</div>' +
        '<div class="sim-res small">' + simResult(x) + ' <button type="button" class="icon" data-act="sim-del" aria-label="Remove ' + esc(e.name) + '">' + ICON.del + '</button></div></div>';
    }).join('');
    $('#simList').innerHTML = (extras + rows) || '<p class="muted">Add courses to your record, or add hypothetical ones above.</p>';
  }
  function simResult(x) {
    if (!x) return '';
    if (x.counted) return (isAverage() ? '' : g(x.points) + ' pts') + (x.passed ? '' : ' · <span class="tag tag-failed">fail</span>');
    return '<span class="muted">' + esc(x.reason) + '</span>';
  }
  function renderSimCompare() {
    var a = calc(), p = simCalc(), word = isAverage() ? 'average' : 'GPA';
    var nChanges = Object.keys(state.sim.overrides).filter(function (k) { var o = state.sim.overrides[k]; return (o.grade != null && o.grade !== '') || o.include === false; }).length + state.sim.extras.length;
    $('#simCompare').innerHTML =
      '<div class="cmp"><span class="k">Actual ' + word + '</span><span class="cmp-v">' + g(a.gpa) + '</span><span class="muted">' + credFmt(a.earnedCredits) + ' credits earned</span></div>' +
      '<div class="cmp-arrow" aria-hidden="true">→</div>' +
      '<div class="cmp hypo"><span class="k">Projected ' + word + ' <span class="tag tag-hypo">Hypothetical</span></span><span class="cmp-v">' + g(p.gpa) + '</span><span>' + trend(p.gpa, a.gpa) + ' <span class="muted">· ' + credFmt(p.earnedCredits) + ' credits · ' + nChanges + ' change' + (nChanges === 1 ? '' : 's') + '</span></span></div>';
  }

  // ================================================================ convert
  function renderConvert() {
    var sel = $('#cvFrom');
    sel.innerHTML = state.systems.map(function (s) { return '<option value="' + esc(s.id) + '">' + esc(s.name) + '</option>'; }).join('');
    sel.value = state.systems.some(function (s) { return s.id === state.ui.cvFrom; }) ? state.ui.cvFrom : state.activeSystemId;
    if (document.activeElement !== $('#cvValue')) $('#cvValue').value = state.ui.cvValue || '';
    updateConvert();
  }
  function updateConvert() {
    var v = $('#cvValue').value.trim(), from = state.systems.filter(function (s) { return s.id === $('#cvFrom').value; })[0], out = $('#cvOut');
    if (!v || !from) { out.innerHTML = '<p class="muted">Type a grade to convert it.</p>'; return; }
    var src = E.convert(from, v);
    if (!src.valid) { out.innerHTML = '<p class="form-msg">' + esc(src.error) + '. ' + esc(from.name) + ' accepts ' + esc(from.inputType === 'letter' ? from.bands.map(function (b) { return b.label; }).join(', ') : from.inputMin + '–' + from.inputMax) + '.</p>'; return; }
    // 1) same raw grade read by every system that accepts it (official-table route)
    var direct = state.systems.map(function (s) { var r = E.convert(s, v); return { s: s, r: r }; }).filter(function (x) { return x.r.valid; });
    // 2) proportional position on the scale
    var pos = from.inputType === 'numeric' ? (E.toNum(v) - from.inputMin) / (from.inputMax - from.inputMin) : src.points / from.gpaMax;
    var posWhy = from.inputType === 'numeric' ? '(' + v + ' − ' + from.inputMin + ') ÷ (' + from.inputMax + ' − ' + from.inputMin + ')' : src.points + ' ÷ ' + from.gpaMax + ' (grade points ÷ scale max)';
    var scales = [[0, 100, '0–100'], [0, 10, '0–10'], [0, 5, '0–5'], [0, 4, '0–4 GPA']];
    out.innerHTML =
      '<div class="cv-main"><span class="k">' + esc(from.name) + '</span><span class="cmp-v">' + esc(src.label) + '</span><span>' + (from.method === 'native' ? 'counted as ' + g(src.points) : g(src.points) + ' grade points') + ' · ' + (src.passed ? 'pass' : 'below passing mark') + '</span><span class="muted small">Rule: ' + esc(src.rule) + '</span></div>' +
      '<h3>By conversion table</h3><p class="muted">How the same grade is read by each configured grading system (only systems that accept this grade format are shown).</p>' +
      '<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Grading system</th><th>Type</th><th>Result</th><th class="n">Points</th><th>Rule</th></tr></thead><tbody>' +
      direct.map(function (x) { return '<tr' + (x.s.id === from.id ? ' class="hl"' : '') + '><td>' + esc(x.s.name) + '</td><td class="muted small">' + esc(E.systemKind(x.s)) + '</td><td><b>' + esc(x.r.label) + '</b>' + (x.r.passed ? '' : ' <span class="tag tag-failed">fail</span>') + '</td><td class="n">' + g(x.r.points) + ' / ' + x.s.gpaMax + '</td><td class="muted small">' + esc(x.r.rule) + '</td></tr>'; }).join('') +
      '</tbody></table></div>' +
      '<h3>Proportional equivalents <span class="tag tag-hypo">Approximate</span></h3><p class="muted">Position on the scale = ' + esc(posWhy) + ' = <b>' + E.fmt(pos * 100, 1) + '%</b>, rescaled linearly.</p>' +
      '<div class="cv-grid">' + scales.map(function (sc) { return '<div><span class="k">' + sc[2] + '</span><b>' + E.fmt(E.proportional(pos, 0, 1, sc[0], sc[1]), sc[1] >= 100 ? 1 : 2) + '</b></div>'; }).join('') + '</div>';
  }

  // ================================================================ scale editor
  var draft = null;
  function renderScale() {
    var st = state.settings;
    $('#setWeighting').value = st.weighting; $('#setRetake').value = st.retake;
    $('#setDecimals').value = String(st.decimals); $('#setRounding').value = st.rounding;
    if (document.activeElement !== $('#setProgram')) $('#setProgram').value = st.programCredits != null ? st.programCredits : '';
    if (document.activeElement !== $('#setTarget')) $('#setTarget').value = st.target != null ? st.target : '';
    $('#systemList').innerHTML = state.systems.map(function (s) {
      var on = s.id === state.activeSystemId;
      return '<button type="button" role="radio" aria-checked="' + on + '" class="sys' + (on ? ' on' : '') + '" data-sys="' + esc(s.id) + '"><span class="radio" aria-hidden="true"></span><span><b>' + esc(s.name) + '</b><span class="muted small">' + esc(E.systemKind(s)) + (s.builtIn ? '' : ' · custom') + '</span></span></button>';
    }).join('');
    if (!draft || draft.id !== state.activeSystemId) draft = JSON.parse(JSON.stringify(sys()));
    renderEditor();
  }
  function renderEditor() {
    var d = draft, numeric = d.inputType === 'numeric';
    var h = '<div class="ed-head"><h3>Edit “' + esc(sys().name) + '”</h3><span class="muted small">' + esc(E.systemKind(d)) + '</span></div>' +
      (d.description ? '<p class="muted">' + esc(d.description) + '</p>' : '') +
      '<div class="grid4">' +
      '<div class="f span2"><label for="edName">Name</label><input id="edName" data-ed="name" value="' + esc(d.name) + '"></div>' +
      '<div class="f"><label for="edType">Grades are</label><select id="edType" data-ed="inputType"><option value="numeric"' + (numeric ? ' selected' : '') + '>Numbers</option><option value="letter"' + (!numeric ? ' selected' : '') + '>Letters / labels</option></select></div>' +
      '<div class="f"><label for="edMethod">Converted by</label><select id="edMethod" data-ed="method">' +
      '<option value="table"' + (d.method === 'table' ? ' selected' : '') + '>Conversion table</option>' +
      (numeric ? '<option value="linear"' + (d.method === 'linear' ? ' selected' : '') + '>Linear (proportional)</option><option value="native"' + (d.method === 'native' ? ' selected' : '') + '>None — average the grades</option>' : '') + '</select></div>' +
      (numeric ? '<div class="f"><label for="edMin">Minimum grade</label><input id="edMin" type="number" data-ed="inputMin" data-num value="' + esc(d.inputMin) + '"></div>' +
        '<div class="f"><label for="edMax">Maximum grade</label><input id="edMax" type="number" data-ed="inputMax" data-num value="' + esc(d.inputMax) + '"></div>' +
        '<div class="f"><label for="edPass">Minimum passing grade</label><input id="edPass" type="number" step="any" data-ed="passMark" data-num value="' + esc(d.passMark) + '"></div>' : '') +
      '<div class="f"><label for="edGpaMax">' + (d.method === 'native' ? 'Scale maximum (= max grade)' : 'Maximum GPA points') + '</label><input id="edGpaMax" type="number" step="any" data-ed="gpaMax" data-num value="' + esc(d.method === 'native' ? d.inputMax : d.gpaMax) + '"' + (d.method === 'native' ? ' disabled' : '') + '></div>' +
      (d.method === 'linear' ? '<label class="check span2"><input type="checkbox" data-ed="failZero"' + (d.failZero ? ' checked' : '') + '> Grades below the passing mark count as 0 points</label>' : '') +
      '</div>';
    if (d.method === 'linear') h += '<p class="formula small">points = (grade − ' + esc(d.inputMin) + ') ÷ (' + esc(d.inputMax) + ' − ' + esc(d.inputMin) + ') × ' + esc(d.gpaMax) + '</p>';
    if (d.method === 'native') h += '<p class="formula small">Each grade counts as-is; the result is a weighted average on the ' + esc(d.inputMin) + '–' + esc(d.inputMax) + ' scale, not a GPA conversion.</p>';
    if (d.method === 'table') {
      h += '<h4>Conversion table</h4><p class="muted small">' + (numeric ? 'Each row applies from its minimum grade up to the next row. ' : 'Each label maps to fixed grade points. ') + 'Edit to match your university’s official grading policy.</p>' +
        '<div class="tbl-wrap"><table class="tbl bands"><thead><tr><th>Label</th>' + (numeric ? '<th>From grade ≥</th>' : '<th>Passing?</th>') + '<th>GPA points</th><th></th></tr></thead><tbody>' +
        d.bands.map(function (b, i) {
          return '<tr><td><input data-band="' + i + '" data-k="label" value="' + esc(b.label) + '" aria-label="Label row ' + (i + 1) + '"></td>' +
            (numeric ? '<td><input type="number" step="any" data-band="' + i + '" data-k="min" value="' + esc(b.min) + '" aria-label="Minimum grade row ' + (i + 1) + '"></td>' : '<td><input type="checkbox" data-band="' + i + '" data-k="pass"' + (b.pass ? ' checked' : '') + ' aria-label="Passing grade row ' + (i + 1) + '"></td>') +
            '<td><input type="number" step="any" data-band="' + i + '" data-k="points" value="' + esc(b.points) + '" aria-label="Points row ' + (i + 1) + '"></td>' +
            '<td><button type="button" class="icon" data-act="band-del" data-i="' + i + '" aria-label="Remove row ' + (i + 1) + '">' + ICON.del + '</button></td></tr>';
        }).join('') + '</tbody></table></div><button type="button" class="link" data-act="band-add">＋ Add row</button>';
    }
    h += '<p class="form-msg" id="edMsg" role="alert"></p><div class="row">' +
      '<button type="button" class="btn primary" data-act="sys-save">Save scale</button>' +
      '<button type="button" class="btn" data-act="sys-copy">Duplicate</button>' +
      (sys().builtIn ? '<button type="button" class="btn ghost" data-act="sys-restore">Restore default</button>' : '<button type="button" class="btn ghost danger" data-act="sys-del">Delete</button>') + '</div>';
    $('#systemEditor').innerHTML = h;
  }

  // ================================================================ data I/O
  function download(name, text, type) {
    var a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: type }));
    a.download = name; document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }
  function stamp() { return new Date().toISOString().slice(0, 10); }
  function exportJSON() {
    var data = JSON.parse(JSON.stringify(state)); delete data.ui;
    download('chatgpa-backup-' + stamp() + '.json', JSON.stringify({ app: 'ChatGPA', format: 2, exportedAt: new Date().toISOString(), data: data }, null, 2), 'application/json');
    state.lastBackup = Date.now(); commit(); toast('Backup downloaded. Keep it somewhere safe.');
  }
  function csvCell(v) { var s = v == null ? '' : String(v); return /[",\n;]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }
  function exportCSV() {
    var head = ['name', 'code', 'grade', 'credits', 'weight', 'status', 'semester', 'academic_year', 'notes', 'grade_points'];
    var r = calc(), byId = {}; r.rows.forEach(function (x) { byId[x.course.id] = x; });
    var lines = [head.join(',')].concat(state.courses.map(function (c) {
      var t = termById(c.termId), x = byId[c.id];
      return [c.name, c.code, c.grade, c.credits, c.weight, c.status, t ? t.name : '', t ? t.year : '', c.notes, x && x.conv && x.conv.valid ? +x.conv.points.toFixed(4) : ''].map(csvCell).join(',');
    }));
    download('chatgpa-courses-' + stamp() + '.csv', '﻿' + lines.join('\r\n'), 'text/csv');
  }
  function parseCSV(text) {
    var rows = [], row = [], cell = '', q = false;
    text = text.replace(/^﻿/, '');
    var delim = (text.split('\n')[0].match(/;/g) || []).length > (text.split('\n')[0].match(/,/g) || []).length ? ';' : ',';
    for (var i = 0; i < text.length; i++) {
      var ch = text[i];
      if (q) { if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch; }
      else if (ch === '"') q = true;
      else if (ch === delim) { row.push(cell); cell = ''; }
      else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
      else cell += ch;
    }
    if (cell || row.length) { row.push(cell); rows.push(row); }
    return rows.filter(function (r) { return r.some(function (c) { return c.trim(); }); });
  }
  function importCSV(text) {
    var rows = parseCSV(text);
    if (rows.length < 2) throw new Error('The CSV has no course rows.');
    var head = rows[0].map(function (h) { return h.trim().toLowerCase(); });
    var col = function (n) { return head.indexOf(n); };
    if (col('name') < 0) throw new Error('The CSV needs a “name” column (export a CSV from ChatGPA to see the format).');
    var added = 0;
    rows.slice(1).forEach(function (r) {
      var get = function (n) { var i = col(n); return i >= 0 && r[i] != null ? r[i].trim() : ''; };
      if (!get('name')) return;
      var termId = '';
      if (get('semester')) {
        var t = state.terms.filter(function (x) { return x.name === get('semester') && String(x.year) === get('academic_year'); })[0];
        if (!t) { t = { id: uid(), name: get('semester'), year: get('academic_year') || String(new Date().getFullYear()), order: nextOrder() }; state.terms.push(t); }
        termId = t.id;
      }
      addCourse({ name: get('name'), code: get('code'), grade: get('grade'), credits: num(get('credits')) || 0, weight: num(get('weight')), status: E.STATUSES[get('status')] ? get('status') : 'completed', termId: termId, notes: get('notes') });
      added++;
    });
    return added;
  }
  function importFile(file) {
    var reader = new FileReader();
    reader.onload = function () {
      var text = String(reader.result);
      try {
        if (/\.csv$/i.test(file.name) || !/^\s*\{/.test(text)) {
          var before = JSON.stringify(state);
          var n = importCSV(text);
          commit();
          toast(n + ' course' + (n === 1 ? '' : 's') + ' imported from CSV.', 'Undo', function () { state = JSON.parse(before); commit(); });
          return;
        }
        var obj = JSON.parse(text);
        var data = obj && obj.data ? obj.data : obj;
        if (!data || !Array.isArray(data.courses) || !Array.isArray(data.terms)) throw new Error('This file is not a ChatGPA backup.');
        if (!confirm('Restore this backup?\n\n' + data.courses.length + ' courses and ' + data.terms.length + ' semesters' + (obj.exportedAt ? ' from ' + new Date(obj.exportedAt).toLocaleString() : '') + '.\n\nThis replaces everything currently stored in this browser.')) return;
        var prev = state;
        state = merge(defaults(), data);
        state.ui = prev.ui; state.ui.tab = 'courses';
        commit(); toast('Backup restored.', 'Undo', function () { state = prev; commit(); });
      } catch (e) { toast('Import failed: ' + e.message); }
    };
    reader.readAsText(file);
  }
  function nextOrder() { return state.terms.reduce(function (m, t) { return Math.max(m, t.order); }, -1) + 1; }

  function loadSample() {
    if (state.courses.length && !confirm('Replace your current records with sample data? (Export a backup first if you want to keep them.)')) return;
    var prev = JSON.stringify(state);
    state.courses = []; state.terms = []; state.sim = { overrides: {}, extras: [] };
    state.activeSystemId = 'us-letter-4'; draft = null;
    state.settings.programCredits = 120; state.settings.target = 3.5;
    var plan = [
      ['Semester 1', '2023', [['Calculus I', 'MAT101', 'C', 4], ['Intro to Programming', 'CS101', 'A', 4], ['Academic Writing', 'ENG101', 'B+', 3], ['General Chemistry', 'CHE101', 'B', 4]]],
      ['Semester 2', '2023', [['Calculus II', 'MAT102', 'B', 4], ['Data Structures', 'CS102', 'A-', 4], ['Physics I', 'PHY101', 'B+', 4], ['Ethics', 'PHI101', 'A', 2]]],
      ['Semester 3', '2024', [['Linear Algebra', 'MAT201', 'A-', 4], ['Algorithms', 'CS201', 'A', 4], ['Physics II', 'PHY102', 'F', 4, 'failed'], ['Statistics', 'STA201', 'B+', 3]]],
      ['Semester 4', '2024', [['Physics II', 'PHY102', 'B+', 4, 'completed', 'Retake'], ['Databases', 'CS202', 'A', 4], ['Operating Systems', 'CS203', 'A-', 4]]],
      ['Semester 5', '2025', [['Machine Learning', 'CS301', '', 4, 'ongoing'], ['Software Engineering', 'CS302', '', 4, 'ongoing'], ['Research Seminar', 'SEM300', '', 1, 'passfail']]]
    ];
    plan.forEach(function (p, i) {
      var t = { id: uid(), name: p[0], year: p[1], order: i }; state.terms.push(t);
      p[2].forEach(function (c) { addCourse({ name: c[0], code: c[1], grade: c[2], credits: c[3], status: c[4] || 'completed', notes: c[5] || '', termId: t.id }); });
    });
    state.ui.lastTerm = state.terms[4].id;
    commit();
    toast('Sample data loaded (US 4.0 scale).', 'Undo', function () { state = JSON.parse(prev); draft = null; commit(); });
  }

  // ================================================================ dialogs
  var editingId = null, editMode = 'edit';
  function openCourse(id, mode) {
    var c = state.courses.filter(function (x) { return x.id === id; })[0]; if (!c) return;
    editingId = id; editMode = mode;
    $('#courseDialogTitle').textContent = mode === 'dup' ? 'Duplicate course' : 'Edit course';
    $('#courseSave').textContent = mode === 'dup' ? 'Add copy' : 'Save';
    $('#eName').value = c.name + (mode === 'dup' ? ' (copy)' : ''); $('#eCode').value = c.code || ''; $('#eStatus').value = c.status;
    $('#eGrade').value = c.grade == null ? '' : c.grade; $('#eCredits').value = c.credits; $('#eWeight').value = c.weight == null ? '' : c.weight;
    $('#eWeight').closest('.f').hidden = state.settings.weighting !== 'custom';
    $('#eTerm').value = termById(c.termId) ? c.termId : ''; $('#eNotes').value = c.notes || '';
    $('#courseMsg').textContent = '';
    $('#courseDialog').returnValue = '';
    $('#courseDialog').showModal();
    $('#eName').focus();
  }
  var termEditing = null, termReturn = null;
  function openTerm(id, after) {
    termEditing = id || null; termReturn = after || null;
    var t = termById(id), last = sortedTerms().slice(-1)[0];
    $('#termDialogTitle').textContent = t ? 'Edit semester' : 'New semester';
    $('#tName').value = t ? t.name : 'Semester ' + (state.terms.length + 1);
    $('#tYear').value = t ? t.year : (last ? last.year : String(new Date().getFullYear()));
    $('#termDialog').returnValue = ''; $('#termDialog').showModal(); $('#tName').select();
  }

  // ================================================================ events
  function bind() {
    // tabs (with arrow-key navigation)
    $('.tabs').addEventListener('click', function (e) { var b = e.target.closest('[data-tab]'); if (b) { state.ui.tab = b.dataset.tab; save(); render(); } });
    $('.tabs').addEventListener('keydown', function (e) {
      if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
      var tabs = $$('.tabs [role=tab]'), i = tabs.indexOf(document.activeElement); if (i < 0) return;
      var n = tabs[(i + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length];
      state.ui.tab = n.dataset.tab; save(); render(); n.focus();
    });
    $('#themeToggle').addEventListener('click', function () {
      var next = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
      document.documentElement.setAttribute('data-theme', next);
      try { localStorage.setItem('smartgpa.theme', next); } catch (e) {}
      render();
    });
    $('#scalePill').addEventListener('click', function () { state.ui.tab = 'scale'; save(); render(); $('#tab-scale').scrollIntoView({ behavior: 'smooth', block: 'nearest' }); });
    $('#explainBtn').addEventListener('click', function () { explain(state.courses, isAverage() ? 'How your average was calculated' : 'How your GPA was calculated'); });
    $$('dialog [data-close]').forEach(function (b) { b.addEventListener('click', function () { b.closest('dialog').close(); }); });
    $$('dialog').forEach(function (d) { d.addEventListener('click', function (e) { if (e.target === d) d.close(); }); });

    // global delegated actions
    document.addEventListener('click', function (e) {
      var go = e.target.closest('[data-goto]');
      if (go) { state.ui.tab = go.dataset.goto; save(); render(); $('.tabs').scrollIntoView({ behavior: 'smooth' }); return; }
      var a = e.target.closest('[data-act]'); if (!a) return;
      var act = a.dataset.act, row = a.closest('[data-id]'), id = row && row.dataset.id;
      if (a.closest('.menu-pop')) $('#dataMenu').open = false;
      switch (act) {
        case 'export-json': exportJSON(); break;
        case 'export-csv': exportCSV(); break;
        case 'import': $('#importFile').click(); break;
        case 'sample': loadSample(); break;
        case 'reset':
          if (confirm('Erase all courses, semesters and custom scales stored in this browser? This cannot be undone unless you have a backup.')) { localStorage.removeItem(KEY); state = defaults(); draft = null; render(); toast('All data erased.'); }
          break;
        case 'edit': openCourse(id, 'edit'); break;
        case 'dup': openCourse(id, 'dup'); break;
        case 'del': {
          var idx = state.courses.findIndex(function (c) { return c.id === id; }), removed = state.courses[idx];
          state.courses.splice(idx, 1); delete state.sim.overrides[id]; commit();
          toast('Deleted “' + removed.name + '”.', 'Undo', function () { state.courses.splice(idx, 0, removed); commit(); });
          break;
        }
        case 'term-edit': openTerm(a.dataset.id); break;
        case 'term-up': case 'term-down': {
          var ts = sortedTerms(), i = ts.findIndex(function (t) { return t.id === a.dataset.id; }), j = act === 'term-up' ? i - 1 : i + 1;
          if (j < 0 || j >= ts.length) break;
          var o = ts[i].order; ts[i].order = ts[j].order; ts[j].order = o; commit(); break;
        }
        case 'term-del': {
          var t = termById(a.dataset.id), n = state.courses.filter(function (c) { return c.termId === t.id; }).length;
          if (n && !confirm('Delete “' + t.name + '”? Its ' + n + ' course' + (n === 1 ? '' : 's') + ' will be kept under “No semester”.')) break;
          var snap = JSON.stringify({ terms: state.terms, courses: state.courses });
          state.terms = state.terms.filter(function (x) { return x.id !== t.id; });
          state.courses.forEach(function (c) { if (c.termId === t.id) c.termId = ''; });
          commit(); toast('Semester deleted.', 'Undo', function () { var s2 = JSON.parse(snap); state.terms = s2.terms; state.courses = s2.courses; commit(); });
          break;
        }
        case 'explain-group': {
          var kind = a.dataset.kind, key = a.dataset.key, list;
          if (kind === 'term') list = state.courses.filter(function (c) { return c.termId === key; });
          else if (kind === 'none') list = state.courses.filter(function (c) { return !termById(c.termId); });
          else { var yIds = state.terms.filter(function (x) { return 'y' + x.year === key; }).map(function (x) { return x.id; }); list = state.courses.filter(function (c) { return yIds.indexOf(c.termId) >= 0; }); }
          explain(list, 'Breakdown · ' + a.closest('.group').querySelector('h3').textContent);
          break;
        }
        case 'sim-del': state.sim.extras = state.sim.extras.filter(function (x) { return x.id !== a.closest('[data-extra]').dataset.extra; }); save(); renderSim(); break;
        case 'band-add': syncDraft(); draft.bands.push(draft.inputType === 'numeric' ? { label: '', min: draft.inputMin, points: 0 } : { label: '', points: 0, pass: true }); renderEditor(); break;
        case 'band-del': syncDraft(); draft.bands.splice(+a.dataset.i, 1); renderEditor(); break;
        case 'sys-save': saveSystem(); break;
        case 'sys-copy': {
          syncDraft(); var copy = JSON.parse(JSON.stringify(draft)); copy.id = uid(); copy.builtIn = false; copy.name = draft.name + ' (custom)';
          state.systems.push(copy); state.activeSystemId = copy.id; draft = null; commit(); toast('Created “' + copy.name + '”. Edit it below.'); break;
        }
        case 'sys-restore': {
          var p = E.presets().filter(function (x) { return x.id === state.activeSystemId; })[0];
          if (p && confirm('Restore “' + p.name + '” to its default table?')) { p.builtIn = true; state.systems = state.systems.map(function (s) { return s.id === p.id ? p : s; }); draft = null; commit(); toast('Default restored.'); }
          break;
        }
        case 'sys-del': {
          var cur = sys();
          if (!confirm('Delete the custom scale “' + cur.name + '”?')) break;
          state.systems = state.systems.filter(function (s) { return s.id !== cur.id; }); state.activeSystemId = state.systems[0].id; draft = null; commit(); break;
        }
      }
    });
    $('#importFile').addEventListener('change', function (e) { if (e.target.files[0]) importFile(e.target.files[0]); e.target.value = ''; });
    document.addEventListener('click', function (e) { var m = $('#dataMenu'); if (m.open && !m.contains(e.target)) m.open = false; });

    // quick add
    $('#qTerm').addEventListener('change', function (e) {
      if (e.target.value === '__new') openTerm(null, function (t) { state.ui.lastTerm = t ? t.id : state.ui.lastTerm; renderPickers(); });
      else { state.ui.lastTerm = e.target.value || 'none'; save(); }
    });
    $('#qStatus').addEventListener('change', function (e) { state.ui.lastStatus = e.target.value; save(); });
    $('#quickForm').addEventListener('submit', function (e) {
      e.preventDefault();
      var c = { name: $('#qName').value.trim(), code: $('#qCode').value.trim(), grade: $('#qGrade').value.trim(), credits: num($('#qCredits').value), status: $('#qStatus').value, termId: $('#qTerm').value === '__new' ? '' : $('#qTerm').value, notes: '' };
      var err = checkCourse(c);
      $('#quickMsg').textContent = err;
      if (err) { (/grade/i.test(err) ? $('#qGrade') : /credit/i.test(err) ? $('#qCredits') : $('#qName')).focus(); return; }
      addCourse(c);
      state.ui.lastCredits = c.credits; state.ui.lastTerm = c.termId || 'none';
      $('#qName').value = ''; $('#qCode').value = ''; $('#qGrade').value = '';
      $('#qName').focus();
      if (state.ui.tab !== 'courses') state.ui.tab = 'courses';
      commit();
      toast('Added “' + c.name + '”.');
    });
    $('#bulkToggle').addEventListener('click', function () { var b = $('#bulkBox'); b.hidden = !b.hidden; this.setAttribute('aria-expanded', !b.hidden); if (!b.hidden) $('#bulkText').focus(); });
    $('#bulkAdd').addEventListener('click', function () {
      var lines = $('#bulkText').value.split(/\n/).map(function (l) { return l.trim(); }).filter(Boolean), ok = 0, bad = [];
      var termId = $('#qTerm').value === '__new' ? '' : $('#qTerm').value, status = $('#qStatus').value;
      lines.forEach(function (l, i) {
        var p = l.split(/\s*[,;\t]\s*/);
        var c = { name: p[0], grade: p[1] || '', credits: num(p[2]), code: p[3] || '', status: status, termId: termId, notes: '' };
        var err = checkCourse(c);
        if (err) bad.push('line ' + (i + 1) + ': ' + err); else { addCourse(c); ok++; }
      });
      $('#bulkMsg').textContent = ok + ' added' + (bad.length ? ' · ' + bad.length + ' skipped (' + bad[0] + ')' : '');
      if (ok) { $('#bulkText').value = bad.length ? lines.filter(function (l, i) { return bad.some(function (b) { return b.indexOf('line ' + (i + 1) + ':') === 0; }); }).join('\n') : ''; commit(); }
    });
    $('#search').addEventListener('input', renderCourses);
    $('#statusFilter').addEventListener('change', renderCourses);
    $('.seg').addEventListener('click', function (e) { var b = e.target.closest('[data-group]'); if (b) { state.ui.group = b.dataset.group; save(); renderCourses(); } });
    $('#addTermBtn').addEventListener('click', function () { openTerm(null); });

    // course dialog
    $('#courseDialog').addEventListener('close', function () {
      if ($('#courseDialog').returnValue !== 'save') return;
      var src = state.courses.filter(function (x) { return x.id === editingId; })[0]; if (!src) return;
      var c = { name: $('#eName').value.trim(), code: $('#eCode').value.trim(), status: $('#eStatus').value, grade: $('#eGrade').value.trim(), credits: num($('#eCredits').value), weight: num($('#eWeight').value), termId: $('#eTerm').value, notes: $('#eNotes').value.trim() };
      if (editMode === 'dup') { addCourse(c); toast('Copy added.'); } else Object.assign(src, c);
      commit();
    });
    $('#courseForm').addEventListener('submit', function (e) {
      if (e.submitter && e.submitter.value === 'cancel') return;
      var c = { name: $('#eName').value.trim(), status: $('#eStatus').value, grade: $('#eGrade').value.trim(), credits: num($('#eCredits').value), weight: num($('#eWeight').value) };
      var err = checkCourse(c);
      if (err) { e.preventDefault(); $('#courseMsg').textContent = err; }
    });
    // term dialog
    $('#termDialog').addEventListener('close', function () {
      var cb = termReturn; termReturn = null;
      if ($('#termDialog').returnValue !== 'save') { if (cb) cb(null); else renderPickers(); return; }
      var name = $('#tName').value.trim(), year = $('#tYear').value.trim();
      if (!name || !year) { if (cb) cb(null); return; }
      var t = termById(termEditing);
      if (t) { t.name = name; t.year = year; }
      else { t = { id: uid(), name: name, year: year, order: nextOrder() }; state.terms.push(t); state.ui.lastTerm = t.id; }
      commit(); if (cb) cb(t);
    });

    // insights filters
    $('#fYear').addEventListener('change', function (e) { state.ui.fYear = e.target.value; state.ui.fTerm = ''; save(); renderInsights(); });
    $('#fTerm').addEventListener('change', function (e) { state.ui.fTerm = e.target.value; save(); renderInsights(); });

    // goal
    $('#gTarget').addEventListener('input', function (e) { state.settings.target = num(e.target.value); $('#gSlider').dataset.touched = ''; save(); updateGoal(); renderStats(); });
    $('#gTarget').addEventListener('change', function () { renderHero(); });
    $('#gRemaining').addEventListener('input', function (e) { state.ui.goalRemaining = num(e.target.value); $('#gSlider').dataset.touched = ''; save(); updateGoal(); });
    $('#gUseRecords').addEventListener('change', renderGoal);
    $('#gCurrent').addEventListener('input', updateGoal);
    $('#gDone').addEventListener('input', updateGoal);
    $('#gSlider').addEventListener('input', function (e) { e.target.dataset.touched = '1'; updateGoal(); });
    $('#gImpactCr').addEventListener('input', function (e) { state.ui.impactCredits = num(e.target.value) || 3; save(); updateGoal(); });

    // what-if
    $('#simList').addEventListener('input', function (e) {
      var row = e.target.closest('[data-id]'); if (!row || !e.target.dataset.sim) return;
      var o = state.sim.overrides[row.dataset.id] = state.sim.overrides[row.dataset.id] || {};
      if (e.target.dataset.sim === 'grade') o.grade = e.target.value.trim();
      else o.include = e.target.checked;
      save(); renderSimCompare();
      var x = simCalc().rows.filter(function (r) { return r.course.id === row.dataset.id; })[0];
      $('.sim-res', row).innerHTML = simResult(x);
      row.classList.toggle('changed', !!o.grade || o.include === false);
    });
    $('#simReset').addEventListener('click', function () { state.sim = { overrides: {}, extras: [] }; save(); renderSim(); toast('Simulation reset to your actual records.'); });
    $('#simAddForm').addEventListener('submit', function (e) {
      e.preventDefault();
      var grade = $('#sGrade').value.trim(), cv = E.convert(sys(), grade);
      if (!cv.valid) { toast(cv.error + '. Valid: ' + gradeHint()); $('#sGrade').focus(); return; }
      state.sim.extras.push({ id: uid(), name: $('#sName').value.trim() || 'Hypothetical course', code: $('#sCode').value.trim(), grade: grade, credits: num($('#sCredits').value) || 0 });
      $('#sName').value = ''; $('#sCode').value = ''; $('#sGrade').value = '';
      save(); renderSim();
    });
    $('#simBlockForm').addEventListener('submit', function (e) {
      e.preventDefault();
      var cr = num($('#bCredits').value), pts = num($('#bPoints').value);
      if (!(cr > 0) || pts == null || pts < 0 || pts > sys().gpaMax) { toast('Enter credits > 0 and an average between 0 and ' + sys().gpaMax + '.'); return; }
      state.sim.extras.push({ id: uid(), name: cr + ' credits at ' + pts + ' average', code: '', points: pts, credits: cr });
      save(); renderSim();
    });

    // convert
    $('#cvValue').addEventListener('input', function (e) { state.ui.cvValue = e.target.value; save(); updateConvert(); });
    $('#cvFrom').addEventListener('change', function (e) { state.ui.cvFrom = e.target.value; save(); updateConvert(); });

    // scale / settings
    $('#systemList').addEventListener('click', function (e) {
      var b = e.target.closest('[data-sys]'); if (!b) return;
      state.activeSystemId = b.dataset.sys; draft = null; commit();
      var bad = calc().rows.filter(function (x) { return x.conv && !x.conv.valid && !x.conv.empty; }).length;
      toast('Now using ' + sys().name + (bad ? ' — ' + bad + ' grade(s) don’t fit this scale' : '') + '.');
    });
    $('#newSystem').addEventListener('click', function () {
      var s = { id: uid(), name: 'My university', inputType: 'numeric', method: 'table', inputMin: 0, inputMax: 10, passMark: 5, gpaMax: 4, builtIn: false, description: 'Custom scale — edit the table to match your official grading policy.',
        bands: [{ label: 'A', min: 9, points: 4 }, { label: 'B', min: 7, points: 3 }, { label: 'C', min: 5, points: 2 }, { label: 'F', min: 0, points: 0 }] };
      state.systems.push(s); state.activeSystemId = s.id; draft = null; commit(); $('#edName').focus(); $('#edName').select();
    });
    $('#settingsForm').addEventListener('change', function (e) {
      var st = state.settings;
      st.weighting = $('#setWeighting').value; st.retake = $('#setRetake').value;
      st.decimals = +$('#setDecimals').value; st.rounding = $('#setRounding').value;
      st.programCredits = num($('#setProgram').value); st.target = num($('#setTarget').value);
      commit();
      if (e.target.id === 'setWeighting' && st.weighting === 'custom') toast('Set each course’s custom weight from its Edit dialog (blank = credit hours).');
    });
    $('#systemEditor').addEventListener('change', function (e) {
      var k = e.target.dataset.ed;
      if (k === 'inputType' || k === 'method') {
        syncDraft();
        if (draft.inputType === 'letter') {
          draft.method = 'table';
          draft.bands = draft.bands.map(function (b) { return { label: b.label, points: b.points, pass: b.pass != null ? b.pass : b.points > 0 }; });
        } else {
          if (draft.inputMin == null) { draft.inputMin = 0; draft.inputMax = 100; draft.passMark = 50; }
          draft.bands = draft.bands.map(function (b, i, arr) { return { label: b.label, points: b.points, min: b.min != null ? b.min : Math.round(draft.inputMax - (i + 1) * (draft.inputMax - draft.inputMin) / arr.length) }; });
          if (draft.method === 'native') draft.gpaMax = draft.inputMax;
        }
        renderEditor();
      }
    });
  }

  function syncDraft() {
    var d = draft, f = $('#systemEditor');
    $$('[data-ed]', f).forEach(function (el) {
      var k = el.dataset.ed;
      if (el.type === 'checkbox') d[k] = el.checked;
      else if (el.dataset.num !== undefined) { if (!el.disabled) d[k] = num(el.value); }
      else d[k] = el.value;
    });
    if (d.method === 'native') d.gpaMax = d.inputMax;
    $$('[data-band]', f).forEach(function (el) {
      var b = d.bands[+el.dataset.band], k = el.dataset.k;
      if (!b) return;
      if (k === 'pass') b.pass = el.checked; else if (k === 'label') b.label = el.value.trim(); else b[k] = num(el.value);
    });
  }
  function saveSystem() {
    syncDraft();
    if (draft.inputType === 'numeric' && draft.method === 'table') draft.bands.sort(function (a, b) { return b.min - a.min; });
    if (draft.method !== 'table') draft.bands = draft.bands || [];
    var errs = E.validateSystem(draft);
    if (errs.length) { $('#edMsg').innerHTML = errs.map(esc).join('<br>'); return; }
    var copy = JSON.parse(JSON.stringify(draft));
    state.systems = state.systems.map(function (s) { return s.id === copy.id ? copy : s; });
    commit(); toast('Scale saved — all GPAs recalculated.');
  }

  bind();
  render();
})();
