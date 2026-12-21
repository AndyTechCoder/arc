# Official Arc reference screenshots

Captured from **Arc 1.178.2 (93916)** installed via `scripts/official-arc/install.sh` on macOS, December 2026.

Arc stopped accepting new sign-ups before sunset; without an existing account the app stops at **Sign in** and greys out browsing menus. These images document everything reachable in that state plus the full menu bar chrome.

## Window captures

| File | Description |
| --- | --- |
| `welcome-1-browser-for-you.png` | First welcome frame (“A browser for you”) |
| `welcome-2-no-longer-accepting-signups.png` | Sign-up closure notice |
| `sign-in.png` / `sign-in-window-only.png` | Email/password gate |
| `about-arc-window-only.png` / `about-arc.png` | About Arc (version 1.178.2, Chromium 159) |

## Menu bar (full screen, menus open)

`menu-arc.png`, `menu-file.png`, `menu-edit.png`, `menu-view.png`, `menu-view-appearance-submenu.png`, `menu-view-developer-submenu.png`, `menu-spaces.png`, `menu-tabs.png`, `menu-archive.png`, `menu-extensions.png`, `menu-window.png`, `menu-help.png`, `menu-help-troubleshooting-submenu.png`

Settings, New Tab, Library, Little Arc, and most Help topics are disabled while signed out.

## In-browser UI (signed-in)

For command bar, sidebar, Spaces, Library, Settings, Boosts, and the rest of the product surface, use:

- **Arc Rebuilt** screenshots in [`docs/screenshots/`](screenshots/) (from Playwright e2e), and
- Your own signed-in Arc session before 22 Dec 2026 if you still have one.

Re-run capture:

```bash
bash scripts/official-arc/capture-gallery.sh
```

Walkthrough video artifact (if generated in CI/agent runs): `arc-reference-tour.mp4` in agent artifacts.