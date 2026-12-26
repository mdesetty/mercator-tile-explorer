---
name: secret-scan-before-push
description: Always run before committing or pushing git changes to ensure no API keys, tokens, private keys, service-account credentials, or .env/config secret files are ever checked into version control.
---
# Secret Scan Before Commit & Push

Follow this mandatory check before **every** `git commit` or `git push`:

## 1. Never stage or commit secret files
Keep these files in `.gitignore` and never commit them:
- `.env`, `.env.*` (only `.env.example` with placeholders may be committed)
- `firebase-applet-config.json` (pass via `FIREBASE_WEB_CONFIG_JSON` or `FIREBASE_*` runtime env vars instead)
- `.firebaserc`
- `*service-account*.json`, `*credentials*.json`
- `*.pem`, `*.key`, `*.p12`, `*.pfx`, `id_rsa`, `id_ed25519`

## 2. Run the automated check
Before committing:
```bash
npm run check:secrets -- --staged
```

Before pushing:
```bash
npm run check:secrets -- --push
```

To audit the full tracked repository:
```bash
npm run check:secrets -- --all
```

If `scripts/check-secrets.mjs` exits non-zero:
1. **Stop immediately** — do NOT run `git commit --no-verify` or `git push --no-verify`.
2. **Never print matched secret values** in logs or chat.
3. Remove the secret from the staged/committed file, add the filename to `.gitignore` if appropriate, and move the value to runtime environment variables or a secret manager.
4. Re-run `npm run check:secrets` until it prints `OK`.

## 3. Git hooks
Ensure local hooks are installed in each clone:
```bash
npm run install-hooks
```
This installs both `.git/hooks/pre-commit` (`--staged`) and `.git/hooks/pre-push` (`--push`).

## 4. Runtime configuration rule
- Prefer runtime environment variables (`process.env.*` served via `/api/public-config` for public client config) or Secret Manager injection over committing config files or baking secrets into client bundles.
- Document required variable names using blank placeholders in `.env.example`.
