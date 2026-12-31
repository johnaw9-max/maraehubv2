const test = require('node:test');
const assert = require('node:assert/strict');
const { scanText, splitByBaseline, looksLikeCredentialRow, secretKinds } = require('../repo-scan');

test('a login and password row in a document is found', () => {
  assert.ok(looksLikeCredentialRow('| Trustee | someone@example.com | Abcd1234! |'));
  assert.ok(!looksLikeCredentialRow('| Role | Email | Password |'));
  assert.ok(!looksLikeCredentialRow('| Trustee | someone@example.com | a plain word |'));
  const f = scanText('README.md', '| Trustee | someone@example.com | Abcd1234! |');
  assert.equal(f[0].rule, 'login-in-document');
});

test('a login row in code is not treated as a document', () => {
  assert.deepEqual(scanText('src/a.js', "const row = '| a | b@c.com | Abcd1234! |';"), []);
});

test('names in documents are counted, names in code are ignored', () => {
  assert.equal(scanText('docs/a.md', 'Opeke is here\nnothing\nTerere too')[0].what, '2 lines naming a marae or person');
  assert.deepEqual(scanText('src/a.js', 'const marae = "Opeke";'), []);
});

test('real-looking secret keys are found, made-up test keys and public anon keys are not', () => {
  assert.deepEqual(secretKinds('key = sb_secret_AbCdEfGhIjKlMnOpQrStUv'), ['supabase secret key']);
  assert.deepEqual(secretKinds('key = sb_secret_fake_key_for_testing_only'), []);
  const jwt = (role) => `eyJhbGciOiJIUzI1NiJ9.${Buffer.from(JSON.stringify({ role })).toString('base64url')}.abcdefghijklmnop`;
  assert.deepEqual(secretKinds(jwt('anon')), []);
  assert.deepEqual(secretKinds(jwt('service_role')), ['key with role "service_role"']);
});

test('a file named in the baseline may go down but never up', () => {
  const base = { names: { 'docs/a.md': 2 } };
  const { fresh, known } = splitByBaseline([{ rule: 'name-in-document', file: 'docs/a.md', what: '2 lines naming a marae or person' }], base);
  assert.equal(fresh.length, 0); assert.equal(known.length, 1);
  assert.equal(splitByBaseline([{ rule: 'name-in-document', file: 'docs/a.md', what: '3 lines naming a marae or person' }], base).fresh.length, 1);
  assert.equal(splitByBaseline([{ rule: 'name-in-document', file: 'docs/new.md', what: '1 line naming a marae or person' }], base).fresh.length, 1);
});
