#!/usr/bin/env node
// Repo scan: part of the maintenance shield, for the PUBLIC code repository.
// The nightly shield inside each marae's database cannot see this repo, so this does.
//
// It looks for four things:
//   1. Login passwords written in a document (a table row with an email and a password-like word).
//   2. Marae and people names in public documents (a rule: never name one marae in front of another).
//   3. Secret keys in today's files.
//   4. Secret keys anywhere in the git history (a key removed from a file is still readable in history).
//
// Read-only. Zero dependencies. Never prints a secret: it shows file, line number and the kind of finding only.
// Exit code 1 if there is any finding that is not in the baseline file.
//
// Usage:  node scripts/repo-scan.js            (today's files only, fast)
//         node scripts/repo-scan.js --history  (also every commit, slower)
//         node scripts/repo-scan.js --json     (machine-readable)
//         node scripts/repo-scan.js --update-baseline   (record today's names findings as "known, being cleaned")

'use strict';
const { execFileSync, spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const BASELINE_FILE = path.join(__dirname, 'repo-scan-baseline.json');

// Names that must not appear in public documents. Edit this list when a marae is added.
const NAMES = ['Opeke', 'Manurewa', 'Terere', 'Tineka', 'Jason'];
const NAME_RE = new RegExp(`\\b(${NAMES.join('|')})\\b`, 'i');
// Documents are checked for names. Code is not (the apps need their own names to run).
const DOC_RE = /\.(md|txt)$/i;
const SKIP_PATH_RE = /^(node_modules|build|\.git|package-lock\.json)(\/|$)|(^|\/)repo-scan(\.test)?\.js$|repo-scan-baseline\.json$/;

// A document row that looks like a login: an email and a password-like cell.
function looksLikeCredentialRow(line) {
  if (!/@[\w.-]+\.\w/.test(line) || !line.includes('|')) return false;
  const cells = line.split('|').map((c) => c.trim()).filter(Boolean);
  return cells.some((c) => !/@/.test(c) && /^[^\s]{8,}$/.test(c) && /[A-Za-z]/.test(c) && /\d/.test(c) && /[^A-Za-z0-9\s]/.test(c));
}

const SECRET_PATTERNS = [
  { kind: 'supabase secret key', re: /sb_secret_[A-Za-z0-9_-]{20,}/ },
  { kind: 'Stripe live key', re: /sk_live_[A-Za-z0-9]{10,}/ },
  { kind: 'Stripe webhook secret', re: /whsec_[A-Za-z0-9]{20,}/ },
  { kind: 'AWS access key', re: /AKIA[0-9A-Z]{16}/ },
  { kind: 'private key block', re: /-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/ },
];

// A JWT is only a problem if its role is not "anon" (anon keys are public by design).
function jwtProblem(line) {
  const out = [];
  const re = /eyJ[A-Za-z0-9_-]{15,}\.([A-Za-z0-9_-]{15,})\.[A-Za-z0-9_-]{10,}/g;
  let m;
  while ((m = re.exec(line))) {
    try {
      const p = m[1] + '='.repeat((4 - (m[1].length % 4)) % 4);
      const role = JSON.parse(Buffer.from(p, 'base64').toString('utf8')).role;
      if (role && role !== 'anon') out.push(`key with role "${role}"`);
    } catch (_e) { /* not a JWT we can read: ignore */ }
  }
  return out;
}

// Made-up keys used in tests ("fake...", "made_up...", "SHOULD_NOT_...") are not real secrets.
const PLACEHOLDER_RE = /(?:sb_secret_|sk_live_|whsec_)(?:fake|made|test|example|should|xxx|placeholder|dummy|your|redacted)/i;

function secretKinds(line) {
  const kinds = [];
  const placeholder = PLACEHOLDER_RE.test(line);
  for (const p of SECRET_PATTERNS) if (p.re.test(line) && !(placeholder && /key|secret/.test(p.kind))) kinds.push(p.kind);
  return kinds.concat(jwtProblem(line));
}

// Scan one document or code file's text. Pure function: easy to test.
function scanText(file, text) {
  const findings = [];
  const isDoc = DOC_RE.test(file);
  const lines = text.split('\n');
  lines.forEach((line, i) => {
    if (isDoc && looksLikeCredentialRow(line)) findings.push({ rule: 'login-in-document', file, line: i + 1, what: 'a login and password written in a document' });
    for (const kind of secretKinds(line)) findings.push({ rule: 'secret-in-file', file, line: i + 1, what: kind });
  });
  if (isDoc) {
    const hits = lines.filter((l) => NAME_RE.test(l)).length;
    if (hits) findings.push({ rule: 'name-in-document', file, line: 0, what: `${hits} line${hits === 1 ? '' : 's'} naming a marae or person` });
  }
  return findings;
}

function trackedFiles() {
  return execFileSync('git', ['ls-files', '-z'], { cwd: ROOT, maxBuffer: 64 * 1024 * 1024 }).toString().split('\0').filter(Boolean);
}

function scanTree() {
  const out = [];
  for (const f of trackedFiles()) {
    if (SKIP_PATH_RE.test(f)) continue;
    const abs = path.join(ROOT, f);
    let st; try { st = fs.statSync(abs); } catch (_e) { continue; }
    if (!st.isFile() || st.size > 2 * 1024 * 1024) continue;
    const buf = fs.readFileSync(abs);
    if (buf.includes(0)) continue; // binary
    out.push(...scanText(f, buf.toString('utf8')));
  }
  return out;
}

// History: every commit's added lines, checked for secret keys only (names in history are not actionable).
function scanHistory() {
  return new Promise((resolve, reject) => {
    const p = spawn('git', ['log', '--all', '-p', '--no-color', '--format=@@commit %h', '-U0'], { cwd: ROOT });
    const found = new Map();
    let commit = '', file = '', rest = '';
    const handle = (line) => {
      if (line.startsWith('@@commit ')) { commit = line.slice(9); return; }
      if (line.startsWith('+++ b/')) { file = line.slice(6); return; }
      if (!line.startsWith('+') || line.startsWith('+++')) return;
      if (SKIP_PATH_RE.test(file)) return;
      for (const kind of secretKinds(line)) found.set(`${kind}|${file}|${commit}`, { rule: 'secret-in-history', file, commit, what: kind });
    };
    p.stdout.on('data', (d) => { const s = rest + d.toString('utf8'); const parts = s.split('\n'); rest = parts.pop(); parts.forEach(handle); });
    p.on('error', reject);
    p.on('close', () => { if (rest) handle(rest); resolve([...found.values()]); });
  });
}

function loadBaseline() {
  try { return JSON.parse(fs.readFileSync(BASELINE_FILE, 'utf8')); } catch (_e) { return { names: {} }; }
}

// Names are "known" while they are being cleaned up. Everything else is always new.
function splitByBaseline(findings, baseline) {
  const fresh = [], known = [];
  for (const f of findings) {
    if (f.rule === 'name-in-document' && baseline.names && baseline.names[f.file] !== undefined) {
      (parseInt(f.what, 10) > baseline.names[f.file] ? fresh : known).push(f);
    } else fresh.push(f);
  }
  return { fresh, known };
}

async function main() {
  const args = process.argv.slice(2);
  let findings = scanTree();
  if (args.includes('--history')) findings = findings.concat(await scanHistory());

  if (args.includes('--update-baseline')) {
    const names = {};
    for (const f of findings) if (f.rule === 'name-in-document') names[f.file] = parseInt(f.what, 10);
    fs.writeFileSync(BASELINE_FILE, JSON.stringify({ note: 'Documents that still name a marae or person. Being cleaned up. A file may only go down, never up.', names }, null, 2) + '\n');
    console.log(`Baseline written: ${Object.keys(names).length} documents.`);
    return;
  }

  const { fresh, known } = splitByBaseline(findings, loadBaseline());
  if (args.includes('--json')) { console.log(JSON.stringify({ fresh, known }, null, 2)); process.exit(fresh.length ? 1 : 0); }

  console.log(`Repo scan${args.includes('--history') ? ' (files and full history)' : ' (files)'}`);
  if (known.length) console.log(`Known, being cleaned up: ${known.length} document${known.length === 1 ? '' : 's'} still name a marae or person.`);
  if (!fresh.length) { console.log('Nothing new found.'); return; }
  console.log(`\n${fresh.length} NEW finding${fresh.length === 1 ? '' : 's'}:`);
  for (const f of fresh) console.log(`- ${f.rule}: ${f.file}${f.line ? ':' + f.line : ''}${f.commit ? ' (commit ' + f.commit + ')' : ''} — ${f.what}`);
  process.exit(1);
}

if (require.main === module) main().catch((e) => { console.error('Scan could not finish:', e.message); process.exit(2); });
module.exports = { scanText, splitByBaseline, looksLikeCredentialRow, secretKinds };
