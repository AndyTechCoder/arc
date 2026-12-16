# Reference and verification

## Target

The reference download started at [arc.net/download](https://arc.net/download). The macOS download pointed to [Arc-latest.dmg](https://releases.arc.net/release/Arc-latest.dmg) and resolved to [Arc 1.177.0, build 92859](https://releases.arc.net/release/Arc-1.177.0-92859.dmg). The disk image examined was 471,358,159 bytes with SHA-256 `02ec223dea91c36d30c72399ed1abb32478b4ec3c20ddd18f89cd347803a7a69`.

The reference bundle was inspected offline for version information, menu labels, keyboard equivalents, window composition and frame sequences in the bundled 60 fps tutorials. The tutorials show an earlier Arc design. When they disagree with later observations, prefer the newer desktop behavior. The repository contains an independent implementation and screenshots of that implementation. It does not need the Arc application to run.

## Visual checks

Measurements are in logical screen units at 100% zoom. On a Retina display compare geometry in points and capture pixels at the real device scale. The 1,920 × 1,200 teaching footage was normalized to a 1,024 × 640 window. This is a repeatable fixture size for checking the browser shell.

| Area | Reference measurement | Where to inspect |
| --- | --- | --- |
| Sidebar | 228 wide, 8 inset for the address field at y 46, field height 36 | `src/ui/sidebar/` |
| Main page | x 228, y 10, right and bottom margins 10 | `src/ui/browser/Panes.tsx` |
| Command Bar | 766 × 328 at x 129 and y 151 with five results | `src/ui/command/` |
| Two-pane split | 388 wide for each frame, 10 gap, active ring inside the frame | `src/ui/browser/panes.css` |
| Toolbars | 32 standard, 40 in Developer Mode | `src/ui/browser/toolbar.css` |
| Settings | 684 × 650 window, 508 × 500 link routing editor | `src/ui/settings/` |
| Site controls | 262 wide and a 48 × 32 opening tool cell | `src/ui/browser/SiteControl.tsx` |
| Theme picker | 355 × 503, five pages of nine swatches | `src/ui/spaces/ThemePicker.tsx` |
| Boost | 183 wide and 588 high before viewport clamping | `src/ui/tools/BoostEditor.tsx` |

Use `npm run test:e2e` to generate views. The harness uses Electron's composed-window capture after fonts and finite animations finish, because resizing a guest during capture can change the page's media queries. Tests also check the viewport reported by the actual guest.

Layout tests cover specific states. They cannot establish that two different applications are indistinguishable. To verify a change on macOS, compare the same window size, display scale, OS appearance, keyboard layout, motion preference, Space theme, pinned items, URL and page zoom. Check focus transitions, menus, edge reveal, trackpad momentum and dragging at normal speed, then step through recordings. Changes in the OS font, the Chromium release, and native titlebar or vibrancy settings can all change the result.

## Sources

- The Browser Company's [macOS release notes for 2024–2026](https://resources.arc.net/hc/en-us/articles/20498293324823-Arc-for-macOS-2024-2026-Release-Notes) and [2023 release notes](https://resources.arc.net/hc/en-us/articles/20498377604887-Arc-for-macOS-2023-Release-Notes) describe how behavior changed over time.
- The official [export instructions](https://resources.arc.net/hc/en-us/articles/25583851606039-How-Do-I-Export-My-Data-from-Arc) and [service retirement FAQ](https://resources.arc.net/hc/en-us/articles/44413577819159-Arc-Sunset-Frequently-Asked-Questions) inform the local-first design and migration options.
- [How-To Geek's Mac review](https://www.howtogeek.com/887230/arc-browser-review/) shows historical first-run typography, button placement and the Getting Started page.
- The community's [Arc observations](https://github.com/VictorKildahl/cra/blob/main/docs/arc-reverse-engineering.md) and [comparison notes](https://github.com/VictorKildahl/cra/blob/main/docs/arc-parity.md) provide recent measurements, including panel geometry, color samples and interaction sequences. These are secondary observations and need independent checks against the target machine.
- [Sidebar and export observations for Arc 1.170](https://github.com/bnfy/blanc/blob/main/docs/evidence/arc-1-170-mac-sidebar-and-export-2026-10-23.md) describe the distinction between a Markdown export and a saved sidebar.

## Implementation boundaries

Electron owns the native windows, macOS menus, web sessions, browser permissions, disk writes and download jobs. Each web page uses its Profile's partition. The renderer owns the browser interface and ephemeral window state. Main-process IPC accepts requests from registered interface frames and checks guest ownership. Shared types, commands, transformations and import parsers are in `src/shared/`.

The original app and its hosted services are outside this project. Onboarding is local, so the original account screens do not appear. Boost styling, Notes and Easels operate on the device. Proprietary services, live third-party integrations, DRM support, and a complete Chrome extension API are outside the verified behavior. The app icon, graphics and motion are independently drawn or implemented.
