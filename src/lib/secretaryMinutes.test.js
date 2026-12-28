import { findHuiDate, nextMeetingSnippet, looksLikeMinutes, draftToRows, resolutionPayload, actionPayload, newMeetingPayload, sameText } from './secretaryMinutes';

describe('secretaryMinutes', () => {
  const draft = {
    minutes: 'x',
    resolutions: [{ description: 'Buy a new urn' }, { description: '  ' }, { description: 'Repaint the wharekai' }],
    actions: [{ description: 'Get three quotes', assigned_to: 'Aroha', due_date: '2027-02-01' }, { description: 'Call the council', assigned_to: null, due_date: 'soon' }],
  };
  it('drops empty rows, keeps real ones ticked', () => {
    const r = draftToRows(draft);
    expect(r.resolutions.map((x) => x.description)).toEqual(['Buy a new urn', 'Repaint the wharekai']);
    expect(r.resolutions.every((x) => x.tick && !x.there)).toBe(true);
    expect(r.actions[0]).toMatchObject({ assigned_to: 'Aroha', due_date: '2027-02-01', tick: true });
    expect(r.actions[1]).toMatchObject({ assigned_to: '', due_date: null });
  });
  it('starts anything already on the hui unticked, so it is never doubled', () => {
    const r = draftToRows(draft, [{ description: 'buy a  NEW urn' }], [{ description: 'Get three quotes' }]);
    expect(r.resolutions[0]).toMatchObject({ there: true, tick: false });
    expect(r.resolutions[1]).toMatchObject({ there: false, tick: true });
    expect(r.actions[0]).toMatchObject({ there: true, tick: false });
  });
  it('builds the same rows the Minutes screen saves', () => {
    expect(resolutionPayload('m1', { description: 'A' })).toEqual({ meeting_id: 'm1', resolution_number: null, description: 'A', date_passed: null, status: 'Open', notes: null, linked_document_id: null });
    expect(actionPayload('m1', { description: 'B', assigned_to: '', due_date: null })).toEqual({ meeting_id: 'm1', description: 'B', assigned_to: null, due_date: null, status: 'Open', resolution_id: null });
    expect(newMeetingPayload({ title: '', date: '2027-01-10' })).toEqual({ title: 'Trustee Meeting', meeting_type: 'Trustee Meeting', meeting_date: '2027-01-10' });
  });
  it('sameText ignores case and spacing but never matches empty', () => {
    expect(sameText('A  b', 'a b')).toBe(true);
    expect(sameText('', '')).toBe(false);
  });
});

describe('minutes helpers', () => {
  it('finds the hui date only when written', () => {
    expect(findHuiDate('Date: Sunday 18 October 2026     Venue: Terere Marae')).toBe('2026-10-18');
    expect(findHuiDate('Date: 5 March 2027')).toBe('2027-03-05');
    expect(findHuiDate('We met in October')).toBeNull();
    expect(findHuiDate('Date: Sunday 40 October 2026')).toBeNull();
  });
  it('finds the next meeting line', () => {
    expect(nextMeetingSnippet('10. Next Meeting\nSunday 15 November 2026, 1:00 pm, Terere Marae\nKarakia')).toBe('Sunday 15 November 2026, 1:00 pm, Terere Marae');
    expect(nextMeetingSnippet('Action\nNext meeting Sunday 15 November 2026')).toBe('Sunday 15 November 2026');
    expect(nextMeetingSnippet('no meeting named')).toBeNull();
  });
  it('knows minutes from a plain list', () => {
    expect(looksLikeMinutes('Hui – Minutes\nApologies: A\nResolution: x')).toBe(true);
    expect(looksLikeMinutes('Fix the roof\nCall Hemi')).toBe(false);
  });
});

import { isGrantDraftRequest, pickGrantByWords } from './grantDraft';
describe('grant draft request', () => {
  it('only a short typed request counts', () => {
    expect(isGrantDraftRequest('Draft the application for the Lotteries grant')).toBe(true);
    expect(isGrantDraftRequest('please write a funding application')).toBe(true);
    expect(isGrantDraftRequest('Draft minutes\nof the hui about grant')).toBe(false);
    expect(isGrantDraftRequest('Fix the roof')).toBe(false);
  });
  it('picks a grant only when exactly one fits best', () => {
    const grants = [{ id: 'a', name: 'Lotteries Community', funder: 'DIA' }, { id: 'b', name: 'Pub Charity', funder: 'Pub Charity' }];
    expect(pickGrantByWords('draft the application for the lotteries grant', grants).id).toBe('a');
    expect(pickGrantByWords('draft an application', grants)).toBeNull();
    expect(pickGrantByWords('draft the community charity application', grants)).toBeNull();
  });
});
