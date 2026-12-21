// Help for a switched-on feature appears only where that feature is on.
const KEYS = [
  'REACT_APP_SCHEDULE_NO_DONE', 'REACT_APP_TASK_CYCLE', 'REACT_APP_TASK_COMPLETE_PROOF', 'REACT_APP_KEY_AUDIT',
  'REACT_APP_NON_ASSETS', 'REACT_APP_BOARD_COMPLIANCE_NEXT_DUE', 'REACT_APP_COMPLIANCE_LABEL',
  'REACT_APP_GOALS_BY_YEAR', 'REACT_APP_BOARD_REPORT_EXPORT', 'REACT_APP_MINUTES_READER', 'REACT_APP_GRANT_CHECKLIST',
];
const saved = {};
beforeEach(() => { global.IS_REACT_ACT_ENVIRONMENT = true; KEYS.forEach(k => { saved[k] = process.env[k]; delete process.env[k]; }); });
afterEach(() => { KEYS.forEach(k => { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; }); });

// Loads the help with the given switches, opens it, types the search text, and returns the text on screen.
function helpFor(env, search) {
  KEYS.forEach(k => { delete process.env[k]; });
  Object.assign(process.env, env);
  let text = '';
  jest.isolateModules(() => {
    const R = require('react');
    const { createRoot: mk } = require('react-dom/client');
    const { act: run } = require('react-dom/test-utils');
    const HelpMenu = require('./HelpMenu').default;
    const box = document.createElement('div'); document.body.appendChild(box);
    const r = mk(box);
    run(() => r.render(R.createElement(HelpMenu, { role: 'trustee' })));
    run(() => { Array.from(box.querySelectorAll('button')).find(b => /Help/.test(b.textContent)).click(); });
    const input = box.querySelector('input[placeholder="Search for help..."]');
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
    run(() => { setter.call(input, search); input.dispatchEvent(new Event('input', { bubbles: true })); });
    text = box.textContent;
    run(() => r.unmount()); box.remove();
  });
  return text;
}

const TERERE = {
  REACT_APP_SCHEDULE_NO_DONE: 'on', REACT_APP_TASK_CYCLE: 'on', REACT_APP_TASK_COMPLETE_PROOF: 'on', REACT_APP_KEY_AUDIT: 'on',
  REACT_APP_NON_ASSETS: 'on', REACT_APP_BOARD_COMPLIANCE_NEXT_DUE: 'on', REACT_APP_COMPLIANCE_LABEL: 'Maintenance Schedule',
  REACT_APP_GOALS_BY_YEAR: 'on', REACT_APP_BOARD_REPORT_EXPORT: 'on', REACT_APP_MINUTES_READER: 'on', REACT_APP_GRANT_CHECKLIST: 'on',
};
const OPEKE_LIKE = { REACT_APP_GOALS_BY_YEAR: 'on', REACT_APP_BOARD_REPORT_EXPORT: 'on', REACT_APP_MINUTES_READER: 'on' };

const NEW_QUESTIONS = [
  ['Where did the ✓ Done button go?', 'Done button go'], ['What is “Add proof?”', 'Add proof'], ['What is the key items audit?', 'key items audit'],
  ['What are Assets and Services?', 'Assets and Services'], ['Why can’t I type the service dates on an asset?', 'service dates on an asset'],
  ['What is “Coming up” on the Board View?', 'Coming up'], ['How do I see my goals by year?', 'goals by year'],
  ['Can I print or copy the Board Report?', 'Board Report'], ['What is “Drop in minutes”?', 'Drop in minutes'],
  ['What does “Find risks, jobs and more in these minutes” do?', 'Find risks, jobs'], ['What is the Application checklist?', 'Application checklist'],
];

describe('help appears only where the feature is on', () => {
  test('with every switch off, none of the new help shows', () => {
    NEW_QUESTIONS.forEach(([q, term]) => {
      expect(helpFor({}, term)).not.toContain(q);
    });
  });

  test('every new question shows when everything is on', () => {
    NEW_QUESTIONS.forEach(([q, term]) => {
      expect(helpFor(TERERE, term)).toContain(q);
    });
  });

  test('a marae with only goals and minutes on gets that help and none of the maintenance help', () => {
    expect(helpFor(OPEKE_LIKE, 'goals by year')).toContain('How do I see my goals by year?');
    expect(helpFor(OPEKE_LIKE, 'Drop in minutes')).toContain('What is “Drop in minutes”?');
    expect(helpFor(OPEKE_LIKE, 'Done button go')).not.toContain('Where did the ✓ Done button go?');
    expect(helpFor(OPEKE_LIKE, 'Maintenance Schedule: how it works')).not.toContain('Maintenance Schedule: how it works');
  });

  test('the Done answer changes only where the button is hidden', () => {
    expect(helpFor({}, 'does not use the ✓ Done button')).not.toContain('How do I mark an item as done?');
    expect(helpFor(TERERE, 'does not use the ✓ Done button')).toContain('How do I mark an item as done?');
    expect(helpFor({}, 'click the "✓ Done" button on the right')).toContain('How do I mark an item as done?');
  });

  test('the renamed screen is explained', () => {
    expect(helpFor(TERERE, 'called Maintenance Schedule')).toContain('Why is the Compliance screen called Maintenance Schedule?');
  });

  test('plain help from 16 Dec shows on every marae', () => {
    [['I forgot my password. What do I do?', 'forgot my password'],
      ['What is the "Ask a question" box?', 'Ask a question'],
      ['What does "Partial score" mean, and what is "Not counted in this score"?', 'Partial score'],
      ['Can I fold away the Getting Started list or the Ask box?', 'fold away']].forEach(([q, term]) => {
      expect(helpFor({}, term)).toContain(q);
    });
  });

  test('How this works help shows only where the task cycle is on', () => {
    expect(helpFor({}, 'Where is “How this works”?')).not.toContain('Where is “How this works”?');
    expect(helpFor(TERERE, 'Where is “How this works”?')).toContain('Where is “How this works”?');
  });
});

describe('Help: adding a trustee and resetting a password', () => {
  test('shows on every marae, and finds the real button names in the answers', () => {
    expect(helpFor({}, 'Create Trustee Account')).toContain('How do I add a trustee who has no account yet?');
    expect(helpFor({}, 'Add Trustee Directly')).toContain('How do I add a trustee who has no account yet?');
    expect(helpFor({}, 'Reset Password')).toContain('A trustee cannot sign in. What do I do?');
    expect(helpFor({}, 'Set Password')).toContain('A trustee cannot sign in. What do I do?');
  });

  test('first sign-in and sign-in problems are explained, and the Copy message button is named', () => {
    expect(helpFor({}, 'Choose your own password')).toContain('I was given a temporary password. What happens when I sign in?');
    expect(helpFor({}, 'Press Show on the password box')).toContain('I cannot sign in. What should I check?');
    expect(helpFor({}, 'Copy message')).toContain('How do I add a trustee who has no account yet?');
    expect(helpFor({}, 'Copy message')).toContain('A trustee cannot sign in. What do I do?');
  });
});
