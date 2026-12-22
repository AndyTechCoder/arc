# Official Arc (reference) tooling

Utilities for working with the **signed** Arc browser from The Browser Company—installing the release DMG, isolating remote **server-response** checks (LaunchDarkly force sign-out and Sparkle updates), and capturing reference screenshots for documentation.

Arc Rebuilt itself does not call `releases.arc.net` or LaunchDarkly; these scripts target an existing `/Applications/Arc.app` install.

## Install the DMG

```bash
bash scripts/official-arc/install.sh
```

This downloads [Arc 1.178.2 (build 93916)](https://releases.arc.net/release/Arc-1.178.2-93916.dmg), verifies the SHA-256 checksum listed in `docs/reference.md`, and copies the app to `/Applications`.

## Isolate server-response checks

The shutdown kill switch is a **remote feature flag** (`arc-force-sign-out-enabled`) fetched from LaunchDarkly, plus optional Sparkle updates from `releases.arc.net`. To keep a local install working when those servers stop responding:

```bash
# Quit Arc first
bash scripts/official-arc/isolate-server-check.sh --flags-only
# Optional belt-and-braces DNS block (sudo):
bash scripts/official-arc/isolate-server-check.sh --flags-only --block-network
```

`--flags-only` writes `transientFeatureFlagOverrides` and disables automatic update preferences. `--block-network` appends only the hosts in `network-blocklist.txt` (no Firebase / Google hosts). Use `--unblock-network` to remove that block. `--dry-run` prints actions without applying them.

See [docs/keep-arc-server-check.md](../../docs/keep-arc-server-check.md) for what this does **not** cover (Firebase account deletion, backups, Boosts).

## Screenshot gallery

```bash
bash scripts/official-arc/capture-gallery.sh
```

Writes PNGs under `docs/screenshots/reference-arc/`. **Arc 1.178.x requires an existing account** for the main browser UI; without credentials you get welcome, sign-in, About, and menu captures. In-app states for the documentary are also in `docs/screenshots/` from Arc Rebuilt’s Playwright suite.

## CI parity

`scripts/mac-smoke.sh reference` uses the same DMG URL and checksum as `install.sh`.