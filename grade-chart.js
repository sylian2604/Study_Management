'use strict';

function gradeChart(grades) {
  const actual = grades.filter(row => isScore(row.score));
  const expected = grades.filter(row => isScore(row.expected) || isScore(row.score));
  const hasExpected = grades.some(row => isScore(row.expected));
  const terms = [...new Set([...actual, ...expected].map(row => row.term))]
    .sort((a, b) => a.localeCompare(b, 'en', {numeric: true}));
  if (!terms.length) return '<p class="muted">Add grades to see your GPA chart.</p>';
  const width = 540;
  const height = 172;
  const x = i => 74 + (width - 132) * (terms.length === 1 ? 0.5 : i / (terms.length - 1));
  const y = value => height - 34 - value * 29;
  const series = (rows, projected) => {
    const accumulated = [];
    const points = [];
    terms.forEach((term, i) => {
      accumulated.push(...rows.filter(row => row.term === term).map(row => ({
        credits: row.credits, score: projected && isScore(row.expected) ? row.expected : row.score,
      })));
      const score = calculateGpa(accumulated);
      if (score !== null) points.push([x(i), y(score)]);
    });
    return points;
  };
  const path = (points, css) => `<g class="${css}"><polyline fill="none" points="${points.map(p => p.join(',')).join(' ')}"/>
    ${points.map(([px,py]) => `<circle cx="${px}" cy="${py}" r="3"/>`).join('')}</g>`;
  return `<div class="gpa-chart">${hasExpected ? '<label class="check"><input type="checkbox" id="forecast-toggle">Show projected GPA</label>' : ''}
    <svg viewBox="0 0 ${width} ${height}" role="img" aria-label="Cumulative GPA by semester on a 4.00 scale">
    ${[0,1,2,3,4].map(value => `<line x1="36" x2="${width - 18}" y1="${y(value)}" y2="${y(value)}"/>
      <text x="18" y="${y(value) + 4}">${value}</text>`).join('')}
    ${path(series(actual, false), 'gpa-actual')}${hasExpected ? path(series(expected, true), 'gpa-forecast') : ''}
    ${terms.map((term, i) => i === 0 || i === terms.length - 1 || terms.length < 7 ?
      `<text text-anchor="middle" x="${x(i)}" y="${height - 11}">${escapeHtml(term.slice(0, 12))}</text>` : '').join('')}
    </svg><p class="muted">Cumulative GPA out of 4.00</p></div>`;
}
