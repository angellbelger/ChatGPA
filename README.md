# SmartGPA

A private, offline academic-performance tracker and GPA calculator. Plain HTML/CSS/JavaScript — no build step, no server, no external libraries, no cloud.

Live site: <a href="https://angellbelger.github.io/smartGPACalculator/" target="_blank" rel="external">angellbelger.github.io/smartGPACalculator</a>

## Features
- **Configurable grading systems** — letter (US 4.0 +/−), percentage → 4.0, Brazil 0–10 average (CR), 0–10 → 4.0 linear, 5.0 scale, 10-point CGPA, 100-point average, plus your own custom scales with editable conversion tables, passing marks and maximum points.
- **Weighted GPA** — `GPA = Σ(points × weight) ÷ Σ(weight)` weighted by credit hours, equally, or by custom weights, with a full per-course breakdown.
- **Course management** — quick entry (Enter to add), bulk paste, edit, duplicate, delete with undo, statuses (completed, failed, in progress, planned, pass/fail, transfer, withdrawn, incomplete), notes, search and filters, grouping by semester or academic year.
- **Retakes** — latest attempt, highest attempt, or all attempts (matched by course code, or by name).
- **Dashboard & insights** — cumulative and latest-semester GPA, credits vs program total, GPA trend, semester and year comparison, grade distribution, credit accumulation, per-course performance.
- **Goal calculator** — required average for a target, achievability, maximum/minimum reachable GPA, scenario slider and per-grade impact table.
- **What-if simulator** — change grades, exclude courses, add hypothetical courses, retakes or credit blocks without touching real records.
- **Grade converter** — table-based results for every configured scale and clearly labelled proportional approximations.
- **Data** — saved automatically in the browser (localStorage); JSON backup/restore and CSV export/import.

## Run
Open `index.html` in a browser, or serve the folder (e.g. XAMPP: `http://localhost/smartGPACalculator/`).

## Tests
The calculation engine (`js/engine.js`) is pure JavaScript and covered by tests:

```
node tests/engine.test.js
```

## Structure
```
index.html        markup
style.css         design (dark, glass, responsive)
js/engine.js      grading systems + all GPA maths (no DOM)
js/charts.js      dependency-free SVG charts
js/app.js         state, persistence, UI
tests/            engine test-suite
```

> Preset scales follow common conventions. Grading policies differ between institutions — confirm cut-offs and conversion rules with your university's official regulations and edit the scale accordingly.

### License
Copyright (c) 2021 Angell Belger — see LICENSE.
