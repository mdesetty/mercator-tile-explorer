#!/usr/bin/env bash
set -euo pipefail

HOOK_DIR="$(git rev-parse --git-path hooks)"
mkdir -p "$HOOK_DIR"

cat > "$HOOK_DIR/pre-commit" <<'EOF'
#!/usr/bin/env bash
set -euo pipefail
node scripts/check-secrets.mjs --staged
EOF

cat > "$HOOK_DIR/pre-push" <<'EOF'
#!/usr/bin/env bash
set -euo pipefail
node scripts/check-secrets.mjs --push
EOF

chmod +x "$HOOK_DIR/pre-commit" "$HOOK_DIR/pre-push"
echo "Installed pre-commit and pre-push secret checks in $HOOK_DIR"
