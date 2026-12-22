# Isolating Arc’s server-response checks

The Browser Company can stop a working Arc install by flipping a **LaunchDarkly** flag or shipping a **Sparkle** update. That logic is separate from sidebar sync, Boosts, or Firebase account state.

This repository splits that concern into `scripts/official-arc/isolate-server-check.sh`, adapted from the community [keep-arc-alive](https://github.com/ciankellyy/keep-arc-alive) guide (no Arc binaries or decompiled code are shipped here).

## What “server response” means in Arc

| Check | Remote dependency | What we isolate |
| --- | --- | --- |
| Force sign-out | LaunchDarkly (`arc-force-sign-out-enabled`) | `transientFeatureFlagOverrides` + optional LD hosts block |
| Auto-update | `releases.arc.net` (Sparkle) | Update prefs off + optional releases hosts block |
| Account validity | Google Firebase | **Not** in this script—use backups or per-app firewall if needed |
| Sync / Boosts | Firebase / cloud | **Not** in this script—local JSON remains on disk |

When LaunchDarkly is unreachable, Arc falls back to cached flags **unless** a cached “force sign-out true” was already stored. Pinning overrides and blocking flag hosts prevents a late server response from bricking the app.

## Commands

```bash
# Safe default: local prefs only (quit Arc first)
bash scripts/official-arc/isolate-server-check.sh --flags-only

# Also block only flag + update hosts (sudo)
bash scripts/official-arc/isolate-server-check.sh --flags-only --block-network

# Preview
bash scripts/official-arc/isolate-server-check.sh --flags-only --dry-run

# Undo hosts block
bash scripts/official-arc/isolate-server-check.sh --unblock-network
```

## Emergency launch

Older builds sometimes honor `ARC_E2E_TESTS=1` to skip sign-in. On **1.178.2** this is unreliable and may log a FakeAuth warning. The script exposes `--emergency-launch` for that escape hatch only.

## Legal / disclaimer

For preserving a browser you already installed on your own Mac. Not affiliated with The Browser Company. See `scripts/official-arc/README.md`.