/*
 * ChatGPA — dependency-free SVG charts (line/area, bars, ring).
 * Every chart re-renders on container resize and ships a hover/focus tooltip.
 */
(function (root) {
  'use strict';
  var NS = 'http://www.w3.org/2000/svg';
  var ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(function (entries) {
    entries.forEach(function (e) {
      var el = e.target;
      var w = Math.round(e.contentRect.width);
      if (el.__draw && w && w !== el.__w) { el.__w = w; el.__draw(); }
    });
  }) : null;

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function mount(el, draw) {
    el.classList.add('chart');
    el.__draw = draw;
    if (ro && !el.__observed) { ro.observe(el); el.__observed = true; }
    el.__w = el.clientWidth;
    draw();
  }
  function svg(w, h, label) {
    var s = document.createElementNS(NS, 'svg');
    s.setAttribute('viewBox', '0 0 ' + w + ' ' + h);
    s.setAttribute('width', w); s.setAttribute('height', h);
    s.setAttribute('role', 'img'); s.setAttribute('aria-label', label || 'Chart');
    return s;
  }
  function node(tag, attrs, parent) {
    var n = document.createElementNS(NS, tag);
    for (var k in attrs) {
      if (attrs[k] == null) continue;
      // CSS variables are not valid in SVG presentation attributes — apply them as styles.
      if ((k === 'fill' || k === 'stroke') && String(attrs[k]).indexOf('var(') === 0) n.style[k] = attrs[k];
      else n.setAttribute(k, attrs[k]);
    }
    if (parent) parent.appendChild(n);
    return n;
  }
  function tooltip(el) {
    var t = el.querySelector('.tt');
    if (!t) { t = document.createElement('div'); t.className = 'tt'; t.setAttribute('role', 'status'); el.appendChild(t); }
    return {
      show: function (html, x, y) {
        t.innerHTML = html; t.classList.add('on');
        var w = t.offsetWidth, W = el.clientWidth;
        var left = Math.min(Math.max(x - w / 2, 0), W - w);
        t.style.left = left + 'px'; t.style.top = Math.max(y - t.offsetHeight - 14, 0) + 'px';
      },
      hide: function () { t.classList.remove('on'); }
    };
  }
  function empty(el, msg) {
    el.innerHTML = '<div class="chart-empty">' + esc(msg || 'Not enough data yet') + '</div>';
  }
  function niceTicks(min, max, count) {
    var span = max - min; if (span <= 0) return [min];
    var step = Math.pow(10, Math.floor(Math.log10(span / count)));
    var err = span / count / step;
    if (err >= 7.5) step *= 10; else if (err >= 3.5) step *= 5; else if (err >= 1.5) step *= 2;
    var out = [];
    for (var v = Math.ceil(min / step) * step; v <= max + 1e-9; v += step) out.push(+v.toFixed(6));
    return out;
  }

  /**
   * Line / area chart.
   * cfg: { series:[{name,color,dash,fill,data:[{x,y,id,note}]}], yMin,yMax, refs:[{y,label}],
   *        fmt(v), height, onPoint(id), label, legend:true }
   */
  function line(el, cfg) {
    mount(el, function () {
      var series = cfg.series.filter(function (s) { return s.data.some(function (d) { return d.y != null; }); });
      var xs = cfg.series[0] ? cfg.series[0].data.map(function (d) { return d.x; }) : [];
      if (!series.length || !xs.length) return empty(el, cfg.emptyText);
      var W = el.clientWidth || 600, H = cfg.height || 240;
      var m = { t: 18, r: 18, b: 34, l: 40 };
      var iw = W - m.l - m.r, ih = H - m.t - m.b;
      var fmt = cfg.fmt || function (v) { return v.toFixed(2); };
      var yMin = cfg.yMin, yMax = cfg.yMax;
      var X = function (i) { return m.l + (xs.length === 1 ? iw / 2 : i * iw / (xs.length - 1)); };
      var Y = function (v) { return m.t + ih - (v - yMin) / (yMax - yMin) * ih; };
      el.innerHTML = '';
      var s = svg(W, H, cfg.label);
      var g = node('g', { class: 'grid' }, s);
      niceTicks(yMin, yMax, 4).forEach(function (v) {
        node('line', { x1: m.l, x2: W - m.r, y1: Y(v), y2: Y(v) }, g);
        var tx = node('text', { x: m.l - 8, y: Y(v) + 4, 'text-anchor': 'end', class: 'tick' }, g); tx.textContent = cfg.tickFmt ? cfg.tickFmt(v) : +v.toFixed(2);
      });
      var every = Math.max(1, Math.ceil(xs.length / Math.max(2, Math.floor(iw / 70))));
      xs.forEach(function (x, i) {
        if (i !== xs.length - 1 && (i % every || i > xs.length - 1 - every)) return;
        var tx = node('text', { x: X(i), y: H - 10, 'text-anchor': xs.length === 1 ? 'middle' : (i === 0 ? 'start' : (i === xs.length - 1 ? 'end' : 'middle')), class: 'tick' }, s);
        tx.textContent = x.length > 12 ? x.slice(0, 11) + '…' : x;
      });
      (cfg.refs || []).forEach(function (r) {
        if (r.y == null || r.y < yMin || r.y > yMax) return;
        node('line', { x1: m.l, x2: W - m.r, y1: Y(r.y), y2: Y(r.y), class: 'ref' }, s);
        var tx = node('text', { x: W - m.r, y: Y(r.y) - 6, 'text-anchor': 'end', class: 'ref-label' }, s); tx.textContent = r.label;
      });
      series.forEach(function (se) {
        var pts = se.data.map(function (d, i) { return d.y == null ? null : [X(i), Y(d.y)]; });
        var path = '', started = false;
        pts.forEach(function (p) { if (!p) { started = false; return; } path += (started ? 'L' : 'M') + p[0].toFixed(1) + ',' + p[1].toFixed(1); started = true; });
        if (se.fill) {
          var valid = pts.filter(Boolean);
          if (valid.length) {
            var area = 'M' + valid[0][0] + ',' + Y(yMin) + valid.map(function (p) { return 'L' + p[0] + ',' + p[1]; }).join('') + 'L' + valid[valid.length - 1][0] + ',' + Y(yMin) + 'Z';
            node('path', { d: area, fill: se.color, 'fill-opacity': 0.14, stroke: 'none' }, s);
          }
        }
        node('path', { d: path, fill: 'none', stroke: se.color, 'stroke-width': 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round', 'stroke-dasharray': se.dash || null }, s);
        pts.forEach(function (p) { if (p && !se.noDots) node('circle', { cx: p[0], cy: p[1], r: 4, fill: se.color, class: 'dot-ring', 'stroke-width': 2 }, s); });
      });
      // hover layer: crosshair + per-index tooltip, keyboard focusable columns
      var cross = node('line', { y1: m.t, y2: m.t + ih, class: 'cross', visibility: 'hidden' }, s);
      var tt = tooltip(el);
      el.appendChild(s);
      el.appendChild(el.querySelector('.tt') || document.createElement('div'));
      function html(i) {
        var rows = series.map(function (se) {
          var d = se.data[i];
          return '<div class="tt-row"><i style="background:' + se.color + '"></i>' + esc(se.name) + '<b>' + (d.y == null ? '—' : esc(fmt(d.y))) + '</b></div>';
        }).join('');
        var note = series[0].data[i] && series[0].data[i].note;
        return '<div class="tt-h">' + esc(xs[i]) + '</div>' + rows + (note ? '<div class="tt-n">' + esc(note) + '</div>' : '');
      }
      function at(i) {
        cross.setAttribute('x1', X(i)); cross.setAttribute('x2', X(i)); cross.setAttribute('visibility', 'visible');
        var ys = series.map(function (se) { return se.data[i].y; }).filter(function (v) { return v != null; });
        tt.show(html(i), X(i), ys.length ? Y(Math.max.apply(null, ys)) : m.t);
      }
      function off() { cross.setAttribute('visibility', 'hidden'); tt.hide(); }
      var colW = xs.length === 1 ? iw : iw / (xs.length - 1);
      xs.forEach(function (x, i) {
        var hit = node('rect', { x: X(i) - colW / 2, y: m.t, width: colW, height: ih, fill: 'transparent', tabindex: 0, class: 'hit', 'aria-label': html(i).replace(/<[^>]+>/g, ' ') }, s);
        hit.addEventListener('pointerenter', function () { at(i); });
        hit.addEventListener('focus', function () { at(i); });
        hit.addEventListener('blur', off);
        var id = series[0].data[i] && series[0].data[i].id;
        if (cfg.onPoint && id) {
          hit.style.cursor = 'pointer';
          hit.addEventListener('click', function () { cfg.onPoint(id); });
          hit.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); cfg.onPoint(id); } });
        }
      });
      s.addEventListener('pointerleave', off);
      if (cfg.legend !== false && series.length > 1) {
        var lg = document.createElement('div'); lg.className = 'legend';
        lg.innerHTML = series.map(function (se) { return '<span><i class="' + (se.dash ? 'dash' : '') + '" style="--c:' + se.color + '"></i>' + esc(se.name) + '</span>'; }).join('') +
          (cfg.refs || []).filter(function (r) { return r.y != null; }).map(function (r) { return '<span><i class="dash ref" ></i>' + esc(r.label) + '</span>'; }).join('');
        el.insertBefore(lg, el.firstChild);
      }
    });
  }

  /**
   * Bar chart (vertical or horizontal).
   * cfg: { items:[{label,value,id,color,sub}], max, fmt, height, horizontal, onClick, refs:[{y,label}], label }
   */
  function bars(el, cfg) {
    mount(el, function () {
      var items = cfg.items || [];
      if (!items.length) return empty(el, cfg.emptyText);
      var fmt = cfg.fmt || function (v) { return v.toFixed(2); };
      var max = cfg.max || Math.max.apply(null, items.map(function (d) { return d.value || 0; })) || 1;
      var W = el.clientWidth || 600;
      el.innerHTML = '';
      var tt = tooltip(el), s, H;
      var color = cfg.color || 'var(--c-term)';
      function bind(n, d, cx, cy) {
        var tip = '<div class="tt-h">' + esc(d.label) + '</div><div class="tt-row"><b>' + esc(d.value == null ? '—' : fmt(d.value)) + '</b></div>' + (d.sub ? '<div class="tt-n">' + esc(d.sub) + '</div>' : '');
        n.setAttribute('tabindex', 0);
        n.setAttribute('aria-label', d.label + ': ' + (d.value == null ? 'no data' : fmt(d.value)) + (d.sub ? ', ' + d.sub : ''));
        n.addEventListener('pointerenter', function () { tt.show(tip, cx, cy); });
        n.addEventListener('focus', function () { tt.show(tip, cx, cy); });
        n.addEventListener('pointerleave', tt.hide); n.addEventListener('blur', tt.hide);
        if (cfg.onClick && d.id) {
          n.style.cursor = 'pointer';
          n.addEventListener('click', function () { cfg.onClick(d.id); });
          n.addEventListener('keydown', function (e) { if (e.key === 'Enter') cfg.onClick(d.id); });
        }
      }
      if (cfg.horizontal) {
        var rowH = 30, lw = Math.min(170, W * 0.38), vw = 46;
        H = items.length * rowH + 8;
        s = svg(W, H, cfg.label);
        var iw = W - lw - vw - 8;
        items.forEach(function (d, i) {
          var y = i * rowH + 4, bw = Math.max(d.value > 0 ? 4 : 0, (d.value || 0) / max * iw);
          var lab = node('text', { x: 0, y: y + 17, class: 'bar-label' }, s);
          lab.textContent = d.label.length > 24 ? d.label.slice(0, 23) + '…' : d.label;
          node('rect', { x: lw, y: y + 5, width: iw, height: 16, rx: 4, class: 'track' }, s);
          node('rect', { x: lw, y: y + 5, width: bw, height: 16, rx: 4, fill: d.color || color }, s);
          var v = node('text', { x: W - 2, y: y + 17, 'text-anchor': 'end', class: 'bar-value' }, s); v.textContent = d.value == null ? '—' : fmt(d.value);
          var hit = node('rect', { x: 0, y: y, width: W, height: rowH, fill: 'transparent', class: 'hit' }, s);
          bind(hit, d, lw + bw, y);
        });
      } else {
        H = cfg.height || 220;
        var m = { t: 16, r: 8, b: 34, l: 36 };
        s = svg(W, H, cfg.label);
        var ih = H - m.t - m.b, iw2 = W - m.l - m.r, slot = iw2 / items.length, bw2 = Math.min(44, slot - 2 - slot * 0.25);
        var Y = function (v) { return m.t + ih - v / max * ih; };
        var g = node('g', { class: 'grid' }, s);
        niceTicks(0, max, 4).forEach(function (v) {
          node('line', { x1: m.l, x2: W - m.r, y1: Y(v), y2: Y(v) }, g);
          var tx = node('text', { x: m.l - 8, y: Y(v) + 4, 'text-anchor': 'end', class: 'tick' }, g); tx.textContent = +v.toFixed(2);
        });
        var every = Math.max(1, Math.ceil(items.length / Math.max(1, Math.floor(iw2 / 56))));
        items.forEach(function (d, i) {
          var cx = m.l + slot * i + slot / 2, v = d.value || 0, h = Math.max(v > 0 ? 4 : 0, v / max * ih);
          if (h > 0) {
            // rounded top, square baseline
            var x0 = cx - bw2 / 2, y0 = m.t + ih - h, r = Math.min(4, h, bw2 / 2);
            node('path', { d: 'M' + x0 + ',' + (m.t + ih) + 'V' + (y0 + r) + 'Q' + x0 + ',' + y0 + ' ' + (x0 + r) + ',' + y0 + 'H' + (x0 + bw2 - r) + 'Q' + (x0 + bw2) + ',' + y0 + ' ' + (x0 + bw2) + ',' + (y0 + r) + 'V' + (m.t + ih) + 'Z', fill: d.color || color }, s);
          }
          if (i % every === 0) {
            var tx = node('text', { x: cx, y: H - 12, 'text-anchor': 'middle', class: 'tick' }, s);
            tx.textContent = d.label.length > 10 ? d.label.slice(0, 9) + '…' : d.label;
          }
          var hit = node('rect', { x: cx - slot / 2, y: m.t, width: slot, height: ih, fill: 'transparent', class: 'hit' }, s);
          bind(hit, d, cx, Y(v));
        });
        (cfg.refs || []).forEach(function (r) {
          if (r.y == null || r.y > max) return;
          node('line', { x1: m.l, x2: W - m.r, y1: Y(r.y), y2: Y(r.y), class: 'ref' }, s);
          var tx = node('text', { x: W - m.r, y: Y(r.y) - 6, 'text-anchor': 'end', class: 'ref-label' }, s); tx.textContent = r.label;
        });
      }
      el.appendChild(s);
      el.appendChild(el.querySelector('.tt'));
    });
  }

  /** Progress ring markup (fraction 0..1). */
  function ring(frac, size, stroke, label) {
    size = size || 64; stroke = stroke || 6;
    var r = (size - stroke) / 2, c = 2 * Math.PI * r, f = Math.max(0, Math.min(1, frac || 0));
    return '<svg class="ring" viewBox="0 0 ' + size + ' ' + size + '" width="' + size + '" height="' + size + '" role="img" aria-label="' + esc(label || Math.round(f * 100) + '%') + '">' +
      '<circle cx="' + size / 2 + '" cy="' + size / 2 + '" r="' + r + '" stroke-width="' + stroke + '" class="ring-track"/>' +
      '<circle cx="' + size / 2 + '" cy="' + size / 2 + '" r="' + r + '" stroke-width="' + stroke + '" class="ring-fill" stroke-dasharray="' + (c * f).toFixed(2) + ' ' + c.toFixed(2) + '" transform="rotate(-90 ' + size / 2 + ' ' + size / 2 + ')"/></svg>';
  }

  root.Charts = { line: line, bars: bars, ring: ring, esc: esc };
})(this);
