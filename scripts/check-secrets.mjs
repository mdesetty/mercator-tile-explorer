#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const FORBIDDEN_FILE_PATTERNS = [
  { name: 'Firebase config JSON', regex: /(^|\/)firebase-applet-config\.json$/i },
  { name: 'Firebase RC file', regex: /(^|\/)\.firebaserc$/i },
  { name: 'Environment file', regex: /(^|\/)\.env(\..+)?$/i, allow: /(^|\/)\.env\.example$/i },
  { name: 'Service account / credentials JSON', regex: /(^|\/).*?(service-account|credentials).*\.json$/i },
  { name: 'Private key / certificate', regex: /\.(pem|key|p12|pfx)$/i },
  { name: 'SSH private key', regex: /(^|\/)id_(rsa|ed25519|ecdsa|dsa)$/i },
];

const CONTENT_PATTERNS = [
  { name: 'Google / Firebase API key', regex: /AIza[0-9A-Za-z_-]{35}/ },
  { name: 'Private key block', regex: /-----BEGIN (?:RSA |EC |DSA |OPENSSH |PGP )?PRIVATE KEY-----/ },
  { name: 'GitHub token', regex: /\b(?:gh[pousr]_[A-Za-z0-9_]{36,}|github_pat_[A-Za-z0-9_]{22,})\b/ },
  { name: 'AWS access key ID', regex: /\bAKIA[0-9A-Z]{16}\b/ },
  { name: 'Slack token', regex: /\bxox[baprs]-[0-9A-Za-z-]{10,}\b/ },
  { name: 'API secret key (sk-...)', regex: /\bsk-(?:live_|test_|proj-)?[A-Za-z0-9_-]{20,}\b/ },
  { name: 'JWT token', regex: /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/ },
  {
    name: 'Hardcoded secret assignment',
    regex: /\b(?:api[_-]?key|client[_-]?secret|app[_-]?secret|password|private[_-]?key|access[_-]?token)\s*[:=]\s*['"](?!your-|example|placeholder|<)[^'"]{12,}['"]/i,
  },
];

const IGNORED_PATH_PREFIXES = [
  'node_modules/',
  'dist/',
  'dist-server/',
  'tiles/',
  'assets/basemaps/',
  'package-lock.json',
];

const BINARY_EXTS = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.webp', '.ico', '.pdf',
  '.pmtiles', '.pbf', '.mvt', '.woff', '.woff2', '.ttf', '.eot',
  '.zip', '.tar', '.gz', '.bin', '.mp3', '.mp4', '.wasm',
]);

function shouldSkipPath(filePath) {
  if (IGNORED_PATH_PREFIXES.some((p) => filePath === p || filePath.startsWith(p))) {
    return true;
  }
  if (filePath.endsWith('scripts/check-secrets.mjs')) return true;
  return BINARY_EXTS.has(path.extname(filePath).toLowerCase());
}

function runGit(args) {
  return execFileSync('git', args, { encoding: 'utf-8', maxBuffer: 20 * 1024 * 1024 });
}

function checkFilename(filePath, findings) {
  for (const rule of FORBIDDEN_FILE_PATTERNS) {
    if (rule.regex.test(filePath) && !(rule.allow && rule.allow.test(filePath))) {
      findings.push({ file: filePath, line: 0, rule: `Forbidden file: ${rule.name}` });
    }
  }
}

function checkTextContent(filePath, content, findings) {
  if (shouldSkipPath(filePath)) return;
  const lines = content.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.includes('secret-scan-ignore')) continue;
    for (const rule of CONTENT_PATTERNS) {
      if (rule.regex.test(line)) {
        findings.push({ file: filePath, line: i + 1, rule: rule.name });
      }
    }
  }
}

function scanStaged() {
  const findings = [];
  const files = runGit(['diff', '--cached', '--name-only', '--diff-filter=ACMR'])
    .split(/\r?\n/)
    .filter(Boolean);

  for (const file of files) {
    checkFilename(file, findings);
    if (shouldSkipPath(file)) continue;
    try {
      const stagedContent = runGit(['show', `:${file}`]);
      checkTextContent(file, stagedContent, findings);
    } catch {
      // skip deleted or unreadable staged entry
    }
  }
  return findings;
}

function scanPush() {
  const findings = [];
  let range = '';
  try {
    const upstream = runGit(['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}']).trim();
    if (upstream) {
      range = `${upstream}..HEAD`;
    }
  } catch {
    range = '';
  }

  const files = range
    ? runGit(['diff', '--name-only', '--diff-filter=ACMR', range]).split(/\r?\n/).filter(Boolean)
    : runGit(['ls-files']).split(/\r?\n/).filter(Boolean);

  // Also check any forbidden filenames introduced anywhere in commits about to be pushed
  if (range) {
    const addedDiff = runGit(['diff', '--unified=0', '--diff-filter=ACMR', range]);
    let currentFile = '';
    for (const line of addedDiff.split(/\r?\n/)) {
      if (line.startsWith('+++ b/')) {
        currentFile = line.slice('+++ b/'.length);
        checkFilename(currentFile, findings);
        continue;
      }
      if (!currentFile || shouldSkipPath(currentFile)) continue;
      if (line.startsWith('+') && !line.startsWith('+++')) {
        const text = line.slice(1);
        if (text.includes('secret-scan-ignore')) continue;
        for (const rule of CONTENT_PATTERNS) {
          if (rule.regex.test(text)) {
            findings.push({ file: currentFile, line: 0, rule: rule.name });
          }
        }
      }
    }
    return findings;
  }

  for (const file of files) {
    checkFilename(file, findings);
    if (shouldSkipPath(file) || !fs.existsSync(file)) continue;
    checkTextContent(file, fs.readFileSync(file, 'utf-8'), findings);
  }
  return findings;
}

function scanAllTracked() {
  const findings = [];
  const files = runGit(['ls-files']).split(/\r?\n/).filter(Boolean);
  for (const file of files) {
    checkFilename(file, findings);
    if (shouldSkipPath(file) || !fs.existsSync(file)) continue;
    checkTextContent(file, fs.readFileSync(file, 'utf-8'), findings);
  }
  return findings;
}

const mode = process.argv[2] || '--all';
let findings;
if (mode === '--staged') {
  findings = scanStaged();
} else if (mode === '--push') {
  findings = scanPush();
} else {
  findings = scanAllTracked();
}

// Deduplicate findings
const seen = new Set();
const unique = findings.filter((f) => {
  const key = `${f.file}:${f.line}:${f.rule}`;
  if (seen.has(key)) return false;
  seen.add(key);
  return true;
});

if (unique.length > 0) {
  console.error(`\n[secret-check] Blocked! Found ${unique.length} potential secret(s):\n`);
  for (const f of unique) {
    const loc = f.line > 0 ? `${f.file}:${f.line}` : f.file;
    console.error(`  - ${loc} — ${f.rule}`);
  }
  console.error(
    '\nMove secrets to runtime env vars or a secret manager, and keep sensitive files in .gitignore.',
  );
  console.error(
    '(Values are intentionally redacted. Add "secret-scan-ignore" on a line only for verified false positives.)\n',
  );
  process.exit(1);
}

console.log(`[secret-check] OK (${mode}) — no secrets detected.`);
