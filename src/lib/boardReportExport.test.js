import { buildBoardReportText, buildBoardReportHtml, esc } from './boardReportExport';

const rows = [{ name: 'Wharenui <floor>', description: 'Fix & insulate', focus_area: 'Facilities', status: 'not_started', light: 'green', progress: 0, target_date: '2027-12-31', responsible_name: '' }];

test('text copy lists goal, status, progress, target and responsible', () => {
  const t = buildBoardReportText(rows, 'Terere Marae', '6 Dec 2026');
  expect(t).toContain('Terere Marae Board Report');
  expect(t).toContain('1. Wharenui <floor>');
  expect(t).toContain('Progress: 0%');
  expect(t).toContain('Responsible: Not set');
});

test('html escapes goal text', () => {
  const h = buildBoardReportHtml(rows, 'Terere Marae', '6 Dec 2026');
  expect(h).toContain('Wharenui &lt;floor&gt;');
  expect(h).not.toContain('<floor>');
  expect(esc('a&b')).toBe('a&amp;b');
});

test('empty list says so', () => {
  expect(buildBoardReportText([], 'X', 'd')).toContain('No goals yet.');
  expect(buildBoardReportHtml([], 'X', 'd')).toContain('No goals yet.');
});
