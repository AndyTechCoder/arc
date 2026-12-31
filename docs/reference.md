# Reference and verification

## Target

The reference download started at [arc.net/download](https://arc.net/download). The macOS download pointed to [Arc-latest.dmg](https://releases.arc.net/release/Arc-latest.dmg) and resolved to [Arc 1.177.0, build 92859](https://releases.arc.net/release/Arc-1.177.0-92859.dmg). The disk image examined was 471,358,159 bytes with SHA-256 `02ec223dea91c36d30c72399ed1abb32478b4ec3c20ddd18f89cd347803a7a69`.

On December 20 the same download resolved to [Arc 1.178.2, build 93916](https://releases.arc.net/release/Arc-1.178.2-93916.dmg), 472,736,317 bytes with SHA-256 `4fc4d200b4d82759a9fb6dff550ba59260648d80104e117d391de9ee96f131a4`. The HFS+ image passed an integrity test. Both menus were read from `Base.lproj/MainMenu.nib`. The new entry **Export Data…** comes between Import and Check for Updates. This implementation sends it to the [same Markdown export as Settings](https://resources.arc.net/hc/en-us/articles/25583851606039). The destination of the new item is inferred. The optional macOS comparison now uses that newer signed build. Earlier screenshots remain labeled by version.

The reference bundle was inspected offline for version information, menu labels, keyboard equivalents, window composition and frame sequences in the bundled 60 fps tutorials. The tutorials show an earlier Arc design. When they disagree with later observations, prefer the newer desktop behavior. The repository contains an independent implementation and screenshots of that implementation. It does not need the Arc application to run.

## Checkpoints

[0aa33b6](https://github.com/AndyTechCoder/arc/commit/0aa33b6) is the browser checkpoint before the guided switch. Its [Desktop run](https://github.com/AndyTechCoder/arc/actions/runs/50745675963) passed the Mac and Linux suites. The Intel Mac runner verified both images and opened the Intel copy from a read-only mount. This is the comparison point for future interface work.

Version 0.2.0 adds [Switch from Arc](switch-from-arc.md). The reference for the checklist is Arc’s [export guide](https://resources.arc.net/hc/en-us/articles/25583851606039-How-Do-I-Export-My-Data-from-Arc) and [Move from Arc to Dia](https://resources.arc.net/hc/en-us/articles/44413129117591-Move-from-Arc-to-Dia). The import preserves shared Profile relationships and asks separately before bringing in protected entries or activating extensions. There is no Arc account connection. The source fixture in `tests/arcSwitch.ts` uses synthetic Profile, sidebar, tab, document, SQLite and preference data. Keep real browser files, personal exports and private URLs out of this repository and its Actions artifacts.

Recheck the preview, original folder hashes, destination Profiles, Space colors, nested splits, downloads, archive routing and independent window states after restart. Unit coverage includes partial batches, interrupted publication, rollback, protected-entry reviews and Profile deletion. Desktop tests include setup and existing workspaces, cancelled reviews, fresh extension packages, board reconnection and GitHub search consent. On Mac, `scripts/mac-smoke.sh` exercises the worker in the mounted archive and opens the actual application. It also checks a copy in a temporary Applications folder after ejecting the installer. Both architectures run this check. The installer uses original artwork at 1× and 2× and the reference disk image’s 800 × 427 point Finder window. `scripts/verify-installer.py` checks the Finder settings, 144 point icons, 16 point labels and app and Applications link positions on each read-only mount. These checks do not prove an exact match to every private Arc library, live service or physical display.

0.2.1 adds a separate sidebar backup option, a pause for encrypted folder sync when saving, Mac extension shortcuts, supported browser settings pages and file links that need a new picker choice. The report lists documents still to reconnect in each Profile, including links inside closed folders and splits. For a Markdown export, the user can assign Spaces to the available Profiles. The app preserves different Favorites lists in folders instead of dropping later lists. The switch also recognizes supported [Chromium search keys](https://github.com/chromium/chromium/blob/main/components/omnibox/browser/omnibox_pref_names.h) and [performance settings](https://github.com/chromium/chromium/blob/main/components/performance_manager/public/user_tuning/prefs.h). Mail and calendar previews require separate approval. A Profile without a remaining Space can retain its Favorites in a new Space. Extension review can proceed in order, and disabled extensions remain unloaded after installation and restart.

Arc 1.178.2 identifies separate `SidebarItemsFaviconCache` and `ArchiveItemsFaviconCache` folders. The [observed sidebar naming convention](https://github.com/VictorKildahl/cra/blob/main/docs/arc-reverse-engineering.md#sidebar-icons-and-the-ahrefs-subtitle-25-oct) is a hash of the item ID. The switch checks for matching local PNGs, including individual split children. For archived tabs it tries the archive entry and sidebar item IDs where present. The separate per-Profile Chromium favicon database can fill remaining sidebar icons and exact history matches. Tests cover two icons for the same address, the 32-pixel preference, an anchor, a link skipped on disk, different Profiles, archived tabs and per-category exclusions.

0.2.2 recognizes the same Web Store extension through the session directory and its physical path. On a hosted Mac, these can begin with `/var` and `/private/var`. Before this change, the extension stayed off but the manager identified it as a developer folder. The switch test now checks the source classification before and after restart, after enabling the package and after removing it. An alias for the temporary directory reproduces the original failure on Linux.

A separate interruption check used the packaged Linux build at `8f0963a` with a synthetic source. Terminating the app after 26,208 of 450,000 visits left no partial Profile on restart. A single retry restored 450,000 visits with no SQLite consistency errors. The source contents and modification times stayed unchanged.

[0.2.2 Mac and Linux checks](https://github.com/AndyTechCoder/arc/actions/runs/50776788285) verified the disk images, mounted launch, installation after eject and 14 switch tests on both Mac architectures. A separate Mac browser test encountered a disabled Switch command on returning from Settings. The test stopped before opening the picker. On Linux, delaying the focus read for the duration of a window activation event reproduced the disabled command.

0.2.3 checks the menu immediately and again against the current key window after native activation. Tests require the command to be disabled in Settings and enabled in the browser, and check that only a regular browser opens the switch. Both Mac installer jobs include the activation case, the default sync pause and the explicit choice to keep syncing.

### Large switch tests

Use Node.js 24 and run one test at a time. Each command builds the application and runs its real import worker, using synthetic data in a new temporary directory. They compare the source files before and after the switch, reopen the saved sidebar and verify the receipt, archive, downloads and history. These are storage tests. Use the desktop tests for windows, live navigation and the guided review.

| Command                           |    Visits | Extra pins | Archived tabs | Downloads |
| --------------------------------- | --------: | ---------: | ------------: | --------: |
| `npm run test:switch`             |   150,000 |      3,500 |        20,000 |     1,301 |
| `npm run test:switch -- distinct` |   500,000 |      2,000 |         2,000 |     1,901 |
| `npm run test:switch -- limits`   | 1,000,000 |     29,990 |       120,000 |     8,801 |

All three passed locally on Linux on December 21. The distinct case cycles through 450,000 additional URLs. The limits case recorded about 1.1 GB of resident memory during the save with a 70 MB sidebar. Memory use and timing vary with the hardware and data.

### Mac installer

The Finder metadata in Arc 1.178.2 specifies an 800 × 427 window, icon centers at (190, 170) and (610, 170), 144-point icons and 16-point labels. `scripts/installer.mjs` draws a new background for both standard and Retina displays. The caption and disk name identify Arc Rebuilt. Run `node scripts/installer.mjs --preview` to see the PNGs in `dist/installer`. The app bundle excludes these build resources. `scripts/verify-installer.py` checks both positions, sizes, background mode and the Applications shortcut on a read-only mount.

## Visual checks

Measurements are in logical screen units at 100% zoom. On a Retina display compare geometry in points and capture pixels at the real device scale. The 1,920 × 1,200 teaching footage was normalized to a 1,024 × 640 window. This is a repeatable fixture size for checking the browser shell.

| Area                 | Reference measurement                                                                                                                                                                                                                               | Where to inspect                                                                    |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| Check for Updates…   | 270 × 342 window, 64 pt app icon, version at y 175, 170 × 48 button at x 50, y 256. Builds come from this project’s Actions workflow                                                                                                                | `src/ui/updates.css`, `tests/e2e/updates.spec.ts`                                   |
| First launch         | 952 × 696 on a 1,024 × 768 display, title 545 × 60, Continue 68 × 40                                                                                                                                                                                | `src/ui/setup/`, `scripts/verify-welcome.mjs`                                       |
| Sidebar              | 228 wide, 8 inset for the address field at y 46, field height 36                                                                                                                                                                                    | `src/ui/sidebar/`                                                                   |
| Translate            | 36 pt URL field with a 17 pt prompt, 32 × 24 toolbar button, 236 × 102 pt popover body, 104 × 32 buttons                                                                                                                                            | `src/ui/browser/Translation.tsx`, `tests/e2e/translation.spec.ts`                   |
| Capture Image        | On a 1,688 pt page, place a 160 pt image at x 627.5, surrounded by the 4 pt ring. The 273 pt menu begins at 801.5                                                                                                                                   | `src/shared/capture.ts`, `tests/e2e/pageMenu.spec.ts`                               |
| Loading              | Two pulses peaking at 48 × 4 above the page, then a 128 × 4 sweep after 3.2 seconds. Stop belongs to the main frame                                                                                                                                 | `src/shared/loading.ts`, `tests/e2e/loading.spec.ts`                                |
| Developer Mode       | Separate Reload and chevron hover targets, persistent cache preference per hostname, a one-time shortcut, and the site popover anchored to the sidebar                                                                                              | `src/ui/browser/Toolbar.tsx`, `tests/e2e/refresh.spec.ts`                           |
| Main page            | x 228, y 10, right and bottom margins 10                                                                                                                                                                                                            | `src/ui/browser/Panes.tsx`                                                          |
| Present a tab        | 2 pt system yellow inset on the sidebar row and page, 24 pt source switch action beside the archive button. The picker and stop control are independent designs                                                                                     | `src/main/display.ts`, `src/preload/shareHost.ts`, `tests/e2e/presentation.spec.ts` |
| Link preview         | 24 pt capsule 8 pt from the bottom left of the hovered pane, 12 pt medium text, 10 pt horizontal padding and 20% white rim                                                                                                                          | `src/shared/linkPreview.ts`, `src/ui/browser/panes.css`                             |
| Favorites            | 47 high, 8 gap, four tiles in one row down to 228, then two rows at 227                                                                                                                                                                             | `src/shared/sidebar.ts`                                                             |
| Copy URL             | The sidebar’s 30 pt and toolbar’s 24 pt buttons draw a check between 170 and 310 ms and restore their links after 1.26 s. Keyboard and Developer Mode copies show only the toast                                                                    | `src/ui/browser/CopyButton.tsx`, `tests/e2e/copy.spec.ts`                           |
| Empty Space          | A floating sidebar stays open across blur. The empty card uses white at 65% in Light or 10% in Dark and shares the page shadow                                                                                                                      | `src/ui/App.tsx`, `tests/e2e/windows.spec.ts`                                       |
| Window dragging      | 60 pt from the card's top including the toolbar, 14 pt clear for the scrollbar. The first drag event sets the origin                                                                                                                                | `src/shared/windowDrag.ts`, `src/main/windowDrag.ts`, `src/mac/window.m`            |
| Haptics              | One change per drop position, including when crossing the halfway point of a row. Sidebar width uses alignment feedback. Pulling to New Space has a separate generic tap. Physical feel needs a local Mac check                                     | `src/shared/sidebar.ts`, `src/mac/window.m`                                         |
| Full screen          | Hidden sidebar removes the 10 pt inset and rounding. The floating sidebar sits 5 pt in on the full screen, 5.5 in a window. The reveal settles after a 4 pt overshoot                                                                               | `src/shared/edge.ts`, `tests/e2e/windows.spec.ts`                                   |
| Folder expansion     | Each child advances the following row by 41 points. Open in 200 ms with ease-out, close in 250 ms with the default timing curve. Hidden children disappear at the start of closing                                                                  | `src/ui/sidebar/FolderContents.tsx`, `tests/e2e/disclosure.spec.ts`                 |
| Folder preview       | 240 wide, 45 row pitch and a maximum height of 320, 4 from the sidebar                                                                                                                                                                              | `src/ui/sidebar/TabPreview.tsx`                                                     |
| Split drop           | At 60 fps the line disappears on frame 161 and the half-row target appears on 174. The dragged row keeps its width. A page-edge drop opens a pane immediately                                                                                       | `src/shared/splitDrop.ts`, `tests/e2e/splitDrop.spec.ts`                            |
| Swipe                | 836 trackpad points for Library, half-speed Space drags, damped release at 30.6 rad/s                                                                                                                                                               | `src/shared/paging.ts`, `tests/e2e/paging.spec.ts`                                  |
| Dock                 | 50 high, up to 34 × 32 Space targets, 28 high tooltips, 210 × 290 Create menu with six rows                                                                                                                                                         | `src/ui/sidebar/Dock.tsx`, `tests/e2e/dock.spec.ts`                                 |
| Downloads            | 90 point rise, acceleration 2630 points per second squared, 32 point Library thumbnail, 56 point recent-file rows                                                                                                                                   | `src/shared/downloads.ts`, `tests/e2e/downloads.spec.ts`                            |
| Tab Switcher         | 941 × 190 for five tabs, 158 × 105 preview inside each tile                                                                                                                                                                                         | `src/ui/browser/Switcher.tsx`                                                       |
| Command Bar          | 766 × 328 at x 129 and y 151.5 with five results                                                                                                                                                                                                    | `src/ui/command/`                                                                   |
| Split panes          | At 1024 × 640 each frame is 388 points wide with a 10 point gap. Focus adds a 2 point inset ring in the Space’s shaded dark color. Hover reveals the inactive toolbar’s secondary controls. A split keeps both bars when View → Show Toolbar is off | `src/ui/browser/panes.css`, `tests/e2e/splitLayout.spec.ts`                         |
| Expand Current Split | A 1708 point row becomes 220, 1248, 220. A 1064 point stack becomes 210, 614, 220. Zero width factors persist through imports and window resizing. The divider starts at the rendered edge                                                          | `src/shared/splitLayout.ts`, `tests/unit/splitLayout.test.ts`                       |
| Background media     | 33 points at rest, 65.5 expanded and 98.5 with the volume drawer. The last card ends 50 points above the bottom. Up to two more peek out by 7 points each, then open with 5 point gaps in 200 ms                                                    | `src/ui/sidebar/NowPlaying.tsx`, `tests/e2e/media.spec.ts`                          |
| Toolbars             | 32 standard, 40 in Developer Mode                                                                                                                                                                                                                   | `src/ui/browser/toolbar.css`                                                        |
| Settings             | 684 × 650 window, 508 × 500 link routing editor                                                                                                                                                                                                     | `src/ui/settings/`                                                                  |
| Site controls        | 236 wide, 48 × 32 tools and a 10 pt inset                                                                                                                                                                                                           | `src/ui/browser/SiteControl.tsx`                                                    |
| Icon picker          | 272 wide and 272 high, 254 × 27 search, 8 columns on a 31 point pitch. Folder picker 144 high                                                                                                                                                       | `src/ui/spaces/IconPicker.tsx`                                                      |
| Theme picker         | 355 × 508 in the #942 recording, 340 square pad, five pages of nine swatches, Display P3 color wheels                                                                                                                                               | `src/ui/spaces/ThemePicker.tsx`                                                     |
| Easel                | 1000-unit design width, height starts at 2436, centered 894-wide title at y 52. Fixed toolbar 16 from the edge with 36 pt buttons at 38 pt intervals. Two rows of eleven 20 pt colors in a 180 × 69 panel                                           | `src/shared/easel.ts`, `tests/e2e/easel.spec.ts`                                    |
| Boost                | 183 wide and 588 high before viewport clamping                                                                                                                                                                                                      | `src/ui/tools/BoostEditor.tsx`                                                      |

Use `npm run test:e2e` to generate views. The harness uses Electron's composed-window capture after fonts and finite animations finish, because resizing a guest during capture can change the page's media queries. Tests also check the viewport reported by the actual guest.

Layout tests cover specific states. They cannot establish that two different applications are indistinguishable. To verify a change on macOS, compare the same window size, display scale, OS appearance, keyboard layout, motion preference, Space theme, pinned items, URL and page zoom. Check focus transitions, menus, edge reveal, trackpad momentum and dragging at normal speed, then step through recordings. Changes in the OS font, the Chromium release, and native titlebar or vibrancy settings can all change the result.

## Native first-launch comparison

On December 16, 2026 the macOS runner opened the checksum-verified Arc image in a fresh login and took a window-only capture. A separate run launched the ad hoc signed Arm64 build from its own read-only image. Both windows measured 952 × 696. No account was used. The original app, screenshots, and audio stay out of the repository.

For commit [004547c](https://github.com/AndyTechCoder/arc/commit/004547cb9007cef286ab478421392017455dbd19), the two settled window captures differed by 3.39 levels per 8-bit RGB channel on average. The bright pixels for the title overlapped by 96.08% and those for the Continue button by 99.34%. Overlap is intersection divided by union, with red above 160 defining the foreground in each region. Both elements had matching outer bounds. The independently drawn lettering, motion, sound and grain still differ. These figures apply only to this first-launch frame, with the display settings used on that runner.

At 1280 × 800 on Intel, [0c693a3](https://github.com/AndyTechCoder/arc/commit/0c693a3) scored a mean per-channel difference of 3.45 against 1.177.0, with 96.57% title and 99.31% Continue overlap. On the next screen the dark pixels of the notice overlapped by 96.42%, the scalloped edge by 98.75%, the small mark by 84.42% and the button by 95.79%. These checks leave out the message on the button and the animated gallery, which differ.

Run `node scripts/verify-welcome.mjs actual.png reference.png` with two matching, settled 1× window captures for a fresh comparison. Without a reference image it checks expected bounds, visible area and four background samples. Pass the logical width and height after the two filenames for Retina captures. CI uses the PID of the launched app and a window ID to avoid capturing unrelated windows. macOS runners can have Reduce Motion enabled, so the test suite also pauses the animation at five known times in a separate window.

The December 17 Intel reference window for 1.177.0 measured 1280 × 800. Its title covered x 369–912, y 340–400. The white Continue button occupied x 606–674, y 425–465, using exclusive upper bounds. This sets the cap for the initial frame on large displays. On a fresh login the Accessibility action on the initial arrow opened Arc’s signup closure notice. The optional CI check verifies the initial image and presses only that arrow. It never enters credentials, accepts terms or interacts with the following screen.

The [first same-size Intel comparison](https://github.com/AndyTechCoder/arc/actions/runs/50071789537) gave 96.56% foreground overlap on the title, 99.31% on the arrow and a mean difference of 4.10 per channel. These are baseline readings before the aspect-dependent color adjustment. Three independent launches on the 1920 × 1080 display showed the blue panel at x 320, y 70 during the full-display transition. On the smaller display it appeared at x 36, y 31. Placement between sizes, texture, glow and timing use interpolation. The outer shade now fades down to 15% brightness and releases as the title arrives. The user’s Reduce Motion setting skips that effect.

### Opening motion

The timing captures include launches where app startup and the first paint took different lengths of time. Comparing positions within each frame isolates the stagger from that launch delay. Each letter starts 30 ms after the preceding character, counting spaces. A longer interval separates the period. The outlines start 140 pt below their resting position with 28 pt blur. A separate 120 pt rise brings in the button about 1.58 s after the title begins. The springs are estimates from the image sequences. The setup tests check positions, opacity and blur during the wave and the later button entrance.

The final 1× title draws the same letter paths on a transparent 545 × 60 canvas. The SVG stays active for the reveal, forced colors, narrow windows and higher pixel densities. With a software compositor on Linux the settled title reached 99.14% foreground overlap against the compact Arc capture and 99.17% against the wide capture. The 2× test verifies the vector path and dimensions at 1,904 × 1,392 and 2,560 × 1,600. Native comparisons are separate.

The glow turns about 60° per second. Some reference runs rotated the other way. This build uses the clockwise direction of the 1.178.2 capture. The wide blue mesh shows more vertical correlation between neighboring pixels than the compact frame. Its grain is drawn at display scale with independent color channels. Neither texture is a stored screenshot. A 1× Linux capture against the 1280 × 800 Intel reference measured 99.18% title overlap and 99.16% button overlap after the lettering and texture changes. These scores use the foreground threshold above. Mac display profiles can also affect comparisons.

### Setup after Continue

The [Intel reference run](https://github.com/AndyTechCoder/arc/actions/runs/50071789537) shows a white sheet with 47 scallops over the blue background. The 36 × 30 line mark is centered at (319, 125), followed by a two-line headline at y 166 and 198. Its 151 × 40 primary button starts at (244, 339). The heading and mark use original paths here. A local setup replaces the Dia download and sign-in actions. You can customize the first Space, start with two sleeping Favorites or import data without creating an account.

The small and large marks have independent stroke geometry. In the Linux 1× setup capture, the 36 × 30 mark matched the four edges of the settled Mac reference from 1.178.2, with 98.68% foreground overlap. The notice lettering overlapped by 99.18%. Run `node scripts/verify-setup.mjs setup-gallery.png reference-continue.png` to compare matching 1280 × 800 pt captures. The script rejects a reference captured during the slide. Each score measures the indicated region only.

In the [1.178.2 comparison](https://github.com/AndyTechCoder/arc/actions/runs/50603444589), the packaged Intel build’s opening window differed by 3.45 levels per RGB channel. The title overlapped by 96.57% and the Continue arrow by 99.31%. After Continue, foreground overlap was 96.74% for the small mark, 96.42% for the heading, 98.75% for the scallops and 95.79% for the primary button. These results cover the visible shapes in the two settled frames. They do not measure matching text, interaction or motion.

For [77e39bf on Intel macOS](https://github.com/AndyTechCoder/arc/actions/runs/50681357233), the first native frame after settling at 1280 × 800 had a mean absolute RGB difference of 3.51 levels per channel against Arc 1.178.2. Foreground overlap was 99.05% on the title and 99.16% on Continue. The next view scored 98.68% on the small mark, 99.05% on the heading, 98.75% on the scallops and 95.79% on the primary action. The action reads **Start Browsing** because setup is local. These are individual region comparisons. Across that run, 368 unit tests, 82 preflight cases and 534 full browser cases passed on the Intel Mac. The preflight cases overlap the full run. The Apple Silicon build passed image verification on that host and has not been run on Apple Silicon hardware.

The right-hand demonstration uses a 774 × 464 drawing space scaled to 79.4% of window height. The 548-frame loop follows the 30 fps sequence in Arc’s AuthFeature resources. The sidebar moves over frames 46–57 and 85–98. The two Space swipes start around 229 and 269, followed by a split Easel with a fast and slow color cycle. The moving controls and page layouts are approximations. The photographs are replacements under the [Pexels License](https://www.pexels.com/license/). The credits and individual source URLs are in [the notice generator](../scripts/notices.mjs). The demo uses no remote pages. Reduce Motion leaves the unobstructed gallery visible.

Run `npm run test:e2e -- intro.spec.ts` to capture the launch states, gallery, customization controls and example pages. The loop test advances a browser clock through the holds and back to the first scene. It checks the theme changes and fails on HTTP or HTTPS requests from the setup page.

## Getting Started

Arc 1.177 and 1.178.2 ship the same four WelcomeToArcFeature clips for pins, Spaces, Split View and New Tab. Each clip lasts 510 frames at 60 Hz. The app redraws a 960 × 600 pt stage from scratch. For the cursor paths we measured the top of the opaque black arrow in the 2× originals and fitted monotone cubic curves between key positions. Comparing those curves with 1,756 usable frames gave a mean distance of 0.34 pt for pins, 0.35 pt for Spaces, 0.34 pt for Split View and 0.16 pt for New Tab. The comparison excludes hidden, indistinct and merged silhouettes. It measures the position of the pointer, not the fidelity of the whole frame.

The [first Mac samples](https://github.com/AndyTechCoder/arc/actions/runs/51862705552) include 28 stills at 1536 × 960. At frame 44 of Pinning and 191 of Spaces the six folder names were up to 3.75 pt narrow. The next pass adjusts their size, baselines and folder outlines, the plus glyph and the Command Bar’s input caret. The footage is the reference for this lesson, which has an older bar layout than the current browser.

The first pin lands at frame 229. The Spaces lesson changes the active page at 140 and 290. The outbound list pauses at 60 pt on its second moving frame. The return has no such pause. The Split View preview starts at 140 and the empty pane appears at 195. Its web content reflows at 197. A page resize follows the drag at 381–423. The Command Bar appears at 94, with a one or two frame lag between letters and new suggestions. A fit to the light and dark falloff around the panel gives a 25 pt vertical offset and a canvas shadow blur of 85 pt. The controls surrounding the stage, fonts, lighting and entrance curves are estimates. We have no signed-in reference screenshot of the whole page.

`tests/unit/tour.test.ts` checks the motion across all 2,040 frames, including both blinking carets during paint skips. `tests/e2e/tour.spec.ts` seeks with the progress ring and checks the rendered colors across each transition. Use `ARC_DETAIL_SAMPLES=1` for the individual PNGs.

Open **Arc Basics → Learn Arc in Minutes** for the older guide. Reduced motion leaves the examples paused until Play. The player keeps the position for the last twelve tour pages in each window only in memory. No visit to an example website is required. The replacement photos come from [Pixabay](https://www.pexels.com/photo/262048/), [Tobias Bjørkli](https://www.pexels.com/photo/2360673/) and [Ella Olsson](https://www.pexels.com/photo/3026804/) under the [Pexels License](https://www.pexels.com/license/). The application includes their credits in the third-party notices.

## Sources

- The Browser Company's [macOS release notes for 2024–2026](https://resources.arc.net/hc/en-us/articles/20498293324823-Arc-for-macOS-2024-2026-Release-Notes) and [2023 release notes](https://resources.arc.net/hc/en-us/articles/20498377604887-Arc-for-macOS-2023-Release-Notes) describe how behavior changed over time.
- The official [export instructions](https://resources.arc.net/hc/en-us/articles/25583851606039-How-Do-I-Export-My-Data-from-Arc) and [service retirement FAQ](https://resources.arc.net/hc/en-us/articles/44413577819159-Arc-Sunset-Frequently-Asked-Questions) inform the local-first design and migration options.
- [How-To Geek's Mac review](https://www.howtogeek.com/887230/arc-browser-review/) shows historical first-run typography, button placement and the Getting Started page.
- The community's [Arc observations](https://github.com/VictorKildahl/cra/blob/main/docs/arc-reverse-engineering.md) and [comparison notes](https://github.com/VictorKildahl/cra/blob/main/docs/arc-parity.md) provide recent measurements, including panel geometry, color samples and interaction sequences. These are secondary observations and need independent checks against the target machine.
- [Arc screenshots and recordings](https://github.com/VictorKildahl/cra/issues/942) show the Developer Mode controls, reload menu, sidebar, popover placement, and drag behavior. The [side-by-side split recordings](https://github.com/VictorKildahl/cra/issues/1125) distinguish the time spent near an insertion line from the hold in the middle of a row.
- [Arc’s saved icon identifiers](https://github.com/VictorKildahl/cra/blob/main/Packages/CraCore/Sources/CraCore/ArcSpaceIcon.swift) supply the names and ordering of the 56 symbols. The artwork uses [Ionicons](https://ionicons.com/), with a 24-symbol subset for folders.
- Arc’s [Live Folders](https://techcrunch.com/2024/04/11/arc-browsers-live-folders-will-auto-update-tabs-for-you/) are described in the 2024 release notes and illustrated in press screenshots. The recreation uses opt-in public GitHub searches. The [pull request card observations](https://github.com/VictorKildahl/cra/blob/main/docs/arc-reverse-engineering.md#github-pull-request-card-24-nov-2026) describe review states, checks, conflict and conversation actions. The username form and layout of the card are independent implementations. Tests use local responses for incomplete results, decisions, cached hovers, expansion and navigation.
- The [2023 release notes](https://resources.arc.net/hc/en-us/articles/20498377604887-Arc-for-macOS-2023-Release-Notes) describe Share Quote in the address field and page menu. The [text fragment](https://developer.mozilla.org/en-US/docs/Web/URI/Reference/Fragment/Text_fragments) approach links directly to the passage. The card is an independent design available to local clipboard clients. Pasting the URL alone will not generate the hosted social image described in the notes.
- [Public sidebar fixtures](https://github.com/VictorKildahl/cra/tree/main/Tests/Fixtures) and [saved window colors](https://github.com/VictorKildahl/cra/blob/main/Packages/CraCore/Tests/CraCoreTests/Fixtures/arc-window-themes.json) helped check the shape of Arc's on-disk JSON. The test suite builds its own small samples and imports no account or cookie data.
- [Sidebar and export observations for Arc 1.170](https://github.com/bnfy/blanc/blob/main/docs/evidence/arc-1-170-mac-sidebar-and-export-2026-10-23.md) describe the distinction between a Markdown export and a saved sidebar.

The toolbar, keyboard and trackpad use the [link opener](https://github.com/VictorKildahl/cra/issues/370) when a Today tab reaches its first history entry. A [Little Arc window](https://github.com/VictorKildahl/cra/issues/495) closes at that point. ⌘← and ⌘→ give the active editor or a page shortcut first use of the key. Windows and Linux browser button events stop at the beginning of the current page's history. These events are simulated in tests. The two-finger gesture uses trusted horizontal wheel deltas, skipping scrollable containers and pages that opt out of overscroll. The 64 point fallback threshold and release debounce are approximations. The arrow now uses Chromium’s Mac history indicator dimensions. The automated tests inject wheel events, so native trackpad momentum still needs testing on hardware.

Arc saves `isUnread` on a sidebar item. A [Command-clicked link](https://github.com/VictorKildahl/cra/issues/105) stays marked until a window shows the page, including when a close hands off to it. [Dropped links](https://github.com/VictorKildahl/cra/issues/419), [Command-Return results](https://github.com/VictorKildahl/cra/issues/85) and [pages separated from Favorites](https://github.com/VictorKildahl/cra/issues/801) start read. We reserve [the same trailing slot as Archive](https://github.com/VictorKildahl/cra/issues/243) to keep the title from moving on hover. The 6 pt glyph and 55% opacity are estimates. An Arc sidebar import carries the flag across, including for a tab whose opener comes later in the file.

The [measured order after ⌘W](https://github.com/VictorKildahl/cra/issues/1443) depends on a single previous selection in the current window. If that page is gone, a Today tab hands focus to the row above or, at the top, the row below. A pin has no such neighbor. Closing a pane preserves the previous selection. Closing a pinned split clears the selection. Changing Spaces ends the previous step. For [linked tabs in 1.177](https://github.com/VictorKildahl/cra/blob/main/docs/arc-parity.md), a Today tab checks its first remaining child and then its loaded opener before these rules. Reordering links after they open is an estimate based on their current row order.

Favorite handling follows the observed [menu close](https://github.com/VictorKildahl/cra/issues/740), [audible page](https://github.com/VictorKildahl/cra/issues/803), [navigation away from home](https://github.com/VictorKildahl/cra/issues/804) and [Command-click](https://github.com/VictorKildahl/cra/issues/801) cases. Electron’s current audio flag determines whether ⌘W unloads a Favorite. The same rule applies to a split if any pane is audible. The window remembers up to 80 previous selections. Repeated ⌘W on quiet Favorites skips the dismissed ones. On restart, closing a Favorite never chooses a page based on the previous session’s timestamps. Tab-level muting and split Favorites still need direct comparison.

[Arc’s March 2024 release notes](https://resources.arc.net/hc/en-us/articles/20498293324823-Arc-for-macOS-2024-2026-Release-Notes) and the [sidebar drop measurements](https://github.com/VictorKildahl/cra/blob/main/docs/arc-reverse-engineering.md#theme-editor-hover-tab-on-tab-drops-download-location-arc-1171-static-5-nov-2026-189191) show two distinct split behaviors. A row placed over the left or right half of a sidebar tab moves into the target’s slot. This preserves its folder or Today group, pins or unpins the incoming page as needed, and focuses that page. The usual Option-copy behavior on a row and keeping a Favorite in the grid are inferences.

When Add Split View, Option-Return or a page edge drop includes a pin or Favorite, its live document moves to Today. The saved item keeps its place in the sidebar and starts at its original URL the next time it opens. The Today copy and original have separate page identities to prevent two copies of the same audio from playing. The [Split View observations](https://github.com/VictorKildahl/cra/blob/main/docs/arc-reverse-engineering.md) document the copies. Reloading the original at its pinned URL and moving the proportions with a reordered pane are implementation choices.

A pane drop on an existing split's edge inserts a pane. The reference shows a ring when the pointer is over the center of a pane, but does not show the result of releasing there. This implementation exchanges the pane with the dragged row, preserving both live documents and making no new archive entry. The seam and edge hit regions are estimates.

## Space header

The [2× folded header](https://github.com/VictorKildahl/cra/issues/39) has a 36 pt high fill. Its chevron and ellipsis centers sit 18.25 pt from the ends. At a quarter of peak contrast, the marks cover 13 × 22 and 25 × 6 physical pixels. The Mac build uses AppKit’s bold 12.5 pt chevron and semibold 13 pt ellipsis. The down chevron makes a quarter turn in 120 ms. The [February 15 release notes](https://resources.arc.net/hc/en-us/articles/20498293324823-Arc-for-macOS-2024-2026-Release-Notes) specify the bold title when the active pin remains in a collapsed section. The exact difference in weight is an estimate.

## Active and inactive sidebar

In the [paired Arc captures](https://github.com/VictorKildahl/cra/issues/2132), the left background reads 57 and the current dark row reads 96 in front. The same patches read 123 and 136 when another window takes focus. The favorite and address areas read 76 and 136. These correspond to 20% white for a current row and 10% for the other fills, including a current row in a background window. Across the straight edges there is no measurable rim. The browser check moves focus between two native windows and reads the settled fill, shadow and opacity.

The [inactive material measurements](https://github.com/VictorKildahl/cra/blob/main/docs/arc-reverse-engineering.md#an-inactive-windows-sidebar-on-macos-dark-arc-11743-27-nov-2026-876-offline-arc-on-a-fake-home) differ by Mac appearance and theme. On macOS, the system appearance is read independently of the web content color preference. Inactive windows use an opaque base, including the illustrated presets. Compositing an individual preset over that base is an approximation. Actual foreground contrast depends on the wallpaper and system transparency.

The same pair and [this 263 pt sidebar](https://github.com/VictorKildahl/cra/issues/2206) put the centers of the three window controls at x = 20, 43 and 66 pt on the y = 24 pt line. The browser positions AppKit’s buttons using the system’s button size. The 14 pt drawing is used on other platforms. The other four header controls draw at 60% white on the dark surface and 25% when disabled or inactive. Each glyph is composited as a group so overlapping strokes stay at the same brightness. The last Space test measures each drawing’s weighted center, coverage and peak contrast directly in the captured window. It also checks the keyboard focus ring when moving between window controls.

[Arc’s editor](https://github.com/crabrowser/cra/issues/2363) saves a light translucency style even for a black swatch. On macOS Dark the estimated base behind a single color is 64 plus 51.5% of the desktop channel in front, 207 behind another window. Gradients retain the separate fit from black and white backdrops. The switch reads the saved material independently of the appearance for text and icons. The [floating sidebar](https://github.com/crabrowser/cra/issues/1304) has its own dark base. With a #1A1A1A picker swatch at full intensity, Arc Rebuilt estimates 28 in front and 27 behind another app. The reference reads 27 floating and 72 docked. The docked result depends on the desktop.

A neutral dark Space has tab labels near RGB 224 in both captures. The [blue example at 2×](https://github.com/crabrowser/cra/issues/2290) has folder and tab titles at Display P3 222, 223, 253. This agrees with the dark title tone, 15% of the deepest palette color over white, including the out-of-gamut blue. The light counterpart uses 30% over black. Saved title colors from Arc take precedence. Older illustrated gray presets without a stored palette keep their neutral label.

On a 1× Mac display, the occupied address field starts at x = 21 pt with its centerline at y = 64 pt. Measuring the same host as [the reference sidebar](https://github.com/VictorKildahl/cra/issues/2206) at 13 pt gave a weight of 600 and tracking of −0.03 em. With the background subtracted, root mean square error on a 0–255 scale fell from 9.87 to 6.76. In a separate frame with the controls visible, it fell from 11.94 to 7.33. The placeholder and Retina setting retain their own typography.

In [the Arc recording of an empty Space](https://github.com/crabrowser/cra/issues/1492) the label changes immediately. At 60 frames per second, frames 507 through 513 place Search about 16.5, 12.5, 8.9, 5.5, 3, 1 and 0 pt left of its resting position. The reverse travel at 292 through 298 finishes on the host’s 13 pt inset. A 21 pt translation over 120 ms with ease-out tracks those frames within 0.35 pt. The magnifier has a shorter exit. The address hit area stays in place. The browser test samples both directions and checks Reduce Motion separately.

The [narrow address field](https://github.com/VictorKildahl/cra/issues/1400) reads “Search...” in a 164 pt sidebar. The [wider recording](https://github.com/VictorKildahl/cra/issues/2207) reads “Search or Enter URL...” at 263 pt. The browser switches labels at the same 212 pt threshold as its navigation controls. The exact cutoff between the two measured widths is inferred. The Command Bar keeps its own prompt.

### Light across the window at launch

The [two launch recordings](https://github.com/VictorKildahl/cra/issues/2207) show an empty Space after quitting and reopening Arc. Subtracting the settled frame reveals a white band as tall as the window with its peak near 37% opacity. A second band peaks near white on just the outer two points. Both peaks move from below the window to above it. A fit to three openings gave about 386–406 ms for the broad pass and 545–572 ms for the rim, which starts around 25–40 ms later.

The browser starts the passes after showing a launch window, using ease-out for 400 and 560 ms with a 30 ms offset. The layers ignore input. The effect skips initial setup, minimized windows, extra windows opened from the menu, and reduced motion. A restored website in its own foreground view can cover the band. The reference shows no selected website, so that layering is an estimate. The window session test freezes both passes, checks their positions and samples the rendered edge and center.

One launch test runs the browser without Playwright attached. In a hidden window, Chromium may hold the first animation frame until the window is shown. The browser now lets the native window appear once both the window and interface are ready, allowing up to 80 ms for two frames first. On the Linux test desktop four launches took 193–226 ms from the interface's load event to the window appearing. One launch with the previous frame requirement took 4,021 ms and reached the fallback timer. These times measure this build on that desktop, excluding process startup.

## Display P3 and Space colors

Arc stores extended sRGB. The [palette measurements](https://github.com/VictorKildahl/cra/blob/main/docs/arc-reverse-engineering.md#the-spaces-primary-palette-arc-11722-17-nov-2026-issue-490-offline-arc) and the [olive folder example](https://github.com/VictorKildahl/cra/issues/2235) show why a negative channel matters. An olive background of (0.1326, 0.1354, −0.0207) gives a folder outline near (0.9554, 0.9760, −0.3356). The renderer keeps the channels through the Display P3 color wheel, palette calculation, translucent background and CSS gradient. Older readers can still use the six-digit colors.

In a [reference Display P3 context](https://github.com/VictorKildahl/cra/pull/2195), (1.08, −0.23, 0.50) paints RGB (252, 0, 127). Clipping to sRGB first paints (234, 51, 127). The browser test samples both in Chromium’s Display P3 canvas. It also checks the computed SVG fill and stroke across a relaunch and the handle position after adding two colors near the center of the picker. The test does not measure the physical display or the macOS wallpaper behind the window.

Imports keep the saved gradient stops, the four primary tones, and numeric light and dark semantic colors when present. These include the Command Bar selection, text highlight and Tab Switcher hover fill. Choosing new colors discards the imported palette. The fallback palette is an estimate from the first stop. Website data stays in the eight-digit hex format.

## Space colors in websites

The [published page measurements](https://github.com/VictorKildahl/cra/blob/main/Packages/CraCore/Tests/CraCoreTests/ArcThemeDataTests.swift) give the twelve `--arc-palette-*` names, the numbered `--arc-background-gradient-color0` stops and eight-digit values for the default dark colors. The default values match those readings. Other palettes approximate the semantic colors from the four primary tones. The application leaves page markup intact. An enabled new tab requests its palette during preload. Tabs already open when sharing is enabled receive changes through the live page, so their scripts may have run before colors were available.

## Local translation

The [reported translation states and screenshots](https://github.com/VictorKildahl/cra/issues/942) informed the popover and options. The language engine is [Bergamot](https://github.com/browsermt/bergamot-translator) with [Mozilla’s public model registry](https://github.com/mozilla/translations). Each compressed file is checked after decompression against the pinned byte count and SHA-256 digest from [Remote Settings](https://firefox.settings.services.mozilla.com/v1/buckets/main/collections/translations-models/records). Azerbaijani to English uses 2.0a1 because the newer 2.1 weights had no matching public registry entry on December 16, 2026. The catalog lists 57 pairs with English in both directions. Other pairs use English as an intermediate language. The browser fetches only the required files on demand. `scripts/pin-models.mjs` refreshes the checked-in manifest for review by maintainers. The model binaries are not distributed with the app.

During the registry migration, all 233 distinct vocabulary and shortlist files were downloaded, decompressed and verified. English to Simplified Chinese 2.2 shares the 2.0 shortlist in Remote Settings. The adjacent registry file has a different digest. Direct engine checks also covered French through English to Spanish, Japanese and Simplified Chinese.

Tests check the manifest for every source and destination, reject a damaged pack and run a real French-to-English translation in a temporary profile. The translation tests do not establish accuracy for all languages.

## Implementation boundaries

Electron owns the native windows, macOS menus, web sessions, browser permissions, disk writes and download jobs. Each web page uses its Profile's partition. The renderer owns the browser interface and ephemeral window state. Main-process IPC accepts requests from registered interface frames and checks guest ownership. Shared types, commands, transformations and import parsers are in `src/shared/`.

The original app and its hosted services are outside this project. Setup keeps the signup closure notice and uses local actions in place of account access. Boost styling, Notes and Easels operate on the device. Proprietary services, live third-party integrations, DRM support, and a complete Chrome extension API are outside the verified behavior. The app icon, graphics and motion are independently drawn or implemented.

## Content filtering

Arc 1.178.2 ships [EasyList](https://github.com/easylist/easylist/commit/202302a57117e0cd3ec3b843fa0523d7319b2719) and [EasyPrivacy](https://github.com/easylist/easylist/commit/e766cc7faa8adc392267628f664da0c40c388781) from 2026-12-10. Their independently licensed public data is included byte for byte, with separate [attribution and license terms](../assets/filters/NOTICE.txt). The two optional cookie subscriptions are snapshots of the public upstream lists named in the reference manifest. The build verifies the SHA-256 of each text file before creating local indexes.

[Measurements on Arc 1.177](https://github.com/VictorKildahl/cra/blob/main/docs/arc-reverse-engineering.md#what-little-arcs-page-gets-boosts-blocking-theme-data-arc-11770-15-dec-2026-pauls-arc) used a named host, an IP address, an EasyList ad slot and a OneTrust notice. The same checks run on loopback in `tests/e2e/filters.spec.ts`. They also cover dynamic content, independent per-site exceptions, script requests and a second notice unique to the AdGuard list.

The bundled lists are fixed snapshots. Settings also lists 41 public subscriptions from the 1.178.2 block-list manifest. Optional downloads use the upstream hosts, avoiding dependence on the original mirror. All 41 produced readable indexes in a local check on December 20. Some publishers distribute multiple rule files. The app uses a fixed file list and ignores further includes. It matches subresource requests and injects ordinary CSS into top-level web pages. It omits scriptlets, extended selectors, automatic updates and proprietary lists. The advanced dialog layout, per-Profile chooser and download prompts are reconstructions. Results differ on some sites.

## Site shortcuts and Peek

Arc's shortcut priority values and the two Peek confirmation states are described in [the independent macOS measurements](https://github.com/VictorKildahl/cra/blob/main/docs/arc-reverse-engineering.md). The isolated preload checks whether a trusted keydown was canceled after the page's handlers have run. A matched command is scoped to the focused page. The browser allows 500 ms for a response. With **Use Both**, an unanswered shortcut counts as used by the site. **Edit the Shortcut** opens the same action in Settings. Cross-origin subframes and native browser shortcuts can handle keys differently.

The close control changes to a red confirmation when a Peek has a live microphone or camera. The reference gives a 10 second reset for a call and 1 second for Escape, with a 0.25 second spring response and 0.8 damping. Asking for confirmation when a site keeps Escape is an inference from those states. The original caller was unverified. At narrow widths the pill shifts left just enough to keep its label visible.

## Air Traffic Control

[Observed matching cases](https://github.com/VictorKildahl/cra/blob/main/docs/arc-reverse-engineering.md#air-traffic-control-arc-1170-26-oct-2026-live-via-ax--window-captures) and [the typed address comparison](https://github.com/VictorKildahl/cra/issues/421) distinguish the default destination from the first matched rule. Typing a complete address in ⌘T follows a matching named Space. Most Recent Space and unavailable destinations leave the new tab in place. The later [Little Arc routing observation](https://github.com/crabrowser/cra/issues/2320) supersedes the earlier inference about Little Arc. A matching address goes to its own window in the originating Profile. Search, ⌘L, ⌘Return and explicit pane and folder destinations keep their own behavior. A typed address that moves across Profiles skips the originating Profile’s Command Bar memory.

[Arc’s January 2024 release notes](https://resources.arc.net/hc/en-us/articles/20498293324823-Arc-for-macOS-2024-2026-Release-Notes) also describe routing sites opened from Peek. This implementation applies the first matching Space rule to the address at expansion. Tabs → Open in and the Command Bar display that destination. A split stays beside the source. Moving within a Profile preserves the document. Moving to another Profile checks for unsaved work and opens only the URL in a fresh session. A redirect in an existing page never moves it to a different Space.

The version 1 route importer uses the observed Codable layout for the source component, its match style and the nested destination. Tests use synthetic files, including a named Space destination inferred from the type descriptions. The review, order of insertion and duplicate handling are specific to this project.

## Mac menus

The [Services shortcut report](https://github.com/VictorKildahl/cra/issues/2205) prompted a check of the native menu. Electron normally constructs a Services submenu before installing a new main menu. A standalone AppKit test on the hosted Mac showed that replacing the main menu and assigning a second Services menu left the first one registered. When shortcuts or extensions change, this build moves the original submenu into the new tree after installation and [registers plain text](<https://developer.apple.com/documentation/appkit/nsapplication/registerservicesmenusendtypes(_:returntypes:)>) as a supported type. Builds without the native module use Electron’s Services role. The fixture checks both the parent and the menu object’s identity without listing or running any user service.

[The running app menu](https://github.com/VictorKildahl/cra/blob/main/docs/arc-reverse-engineering.md#default-browser-arc-menu-dia-1542-onboarding-25-oct-2026) shows Settings…, Share Arc and Set as Default Browser followed by a separator. The last of these displays ⌘♡ in the key column on Mac unless the user has assigned a real shortcut. The Shortcuts list uses the Preferences… label from the disk image. About and the sharing sheet identify this build as Arc Rebuilt.

The [File](https://github.com/VictorKildahl/cra/issues/279) and [Tabs](https://github.com/VictorKildahl/cra/issues/622) captures distinguish hidden keyboard commands from the items drawn in the menus. File keeps the Note shortcuts without showing those rows. Share opens the system picker at the top center of a web page and has no effect in an empty Space. Tabs shows the destination of an open Peek or Little Arc. The menu checkmarks track the active window for Stay On Top and the app for Appearance.

Edit follows the 1.178.2 MainMenu file down to the ordering, separator locations, font traits, key equivalents and first-responder actions. On Mac, native editors and [Chromium's view](https://github.com/chromium/chromium/blob/156.0.8078.159/content/app_shim_remote_cocoa/render_widget_host_view_cocoa.mm) decide which spelling, substitution, transformation, speech and formatting commands are available. Some Cocoa actions are disabled in web forms. Check Spelling While Typing follows the browser's **More Settings → Languages** preference. The browser does not read selected text for case changes.

Release Notes opens this project's commit history. Contact the Team opens the project's issues page. No report is filed automatically. The Help Center links to The Browser Company’s documentation for the original browser. Reveal Arc Data opens this app's data folder and Copy Arc Info copies only version and platform details.

## Mac scripting

The public class, property and command identifiers come from the reference bundle's `Arc.sdef`. The [AppleScript observations](https://github.com/VictorKildahl/cra/issues/428) describe how the open Space affects a window's tab list. `src/mac/ArcRebuilt.sdef` declares the supported subset for this app. Native handlers parse allowlisted Apple Events into a browser object model and defer the reply while the browser acts. The sender cannot request an arbitrary Cocoa property. Scripts may navigate to web URLs only. The privacy restrictions on Incognito, active-page JavaScript and consent duration are project choices.

## Find

[The November 22 screenshot](https://github.com/VictorKildahl/cra/issues/689) shows a 300 × 32 pt bar inset 10 pt from the top right, a 5 pt radius, and an empty field with a search symbol and close control. At 2× the magnifier occupies 26 × 26 px, the close mark spans 20 px and the empty insertion mark measures 4 × 32 px. The colored fill is sampled in sRGB. Typed text and selection use Chromium’s native caret. The result count layout is an estimate. The [August 28, 2025 release notes](https://resources.arc.net/hc/en-us/articles/20498293324823-Arc-for-macOS-2024-2026-Release-Notes) confirm the removal of Ask On Page. In Electron's [Find API](https://www.electronjs.org/docs/latest/api/web-contents#contentsfindinpagetext-options), `findNext` is true for a new search. Enter, ⇧Enter and ⌘G continue the same search. The last term stays in the window, separated by Profile. Closing the window or clearing the Profile's history forgets it. The Find and Replace item in Arc’s menu is disabled on normal web pages.

While the first composited frame is pending, the focused field appears over the original native view. After the first frame paints, only a shallow strip at the top and any other overlapping controls cover the page. A regression test holds back the first frame and checks both text entry and rendered pixels.

[Find while navigating](https://github.com/VictorKildahl/cra/issues/2149) distinguishes reloading a document from following a link. At a full main-frame commit to the same URL, the field keeps its query and starts a fresh search when the replacement DOM is ready. A committed new address dismisses the field. A fragment jump or a navigation canceled by the old page leaves it alone.

## Link previews

[The 2× captures and recording](https://github.com/VictorKildahl/cra/issues/689) show a 204 × 24 pt capsule for `adblock-tester.com/ad-blockers`, 10 pt from the left and bottom edges. Sampling a plain strip of the capsule against the orange panel over the recorded frame timestamps gives about a quarter second for the full opacity transition in each direction. Modifier changes update the text immediately. Once the pointer leaves, the fitted address and instructions fade as a unit. [Space colors and combined modifiers](https://github.com/VictorKildahl/cra/issues/1771) informed the fill and wording. A separate [Mac comparison](https://github.com/VictorKildahl/cra/pull/1837) shows a preview at the lower left of each hovered surface, including a Peek, Little Arc or inactive split. That comparison used 1.178. The first reference disk image here was 1.177.

The [Arc 1.178 click measurements](https://github.com/VictorKildahl/cra/blob/main/docs/arc-reverse-engineering.md#little-arc-copy-url-and-shift-click-arc-1171-3-nov-2026-x-dm-offline-arc) supersede the earlier behavior in 1.171. Inside Little Arc, ⇧ and ⌥⇧ open a regular window. ⌘, ⌥ and middle-click navigate in place. With the Little Arc modifier enabled, ⌥⌘ opens another Little Arc.

The URL comes from Chromium. [Electron’s mouse event conversion](https://github.com/electron/electron/blob/v45.8.2/shell/common/gin_converters/blink_converter.cc) omits modifier flags on the way out. A mouse move therefore leaves the keyboard state alone. The isolated preload also reports changes from trusted pointer moves in the visible main document, so a held modifier can take effect as the pointer enters. Script-dispatched events are ignored.

When an embedded frame disappears without clearing it, the browser discards the preview. Chromium does not always identify which frame the pointer is over. In that case an unrelated frame unloading can also clear the preview.

## Permission requests

The [Little Arc permission measurements](https://github.com/VictorKildahl/cra/blob/main/docs/arc-reverse-engineering.md) and [issue about local network access](https://github.com/VictorKildahl/cra/issues/371) show a small, nonmodal card. With two lines of text it measures 232 × 126 pt, 12 pt inside the upper left corner of the page, with a 24 pt badge and two 96 × 32 pt buttons. The same colors and placement are used in regular windows, Peek and splits. Long origins can wrap, and narrow panes adapt the width.

The question uses the actual requesting host and port to help identify the website even when its page title is misleading. The temporary refusal and extra options under the information badge are implementation choices.

### Links that open other apps

The [mail-link test in Arc 1.175.0](https://github.com/VictorKildahl/cra/blob/main/docs/arc-reverse-engineering.md#tabs-a-page-opens-a-cancelled-quit-mail-links-arc-11750-offline-3-dec-2026-1106-1090-1103) showed the requesting host and the Mac’s default app, with Open, Always open and Cancel. It passed the link to macOS even with a web handler in the profile. The button labels here use that observation. The badge and 232 pt card are estimates based on the other permission prompts. The site name includes any nonstandard port.

[Spotify](https://github.com/VictorKildahl/cra/issues/207) and [Apple Music](https://github.com/VictorKildahl/cra/issues/1228) are examples of desktop app links that can use a new window or a temporary frame. Browser tests use local links and a stand-in for the operating system’s application lookup and launch. They do not contact a music service, place a call or send mail.

### Hardware requests

The 1.178.2 Mac bundle declares `NSBluetoothAlwaysUsageDescription` for websites. The chooser follows [Electron’s device selection events](https://www.electronjs.org/docs/latest/tutorial/devices) and [session permissions](https://www.electronjs.org/docs/latest/api/session). It uses the permission card’s position, color and controls. Its 328 pt width and list layout are estimates. I could not verify the chooser against a signed-in copy of Arc.

Browser tests inject synthetic hotplug, scan, selection and cancellation events into the app. They never request physical devices. They do not validate radio discovery, platform pairing, device drivers or transfers on hardware. Chromium’s protected USB interface classes stay in place.

## Recording indicators

The [Arc call observations](https://github.com/VictorKildahl/cra/blob/main/docs/arc-parity.md) place a 7 pt red dot at the usual favicon position and move the favicon 14 pt. Each half of the pulse lasts 750 ms. A split shows it on the individual pane. A Favorite uses the tile corner and a Peek uses its owner. The amount of white in the pulse and those two placements are estimates.

The indicator follows successful camera and microphone requests from the page and loaded same-origin frames, including muted tracks and live clones. Stopping every tracked input, closing its frame or navigating away clears the dot. An embedded call keeps the tab awake. Only the main page’s own call can use the Mini Player’s site controls or automatic call window. Captures started before a frame loads, cross-origin frames, extensions and OS captures can escape these observations. Check the system privacy indicators as well.

## Unsaved changes

A web navigation can deliver Electron's [will-prevent-unload](https://www.electronjs.org/docs/latest/api/web-contents#event-will-prevent-unload). Chromium makes the check and the browser asks whether to override a veto. Deleting a webview from an Electron window can destroy its contents without that event. Before committing a close, Archive, Profile change, tab transfer or quit, the app dispatches a cancelable `beforeunload` event in the activated page and its accessible, activated frames. The check visits up to 64 documents and stops at the first veto. The browser identifies the top-level site and ignores text supplied by the page. Cancel preserves the whole selection. After 1.6 seconds of silence, the prompt identifies an unresponsive page.

A clean answer expires if a document moves, navigates, closes or receives another edit while the other answers arrive. The same check includes a previously untouched page that becomes interactive before a window closes. Trusted edits send a signal without the field name or contents. The [browser tests](../tests/e2e/unload.spec.ts) insert text between the real page answer and delivery to the close operation. They check a single document and a second tab in a closing window, then retry with a fresh decision.

This extra check is synthetic. Sites that accept only trusted events, inaccessible frames, pages without user activation and applications with custom saving behavior can differ. Automatic cleanup also checks for trusted edits in forms, shadow DOM and same-origin frames. Keyboard input that could edit a cross-origin or opaque child conservatively protects its tab. This can keep a tab awake after a shortcut or miss an edit made entirely with a pointer in an inaccessible frame. Switching a shared tab with an edited field prompts for a veto if the transfer could reload it. Moving an intact document preserves the edit without sending a synthetic unload event. Normal focus changes without an edit never trigger this extra check.

### Pinned extensions

[The 4 November measurements](https://github.com/VictorKildahl/cra/blob/main/docs/arc-reverse-engineering.md#pinned-extensions-with-the-toolbar-hidden-and-in-a-narrow-toolbar-arc-1171-4-nov-2026-x-report-offline-arc) put 30 pt controls on a 28 pt pitch. The right edge is 4 pt inside the field. A reserve of 120 pt separates the observed inline and grid arrangements. That threshold is inferred from cases 7 pt apart. The grid balances rows with a minimum tile width of 28 pt. With the toolbar visible, the centred address takes priority and the earliest pins disappear first. Toolbar capacity uses the measured widths of local controls, so the exact breakpoints can vary with the host name and available actions.

[Extension icons and popups](https://github.com/VictorKildahl/cra/blob/main/docs/arc-reverse-engineering.md#extension-action-icons-badges-and-tooltips-arc-1171-2-nov-2026-issue-106-offline-arc--probe) use action artwork ahead of the top-level icon. One, two and four digit badges occupy 7, 8 and 14 pt. The half-point clearance shows the underlying button. The [keyboard measurement](https://github.com/VictorKildahl/cra/issues/1703) and [December recordings with and without Peek](https://github.com/VictorKildahl/cra/issues/2130) put the window 40 pt right and 10 pt below the browser’s upper-left corner. At 40.6 s the pointer is on the pinned icon. At 41 s the window starts at (40, 10). The next launch returns there after dragging. The first mouse-down in the opener dismisses the popup and leaves the underlying tab or Peek alone. The browser uses a titled window with bounded content sizing for buttons, keyboard commands and calls made through `chrome.action.openPopup`. Tests use a fixed size in quirks mode, an action that grows after a click and a launch by the extension's options page.

## Confirmation sheets

The Mac [Quit capture in Light mode](https://github.com/VictorKildahl/cra/issues/990), [extension install capture in Dark mode](https://github.com/VictorKildahl/cra/issues/998) and [measurements of the other confirmations](https://github.com/VictorKildahl/cra/blob/main/docs/arc-reverse-engineering.md#confirmation-dialogs-arc-11721-7-nov-2026-pr-224-offline-arc-on-a-fake-home-2x-window-captures) give a 450 pt card, 37 pt buttons and a 1.5 pt lip. The Quit card is 248 pt tall. The extension card without permissions is 243 pt. Rename Space is 221 pt tall, with a 375 × 36.5 pt field. Text wraps and the surface scrolls for long names or requests.

These are modal dialogs in the browser's top layer. The title bar and system animation can differ from a native AppKit sheet. The light secondary colors for text and destructive actions, the drop timing and the long permission list are estimates. The list uses the requested API names and site patterns so it can cover a manifest without silently dropping entries. Adding is gated for half a second after the UI acknowledges the request.

The tests use an isolated Profile, a local document at the store URL and the store library's own preload. They check the disabled interval, the Escape response, 50 distinct entries including a site declared only in a content script, and cancellation on navigation. A separate set of fixtures runs local extension code, including a sandboxed Manifest V3 worker. These tests do not download third-party code from the live store.

### Easel editor

The [Easel measurements](https://github.com/VictorKildahl/cra/blob/main/docs/arc-parity.md#easels-measured-arc-11721-offline-copy-7-nov-2026) describe the order and placement of the drawing tools, the title selection, the shape menu and the size of the link card. The [resize observations](https://github.com/VictorKildahl/cra/issues/680) cover text wrapping and edge hit areas. The export viewer in the reference DMG also documents normalized geometry, named palettes, arrow proportions and text sizes. The editor uses a 1000-unit board scaled to the pane. Its toolbar and control sizes stay in screen points as the board zooms. Tests check the title, resize, palette, layering, arrows and the system clipboard in the running app.

In the [Arc 1.178.2 pointer check](https://github.com/crabrowser/cra/issues/2247) the hand appears over a text box or picture. An unselected text box shows a rounded outline around its writing. Arc Rebuilt measures the same lines it draws, including their padding, up to the last line with content. Selecting the item restores handles on the whole field. Dragging its left edge moves it before selection and resizes it afterward. The title’s hover outline stays centered as its text changes.

The type choices use system fonts, Inter, EB Garamond and Space Mono. Text wrapping and baseline placement can vary with font metrics. The [later toolbar observations](https://github.com/VictorKildahl/cra/blob/main/docs/arc-parity.md#easel-toolbar-measured-arc-11731-17-nov-2026) specify a divider and Duplicate after Freehand. The bar is 313 × 44 with Duplicate and 272 × 44 without. Hover and selection reveal the tool letters. The image context menu retains access to captures, Sticky Note, Link and Pan. Cloud collaboration and presence are unavailable. Share offers an image or a local web page.

The importer follows the layout in `ARC_EaselUI.bundle`'s export README and viewer and [Arc's export instructions](https://resources.arc.net/hc/en-us/articles/25583851606039-How-Do-I-Export-My-Data-from-Arc). The tests use synthetic archives with the viewer's normalized frames, z-order and object fields. They verify edit, export, independent re-import and restart, and reject path traversal and linked files. Files created by every version of Arc have not been tested. A formatted object retains UTF-16 ranges for headings, lists, bold, italics, underline, strikethrough and web links. The canvas uses measured hit areas for inline links. Exported web pages use selectable text and ordinary anchors. Tests cover emoji, overlapping ranges, word selection, replacing a word, undo, a new paragraph and reimporting the exported archive. Browser objects retain their web address. Video objects keep the source page distinct from the video address and optional playback dimensions. A selected preview uses a separate Chromium view. Arc’s export viewer uses an iframe. The size of the interactive surface, controls and click-to-load behavior here are independent choices. The importer counts discarded styles, unsupported players and missing files.

### Live Capture

The offscreen browser uses the CSS viewport and crop from the original guest. Tests place a 300 × 230 rectangle 400 px down a scrolling local page, then change the source and sample the pixels at the same point before and after a click, a reload and **Show Screenshot**. The server also checks the absence of Profile cookies. The saved image remains the fallback. This is a periodically refreshed view for clicks and links. Text entry, media playback and persistent live sessions are outside the current implementation.

### Developer Mode artwork

The [2× Developer Mode strip](https://github.com/VictorKildahl/cra/issues/88) measures 112 physical pixels from Copy Link to Capture Window and another 56 to Capture. The Console, Network and Inspect icons land 257, 313 and 369 physical pixels from Copy Link. The last divider brings the next center to 458. The 28 pt hit areas contain independent vector drawings, including the small flower on a checkerboard for Portrait. The striped background uses the Space’s dark focus swatch over black, which also preserves achromatic Spaces. Exact symbol contours and out-of-gamut colors remain approximate.

[The Developer Mode measurements](https://github.com/VictorKildahl/cra/blob/main/docs/arc-reverse-engineering.md) and Arc’s StorableDeveloperModeState.json distinguish enabled hosts and disabled default hosts. The host subtitle includes a nonstandard port. The setting is independent of port and scheme. Localhost, .localhost names and 127.0.0.1 default on. The IPv6 loopback address was off in the observed build. Existing Arc Rebuilt settings still resolve an exact origin first until the next switch for its hostname. A desktop test uses two HTTP servers and checks that the toolbar choice persists through a restart while a permission stays with just the first origin.

In [the Developer Mode drag recording](https://github.com/VictorKildahl/cra/issues/942), the original and the lifted row both have a dashed outline. At 5.68 s the top edge of each has 17 yellow marks at a 13.3 pt pitch starting about 12 pt in. Both copies use the same two lines of type. The drop into the page changes to a large preview without that rim.

### Essential Keyboard Shortcuts

[Arc’s September 28, 2023 update](https://resources.arc.net/hc/en-us/articles/20498377604887-Arc-for-macOS-2023-Release-Notes) added the Help menu entry. The five descriptions are in the disk image’s KeyboardShortcutsEducationFeature. The [475 × 462 pt measurement from Arc 1.172.1](https://github.com/VictorKildahl/cra/blob/main/Sources/Cra/UI/Windows/EssentialShortcutsWindow.swift) gives a dark floating window, a title inset 30 pt from the left and five rows at a 73 pt pitch. This app renders the guide in its own window. View All closes it and opens the Shortcuts pane. The five key combinations follow your saved bindings. The guide receives no page or tab data.

### Shortcut tooltips

The [recording of Capture and Copy URL](https://github.com/VictorKildahl/cra/issues/2154) shows individual keys reacting as they are held and released. The cap keeps its 19 pt frame while the glyph moves down 1 pt and its 2 pt lower edge flattens in about 80 ms. In the 1× clip the camera is centered at (178, 104) in the crop. Both the initial 44 pt bubble and the 28 pt bubble reached from the next button start at x 196, centered at y 128.5. The dark popover uses grey caps on a #262626 background. The Sidebar uses lighter, Space-colored keys. The two layouts use separate anchors. The initial width limit and the 140 ms hold before fading a completed command are inferred from the clip.

The four measured stops over the address and Site Control Center put first appearance about 600 ms after the pointer settles. Moving directly to a neighbor switches immediately. Sidebar rows keep the [longer 1.6 s delay](https://github.com/VictorKildahl/cra/blob/main/docs/arc-reverse-engineering.md). A shortcut suppresses its own hint until the pointer leaves. Both shell and page focus are covered in `tests/e2e/tooltip.spec.ts`. The page only reports modifier changes and browser commands for this interaction.

The two URL actions in [the sidebar recording](https://github.com/VictorKildahl/cra/issues/2206) have centers at (208, 64) and (236, 64) for a 263 pt sidebar. The controls are 30 pt square, 28 pt apart. Their 28 pt hover fills compress to 26 pt on press. Separate outlines for the two links and the slider controls are drawn as single opacity groups. The sidebar test checks the distribution of light in the rendered icons and the placement of each hint.

Earlier [row tooltip measurements](https://github.com/VictorKildahl/cra/blob/main/docs/arc-reverse-engineering.md) put single-line hints 13 pt right and 14 pt down from the pointer. [The later recording](#0890--tab-title-tooltips) places a wrapped tab title closer to the pointer. The close button uses a fixed point near its lower right corner. The 150 ms allowance for crossing the 5 pt gap between them is inferred. Leaving the row, clicking or pressing Escape ends the handoff.

### Capture

The [Capture observations](https://github.com/VictorKildahl/cra/blob/main/docs/arc-reverse-engineering.md#capture-arc-1171-4-nov-2026-x-request-swift-metadata--strings--offline-arc-at-2x-120-fps-recordings) describe a 75% Rec. 601 background, a 4 pt ring and 2 pt of clearance for an element. The transition samples a damped spring at 8 ms intervals. The [menu measurements](https://github.com/VictorKildahl/cra/blob/main/docs/arc-parity.md#capture-menu-measured-arc-11731-17-nov-2026) give the 273 pt width, 30 pt search field and 40 pt row pitch. Search filtering and the up/down selection model are inferred. The Mac Messages row opens a system composer or the available Share services. Other platforms omit that row.

The [December 2026 Capture recording](https://github.com/VictorKildahl/cra/issues/2154) shows an 851 pt crop in a 912 pt page. When neither side fits, the 273 pt menu starts 10 pt inside the page. The leading circle fills and the label changes to “Saved to Library” until another click removes the item. In frames 2892 and 3114 the seven glyphs occupy between 11 and 17 pt. The Mac version uses the system circle, checkmark, clipboard, save, speech bubble, pencil, retake and plus drawings. Existing Easels keep the Easel icon. Arc’s preferences name `saveCaptureToLibrary`. The user in this clip clears the check before leaving, so the recording doesn’t establish automatic saving on later captures. Saving stays explicit. We keep the original action phrase searchable in both states. The shortcut caps in the Capture hint sink for 100 ms and rise over 110 ms. Copy keeps the menu open and “Copied Image” appears at the top right for about 4.9 s. Save and Messages also leave the crop in place. We apply the same rule to keyboard shortcuts. Clicking the dimmed page dismisses Capture. Tests replace the clipboard after Copy and compare the PNG saved through the menu with the prior edited image.

The [Edit behavior](https://github.com/VictorKildahl/cra/issues/851) uses a 272 × 44 pt version of the Easel toolbar. The editor centers the original bitmap at one point per pixel and scales down large captures to fit. The four 1× frames at 18.723, 18.782, 18.871 and 18.960 s in the [editor clip](https://github.com/user-attachments/assets/a3465379-7895-4004-a85d-77e1271e736e) put the left edge at x 287, 240, 175 and 167. Travel and dimming follow one 220 ms curve. At 100 ms the image has moved about 84% of the way. We estimate the overlay by comparing two stationary gray patches on the page and sidebar. The page falls from 157 to 43 and the sidebar from 50 to 17. Dismissal follows a separate 255 ms return from the same clip. The small-image recording still places the tools 12 pt inside an 87 pt image. Below 68 pt we place them outside to avoid covering the image. Dismissal exports at the original pixel dimensions. We also keep the unflattened objects and undo stack only while the same Capture is open so that Edit can resume. The test suite samples a saved stroke and compares a copied image to the edited capture. The cursor art, typography and exact toolbar tint remain approximations.

At 48–64 s in the same clip the initial “Start typing to enter text” prompt is selected. Its 287 × 34 pt frame has blue corner handles and a 36 × 80 pt size and typeface control. In frame 1134 the black band spans about 283 pt, including 7 pt at each end. We adjust tracking from the width of the same sample phrase in the local font so it fits on one line on Mac and Linux. The black background follows the width of each line and curves inward where a shorter line meets a longer one. The pointer traces this stepped outline and the paths of strokes, including both arrowhead wings. While drawing, the blue guide appears before the shape fills on release. Both guides and outlines belong only to the editor. An export test compares the pixels through a hovered line with that line before hover. Each click of Aa advances to the next face. We estimate font sizes from the frame heights and use the system face with Inter Tight, EB Garamond and Inter as substitutes. Dragging sets the wrap width. Shift–Return starts a new line.

The frame at 98 s shows Bring to Front, Send to Back, Delete, Cut, Copy, Paste and Duplicate. We let macOS supply any system additions to the menu. Text copies as plain text. A shape copies as a transparent PNG that includes arrowheads beyond the handles. At 93 s the six upper swatches sit half a column to the left of the five lower swatches. We use a 182 × 71 pt panel and a separate pointer. The seven toolbar symbols are independently drawn vectors. A random clipboard marker lets that same Capture reuse the original object after Paste. Dismissing the entire Capture drops this association. Outside images are imported as pixels.

The [Portrait measurements](https://github.com/VictorKildahl/cra/issues/1295) describe 260 × 220 pt of content inside a 286 × 246 pt native window. The preview keeps the desktop page layout. The output frames a 4320 px page with 384 px margins, a 17 px glass ring and a 2 px rim. An aspect-filled Mac desktop picture or a gradient fills the remaining area. The gradient's saturation, the interpolated slider colors and the independently typeset watermark are approximations. Tall images are reduced to keep the canvas within 32 megapixels and 16,000 px on its longest edge. A dedicated worker composites the image and encodes a single PNG. On macOS the app sends that PNG directly to the pasteboard. Save uses the same encoded picture for the lifetime of the notification.

### Swiping beyond the last Space

[Measurements of the edge gesture](https://github.com/VictorKildahl/cra/blob/main/docs/arc-parity.md#new-space-past-the-last-space-arc-11731-18-nov-2026) give 15 points of travel for the disc to appear and 22.5 for the ring to fill. It has to stay full over 100 ms before release. The 82 pt wide gradient is estimated. Unit tests compare the 0.4 s, damping 0.8 spring at 60 and 120 Hz. A browser test injects gesture boundaries and checks that a quick flick, reversal or momentum never opens a draft.

The [1.177 measurements](https://github.com/VictorKildahl/cra/blob/main/docs/arc-reverse-engineering.md#pulling-past-the-last-space-arc-1177-19-dec-2026) put the disc 27 pt into the sidebar on the first 15 pt pull. The column, disc and ring return together on the edge spring after a partial pull. A complete pull hands the actual offset to the draft and slides the full disc away in 100 ms. The draft shares the pager's response. The exact spring for the rebounding column and the rule for blue versus black disc fill remain estimates. A [trackpad report](https://github.com/VictorKildahl/cra/issues/2052) describes a tap at the full ring and quiet paging between existing Spaces. The app sends a generic feedback pattern for the threshold crossings only during a live gesture, independently of the tab reordering preference.

The [December 20 video and still](https://github.com/VictorKildahl/cra/issues/2206) show the ring closing inward around a stationary plus. Across nine activations at 1×, its outside radius rises from about 15 to 17.2 pt near 108 ms, then settles by 190 ms. In the example beginning near 3.96 s, the inner radius drops from 12.3 pt to 8.4, 4.4 and about 3.1 pt. On reversal the white plus reappears as the opening widens. Separate fits to the visible radii suggest a 245 ms critically damped response to fill and a 320 ms response with damping 0.81 to empty. These are approximations from compressed footage. The fixture captures the initial pull, peak, hold and reversal at the original window size. A second gesture can take over during the return. The current column offset sets the starting distance for the new gesture.

On macOS a local AppKit scroll monitor reports gesture boundaries for the active app window. The DOM supplies the distances. With a mouse or on systems without phase information the browser estimates release after 82 ms of inactivity and counts only the interval between actual samples for a hold. Physical trackpad tuning and haptics still need comparison on hardware.

### Creating a Space

[Frame measurements from Arc 1.173.1](https://github.com/VictorKildahl/cra/blob/main/docs/arc-parity.md#create-a-space-measured-arc-11731-18-nov-2026) place the name field 231 pt from the top and the bottom of **Create Space** 94 pt from the bottom. The rows lose their glyphs at 227 pt. The Profile control stacks at 190 pt. The outgoing list and incoming form share one animated offset. The old web page stays mounted at its original width, including with a floating sidebar.

The [2× recording of 1.177](https://github.com/VictorKildahl/cra/blob/main/docs/arc-reverse-engineering.md#creating-a-space-arc-1177-19-dec-2026) puts the card edge-on at 530 ms and the new Space in place at 2370 ms. The card turns around its horizontal axis with a 150 pt perspective. The angle and distance use the same critically damped 0.8 s spring one frame after the 300 ms hold. The selected icon appears through the laptop before the turn. In an 820 pt window the 64 × 80 pt card comes to rest with its center at y 420.5. A pale glow peaks around 1300 ms. The card fades with it over 1700–2100 ms. The tests stop the animations to inspect both faces, the fold and the fade. They also check the two sides of the 2370 ms boundary.

At 298 pt wide, pressing the enabled button reduces it from 270 to about 265 pt. Releasing outside leaves the form open. The card illustrations use system emoji. Their arrangement, the glow, paper thickness, projection and icon crossfade are approximations. Escape and Return cancel and submit. Both the timing of those keys and the blank draft on reopening are implementation choices.

### Boosts and Zap

Arc 1.178.2 includes the `boostsV2MonacoEnabled` preference. The [Arc 1.177 Code panel](https://github.com/crabrowser/cra/issues/2318) shows the light CSS editor and suggestions. Scaling that capture to the measured 480 pt panel puts the centered segmented control at about 100 × 24 pt, code at x = 68 and the 12-row list at x = 34. Its rows are 21 pt high. The light editor samples #fcfcfc, with #f3f3f3 list rows and a #0060c0 selection. The dark treatment is an estimate.

Code loads [Monaco](https://github.com/microsoft/monaco-editor) and local workers on demand. The stylesheet service handles CSS property and value suggestions, diagnostics and color edits. The JS tab has syntax highlighting and bracket completion. No JavaScript is evaluated to generate suggestions. A live CSS edit uses the existing Boost preview path. Saving a changed script requires a separate decision for the current origin. A plain text editor remains available if the module fails to load.

The switch follows [Arc’s cached Boost record layout](https://github.com/crabrowser/cra/issues/1858) and the [observed color and text zoom fields](https://github.com/SergeSerb2/open/blob/main/docs/re/boosts-store.md). The reader uses LevelDB’s [log](https://github.com/google/leveldb/blob/main/doc/log_format.md) and [table](https://github.com/google/leveldb/blob/main/doc/table_format.md) formats, Firebase’s [ordered document keys](https://github.com/firebase/firebase-ios-sdk/blob/main/Firestore/core/src/local/leveldb_key.cc) and [local document wrapper](https://github.com/firebase/firebase-ios-sdk/blob/main/Firestore/Protos/protos/firestore/local/maybe_document.proto). It follows the active manifest and resolves deletion markers before interpreting a design. The reader accepts up to 128 MiB of source files, 192 MiB of decompressed table blocks and 24 MiB of matching current records. It skips a damaged cache and keeps the rest of the switch available.

The synthetic switch test covers a compressed table and a fragmented write batch, an edited design, two kinds of deletion, unrelated collections, a mismatched document, link rejection and a damaged checksum. A separate local comparison wrote 3,200 invented entries to a real LevelDB with compression on and off, deleted 150, changed 150 and added a large value. Both reads matched all 3,051 remaining entries. The browser test assigns the designs to a non-default Profile and checks the disabled-to-active transition on an actual page after restart. A populated personal Arc cache has not been used.

The [Site Control recording](https://github.com/VictorKildahl/cra/issues/1769) shows three glints around the filled sliders icon. Sampling at 60 frames per second gives four bursts of about a second each, separated by about 4.06 seconds from start to start. They appear in the top left, bottom right and top right, staggered by roughly 170 ms. The filled icon follows the same Profile, host and enable switch as the page. Reduced motion preserves this state without flashing.

[Arc 1.172.2 measurements](https://github.com/VictorKildahl/cra/blob/main/docs/arc-parity.md#zap-measured-arc-11722-victors-arc-on-examplecom-12-nov-2026) give the 58 pt shelf, 38 pt restore cells and 4 pt yellow outline offset. The [follow-up to issue 478](https://github.com/VictorKildahl/cra/issues/478) and [slider observations](https://github.com/VictorKildahl/cra/blob/main/Packages/CraCore/Sources/CraCore/BoostZap.swift) show how hovering across the orange action highlights progressively larger groups. The live browser test uses a 415 pt link, expects the popover to be 426 pt wide and verifies that choosing or cancelling a group sends no clicks to the page.

The browser draws the menu and highlights above the guest. The isolated preload maps the pointer to the page, ranks CSS selectors by count and returns bounds in viewport fractions. The Zap shelf changes the visible height by 58 pt. Pointer coordinates use the unchanged width as a zoom reference so a click on the shelf's first frame can still reach the right element. A late viewport resize remeasures an active selection. Scrolling dismisses it. The selector ranking is independent. It limits groups to 100 matches and treats an iframe as one element. The shelf scrolls on overflow. Undo and Restore take effect without a reload. Small windows shorten the editor to keep Done available. The control shapes, wrapping on small panes and light shelf colors are estimates.

An [iframe click report](https://github.com/VictorKildahl/cra/issues/2050) prompted a test with a second local origin. While Zap or the CSS selector picker owns the pointer, the main process suppresses clicks even if the compositor routes them to the web surface. The inspector can still forward scrolling. The test verifies the link receives its first click after inspection ends. To blend the highlight, the browser temporarily composites the inspected tab in the same layer as the yellow veil. On a dark link, RGB (36, 36, 36) becomes (35, 29, 10), as measured in Arc. The frame and link tests sample the displayed result.

[Measurements on Wikipedia and a 40-color chart](https://github.com/VictorKildahl/cra/blob/main/docs/arc-reverse-engineering.md#boost-colours-leave-images-alone-incognito-follows-the-spaces-profile-arc-1174-20-nov-2026) show that Arc changes the painted colors while leaving photographs alone. The 56 pt radius gives the strength. The primary saturation is half that strength raised to 1.2. The highlight and shadow handles control the two ends of the lightness ramp. The offsets, saturation and lightness in `shared/boost.ts` follow the published fit in sRGB. The Advanced controls are approximations.

Arc applies the tint inside its rendering engine. Here each accessible document in the guest’s isolated world gets a stylesheet that groups the original computed paints, including gradients, shadows, borders, generated content and open shadow trees. The painter follows changes in up to 64 documents. An embedded page keeps its transparent canvas. Replacing it retires its old stylesheet, listeners and observers. Reset leaves the site’s own stylesheets in place. Chromium converts each distinct wide-gamut swatch to sRGB. Moving the wheel changes that stylesheet without rewriting the page. An intersection observer follows long pages and nested scrolling containers. A transition uses the destination of its keyframes so that repeated hover events don't apply the tint twice. Reset removes the sheet and restores the previous colors. Tests cover equivalent sRGB, Display P3, Lab and OKLCH swatches, a 16,600-card feed, CSS edits during a Boost, animation, focus, and the default dark and light surfaces. Very fast animations, closed web components, inaccessible or deeply nested frames, mixed image and gradient layers, and rules with stronger priority can differ. Color changes to page content can be visible to the site's own style and mutation observers.

The field is named `textZoom` in the saved design. In [item 26 of the December recordings](https://github.com/crabrowser/cra/issues/2320), a 962 CSS pixel viewport becomes 641 pixels at 150% and Zoom In reaches 175%. The editor therefore uses Chromium site zoom. The five values also match [the saved record measurements](https://github.com/SergeSerb2/open/blob/main/docs/re/boosts-store.md). The layout, images, text and generated labels scale together. At 100% the design leaves a separately chosen site zoom alone.

The editor's neutral color field uses a 4 × 4 pt dot pattern. Averaging 112 cells away from the handles in the reference gives a contrast-weighted center of (1.72, 1.67) pt relative to the panel grid. The browser test checks both coordinates and total contrast, plus the centers of the Zap and Code marks at x 145.8 and 144.2. With type sampling enabled, the same test measures the 366 × 1176 px surface. Sharpness at 1× is an estimate because the source image is 280 px wide.

The untinted field also picks up the tone of the ring around it. With an 8 × 8 pt sampling area, the two positions at (38, 118) and (78, 118) measure 249.87 and 244.25 in the reference. The five-point check in `boosts.spec.ts` covers both of those positions and the other quadrants. A 5% wash with a 2 pt blur brought the mean absolute difference of 163 cell averages below 0.4 levels out of 255 at both backing scales on the local Chromium test desktop. The tinted color wheel keeps its separate 6% wash.

The twenty editor samples follow the font names in the 1.178.2 application. The system face comes first, then Helvetica Neue, Avenir and Futura. The last row contains Snell Roundhand, Papyrus, Apple Chancery, Luminari and Wingdings. The editor and site use the same preference order with fallbacks for missing faces. No Mac fonts ship in this project. The font test starts on a page set in Georgia, selects PT Mono, restores Georgia and then confirms Avenir survives disabling, enabling and restarting. It checks both an icon element and Material Symbols with independent site fonts. On Mac the controls use eight system symbol masks fitted to the reference ink bounds.

The [editor captures](https://github.com/VictorKildahl/cra/blob/main/docs/arc-parity.md#boosts-measured-arc-11721-victors-arc-7-nov-2026), [motion observations](https://github.com/VictorKildahl/cra/blob/main/Packages/CraCore/Sources/CraCore/Boost.swift) and [hover report](https://github.com/VictorKildahl/cra/issues/1045) inform the two color handles, frame and panel. The browser tests measure the editor at the start and midpoint of its 280 ms opening, then during the 350 ms expansion to Code and 130 ms contraction. Its right edge stays fixed. Each drag has one undo step and a recently closed editor forgets its position.

In [the Arc 1.178.2 slider measurements](https://github.com/crabrowser/cra/issues/1857) the three controls run from 0 to 100. The first adjustment switches on the resting handle 40 pt from center. Unmodified arrow keys use the ten-point increments in the [saved settings observations](https://github.com/SergeSerb2/open/blob/main/docs/re/boosts-store.md). Pointer input keeps finer steps so opening a design with a value between ticks preserves its position. The shadow handle wraps its angle at a half turn for both keyboard and pointer input. Original Saturation mixes the wheel with the paint’s own saturation. Contrast controls the amount of lightness compression and Brightness shifts lightness by up to 20 percentage points. Storage and shared links retain their earlier 0–200 scale for compatibility. The browser test checks the actual foreground and background colors on a live page, including undo.

## Page color and first paint

The [toolbar measurements with a ten percent stripe](https://github.com/VictorKildahl/cra/issues/629) and [frame-by-frame color changes](https://github.com/VictorKildahl/cra/issues/84) distinguish the visible page from its theme-color tag. This build averages a 2 × 12 pt sample just inside the upper right corner after the document finishes. The size approximates the observed mix over thin stripes. A 155 ms fade, a one-pixel separator and centers at 21, 58 and 95 pt match the measurements. Peek and the Zap shelf use the same sample. A page that finishes while hidden is sampled when it comes forward.

Before the first sample the [toolbar follows the page canvas](https://github.com/crabrowser/cra/issues/1024). The initial page surface follows View → Appearance until a paint notification, then the document's own color scheme. [The recordings before first paint](https://github.com/VictorKildahl/cra/issues/46) also show a restored tab keeping its old toolbar color while the page loads again. The browser tests hold a stylesheet and an image separately, measure the composed pixels, navigate, scroll, switch tabs and relaunch.

For [a light-to-dark link in the same tab](https://github.com/VictorKildahl/cra/issues/2070), a stalled stylesheet exposed the outgoing document at 3.9 s and a white Chromium surface at 5.4 s in a Linux test. The browser gives a committed replacement 100 ms to swap frames, a project choice to avoid blanking fast links. A slower document uses the appearance canvas until its first paint. An earlier page's fallback, a same-document link and a request canceled before commit cannot cover a newer page. This doesn't alter the page's own styles or stop it from deliberately painting white.

## Page menus

The [Mac accessibility menus](https://github.com/VictorKildahl/cra/blob/main/docs/arc-reverse-engineering.md#page-context-menus-arc-1172-6-nov-2026-victors-arc-little-arc-at-2x-ax-menu-dumps) list the link, text, image, video and editable groups in order. [A second capture](https://github.com/VictorKildahl/cra/issues/276) puts Open Link in Split View between New Window and Little Arc. New Tab opens in the background. The app uses Chromium's link text for Copy, Search and Copy link to highlight when a secondary click leaves the selection empty. A linked image keeps the image actions.

The [frame menu tests](../tests/e2e/frameMenu.spec.ts) use two local origins. Chromium identifies the frame at menu time. The browser maps the pointer down through each frame’s content rectangle, accounting for borders, zoom, open shadow roots and CSS scale. A click can change the embedded field’s writing direction or show a video’s controls. If the frame navigates with the menu open, the old command expires. Capture Image measures a 154 × 42 pt image inside two frames, checks the center pixel and repeats with 110% page zoom and 125% CSS scale. Arbitrary rotations, perspective and elements that move while the menu is open can still give a different result.

[Arc's 2021 notes](https://resources.arc.net/hc/en-us/articles/20498463803799-Arc-for-macOS-2021-Release-Notes) record Option-click for links. When adding a link to a split, the app keeps the axis, inserts immediately after the clicked pane and focuses the new one. The precise insertion rule and hiding that link action in a Peek are choices informed by [this related implementation](https://github.com/VictorKildahl/cra/issues/257). The regular Add Split View command keeps appending at the end. The tests preserve the original documents and a draft through four panes and a rejected fifth link.

## Tabs opened by pages

[These tests in Arc 1.175.0](https://github.com/VictorKildahl/cra/blob/main/docs/arc-reverse-engineering.md#tabs-a-page-opens-a-cancelled-quit-mail-links-arc-11750-offline-3-dec-2026-1106-1090-1103) recorded a blank, selected tab with a live opener and successive children below the parent in opening order. A regular new tab takes over the original Chromium document. A targeted form submits once, a named target can be reused, and Chromium controls access to the opener. A child that closes itself in Split View leaves the other panes open. The form body stays in Chromium.

[A measured popup in Arc 1.176.1](https://github.com/crabrowser/cra/issues/1371) kept its opener and reported a hidden browser toolbar while the card controlled the viewport. In a visible Favorite or pinned tab with Peek enabled, a requested popup size now gives way to the Peek size. The native [popup tests](../tests/e2e/childTabs.spec.ts) verify a reply across two local origins, script close and expansion to a tab with ⌘O. Regular tabs still honor a standalone popup’s requested size. The same presentation for a blank popup filled by the site and a form targeting a new page is an implementation choice. The tests verify a single POST and ensure the request body stays out of the saved workspace.

## Peek placement and gestures

The live background keeps a still frame until video appears. A dropped surface or empty image gets two quick retries, after 16 and 32 ms. A move or committed navigation, including a reload to the same URL, invalidates the pending still. A stalled first frame, ended track or video error triggers up to two reconnections while the overlay remains open. The 1.8 second timeout and retry delays of 80 and 360 ms are local recovery settings.

[The sidebar comparison](https://github.com/VictorKildahl/cra/issues/648) shows one destination at a time. With the address in the sidebar, it follows the Peek. With the toolbar on, the card has its own 32 pt strip. The card keeps the same live web page when expanded, parked behind another tab or joined to a split. If a page warns about unsaved work, cancelling the warning keeps the draft.

[The recordings](https://github.com/VictorKildahl/cra/issues/944) show a 1400 × 1078 pt parent moving 9 pt inward on every edge, including the shadow. The promoted page takes the available width in one frame. Its edges move outward about 9.5 pt at 113 ms and return by 249 ms. The [December 20 recording](https://github.com/VictorKildahl/cra/issues/2201) confirms that motion twice at 60 Hz. Command-click and expanding a Peek both insert the child under its source in Today.

At the minimum sidebar width of 164 pt the selected row spans x = 8…156. A site with no icon has a 14 pt rounded square centered at x = 26. The Peek badge measures 24 pt and sits at x = 138. On a [Favorite](https://github.com/VictorKildahl/cra/issues/381), the badge measures 20 pt, extends 4 pt past the top and right edges, and springs in both directions with a 400 ms response and 0.6 damping. The fill for an ordinary row is estimated. The December example has no dashed outline. The earlier GitHub recordings and [TabHighlightState measurements](https://github.com/VictorKildahl/cra/blob/main/docs/arc-reverse-engineering.md) suggest that the black and yellow outline belongs to the selected Developer Mode page. The precise priority when a Peek and its owner use different settings remains an inference.

The 2× recording places the New Tab plus on the same column as the 18 pt folder, the missing site icon and the Space symbol. [The 1× and 2× measurements](https://github.com/VictorKildahl/cra/blob/main/docs/arc-reverse-engineering.md) identify a 14.5 pt medium plus. A cropped AppKit mask lost about 14% of the measured coverage at 1×. The vector here places the center at about x = 25.8 pt and y = 0.6 pt below the row center. In the [focused and unfocused dark windows](https://github.com/VictorKildahl/cra/issues/2132), the Space name and New Tab label both reach about 147 over a 57 background, then 183 over 122. Both use the same 45% white. The compact sidebar test drags the window separator to its lower limit, checks the text and control bounds at both scales and hovers the row to exchange the badge for the close target.

[Measurements of Arc 1.177](https://github.com/VictorKildahl/cra/blob/main/docs/arc-reverse-engineering.md#peeks-springs-the-page-behind-it-and-arcs-spring-presets-arc-11770-17-dec-2026-github-1757-and-1826-static) put Peek's opening response at 245 ms with a damping ratio of 0.865. Closing uses 225 ms and 0.895. The page behind it draws back on the closing spring to 30% opacity and returns on the opening spring. The link picture fades independently, starting 78.75 ms into a close. We sample those responses for Chromium and keep the website's viewport fixed. The tool-column timing and shadow blur are estimates. A frame test samples both directions from a link in the lower-right of a real website, including the small overshoot. Reduced motion skips the transition.

In [the Arc 1.178.2 recording](https://github.com/crabrowser/cra/issues/2363) a Learn more link measures about 82 × 18 pt and the resting card 656 × 621 pt. Its height trails its width as it opens. Animating uniform zoom and clip bounds on the same spring, then multiplying them, predicts this change without a fixed delay. At a width of 449 pt the measured height is 308 pt. Over 24 intermediate frames across three openings and a close the mean absolute error in height at a given width fell from 49.6 to 1.0 pt. The model also handles tall links by exchanging the axes. Their timing has not been measured independently.

Along [the Mac resize band](https://github.com/VictorKildahl/cra/blob/main/docs/arc-reverse-engineering.md#peek-the-windows-shadow-and-its-edges-arc-11721-6-nov-2026-pr-222-offline-arc), dismissal leaves 2 pt at the top and 3 pt at the right and bottom. A swipe starts on the exposed page beside the card. A rightward start can reverse past its starting point. A leftward start leaves the card still. At a width of 1128 pt, the left edge moved 1.39 pt for each point of lost width. At 1232 pt it moved 1.32 pt. The control column moves in the opposite direction and passes behind the card. [The longer swipe](https://github.com/VictorKildahl/cra/issues/1728) shows increasing resistance. The formula for trackpad travel and the 60 pt release threshold are estimates. The app uses AppKit scroll boundaries on macOS and an idle timeout for devices without finger-up events.

## Empty Favorites

Three [Arc captures](https://github.com/VictorKildahl/cra/issues/157) show a 237 × 93.5 pt card with 12 pt circular corners. The 1 pt dashed line lies outside the fill. On a 2× display the centers of the first whole dashes on the top, bottom, left and right edges are 18.75, 16.75, 15.75 and 16.25 pt from the fill’s origin along the corresponding axis. The seam falls halfway down the right side. The inside rim runs from approximately 20% to 85% in the star's color. The subtitle spans about 136 pt on its first line and 140 pt on its second. Its frame is 150 pt wide even when the card grows.

The [drag observations](https://github.com/VictorKildahl/cra/blob/main/docs/arc-reverse-engineering.md#favorites-empty-state-arc-1171-live-3-nov-issue-157) describe a 47 pt tile under the pointer, a 2 pt rim, the card's solid outline and the labels at half their resting opacity. We estimate the width for a multi-pane drag. Dismissal is per Profile. We start with this hint dismissed in a temporary Incognito workspace.

## Favorite icons

[The 1× recordings](https://github.com/VictorKildahl/cra/blob/main/docs/arc-reverse-engineering.md#sidebar-parity-favorites-tones-the-hidden-sidebar-arc-11721-9-nov-2026-github-293) show a 16 pt site icon at the center of the 47 pt tile, with the half point dropped. The [2× recording](https://github.com/VictorKildahl/cra/issues/2201) places the top pair on a half point. On a [247 pt wide tile](https://github.com/VictorKildahl/cra/issues/2206) the 16 pt GitHub mark starts at (124, 105) in the window. At 1× the horizontal center rounds up while the vertical center rounds down. At 2× the half points survive. The GitHub drawing uses an unpadded Ionicons mark. The six app tray renditions in the downloaded 1.178.2 BaseAssets catalog informed the sizes and colors of new SVG drawings. In particular Gmail leaves the center transparent. The YouTube and Gmail mappings are visible in the recording. The precise Spotify, X, WhatsApp and Wordle host lists and the X color on light surfaces are inferred. Custom icons override the drawing. Ordinary tab rows keep site artwork.

### Audio in Favorites

[The 1× and 2× playback measurements](https://github.com/VictorKildahl/cra/blob/main/docs/arc-reverse-engineering.md#music-notes-on-a-playing-favorite-arc-11721-build-90370-10-nov-2026) show notes rising from 8 pt above the icon center. The two 12-pixel masks here are original drawings. They start in a 6 pt disk, travel at 15–25 pt/s within 30 degrees of vertical, and fade over two seconds. Single and paired notes appear at 1.4 and 1 per second. Their phases and positions vary. Light and dark spaces use 30% black and 80% white. The notes can cross the tile above them and stop at the upper edge of the 8 pt gap over the grid.

The first visible frame includes notes already rising. Muting at the tab level leaves the motion running. Pausing stops it. A split checks all panes even when the playing pane loses focus. The system's Reduce Motion preference leaves this playback indicator in place, as in the recording. The app's own animation switch and active Energy Saver use the still speaker. A local PCM fixture checks start, mute, pause, resume and switching to a silent pane.

## Unread badges on Favorites

Arc's 1.178.2 bundle names `GMailBadgeRed`, `WhatsAppBadgeRed`, `TwitterBadgeGray` and `badgingDisabledHosts`. The [1.176.1 measurements](https://github.com/VictorKildahl/cra/blob/main/Packages/CraCore/Sources/CraCore/FavoriteBadge.swift) and [follow-up discussion](https://github.com/VictorKildahl/cra/issues/1715) put a 5 pt circle 10.5 pt from both edges at bottom right. Gmail and WhatsApp use #EA4335. X uses #444444 in light mode and white in dark mode. A 300 ms ease-out starts at the current opacity when the count changes during the fade. Reduced motion skips the fade.

We recognize counts in the current page title and keep the enabled state per host in each Profile. A Favorite navigated to an unrelated site cannot badge the original site. This works independently of mail Previews. The browser tests use local responses under the service origins and check geometry, both appearances, mid-fade reversal, background title updates, menu state and persistence across a restart. Real mailbox formats can change.

## Mail and Calendar Previews

Arc’s [2022](https://resources.arc.net/hc/en-us/articles/20498417809815-Arc-for-macOS-2022-Release-Notes), [2023](https://resources.arc.net/hc/en-us/articles/20498377604887-Arc-for-macOS-2023-Release-Notes) and [2024–26](https://resources.arc.net/hc/en-us/articles/20498293324823-Arc-for-macOS-2024-2026-Release-Notes) release notes describe unread mail, short and recurring meetings, RSVP filtering, the tile countdown and ⌃⌘J. The [November 8 measurements](https://github.com/VictorKildahl/cra/blob/main/docs/arc-parity.md#previews-measured-arc-11721-victors-signed-in-arc-8-nov-2026) document the 238 pt card, 84 pt messages, 270 pt cap, 255 pt calendar and 42 pt hour. The seven settings and empty mail copy also appear in the reference material. The original calendar returned an error during the reported measurements. The event blocks and Join treatment here are estimates.

The browser uses [Gmail’s Atom feed](https://developers.google.com/workspace/gmail/gmail_inbox_feed) or reads the rendered rows in an already open mail or calendar tab. The account slot comes from the pin. The tests use synthetic service documents in a temporary session with all HTTPS requests handled locally. Live account flows, site markup and localization can differ. There is no Microsoft Graph OAuth registration or Google API client. Notion Calendar reads the visible Notion view. Events lacking parseable times, a day or visible meeting URLs may be missing or have no Join action. The parser recognizes English dates in both month-first and day-first order, dates in ISO format, clock ranges using a colon, dot or h, and machine-readable timestamps.

The timeline covers timed meetings in the local day. A meeting crossing midnight keeps its original start time for accessibility and reserves at least 17 pt on each visible day, including when another meeting follows just after midnight. An all-day marker or a full midnight-to-midnight interval stays out of the timeline and Join controls, including on 23-hour days. The Favorite refreshes its cached view at local midnight and after a clock correction.

## Continuous corners

[Measured sidebar controls](https://github.com/VictorKildahl/cra/blob/main/docs/arc-reverse-engineering.md#tab-row-button-hover-17-dec-2026) use continuous 6, 9 and 12 pt corners. A CSS superellipse with the same nominal radius cuts off too little of the corner. The project uses a common exponent parameter of 1.545 and extends the radius along each edge to 1.362 times the Core Animation radius. Split View's circular pane chips retain their 8 pt radius.

The fit compares Chromium on Linux and the hosted Intel Mac's actual Core Animation layers. Each row in [the reference capture script](../scripts/corner-samples.swift) contains 62 × 36, 47 × 47, 28 × 28, 36 × 36 and 24 × 24 pt controls. The circular row is a control for alignment. Each pair is rendered at one, two and three times size. For each tile the sum of the absolute gray differences is divided by 255, four corners, nominal radius and scale squared. Across all 15 continuous samples the mean went from 0.623 to 0.119 in a two-stage grid search. This measures silhouette coverage on black. Color, shadows, fractional coordinates and device antialiasing are separate factors.

Run `npm run test:e2e -- corners.spec.ts` to capture the browser masks. A hosted Mac run with `[compare-mac]` in the commit subject produces `reference-corners.png` in Reference-window. Compare the two with `node scripts/verify-corners.mjs path/to/browser-corners.png path/to/reference-corners.png`. The script reports one normalized error per tile and separate means for the two shapes. The [Intel-to-Intel run](https://github.com/AndyTechCoder/arc/actions/runs/50603444589) measured 0.1204 for the continuous masks and 0.0880 for the circular ones.

## Library rail

The November 30, 2023 Mac notes describe Downloads as the next Library section after downloading. The initiating window tracks this separately from the last section you chose. A cancelled or removed transfer, a different Profile or a later manual archive does not redirect that choice. Button, keyboard and swipe read the same destination. The priority between competing activities is an approximation.

The [Library measurements](https://github.com/VictorKildahl/cra/blob/main/docs/arc-reverse-engineering.md#library-rail-tiles-and-their-icons-arc-11740-20-nov-2026-arm64-disassembly-of-homebuttonpagesidebaritemswift-and-homepageview-and-a-2x-capture) put the rail divider at x 112, the tiles at x 8 and the icon center 31.5 pt below the top of a full-height tile. Pressing a tile insets its background by 2 pt. At 64 pt or less per slot, the icons keep their size and the labels give way to tooltips.

The six reference clips in `ARC_HomeButton.bundle` were examined locally at frames 1, 11, 19, 24 and 30. The markers in 1.177.0 put selection at frames 1–35, or 1–45 for Boosts, at 60 fps. [RailIcon.tsx](../src/ui/library/RailIcon.tsx) draws new vector shapes. See [the full-frame measurements](#0810--library-icon-motion) for the later brush, arrow and archive slot work. `libraryMotion.ts` describes the measured offsets, rotation and timing. Transforms are applied in SVG coordinates on every repaint to keep the ink sharp on 1× and 2× displays. No Lottie files or player are bundled.

[The latest Library measurements](https://github.com/VictorKildahl/cra/blob/main/docs/arc-reverse-engineering.md#library-arc-1170-27-oct-2026-ax-tree--window-captures--60-fps-app-only-recording--swift-metadata) put the Search text at x 164 and the first day header at y 56. A 27 pt header precedes a 56 pt row, with the trailing 32 pt action inset by 12 pt. A completed download offers More. Downloads use the system file icon on demand, and the archive draws the favicon directly on the row. The empty message uses a 360 ms rise with a 1.4 pt overshoot. The Boost switch and its knob move together over 150 ms.

On a Mac, the app asks AppKit for available symbols at the measured point size and weight. A per-process mask drops the side bearings and lets the control tint the drawing. The installed OS supplies the art. A missing symbol or another platform uses a vector fallback.

The [Library window recording](https://github.com/VictorKildahl/cra/issues/2114) shows zoom and restore by double-clicking the empty space near the Search and Filter controls and next to the traffic lights. The top 46 pt now participate in native window hit testing. The search label, input and buttons opt out. AppKit applies the user's configured title-bar action.

### Entering and leaving Library

[Frame measurements from Arc 1.177](https://github.com/VictorKildahl/cra/blob/main/docs/arc-reverse-engineering.md) place the page edge between its normal origin and the Library’s width throughout a drag. At 418 points of continuous input the 417 pt collection and wide Spaces strip are each halfway in. At 300 points past the end the rail stretches by about 21.24 pt. The page never changes layout width. A docked Space scales toward the far edge of the rail and fades by halfway. The button and shortcut use a linear fade against the reveal distance and a 30.6 rad/s critically damped slide. The button’s exact timing and the flick velocity thresholds are estimates.

[The floating sidebar](https://github.com/VictorKildahl/cra/blob/main/docs/arc-parity.md#library-from-a-hidden-sidebar-measured-arc-11731-18-nov-2026) moves two thirds of the page’s travel toward the left without fading. In full screen the card stays flush to the window. During the slide the renderer draws moving versions of the window buttons, then restores the AppKit controls. The desktop checks sample intermediate positions, reverse direction with Escape, verify the rail stretch, monitor the live page for resize events and check both arrangements in a window and the hidden case in full screen. Trackpad distances use AppKit phase boundaries and Chromium wheel deltas. Physical momentum and the switch to native controls still need checking on Mac hardware.

## Rows under closed folders

[Command Bar navigation in Arc](https://github.com/VictorKildahl/cra/blob/main/docs/arc-reverse-engineering.md) can list a matching tab below its outermost folded ancestor without expanding any folders. Its three dots measure 2 pt across on a 4 pt pitch. The extra row arrives over 150 ms. Closing a folder keeps just its current page listed. If that page is current, clicking again keeps the row. After switching away the first click clears the retained rows and the next opens the folder.

The list lives in each window’s layout. Restoring a window validates entries against the current folder tree. The temporary active row shown by a [drop into a closed folder](https://github.com/VictorKildahl/cra/issues/266) or by the preview card disappears after a switch here. The recording of the drop ends before another page is chosen.

## Folder preview

[Arc 1.177’s December 18 recordings](https://github.com/VictorKildahl/cra/blob/main/docs/arc-reverse-engineering.md#folder-previews-arc-1171-31-oct-2026-swift-metadata--offline-arc-120-fps-recordings) supersede the earlier estimate for the hover animation. At 430 ms the preview begins a 100 ms ease-in-out reveal. Moving out of both the card and folder for 125 ms reverses it. Scale is 0.8 plus 0.2 times opacity, anchored at the midpoint of the left side. Each row exposes the complete name as a tooltip.

A neutral #606062 tab on the isolated Linux desktop rendered the divider at gray level 59 at both 1× and 2×. At 2× the two upper rim pixels measured 61 and 81. The test checks the rendered pixels, interrupted reversal, delay and intermediate geometry. Different display profiles or backdrops can change the colors.

## Empty tab area

In [the color comparison](https://github.com/VictorKildahl/cra/issues/669), the empty dark page follows the Space gradient. [Measurements](https://github.com/VictorKildahl/cra/blob/main/docs/arc-reverse-engineering.md#the-empty-card-and-the-gradients-direction-arc-1174-21-nov-2026-issue-669-offline-arc) show a 17–22 level increase per channel on Dark and a 69–80 percent white layer on Light. The browser adds 20 before the window material is composited, keeping its transmission unchanged. The light opacity is interpolated from the theme's brightness. The desktop test samples four heights on dark and pastel themes and compares the pixels with the material alone.

## Moving Arc settings

The [saved settings inventory](https://github.com/VictorKildahl/cra/issues/1726) and the matching [field notes](https://github.com/VictorKildahl/cra/blob/main/docs/arc-reverse-engineering.md) inform the nine mappings in `src/shared/arcPreferences.ts`. The bundle identifier was checked against Arc 1.178.2. The direct Shift-click key takes precedence. The inverse interpretation of `disableShiftClickToOpenLinksInModal` is an inference and needs explicit confirmation. The selective review screen is an independent migration tool. These switches enable the corresponding local implementations and cannot restore retired services.

## Browser settings

Arc’s [Advanced pane](https://github.com/VictorKildahl/cra/blob/main/docs/arc-reverse-engineering.md) links to a second destination at `arc://settings`. The [resolver observations](https://github.com/VictorKildahl/cra/issues/110) put Secure DNS in the Security section with automatic mode and no chosen endpoint. The provider templates follow [Chromium’s public list](https://github.com/chromium/chromium/blob/main/net/dns/public/doh_provider_entry.cc). Electron exposes [configureHostResolver](https://www.electronjs.org/docs/latest/api/app#appconfigurehostresolveroptions) for the process.

The settings tab is implemented in the trusted window. The reference Chromium 156 Linux settings page in an empty profile measured 56 px for the header, 266 px for navigation and 680 px for full-width sections. The drawer takes over at 980 px. This build bases the breakpoint on the pane width so it works inside Split View. It includes the preferences backed by the local browser, with a smaller list of sections than Chrome. The Google services page shares the Profile’s search suggestion preference. Password sync and enterprise policy controls are absent. Back and Forward between sections stay in this window. Reopening the browser restores the section address.

The tests use a local server, temporary Profiles and fake media devices. They exercise the automatic and disabled DNS modes and record the secure provider API arguments without routing test activity through a third-party resolver.

## Loading in full screen

The [full-screen measurements](https://github.com/VictorKildahl/cra/issues/548) place the indicator in a band 3 to 7 pt below the top edge in every window layout. In full screen with the Sidebar hidden, the toolbar stays visible and supplies the contrast color. Returning to a window restores View → Show Toolbar. Putting a video into element full screen still hides browser controls. The loading test holds an HTTP response open, verifies the bar's position over the dark toolbar, then checks the return to a window.

The normal Mac command uses a native Space. A macOS login session without a running Dock uses an in-place presentation and saves the ordinary frame separately. Set `ARC_IN_PLACE_FULLSCREEN=1` before starting the app to request that presentation in a remote session where Spaces hangs. GitHub’s hosted Intel Macs use this option after failing to finish the native transition. The standard Apple Silicon runner uses system Spaces. The full-screen tests issue the browser command and check the OS and page dimensions independently. The isolated test browser runs with an sRGB output profile for reproducible pixel samples. A packaged build uses the display's profile.

## Back and Forward menus

The [2× Back menu screenshots](https://github.com/VictorKildahl/cra/issues/416) show a 220 pt panel with 8 pt insets and 40 pt rows. The arrow tip sits 10 pt below the button. Titles start 40 pt in and have 160 pt of room. In [Arc 1.178.2](https://github.com/crabrowser/cra/issues/1750), right-click opens the menu. The long press observed in 1.172.2 no longer opens it. The menu lists the nearest entry first, keeps repeated URLs separate, and uses cached per-Profile icons. Twelve entries per direction is a Chromium convention. The maximum in Arc has not been confirmed.

[Arc on relaunch](https://github.com/VictorKildahl/cra/issues/273) retains Back and Forward and the reading position. We keep up to 24 web entries on either side of the current page, with document offsets per entry. Repeated visits can have different positions. If the document grows after loading, the guest waits up to four seconds for sufficient scroll range. Interacting with the page cancels that wait. A site setting manual scroll restoration stays in charge. Iframes and separately scrolling elements have no stored offsets. Form contents and Chromium’s encoded page state are excluded from disk.

## Membership card

Arc’s [July 2022 notes](https://resources.arc.net/hc/en-us/articles/20498417809815-Arc-for-macOS-2022-Release-Notes) describe the card in Preferences. The February 22, 2024 update adds anniversary stickers. The [Settings comparison](https://github.com/VictorKildahl/cra/issues/372) and [card observations from December 4](https://github.com/VictorKildahl/cra/blob/main/docs/arc-parity.md) describe a 240 × 360 pt card, 5% enlargement, up to 2° on each axis and the return to flat over about 300 ms. The light fades over 800 ms. Only the original rectangle accepts pointer movement. Reduce Motion holds a stationary light.

The drawing, stamps, color choices and nickname are original, and the printed date belongs to the local library. No account service or invitation code is involved. The desktop tests compare the saved PNG and clipboard pixels to the flat 3× drawing and check that the gift sheet only exposes the repository URL. These checks do not compare the artwork with an authenticated Arc account.

## Wheel and side buttons

[Arc’s line wheel behavior](https://github.com/VictorKildahl/cra/blob/main/docs/arc-reverse-engineering.md#shift--wheel-switches-spaces-arc-1171-2-nov-2026-issue-93-live-arc-hid-wheel-events) sums signed lines, switches after more than one line, clears the sum after a 50 ms gap and ignores input for 250 ms after switching. The native monitor handles horizontal and Shift-wheel lines only inside the active window’s visible sidebar. A scrollable Spaces strip takes 10 pt per line until its right edge. The mouse’s Back and Forward buttons act on release in the sidebar and use the page’s history in web content. Wheel and mouse changes stop at the ends with Library before the first Space. Keyboard changes wrap.

The automated tests send the normalized AppKit messages and DOM events, check the native area registration on macOS, exercise the card strip and test browser history separately. A physical mouse’s driver mapping and natural scroll setting have not been verified.

## Page swipes

The same local AppKit phase monitor used for moving between Spaces also reports to the isolated preload in each visible pane of the key window. Chromium supplies the trusted wheel events, including the target and distance. A pause while fingers are down keeps the current progress. Releasing settles it once. Cancelling, switching pages or moving vertically cannot commit a later horizontal delta. Momentum never starts another trip. The fallback for hardware without phases still waits for 86 ms of inactivity.

Tests simulate gesture boundaries around real Chromium wheel events inside a tab, over the browser settings scroll area and on the bar in Little Arc. They cover a hold, reversal, cancellation, inertia, page-owned scrolling and a change of address during a gesture. Physical trackpad response still needs checking on macOS.

## Restoring archived tabs

[The Arc Archive measurements](https://github.com/VictorKildahl/cra/blob/main/docs/arc-reverse-engineering.md#archive-storablearchiveitemsjson) distinguish the Library's Restore button from ⇧⌘T. In the Library, restoring a Today tab places it at the top of its original Space without switching tabs or requesting the page. The Library stays open for the next restore. Clicking anywhere in the 4.85 second confirmation opens the restored tab. Pressing it scales the label while the hit area stays fixed. Reopen Last Closed Tab still selects the tab immediately at the previous position.

[The Arc 1.176.1 Delete Folder test](https://github.com/VictorKildahl/cra/pull/1207) recorded the Archive and pinned items after each shortcut. The first ⇧⌘T brings back the empty folder without touching its archived tabs. Press again for each tab. One ⌘Z immediately after deletion restores the entire tree. The confirmation title and message come from the Mac app's folder deletion dialog strings.

This implementation keeps up to 50 deleted folder trees in memory per window, including nested folders, their icons, relative positions and disclosure state. Each split returns as one row with all its panes. Those are implementation choices beyond the two-tab measurement. A relaunch forgets the empty trees and keeps the Archive. GitHub Live Folders have their own recovery command. A canceled Leave site prompt records nothing. When a site owns Undo or Redo, the focused editor or the site's key handler gets the key first.

The default limit here is 10,000 entries, a local storage decision. The guided switch can increase that capacity. I couldn't establish a cutoff in Arc. The archive stays newest first in the sidebar file. The Library uses 27 pt day headers and 56 pt rows, rendering a screen above and below the visible region plus keyboard focus. A test jumps from a focused button to the last day, searches unmounted rows, then checks that the same row stays at the same y position when a second window closes a tab, deletes it and uses undo and redo.

The [synthetic archive sample](https://github.com/VictorKildahl/cra/blob/main/Tests/Fixtures/Arc/StorableArchiveItems.json) puts records in an `items` array. Its two web pages group by Space. The other two addresses are a blank page and a temporary blob URL. The importer interprets `archivedAt` as a Foundation date in seconds since 1 January 2001 UTC. The importer and its Space selection sheet are additions for migration. The first importer read individual tabs. The 0.30.0 reader also follows explicit split links.

## History

Arc’s [September 14, 2023 release notes](https://resources.arc.net/hc/en-us/articles/20498377604887-Arc-for-macOS-2023-Release-Notes) describe suggesting Favorites and Pinned Tabs from imported history. The exact scoring and historical onboarding screen are unverified. Here the standalone History import offers a separate review after confirmation. A visit contributes once per local date. Recent days carry more weight, with a small bonus for typed addresses or bookmarks. The worker considers 30 days, keeps at most 32,768 sites and sends up to 24 home addresses. The review offers up to 12 after excluding existing sidebar entries, including pages in collapsed folders, split views and pins that navigated away. Switch from Arc uses the imported sidebar itself.

[View History](https://github.com/VictorKildahl/cra/issues/590) opens with ⌘Y in the current Space’s Profile. Archive is separate. For the Chromium content inside the Arc frame, I measured a local Chromium 156 session at pane widths on either side of 1024 px. The compact menu opens a 256 px drawer. On wider panes the same navigation stays on screen. The tabs sit directly under a 56 px header. The first row starts at y = 197 px, with a 36 px pitch and a 32 px checkbox target.

The local page implements search, filtering by site, date ranges, clearing history, multi-selection and opening visits. By group uses hostnames. It has no remote topic service or synced devices. Tests use generated visits to check these layouts, keyboard focus, the drawer, navigation, menu actions and selection after a concurrent visit. Database tests also cover migration and the repeated hour at the end of daylight saving time.

## Managing extensions

The [pinned icon capture](https://github.com/VictorKildahl/cra/issues/695) documents the placement of the extension’s own commands, site access, Options, pin, removal and management items in the Mac context menu. The built-in manager follows the corresponding WebUI in [Chrome for Testing](https://googlechromelabs.github.io/chrome-for-testing/) 159.0.8154.107. Measurements came from a local Linux instance with disposable Manifest V3 extensions at multiple pane widths. Cards are 400 × 160 with a 12 px gap. The grid gains a second column at 932 px, moves the 256 px drawer into the layout at 1001 px, then gains columns at 1188 and 1650 px. The tests exercise both sides of each breakpoint, nested menu events, extension actions and named shortcuts.

Electron implements a subset of the Chrome extension APIs. Requested host patterns are read-only. The manual updater checks signatures, asks about additional access and restores the previously loaded version when Chromium rejects an update. Tests use local, signed fixtures and controlled responses. The CRX3 reader was also checked with a public Google Translate package without running that extension.

## Site Control Center

The [262 pt accessibility frame](https://github.com/VictorKildahl/cra/blob/main/docs/arc-reverse-engineering.md#site-control-center-and-pinned-extensions-arc-1170-26-oct-2026-live-via-ax--captures) includes 13 pt around each side of the visible 236 pt panel. The [Retina capture](https://github.com/VictorKildahl/cra/issues/723) places the grid 10 pt inside that panel. Each column advances 56 pt and each extension row advances 40 pt. The settings icons are holes in 32 pt circles at a 43 pt pitch. A panel with two Boosts, three settings and one row of extension tiles is 458 pt tall before the pointer. With both the built-in ad and tracker filters disabled or replaced by an extension, the filtering row disappears.

In three openings from [the Mac recording](https://github.com/VictorKildahl/cra/issues/1815), the panel scales from the point of its arrow to a peak near 1.015. A spring with a 310 ms period and damping ratio 0.8 approximates that trajectory. Dismissal shrinks it over about 184 ms. The temporary copy is inert, hidden from accessibility and skipped with reduced motion. After about 350 ms the pin fades in over 100 ms. The name follows about 600 ms after the pointer settles. Moving directly from the tile to its pin switches both the attachment point and the caption. In the [pinned still](https://github.com/user-attachments/assets/63a9c6b0-9502-4ccc-97dd-690013cd81c3), the center of the pin reads the tile’s 93 and the surrounding circle reads 240. The unpinned circle reads 135 on a tile of 85 in the [hover still](https://github.com/user-attachments/assets/279f288c-b570-4bb5-a0ee-bba01b9eaf19). We keep the 14 pt disc over the tile with the pin subtracted. The dark style uses 28% white ink for inactive discs. While the pointer is over a Boost, we make 28 pt of space and move the ellipsis independently of the trailing letters as the Edit chevron fades in. The recording at frames 766–774 shows this taking about 100 ms. The footer buttons change scale within one frame. The security badge follows the connection in item 32, including HTTP on 127.0.0.1.

In the [one-minute recording](https://github.com/VictorKildahl/cra/issues/1815), the Settings header shows More near 28 seconds. That command and the final item in the menu at 39 seconds open a site detail page in Peek. The settings page has a 56 pt header, a 680 pt column when there is space, and a 48 pt permission row with a 200 × 36 pt selector. The reconstructed page uses Electron's available permissions and Chromium's storage usage API. The count omits storage outside Chromium's quota system. An existing Peek is preserved by opening a settings tab in that case. Private and standalone windows stay in their local site panel.

## Command Bar details

The 1.178.2 bundle includes a 458-row list of named sites and a 2,891-row list of popular hosts. Our local completion index has 1,407 distinct addresses, including additional current destinations. The first 641 keep their earlier priority. The additional 766 include regional editions, public services, universities and developer documentation. These start at three characters. It excludes advertising and tracking endpoints. A single character can still complete a visited address. Two or more can suggest an unvisited site. A visited root at `www.` takes precedence over the generic address and keeps its full URL. [The Site Search observation](https://github.com/VictorKildahl/cra/blob/main/docs/arc-reverse-engineering.md#command-bar-arc_commandbarbundle--strings--storablecommandbaradditionalrankingjson) puts `twitch.tv` in the field for `twit` while Tab starts a search on X. The two decisions are independent. Three letters can offer up to three [named alternatives](../src/shared/siteNames.ts) below the search row. Each of the 348 additional labels has a reachable prefix in the local index. These choices do not change the first completion. If the host also completes an active Site Search keyword, a partial preference name ranks after those results. For example, `li`, `lin` and `link` all complete LinkedIn while its shortcut is active. A specific choice of Link Preferences still wins. The relative weights, including the order of less common suggestions, are reconstruction choices. With online suggestions off the browser tests verify that editing a completion sends no page request before Return.

The [shadow samples over white](https://github.com/VictorKildahl/cra/issues/1049) show about 12% darkening above the bar, 20% at the sides and 29% below it. The falloff fits a 44 pt standard deviation with a 24 pt vertical offset. The browser test samples 19 locations across three edges of the composed window.

In [Arc 1.178 on a Mac](https://github.com/VictorKildahl/cra/commit/c557b2893) a dark Command Bar in a gold Space has a selected text background near RGB (125, 119, 97) while its highlighted result is near (115, 101, 45). The field uses the theme’s opaque subtitle color and the row uses the focus color. The bar follows the browser appearance even when the sidebar has a fixed appearance. Applying this same rule in light mode is an inference. Site Search uses the site accent in both places.

The [dark panel comparisons](https://github.com/crabrowser/cra/issues/502) report a level near 26 over black and 45 to 48 over white. The browser check samples both halves of a page under the same open panel. When switching to Actions the page immediately above the field temporarily takes on the Space color. In frames 189 to 238 of the recording below, a white patch ten points above the panel goes from a neutral 217 to about (190, 183, 181) and back. The effect borrows Site Search’s blur and timing, with the Space highlight as the source color.

The left side of the [Actions recording](https://github.com/crabrowser/cra/issues/2588) has a 1211∶960 pixel aspect ratio. Correcting it gives a 766 pt bar. The search icon stays near x = 32 when Tab switches an empty field to Actions. The pill starts at roughly x = 54. On a pinned page the fourth item in this person’s list, Next Tab, has a right arrow. Close Tab uses an archive box and Unpin Tab uses an upright pin. The Mac version uses local AppKit symbols for these and the window, split, help and settings commands. The ID and size of each drawing are estimates from the frames. Other platforms keep a vector fallback.

The [history capture](https://github.com/VictorKildahl/cra/issues/779) shows the keyboard selection staying on View History while the pointer reveals Delete Suggestion on a different row. The [pin replacement](https://github.com/VictorKildahl/cra/issues/1537), [one-letter completion](https://github.com/VictorKildahl/cra/issues/1244) and [marked Japanese text](https://github.com/VictorKildahl/cra/issues/1803) captures distinguish the command, history and search treatments. The foreground shortcut is a single 23 pt tile. Search results omit the arrow and icon tile. In [the keyboard recording](https://github.com/VictorKildahl/cra/issues/805), a typed query cycles through fifteen results with five in view. The last wrap traverses ten row pitches in about 160 ms. One 50 pt step takes about one or two 20 ms frames. The edit field previews the selected result while the list keeps matching the typed prefix.

Arrow repeats in Actions move the labels by about 28, 17 and 5 pt over three frames in one step and by 40 and 10 pt in another. This build approximates those short steps with a 90 ms ease-out. See [the later frame measurements](#0810--command-bar-scrolling) for the history list’s timing. In both recordings a selected row can pass through the 6 pt and 12 pt insets while scrolling. The browser test checks those edges as well as the five resting positions in a 328 pt panel.

In the history image, the book beside the query fills about 11.5 × 10 pt. The selected row has a 14 × 12 pt book on a 24 pt tile. The Mac uses AppKit’s book, magnifier, arrow and close symbols. Other platforms use outline drawings with the same optical sizes. The clock uses a common drawing because the system symbol points to nine o’clock on both of the tested Mac versions. The 14 pt reference dial is centered at (7, 7.09), with a 5.79 pt radius, 1.42 pt rim and hands pointing to twelve and four. The “Delete Suggestion” bubble has a 4 pt upper-left corner and a 28 pt height. The 6 pt offset is inferred from the center of the close button. The browser shifts the bubble inward when it would extend past the window.

The 1× history reference gives “The Great San Francisco Earthquake” a width of 225 pixels at 13 pt. In the [Mac type samples](https://github.com/AndyTechCoder/arc/actions/runs/50637505189) the system font at 600 with −0.01 em tracking matched that width and came within 0.2% of the measured ink coverage. The edit field and the highlighted command use separate weights. The [finer Mac grid](https://github.com/AndyTechCoder/arc/actions/runs/51936254530) compared 828 samples of “View History” to the white letters on Arc’s blue selection. At 1× the 13.25 pt, 695 weight sample with −0.0345 em tracking matched the 78 × 14 px bounds and measured 307.1 equivalent white pixels against 306.7 in the reference. This correction applies to selected commands in the centered bar. The history clock’s mean absolute coverage difference on the same Mac dropped from 25.2% to 2.7% across the 14 × 14 px square. The keyboard shortcut’s ink now occupies x = 719–738, y = 88–96 relative to the 766 pt panel. The optional `[type-samples]` build also captures the effect of different stroke widths and font smoothing on an emulated 2× Settings surface.

In [Arc 1.176 at 2×](https://github.com/VictorKildahl/cra/pull/911), typing “finan” puts “Focus on FINANCE” above the literal search. The highlighted row uses the same right arrow as the field on a 24 pt white square, followed by the label and the Space icon and name in a second 24 pt high tile with a 13% white fill. Its leading edge is 106.5 pt from the start of the row. Names can lead matching page titles. Keeping a single letter, a completed address, a direct command and a remembered choice ahead of a Space is an inference.

In the same 2× image the first letter starts 92 physical pixels above the selected row. The arrow starts 88 pixels above it. The [Mac surface before correction](https://github.com/AndyTechCoder/arc/actions/runs/50664844502) kept the input width at 80 pixels and placed the input two pixels high and the arrow two pixels low. The input and leading symbol use separate offsets at Retina scale. The optional Mac comparison also checks the name tile against the row after changing display density. In the [next captures](https://github.com/AndyTechCoder/arc/actions/runs/50667857858), the input matched all four edges. The label began at the same pixel, with 109 pixels of visible width. The Space symbol started two pixels farther right and the line below the field occupied two pixels instead of one. The [following Mac capture](https://github.com/AndyTechCoder/arc/actions/runs/50671429735) put the heart at the reference x coordinate and the field ink within 0.4% of the sample. The separator is one physical pixel. The pink tile’s heart is less saturated than white over pink. Gray at 68% opacity is a fit to that capture. The arrow tile’s corner covers 129.2 of the first 144 physical pixels in a local 2× measurement, against 129.3 in the reference.

The [pink Space](https://github.com/VictorKildahl/cra/pull/911), [Replace Pin](https://github.com/VictorKildahl/cra/issues/1537) and one-letter images show a rounded insertion point about 2 × 21 pt. The centered field reads its actual glyph boundary from Chromium, including the scroll offset and the scale during Site Search. A missing boundary, input composition, selection or forced colors leaves drawing to the platform. The [first Mac run with a custom insertion point](https://github.com/AndyTechCoder/arc/actions/runs/50674979005) exposed a one-character difference after horizontal scrolling. At a rounded scroll offset the last visible half point can cover two offsets. The marker now measures the inner edge and can draw partly into the gutter. Tests cover a trailing space, thin space and narrow no-break space. Blink timing is approximate. A separate test checks that 8 pt black and white bars on a live page blend into a uniform area under the field while red and blue page changes still come through. The blur check needs the final window or a single compositor surface.

The [measured Site Search transition](https://github.com/VictorKildahl/cra/blob/main/docs/arc-reverse-engineering.md) uses the first 100 ms of a spring toward 95% scale, then plays that segment backward. Response is 0.7 s and damping is 0.9. The same motion applies when leaving the scope. Over a dark page in the Linux build the YouTube tint begins around RGB (48, 23, 23), compared with (47, 20, 19) in the recording. The tint under the bar and the outside blur both contribute. The compositor test pauses the animation at four points, verifies the centered dip and reads the area 60 to 140 pt above the field. On an empty Space the red shift at 450 ms measured 10.8 levels at 1× and 10.7 at 2×, compared with 10.3 in the recording.

Arc ties its built-in Site Search colors to the destination and can use a favicon for a custom shortcut. Here a custom shortcut samples a locally stored PNG from the same origin and Profile. The lookup is limited to the first 64 indexed addresses and favors the home page. Common colors are weighted by opacity and saturation, with bright colors shaded for the white type. The original palette algorithm is unknown. A missing icon leaves the Space color in place. The browser test checks the pill and selected result, removes the visit with the dialog still open and switches to YouTube.

The [two-key Site Search capture](https://github.com/VictorKildahl/cra/issues/2048) shows Tab and Space at 31 and 47 pt, with 8 pt gaps around “or”. The key text is about 66% white over the cap on a dark background. We keep the [observed Tab-only behavior](https://github.com/VictorKildahl/cra/blob/main/docs/arc-reverse-engineering.md) as the initial choice. The other mode accepts Space at the end of a full or autocompleted site shortcut. Restricting Space to those matches is a typing safeguard inferred from the capture. The preference belongs to the Profile.

The ten hosts in the installed build’s `command_bar_behavior.json` supply the grouping rule for pages that share a title. A live tab takes precedence over an equivalent visit unless the user chose a different page for that exact query. This is an approximation of Arc's ranking. The original model and its per-user weights are unavailable. Tests exercise both wraps, keyboard and pointer deletion, native composition updates, restoring an autocompleted field on redo and replacing a pin with a live form still in the page.

For similar open-tab results the query score also considers a window’s last ten switches to each tab in this Profile. This signal can add less than five points to a matching result. A previous explicit choice for this query carries 155 points. The empty field retains its ordinary recent-tab ordering. The times are separate from the text index and the keyboard tab switcher. Arc stores this signal in the ranking file. Here it lasts for the window’s lifetime.

In the Actions scope opened by pressing Tab in an empty bar, a command used just now should be easier to reach than an equally common one last used weeks ago. Arc records a count and up to 15 times per action. This build keeps those times per Profile for Command Bar choices and uses a four-hour half-life for the latest choice and a week for repeated use. The relative weights are estimates. A typed query still requires a matching action. The order of split commands for “spl” and the guard against executing commands on a short web search have precedence.

The [Command Bar observations](https://github.com/VictorKildahl/cra/blob/main/docs/arc-reverse-engineering.md#command-bar-arc_commandbarbundle--strings--storablecommandbaradditionalrankingjson) and [import examples](https://github.com/VictorKildahl/cra/pull/1729) describe how Arc saves the result selected for a typed prefix. The import accepts the keyed and alternating representations of `dataByProfile` and `queriesToSelectedArchetype`. It matches address choices by URL, uses Foundation’s 2001 epoch and leaves behind commands, searches and engagement scores. The standalone file importer ignores switch times. The exact ranking model is unknown. A local choice still has to match a candidate. The test checks two addresses in a temporary Profile, cancels one import, accepts a second and checks the first suggestion again after restarting.

The guided switch also reads `recentlySwitchedToTabs` when the selected sidebar is the current one. This association uses the original item and Profile IDs and never infers an identity from a matching URL. Pane and group records collapse into the latest ten distinct timestamps for the Split. A tab retains the more recent of its existing last active time and its last known switch. A later explicit window selection takes precedence when reopening. The other times enter the window’s bounded list under fresh tab IDs after publication. The synthetic fixture exercises conflicting Profile entries, a Split with overlapping timestamps, sleeping tabs, the dated-copy exclusion and turning this option off.

## Scrolling and keyboard navigation in the sidebar

The [1× and 2× row measurements](https://github.com/VictorKildahl/cra/blob/main/docs/arc-reverse-engineering.md#tab-row-button-hover-17-dec-2026) separate the hit area from the visible wash. Site Control Center and Copy URL keep their 30 pt targets as the 28 pt highlight and its glyph contract to 26 pt on press. Tab close, speaker and Share This Tab Instead use a 24 pt highlight with a 6 pt radius and a 100 ms ease-out. The speaker still occupies 17.5 pt of horizontal space. In Split View each 24 pt close control leaves 2 pt on all sides in its chip. At the minimum sidebar width the favicon yields to the close button in a four-page split.

The [Mac type samples](https://github.com/AndyTechCoder/arc/actions/runs/50661856687) compare letter widths and normalized coverage against [the New Tab and Example Domain recording](https://github.com/VictorKildahl/cra/issues/2206) and the 2× images. On the 1× sample, macOS smoothing and regular weight matched the width of “Example Domain” with 1.8% more coverage. At 2× the 0.1 pt stroke gave 1% less coverage for “Example Dom…” and 0.2% less for “An Adventure…”. These measurements apply to the sampled glyphs. Font rasterization can vary with OS, display scale and contrast settings.

The [263 pt sidebar](https://github.com/VictorKildahl/cra/issues/2206) has 192 visible pixels of text on the selected line. At the same width Chromium previously gave it 196, retaining a space at the ellipsis. The resting title gives back up to 2.5 pt of room to the right margin. The rule excludes rows with a trailing control. The check for the New Tab and Create signs, the selected dot and navigation controls uses weighted centers and covers the entire glyph.

The pinning film in the disk image gives a 1024 × 640 reference window. The desktop test uses a local travel journal with the same row titles and compares the two Favorite frames, three folders, divider, New Tab, Today, dock and page. For the vertical spacing the newer [December recording](https://github.com/user-attachments/assets/3f8432b5-fb25-4a6d-ab1e-c87b7ab450d1) supersedes the film. The first pin starts 5 pt below the Space header at y 186, 4 pt lower than in the film. With one pin the divider sits at y 232.5 and New Tab centers at y 262. Removing the last pin moves the divider up 41 pt. In the three-folder test, dropping the second tab into the open folder moves its left edge from x 8 to 24 and its top from y 408 to 309.

[Space header measurements](https://github.com/VictorKildahl/cra/blob/main/docs/arc-reverse-engineering.md#space-header-row-arc-1171-live-1-nov-issue-39) give the name’s leading edges as x 16.5 and x 44.5. Without an icon the name shifts when the disclosure appears. The disclosure stays visible after folding. That resting state is inferred for a folded Space with no icon. With no pins a single click edits the name. In the Library the name always opens the editor and hovering the icon marks its editable area.

[Dropping on a folded Space name](https://github.com/VictorKildahl/cra/issues/1014) appends the tab to Pinned. The page stays live and the collapsed group shows no new row until the user returns to it. The highlight is a square-edged band across the sidebar. The end-to-end check samples the first and last of its 36 points and the unchanged background on either side. The 12% brightness increase follows the measured light theme. A faint additional wash on dark themes is an estimate.

[Window measurements](https://github.com/VictorKildahl/cra/blob/main/docs/arc-reverse-engineering.md#sidebar-scrolling-arc-1170-25-oct-2026-ax-tree--window-id-captures) and [selection observations](https://github.com/VictorKildahl/cra/issues/47) distinguish the fixed Favorites and header from the scrolling tab list. The list keeps 121 pt of space below a long list and scrolls only as far as needed. A background link can put its parent just out of sight. The jump button returns to that parent. The dark hairline and easing curve are estimates. See [the return button measurements](#returning-to-a-tab-outside-the-viewport). This implementation remembers scroll offsets separately for each Space in the window.

The [keyboard measurements](https://github.com/VictorKildahl/cra/issues/1387) and [floating sidebar recording](https://github.com/VictorKildahl/cra/issues/1094) distinguish three uses of Reveal Tab in Sidebar. With the sidebar address visible, focus goes to its search field while a ring moves among the visible rows. With the toolbar visible it reveals the tab. With the sidebar hidden it toggles an overlay without changing the page width.

[Press measurements](https://github.com/VictorKildahl/cra/blob/main/docs/arc-reverse-engineering.md#pressing-a-sidebar-row-arc-11721-11-nov-2026-static-method-lists-and-disassembly) give a 200 ms response and damping ratio of 0.5. A tab or New Tab settles at 0.992 scale. A Favorite settles at 0.99. The desktop test samples the overshoot at 116 ms and verifies that a plain press can wake a page while keeping the drag in the sidebar. When an Easel is open we defer the switch until release so the board stays available as a drop target. During a drag the outer 24 pt of the list scroll continuously. Scroll speed and the distance from the edge are estimates.

## ChatGPT in the Command Bar

The [2× shortcut and composer screenshots](https://github.com/VictorKildahl/cra/issues/828) show a 766 × 64 pt field. The 76 × 24 pt scope starts 54 pt from the left. Text starts at 140 pt. A dark composer uses #64AB9C, measured on the pill in the screenshot. The scope is opt-in. The shortcut falls back to an ordinary new tab when disabled. Return opens a web URL because the original service is no longer available. The tests intercept the entire HTTPS session and check the exact encoded query, both aliases and the independent Ask suggestion.

## Page names in the sidebar

Arc 1.177’s `web_content_behavior.json` contains title conventions for 52 sites. Some strip a suffix, some depend on the path, and others distinguish a folder from a conversation. The implementation derives the displayed name at render time. The underlying title remains available for History, saved pins and exports. The rules apply independently of Max. Tests include all 52 sites, similar-looking host names, changing page titles, renamed pins and splits.

[Pinning measurements](https://github.com/VictorKildahl/cra/blob/main/docs/arc-reverse-engineering.md#tidy-titles-and-tidy-tab-titles-arc-1171-4-nov-2026-swift-metadata--strings-victors-arc-60-fps-recordings) give the two-name selection rule, a 72 pt blend at 1180 pt/s, a 550 ms sweep, and a 3.1 s hint after the sweep. The test measures the running animations and checks that intervening edits and unpins win. Dragging a tab into Pinned also starts the rename. The delay is at least one second. Generated names can differ from Arc. The browser tests use local rules so results stay reproducible even when Apple Intelligence is available.

## Tidy Tabs

The [Mac release notes](https://resources.arc.net/hc/en-us/articles/20498293324823) describe separate Clear and Tidy actions and a loading indicator scoped to the active Space. [Measurements in Arc 1.171](https://github.com/VictorKildahl/cra/blob/main/docs/arc-reverse-engineering.md#tidy-tabs-arc-1171-4-nov-2026-swift-metadata--strings-victors-arc-with-arc-max-on-offline-arc-at-2x-120-fps) give the six-tab threshold, the wave’s 12.75 pt period, 3 pt amplitude, five cycles per second and the broom’s single 900 ms rotation. The browser test uses a 347 pt sidebar, including the half-point divider centered at x 291 and 41 pt group spacing. It exercises the live page during reordering, links, the native context menu, reopening the workspace, folder creation, archiving and Undo.

The original categorization service is no longer available. The replacement keeps existing headings, joins matching names and leaves the sidebar in place when all loose pages are unrelated. The Mac helper sees a list sorted by title and host, plus the Space’s existing headings. It returns labels in that order and has no access to tab identifiers. The browser maps those labels to the original sidebar order. These choices address [order sensitivity and repeated Tidy](https://github.com/VictorKildahl/cra/issues/2167) in an on-device replacement. A change to the page, label or group during sorting cancels the arrangement. Existing Arc `tabGroup` entries import even with Tidy disabled.

## Emoji and icon picker

Arc 1.178.2 (93916) lists 61 cases in `BaseModels.SidebarIconType`. The [sidebar format](https://github.com/crabrowser/cra/blob/main/docs/arc-reverse-engineering.md#sidebar-data-model-storablesidebarjson) distinguishes the desktop picker’s first 56 entries (Star through Train) from RSS, GitHub, Linear, Figma and Search. Switch keeps all 61. The sidebar, dock, Library and native menu share a fixed set of masks, including a separate drawing for Linear. Neither picker adds a row.

Arc also has a separate `SidebarCustomIcon.symbol` string. For a name outside the picker enum, the importer preserves up to 96 ASCII letters (lowercase), digits and dots in nonempty segments. This build interprets those names as SF Symbols. AppKit supplies their ink masks on the current Mac. Sidebar backups keep the name alone, so a mark missing on an older OS can return on a newer one. A simple dot covers an unavailable symbol. Its original weight and size are unverified.

The [public Gemoji catalogue](https://github.com/github/gemoji/blob/fadaeaf1f1a9be82b321316a6c5502e43138b2f6/db/emoji.json) matches all 1,870 entries of the emoji index in the 1.178.2 disk image, including the order, aliases, descriptions and 305 skin-tone flags. The catalogue and its MIT permission notice are in `assets/emoji`. The browser uses the system emoji font and filters glyphs it detects as unsupported. The [picker measurements](https://github.com/VictorKildahl/cra/blob/main/docs/arc-reverse-engineering.md) give the 31 pt pitch, the 27.5 pt selection, the two tabs and the eight category buttons. A selected emoji opens on its own row, with the modifier retained.

[Arc 1.28.0's February 1 release notes](https://resources.arc.net/hc/en-us/articles/20498293324823-Arc-for-macOS-2024-2026-Release-Notes) describe skin tones for both Space and tab icons. The popover's six cells, 360 ms hold threshold and keyboard and secondary-click alternatives are reconstruction choices. Tests exercise all 1,525 modified sequences and drag selection, keyboard changes, Escape and persistence. The same tone is used for both people in a pair.

## Moving between Spaces

In the [December drag recording](https://github.com/VictorKildahl/cra/issues/1125) a copy of the entire row follows an arrow cursor, with the close control in the copy and the original still selected. Holding in the central half changes an insertion line into a split proposal. This takes priority over the older movement in the disk image's pinning film, which shifts neighboring rows during the drag.

[The edge gesture](https://github.com/VictorKildahl/cra/issues/499) pages the sidebar while holding a row. The timing and distances are estimates. Hold for half a second from 6 pt inside to 24 pt outside either edge. Re-enter the list before paging again. A pane proposal, a Favorite placement or vertical scrolling takes priority. Escape cancels and returns to the starting Space. Releasing the button after the canceled lift does not open the tab or Favorite, even after its spring has settled. A test keeps a draft in the live page across a successful move and a canceled one.

### Fitting Spaces between Library and Create

[The dock measurements](https://github.com/VictorKildahl/cra/blob/main/docs/arc-reverse-engineering.md) and [the dot hover follow-up](https://github.com/VictorKildahl/cra/issues/252) distinguish three layouts. At 300 pt the buttons share a 217 pt strip. Each takes up to 34 pt, rounded down to a half point. Below 22 pt per button, the open Space keeps 22 pt and the rest each draw a 4 pt dot. Twelve, sixteen and twenty-two Spaces give the other cells 17.5, 13 and 9 pt respectively. With room, a Space without an icon keeps its 8 pt dot.

Pointing at a small dot gives that Space the opening for about 200 ms of motion. The active Space stays selected. Keyboard focus uses the same opening. With a finger on the trackpad the opening follows the progress between the two lists. While reordering, the original slots determine the target and the gap has the full width of the lifted item. The keyboard, drag and swipe interpolation are inferred. For [larger imports](https://github.com/crabrowser/cra/issues/2429), scrolling starts when another cell would shrink the pitch below 8 points. The strip starts at its leading edge. Opening Space 42 of 80 positions the center of the 22-point cell at x = 143 on a 300-point sidebar. Library and Create keep their hit areas while the dots scroll, and a stationary pointer does not expand cells passing under it.

## Selecting sidebar rows

The [Arc 1.178.1 multi-selection observations](https://github.com/VictorKildahl/cra/issues/1972) include Command-click on a closed folder, Shift from the last Command-clicked row and a second Shift click to move the end of a range. The range follows listed children and stops at the boundary between Pinned and Today. A plain click on a folder retains the selection. The open tab keeps its usual fill. Other selected rows use 10% black or white, including under the pointer.

A selection containing a folder offers Copy Links, Share, a dimmed Open in Split View, Move to, New Folder and Delete. Its item count includes the selected rows. Moving, sharing and deleting act on the outermost selected items, so a child listed under a selected folder travels with it exactly once. The choice to have Close Tab unload a folder's pages without removing the folder is a precaution here. The observed Delete action removes the folder and archives its tabs.

## Sidebar row motion

[Arc 1.175’s rapid archive recording](https://github.com/VictorKildahl/cra/issues/1347) left one page after eight presses on the first of nine rows, with 166–185 ms between clicks. A Playwright test holds the pointer still and repeats those eight clicks through the web contents lifecycle. It also hit-tests the next close target at frame zero of each slide. During an archive the next Today close button immediately occupies its final position while the title and favicon move up. Outgoing titles fade in a layer that ignores pointer input and accessibility. Pins move from the last displayed position in 120 ms, matching the pinning footage. The easing, 220 ms exit fade and 225 ms regrouping interval are estimates. Reduced motion skips these effects.

## Tidy Downloads

[Measurements from Arc 1.171](https://github.com/VictorKildahl/cra/blob/main/docs/arc-reverse-engineering.md#tidy-downloads-arc-1171-4-nov-2026-strings--victors-arc-60-fps-recordings) put a 65 pt body and 9 pt tail 1 pt above the bin. The entrance scales from 55% to 105% and settles in 550 ms. The strike starts after 500 ms and takes 150 ms. The card stays for 7.96 seconds and withdraws in 120 ms. The dark colors, 8 pt margins and text sizes follow those measurements. The light variant, sparkle pattern and interpolation between keyframes are estimates.

The December 7, 2023 Mac notes include rename prompts in Little Arc. With its sidebar absent, the reconstruction anchors the same card to the floating file, shifts link previews out of its way and keeps Revert in the initiating panel. The alignment in Little Arc is inferred from the hidden sidebar. The desktop tests sample both the flying download and the rename card on top of a live page.

The former Max service’s responses cannot be reproduced. The replacement suggests a new name on the device, with a rule-based fallback. The first eligible change waits until 2.6 seconds from initiation. For slower downloads it also waits for local inference and the completed file’s flight into the bin. That extra timing is an estimate. The rename and undo tests check the actual file, the Library entry and another file with the same desired name.

## 5-Second Previews

[Arc 1.171 measurements](https://github.com/VictorKildahl/cra/blob/main/docs/arc-reverse-engineering.md#5-second-previews-arc-1171-10-nov-2026-arcs-binary--victors-arc-hacker-news-google-examplecom-2x-60-fps) distinguish a story title on Hacker News from its comments link, an organic Google result from a side link, and holding Shift on entry from pressing it after arrival. The guest reports the hovered line’s bounds as fractions of its viewport. At normal size the card hangs 6 pt below it, starting 7 pt to its left. It flips above near the bottom edge and stays inside the pane.

The loading shape is 300 × 52 pt and the short same-site card is 300 × 86 pt. The response may have a 100 pt banner. The timing uses 1,050 ms at rest, a 250 ms entrance and a 140 ms withdrawal. Staged rows simulate the old streaming response. Text and icon choices differ from the old cloud model. The exported image is a light 304 pt composition at 3×, independent of the Space. On macOS the pasteboard also gets flat RTFD or TIFF. The footer identifies this independent browser.

The local test documents use the same selectors with a simulated transport. Tests inspect headers, clipboard pixels, link movement, removed elements, cancellation and private network filtering. These tests do not exercise a real Apple Intelligence model or depend on a live site’s markup.

## Instant Links

The [search and layout examples](https://github.com/VictorKildahl/cra/issues/407) informed the Shift-Return behavior, search row and placement of results. The local planner recognizes requests for a single page, a set of tabs, a folder, or a split. It limits each request to six queries, ten pages and four panes. Apple Intelligence can suggest search phrases on supported Macs. Rankings come from public search result pages and can change with provider markup, region and language. When a ranking is unreadable the browser opens the usual search page. The [privacy notes](privacy.md#instant-links) describe the Bing fallback.

The planner matched page counts and layouts on 49 examples used during development. That check measures interpretation of the request. It does not establish live result quality. The browser tests use a controlled results page with a sponsored link, duplicates and a delayed response to check ordering, cancellation, focus and layout.

## Max preferences

The measurements in [Settings issue 372](https://github.com/VictorKildahl/cra/issues/372) and the [top](https://raw.githubusercontent.com/kKr1Xx/cra/pr-images/settings-window/arc-max.png) and [bottom](https://raw.githubusercontent.com/kKr1Xx/cra/pr-images/settings-window/arc-max-bottom.png) captures show a 20 pt banner wave, a 108 × 48 pt wordmark, 94 × 62 pt frames with a 3 pt white inset and a 301 pt scroll distance. The test checks the first frame at (74, 413), the first switch at (574, 436), the two card frames and the last scroll position. The illustrations are new vector drawings, including a gallery drawing in place of the photograph.

The introduction, status note and help sheets describe the actual local processing and network destinations in this build. All six features start off. The automatic opt-in switch is independent and applies to previously absent features when loading an older workspace. A saved false value still wins.

### Settings toolbar and Links

The Settings backing-scale test keeps the original 684 × 650 point window and requests a 2× Chromium surface. It saves the light and dark Profiles, General, Shortcuts and Advanced panes at 1368 × 1300. This checks web content layout and system symbol masks on a hosted display. It cannot reproduce a physical Retina display’s native window frame or font rasterizer.

In the [light Profiles pane](https://raw.githubusercontent.com/kKr1Xx/cra/pr-images/settings-window/arc-light-profiles.png), the list highlight begins at (80, 202) and spans 173 × 32 pt. The first name starts 11 pt below the highlight’s top, one point above the Space count. The dark app on a light desktop uses a different background from system Dark Mode. The Retina test captures all three combinations for Profiles.

The [light Links pane](https://raw.githubusercontent.com/kKr1Xx/cra/pr-images/settings-window/arc-light-links.png) and [scrolled dark pane](https://raw.githubusercontent.com/kKr1Xx/cra/pr-images/settings-window/arc-links-bottom.png) show the 563 pt illustration at (60, 135), a 143 pt scroll to the bottom and content blurring under the toolbar. The lower edge of the 684 × 135 pt artwork in the disk image has a measured 16.912 pt period. Rounding the period at each wave displaces the last crest. The toolbar symbols use different optical widths within their 24 pt cells. Arrow keys, Home and End move tab selection and keyboard focus together.

For visual checks, an isolated Linux window rendered at 2× was compared with the reference PNGs after display-profile conversion and averaging 2 × 2 samples per point. Mean absolute difference per RGB channel was about 2.2/255 across the Max banner and 2.7/255 across the light Links illustration. These are crop measurements. The fonts, account name, shortcut labels, new privacy text and initial switches differ elsewhere. Recheck on Mac after changing text metrics.

### Advanced and Export Data

The [light](https://raw.githubusercontent.com/kKr1Xx/cra/pr-images/settings-window/arc-light-advanced.png) and [dark](https://raw.githubusercontent.com/kKr1Xx/cra/pr-images/settings-window/arc-advanced.png) screenshots show three groups 81, 173 and 122 pt high, separated by 10 pt. The Shared Quotes hint follows the current Copy URL binding. The first group is 41 pt shorter outside macOS because the trackpad haptics switch applies to Macs.

[Arc’s export instructions](https://resources.arc.net/hc/en-us/articles/25583851606039-How-Do-I-Export-My-Data-from-Arc) describe a direct Markdown save dialog. Export Data uses that path. More Settings offers HTML bookmarks as a separate export. Language packs have a sheet reachable through Language Settings in the Translate menu.

### General, Previews and updates

The [General pane](https://raw.githubusercontent.com/kKr1Xx/cra/pr-images/settings-window/arc-light-general.png) has 73 and 90 pt cards. The [Previews sheet](https://raw.githubusercontent.com/kKr1Xx/cra/pr-images/settings-window/arc-general-previews-sheet.png) is 422 pt across with a 28.5 pt checkbox pitch, a 16 pt checkmark field and a 91.5 pt Done button. The sheet uses the document top layer. The controls are keyboard accessible and return focus to their opener. Learn more explains how this browser obtains mail and calendar information.

In the [later General recording](https://github.com/user-attachments/assets/24060e49-13e3-429f-9a15-1f1f63d6e2e2), the blocker card starts at (64, 287) in the 684 × 650 pt window. Its switches start at x 574 and y 342, 379 and 416. A 45 pt prompt to manage overlapping blockers brings the total height to 245 pt. The desktop build identifies common blockers by extension ID or an exact known name. Disabling the built-in blocker affects advertising and tracking rules independently of the cookie switch.

The [update observations](https://github.com/VictorKildahl/cra/blob/main/docs/arc-reverse-engineering.md) include the installed and available states, a heart and an action opening release notes. Later recordings provided the dimensions and motion for both the available and installed states. Because builds have no trusted automatic installer, the opt-in switch checks for published builds and the notice opens a manual review window. A newer numbered installation can show a GitHub comparison with the earlier installed commit. Source checkouts show the latest successful build without making claims about which version is newer.

### Profiles

The [light](https://raw.githubusercontent.com/kKr1Xx/cra/pr-images/settings-window/arc-light-profiles.png) and [dark](https://raw.githubusercontent.com/kKr1Xx/cra/pr-images/settings-window/arc-profiles.png) panes show a 205 × 478 pt list and three 341 pt cards starting at y 160, 294 and 458. The five action marks are separate vector drawings with appearance-specific colors sampled after converting from the source display profile. An isolated 2× Linux render differed across the dark and light panel bodies by an average of 4.34 and 4.27 RGB levels per channel respectively, including different preferences, Space counts and fonts. This comparison includes background pixels and excludes the toolbar.

Passwords and Credit Cards use a separate, local-only window. The password form follows a fresh Chrome for Testing 159 profile at 980 × 656, including the 512 px dialog, field widths and 36 px controls. The saved data belongs to this implementation only. It has its own passphrase, no Google accounts, no cloud service and no card security code field. See [local data](privacy.md#saved-passwords-and-cards).

### Background pages

Arc 1.177’s web content configuration lists 21 keepalive patterns and a separate suspension blocklist for Notion. Memory Saver uses the corresponding host families and product paths. These exceptions apply to a live page in a regular window. They don’t override manual closure or the Profile’s Auto-Archive interval. The end-to-end test uses a local response for the Notion URL, checks that a JavaScript marker survives beyond the 30-minute idle limit and that older Today tabs still archive after 12 hours.

The browser scans each Space and its Profile’s Favorites to identify live pages. A local synthetic case with 5,000 Today tabs and the last 240 open took about 343 ms to find each open page separately. A single walk took about 0.9 ms including the inactivity check on the same machine. This measures a lookup on in-memory data. Rendering thousands of sidebar rows or opening hundreds of Chromium guests has separate costs.

The January 2024 Mac notes describe automatically pausing background tabs with high CPU use. With Memory Saver enabled the browser samples cumulative CPU seconds every 15 seconds while there are hidden documents. It requires three consecutive intervals of at least 70% of one core. This threshold is an estimate. A process change, long gap, missing counter or shared renderer rules out the sample. The lifecycle test supplies artificial CPU counters, runs ordinary Chromium visibility handling without focus emulation and waits for real freeze and resume events. It checks pending script work, scroll position and protection for an edited document in a separate tab.

### Battery Saver

The [September 28, 2023 release](https://resources.arc.net/hc/en-us/articles/20498377604887-Arc-for-macOS-2023-Release-Notes) describes the low battery notice. The Mac bundle still contains “Battery Saver Mode Activated”, “Battery Saver Mode Deactivated” and “Edit this setting”. The Performance pane uses Chromium’s two choices. On a discharging laptop with a reported charge of 20% or less, the default setting pauses automatic lesson playback, stops decorative music and update effects, and reduces the temporary video layer behind an overlay from 30 to 15 fps. With Memory Saver enabled it caps the idle interval at five minutes. These limits are implementation choices. They do not control Chrome’s internal CPU scheduler.

All power information stays in the local window. Only the two preferences are saved. Tests simulate the browser battery event source, an edited form, playing audio and a live call. They check that the Peek background can change rate in either direction without pausing the call or changing camera settings. They do not measure power use on a battery.

### Icon choices

The [Icon pane at 2×](https://github.com/kKr1Xx/cra/blob/pr-images/settings-window/arc-icon.png) shows the block starting at (64, 108), 81 pt rows, a 22 pt radio and a 64 pt drawing. The seven appearances use new paths, gradients, crossing masks and an optical distortion in the build script. The design credit in the list identifies the Candy Arc reference. The source application’s preview and Dock bitmaps are not included. Choosing a row updates the running app’s Dock or window icon and saves the choice locally. The Finder bundle retains the standard icon. With new Arc accounts unavailable, all seven choices are accessible without referrals.

### Shortcuts pane

The [initial view](https://raw.githubusercontent.com/kKr1Xx/cra/pr-images/settings-window/arc-shortcuts.png) has a 380 × 36 pt introduction, a 340 pt list starting at y 174 and 48 pt rows. The [Archive selection](https://raw.githubusercontent.com/kKr1Xx/cra/pr-images/settings-window/arc-shortcuts-detail-archive.png) has 64 pt illustrated keys at x 420 and 488, the priority selector and an individual reset. In the [search view](https://raw.githubusercontent.com/kKr1Xx/cra/pr-images/settings-window/arc-shortcuts-search-command-e.png), filtering to Open Extensions keeps the previous selection and two empty keycaps. The [options menu](https://github.com/VictorKildahl/cra/issues/374) leads to the extension key editor. Additional actions in this project remain assignable under More Shortcuts. The gesture and tab ordering controls use the labels observed in the 1.177.0 Settings strings.

The red recording chip in the 688 × 654 capture changes color in roughly 0.15 s. Subsequent peaks in the tint above the chip near 8.4 and 9.6 s give a 1.2 s period. The wave expands about 4 pt on each side and fades out by 0.7 s. Its first half-second pause restarts on pointer entry or exit, even with no change in the held keys. Reduced motion keeps the solid outline without the moving ring.

The [dark desktop recording](https://github.com/VictorKildahl/cra/issues/2156) shows red accent keys, dark shortcut fields and a raised toolbar selection. The smiley moves independently of its key. The eye and mouth poses follow measured centers, heights and rotations in the recording. It starts moving around 0.92 s, blinks twice, winks around 2.98 s and settles at 3.30 s. It runs on the first two visits per Settings window unless motion is disabled. The recording and the earlier blue-tinted screenshot differ. Using neutral grays on a dark desktop and the tinted dark surface when the desktop is light is an inference. The toolbar simulates the glass finish in CSS. Comparing that recording with the [2× selected Account tab](https://github.com/VictorKildahl/cra/issues/2158) gives a narrow highlight on both rims and a darker edge on each side. For the neutral dark window on macOS 27 we measure about 33 in the toolbar, 58 in the middle of the selection, 102 on the first row and 100 on the last row. The test measures the rendered pixels at one point per strip. AppKit supplies the standard toolbar symbols when available. Their ink fits the measured 24 pt cells. The account, Arc and Max drawings are independent vectors.

The [Use Both recording](https://github.com/user-attachments/assets/3f47f061-d8fc-499d-bc85-be1c34d82821) shows “Show/Hide Sidebar” in Shortcuts. The hint uses just the next action, starting 18 pt down on a page with no toolbar. The main 46 pt strip and the 37 × 27 pt keycap for ⌘S spring in together. The separate 111 × 19 pt button appears about 500 ms after the hint starts. It opens the action with the list unfiltered. Its light colors, the hint timeout and the placement below a Developer Mode bar are inferred. The [report accompanying the recording](https://github.com/VictorKildahl/cra/issues/2135) supplies Prefer Websites for Preferences, whose label is in the application menu in the disk image.

[The interaction recording](https://github.com/user-attachments/assets/04e35b18-7430-40bd-a243-cca18548ed2b) shows modifiers replacing the illustrated keys while the small binding stays visible, Space names in alphabetical order, edited rows at the top, warnings on all three actions sharing Control-2 and a roughly 434 ms shake on selecting a conflicting binding. The recording shows Add Split View set to Use Both and Space jumps, Capture Full Page and Portrait set to Prefer Websites. The main app's menu strings include both single and multiple conflict removal. The recording does not show which shortcut fires while two are assigned. This build takes the first saved custom assignment, then the default, and only registers an accelerator for the active command. Changing or clearing one assignment restores the next in line.

## Tab switcher

On a [fresh launch](https://github.com/crabrowser/cra/issues/1576) the switcher stays closed until there is another tab to switch to. A restored page counts once displayed. Older Today tabs and Pinned Tabs remain available from the sidebar and Command Bar. The switcher uses this window’s visits across Spaces, including tabs opened in the background and fresh duplicates. It keeps visits when an idle page frees memory. Restoring a sidebar resets this list.

Control-Tab crosses Spaces, opens on the previous tab and switches immediately on a short tap. The [1.177 recording and 2× screenshot](https://github.com/VictorKildahl/cra/issues/1526) show two cards on a dark Space. At Retina density the two-card panel spans 791 × 380 px. The thumbnail starts are 56 and 419 px from the left edge, the icons start at 60 and 423 px, and the second highlight spans 364 px. The first screenshot is 315 px wide, the second is 316 px wide. Both are 210 px tall and start 24 px inside the tile. The frame and first image use independent horizontal rounding so text and the moving cards keep their natural size. Standard density and the wider panels use a 182 pt pitch and 158 × 105 pt thumbnails. The 16 pt icon starts 129.5 pt down. The panel, inner rim and selection measure close to #191818, #4d4d4e and #373737. Imported Spaces keep their light and dark semantic hover colors when available. Otherwise the switcher estimates the selection from the Space’s tones. The light materials remain estimates.

The keyboard position stays separate from a hovered card, as in [the keyboard comparison](https://github.com/crabrowser/cra/issues/2320) items 11 and 12. Return keeps the switcher open. Releasing the modifier activates the highlight. A [follow-up recording](https://github.com/crabrowser/cra/issues/2473) shows W with the held modifier closing the selected page. In the 2610 × 1680 recording the panel shrinks and recenters between frames 29 and 30. The second card’s image moves from x = 1342 to 1024 px. It has 204, 78, 25, 2, 1 and 0 px left to travel after 25, 58⅓, 100, 133⅓, 166⅔ and 208⅓ ms. The browser interpolates these samples with a continuous velocity. The selection stays still. A sixth tab, described in the report but absent from the capture, enters from the right.

At 2×, a half-point of padding can disappear when the renderer rounds a button before painting. The browser retains this half point as a translation. The test checks the physical thumbnail crop at both scales, and the 2× capture includes the single dark outer pixel and the inset hairline.

At 2× the two labels in the 1.177 screenshot begin on pixel row 330 in the cropped panel with a 16 pt icon on their left. The type-sample workflow compares both the narrow and the wider title with that same crop. The letters use a tighter setting than ordinary tab names.

The [timing and Split View observations](https://github.com/VictorKildahl/cra/blob/main/docs/arc-reverse-engineering.md#tab-switcher-arc-1170-27-oct-2026-live-100-fps-region-recordings--1-stills) put the opening delay between 180 and 260 ms. This build uses 195 ms. Each split uses one card, a 4 pt gutter and one icon under each pane. The last 40 page thumbnails are kept in memory per workspace. They come from document surfaces. A tab that hasn't drawn a frame can have an empty thumbnail. The 1× and 2× test checks the position, selected fill and top-aligned crop after scaling.

## Tab history and alternate keys

Arc 1.177's MainMenu lists Cycle Tab Backward and Forward as ⌃⌘← and ⌃⌘→. The implementation follows visits in one window, independently of the Control-Tab switcher and the page history. It skips closed tabs, follows a tab into a new Space and cuts off the forward branch after a new selection. The order policy and 256-visit in-memory limit are implementation choices. Outside macOS use Control-Alt-Shift with an arrow.

The Shortcuts list distinguishes alternate bindings from the main ones. For Back and Forward, the Command-arrow alternates defer to website editing by default. The bracket bindings prefer Arc. Open Command Bar has a spare binding and Developer Tools also supports ⌘F12. The relative focus actions wrap within a Split View and start unassigned. The Move actions still reorder the panes. The macOS menu supplies Paste and Match Style, Exit, Hide and Minimize. Find and Replace is visible but inactive on websites in the reference menu observations.

## Cast

[Arc's page, video and View menus and the chooser measurements](https://github.com/VictorKildahl/cra/blob/main/docs/arc-reverse-engineering.md#cast-and-a-calls-tab-menus-arc-11741-2122-nov-2026-victors-arc-blank-window-hid-right-clicks) place a 320 × 176 pt dialog at the top center of the web contents. The tab context menu omits Cast. Chromium's [dialog](https://chromium.googlesource.com/chromium/src/+/refs/heads/main/chrome/browser/ui/views/media_router/cast_dialog_view.cc) uses 56 pt receiver rows, a disabled Sources button until a receiver is available and a [three-second initial search](https://chromium.googlesource.com/chromium/src/+/refs/heads/main/chrome/browser/ui/views/media_router/cast_dialog_no_sinks_view.h).

The sender implements the [Open Screen streaming protocol](https://chromium.googlesource.com/openscreen/+/refs/heads/main/cast/protocol/streaming_session_protocol.md). It supports directly attached, IPv4 video receivers on the standard service port that can sign a SHA-256 challenge. It verifies the device chain and a signed revocation list when supplied. The [public Cast trust roots](https://chromium.googlesource.com/openscreen/+/refs/heads/main/cast/common/certificate/) and their license are in `assets/cast`. They apply only to Cast. The browser negotiates VP8 up to 1280 × 720 at 30 fps and stereo Opus for tabs, with per-track encryption, RTCP clock mapping, loss feedback and bounded retransmission. Screen capture requires an explicit monitor selection.

The integration fixture builds an isolated main process with one local receiver, disposable certificates and no multicast traffic. It captures a moving page and test tone in Chromium, decrypts packets on loopback, decodes the image and sound, and verifies that both tracks end. The production build has no test receiver or test certificate. No physical Chromecast or TV has been verified. Audio-only speakers, groups, cloud discovery, access codes and proprietary receiver apps are outside this implementation.

A site-initiated presentation adds a line naming the site and increases the height to 196 pt. The browser follows Chromium's [web URL presentation model](https://chromium.googlesource.com/chromium/src/+/refs/heads/main/components/media_router/common/providers/cast/cast_media_source.cc). A separate browser context renders the presentation. This implementation supports secure top-level callers, same-origin presentation pages and messages up to 64 KiB of binary data or 65,536 text characters. Reconnect works for the current live link. Closing the link ends its receiver. Escape reports NotFoundError when no device can show the page and NotAllowedError when the user declines an available route.

### Sync Sidebar

The [macOS release notes](https://resources.arc.net/hc/en-us/articles/20498293324823-Arc-for-macOS-2024-2026-Release-Notes) describe the Account setting and Turn On control on February 8, 2024, desktop sync on March 21 and the scope of Spaces and pinned and active tabs on April 18. The downloaded Mac app labels its key “Your Recovery Card” and includes fields for sync status and synced tab count. The [sunset FAQ](https://resources.arc.net/hc/en-us/articles/44413577819159-Arc-Sunset-Frequently-Asked-Questions) describes the end of Arc’s hosted services.

Arc Rebuilt uses an independent opt-in folder protocol, an original printable card and a per-device encrypted checkpoint. It has no access to the service, account credentials or key material used by Arc. The merge dialog, incoming change review, offline conflict behavior and retention rules are design choices for this implementation. See [Sidebar sync](privacy.md#sidebar-sync).

A [report about file-provider wakeups](https://github.com/VictorKildahl/cra/issues/2224) prompted a check of the folder fallback in this build. Only a focused regular window or Settings starts the timer. Folder change notifications and edits can still reach a background window. The foreground timer tests simulate one hour away, switches between windows, idle time and a missed notification. The two-app browser test verifies background updates and review when a remote deletion would affect a live document.

## Video Picture in Picture

The [four Retina crops in issue 246](https://github.com/VictorKildahl/cra/issues/246) show Arc at 224, 277, 396 and 801 points wide. [Measurements on Arc for Mac](https://github.com/VictorKildahl/cra/blob/main/docs/arc-reverse-engineering.md#picture-in-picture-24-oct-late-evening) include the window limits, 10-point inset, 33% shade and its 200 ms fade, plus a 5-point progress bar with 15-point drag area. Moving the pointer 60 points above the scrubber halves the sensitivity, down to one sixteenth. The [gesture report](https://github.com/VictorKildahl/cra/issues/886) distinguishes lifting the fingers from a flick that begins momentum.

[An autoplay report](https://github.com/VictorKildahl/cra/issues/2210) prompted a check of what happens when a player replaces its video element between episodes. With a detached element and an unloaded stream Chromium can continue to report that discarded element as the Picture in Picture source. Automatic sessions watch for this case. A live detached stream stays open, and a late event from a previous video cannot clear its successor’s automatic status. The browser checks use a local canvas stream and replace the video and URL both with and without an explicit exit. They do not test subscription sites or DRM.

The window starts with the video element’s displayed width constrained to these limits. Screen placement and a corner throw use logical points. The exact initial width and spring tuning are estimates. The Mac player reserves the top 30 pt for [Chromium’s native origin indicator](https://github.com/chromium/chromium/blob/156.0.8078.129/chrome/browser/ui/views/overlay/video_overlay_window_views.cc). Chromium controls when that label is visible. The custom controls use the same host as an accessible name and avoid drawing a second copy over it. Keyboard navigation reveals the focus ring. Site-owned Document Picture in Picture and embedded players can have different controls. The overlay does not change Chromium’s media trust policy.

`pictureControls.spec.ts` exercises the four reference widths plus the skip-button threshold, the origin clearance and the pointer and keyboard controls. `media.spec.ts` checks real video playback, the native widget relationship on macOS, returning to the source, and the player in the sidebar.

## Interactive Picture in Picture

Arc’s [2023 release notes](https://resources.arc.net/hc/en-us/articles/20498377604887-Arc-for-macOS-2023-Release-Notes) describe a resizable Google Meet window with meeting controls. [Later updates](https://resources.arc.net/hc/en-us/articles/20498293324823-Arc-for-macOS-2024-2026-Release-Notes) include chat. Sites can supply these controls using [Document Picture in Picture](https://developer.chrome.com/docs/web-platform/document-picture-in-picture).

Electron 45 exposes this API but rejects the window disposition Chromium uses to open it. A compatibility layer uses a sandboxed, same-origin blank window for the site's real DOM and event listeners. The browser owns the 32 pt strip above it, the origin label, Back to Tab and Close. Manual requests require transient activation in a visible top frame. The site's pop-up setting still applies. Back selects the original document even after switching tabs. The `enter` event is synthetic. Geometry, site compatibility and gestures may differ from Arc. The tests exercise a local call interface without joining a live meeting.

The [Arc 1.173 drop measurements](https://github.com/VictorKildahl/cra/blob/main/docs/arc-reverse-engineering.md#picture-in-picture-24-oct-late-evening) put a 400 pt document released beyond the right edge of a 1728 pt screen at x = 1318. The same window dropped beyond the left edge lands at x = 10. Y is unchanged in both cases. Document windows follow a straight spring back from the crossed edge with an estimated decay rate. Reduced Motion skips the slide. An actual move saves the display and relative position for regular windows. The size is local to that tab and origin. On Mac, two-finger movement uses the top strip to leave scrolling within a chat to the site. Pinching uses the gesture location. Automated tests supply a native drag boundary and observe the window, database and Incognito behavior. Physical gestures still need a Mac trackpad check.

For automatic handoff the site must already have permission, be using a microphone or camera, and handle the [Media Session action for automatic Picture in Picture](https://developer.chrome.com/blog/automatic-picture-in-picture). Switching away offers the call a one-use request with reason `contentoccluded` for up to one second. This does not activate the rest of the page. Returning or ending capture dismisses that automatic window. The switches in the site card and Advanced settings control this behavior. Chat and meeting controls depend on the site's own interface. Tests use synthetic devices, and live Meet compatibility remains unverified.

## Hovering over Library

The [close-up of the Library button](https://github.com/VictorKildahl/cra/issues/608) and [additional dark-sidebar recordings](https://github.com/VictorKildahl/cra/issues/1747) show separate motion in the five-point star, dot and triangle. We draw all three above an open box with a 4 × 2 pt slot. Inside the 32 pt hit area the star follows a sampled spring and the other shapes disappear, change size and come back. We approximate the glow, reversal and the temporary dimming after a brief hover. The 1× version snaps the lip and pieces independently. The browser test freezes the exchange at 160 ms, checks the slot at its edges and repeats with reduced motion.

The [download and hover recordings](https://github.com/VictorKildahl/cra/issues/1747) show four rows on a 56 pt pitch. A live 20 pt progress disc at the Library button grows to 24 pt and moves along a curved 150 ms path into its row. It comes back on exit until the transfer finishes. The finished thumbnail is dismissed after viewing the list or after a 30 s hold. Its disappearance uses a 45° counterclockwise turn over 150 ms and a 250 ms rebound. The recording shows a slight pause between reaching the lower bar and closing. Four crossings took about 537–578 ms from the last frame over the button to the fade. We use 480 ms of extra time there, plus the ordinary 70 ms leave delay.

A click starts the flight once the save path is available. Direct navigation gets only the badge. We infer intent using Chromium's user gesture and the most recent primary press in the initiating page. Inline cancellation, pause and resume in the context menu, interrupted transfers after a restart, and overlap with Tidy Downloads use local behavior. The drag preview captures the highlighted 48 pt row, limits capture to the four positions on the shelf and cuts transparent continuous corners before handing it to the OS. A 1× and 2× fixture inspected the image submitted to Electron. Finder's final cursor alignment still needs a physical drag check.

The Mac Library asks for the file's system icon. On a fresh login the service might stall. After 300 ms the browser uses ImageIO to decode one of the system’s built-in 64 px document or folder icons, with AppKit symbols as a final fallback. It waits a minute before asking the unavailable provider again. Fallback icons cannot show per-file custom artwork. In the tray, a Quick Look preview can take the icon’s place for a supported browser download.

[Arc 1.177 observations](https://github.com/VictorKildahl/cra/issues/1747) include recently changed files and folders from the top level of Downloads. A folder gets one row, Chromium’s unfinished files are omitted, and Safari’s .download and Firefox’s .part files appear. The implementation keeps the newest row nearest the pointer and measures age using modification time. A 12-hour-old file appeared in Arc. The 24-hour limit here is an estimate.

The separate per-Profile opt-in, first-hover scan, temporary references and restricted Open action are local implementation choices. Browser downloads, recent screenshots and outside items share one hover list. The tests use disposable files to check ordering, revocation, duplicate suppression, replacement, removal and the distinction between the hover list and download history.

### Returning to a tab outside the viewport

The [offscreen tab recording](https://github.com/VictorKildahl/cra/issues/1747) shows the 28 pt pale disc, 5 pt between its edge and the divider, and a dark arrow with a 10 × 12 pt ink box. Its three measured diameters are about 28, 30 and 26 pt. The tooltip follows the tab title, including late title changes. On release the control disappears immediately. The 200 ms scroll can be interrupted. AppKit supplies the arrow where available, with a vector fallback elsewhere.

### Update notice in the sidebar

[The recording above](https://github.com/VictorKildahl/cra/issues/1747) has a 24 pt update pill below Now Playing. At full size it has a 24 pt header, a 32 pt checkbox area and a 24 pt action inside 8 pt insets. The light passed across the action at roughly 25.3, 29.3, 33.3 and 37.3 seconds. Its offset along opposite edges puts the center of rotation at the top of the button. We approximate it with a soft band and a dimmer center, tinted by the current Space. Its hue and starting angle vary between recordings. The panel and player sit behind the same shade when recent files appear.

In [the 263 pt sidebar recording](https://github.com/VictorKildahl/cra/issues/2206), hover began at 16.835 s and the title started moving at about 17.15 s. Fitting the title’s path gives a 352 ms spring period with 0.716 damping and an overshoot of 2.6 pt. The return uses 226 ms and 0.897 damping. The center of the remaining space tracks the checkbox and button as the panel grows from 24 to 88 pt, keeping the bottom 58 pt from the window’s lower edge. The test checks the intermediate positions on both paths, and the keyboard path with reduced motion.

The control here reads **Automatic Checks**. It only controls the optional daily query to GitHub. The action shows the build number and opens the manual update window. These builds have no signing identity for unattended updates.

### Incognito window

The [Incognito clip](https://github.com/VictorKildahl/cra/issues/942) shows a 247 pt wide location field at y = 44 and a selected row at y = 168. Accounting for the 4 pt horizontal and 2 pt vertical crop gives a 263 pt sidebar with a 46 pt title bar. The eye and text are centered at y = 108, New Tab at 147 and the active row at 188. The near-black background measures around RGB (14, 15, 20) and the selected fill around (52, 53, 58). The eye uses an AppKit symbol where available. Color and type estimates include video compression.

The test opens a real private window from the keyboard, resizes the sidebar, measures its rows, checks the three Library sections, then clears and restores a tab. Media in the private Library has its own empty view. It never requests local folder listings.

## Library Media

The first visit uses the heading and explanatory text from Arc 1.177.0’s HomeButton module. Its asset catalog gives the light and dark card colors (#ffffff and #131418), text (#704067 and #e1cede), Display P3 gradient endpoints (#0047ff and #ff9999), and the translucent Preview toolbar fill (#f8f8f8 or black at 66%). The illustration is original. The folder controls and privacy copy explain the local implementation.

[Measured grid and preview](https://github.com/VictorKildahl/cra/blob/main/docs/arc-parity.md#library-measured-arc-11721-victors-arc-8-nov-2026) place two 132 pt tiles 16 pt apart with 12 pt insets and an 8 pt row gap. At rest each picture fits inside 106 pt with a white 4 pt rim. On hover the rim grows from 114 to 120 pt over 100 ms. An image expands from that frame over 210 ms to a 77% × 75.5% panel with a 46 pt header, 15 pt picture inset and a blurred duplicate behind it. Dismissing the preview takes 160 ms and targets the most recently viewed thumbnail. The desktop test samples the final frame after an arrow-key move and checks keyboard focus, early dismissal, video playback and Reduce Motion. The easing and badge hold are estimates.

The [second horizontal swipe recording](https://github.com/VictorKildahl/cra/issues/942) shows the arrow at x = 141 pt as the Media grid slides underneath it. At 1.99 s the second thumbnail sits under the arrow but the first one has already expanded. At 5.65 s the leading rim of that same thumbnail has moved from x = 130 to x = 179. Its height stays 120 pt and the passing Archive control stays unlit. During a swipe the grid and rail use their open positions for hover. Moving the pointer, canceling the gesture or finishing the slide restores normal tracking. The desktop test includes the asynchronously arriving pictures during reveal.

The Mac thumbnail test uses an 864 × 576 PNG and checks for a 320 px thumbnail followed by the original 864 px preview. Image I/O reads the same validated file descriptor on a worker. A supported image can also stream directly to Chromium if the decoder returns no thumbnail. Videos use the first playable frame including on macOS.

[The December 10 side-by-side check](https://github.com/VictorKildahl/cra/issues/1468) puts the first-use gate before system screenshots join recent downloads. Mac tests set a binary property-list screen-capture attribute on a generated picture inside an isolated test folder. The remaining checks use temporary folders and a generated VP8 clip to cover file arrivals, folder switches, previews, video playback, access from an ordinary website and revocation. A physical Mac’s folder-consent flow and all third-party screenshot utilities have not been verified.

## Page magnification

[Mac observations on Arc 1.174.3](https://github.com/VictorKildahl/cra/issues/856) show a percentage in the upper right. The [Blink presets](https://github.com/chromium/chromium/blob/156.0.8078.129/third_party/blink/common/page/page_zoom.cc) use the full 1/3 and 2/3 factors with 33% and 67% labels. The notification responds to a click by disappearing while leaving the new magnification in place. Subsequent changes bump the existing notification for 200 ms and restart the 4.85 second hold. The full-size browser and Little Arc have different insets.

The same notification surface uses the current Space’s raw light or dark color stops. [December 14 measurements](https://github.com/VictorKildahl/cra/blob/main/docs/arc-reverse-engineering.md) support the HSL adjustments in Display P3 and the white 30% backing under the 80% fill. The background tab action focuses its page and leaves the notification up until the normal timeout.

Arc 1.178.2’s English Chromium resources label **Page zoom**, **Zoom levels** and **Remove zoom level**. The settings path in its packaged resources is `content/zoomLevels`. The shortcut from Appearance is a convenience in this build. The switch reads Chromium’s [partition preferences](https://github.com/chromium/chromium/blob/main/chrome/common/pref_names.h) for default and per-host zoom. Chromium represents a factor as 1.2 raised to the saved level. One hostname can have several origins. Changing magnification crosses port and scheme boundaries within a Profile, while permission changes remain specific to an origin.

A synthetic pinch in Chromium checks temporary magnification, sidebar position, page layout and the return to normal scale on navigation. The one-to-four-times pinch range is an implementation choice. The optional legacy webview backend shares a viewport with the browser frame and leaves pinch off. Physical Mac trackpad feel remains unverified.

A magnified document has a smaller, movable visual viewport over its original layout. Capture, Zap and the selector picker hit-test in document coordinates. Link previews, Peek and nested frame menus map visible bounds back to the current page pane. A Live Capture remembers the original layout size and CSS crop so its responsive page does not reflow to the size of the magnified selection. The checks combine 110% page zoom with an off-center pinch. The frame menu fixture also scales the outer frame to 125% with CSS and verifies a pixel from the nested image.

## Protocol handlers

The English resources in 1.178.2 identify email and web calendar links, with separate questions for the first provider and for replacing an existing one (37931–37934). The settings view and router (20515–20516) put **Protocol handlers** under **Site settings** at the top-level `/handlers` path. The provider menu contains **Set as default** and **Remove**. Blocked sites have a separate list.

The web bridge implements registration and unregistration for trusted top-level web origins. Only the active regular page can prompt. The receiving address must be a same-origin template and the final address is checked again after substituting the serialized link. The [Chromium preferences](https://github.com/chromium/chromium/blob/main/components/custom_handlers/pref_names.cc) and [handler fields](https://github.com/chromium/chromium/blob/main/components/custom_handlers/protocol_handler.cc) distinguish ignored, registered and policy handlers. The switch brings over site blocks and up to 64 inactive website providers and blocks combined per Profile. A user must choose a default locally.

## PDF documents

In the 1.178.2 image, the settings resources (20515 and 20516) bind the two PDF radio buttons to `plugins.always_open_pdf_externally` and register `content/pdfDocuments`. The English resources include the description (5891), **Download PDFs** (5892), **Open PDFs in $AppName$** (826) and the page title (38249). The switch imports the boolean per Profile.

For top-level HTTP and HTTPS documents served as `application/pdf`, **Download PDFs** turns an inline response into a download while preserving the original body, filename parameters and site policies. A test server verifies one POST for a generated PDF, the exact saved bytes, the filename, an ordinary HTML page ending in .pdf and a return to the inline viewer. Downloads initiated by the server stay downloads. This choice leaves embedded resources, range requests and local files alone.

## Local documents

The [Arc field notes](https://github.com/VictorKildahl/cra/blob/main/docs/arc-reverse-engineering.md) describe local HTML in the Command Bar, a file-based movie in Little Arc, and Picture in Picture over a local video. Arc Rebuilt keeps ⌘O for promoting a page into a Space. It adds an Open File action to the Command Bar and asks for confirmation in a file picker when the input is a path. This is a deliberate difference from automatic navigation to typed file URLs.

The desktop tests exercise both page hosts. They use a generated video through the Finder event handler and a locally printed PDF through the Chromium viewer. A check on the captured pixels checks that the viewer painted the printed page. Finder registration and physical drags need testing on a Mac with the app installed.

## Task Manager

[Arc’s troubleshooting instructions](https://resources.arc.net/hc/en-us/articles/19335714372759-Troubleshoot-or-Report-a-Problem-in-Arc) describe picking a tab by memory use and ending its process. Arc 1.178.2’s Mac menu shows **Open Task Manager** without a shortcut. [Mac observations](https://github.com/VictorKildahl/cra/issues/855) identify the Chromium window. You can assign Shift-Escape in Shortcuts. Escape still cancels recording.

This is an independent reconstruction of the [Chromium view](https://github.com/chromium/chromium/blob/main/chrome/browser/ui/views/task_manager_view.cc) with its [layout metrics](https://github.com/chromium/chromium/blob/main/chrome/browser/ui/views/chrome_layout_provider.cc) and [column defaults](https://github.com/chromium/chromium/blob/main/chrome/browser/ui/task_manager/task_manager_columns.h). The preferred 640 × 270 pt contents get a separate footer. The header uses a 4 pt inset, 50 pt category tabs and a 160 × 36 pt search field. The first category is Tabs & extensions and the initial sort is descending CPU. The filter clears selection across categories and retains it across searches that still include the selection. The table supports multiple selection, column resizing, custom columns and docking above other windows. The Mac version alternates row colors. Exact colors, row pitch and footer height are estimates.

Each row represents a running process. Double-click or press Return to focus a tab. Ending a task is available to a tab with its own renderer. Browser services, other workspaces and shared processes are protected. The process is rechecked before termination. The stopped tab remains in place and Reload reuses its navigation history. An older saved `arc://tasks` page uses the same table. Extension workers and Chromium’s internal memory counters are only partly visible to Electron. See the [measurement limits](privacy.md#task-manager).

## Developer Tools

The [Arc field study on DevTools docking](https://github.com/VictorKildahl/cra/blob/main/docs/arc-reverse-engineering.md#devtools-docking-arcs-way-25-oct) identifies Chromium's dock, drag divider and device toolbar. [Chromium 159’s window controller](https://github.com/chromium/chromium/blob/159.0.8154.107/chrome/browser/devtools/devtools_window.cc#L1003) and [desktop entry point](https://github.com/chromium/chromium/blob/159.0.8154.107/chrome/browser/devtools/devtools_window_views.cc) distinguish inspection from toggling. Opening a panel while tools are closed selects it. A toggle closes a docked inspector and brings a floating one forward. Inspect leaves the tools open. [Closing a detached inspector](https://github.com/VictorKildahl/cra/issues/2150) uses the focused Chromium widget. The regression test checks the same tab, page instance and unsaved state after Close. A [second close path](https://github.com/crabrowser/cra/issues/3061) uses the detached window’s own red button on Mac and the Chromium frontend on other systems. The test visits a different tab, returns to the edited page and checks that neither page has an inspector.

Browser, Little Arc, Blank and Incognito windows put the page and inspector inside one rounded native view. The Chromium frontend chooses the side and remembers the split. In a 786 × 580 test pane, a fresh profile left 231 × 580 for the document on right or left docking and 786 × 280 on bottom docking. These vary with the user's preferences and window size. The fallback webview host uses detached tools.

### Little Arc keyboard shortcut

The first switch in the [Links capture](https://raw.githubusercontent.com/kKr1Xx/cra/pr-images/settings-window/arc-light-links.png) enables ⌥⌘N from any app. Fresh installed Mac copies request this key. Existing settings are preserved and development copies start with the switch off. Editing the shortcut releases the current key before recording. The menu and desktop use the same winning binding. A conflict with another application leaves the local binding intact and turns off global registration.

[The Mac listener in the bundled Chromium version](https://github.com/chromium/chromium/blob/156.0.8078.159/ui/base/accelerators/global_accelerator_listener/global_accelerator_listener_mac.mm) observes keyboard layout changes and uses a fixed physical key when the character is absent. That fallback may differ from the user's preferred Latin layout. The test uses a disposable display to check registration, editing, restart and removal. On Xvfb a separate test routes the chord to the test desktop while the browser is hidden. It checks that only a new, empty Little Arc opens. The tests do not switch a user's input sources.

### Little Arc destinations

[Option–Command-clicking a sidebar tab](https://github.com/VictorKildahl/cra/issues/2161) opens its current address in a separate Little Arc. The original selection, draft and page stay in place. This also applies to a clicked split pane, which is an inference from the single-page behavior. The Option–Command link preference controls the gesture. In Incognito, the app asks before sending the address to a regular window because it can enter regular browsing history. This additional confirmation is a privacy choice.

[The three-window test on Arc 1.171](https://github.com/VictorKildahl/cra/blob/main/docs/arc-reverse-engineering.md#sending-a-little-arcs-page-to-a-space-arc-1171-2-nov-2026-issue-92) separates a link's browsing Profile from the Space named by Open in. The latter refreshes when Little Arc becomes key. The most recently focused window showing that Space wins, including one that needs to be restored. The last regular window switches Spaces if necessary. Control-number shortcuts leave the Little Arc alone.

For same-Profile moves we retain Chromium's running page, form, navigation and JS state across the change of native parent. This is an implementation choice. A cross-Profile destination gets a fresh navigation after a possible leave-site check. Local documents stay with the Profile that chose them. Tests use real window focus, inspect the Tabs menu and compare the original and receiving Chromium identifiers. A second test sets a cookie and an unsent note, cancels a move across Profiles, then verifies neither value arrived after accepting the retry.

### Little Arc toolbar and picker

The [HTTP strip](https://github.com/VictorKildahl/cra/issues/330), [window buttons](https://github.com/VictorKildahl/cra/issues/329), [tooltip crops](https://github.com/VictorKildahl/cra/blob/main/docs/screenshots/little-window-vs-arc.png), [Space picker](https://github.com/VictorKildahl/cra/issues/331) and [light and dark readings on Arc 1.174.3](https://github.com/VictorKildahl/cra/blob/main/docs/arc-reverse-engineering.md#little-arc-24-oct-night--cras-little-windows) set the measurements. The 30 pt pill starts at (83, 8), the 22 pt HTTP tile at (87, 12), the last button ends 7 pt from the right and web content starts at y = 46. The toolbar follows app appearance. Gradient interpolation and grain between sample points are estimates. The browser draws its own subdued window buttons in this window only, with native minimize, close and full-screen actions.

The destination menu opens at a 4 pt inset with a 244 pt width and 46 pt search and selection rows. Its viewport stops at 350 pt. The most recent Space comes first. The keyboard keeps its selection visible even in a long list. The tested menu also shrinks to a single match and the 64 pt empty state. A single Space hides the chevron.

### Little Arc Profiles

[Little Arc Profile evidence](https://github.com/VictorKildahl/cra/blob/main/docs/arc-reverse-engineering.md#little-arcs-profile-arc-1171-4-nov-2026-issue-172-swift-metadata--strings--assets) and the 1.177.0 ProfilesUI strings inform the chooser and its disclosure. The incoming link's hostname, without `www.`, is the key even when that link redirects. A remembered Profile uses the most recently used Space when it matches or the first matching Space in sidebar order. The 22 pt indicator, confirmation title and reload choice on the initial history entry are estimates. Tests send a link through the native open-url event, follow a redirect between distinct local hosts, inspect the old and new sessions, and repeat after relaunch.

### Blank Window transfers

[The Arc 1.172 and 1.174.2 drag observations](https://github.com/VictorKildahl/cra/blob/main/docs/arc-reverse-engineering.md#blank-window-and-dragging-a-tab-out-arc-1172-6-nov-2026-219-220-offline-arc-on-a-fake-home-ax--2x-window-captures) distinguish moving a Today tab from copying a pin. The new standalone window uses the tab's Profile, centers on the release point, and stays 20 pt inside the display’s work area. With overlapping receiver windows, the implementation gives a floating window priority and then uses focus order. This is an estimate of native stacking order.

Tests follow Chromium page identities through both moves, including a split and a live background tab. The same document keeps its JavaScript, edited fields and unload handler. The receiving window gets a new control token. A different Profile opens a fresh document after any unload prompt. A copied pin keeps its original page in the source window.

### Little Arc size and opening

[Measured Little Arc motion](https://github.com/VictorKildahl/cra/blob/main/docs/arc-reverse-engineering.md#little-arc-24-oct-night--cras-little-windows) initially suggested a 120 ms entrance, a fixed page layout, no opacity ramp and a saved size. The first implementation estimated the starting width at up to 88 pt. The updated spring measurements appear under 0.62.0. The 790 × 610 pt initial size remains an estimate. The pointer origin is clamped to the new surface. The Mac animation applies one transform to the layer containing the controls and page. It skips the transform if either the app or OS requests reduced motion.

[Full-screen observations](https://github.com/VictorKildahl/cra/issues/186) and [the black background case](https://github.com/VictorKildahl/cra/issues/277) informed the native window choice. The Mac host uses a nonactivating panel at regular level with auxiliary full-screen behavior. It requests primary status only to enter its own native full screen. The window test covers normal level, a resize in two different panels, in-place full screen on hosted Intel, retention across launch and centering on the current display. Opening from a separate full-screen Mac app on a different display still needs a hardware check.

[The December 9 Tabs menu check](https://github.com/VictorKildahl/cra/blob/main/docs/arc-reverse-engineering.md#the-o-icon-in-the-toolbar-and-tabs-menu-arc-11761-9-dec-2026) shows a Space emoji next to the ⌘O menu item. The toolbar omits that emoji. The menu draws one composed character on the Mac, or a 2× template from the same set of 56 symbols used by the picker. The short title in Settings follows the MainMenu nib. ⌘W dismisses a Space lookup and returns focus to the page.

### Desktop checkpoint, December 21

The [December 20 builds and browser tests](https://github.com/AndyTechCoder/arc/actions/runs/50690099666) cover the AppKit bridge, Chromium page hosting, menu commands, imports and onboarding at `fb27279`. Both disk images passed the bundle and mount checks. The Intel runner passed 397 unit tests, 83 preflight tests and 552 browser tests. The Linux suite passed 550 browser tests. These runs precede the following changes.

On the empty Favorites invitation, the 237 pt reference card has 5.5 pt marks and 4.5 pt gaps. Centers of the sampled edge marks were within 0.05 pt. New text measurements avoid the abrupt jump in synthesized weight above medium on macOS. The next comparison should check the optical weight of the light-on-dark caption at both densities.

[Arc's release notes](https://resources.arc.net/hc/en-us/articles/20498377604887-Arc-for-macOS-2023-Release-Notes) describe the Share Boost command. Arc 1.178.2 includes wording for signatures, optional cropped screenshots, install confirmation, the Incognito restriction and the JavaScript exclusion. The paper, heart and link animation here are independent approximations. A site can keep several versions in one Profile. Switching in Site Control, Library or the editor updates the active design. Undo restores the previous choice. The browser test checks identical preview pixels, opt-in capture, confirmation, persistence and repeat installation.

Remaining platform checks include signed distribution, physical trackpad behavior, device choosers, calls, casting to hardware and system vibrancy on real displays. There is no Arc account backend. Arc Rebuilt uses its own local storage, sharing and sync formats.

### 0.3.0 · Command Bar and Mac Dock

The [2022 release notes](https://resources.arc.net/hc/en-us/articles/20498417809815-Arc-for-macOS-2022-Release-Notes) describe Slash Space, FigJam and Replit creation, Preferences actions, split results and opening an Incognito window from the Dock. Arc's [2024 notes](https://resources.arc.net/hc/en-us/articles/20498293324823-Arc-for-macOS-2024-2026-Release-Notes) describe the sidebar accepting clicks under the Command Bar, resetting suggestions across Profiles, and updating results during Space switches. The 1.178.2 image supplies the “Switch to Split View” and Little Arc Dock captions and the provider URLs. The earlier [2023 notes](https://resources.arc.net/hc/en-us/articles/20498377604887-Arc-for-macOS-2023-Release-Notes) describe a combined show/hide choice. This build follows the later Show and Close wording.

- Search each page in a split by title or address. Check the target pane, closed parent folder, Space and field contents after switching. Check the four-pane limit when joining two rows.
- Test the Space rail, keyboard, and swipes with a selected result. This implementation clears a query and field undo when the Profile changes, to keep search suggestions local to their originating Profile. Explicitly choosing a Space result ends the search.
- Confirm the page actions available in the Command Bar and application menu agree for files, Settings pages, Easels and browser pages. Exercise the ten creation links against isolated test handlers. Verify the default New documents preference stays intact.
- Use named Undo and Redo on a tab with a draft. A cancellation must keep the same guest and undo step. Restore hidden Little Arc windows, cancel a group close and then approve it. Expect exactly one Archive entry for each unpromoted web page that closed.

Tests live in `commandActions.spec.ts`, `commandSpaces.spec.ts`, `commandSplit.spec.ts`, `windows.spec.ts`, and `unload.spec.ts`. The two Dock tests use Electron's installed macOS menu. Simulated page responses check destination selection and Profile routing. They cannot establish account-specific creation or sign-in behavior with outside services.

For a local Command Bar benchmark, run `npx tsx tests/stress/tabSearch.ts`. It builds frozen 3,000- and 20,000-tab workspaces, prepares the search index and reports median times for seven passes. The UI spreads that preparation over idle callbacks. A keystroke can finish the work sooner. Unit tests compare results during preparation, after renames, and across Profiles.

### 0.4.0 · Dragging, Split View and Profile audio

The [0.3.0 installer run](https://github.com/AndyTechCoder/arc/actions/runs/50922716507) built both Mac images at `543b5bb`. The Intel host verified both app signatures, then launched the Intel build on the mounted volume and from an installed copy after ejecting it. The two welcome captures matched. The comparison with the 1280 × 800 reference gave 99.05% overlap for the headline mask and 99.16% for the arrow button mask, with a mean absolute difference of 3.51 per color channel out of 255 across the window. This comparison measures a single screen. The runner for the longer Mac browser suite lost its connection. That suite now runs in two independent jobs.

[Arc’s 2022 notes](https://resources.arc.net/hc/en-us/articles/20498417809815-Arc-for-macOS-2022-Release-Notes) describe dragging tabs between windows. The [2023 notes](https://resources.arc.net/hc/en-us/articles/20498377604887-Arc-for-macOS-2023-Release-Notes) cover text drops and muting individual split pages. The [later release notes](https://resources.arc.net/hc/en-us/articles/20498293324823-Arc-for-macOS-2024-2026-Release-Notes) specify that dropping into a closed folder leaves it closed.

The receiving window measures its own sidebar using the screen point, window content bounds and zoom. It reports a destination anchored to an item. On release the browser checks that the folder, slot and Profile are still available. The destination can show the insertion line while inactive. Tests cover two windows, a live form, a closed folder, undo, cancellation, mixed documents and shortcut files. Local Linux checks also used desktop pointer events to drag a link from Chromium and to move a live document between windows.

Pane order, split weights and active page travel together. Reordering starts after 5 points of movement and the settle lasts 218 ms with motion enabled. Divider keys step by 8 or 40 points. These are implementation choices. Arc 1.178.2 identifies both all-tab audio commands. The scope here is loaded pages in the current Profile across normal and Blank Windows, including background split panes. Private windows are isolated. A site’s own sound preference still applies.

A reset of 350 dormant nested pins produces a single patch notification without loading a web page. A live pin uses Chromium navigation so the site can ask to keep an unsent draft.

### 0.5.0 · Large workspaces, window buttons and editable Easels

When a Space has more than 128 visible entries, the sidebar lays out the full scroll range and renders rows around the viewport. It also keeps rows needed by drag, rename and keyboard navigation. At the observed 41-point pitch, a nested list of 3,003 visible rows measured 123,261 points both ways. A local Linux desktop run had 38 rendered rows after the change. Search and keyboard traversal still reach the entire tree. Saving uses blocks of 128 rows, yielding between blocks and replacing the same JSON file atomically.

Run `ARC_BENCHMARK_TABS=20000 npm run test:e2e -- largeSidebar.spec.ts --grep 'large switch benchmark'` on a desktop for a repeatable check. This opens a generated sidebar, selects nine rows and checks Chromium's location on each visit. It also chooses a row near the other end through the Command Bar and restarts. On this Linux host the last six synchronous click handlers took a median 28.5 ms at 20,000 tabs and 39.5 ms at 30,000. The separate two-frame measurement includes scheduling. Neither measures page load time. The test only asserts behavior and a bound on the number of rendered rows.

With `ARC_BENCHMARK_PRESS=1`, Playwright presses each actual row. This starts the clock at pointer-down capture and stops the first measurement when mouse-down reaches the window, after the sidebar has handled selection. A second reading includes two animation frames. Use the same input mode on both builds because a programmatic click skips the press and drag handlers.

Set `ARC_BENCHMARK_PROFILE=1` alongside `ARC_BENCHMARK_TABS` to collect Chromium CPU profiles for the six warm clicks and a series of Command Bar edits. The test writes `switch.cpuprofile` and `type.cpuprofile` in its Playwright output directory. This uses the generated workspace and local test server. Set `ARC_BENCHMARK_QUERIES=1` to run the same edits without sampling. Their timings include filling the field and scheduling two animation frames. Compare times with the same options on the same host.

Arc’s docked Mac controls were centered near (20, 24), (43, 24) and (66, 24) in the reference. At rest the dark sidebar showed approximately RGB (107, 107, 104) over (50, 50, 50). The floating controls move in with the panel. The recreation keeps the native AppKit controls for the docked state and sets their position after a visibility change. The tint and hover region are estimates.

The Arc Easel importer keeps text ranges as UTF-16 offsets. The editor, published HTML and portable JSON share a run layout for overlapping emphasis, links, lists and headings. A desktop test edits and reimports a board, follows a link and checks both copies after restart.

### 0.6.0 · Sidebar recovery and Easel previews

The 1.178.2 Mac app includes the timestamp pattern `yyyy-MM-dd-HH-mm-ss-SSS`. Switch from Arc lists up to 24 dated StorableSidebar copies, sorted by that timestamp. An intact current file wins. Automatic recovery tries up to five recent copies within a combined 96 MiB budget, then the Markdown export. A person can review another version before importing. A failed rescan leaves the previous preview and import ticket usable. These limits and the alternative separators are choices in this implementation.

`npm run test:switch -- limits --review` generates a private test folder with a million visits, 29,990 extra pins, 120,000 archived tabs and two sidebar versions. The test switches the preview three times, checks each preview identifier, imports the selected copy and verifies the new database and sidebar after relaunch. It also checks the size, modification time and digest of each source file.

Arc’s exported Easel viewer distinguishes the card’s source link from the player URL. This build retains both, the card dimensions and browser objects. A board can be viewed offline. Opening a supported player or a webpage creates a separate, temporary Chromium view inside the board. The browser test uses a local video to verify playback, navigation and teardown. A remote host can still refuse embedded playback.

The Space slide keeps the moving row selectable through its leading edge. Row actions appear after the slide. On Mac the window now checks the actual button positions after the title bar lays out. The 1× welcome title uses its vector outlines on a canvas when stationary. Retina and animated frames continue to use SVG.

### 0.7.0 · Website prompts and saved pages

The English ArcCore strings for Arc 1.178.2 give the three Mac save choices as **Webpage, Complete**, **Webpage, Single File** and **Webpage, HTML Only** (resources 10969–10971). The Mac sheet uses NSSavePanel with a pop-up to disambiguate the two HTML choices. The serializer is Chromium’s. Recheck a cancellation, an address change while the sheet is open, a save beside an existing resource folder, and each format. The [offline reader](privacy.md#local-documents) serves only captured resources. The browser test opens a saved document twice against a local origin and checks that the first request comes from clicking its link.

A synchronous website prompt shows the top-level page’s origin above its text. The tests cover early prompts before DOM readiness, the empty-string result, Cancel, a repeated prompt in the same task, suppression and a sandboxed page. Check both WebContentsView and the compatibility renderer. Native alert and confirmation dialogs still use Electron.

[Arc’s Mac text prompts](https://github.com/crabrowser/cra/issues/951) use an AppKit sheet. As of 0.27.0, an NSAlert attached to the requesting window owns the response field on Mac. The browser cancels it on navigation, close or loss of the selected page. Only the system sheet can return an answer while it is active. The field’s initial selection and edits use UTF-16 ranges, and a long question gets a scrolling text view. The isolated test fixture uses its own key window to check button clicks, typing, Return, Escape and suppression. Other platforms and local builds without the native module use the browser’s modal.

The [0.6.0 Intel build](https://github.com/AndyTechCoder/arc/actions/runs/50949582202) captured 74 views with visible resting window buttons. Their leftmost center was (20, 24) in all 74. The mounted and installed welcome captures matched exactly at 1280 × 800. The title and Continue masks overlapped the Arc reference by 99.06% and 99.16%. These measurements describe the sampled views only.

### 0.8.0 · Mac labels and browser extensions

The [0.7.0 measurement run](https://github.com/AndyTechCoder/arc/actions/runs/50956832262) captured 100 combinations of weight and tracking per sidebar label. On the 263 pt reference at 1×, the selected “Example Domain” sample covered the same 106 px width as the target and reduced the root mean square intensity error from 11.93 to 9.28 on a 0–255 scale. The Space name, New Tab and build notice also have separate 1× adjustments. The 2× styles are unchanged. These are measurements of the samples. Recheck the live controls with `sidebarDetails.spec.ts` after a macOS font update.

In the [0.8.0 Mac capture](https://github.com/AndyTechCoder/arc/actions/runs/50964149064), the live tab title measured 8.99 and the notice improved from 22.69 to 16.49. “New Tab” went from 5.04 to 8.14. A shared selector was still setting letter spacing on both the Space title and “New Tab”. Their tracking now changes independently. The density test reads the final styles from the actual controls at 1× and 2×.

`extensionTabs.spec.ts` installs a local Manifest V3 extension in one Profile. It checks creation, filters, placement, concurrent pin and mute changes, two simultaneous windows, switching Spaces, keeping one split pane alive and cancelling a close. Sidebar positions count live pages in the selected Profile. A requested index inside a folder or split inserts before the whole row. `extensionUpdate.spec.ts` uses temporary signed fixtures for the permission review, unchanged access, cancellation and rollback cases.

Arc’s May 9, 2024 release notes describe a one-time notice when Today tabs first archive automatically. The 1.178.2 SidebarBanner message links to Settings. The reconstruction uses the source Profile’s actual interval and remembers display on this device. The compact title, dismissal button and banner spacing are approximations. The Profile choice uses the two destinations in Arc’s settings copy. Return applies the interval to the named Profile and Escape leaves the previous value in place. A switch can bring in intervals outside the four ordinary choices, which remain visible while selected.

### 0.9.0 · Downloads, background pages and macOS dialogs

The initiating window opens Library on the new download. A hidden sidebar and Little Arc leave room for the incoming file and the Tidy Downloads prompt over native pages. The desktop tests check actual composited pixels as well as positions. [Background pages](#background-pages) describes the pause criteria. The test substitutes CPU counters and uses Chromium’s real lifecycle events to check the pause and resume.

The [February 29, 2024 notes](https://resources.arc.net/hc/en-us/articles/20498293324823-Arc-for-macOS-2024-2026-Release-Notes) describe pressing ⌘L then Return to refresh the current page. The same shortcut now reuses the active local file grant. An edited path still requires the system picker. Tests check the committed URL, tab identity, reload, history length and the edited-path case.

In the 0.8.0 Mac capture, the dark Retina labels in General and Advanced extended up to 13 device pixels past the reference. The five Profile actions also appeared 2 device pixels high. These labels now use the same regular SF advances in both appearances and position the Profile text one point lower. `settings.spec.ts` checks the resulting label styles and records the panes.

On the [macOS 26 Intel runner](https://github.com/AndyTechCoder/arc/actions/runs/50968622623), both the browser and an independent Cocoa app timed out creating an NSSavePanel. The [macOS 15 check](https://github.com/AndyTechCoder/arc/actions/runs/50969691581) opens File → Save Page As, switches between all three formats and cancels. It checks filenames, focus, an empty destination and the absence of a download receipt. The workflow runs this system chooser check separately on macOS 15. The other save tests also run on the main Mac image. A separate [macOS 26 Apple Silicon run](https://github.com/AndyTechCoder/arc/actions/runs/50970601437) passed the same six file chooser and lifecycle tests. The Intel macOS 26 service remains unverified.

### 0.10.0 · Unresponsive and crashed tabs

ArcCore’s English strings 10236–10240 in 1.178.2 supply “Page Unresponsive”, its explanation, “Wait” and “Exit Page”. Chromium emits the stall and recovery events. The 750 ms grace period, 15 s reminder and half-second delay before Exit Page becomes available are reconstruction choices. The sheet requires a focused window and a visible, single-owner renderer. Recovery, a new document and handoff cancel the old choice. `stallServer.spec.ts` runs outside the Playwright inspector to keep Chromium’s hang monitor enabled. A local HTTP server releases a pending request when the sheet appears. Check that the sheet closes and the field still contains the original text.

The Arc SadTab resource has a 96 × 103 face with crossed eyes. The crash view draws its own version and uses the “Tab crashed. Maybe reload the page?” wording from the Mac app. The layout is approximate. With native pages enabled, end a tab from Task Manager, select it in another window, reload it there and go Back. Both the error and the earlier navigation should follow the tab.

For failed web navigations, the English messages correspond to ArcCore strings 34913–35006 and 38037–38038. Resource 39086 has a 600 px maximum content width, a 14% viewport top margin, a 72 px icon box and a 51 px gap before actions at desktop sizes. The web error view measures its own pane, including in Split View. Narrow layouts, the offline illustration, advice, Edit Address and certificate details are independent approximations. The warning never grants trust. Tests use a disposable self-signed local server and verify it receives no HTTP requests. Check Back, Forward and handoff from a failed navigation and the one recorded visit on recovery.

The [0.9.0 Mac measurements](https://github.com/AndyTechCoder/arc/actions/runs/50970649587) show the live “New Tab” error at 4.07, down from 8.14. The Space label moved from 9.45 to 7.25. For the 44 sampled Retina text regions across General, Advanced and Profiles, the best integer alignment was at zero offset for all 44, up from 24. At a 20.5% contrast threshold 33 ink bounds matched exactly, up from 15. The other 11 regions have a width or height difference. The mean sum of squared differences in normalized contrast divided by reference ink fell from 0.374 to 0.039. This measures the sampled labels, not the complete window.

ArcCore resources 34866, 34913 and 34983 describe form resubmission. In the reconstruction, Cancel is the keyboard default. Check ⌘R on the result of a POST, Escape or Return, explicit Continue and a Back navigation to an uncached form result. A redirect to a GET must reload normally. `resubmit.spec.ts` counts requests at a local origin and checks that the original WebContents survives.

### 0.11.0 · Sidebar details and downloads

In the December 20 recording of the 263 pt sidebar, the line above New Tab runs from x = 18 through x = 244. The focused and inactive captures both give approximately 15% contrast on the dark surface. On the light Retina sidebar it also occupies one physical row, immediately above the divider midpoint. The 22 pt interaction area stays in place. The three inactive Space marks match 14 pt icon canvases with about 18% white ink. On a light background they use the same 25% black as an inactive dot. A swipe interpolates between each mark’s own endpoints, including on reversal. The desktop tests sample the rasterized line, glyph centers, ink area and peak contrast.

The Downloads in progress alert uses the title and explanation in the 1.178.2 Mac bundle. The [download observations](https://github.com/VictorKildahl/cra/issues/272) describe the two choices and how this replaces the normal quit reminder. Return and Escape keep browsing. The close decision covers only the transfers visible to the browser at that time. A transfer begun while the quit sheet or a site confirmation is open gets its own check. Cancelling an unsaved page prompt preserves the transfer. Incognito has a separate warning when its window alone is closing.

The downloaded file’s context menu uses the Mac system’s UTType conformance checks in order for Image, Disk Image, PDF, Movie, Audio, Zip Archive and Archive. An unclassified item uses the original extension, including case. The tray and Library share the popup and callbacks. The original bundle lists Open, Copy, Show in Finder, Cancel Download, Hide from Arc and Move to Trash. Pause and Resume stay available for live transfers. File operations recheck the record after the popup closes and before moving anything to the system Trash.

The Downloads component of the 1.178.2 bundle identifies a per-row open-when-finished toggle, a subtitle for pending opens and a download speed label in MB/s. Library displays the transfer’s current rate while the short tray row retains the time estimate. A terminal interruption uses the bundle’s “Failed to Download” text. Clicking the active file name toggles the pending open. The placement of that action and the precise pending text are inferred.

Library’s “File deleted or moved” label comes from DownloadsContentView in the same Mac build. The app checks visible rows when Library opens, when the window regains focus and when an entry scrolls into view. A replacement gets a distinct “File changed” status. Missing system thumbnails fall back to a document glyph without changing either status.

### 0.12.0 · Magnification and attachment handling

The [focused Mac run](https://github.com/AndyTechCoder/arc/actions/runs/50985995457) exercised a 110% page with a second, temporary pinch. It verified the start of Peek’s animation, the Capture and Zap outlines, the preview position and the captured pixels inside nested frames. This run used synthetic gestures on macOS 15.

It also rendered 1,500 variations of the update notice on a 1× panel. Against the 263 pt reference, the root mean square grayscale difference in the 184 × 18 px text region fell from 19.17 to 9.68 in the selected sample. That comparison excludes the capsule border. A 0.5 pt shift of the text center, 0.2 pt word spacing and weight 425 apply only below 1.5×. The capsule and hit area keep their size.

Arc’s [February 23, 2023 release notes](https://resources.arc.net/hc/en-us/articles/20498377604887-Arc-for-macOS-2023-Release-Notes) describe downloads going straight to Library. Chromium learns that a URL is an attachment only after receiving its response. A fresh tab or Peek therefore stays visible until a matching download starts. The app removes a temporary tab from Today and its undo history without archiving it. It keeps existing pages, pins and split views. Tests cover two overlapping redirects, a pin created during a wait, and an in-progress transfer outliving its temporary page.

Arc’s [March 2, 2023 release notes](https://resources.arc.net/hc/en-us/articles/20498377604887-Arc-for-macOS-2023-Release-Notes) describe Command-wheel zoom for the Mini Video Player. Arc Rebuilt resizes the attached player around the pointer, within the measured player and display limits. The anchor and rate (a factor of 1.2 per 100 CSS pixels) are estimates. The overlay handles this gesture separately from the native two-finger pan. Scrubbing or dragging an edge takes priority.

[Chromium’s error page controller](https://github.com/chromium/chromium/blob/main/components/error_page/content/browser/net_error_auto_reloader.cc) pauses recovery on a hidden page or offline connection and uses a one-second initial delay. Arc Rebuilt makes one attempt when the browser comes back online. It requires the same failed HTTP(S) history entry, an observed GET-only navigation, error −106 and the foreground tab. Tests with Chromium’s offline mode cover successful recovery, background deferral, the Back stack and continued consent for a failed POST.

### 0.13.0 · JSON, website handlers and Space themes

Arc’s [December 2023 notes](https://resources.arc.net/hc/en-us/articles/20498377604887-Arc-for-macOS-2023-Release-Notes) describe JSON Formatter in Developer Mode. The 1.178.2 image includes the store ID `bcjindcccaagfpapjjmafapmmgkkhgoa` and the installation notice. The ID is also present near a group of blockers, which led to an incorrect classification in earlier versions. Selecting a blocker now leaves the formatter alone.

Arc Rebuilt uses the [0.9.4 styles](https://github.com/callumlocke/json-formatter/tree/0e71cdcf4c0d6eb32b83374160822f245568a014/ext/content) under Callum Locke’s BSD license. The bundled notices include the license. The renderer is part of the browser. It works only on Developer Mode pages and requires no separate installation. The Profile choice under System is specific to this build.

The browser uses the page’s existing text. It recognizes JSON, structured JSON MIME types and plain-text arrays or objects. It keeps numeric tokens and duplicate keys visible. The optional console value follows ordinary JavaScript parsing. Rendering is limited to 2,000 entries at a time, with an explicit action to show more. Chromium retains its original view past 8,388,608 UTF-16 code units, 120,000 entries or 100 levels of nesting. The browser test checks both color schemes, response text, CSP, a 4,200-item array and the number of network requests.

### Floating windows in Switch from Arc

The [Mac measurements](https://github.com/VictorKildahl/cra/blob/main/docs/arc-reverse-engineering.md#picture-in-picture-24-oct-late-evening) describe a corner with optional dimensions, or an absolute rectangle measured from the bottom left of the primary display. The more recent keys `LastVideoPIPPosition` and `LastDocumentPIPPosition` are present in 1.178.2. The importer accepts those two formats and checks the older `LastPiPPosition` when the video key is absent. It ignores unrecognized placements.

The **Arc preferences** review lists recognized positions. After the switch a floating video takes its aspect from the current source, and a call keeps its own requested content size. A manually saved position in Arc Rebuilt takes priority. An absolute frame on a disconnected monitor falls back to the browser’s display. Corner placement uses the browser display because a different Mac can have different display identifiers.

### Space textures and the theme editor

Arc 1.178.2 names the dial button **Cycle noise texture**. The first implementation offered Grain, Denim and Tweed. Support for Sand arrived in 0.48.0. The [2022 release notes](https://resources.arc.net/hc/en-us/articles/20498417809815-Arc-for-macOS-2022-Release-Notes) mention haptics in the theme picker. The 100- and 200-pixel fabric samples in the window theme resources provide scale, contrast and spacing measurements. The two Denim samples average 214.6 on a 0–255 scale with standard deviations of 8.56 and 12.58. The Tweed samples average 180 with standard deviations of 9.16 and 11.74. The generated tiles use original periodic weaves with these tonal ranges. Individual fibers will differ. A single grain setting controls the blend, and the light and dark halves can retain different textures during import.

In the [recording of the theme editor](https://github.com/VictorKildahl/cra/issues/942), the intensity track is 224 × 15 pt. At rest the crests begin near x = 70, 108, 146 and 184 in the 400 × 602 crop. The waveform spans 209 pt inside the rounded ends. The thumb scales to 1.1 on hover. The [control measurements](https://github.com/VictorKildahl/cra/blob/main/docs/arc-parity.md#theme-editor-the-slider-and-the-dial-arc-11731-18-nov-2026) indicate two haptic intervals. Assigning tenths to intensity and fifths to grain is an estimate. A physical Mac trackpad is needed to compare the feel. The implementation uses AppKit's generic feedback and coalesces rapid crossings.

The browser tests check changes within an open editor, a separate step for each drag or group of scrolls, restoring the overlay after restarting and leaving unrelated Spaces untouched. The [protocol handler tests](../tests/e2e/protocolHandlers.spec.ts) cover displacing the previous provider, direct clicks and new tabs, blocked offers, navigation, removal, Incognito and restart.

### 0.14.0 · Web notifications, download permissions and media controls

The [0.13.0 desktop run](https://github.com/AndyTechCoder/arc/actions/runs/51003690376) built both Mac installers. The Intel build ran 508 unit tests and 114 selected browser tests. The Apple Silicon verification ran 19 Switch tests and four native Save panel tests. The Linux browser suite passed all 692 cases.

### Returning from web notifications

[Arc’s 2023 release notes](https://resources.arc.net/hc/en-us/articles/20498377604887-Arc-for-macOS-2023-Release-Notes) describe returning to the tab that posted a notification. For a live top-level page using the Web Notifications API, a trusted platform click selects that exact page in its current window, Space and split. The website still receives its native event. The shell receives only a signal from the owning frame, verifies its current permission, and selects the live view by ID. It neither records the message nor reopens its address.

The Linux integration tests use a private desktop notification service and real Chromium notifications. They exercise cross-window movement, a live draft in a split, a script-dispatched click and revoking permission while a notice is displayed. The operating system controls delivery on Mac. Notification Center delivery on a physical Mac and persistent service-worker push are outside this check.

### Downloading more than one file

Arc 1.178.2’s English resources use **Automatic downloads**, **Sites can ask to automatically download multiple files** and **Download multiple files**. The first file, new interaction and 50-item prompt limit follow [Chromium’s download request limiter](https://chromium.googlesource.com/chromium/src/+/main/chrome/browser/download/download_request_limiter.cc). The app checks Electron’s initiating origin, independently of the address of a download or redirect. A site cannot borrow another frame’s permission. The context menu’s Save As action uses the browser’s own request.

Electron requires a synchronous destination for each DownloadItem. Its pause operation can still finish a small item with already-buffered data. Pending files therefore use private temporary directories until the site question and any Save panels finish. If an item is rejected or the page leaves during the question, it is discarded without a Library entry. Acceptance continues the original response, including POST and blob downloads. A native choice to replace an existing file is tied to that file’s version. A fresh name is created exclusively. Tests cover a generated batch, a slow POST, per-site decisions, a changed destination, cancellation and retention of an earlier same-name file.

### Mini Audio Player title motion

The [March 28, 2024 release notes](https://resources.arc.net/hc/en-us/articles/20498293324823-Arc-for-macOS-2024-2026-Release-Notes) describe a marquee for long media titles. The Mini Player exposes the tab title in its expanded upper row. It measures the available space again when a control or sidebar changes width. A fitting title stays still. A longer one scrolls in the reading direction and repeats with a single accessible name. Closing the stack, disabling animations or enabling Reduce Motion cancels the loop.

The 1.2 second hold, 32 pt per second motion, 28 pt gap and 8 pt edge fades are estimates. The real-audio tests check the rest frame, mid-scroll travel, return to the start, a right-to-left track change, resizing and selection of the live tab.

### Returning from the Mini Player to Picture in Picture

The [November 30, 2023 notes](https://resources.arc.net/hc/en-us/articles/20498377604887-Arc-for-macOS-2023-Release-Notes) describe an animated return to PiP. On a manual launch from the Mini Player, the live Chromium video window starts over the clicked control, inside the work area, and moves to its saved position. Attaching the player controls during travel preserves the current frame. The video keeps playing in the same page. Automatic entry, keyboard shortcuts, another display and reduced motion skip this transition.

The spring and its roughly 400 ms duration are inferred from the other player motions. The native test samples the window positions during travel, checks the imported corner and width, and returns to a still-playing tab.

### Boost editor at normal and double resolution

The 183 × 588 pt editor was compared with the base, advanced and menu views. Across 163 unobstructed cells on the neutral color wheel, the mean absolute brightness difference from the reference was 0.39 at 1× and 0.36 at 2× on macOS 26. The center keeps a little color from the rim. The handle shadows and dot positions are measured separately.

In the same run the initial “My Boost” label covered the equivalent of 267 and 268 pt² of solid ink, compared with about 201 pt² in the base reference. The three reference centers were between 79.28 and 79.46 pt from the left. The optional [native label samples](https://github.com/AndyTechCoder/arc/actions/runs/51010511962) vary weight, stroke and tracking with both end buttons in place. The selected settings keep the weight below the large change at 500 and center the title together with its disclosure symbol. The test measures ink area and position on the live editor at both scales.

On the [macOS 15 check](https://github.com/AndyTechCoder/arc/actions/runs/51013794467), the live title measured 195.35 and 201.18 pt² at 1× and 2×. Its mean absolute brightness error in a 71 × 26 pt crop fell from 12.63 to 3.03 at 1× and from 12.79 to 3.02 at 2×. This compares grayscale images at 2× with 0.4 pt smoothing. With the same settings, the advanced and menu views at 2× improved from 13.66 and 15.29 to 3.13 and 4.78.

### 0.15.0 · About Arc, managed Macs and pop-ups

The [0.14 desktop run](https://github.com/AndyTechCoder/arc/actions/runs/51014222881) built both Mac disk images. The Intel installer launched from its mounted image and after copying. The native run passed 511 unit tests and 115 selected browser tests. The full Mac groups passed 357 and 350 browser tests, including two retries. Three Linux notification tests timed out waiting for the notification service. The next build explicitly installs and checks libnotify as well as running a private D-Bus service.

A [focused macOS 15 check](https://github.com/AndyTechCoder/arc/actions/runs/51021302767) passed 82 cases. The AppKit video control moved from x = 334 to x = 1590 on the test display, settling at 1584, 1586, 1587, 1588, 1589 and 1590. With Reduce Motion it appeared directly at 1590. Those are observations on one test display, not constants used by the animation.

### Managed Arc Max

The [March 28, 2024 notes](https://resources.arc.net/hc/en-us/articles/20498293324823-Arc-for-macOS-2024-2026-Release-Notes) and Arc 1.178.2 identify the key `arcMaxDisabledByOrgPolicy`. Arc Rebuilt honors the [managed Boolean on macOS](privacy.md#managed-macs). The Mac test substitutes a changed result from the policy reader in a disposable browser process. It covers an in-flight search, a second request, opening Settings while restricted and restoration of two independent choices. No enterprise management profile is installed during testing.

### Chromium credits and app acknowledgements

Arc 1.178.2 includes an Acknowledgements document in `ARC_AboutWindow.bundle` with a heading and a preformatted notice per component. Arc Rebuilt generates its own list from its dependency graph and asset notices. The separate `arc://credits` page uses [Chromium’s BSD-licensed Credits styles](https://github.com/chromium/chromium/blob/main/components/webui/about/resources/about_credits.css) and the Chromium license document that ships with the installed version of Electron. Electron 45.8.2 supplies 501 entries on Linux.

The build reads text from the notices and escapes it before generating either document. Each loads in a script-free frame. The parent handles disclosure keys, Print, Find, and deliberate navigation to project pages. Find searches visible text in the selected document. A one-letter query can match hundreds of thousands of places, so only 1,200 ranges and the current match are painted. Other results remain reachable with Return and Shift-Return.

The [offscreen Find test](../tests/e2e/credits.spec.ts) expands all the licenses and wraps in both directions. Each license reserves space for its line breaks until Chromium measures the text wrapping. This optimization applies on screen only. In a Linux build with 501 notices, three synchronous Show All layout measurements dropped from 622–1,421 ms to 10–15 ms. These measurements stop after reading the document height and exclude painting, search and printing.

### About window

The [August 28, 2025 release notes](https://resources.arc.net/hc/en-us/articles/20498293324823-Arc-for-macOS-2024-2026-Release-Notes) date the About redesign to Arc 1.110.0. On a clean macOS 15 runner, the [original Arc 1.178.2 panel](https://github.com/AndyTechCoder/arc/actions/runs/51017489762) measured 360 × 258 pt including its 28 pt title bar. The icon frame starts at (147, 43), the title at y = 115, the two version lines at y = 139 and the three links at y = 198.

Arc Rebuilt uses a single, separately focusable window with 360 × 230 pt of content and a system title bar. It displays the selected app icon, its own name, build and actual Chromium engine version, plus an independence statement. Its links open the Chromium project, Chromium credits and app acknowledgements. During first launch these open in a separate temporary window so reading a notice does not mark setup as complete.

On the [macOS 15 test branch](https://github.com/AndyTechCoder/arc/actions/runs/51025437546), the updated capture measured 360 × 258 pt. Against the 1× reference, version pixels start at y = 142 and 156 in both. The first link covers (171, 200) through (224, 210) in both. The second and third link lines begin at x = 97 and 136, and their right edges differ from the original by one point. The icon is the project's own artwork.

### Blocked pop-ups

Arc 1.178.2 exposes a blocked-window list to its interface, and site settings distinguish pop-ups from content blocking. I could not confirm the exact badge or menu pixels in an authenticated original window. The crossed-out window beside the address and the menu for selecting a blocked URL are approximations.

In Arc Rebuilt the [window-open handler](https://www.electronjs.org/docs/latest/api/web-contents#contentssetwindowopenhandlerhandler) makes the decision before creating a child. Electron 45 does not expose Chromium’s activation flag there. The browser therefore consumes one recent native gesture per new window. Its timing and cross-frame behavior can differ from Chromium. [The permission rules and list lifetime](privacy.md#pop-ups) apply to regular tabs, Little Arc, Peek and Split View.

Tests use real button clicks and key presses, then exercise a second scripted open, a submitted form with a local receiving server, a named window, an initially blank document, a site-sized window, settings exceptions and a real private desktop notification. The menu exposes no request body. A blocked list cannot be reopened after navigation by a late menu callback.

### Native page recovery

During a resize, the Find bar must stay above the website. A delayed or failed video feed could undo the clip after a fallback image had already appeared. A fixture delays the first frame, raises a playback error and resizes the window after reconnection. Before the fix the page started at y = 44 and covered Find. Afterwards its top edge stayed at y = 117 until Find closed.

In one Linux capture of the Zap tool the selection returned to its original position after layout but the page image stayed 16 pt below it. A regression test pauses the page video, shifts a selected link by 16 pt and changes the background color. If layout or scroll settles and no frame arrives for 180 ms, Zap refreshes that page’s image. The test samples the window pixels before and after the change, then restarts the live track and checks that the extra image is gone.

### 0.16.0 · Profiles, custom search and Split View

The [0.15 desktop run](https://github.com/AndyTechCoder/arc/actions/runs/51026827732) launched both installers on their native Mac architectures from a mounted image and an installed copy. Intel passed 514 unit and 127 selected browser checks. Apple Silicon passed the 19 switch and four Save checks. Linux passed 713 browser tests. The full Mac groups passed 362 and 357 browser tests, including two retries. The second Mac group reported a job failure during its subsequent screenshot upload when DNS lookup failed. The workflow now retries that upload with a fresh name.

### Profile links in the Command Bar

Arc 1.178.2 names both `arc://settings/searchEngines` and `arc://password-manager/passwords` in its Command Bar client. The Chromium adapter also names `settings/manageProfile`, `settings/payments` and `settings/content/siteDetails`. The English resources include **Autofill and passwords** (5170), **Customize profile** (6145) and **Pick an avatar** (2743). The avatar grid uses Chromium’s built-in pictures and keeps editable emoji available underneath. Visiting the site detail route without an origin opens All sites.

**Profile artwork.** Selecting Fox in a clean Chromium 156.0.8078.159 Profile wrote `profile.avatar_index = 31` to Preferences and `chrome://theme/IDR_PROFILE_AVATAR_31` to the corresponding Local State entry. Each of the 56 [Chromium resources](https://github.com/chromium/chromium/blob/156.0.8078.159/chrome/app/theme/webui_theme_resources.grd) matched the decoded pixels of an image in Arc 1.178.2’s Mac Chromium packs. The application ships the Chromium artwork under its BSD license. The picker follows Chromium’s 72 px circles, 97 px centers, four-pixel selection outline and top-right check. It includes all 29 modern illustrations and the generated portrait. An older picture stays visible while selected. The portrait uses Chromium’s [account icon](https://github.com/chromium/chromium/blob/156.0.8078.159/components/vector_icons/account_circle.icon) and the two opaque colors from that Profile when available.

**Profile colors.** The same installer labels **Name your $AppName$ profile** (852), **Pick a theme color** (6146), **Custom color** (9304) and **Grey default color** (9313). Selecting each preset in clean Chromium 156.0.8078.159 in light and dark mode yielded the [reference colors](../tests/unit/profileColor.test.ts). Two pairs of choices share a seed. The switch reads both the seed and the variant, using the current keys before the older ones. A Local State fallback checks the saved portrait colors before choosing a variant. The [palette](../src/shared/profileColor.ts) uses Material Color Utilities with [Chromium's chroma and hue transforms](https://github.com/chromium/chromium/blob/156.0.8078.159/ui/color/dynamic_color/palette_factory.cc). The settings page uses six 81 px swatches per full row, a 65 px circle and 16 px gutters. The custom hue dialog stays within its pane. These colors affect the default portrait independently of the Space theme.

The [reader tests](../tests/unit/profileAvatar.test.ts) cover emoji priority, bounded numeric indices, exact built-in theme references and excluded account pictures. The [browser journey](../tests/e2e/arcSwitch.spec.ts) switches one of two Profiles, checks its restored picture and keyboard selection, changes between artwork and emoji and reopens the browser. The mounted installer check reads all 56 files from its application archive and compares them with the source assets.

The search command now opens the editable search engine page in the active Space. Profile Preferences continues to select the corresponding Profile in the Mac Settings window. Passwords, cards and addresses keep the protected window described under [saved data](privacy.md#saved-passwords-and-cards), with one explicit click from the corresponding browser page. Per-Profile filling controls also honor Chromium's [autofill preferences](https://github.com/chromium/chromium/blob/main/components/autofill/core/common/autofill_prefs.h) for address and payment opt-outs during the guided switch.

### About Version and Arc URLs

The Chromium resources in Arc 1.178.2 place About Version in a centered 60% column with an 800 px minimum, a 180 px logo area on the right, 0.9 em right-aligned labels and monospace values up to 430 px wide. The version string has a copy control. Arc Rebuilt shows its own revision, architecture, engine, JavaScript runtime and website user agent. Home directories are abbreviated. Launch arguments are omitted and no profile path is shown in private windows.

The internal directory at `arc://chrome-urls` also accepts `arc://about` and the corresponding `chrome://` aliases. It lists local pages supported by this build and excludes Chromium's debug commands. Both pages use the same script-free frame and document-level Find as Credits. The markup, CSS and routing are independent.

### Combining sidebar rows

The [December split comparison](https://github.com/VictorKildahl/cra/issues/1125) shows a 172 × 36 pt row. In the 60 Hz Arc clip the right target appears on frame 174. Its left edge is around six points past the center. From frame 206 to 210, the right icon's peak brightness rises through 164, 225, 241, 251 and 255. Both child fills are the same in dark mode, before and after the pointer leaves the group. At 2×, their top edges are eight pixels below the row, their icons begin 12 pixels in and the first label ink starts near 70 pixels.

An incoming page now stays out of the departing title layer when it joins a split. The new child controls gain opacity over four frames at 60 Hz. The interpolation and 6.5% white fill are estimates. We apply the actual drop immediately. A static interval before the next layout in the recording does not establish a deliberate delay. A test at 188 pt sidebar width checks 80 × 28 pt children, 34 pt title offsets and the close targets with Reduce Motion on. Another samples the first rendered frame with motion enabled, including the outgoing titles.

### Profile search engines and inactive shortcuts

Arc 1.178.2’s English Chromium resources distinguish **Make default** (5314), **Search engines** (5676), **Inactive shortcuts** (5681), **Activate** (5698) and **Deactivate** (5699). The native Profiles selector and the in-tab editor change the same Profile. A selected search result keeps the plain text layout and announces the engine through its accessible description.

Chromium’s [TemplateURLData](https://github.com/chromium/chromium/blob/main/components/search_engines/template_url_data.h) uses three activation states. [Keyword matching](https://github.com/chromium/chromium/blob/main/components/search_engines/template_url.cc) only considers explicitly active user shortcuts. The [keywords table](https://github.com/chromium/chromium/blob/main/components/search_engines/keyword_table.cc) can store a POST body and the [default provider](https://github.com/chromium/chromium/blob/main/components/search_engines/default_search_manager.cc) can have its own entry in preferences. Migration honors the activation column when present and only offers fixed-origin HTTPS GET templates. The choice to accept a custom default is per Profile, starts off, and refers back to the inspected snapshot by Profile ID.

The browser tests use local pages, a fresh Profile folder and intercepted search responses. They cover changing and restoring the default across both settings surfaces, shortcut deactivation, late suggestions, Instant Links and a switch followed by a relaunch.

### Search engine names, shortcuts and dialogs

I renamed Google and changed its shortcut in a fresh Chrome for Testing 159.0.8154.107 Profile. After relaunch, the edited row in `Web Data` still had `prepopulate_id=1` and its original search template. The name and keyword changed, and `safe_for_autoreplace` went from 1 to 0. Chromium’s [engine editor](https://github.com/chromium/chromium/blob/156.0.8078.159/components/search_engines/template_url_service.cc#L1092-L1105) sets this flag. The [settings handler](https://github.com/chromium/chromium/blob/156.0.8078.159/chrome/browser/ui/webui/settings/search_engines_handler.cc) reports whether a provider is preinstalled.

Switch checks the actual results address before restoring an edited name and keyword. The browser supplies the built-in destination. A custom search such as an image search on the same host still needs approval to become the default. Tests cover two exchanged keywords, conflicting names in separate Profiles, POST entries, a misleading provider ID and the original files after Switch. The built-in catalog here includes the supported Arc providers and Yahoo. A missing row alone cannot distinguish deletion from a regional difference.

At 1266 × 840 CSS pixels the Search engines table starts 24 px inside the card. I measured a 636 × 40 header, 49 px rows, a 128 × 88 two-action menu and a 512 × 356 editor. The test compares offsets within the card because the system scrollbar can shift the column. The disabled URL field shows the actual template used here. Both the editor and menu stay in the current pane.

[Chromium’s dialog](https://github.com/chromium/chromium/blob/156.0.8078.159/ui/webui/resources/cr_elements/cr_dialog/cr_dialog.ts#L312-L336) keeps focus and text selection on a primary press outside the panel. Its 180 ms ease-in-out pulse holds at 102% between 40% and 60% of the animation. The browser test checks those keyframes, the selection and reduced motion. Menus still dismiss on an outside click.

### Advertised Site Search shortcuts

[Arc’s recorded keyword behavior](https://github.com/VictorKildahl/cra/blob/main/docs/arc-reverse-engineering.md) distinguishes its 19 seeded sites from Chromium’s inactive discoveries. The Chromium 156 [tab helper](https://github.com/chromium/chromium/blob/156.0.8078.159/chrome/browser/ui/search_engines/search_engine_tab_helper.cc) checks for a home page and regular Profile. Its [description parser](https://github.com/chromium/chromium/blob/156.0.8078.159/components/search_engines/template_url_parser.cc) handles result URLs and their parameters. In a Chromium 159 comparison with synthetic sites, the home page created a row with is_active 0 and the host without www. A path such as /books created no row. The list sorts by name, shows five rows before disclosure and displays the query URL next to Activate. The menu offers Make default and Delete.

The recreation accepts advertised UTF-8 XML up to 48 KiB. It looks only at the active home page on standard HTTPS, requires a same-origin description without a query or fragment and keeps a same-origin HTML GET with one search slot. It does not learn from form submissions. The per-Profile limit is 256 discoveries or dismissals, with at most 256 candidate hosts tried per launch between history clears. A response loses its place if the page departs, the Profile changes or the relevant history is cleared. Offers stay outside sidebar backups until activation. The browser test uses reserved domains and a local protocol fixture, including a redirect and a delayed description.

### 0.17.0 · Split View, Incognito and Library Spaces

The [0.16.0 desktop run](https://github.com/AndyTechCoder/arc/actions/runs/51037874535) passed the Linux suites and the two full Mac browser groups, including a retry for the local Cast receiver. It produced both disk images and launched the Intel build. GitHub cancelled two attempts to allocate the Apple Silicon runner before the installer checks could start.

A [separate native run](https://github.com/AndyTechCoder/arc/actions/runs/51044685555) passed the narrow split measurements and nine nested frame capture cases. It recorded one failure on the video control flight. The observed horizontal coordinates went straight from 334 to 1590. Creating the controls and positioning the first frame both took time from the spring. The new clock starts after placement and advances by up to 50 ms per callback. The spring itself is unchanged at normal frame rates. The test still checks the positions of the real video window separately from the control surface.

#### Releasing a sidebar split

In the [Arc clip from the split comparison](https://github.com/VictorKildahl/cra/issues/1125), the insertion line clears on frame 161. The empty slot appears on frame 174. On frame 193 the pointer grows and the floating copy disappears. The two rows and the proposed half remain through frame 205. The joined row appears on frame 206, with the pane labels reaching full contrast by frame 210. This is a 60 fps recording of one Mac.

The sidebar holds the two previous rows for 13 frames’ worth of time after release. These images are inert. Moving the live documents and recording the undo action happen on release. The hold ends on input or resize, and Reduce Motion skips it. The tests sample the presentation at 100 ms and compare title bounds, look for duplicate controls and measure the last tab before and after the scrollbar reaches its new limit. A second check puts the target two folders deep and measures both halves against its own width.

#### Managing Spaces without losing an active page

The [Spaces and Library measurements](https://github.com/VictorKildahl/cra/blob/main/docs/arc-reverse-engineering.md) put the first card 139 points from the left edge. Each additional card adds 240 points plus a 24-point gap. Two cards occupy a 744.5-point Library, with 48 points of space above and below each card. Later measurements on Arc 1.177 put the Space name inside a 224 × 36 point hover target, with a dashed 24-point icon box and a separate 27 × 24 point brush. The footer controls sit 22 points in from the corners. The 30-point New Space disc fills in from the rim, peaks at 34 points and settles by 210 ms, then resets immediately on exit. The rail and the active page still move together, including at the halfway position of the 836-point swipe.

In the same observation, a 210-point drag kept the first slot and a 270-point drag opened the second before release. The Library uses fixed slot positions as the cards trade places. Escape restores the original order, and dropping writes one change. The lifted card remains at full size until the pointer leaves the window, scales to 200 points tall outside it and returns over 300 ms. Hovering a tab shows the close or archive control. A folder has no such control, even when one of its nested rows is highlighted.

With eight Spaces in an 1100-point window the rail is 112 points wide, the scroll area 932 and the page sliver 56. The 2208-point strip scrolls directly under a two-finger gesture, with about 17 points of stretch for 340 points past the edge. A fresh gesture at the right edge can leave Library. The overlay scroller uses a 17-point track inset 19 points from the sides and a 4-point thumb. Shift-wheel moves ten points per line.

The December 1 observation of Arc 1.176.0 shows Clear on every occupied card at once. The arrow and label use white at 31% or black at 38%, according to the ink on that individual card. The control brightens under the pointer. The two tooltips in the app distinguish all Today tabs from unselected Today tabs.

The choice to protect a live selection behind the Library is a safety decision. Card Clear leaves the Library open. It preserves playing and shared pages, parked Peeks, edits reported by the page, multiple selections and selections in other windows. A batch that needs a leave confirmation checks the target Space, Profile, membership and page identities again after the prompt. Tabs opened or moved while the prompt was up stay put. Undo restores the original order in one step. The ordinary Clear shortcut can still include the foreground tab when no multiple selection is active.

[The card test](../tests/e2e/spaceMenu.spec.ts) switches between two Spaces with a form in progress. [The window test](../tests/e2e/windowSession.spec.ts) exercises two different foreground tabs in one Space. [The selection test](../tests/e2e/sidebarSelection.spec.ts) plays a local audio file while clearing the other rows.

A drag between Space cards stays inside the window. Only the original pointer can place the row. The line follows the upper or lower half of a tab. Dropping on the middle of a folder puts the row first and preserves its disclosure state, following the [Arc folder drop observation](https://github.com/VictorKildahl/cra/issues/266). The precise scroll speeds at the edges are estimates. The browser tests hold a tab at the lower edge of a 35-row list, then at the far edge of a seven-Space strip. A separate [cross-Profile test](../tests/e2e/unload.spec.ts) cancels the move with a live draft, then confirms it and checks the new Profile got a fresh document.

### 0.18.0 · Live Folders and reading preferences

#### GitHub Live Folders

Arc 1.178.2 includes a repository exclusion list and separate menu labels for updating, a failed fetch and the last successful refresh. The local menu filters cached rows while offline. The GitHub feed keeps manually edited or already open tabs, and it checks the Profile and the query again before applying a result. The switch retains supported names from the exclusion list. Reconnecting a feed remains an explicit choice. See the [Live Folder tests](../tests/e2e/pulls.spec.ts).

#### Appearance and Fonts

The macOS browser bundle lists five sizes in Appearance, 25 ticks for default type, 17 ticks for the minimum and five common-script families. The regular and fixed sizes differ by three pixels when changed together. [Switch from Arc](switch-from-arc.md) also preserves independently selected sizes. The math preview uses MathML so large operators, radicals, fractions and limits exercise the selected typeface.

[Browser tests](../tests/e2e/pageFonts.spec.ts) measure text in a fresh frame, check a second Profile and retain an unsaved draft. These are Chromium creation preferences. Changing them does not reload live tabs. Open a new tab to use the new values.

#### Address and folder menus

The labels in the Mac bundle and [the November toolbar observations](https://github.com/VictorKildahl/cra/blob/main/docs/arc-reverse-engineering.md#toolbar-clicks-developer-bar-buttons-developer-mode-rows-arc-1170-2-nov-2026-issue-88) distinguish showing and hiding the full address, toolbar and Shared Quotes. The address menu also leads to Portrait capture and the current Profile’s Extensions. A split or a forced full-screen toolbar cannot be hidden on its own.

The [folder menu](https://github.com/VictorKildahl/cra/blob/main/docs/arc-parity.md#3-right-click-menus) includes Paste as New Tab. Handling several links as one undoable change is a local choice. The browser reads the clipboard on that action and declines a mixed list without performing a search.

#### Keeping a site active

Arc’s bundled Performance page has two tabs for adding sites. It opens on manual entry when the Profile has no eligible open websites, shows the five latest entries first and keeps 242 points of space for either tab. [Chromium’s preferences](https://github.com/chromium/chromium/blob/main/components/performance_manager/public/user_tuning/prefs.h) distinguish the user list, its timestamped successor and a managed list. The switch reads only the first two, preferring the current one. Patterns use [Chromium URL matching](https://github.com/chromium/chromium/blob/main/components/url_matcher/url_util.cc) for common HTTP and HTTPS cases, including exact hosts and path prefixes.

[The Performance test](../tests/e2e/activeSites.spec.ts) switches Profiles and advances the idle clock. [The background test](../tests/e2e/backgroundPage.spec.ts) runs a separate browser with normal visibility handling for a minute, substituting only the CPU measurements. An exempt page stays responsive, while adding a matching rule resumes a previously frozen page without selecting it.

### 0.19.0 · Links at the edge of the page

The [December link measurements](https://github.com/VictorKildahl/cra/blob/main/docs/arc-parity.md) describe a 120 fps recording of Arc 1.177. A long download address starts in a roughly 400 pt capsule with its middle cut out. The full label appears in one step after about 0.94 seconds. The browser now measures the rendered type, keeps both ends visible even in narrow panes and restarts the delay when the destination changes.

The [Mac release notes](https://resources.arc.net/hc/en-us/articles/20498293324823-Arc-for-macOS-2024-2026-Release-Notes) also describe moving the pill when the pointer is nearby. The exact threshold was unavailable. The reconstruction allows an 8 pt margin around the original corner and raises the label by 32 pt if both corners overlap the pointer. The native clip follows that height. Neither placement changes the active pane. The clocked browser test checks the label at 939 and 940 ms and captures both states from the composited window.

The [1.178 observations](https://github.com/VictorKildahl/cra/issues/1771) describe a Split View with the Peek’s tab for Option-click and for Option-Shift-Command-click. The latter keeps the observed “in a new tab and focus it” hint in a Peek. The implementation uses the existing close and archive flow before inserting beside the owner, so a declined leave prompt preserves the Peek and the original pane layout. The exact transition from the Peek to the split still needs a direct recording.

### Picture in Picture during calls

The 1.178.2 Picture in Picture bundle defines the document header background as RGB fractions 0.129, 0.129, 0.137 in both appearances and the hairline as 20% white. That yields #212123 with one physical pixel at the lower edge. The [February 15, 2024 notes](https://resources.arc.net/hc/en-us/articles/20498293324823-Arc-for-macOS-2024-2026-Release-Notes) describe showing and hiding Meet chat using a speech bubble. This build observes a visible, labeled control in the site's floating document. The position beside Close is an estimate. A local HTTPS fixture exercises Show, Hide, external changes and a disabled chat control. Live Meet layouts, translated labels and menus that have not opened remain unverified.

The bundle contains “Keep Window on Top” and “Open automatically”. Their position in a context menu on the controls is inferred. The first changes both native window levels for a Mac video and applies only to the open floating window. The second uses the current site and Profile, with the global Advanced setting taking precedence.

### Menus for the current site and selection

Arc 1.178.2’s menu resources distinguish singular and plural Copy URL, Copy URL as Markdown and pin commands. They include “New Folder from Selection…”, “Expand Pinned Tabs”, “Collapse Pinned Tabs”, “View Downloads…”, “Hide Easels & Notes” and the two Developer Mode titles ending in “for this site”. The [Mac menu observations](https://github.com/VictorKildahl/cra/blob/main/docs/arc-reverse-engineering.md) place Picture in Picture under Extensions and identify Open Library. The remaining short Hide titles and the handling of mixed selections are inferred.

Check the native menu while switching between a regular page, a site with Developer Mode enabled and the Library. Select a folder along with one of its contents. Copy URLs should include that page once. Pinning a mixture of Today tabs and existing pins should leave the pins in their folders. Moving folders into Today is disabled. A single Undo restores the previous order.

### Developer toolbar in an imported Space

The [2× measurements of the JYSK Space](https://github.com/VictorKildahl/cra/blob/main/docs/arc-reverse-engineering.md#developer-bar-arc-1170-1-nov-2026-issue-42-live-window-captures-at-2x) put the base fill near sRGB (61, 67, 210). Arc uses the dark focus color even when the Space is light. Multiplying the reported extended sRGB (0.294, 0.329, 1.021) by 0.8075 over black gives (61, 68, 210) after rounding. Clipping blue before compositing loses four levels. The imported primary foreground colors the lock and text, with the secondary at 45% on dividers and 60% behind selected text. Spaces missing a saved dark palette still use derived tones.

### 0.20.0 · Preferred website languages

Arc 1.178.2’s English resources and More Settings page give the wording for Preferred languages, Add languages and the reorder menu. The picker reserves a 350-point list and keeps selections when the search changes. Move to the top appears below the first row and Move up below the second. Removing the last language is disabled. The dialog covers its own Settings surface, leaving other panes and the sidebar available. Check the same behavior in Site Settings inside Peek.

The list uses [Chromium’s website languages](https://github.com/chromium/chromium/blob/main/ui/base/l10n/chromium_language_matcher.cc) without test locales. [The Profile preferences](https://github.com/chromium/chromium/blob/main/components/language/core/browser/pref_names.h) distinguish selected languages from a list that can include managed additions. A local HTTP test checks regional [language fallbacks](https://github.com/chromium/chromium/blob/main/net/http/http_util.cc), request order across Profiles, a live draft and restart. Electron updates the HTTP header while JavaScript language detection can still reflect the system locale.

### Profile translation rules

Arc 1.178.2’s language page includes “Automatically translate these languages” and “Never offer to translate these languages”. The Advanced reset label’s description covers both languages and sites. The [Chromium source](https://github.com/chromium/chromium/blob/main/components/translate/core/browser/translate_prefs.cc) maps each source language to its destination and drops a conflicting blocked rule. The [stored names](https://github.com/chromium/chromium/blob/main/components/translate/core/browser/translate_pref_names.h) also identify the most recent target and the timed site exclusions.

Arc Rebuilt uses on-device translation with 58 supported languages. The switch leaves each automatic pair off for review. Ambiguous regional pairs with different targets are omitted. An explicit translated pair retains its destination while a language added in this build follows the Profile’s chosen target. The test uses a real French-to-English model, changes Spaces with a loaded document and checks the text before and after a restart.

### 0.21.0 · Command Bar, Getting Started and Profile controls

The [Command Bar measurements](#command-bar-details) cover the updated Site Search, Actions and open-tab order. The [four lessons](#getting-started) use measured frame timings and replacement illustrations. A standard centered Command Bar appears and disappears in one frame. Entering a scope is a separate spring motion.

### Profile site restrictions

Arc 1.178.2’s English strings 5952–5961 and 38227–38230 distinguish **Local network** from **Apps on device**. The Settings paths match [Chromium’s route table](https://github.com/chromium/chromium/blob/main/chrome/browser/resources/settings/route.ts). A combined request needs both decisions. A block for either destination stops it. If one destination already has an answer, the question asks about only the other.

The switch reads the [content setting names](https://github.com/chromium/chromium/blob/main/components/content_settings/core/browser/content_settings_registry.cc) using [Chromium's preference spelling](https://github.com/chromium/chromium/blob/main/components/content_settings/core/browser/website_settings_info.cc). The original importer handled [location choices](https://github.com/chromium/chromium/blob/main/components/content_settings/core/browser/geolocation_setting_delegate.cc) only when both approximate and precise access were blocked. See the 0.157.0 update below. [Temporary rules](https://github.com/chromium/chromium/blob/main/components/content_settings/core/browser/content_settings_pref.cc) do not become permanent decisions here. The switch reports when a supported category includes blocks it cannot represent.

### HTTPS-First Mode

The **Secure connections** group in Arc 1.178.2’s Settings resource 20515 puts **Always use secure connections** above two choices. The first is selected when the switch turns on. The labels come from the English strings 5576–5589 and the warning follows 38121–38124. We also expose the Incognito-only choice when the switch is off. The importer reads the explicit [Chromium preferences](https://github.com/chromium/chromium/blob/main/chrome/common/pref_names.h) for full, balanced and Incognito HTTPS-First Mode. It ignores automatic enrollment and policy data.

This implementation uses the Profile’s main-frame request callback and Chromium’s normal TLS stack. It excludes potentially trustworthy loopback URLs. Public-only mode classifies the literal address or registrable domain without looking up its network destination. The one-document fallback, history handling and lack of an automatic HTTP retry are project decisions. The test uses an isolated hostname mapped to a loopback server and a separate untrusted certificate. It checks that an HTTP request waits for the button, a visit preserves its query and fragment, a new target gets another warning, going back reaches the approved entry and a certificate error stays blocked.

### Duplicating a tab from an extension

The [Chrome tabs API](https://developer.chrome.com/docs/extensions/reference/api/tabs#method-duplicate) can address an individual document. When an extension calls `chrome.tabs.duplicate`, one live web page gets its own tab and a copy of the saved Back and Forward list in the same Profile. A pin stays next to the original, in its existing folder. A Favorite duplicates into Today. A split pane opens on its own. Test coverage includes a promise in an extension document, a callback in a Manifest V3 worker, independent Back navigation and the original form draft. Arc’s own sidebar Duplicate command continues to duplicate the whole item in the background.

### 0.22.0 · Profile switching, extension tabs and browser controls

[Chromium’s spelling preference](https://github.com/chromium/chromium/blob/main/components/spellcheck/browser/pref_names.h) belongs to one Profile. The switch uses the boolean `browser.enable_spellchecking` when present. **Edit → Spelling and Grammar** and **More Settings → Languages** use that Profile’s session, including for running pages. A private window starts with its originating Profile’s choice and can change it independently. Earlier installations use the old shared setting until a Profile makes its own choice.

### Back and Forward after switching

The [documented Arc mapping](https://github.com/SergeSerb2/open/blob/3db8fe6ce63ffec4a93d735b3063abf9c975902a/docs/model.md) and a [second schema inspection](https://github.com/joaoliveirarruda/rea-arc/blob/db2b941af3e5471b2f71006c3414edb06a2ad4eb/docs/investigation/persistence-schema.md) identify the sidebar item, window and Profile. The local tab number ties into [Chromium visit annotations](https://github.com/chromium/chromium/blob/main/components/history/core/browser/visit_annotations_database.cc). In a fresh Chrome 159 Profile, two test tabs with 11 visits produced a three-entry list with the middle entry selected, and a four-entry list ending on the last page. [Transition flags](https://github.com/chromium/chromium/blob/main/ui/base/page_transition_types.h) distinguish reloads and history traversal from ordinary navigation.

The importer reads up to 96 recent visit annotations per matching tab with limits of 100,000 inspected matches and 16 MB of text per Profile. It retains up to 24 pages on either side of the current address. A missing annotation, unrelated visit, unsupported navigation or ambiguous match can shorten or prevent recovery. The [browser test](../tests/e2e/arcSwitch.spec.ts) switches a generated workspace, opens a restored page and exercises the arrows across restart. The [unit tests](../tests/unit/arcSwitch.test.ts) cover split panes, deleted history, private windows, mismatched Profiles, stale IDs, incomplete data and disabling either switch option.

### Moving a tab from an extension

The [tabs API](https://developer.chrome.com/docs/extensions/reference/api/tabs#method-move) uses live document positions. Within a window, `tabs.move` maps each index back to the original folder, Space and section, keeping split panes together. See [moving several tabs](#0840--moving-several-tabs-with-an-extension) for the current group and index rules. A pin or a reorder in the sidebar can fire `tabs.onMoved` for the items being moved. Neighboring tabs that slide one spot do not emit the event.

Between windows, `tabs.move` and `windows.create({ tabId })` reuse the native transfer used for a sidebar drag. This path requires live Today tabs in the visible Space, the same Profile at the destination and a movable page for every pane. A cross-window move of a pin is unavailable because a normal pin tear-off creates a copy and a different ID. The tests check the original document, an unsent draft, Back and the same extension ID for the tab on both sides of `tabs.onDetached` and `tabs.onAttached`.

### Zoom from a browser extension

The [tabs zoom methods](https://developer.chrome.com/docs/extensions/reference/api/tabs#method-setZoom) use the same host levels as the View menu. An extension page or service worker can read the automatic zoom settings, set 25–500% or reset to the Profile default. The change follows the host across ports. A queued request cannot set zoom for a different host if the tab navigates. `onZoomChange` also reports changes from the keyboard, including both factors and the Profile default. Version 0.33.0 adds per-tab modes, described below.

### Detecting a document’s language

`chrome.tabs.detectLanguage` returns the source code already identified for translation. Concurrent calls during load share a pending result. The code survives translation, clears on navigation to a different document and is identified again on Back. Unknown or unsupported text returns `und`. No page text goes to an extension or a language service through this method.

### Restoring each window’s selection

[Window records observed in Arc 1.170](https://github.com/SergeSerb2/open/blob/main/docs/re/data-model.md) distinguish the focused window content from its sidebar item. The switch resolves that content through the same window’s map, checks the focused Space and Profile, and looks up the corresponding tab and pane. An explicit selection takes precedence over activity dates. Older saves can supply a direct sidebar reference or a unique most recent page among the window’s own bindings. A binding can identify a page without importing visits. Only the current sidebar can use those bindings. Split tabs share their focused pane across windows here, with the first explicit selection taking priority.

A window’s sidebar mode and width override the saved common preferences. The last focused Space identifies the front window only when the match is unique. The native Stay On Top flag is local to each regular window and survives a restart when window restoration is on. Other imported windows use a 22 pt cascade on the available display because the observed source does not include screen coordinates.

### 0.23.0 · Moving between Profiles

Item 02 in [the Arc comparison](https://github.com/crabrowser/cra/issues/2320) shows a 450 × 324 pt sheet. The face is 62 pt wide, the first line of the title sits below it, and the 16 pt checkbox sits to the left of Cancel and Move it. The icon is a new drawing. The wording for several tabs and the Favorite-to-Profile menu is inferred. Arc 1.178.2 names the saved preference `shouldBypassConfirmInterProfileMoveDialog`. The switch presents its inverse as **Warn before moving tabs between Profiles**. You can turn the warning back on in More Settings.

The warning comes before the page’s own unload question. Both must succeed and the move must complete before the checkbox takes effect. Escape preserves the draft and discards the checkbox. If a document, its source or its destination changed during confirmation, the move stops. A move in the same Profile keeps the live page. A different Profile opens a fresh document. A confirmed transfer clears the local sidebar undo stack so a later Undo cannot silently move a tab back across Profiles.

### 0.23.0 · Archive, small windows and Split View

Items 01, 03–10 and 13–15 in [the December recordings](https://github.com/crabrowser/cra/issues/2320) show these interactions in Arc for Mac.

The Archive confirmation is about 450 × 273 pt. Search and the selected source stay in place while the closure reason changes. Clear Archive applies to the Profile even with a filter active. It cannot be undone. Clicking the title opens a live page at 80% of the window width. Dismissing it preserves the Archive and its scroll position. ⌘O keeps that guest and its edits in the Space you were using. Restore on the arrow follows an explicit Space or Little Arc rule and otherwise uses the original Space. A split stays together if a Little Arc rule cannot accommodate it. A different Profile gets fresh pages after approval.

In a regular window, ⇧⌘T skips Little Arc entries. Reopening a Peek keeps its own Back and Forward history. A secondary click on the dimmed background leaves the Peek alone. Little Arc also receives matching addresses typed in a new Command Bar. On an empty Little Window the 490 × 329 pt search card sits 20 pt from the top and right edges of the available screen. The first page or ⌘Y expands it down and left. The saved frame and smaller screens can constrain the result. ⌘Y in Incognito can reuse a regular History tab.

Editing a split pane’s address anchors the field to that pane on both axes. The window edge allowance is 80 pt where there is room. The five-result panel’s height determines its vertical origin even after filtering. Double-clicking a divider splits only its neighbors’ total width or height. Return provides a keyboard equivalent. Rounding at display scale can leave the neighbors one physical pixel apart.

### 0.23.0 · Download landing with the sidebar hidden

In [the Arc recording, item 16](https://github.com/crabrowser/cra/issues/2320), the 1,440 × 960 video places the browser at about (76, 59). A 1,200 × 840 pt window at that scale gives a 46 pt button, inset 20 pt from the page. It slides in from the left with about 2 pt of overshoot. The arrow drops past the button’s center and rebounds onto its upper-right corner. The 21 pt ring stays there. The recording ends before dismissal, so the button uses the Library badge’s existing hold.

A low click near (983, 612) rises to about y = 300. The earlier capture dropped 840 pt and rose 90 pt. A shared flight time of about 1.10 s and the earlier gravity fit both arcs. The maximum measured error on six samples at fixed horizontal positions in the second recording is under 8 pt. We constrain the rise on very short or tall windows. The rebound offsets come from the last 13 frames of the animation.

### 0.23.0 · Downloaded images

The [December capture, item 17](https://github.com/crabrowser/cra/issues/2320) shows the Preview window over filtered Downloads with the search intact and **Image** below the name. The 1,200 × 840 pt window leaves about 145 pt at each side and 110 pt at each end. Together with the [1,728 × 1,084 measurement](https://github.com/crabrowser/cra/blob/main/docs/arc-parity.md#library-measured-arc-11721-victors-arc-8-nov-2026), that suggests an inset of 10% plus 25 pt on both axes. Both Downloads and Media use that fit, with the 46 pt toolbar over a full-bleed blurred copy of the image. An enabled source is only needed in Media. Download previews use the original file version and a transient in-memory URL. The button for a Mac explicitly chooses Preview. In the file’s context menu Open still follows the user’s default.

### 0.23.0 · Media introduction

[Item 18](https://github.com/crabrowser/cra/issues/2320) shows a 248 × 254 pt card centered below Search. The illustration is about 44 × 36 pt and the button is 42 pt high. Dismissing the card shows the empty Media view and **Learn more**, also on a return to the Library. The new illustration is drawn here. The privacy line includes a direct way to choose the sources before enabling them. Learn more reopens the card. Closing the card changes only the running app’s presentation state.

### 0.23.0 · Space deletion and icons

In [items 19–22](https://github.com/crabrowser/cra/issues/2320), deleting a Space shows **Space deleted! Use ⌘Z to undo.** Undo restores the original ID, order and appearance, including for an empty Space. A live Space’s symbol changes immediately while its picker stays in place. The draft form returns to its name field after a choice. On a Space, a plain click on a supported hand or person opens six variants. The strip fits below the first row and flips above lower rows to stay in the picker. Tab icons retain their hold, right-click and keyboard shortcuts. The English tags include both “scared” and “fearful” for 😨. The new-Space subtitle follows Arc 1.178.2’s English text.

The 272 pt popover uses the system accent for its segment and search ring. The 114 pt segment group centers with the remove button when an icon is present. The variant strip is 196 × 37 pt. Grid positions are independent of selection.

### 0.23.0 · Color palette motion

In [item 23](https://github.com/crabrowser/cra/issues/2320), the nine swatches moved 285 recording pixels between frames 62 and 73. The first three 30 Hz samples cover 12%, 37% and 59% of the distance. The strip lands in about 367 ms. Here the circles sit 29.5 pt apart and fade at each edge. Hover and press scale only the targeted circle. Reduced Motion changes pages immediately. Only the visible nine choices are accessible to the keyboard.

Arc 1.178.2 names the preference `currentThemeEditorPresetPage`. We assume zero-based indices for the five pages. Switching palettes keeps the theme and the editor’s Undo history intact.

### 0.23.0 · Dragging a tab over another Space

In [item 24](https://github.com/crabrowser/cra/issues/2320) the target Space appeared within 205 ms of a drag entering its footer icon. We allow 150 ms for the hold and the rest for presentation. Releasing on that icon pins the tab. Moving back up into the sidebar offers the usual positions. Escape leaves the last Space chosen through an icon visible while keeping the tab and the selection in the source Space. Holding at the sidebar edge still takes 500 ms and only previews the adjacent Space until drop.

### 0.23.0 · Editing Boosts from Library

In [item 25](https://github.com/crabrowser/cra/issues/2320) the site opens in a Peek 80% of the window’s width. Library stays mounted with its filter and scroll position. Selecting a saved design here opens the root of a matching secure or loopback origin in this Profile. This retains a development server’s port and omits the original path, query and fragment. If the site has no matching open page the preview uses HTTPS. Existing tabs, forms and archive entries stay in place.

Arc’s utility palette can extend outside the window. Here the editor stays inside it. In a short window it leaves the first 110 pt for Close and Expand Peek, narrows the gaps between controls and scrolls the tools if necessary. Clicking Done leaves the preview up. Closing the preview dismisses both and brings back the same Library list.

### 0.24.0 · Boost Size, Case and inactive previews

[Items 26, 27 and 30](https://github.com/crabrowser/cra/issues/2320) show each Size click advancing through 100%, 110%, 125%, 150%, 90% and back to 100%. The original 110%, 125%, 150% and 90% swatches under the pointer measure about (209,139,51), (199,71,34), (194,20,26) and (30,0,211) in the recording. The same warm hues mark AA, aa and Aa. Clicking a selected font tile restores the site’s own face. Exact fonts depend on the ones installed on the Mac.

A manual zoom, including a reset, takes precedence for that host in the Profile until the next Size change. Switching a design off brings back the last manual choice. The manual override is local to the device and omitted from a shared design. Inactive previews apply style, zoom and Zaps only while editing. The editor does not activate a disabled design or run its scripts. The enabled design keeps its original script permissions.

### 0.24.0 · Boost menu and Shuffle

[Items 28 and 29](https://github.com/crabrowser/cra/issues/2320) show Rename, Delete and Reset dimmed in the initial editor. After a first edit, Reset clears the appearance, Zaps and code together. The saved design remains in the list with its name, and Rename and Delete stay available. Undo reverses the reset. A design saved with Done is available on the next visit.

Shuffle can change both color handles, inversion, the three advanced sliders, font, case and Size in one action. It preserves Zaps, CSS and scripts. The distributions are estimates. We keep the sliders between 25 and 75 for legibility.

### 0.24.0 · Automatic Picture in Picture and Site Control

[Items 31 and 32](https://github.com/crabrowser/cra/issues/2320) show a playing video with an inline-only hint floating after a tab change and returning inline on selection. A paused player stays in the page. Only the automatically opened player closes on return. A manual request is independent of the site's automatic setting. The site’s document permissions policy still applies.

The recording at 4.76 s in item 32 shows a crossed-out lock beside Insecure on loopback HTTP. The footer button spans approximately 92 × 32 pt when normalized to the 236 pt card. HTTP omits the 43 pt Automatic Picture-In-Picture row. As a compatibility exception here, a saved origin preference is still editable. HTTPS changes Allowed to Blocked in place and retains it per Profile and origin. The local browser tests compare two HTTPS origins served entirely in the test Profile, a loopback server and a nested frame with Picture in Picture denied by its owner.

### 0.24.0 · New Folder command

[The shortcut experiment on Arc 1.152](https://github.com/crabrowser/cra/blob/main/docs/arc-reverse-engineering.md) for [issue 2516](https://github.com/crabrowser/cra/issues/2516) reports a naming dialog followed by a folder at the end of Pinned, with selected rows in sidebar order or no children when only the active tab is open. The prompt string is also present in Arc 1.178.2. The sheet uses the existing rename layout. Exact dimensions of the folder variant remain unmeasured.

The menu bar, shortcut, Command Bar and plus menu wait for Create. Cancel leaves the selection alone. Committing a group and naming it is one Undo step. The separate contextual New Folder with Items and subfolder actions retain inline naming.

### 0.24.0 · One tab in two windows

[The comparison in issue 2290](https://github.com/crabrowser/cra/issues/2290) and the December 22 observation of Arc 1.178.2 show the inactive window at 60% over its own Space. Both the toolbar and the page are dimmed. The address shows the host and the toolbar has no extension pins. Different window shapes leave dark margins in the inactive pane.

The switcher thumbnail can fill the gap while the destination attaches the running document. After 120 ms the inactive pane requests a single full-size image from the same selected tab. Large captures are scaled within 3200 × 2400 and compressed. The two-window test uses a high-contrast live link, samples the two sides of the edge, then verifies that a press on the inactive copy just brings it forward and a second press follows the link.

### 0.24.0 · Library rail in a short window

The [December rail measurements](https://github.com/crabrowser/cra/blob/main/docs/arc-reverse-engineering.md) put the first tile at y = 57 in a 420-point window, y = 85 at 760. The [Downloads recording](https://github.com/crabrowser/cra/issues/2320) gives the same center for a taller window, about 265 points down at 840 points high. The six-page rail now keeps two points between short tiles, drops its labels at 506 points and restores them at 507. The 100 ms fade and 140 ms return are estimates.

### 0.24.0 · Command Bar phrases

The menu attributes in the 1.178.2 disk image and [the alternate command names](https://github.com/crabrowser/cra/issues/2590) supply additional search terms. “Clear Tabs” finds Clear Unpinned Tabs, “Mini Window” opens Little Arc, and “View Spaces” opens the card strip. A single word such as “memory” also offers Task Manager while leaving a web search first outside Actions. The [full Actions list](https://github.com/crabrowser/cra/issues/2588) includes tab and window commands and scrolls to the final result. A new search returns to its first match. The relative scores are local estimates.

### 0.24.0 · Scripted navigation from a pin

[Arc 1.178.2 click observations](https://github.com/crabrowser/cra/blob/main/docs/arc-reverse-engineering.md) show that a script on a button or link can open a Peek by navigating to another host. The isolated preload listens during the trusted click for the actual navigation. A canceled click has no destination, a same-host link stays in the pin and a form submission retains its method. A later script does not inherit the click. Tests use two loopback hosts, a rewritten link, a canceled link, a button, and a POST.

### Sidebar controls on entry and exit

In the [Arc 1.177 recordings](https://github.com/crabrowser/cra/issues/1748), Clear starts 10 pt past the short divider and ends 18 pt from the sidebar’s right edge. The newer sidebar has a plain 10 pt bold label. The Library cards retain their arrow. In the first clip, the line shortens at 1.108 s and the word reaches resting contrast by 1.195 s. On exit its contrast falls to about 5% at 1.651 s before the long line returns. In the third clip the address masks at 1.035 s, the buttons reach 98% by 1.166 s, and the mask stays in place through the fade out. We leave room for Clear for 110 ms and for address controls for 150 ms. Pressing Clear and dragging away holds about 82% of the hover contrast and releasing outside leaves the tabs intact.

### 0.25.0 · Editing a Space from the Library

The [December measurements in Arc 1.177](https://github.com/crabrowser/cra/blob/main/docs/arc-reverse-engineering.md#the-theme-editors-entrance-and-blur-942-the-reporters-screenshot-and-recording-30-nov-2026) place the **window** at the card’s right edge. The editor itself is inset by 14 pt. Its 382 × 534 pt window can cross the top or side of the main browser, centering 266 pt above the click until the menu bar or Dock stops it. The left-side fallback on a narrow display is an inference. If the editor cannot fit on the display it opens inside the browser.

On macOS, a masked visual effect follows the card’s spring and uses the HUD material in dark mode. The same editor and controls drive both the isolated panel and the in-window picker. A pending edit only previews its own Space. Texture changes and presses on the color pad have their own Undo stack until dismissal, when the whole theme change enters the browser’s Undo stack. Appearance and the palette page remain browser preferences. Tests cover two work areas, overhang, dark and light appearance, reduced motion, preview isolation, dismissing, resizing and both levels of Undo.

### 0.25.0 · Little Arc and the first history entry

In [Arc 1.178.2](https://github.com/crabrowser/cra/pull/2104), the Little Arc address pill starts at 83 pt. A Back arrow at x 78 moves the pill to 113 pt only when there is a previous page. Forward remains available through the keyboard and menus. [The December 19 check](https://github.com/crabrowser/cra/issues/495) distinguishes ⌘[ from a two-finger swipe on the first entry. The former leaves the window open, the latter closes it.

The [December 22 mouse checks](https://github.com/crabrowser/cra/blob/main/docs/arc-reverse-engineering.md#back-closes-a-links-tab-and-history-outlasts-a-relaunch-arc-11721-9-nov-2026-github-273) in a regular window distinguish a macOS discrete swipe, including one emitted by a mouse driver, from a continuous trackpad gesture. Like a mouse Back button, that event stays in page history. The trackpad can return a Today tab to its opener, as can the toolbar and keyboard. Tests send both kinds of events and inspect tab selection and archive entries. A physical mouse driver hasn’t been tested.

### 0.25.0 · Duplicate and Control-Tab

[The original sidebar measurements](https://github.com/crabrowser/cra/blob/main/docs/arc-reverse-engineering.md#duplicate-arc-11731-live-19-nov-2026-issue-600) put the new item after its source and leave the source selected. [An Arc user’s account](https://github.com/crabrowser/cra/issues/2575) puts the copy next on Control-Tab. Arc’s saved file doesn’t record a visit at this point, so the exact lifetime is unknown. A duplicate pin stays unloaded until chosen, with its eligibility for Recent Tabs kept in memory in the copying window. Recent Tabs treats a duplicate split as one card. The test assigns ⌥⌘D in that Profile. The shipped shortcut remains unassigned, as in the 1.178.2 menu resources.

Tests check both directions of the switch with an unsent draft, duplication through the Command Bar, closing Site Control Center during Control-Tab and one Undo for a selection of Today tabs.

### 0.25.0 · Full-screen playback

[An Arc user reports](https://github.com/crabrowser/cra/issues/1171) that ⌘S can bring up the sidebar during full-screen playback. It now toggles the floating sidebar over the live page. The View menu, shortcut hint and Command Bar follow the overlay until the player exits. A second press, Escape or an outside click sends the overlay away. The three-second pause before it leaves an unattended pointer follows the existing Reveal Tab interaction and is an estimate. Clicking the docking control itself still leaves the player and docks the sidebar.

Tests cover originally hidden and originally docked sidebars. A canvas stream plays in a video element in Chromium full screen. Its clock must advance with the overlay open. Selecting a different page must release the first element and restore the window.

### 0.25.0 · Full-screen reminder and swipe dismissal

In [this 2× recording of Arc](https://github.com/crabrowser/cra/issues/1966), the notice measures about 207 × 42 points at rest. It reaches 51% of its width after 50 ms, 97% after 133 ms and about 104.4% at 217 ms. The fade settles before the scale does. On dismissal the notice contracts to about 88%, 67% and 44% after 33, 67 and 100 ms respectively, disappearing by 133 ms. The corner offsets and the 16-point gesture threshold are estimates. Reduced motion skips the spring.

The Escape reminder uses a nonmodal top layer. The browser test checks its color in the composed window, the video's focus and playback time, and dismissal when the sidebar appears. Tests for the other notices cover both swipe directions, a drag over Share, momentum, and a second copy arriving during dismissal.

### 0.25.0 · Folder listings when the last window closes

[Direct observation of quitting and restoring Arc](https://github.com/crabrowser/cra/blob/main/docs/arc-reverse-engineering.md#return-in-the-command-bar-and-closed-folders-that-keep-their-tab-arc-1171-2-nov-2026-issue-85) and [the account of closing one window](https://github.com/crabrowser/cra/issues/2601) describe different paths. The latter is a recollection. A restored window retains its individual list of pins under closed folders. After closing the last browser window with the app still running, its replacement inherits which folders are collapsed. It has no list of other pins from the previous window. As before, the currently selected pin always remains visible.

The browser test exercises both sequences with the same folder and pin. It leaves Settings open while the final browser window closes and then activates the application again.

### 0.26.0 · Extension selections

The [Chrome tabs API](https://developer.chrome.com/docs/extensions/reference/api/tabs#method-highlight) accepts indices for `highlight` and IDs for `update`. [Chromium’s selection rules](https://github.com/chromium/chromium/blob/main/chrome/browser/extensions/api/tabs/tabs_api.cc) focus the first requested index and include the rest of the same split. Adding to the selection through `update` activates the new tab. Removing a selected pane unhighlights the split. At least one tab must remain selected. Reordering the same set of indices can change focus without changing the highlighted set.

A window reports the active page and its multi-selection to its own extension hosts. Only live pages registered with the requesting Profile appear. Shared Favorites can accompany rows in either of that Profile’s Spaces. Mixed-Space requests fail together. The same renderer that handles a sidebar press checks the requested pages again, lists any pins in closed folders, and acknowledges the selection after render. The extension receives the same list of panes from its returned window, `tabs.query` and `tabs.onHighlighted`. Tests exercise both an extension page and a Manifest V3 worker.

### 0.26.0 · Do Not Track

Arc 1.178.2’s English resources 5564–5567 show the label and confirmation explaining that sites can ignore the request. The importer reads the Boolean `enable_do_not_track` from the selected Profile’s Preferences, named by [Chromium’s kEnableDoNotTrack](https://github.com/chromium/chromium/blob/main/chrome/common/pref_names.h). The network switch sends the header on HTTP and HTTPS. Electron does not expose Chromium’s matching renderer preference. A local HTTP test checks the actual header before and after confirmation, on a live document with a draft, in a different Profile, in a private window and after restart.

### 0.26.0 · Mini Player playback and motion

[The report](https://github.com/crabrowser/cra/issues/1818) distinguishes leaving an already-paused tab from pausing an existing player. A current player stays available when paused on the shelf. Returning to the source resets that eligibility. When a playing video leaves the foreground, the shelf waits for the automatic Picture in Picture decision, including for a video inside an accessible iframe.

In the [Arc clip](https://github.com/user-attachments/assets/bf1a2c25-dd1f-4674-88d7-a6d074b19f1e), frames 32–43, 352–361 and 381–391 put the player’s top at y 95 folded and y 62 expanded. Fitting the presentation timestamps across the three movements gives a 200 ms height transition. The fixed lower row stays at y 112. The title’s baseline follows the upper edge and fades behind the controls. Title brightness reaches about 38% at 60 ms and 72% at 100 ms while opening, then drops to roughly a third within 35 ms of folding. The test samples the renderer’s live transitions in both directions.

### 0.26.0 · Quit and floating sidebars

[The General settings and Quit captures](https://github.com/crabrowser/cra/issues/1999) show the warning enabled on a fresh install and the option to suppress it. The startup default applies once you finish setup. A pre-existing or migrated preference takes priority, and the introductory window can close without asking. A separate [recording on an empty Space and an open page](https://github.com/crabrowser/cra/issues/1977) shows the first sidebar remaining under the dimmed sheet, while the second folds away. The window remains modal while the card is visible.

The [Quit recording](https://github.com/user-attachments/assets/78cf2175-a06b-41ce-99e1-01e9ab48291e) shows the button center descending and returning over about 15 frames at 60 fps. A 32 pt translation at 250 ms with ease-in-out fits the opening to 0.6 pt RMS. In Dark, measurements of the open page and sidebar under the sheet gave a remaining contrast of about 33% plus 13 out of 255. Light and Dark captures put the 18 pt heading at x 39, y 120 and the three buttons at x 27.5, 219.5 and 337. The Quit test checks motion at 0, 125 and 250 ms, the reduced-motion path and focus returning to an unfinished Command Bar search.

### 0.26.0 · Little Arc destinations

The [Air Traffic Control observations](https://github.com/VictorKildahl/cra/blob/main/docs/arc-reverse-engineering.md#air-traffic-control-arc-1170-26-oct-2026-live-via-ax--window-captures) include a Little Arc destination with a specific Space inside it. The Space supplies the Profile. The main window keeps its current Space. The original editor displayed a blank choice for this combination. The import review and settings here show the association so you can verify or remove it. Direct Profile destinations were added in 0.51.0. The restart test checks both an incoming URL and a typed address using two real Profiles.

### 0.26.0 · Links from another app

The [empty window report](https://github.com/crabrowser/cra/issues/1296) and [focus comparison](https://github.com/crabrowser/cra/issues/1332) distinguish a drop on an empty window from a drop on an open page. The first opens and activates a new tab. On a regular web page, a single external web link can open a Peek without activating the window. An editor or a site's own drop target retains the drop. Files, HTML captions, synthetic events and drags that started in the same document are excluded. The tests use Chromium drag events, a separate foreground window and a live draft.

[Command Bar shortcuts](https://github.com/crabrowser/cra/issues/1428) distinguish Copy URL from a command that switches tabs. Copy URL keeps the current draft and selection. History dismisses the field. The [app-switching follow-up](https://github.com/crabrowser/cra/issues/1427) also confirms that returning to the app accepts input in the preserved field.

### 0.26.0 · Download manager extensions

[Chrome’s downloads API](https://developer.chrome.com/docs/extensions/reference/api/downloads) and an [example of cancellation followed by erasure](https://github.com/crabrowser/cra/issues/1382) inform this subset. A Manifest V3 worker or extension page can observe creation, changes and erasure, search, pause, resume, cancel and erase by ID. The tests exercise a partially received file, callback and Promise APIs, restart, permission and Profile boundaries, the tray, Library and surviving disk contents. Regular expression filters, bulk erase, destination overrides, file removal and launching a new transfer from an extension are outside this subset.

### 0.27.0 · Colorless Spaces and picker controls

[Arc’s two default fills](https://github.com/crabrowser/cra/blob/main/docs/arc-reverse-engineering.md) use #C8CAFF and #FFE5E5 at 50% in Light, #01021F and #1A001F at 80% in Dark and a blue primary key. They can come from an absent window theme or an explicit pair of backgrounds. The picker opens without handles for both. It keeps both imported fills, their precision and their textures for Undo. Clearing the last color restores the default backgrounds. A manually set intensity of 80% survives even in Light.

In the 400 × 602 [picker recording](https://github.com/crabrowser/cra/issues/942), the primary ring centers near (287.5, 259). Its inside and outside diameters measure about 35 and 45 points. The active palette arrow occupies about 8 × 15 points. Light Appearance appears in two lines, centered 16 points below the stationary pointer after roughly 630 ms. Its bubble measures about 89 × 44 and fades for about 230 ms after exit. The two editor surfaces use the same component. Video compression and the display’s transfer function affect shadow and color samples. The preset keys come from the saved colors.

### 0.27.0 · Extension side panels

Arc 1.178.2 includes a browser side panel manager, title and visibility callbacks and `extensionSidePanelPreferredWidth`. [Chromium’s API](https://developer.chrome.com/docs/extensions/reference/api/sidePanel) defines the window and tab scopes. Its [options service](https://github.com/chromium/chromium/blob/main/chrome/browser/extensions/api/side_panel/side_panel_service.cc) distinguishes an extension’s default from an override on one tab and saves the icon click setting under `open_side_panel_on_icon_click`. The switch reads this flag only for an extension in the reviewed list. Binary and XML property lists can supply the width as a real or integer.

The implementation reserves the permission-gated namespace before the extension host freezes the API. Service workers and extension pages use the same main-process checks. The panel is a separate sandboxed Chromium view with a title and divider in the browser layer. A click request is scoped to the current Profile, page, extension and window and expires after five seconds or one use. A tab-specific close cannot remove a window-wide panel. The window-level panel resumes on other tabs with no override. Incognito and Little Arc are excluded. When a live tab moves to a different regular window or a Blank Window, the same tab panel follows it with its draft intact. Its old window reports a close and the new one reports an open. Content-script gestures and restoring a panel after a page reload during transfer are outside this subset.

The right alignment, 360 pt default, 240–800 pt preferred width range and 34 pt header are estimates. Check the right margin after a width-only window resize, the focused field on open, preserved page and panel drafts when switching, web links, disabling, restart, and keyboard and pointer access to the divider.

### 0.27.0 · Downloads requested by an extension

The [download method](https://developer.chrome.com/docs/extensions/reference/api/downloads#method-download) returns a numeric transfer ID. The worker and extension page both use Chromium’s live transfer, the same Library row and the same events. This implementation accepts simple GET requests, requires a native Save dialog and limits redirects to the original origin. An empty, dedicated initiator identifies each approval. The tests request the same URL in a tab while a chooser is open, confirm that only the chosen transfer can replace the selected file, and pause and resume a partially received response from the worker’s ID.

### 0.27.0 · Update Complete

[The two Arc recordings in issue 2002](https://github.com/crabrowser/cra/issues/2002) put the installed card’s lower edge at the same height as the update pill. Its 80 pt surface has a 24 pt header, a 20 pt close target and two 24 pt actions with 4 pt above and below them. The heart and gift are 13 pt high. The highlight crosses the heart around 3, 7, 11 and 15 seconds. The 4 s light pass and 50%, 71% and full intensities approximate the recorded sweep and hover states. The older availability recording also shows the 232 pt action easing inward by about 3.5 pt on both sides. Only its face scales to 97%, so a press next to the edge still lands on the action.

**See What’s New** opens the installed build comparison. **Gift Arc** opens the project’s existing share dialog without dismissing the card. The available action opens a build review because the app has no signed automatic installer.

### 0.27.0 · Dark Quit sheet

The single-scale [Quit reference](https://github.com/crabrowser/cra/issues/1999) shows a 450 × 248 pt panel. The dark swatch at the center reads #151c30 in sRGB. The three button interiors measure 175, 109 and 85 pt wide, with the secondary edges split across the neighboring background and the inside of the control. The Cancel and Return keycaps remain 35 × 20 and 28 × 20 pt. A comparison of six Mac font samples at this scale put the title closest with weight 665 and a 0.2 pt stroke. The fractional edge and type adjustments are specific to single-scale displays. The capture uses a different app icon.

### 0.28.0 · Visit types and extension access

The [Chromium transition definitions](https://chromium.googlesource.com/chromium/src/+/main/ui/base/page_transition_types.h) assign the low byte to the core navigation type. The switch keeps this on eligible web history rows. It retains the existing subframe, redirect, time, URL and visibility filters. A form submission is a type label only. Input, bodies and replay data stay out. Visits already grouped in a single millisecond retain one type. Unclassified and legacy visits use the ordinary link default. The new sparse index shares the lifetime of the visit through a cascading foreign key.

The [extension history API](https://developer.chrome.com/docs/extensions/reference/api/history) is available in extension documents and workers declaring the permission. Access also requires a grant under **Details**. Search defaults to the last 24 hours and 100 URLs. An explicit range includes its start and excludes its end. Matching uses literal words in titles and addresses. Searches return up to 10,000 URLs or 8 MB of text. Individual visit queries return up to 50,000 timestamps. IDs are local to the Profile. The browser has no complete referrer graph and reports the unknown referring ID as zero. The reader runs off the main thread and gives pending Command Bar searches priority.

Imported visits are searchable without replaying live visit events. Deleting the last visit to an address emits a removal. The full-clear event has an empty list. Editing always requires a separate browser confirmation in an active window of the same Profile. This limits unattended extensions that automatically maintain browsing history. Revoking the grant or unloading a package invalidates an outstanding query or confirmation.

### 0.28.0 · Favorite preview placement and calendar grid

[The light Live Calendar capture](https://github.com/crabrowser/cra/issues/992) shows a 106 × 47 tile at (122, 120) and the 238 × 255 card at (225, 164). In the [2× Gmail recording](https://github.com/user-attachments/assets/d0643088-fdbe-4708-b973-f3d362a5c651), a 70 pt tile ends near (161, 175) and the card begins at (158, 172). In both cases the corner overlaps by three points on both axes. The window bounds still limit placement. Ordinary pinned rows keep the side placement.

The mail recording holds the left and top edges near physical pixels 316 and 344 as the right edge reaches 791. Frames 130–136 show a partial exit immediately returning to full size, so re-entry reverses the short scale and opacity animation. The light calendar has lines spanning the whole card in 42 pt increments, starting 12 pt below the top edge. A direct 1× comparison places the first ink of the hour labels four points from the left. The gear has eight teeth on a 16 pt silhouette and a five-point circular opening. The plus spans 12 pt with rounded stroke ends. The two-point clock line starts at 41 pt with a six-point dot and stops five points from the right. The Calendar Favorite in that capture measures 14 × 14 pt. Its top and bottom blues are #346ef3 and #3479f9. The 16 pt Slack mark has a blue left arm. The Calendar day advances at local midnight and refreshes on returning to the window. The warm brown comes from the yellow Space capture. The line in other light palettes, event colors and light mail material still need direct comparison.

### 0.28.0 · Switch staging

A switch with one million synthetic visits, 29,990 additional pins, 120,000 archive rows and four separate previews verified the unchanged source folder, counts, restart and history worker in 46 seconds on the development machine. It recorded 200,000 typed and 199,998 reloaded visits. The median time to write a batch was 1.9 ms and the 95th percentile was 8.4 ms. This fixture has many visits to the same addresses.

For 500,000 visits including 450,000 distinct addresses, capping each batch at 96 new addresses brought the median from 8 to 3.1 ms and the 95th percentile from 20.8 to 11.8 ms. An occasional batch still took over 200 ms. Each accepted visit, its type, date grouping and address ranking commit together. Measurements vary with CPU, disk and library contents. Run `npm run test:switch -- distinct` and `npm run test:switch -- limits --review` to measure both cases.

The regular SQLite writer still commits each batch and retains automatic checkpointing. When at least 720 pages are waiting, a separate connection can perform a [passive checkpoint](https://www.sqlite.org/pragma.html#pragma_wal_checkpoint) between batches. It reads no source data and never waits on the browser’s history reader. Two runs of the distinct-address case saw the 95th percentile fall to 6.2 and 4.2 ms. The longest single batch still took 146 ms. Run `node --import tsx --test tests/stress/checkpoint.test.ts` after building to exercise an open reader, shared requests and shutdown.

The `--cancel` option stops the switch after staging every visit and verifies the old sidebar, database and source files after restart. With 500,000 visits the previous single delete blocked the event loop for 22 seconds. Deleting unpublished rows in groups of 384 took 11 seconds, with a 95th percentile timer gap of 7.7 ms and a maximum gap of 85.5 ms. The staging record remains until all tables and captures are cleaned up.

### 0.28.0 · Returning a Favorite to its saved page

[The Mac behavior report](https://github.com/crabrowser/cra/issues/1460) records two different outcomes in Arc 1.176.1. Double-clicking an away Favorite dismisses that tab’s Peek and returns to the saved URL. At the saved URL, a double-click leaves the current document and any open Peek intact. The [split tile report](https://github.com/crabrowser/cra/issues/264) identifies the affected pane. A pending call or unsaved-changes prompt still takes priority. Cancelling leaves the draft and the page underneath untouched.

### 0.28.0 · Extension menus

[Chrome’s menu API](https://developer.chrome.com/docs/extensions/reference/api/contextMenus) covers the six top-level action commands, updates, selection substitution and click arguments. [Chromium’s matcher](https://chromium.googlesource.com/chromium/src/+/main/chrome/browser/extensions/context_menu_matcher.cc) and [menu manager](https://chromium.googlesource.com/chromium/src/+/main/chrome/browser/extensions/menu_manager.cc) also describe how radio groups, checkbox clicks and deferred worker registrations behave.

The page, frame, selected text and link or media target come from the actual native click. A command loses its target if that frame or tab goes away. The extension must declare `contextMenus`. Each Profile retains a separate tree for each Manifest V3 worker, checked against the installed package path and version on load. The local limits are 1,000 items, 16 levels and 524,288 UTF-16 code units of serialized item text per extension. A callback function stays in the extension document that registered it. Background workers can use the regular click event after a restart.

### 0.28.0 · App icon during Switch

[The Mac Dock observation](https://github.com/crabrowser/cra/blob/main/docs/arc-reverse-engineering.md#the-app-icon-on-the-app-arc-11741-victors-arc-22-nov-2026) identifies `currentAppIconName = arc.schoolbook`. The English labels in 1.178.2 give the spelling and case of the seven icon names. The other six use that same namespace here. The switch reads just the current choice. Unknown values leave the local choice in place. The selected drawing is already part of the build. No path, image, Finder metadata or code is imported.

[Apple’s Dock tile plug-in](https://developer.apple.com/documentation/appkit/nsdocktileplugin) runs in a system process. The [Info.plist key](https://developer.apple.com/documentation/bundleresources/information-property-list/nsdocktileplugin) names a signed, universal AppKit bundle in Contents/PlugIns. It reads a single integer from the packaged app’s defaults and draws an embedded alternate, leaving the original tile to macOS for zero or an unknown value. A change notification has no payload. Tests load the plug-in, exercise it with a stand-in tile and check the package signatures. Finder still shows the original drawing. The app never writes custom icon metadata to its own signed bundle.

### 0.29.0 · Extension actions

The [Chrome action API](https://developer.chrome.com/docs/extensions/reference/api/action) and its [Chromium implementation](https://chromium.googlesource.com/chromium/src/+/main/chrome/browser/extensions/api/extension_action/extension_action_api.cc) distinguish the extension’s defaults from a tab’s overrides. Chrome also distinguishes a blank badge from a cleared tab override. The extension host alone returned success for enable and disable operations, always returned a pinned action and discarded Manifest V3 canvas drawings.

A real extension worker now changes its action on a page, sends a drawing from an OffscreenCanvas and receives the pin and unpin events. Tests check the live badge colors, enabled state, title, icon and popup. A new document clears local overrides. A same-document change keeps them. A disabled action can still be managed from its context menu. This does not implement declarative content rules. The icon path accepts up to 16 ImageData sizes with at most 512 pixels on a side and 524,288 pixels in all.

### 0.29.0 · Searches from extensions

[Chrome’s search API](https://developer.chrome.com/docs/extensions/reference/api/search) and [the browser implementation](https://chromium.googlesource.com/chromium/src/+/main/chrome/browser/extensions/api/search/search_api.cc) use the default provider for the entire query. An extension that declares `search` can display results in the current tab, a specific tab, a new tab or a separate browser window. A tab ID cannot be combined with a disposition. A URL-shaped query still goes to the search engine. The integration tests select a local custom default, send an accented query with an ampersand, and check a worker callback when the target belongs to another Profile.

### 0.29.0 · One unnamed Space

[Arc 1.171 measurements](https://github.com/crabrowser/cra/blob/main/docs/arc-reverse-engineering.md#one-space-arc-1171-static) and Arc 1.178.2’s “Show Space Header” and “Hide Space Header” menu titles distinguish an untitled Space with no icon from a named Space or one with an icon. The switch remembers that difference and reads `showSpaceHeaderOnSingleUnnamedSpaces` with Arc preferences.

With the sidebar address field visible, the line dividing Today sits 54.5 pt below the Favorites or address field when the header is shown. With the header hidden, the gaps measure 18.5 pt below Favorites and 15.5 pt below the address field. Each pinned row adds 41 pt. The first Today row begins 11.5 pt below the line. The tests exercise each combination and a folded section restored from disk. A hidden header always leaves its pins accessible.

### 0.29.0 · Website questions on Intel Tahoe

In the [standalone Cocoa check](https://github.com/AndyTechCoder/arc/actions/runs/51921736879), AppKit created a panel, attached it to a window and focused its response field. The system alert on the same Mac blocked inside `NSAlert.init` while decoding the system nib. This reproduces the problem on the hosted macOS 26 Intel image without Electron. It does not establish that every Mac has this issue.

On Intel macOS 26 the browser builds its attached panel directly with AppKit controls. The prompt still belongs to the page that opened it. Closing, replacing or navigating away from that document cancels the response. Both implementations use the same test for the displayed origin, editor focus, selection, Return, Escape, repeated questions, a long scrolling message and a Unicode response.

### 0.30.0 · Command Bar folder destinations

[Observed in Arc 1.174.3](https://github.com/crabrowser/cra/issues/1040), Open and Pin to show the Space, ancestor folders and final name separately. A plain parent name lists that folder. The Pin action appends to the destination and follows the running tab to its new Space. An explicit [Pin to search](https://github.com/crabrowser/cra/issues/2798) offers the full list below the literal search. The matching rules for a misspelled word, a path prefix or a name with accents are estimates.

The tests cover an open page and a live Peek, 363 folders, a jump to the last row, scrolling away from the highlighted option, then narrowing to a nested destination. The scrolling list keeps its active accessibility option mounted and a 50 pt row pitch. The folder query stays out of online search suggestions.

### 0.30.0 · Favorites invitation

Closing the [empty Favorites card](https://github.com/crabrowser/cra/blob/main/docs/arc-reverse-engineering.md#favorites-empty-state-arc-1171-live-3-nov-issue-157) writes `topAppsEmptyStateDismissedForProfiles`. This is a separate choice from removing the last Favorite. The switch reads it with the other Profile preferences. The supported list and map encodings are estimates tested on synthetic property lists. The old single value applies only to Default. A missing or unreadable preference leaves the previous behavior in place for empty Profiles.

### 0.30.0 · Website alerts and confirmations

[Electron’s JavaScript dialog handler](https://github.com/electron/electron/blob/v45.8.2/lib/browser/api/web-contents.ts) normally opens a message box, which [creates an NSAlert on macOS](https://github.com/electron/electron/blob/v45.8.2/shell/browser/ui/message_box_mac.mm). The browser keeps Chromium’s `alert` and `confirm` entry points and presents their requests through the same attached sheet as a prompt. This gives the three APIs a shared origin label and suppression choice. Only a text prompt has an editor.

The per-guest adapter depends on the internal `-run-dialog` and `-cancel-dialogs` events in Electron 45. Recheck both on upgrades. The browser test leaves DevTools dialogs unanswered so it sees the actual sheet. It exercises all three questions in one task, checks the JavaScript return types, then navigates and checks the new document can ask again. These tests cover active documents, a same-origin frame, a restricted document and a background tab.

### 0.30.0 · Audio after an interrupted Cast

[Chromium’s Opus encoder](https://github.com/chromium/chromium/blob/main/media/audio/audio_opus_encoder.cc) bases output time on the first input timestamp and a count of the samples encoded. A pause in capture can leave every later packet outside the sender’s 800 ms window, even while video continues. The sender now remembers where the audio timeline skips so packets already in the encoder keep their old times and later packets return to the live video clock.

The loopback test interrupts capture for 1.2 seconds without stopping the track. It checks continuous delivery before and after the gap, the jump on the 48 kHz RTP clock and decoded sound from the recovered packets. Unit tests also cover an interruption halfway through a packet, an input clock reset, a backed-up encoder and rounding with 128-sample inputs.

### 0.30.0 · Application confirmations on Intel Tahoe

In an [isolated Electron run on Intel macOS 26](https://github.com/AndyTechCoder/arc/actions/runs/51924741271), a message box with a 1.5-second dismissal timer took 25.4 seconds to finish. A separate AppKit test on this image stalled on NSAlert creation. Directly assembled panels remained responsive. The app now uses the same native panel controls as the site prompts for browser-owned confirmations on Intel Tahoe. Other systems retain their platform message boxes.

A browser decision can be asynchronous, synchronous with a parent window or synchronous during quit without a remaining window. The adapter carries the caller’s default and cancel buttons, detail text and optional checkbox through each applicable route. A missing answer or a missing parent for an attached confirmation returns the cancel choice. Web pages cannot choose these buttons or supply a permission grant.

### 0.30.0 · Most visited sites for extensions

[Chrome’s topSites API](https://developer.chrome.com/docs/extensions/reference/api/topSites) returns addresses and titles. The Profile manager offers a separate opt-in for each extension that declares the permission. It works in extension pages and Manifest V3 workers. The browser checks the grant again after a background read and forgets it on removal.

The ranking follows Chromium’s [segment names](https://github.com/chromium/chromium/blob/main/components/history/core/browser/visitsegment_database.cc), [daily score](https://github.com/chromium/chromium/blob/main/components/history/core/browser/segment_scorer.cc) and [list limits](https://github.com/chromium/chromium/blob/main/components/history/core/browser/top_sites_constants.h). It groups each path across common mobile and desktop host aliases. Visits on different local days contribute separately, with diminishing returns for repeats on one day. The returned address comes from a real visit. Dates, scores and counts stay local.

The local visit index identifies typed and bookmark visits, including those from Arc. Since 0.144.0 a recorded link can also contribute to the page that led to it. Unattributed clicks still stay out, so the order can differ from Chrome. A dedicated history worker scans on demand, leaving Command Bar searches on their own worker.

### 0.30.0 · Floating Boost editor

In [recordings 25–27](https://github.com/crabrowser/cra/issues/2320) the Boost panel straddles the right edge of a window with space beside it. In 26 the browser ends near x = 1184 and the panel near x = 1274. The panel’s height of 581 pixels corresponds to 588 points. The resulting overhang is about half the 183-point width. The [screen-edge measurements](https://github.com/crabrowser/cra/blob/main/docs/arc-parity.md#boosts-measured-arc-11721-victors-arc-7-nov-2026) give 10 points of clearance and a vertical offset of 215 points. The Mac panel uses both measurements, constrained to that display’s work area. Code expands from the trailing edge to 480 points, moving right if necessary. The panel opens at its original position after dismissal.

The palette runs in a sandboxed child window. It receives the design being edited, the current site origin, appearance, selector and undo state. The browser owns the actual page, manages the undo stack and checks the origin again on script confirmation. A fast drag or CSS edit can stay ahead of the round trip, so a response from an earlier edit cannot move the cursor back. The in-window editor remains available on other platforms and small displays. For comparison, launch with `ARC_BOOST_PANEL=0` or `ARC_BOOST_PANEL=1`.

The warning image is significant on this system. In the [standalone browser test](https://github.com/AndyTechCoder/arc/actions/runs/51929255812), preparing an extension warning stalled before the panel appeared. With [the system warning symbol](https://github.com/AndyTechCoder/arc/actions/runs/51929834060) in place of the named caution image, the same six decisions finished, including the long permission list, an optional checkbox, leaving a page and quitting with no parent window.

### 0.30.0 · Cleared and split archives

The 1.178.2 image includes `clearButton`, `clearTabGroup` and `spaceID_legacy` with the Archive record names. The [Archive observations](https://github.com/crabrowser/cra/blob/main/docs/arc-reverse-engineering.md#archive-storablearchiveitemsjson) describe a copied sidebar item in each record. The importer accepts both clearing reasons and uses the legacy Space identifier only in the absence of an explicit source.

A split record can identify its panes through the same ordered child identifiers as the sidebar. A complete group with two to four unambiguous web addresses becomes one tab, with fresh local identifiers. Orientation, focus, proportions and each page’s mute setting are preserved. The guided switch can also bring over the individual icons. Repeated identifiers, conflicting parents and missing panes leave the surviving pages separate. Tests use synthetic records and verify the restored pages in a live window. The range of archive formats emitted by every Arc version remains unverified.

### 0.31.0 · Archived folders

Arc 1.178.2 includes a Folder subtitle in the Archive, a “Folder restored to … Click to view.” confirmation, a folder archiving feature flag and separate messages for restoring a folder and finding its children. The [1.176.1 deletion observation](https://github.com/crabrowser/cra/pull/1207) above still governs Delete Folder in this browser. The new persistent case is limited to explicit list records in an imported Archive. Arc versions and settings can differ. The app does not infer a folder from adjacent closures.

The importer uses ordered child identifiers as it does for the sidebar. Links require a unique source and compatible parent, exclude cyclic paths and stop at 64 ancestors. Library restore gathers the remaining children in one undoable operation. Reopen Last Closed Tab restores the folder structure first and places tabs at their saved positions as they return. The ordering of mixed tabs, nested lists and splits is an implementation choice pending a recording of that case. Folder rows never contain copies of their tabs.

`npm run test:switch -- limits --review --folders` exercises the built worker, sidebar version choices, staging, restart and restore with 12,000 folders and 108,000 explicitly linked pins alongside one million visits.

### 0.31.0 · Translate Selection

Arc 1.178.2’s English Chromium resources include “Translate Selection to …” (7776), “Selection Not in …” (11062), “Translate Options” (11070) and “Translate Full Page” (11074). [Chromium’s partial translation view](https://github.com/chromium/chromium/blob/main/chrome/browser/ui/views/translate/partial_translate_bubble_view.cc) puts a language tab strip between a translation glyph and Options and Close. The selected passage is selectable, with 20 pt horizontal insets on the tabs.

The panel here uses the same local Bergamot models as page translation. Source correction, retry and switching languages stay within the current document. A separate worker prevents a pending page translation from overwriting the selection or vice versa. A 368 pt width, top placement, dedicated Copy button, 5,000-character limit and fallback when both languages match are implementation choices. The bundled strings establish the labels, but do not establish which Arc versions and platforms enabled the item.

### 0.32.0 · File icons for download managers

[Chrome’s downloads API](https://developer.chrome.com/docs/extensions/reference/api/downloads#method-getFileIcon) makes an icon available from the creation event onward. Extension pages and Manifest V3 workers can use either a callback or a promise. Only a visible download ID in the calling Profile is eligible. The browser renders the type at 16 or 32 px using the fixed list of CoreTypes resources already used in the Library, with locally drawn fallbacks. Restarting keeps the ID usable. Erasing the entry invalidates it. A lookup never asks Finder for a preview of the user’s file.

### 0.32.0 · History swipe indicator

[Arc’s Mac history gestures](https://github.com/VictorKildahl/cra/blob/main/docs/arc-reverse-engineering.md#back-closes-a-links-tab-and-history-outlasts-a-relaunch) use Chromium’s HistorySwiper with separate handling for the first page of a tab. [HistoryOverlayController](https://github.com/chromium/chromium/blob/main/chrome/browser/ui/cocoa/history_overlay_controller.mm) defines the visual geometry. An ellipse slides into the active pane by up to 70 pt. Its black fill tracks the completion fraction between 25% and 65%. At full travel the height grows from 140 to 150 pt and the fill reaches 75%. The indicator fades in place for 400 ms on release. Reduce Motion skips the fade.

The Mac resources in Arc 1.178.2 include both heavy arrows and the newer rounded pair. The latter occupy 212 × 204 pixels of a 256 px canvas. The browser draws a rounded arrow with the same proportions in a 50 pt slot, ten points from the end of the ellipse. The [browser tests](../tests/e2e/historySwipe.spec.ts) check the visible width, symmetry, shade and cancellation on a live page.

When AppKit supplies two indirect touches alongside a precise wheel, [HistorySwiper](https://github.com/chromium/chromium/blob/main/chrome/browser/renderer_host/chrome_render_widget_host_view_mac_history_swiper.mm) measures travel against 8% of the physical trackpad width. We use its direction and cumulative vertical movement checks. A 150 ms pairing window is an estimate. A trusted wheel over an eligible target is still required. Crossing the starting point withdraws the arrow. A second page in the opposite direction needs its own gesture. Phased devices without these touches, such as a Magic Mouse, use 200 pt of accumulated Cocoa movement. A vertical excursion above 30 pt and 1.5 times the horizontal distance cancels that gesture. Both paths respect the system’s Swipe between pages setting. Space paging still receives the phases. Unphased wheels retain the 64 pt fallback. Browser tests also cover a site cancelling the wheel from a later listener on the window. Native calculation tests and simulated phase events cover these rules. Physical travel and release timing still need checking on a real trackpad and Magic Mouse.

### 0.32.0 · Older Mac preferences

The 1.178.2 Mac preferences include `translateSourceLanguagesAlwaysOrNever`, `developerModeEnabledForHosts`, separate badge switches and `commandBarSearchSuggestionsPrivacyHasBeenExplicitlyDismissed`. The latter hides only the information button. It grants no permission to contact a search provider. A modern host list or Developer Mode file takes priority, including when empty.

The importer recognizes language codes paired with explicit always/never strings and matching empty enum cases. These encodings are inferred from the setting names and tested with generated files. Unrecognized or numeric choices are ignored. A language block in the Mac list or a Chromium Profile overrides an automatic rule. A pair with a specified destination takes priority over a rule that follows the current destination. Both automatic forms await approval.

### 0.32.0 · Live Calendar choices

The 1.178.2 Mac app names `liveCalendarPreviewPreferences`, `liveCalendarBadgePreferences`, `liveCalendarNotificationPreferences`, `liveItemID` and `topAppsSubtitleDisabledHosts`. Its Live Calendar choices include On Start, Two Minutes Before, Five Minutes Before and Ten Minutes Before. The switch accepts explicit on/off values and the named link intervals, including Never. Unknown values stay behind.

The importer checks a matching live item first, then a matching sidebar ID. It ignores repeated IDs and skips joins to historical sidebars and Markdown. A hidden subtitle for a hostname is a fallback for Favorites. These relationships and dictionary encodings are inferred and tested with generated records. The review counts affected pins per Profile. Service toggles are a separate choice, unchecked by default. Importing these settings does not require opening an account or receiving an event.

### 0.32.0 · Remembering Library

Arc 1.178.2 names `lastSelectedHomePage`, `eligibleToSeeAutoArchiveEducationBanner` and the six Library sections. Swift’s storage names for Media and Easels are `screenshotsAndCaptures` and `easelsAndNotes`. The two JSON filenames, string and enum encodings and scope of the selection are inferred. Tests use synthetic saves with both matching and conflicting fields. The switch skips conflicts, reads only the page name from Home and Library files and keeps the dismissed banner state only when Arc explicitly marked it ineligible.

The last chosen section survives a relaunch. Other open windows retain their own selection. The two device choices are recorded after a successful switch, including the recovery path if the Library write is interrupted. Neither can turn on folder monitoring or site access.

### 0.32.0 · Sidebar titles at standard density

The [263 pt sidebar in issue 2206](https://github.com/crabrowser/cra/issues/2206) has a 106 × 14 px short pinned title and a 192 × 14 px active title. On [macOS 15](https://github.com/AndyTechCoder/arc/actions/runs/51942955704), I compared the same labels at 900 combinations of weight, tracking, word spacing and starting position. Each variant reused the live font size, inner padding, smoothing, box width and foreground. The score is the sum of squared differences in foreground coverage divided by the reference label’s total coverage.

The best combined trial for the two titles used a weight of 380, 0.0015 em of tracking and an inset reduced by a quarter point. It measured 0.01485 and 0.01528, down from 0.01985 and 0.03433. These trial scores apply only to those two labels. The Space name has its own tracking and keeps the original total padding. The New Tab sample showed little change so its spacing stays as measured previously. Retina styling is unchanged.

### 0.33.0 · Extension zoom settings

[Chrome’s tab API](https://developer.chrome.com/docs/extensions/reference/api/tabs#method-setZoomSettings) distinguishes an automatic site level from automatic, manual and disabled settings confined to one tab. The [Chromium implementation](https://github.com/chromium/chromium/blob/main/chrome/browser/extensions/api/tabs/tabs_api.cc) rejects a per-origin scope in manual or disabled mode. [ZoomController](https://github.com/chromium/chromium/blob/main/components/zoom/zoom_controller.cc) clears isolated and manual settings when a new main document commits. A same-document change keeps the setting, as does a tab handoff between windows.

[Electron 45’s isolated mode](https://github.com/electron/electron/blob/v45.8.2/shell/browser/web_contents_zoom_controller.cc) separates the physical scale of one WebContents from the other pages of its host. The extension sees the requested factor in manual mode while the underlying page uses the Profile default. This also handles a nonstandard default such as 90%. Disabled mode locks the View and site controls, rejects extension changes to the factor and keeps following the Profile default. Leaving a temporary mode restores the existing site value or Boost. Disabling the extension releases its overrides.

The native tests compare `devicePixelRatio`, the reported extension factors and the saved Profile exception. They exercise the foreground and background tabs together, a worker callback, consecutive settings and zoom requests, a real navigation, temporary changes during handoff and extension removal. The physical scale stays independent of whether a site has a saved exception.

### 0.33.0 · Live tab state for extensions

Chrome’s [`autoDiscardable` and `frozen` properties](https://developer.chrome.com/docs/extensions/reference/api/tabs#type-Tab) represent two separate states. A tab can be exempt from automatic unloading and still participate in resource controls. The recreation reports suspension once Chromium acknowledges it. The background test opens a real extension page, observes both transitions through `tabs.onUpdated`, checks `tabs.query({ frozen: true })` and verifies that the page resumes with its JavaScript and scroll position intact. The test substitutes CPU samples only.

A call to `tabs.update` can change Memory Saver eligibility within the extension’s Profile. Updating a tab twice to the same value sends one change. The setting is kept on the running page. A sleeping pin has no live tab ID.

### 0.33.0 · Portrait Capture choices

The Mac defaults in Arc 1.178.2 name `portraitCaptureBackground`, `portraitCaptureColorPercentage` and `portraitCaptureHidesWatermark`. The [Portrait Capture measurements in Arc 1.176.1](https://github.com/crabrowser/cra/blob/main/docs/arc-reverse-engineering.md#capture-in-portrait-mode-arc-11761-7-dec-2026-github-1295-offline-arc-on-a-fake-home-2x) identify 2 as wallpaper. The website and slider positions (0 and 1) follow the control order and still need comparison with defaults recorded for those choices. Accept a fractional slider value from 0 to 1, keep its full precision and invert the hide switch. Preview only recorded values and merge them separately when committing the switch. No desktop image is part of an import.

### 0.33.0 · Downloads in the open sidebar

In the [original Arc recordings](https://github.com/crabrowser/cra/issues/1747), seven short throws in two 502 × 592 pt crops fit a parabola with an apex near (179.5, 89), horizontal speed of 243–244 pt/s and gravity of about 2,580 pt/s². At x = 33 the center passes through the thumbnail near y = 556. It keeps falling beyond the button. The browser interpolates between these short throws and the longer measurements above, then continues the curve until the ring is fully outside the window. The hidden sidebar retains its corner rebound.

In the 314 × 430 pt recording the pointer reaches Library at 3.04 s. The tray begins to appear around 3.15 s. At 3.20 s the two lower titles are 8 and 35 pt below their resting positions. The four rows fan out from a 14 pt pitch to a 56 pt pitch using a shared critically damped spring with angular frequency 45 rad/s. Fade each row 15 ms after the preceding one. On exit the rows drop one pitch over 110 ms. The trigger remains clickable while they cross its bounds. The thumbnail’s 30-second hold runs from the badge’s appearance, including the flight and transfer time. Active transfers stay available.

### 0.33.0 · System dialogs and the Mac test machines

A [Metal failure on the hosted Intel macOS 26 image](https://github.com/actions/runner-images/issues/14751) repeatedly stopped IconServices. [An independent AppKit test on that image](https://github.com/AndyTechCoder/arc/actions/runs/51949000286) with the documented runner workaround returned a text icon in 3 ms, initialized NSAlert in 113 ms and created the Save panel in 607 ms. The same run exercised the native Save Page As sheet, including switching formats and cancelling. The workflow applies the workaround in disposable GitHub-hosted Intel Tahoe sessions only. The installer and browser leave the Mac’s services and environment alone.

On a healthy Mac, including Intel Tahoe, the browser uses the system alert. When the Library has just timed out on a file icon, website questions and browser confirmations use the direct AppKit panel for that provider’s one-minute retry interval. This keeps the original title, buttons, default and cancellation behavior without waiting on IconServices again.

### 0.33.0 · Reconnecting download history

Chromium’s [download records](https://github.com/chromium/chromium/blob/main/components/history/core/browser/download_database.cc) include optional completion times, received byte counts and a binary hash. [DownloadItem](https://github.com/chromium/chromium/blob/main/components/download/public/common/download_item.h) identifies a completed hash as SHA-256. Switch keeps the available metadata, drops the absolute path and leaves the record disconnected. The review and reconnect flow is specific to this app.

A folder comparison starts from a native selection. It uses actual directory entries and compares their names in NFC. Files must be regular, have one link, lack executable bits and match a positive saved byte count. One exact digest takes precedence. Without a recorded hash, a unique modification time within two seconds of completion suggests a match in a separate unchecked group. Metadata alone cannot prove identity. The browser checks the file and database row again before linking. The [file tests](../tests/unit/arcDownloads.test.ts) exercise ambiguous names, replaced files, stale records and cancellation. The [app tests](../tests/e2e/arcSwitch.spec.ts) change a file while the review is visible, limit a multi-page selection with search, restart and disconnect rows beyond the recent shelf.

### 0.34.0 · Extension options across Spaces

The [Arc 1.171 observation under “Extensions per profile, options pages and the proxy”](https://github.com/crabrowser/cra/blob/main/docs/arc-reverse-engineering.md#extensions-per-profile-options-pages-and-the-proxy-arc-1171-2-nov-2026-issue-107) records a second request from an extension’s worker returning to its original Space. [Chrome’s options documentation](https://developer.chrome.com/docs/extensions/develop/ui/options-page) distinguishes a full-page tab from an embedded configuration page.

The app resolves the manifest in the calling Profile, opens a single tab for a full-page request and keeps the loaded page alive between Spaces. A second request can also select a sleeping copy after a restart. Embedded options still open in a separate sandboxed window here. The [browser checks](../tests/e2e/extensionTabs.spec.ts) cover both legacy and modern declarations, a worker requesting settings twice, unsaved input, reload, two Profiles with the same extension and disabling one of the copies.

### 0.34.0 · Bundled extension tabs

Chrome documents package-relative URLs for [creating a tab](https://developer.chrome.com/docs/extensions/reference/api/tabs#method-create) and [creating a window](https://developer.chrome.com/docs/extensions/reference/api/windows#method-create). The app accepts HTML documents relative to the installed package and the corresponding addresses returned by `runtime.getURL`. Manifest options retain their own single-tab behavior. Other package tabs can coexist, including background pins, and the calling extension can update a package tab or duplicate its current route. An ordinary site cannot navigate to a packaged document.

The [tests](../tests/e2e/extensionTabs.spec.ts) run a real Manifest V3 worker, mix an extension page with a web tab in a new window, and reopen two different views of one HTML file. The [local reference list](privacy.md) omits transient routes and is limited to 512 documents per Profile. Only HTML files are supported here. An extension cannot use `tabs.update` to turn a normal web tab into a package tab.

### 0.34.0 · Easels from exported web pages

[Arc’s export instructions](https://resources.arc.net/hc/en-us/articles/25583851606039-How-Do-I-Export-My-Data-from-Arc) describe an archive with a local gallery. The `EaselExportREADME.md` included in Arc 1.178.2 identifies one folder per board, its images, `easel.json` and an equivalent copy in `index.html`. The bundled viewer template places the latter in an `application/json` element named `easel-data`.

The picker accepts a ZIP, an unzipped collection on a Mac or an individual board. The importer prefers a readable manifest and can recover the same board from the embedded data. This leaves both copies of a healthy board represented by one document. The Switch review identifies recovered boards before the user assigns a destination. Tests cover a renamed board, invalid JSON, a viewer-only page, duplicate elements, separately stored pictures and a symbolic link outside the collection.

### 0.34.0 · Offline Easel viewer and gallery

Arc’s `EaselExportViewer` resources use a 1,000 pt canvas, an extra quarter of a viewport width below the last object and a separate layer for each object. The exported viewer in [tools/export](../src/ui/tools/export) scales both axes with the viewport width. Plain text fits its box after fonts load. The gallery uses a 760 px column, a 560 px narrow breakpoint, two filters for the former sharing status and three sort orders. Board dates and sharing badges can come from the parent gallery. Missing creation dates stay empty.

The standalone export includes its pictures and fonts. The ZIP shares font files between boards and places each board’s images beside its JSON. Both include font notices. A worker prepares the web pages and compresses the archive. The Library sheet shows progress and allows cancellation until the system save panel opens. Reference strings in Arc 1.178.2 supply the sheet title and initial progress text. The layout, swatch colors and offline instructions are estimates. This viewer waits for a click before loading a live site. A host that disallows framing may require the separate page link.

The [viewer tests](../tests/e2e/easelArchive.spec.ts) serve both formats to Chromium, check image dimensions and text selection, exercise the gallery and count requests made before and after a click. They also import the standalone HTML and cancel and repeat an export.

### 0.34.0 · Placing tabs with Apple Events

Arc 1.178.2's public scripting dictionary lists three values for `loca`. The app uses that vocabulary for both tab properties and creation. A relative insertion inherits the anchor's folder or Today group. At the beginning or end of a collection the default destination is Today. These insertion rules are reconstruction choices. The Mac fixture sends real `typeInsertionLoc` and `typeRelativeDescriptor` records to its own window, then changes and reads the new tab's location. The package check compiles clients against the installed dictionary.

### 0.34.0 · Interrupting a sidebar reveal

A keyboard or accessibility scroll can change a list's position without firing a pointer or wheel event. An automatic reveal now yields if the committed offset changes between frames. The test pauses the normal 200 ms return at 112 ms, changes the position and checks that the current-tab button reappears there.

### 0.34.0 · Command Bar placement while moving

The compact field follows its sidebar anchor. A click 85 ms into the floating sidebar's entrance used to leave the field against the window edge after its anchor reached x = 13.5. The test stops at that frame, clicks the exposed address and compares the two positions at 130 ms, 170 ms and rest.

The centered Command Bar carries its shadow as the window changes size. The [window resize observation](https://github.com/crabrowser/cra/issues/2747) informs the check. It measures the first composed frame showing the selected result at its new position. At 1,024 × 640 the check samples all 19 points from the shadow profile above. At 824 × 550, 948 × 598 and 764 × 576 it uses the subset over the white page.

### 0.35.0 · Profile bookmarks

[Dia’s migration notes](https://resources.arc.net/hc/en-us/articles/44413129117591-Move-from-Arc-to-Dia) distinguish saved bookmarks from sidebar tabs. Arc Rebuilt keeps the three local Chromium roots in one collection per Profile. A pin created by Switch has its own identity. The count in the preview includes custom folders. Selecting Bookmarks in Switch preserves available creation, use and folder modification times from the Chromium JSON file. The browser imports only recognized fields and assigns new local IDs. The source remains read-only. The ordinary manager and file chooser also accept Netscape bookmark HTML.

For the manager, the Chromium resources in Arc 1.178.2 build 93916 give a 56 pt toolbar, 256 pt minimum rail, 40% maximum width, 15 pt splitter, 33 pt folder rows with 15 pt indentation, and 40 pt item rows. The list starts at 24 pt plus 8 pt of card padding. The first icon sits in a 20 pt cell. The URL appears when selected. The two-pane view switches to a drawer when the rail would crowd the list. That breakpoint and the compact padding are local layout choices.

The extension implementation follows the [Chrome bookmarks API](https://developer.chrome.com/docs/extensions/reference/api/bookmarks) for local folders, reads, changes and events. New access controls are described in [Privacy](privacy.md). A move uses the insertion gap before removing its source. Tests exercise every gap in a six-row folder with nine selections and a seventh item from a different folder. A small import reports newly created items between the import events. For a bulk change over 256 events the manager can publish one import bracket and listeners should refresh after `onImportEnded`. Account sync, managed enterprise roots, bookmarklets and extension access to sidebar pins are outside this model.

### 0.35.0 · Downloads after Cancel

A hosted Mac left a cancelled row on screen after the pointer moved into the page. The cancel button had disappeared. The regression test moves the pointer while suppressing just that missing `mouseout` event and reproduces the stuck row on the previous build. The dock observes the next pointer sample while open. A move across the footer still has 480 ms of grace and an ordinary departure starts closing after 70 ms.

### 0.35.0 · Offline bookmark icons

Switch can keep checked website icons with a bookmark even when both History and the pinned copy are off. Images are filtered to exact imported addresses in the same Profile. A separate table avoids serializing image data in tree reads and extension events. The manager asks for its rendered rows together and can reuse the matching History image locally. The HTML reader accepts only bounded inline PNG icons and ignores remote icon locations. A loopback test checks for zero requests across launch, opening the manager, deleting a bookmark and undoing the deletion.

### 0.35.0 · Moving long bookmark ranges

The manager now writes each changed slot once per action. In a local in-memory SQLite fixture with 10,000 siblings, moving the first 100 links to the end took 119–123 ms, down from 1,933 ms. Removing the first 100 after undo took 64–89 ms, down from 2,047 ms. The times cover the model operation including tree lookup. They exclude UI rendering and disk flushes.

The unit suite also moves 1,251 noncontiguous bookmarks in reverse order, checks every remaining index and restores the tree after a delete. Small changes replay as individual events. The observer tests check the source index and destination index at each step, including selections from three folders.

### 0.35.0 · Library and Downloads at rest

On a standard-density display, the resting dot in [the 263 pt sidebar](https://github.com/crabrowser/cra/issues/2206) straddles the boundary between the ninth and tenth rows in a 32 pt button. The star reaches the left edge of column ten. Four further recordings confirm the position of the triangle. On the 22 × 23 px crop around the icon the root mean square error in normalized ink coverage fell from 0.051 in the [0.34 Mac sample](https://github.com/AndyTechCoder/arc/actions/runs/51968495103) to 0.019 in the local render. The test samples the actual dot, star, triangle, slot and the gap above the box at rest. The Retina artwork and raised positions are unchanged.

Removing a system file from the top of the hover list used to invalidate every visible folder reference. The other rows disappeared while the folder was reread. Chromium also sent `pointerover` to an exposed sidebar label while the mouse was still. The tray now keeps the remaining references, revokes the dismissed one and waits for movement or an exit.

### 0.35.0 · Resizing over a live page

At 948 × 598 the centered bar had already moved when one window capture still showed the 824 × 550 page’s right and bottom edges. A layout change now submits the native view's new bounds in ResizeObserver, before rendering the new controls. A small marker outside the sampled paths identifies the resized guest surface independently of the controls. Both must be in the frame used to compare against the original shadow intensities. The comparison distances, target values and tolerance are unchanged.

### 0.36.0 · Site rules in Switch

Chromium’s [content settings parser](https://github.com/chromium/chromium/blob/main/components/content_settings/core/common/content_settings_pattern_parser.cc) treats an omitted port as a wildcard. An explicit `:443` on an HTTPS origin targets just its ordinary port. A domain prefixed with `[*.]` also matches the apex. The reader retains these distinctions for persistent blocks. An embedder-specific exception cannot be promoted to a full site restriction. Grants and limited-duration exceptions stay out of the copy.

The Site settings tests check the same rule across two live hosts, the default entry in the site controls, an exact override, restoring the broader block and removing it. Profile preferences tests remove just the notification block from a rule used by more than one category. A request matches the host and its label suffixes directly, without scanning the imported list.

### 0.36.0 · Extension site restrictions

The [Chrome content settings API](https://developer.chrome.com/docs/extensions/reference/api/contentSettings) and [extension pattern parser](https://github.com/chromium/chromium/blob/main/extensions/browser/api/content_settings/content_settings_helpers.cc) use `*.example.com` and a path of `/*`. An explicit scheme with no port selects its normal port. A missing port in an imported Chromium site preference has different semantics.

Extensions with approval can use the callback and Promise forms of get, set, clear and getResourceIdentifiers from a package page or Manifest V3 worker. Each extension’s more specific rule overrides its own broader rule. Site grants and private browsing remain under user control. The scope and differences from Chromium are listed in [Extensions](privacy.md#extensions). Tests exercise live policy, audio muting, separate Profiles, permission checks, removal, disable and re-enable, updates, restart and restoring the user’s default.

### 0.36.0 · Delete browsing data

Arc 1.178.2’s Mac Chromium resources define six time periods in this display order. Last 15 min, Last hour, Last 24 hours, Last 7 days, Last 4 weeks, All time. The stored values are 6, 0, 1, 2, 3 and 4. The picker reserves one of four visible slots for the selection and moves more periods into the menu as width runs out. The 28 px chips have 8 px corners, a 5 px gap and 12 px labels. The options scroll up to 400 px inside a dialog capped at 600 px. The two stacked surfaces have 12 px outer and 4 px inner corners with a 2 px gap.

The Profile sheet uses the same range and count queries. Electron has no date filter for clearing website storage or cache. Those choices and the site-settings reset say “All time” and start unchecked. A test downloads a real file, deletes just its record through the Settings tab, reads the file again and checks the range after restart. A separate extension test clears the list during a live transfer and after it completes. SQLite coverage reaches beyond the first 500 downloads, including records from Switch.

### 0.36.0 · Fallback website icon

The inactive pinned tab in [the 263 pt reference](https://github.com/crabrowser/cra/issues/2206) has a 14 × 14 pt fallback square. At standard density, the first four pixels along its top edge carry about 0.6%, 13.6%, 21.7% and 24.6% white against a 25.8% center. A quarter-width round corner keeps the same bounds and brings the outline closer to those samples. This correction leaves split previews, the larger drag preview and Retina displays on their existing curves.

### 0.36.0 · Site Search history

[Two Arc 1.167.1 recordings](https://github.com/crabrowser/cra/issues/2478) show GitHub Site Search. On entry the last search appears under its page title. Typing “s” selects “wi” in “swi”, with “swift” and the typed “s” below. Typing the second letter switches the completion to “swift”. An exact “swi” comes first without a duplicate. The leading magnifier remains visible, the pill starts 54 pt from the left edge and the selection uses the site accent.

The ranking approximates those examples with exact matches, a bounded frequency bonus for a single letter and recency for longer prefixes. There is no separate query log. Tests cover a regular link, repeated searches, accepting and replacing a suffix, erasing it, switching Profiles, imported keyword visits and clearing History while the bar is open.

### 0.37.0 · Extension keywords

Arc 1.178.2 identifies an extension search separately from a site keyword and takes an extension ID, input text and navigation disposition on submission. Chromium’s [omnibox API](https://developer.chrome.com/docs/extensions/reference/api/omnibox) documents the five scoped events, the default suggestion and the nested match, dim and url styles. A local extension loaded in Electron 45.8.2 had no omnibox namespace in its options document or worker.

The reconstruction uses Arc’s Site Search controls for the pill and list. The extension’s icon and the Tab hint identify the destination. The exact presentation of extension results is unverified. ⌘T, ⌘L and background Return request a foreground tab, current tab and background tab respectively. The extension chooses how to handle the request. The browser never treats returned content as a navigable address. Each callback applies to a single edit in one window and Profile. Tests install an unpacked worker, run a search immediately after restart, ignore a late reply, display styled text and handle deletion from both the keyboard and pointer.

### 0.37.0 · Membership card in Switch

The Mac 1.178.2 membership catalog associates Shape1 through Shape4 with Squiggle, Leaf, Curve and Arch respectively. The shapes measure 208 × 192 pt, with a second 416 × 384 rendition. Arc also provides eight 478 × 386 fallback gradients. The local drawing uses original curves and a few representative colors for each palette. The same cutout clips the light effect and the printed image.

Switch recognizes a supported palette number and shape name in `StorableMembershipCard.json`, with an optional short title. It does not interpret opaque blob configurations, inspect account state or derive a join date. The exact numbering of saved cards and the file wrappers are inferred from the public app’s resource names and fields. The tests use synthetic files, including conflicting designs, and verify opt-in behavior, the receipt, unchanged source files, a restart, the settings editor and the printed anniversary. Comparison against a real member’s export remains open.

The separate PNG option in Account preserves a user’s exported design as a static print. The editor previews the selection before saving. It checks the PNG header and bounds before decoding, redraws the pixels on a new surface and passes a bounded PNG through Settings. The library stores that image separately from sidebar snapshots. Changing back to the editable card deletes the print on Save. An end-to-end test checks every rendered pixel after restart, drops a file comment, rejects an invalid file, cancels a preview and checks removal. Only the editable design updates the printed date, name and anniversary.

### 0.37.0 · Today headers in each window

The [group measurements](https://github.com/crabrowser/cra/blob/main/docs/arc-reverse-engineering.md#L5199) describe the heading's position, 41 pt row pitch, text weight, action buttons and contextual menu. The 1.178.2 resource labels include `TabGroupExpansionState` and `tabGroupToggled`. Clicking the title folds or unfolds its rows for this window. A folded heading keeps both existing hover buttons. Selecting one of its tabs reveals it.

Switch accepts an explicit collapsed state for a Today header within a window’s `expandedItems` map when Window and Sidebar is selected. An absent entry leaves the group expanded. The test uses a synthetic window with a collapsed entry and another window with the same Space expanded. The saved representation for a collapsed group is inferred. The source group ID is mapped to a fresh local ID, as for expanded folders.

### 0.37.0 · Extension groups

The 1.178.2 app names `ExtensionTabGroupProperties`, `ExtensionTabGroupResult`, `ExtensionTabGroupInfo` and `extensionGroupIdLookup`, alongside create, add, remove, update, move, get and get-all callbacks. A test extension on the Electron runtime found `chrome.tabGroups` and `tabs.group` absent in both a document and a worker, with every query returning group ID −1.

The bridge follows the [tabs](https://developer.chrome.com/docs/extensions/reference/api/tabs#method-group) and [tabGroups](https://developer.chrome.com/docs/extensions/reference/api/tabGroups) APIs. It keeps stable numbers for live headers, routes changes through normal undoable sidebar edits and sends events to the owning Profile. Title queries follow the [Chromium pattern rules](https://github.com/chromium/chromium/blob/main/base/strings/pattern.h), including a zero-or-one-character question mark. The nine color values are available to extensions. A narrow color mark for an explicit choice and a disclosure indicator on folded headers are local design choices.

In 0.37, moves used live pane positions and snapped to the start of a neighboring split or group within a Space. See [moving a live group between windows](#0810--moving-a-live-group-between-windows) for the updated behavior. A group can include sleeping members, but the extension needs a live tab in that group to address it. Groups consisting entirely of sleeping rows have no entry. Tests cover worker and document access, permission scope, query filters, events, folding, concurrent edits, form state and membership of live splits.

### 0.37.0 · Download from Check for Updates

Arc’s 1.178.2 updater includes a download action and Later. This project’s Mac panel identifies the chip and archive size from a matching public Actions artifact. An Intel build under Rosetta selects the native Apple Silicon download. The version line opens the workflow run. If the file list is ambiguous, incomplete, expired or unavailable, the panel keeps its existing build page link. It ignores supplied download URLs and constructs links for this repository only. A GitHub sign-in is required and installation remains manual. There is no signing identity for unattended updates.

The selectors were checked against both files of [0.36.0](https://github.com/AndyTechCoder/arc/actions/runs/51984747479). Tests cover both architectures, duplicate files, different repositories and commits, expired artifacts, the available and current panels, cancellation and dismissal.

### 0.37.0 · First input and Peek timing

An Intel Mac run exposed a missing first keyword query, a hover that never revealed the suggestion action, and a fourth capture during a Peek. A worker fixture that delays registration reproduces the first problem. This build holds the scope’s early edits in memory for up to 3.2 seconds while the background worker registers. Cancelling a pending scope drops its buffer. The suggestion button now follows a first mouse position even on a zero-delta entry event.

Holding the first valid frame for 340 ms after two simulated compositor errors also reproduced the extra capture in both local runs. The 260 ms backup now reuses the active overlay’s pending image. A different overlay never inherits it. Four repeats with that delay returned exactly three capture attempts and verified both the still’s color and the transition to live video.

### 0.38.0 · Search addresses in History, Settings and Bookmarks

The 1.178.2 bundle’s History and Bookmarks routers use `q`. Settings reads `search`. In Arc’s History interface, **More from this site** sets a `host:` token. Chromium’s [History handler](https://github.com/chromium/chromium/blob/main/chrome/browser/ui/webui/history/browsing_history_handler.cc) takes the first domain separately and applies the remaining words to the results. A match includes subdomains and respects label boundaries.

History’s bundled router defaults to a two-second interval for combining changes. Bookmarks sets 200 ms. We apply those intervals to consecutive edits and use the longer interval for Settings. Choosing another view or going Back ends a typing sequence. The displayed address can be copied or opened explicitly. Each window keeps the terms in memory. The sidebar, archive and Command Bar’s learned choices omit them. Moving to a different Profile discards the stack. A Bookmarks search leaves the selected folder intact.

### 0.38.0 · Download file identity

During verification a filesystem reused the file number of an unlinked file before the next timestamp tick. Two different six-byte files appeared identical to the rename checks. Tidy Downloads now keeps the original file open through the suggestion and Revert period. It inspects only file metadata and still rejects hard links, symbolic links, changed paths and occupied destinations. A regression test deliberately supplies colliding metadata for a replacement file.

### 0.38.0 · Optional settings during Switch

Arc 1.178.2 names `gptSiteSearchEnabled`, `arcMaxAutoOptInEnabled` and `themeToCSSSharingAllowed` beside its existing preview, renaming and shortcut preferences. The two import paths read only actual top-level Boolean values for these switches. Enabling each requires an individual choice. The guided switch also separates older inferred Shift-click preferences and both states of the global Little Arc shortcut.

The switch worker checks each selection against the file it reviewed. The main process rechecks managed Max restrictions at publication. The shortcut keeps its local key. The browser attempts registration only after saving the previous workspace, keeps the old setting if registration fails and reverses the registration if publishing the new workspace fails.

### 0.38.0 · Quiet window buttons

[An original 1× sidebar](https://github.com/crabrowser/cra/issues/2206) and [two windows on a Retina display](https://github.com/crabrowser/cra/issues/2290) show centers at 20, 43 and 66 pt across and 24 pt down. At rest the neutral center reaches about 6 pt from the middle. The active window has a soft colored edge, with a much narrower transition at 2×. The inactive group stays neutral. The previous half-point stroke put too much color around all three buttons, including in the background.

On Tahoe the background view now shades that edge according to focus and display scale. AppKit continues to handle clicks, tiling, keyboard navigation and the full-color hover state. The hosted Mac check samples only the test window and compares the three centers and rims before and after a second browser window takes focus.

### 0.38.0 · Extension site requests

ArcCore resource 17741 recognizes `/sitePermissions`, `/sitePermissions/allSites` and the older `/configureCommands` shortcut route. The extension strings 6829–6849 include the group count, subdomain indicator, page headings and the link to All sites. In [Chromium](https://github.com/chromium/chromium/blob/main/extensions/common/extension_features.cc) the enhanced site controls are disabled by default on desktop.

The usual manager keeps its two navigation items. In this build, extension Details and the developer navigation also offer a local review of the active Profile’s requests. Site groups keep the exact declared patterns and separate extensions that use the same domain. Electron lacks selective host access controls. The review links to the working Profile-wide switch in Details.

### 0.38.0 · Retina sidebar with the Toolbar on

[The 228 pt sidebar](https://github.com/crabrowser/cra/issues/2290) has four 47 pt Favorites beginning at y = 44. The three folders and current tab have centers at 158, 199, 240 and 339 pt. Using a 46 pt header with and without the address moved all four rows down by 2 pt. The toolbar layout now keeps the same control centers above a shorter header. The ChatGPT Favorite uses the local Command Bar mark at 14 pt. The browser check measures rendered title color and all four centers with two device pixels per point.

The two original Gmail marks have their centers 110 points apart. The regression test measures the light in all four symbols over the tile background, including the calendar date. A centered layout rectangle alone can hide a one-pixel error when Chromium rounds an SVG inside an odd-width tile. The two folding faces of a folder share the same 18-point drawing grid.

### 0.38.0 · Extension review during Switch

The saved extension list and a fresh package can declare different permissions. The switch labels requests for native messaging on the saved list and evaluates the new package independently at review time. Electron’s [supported extension APIs](https://github.com/electron/electron/blob/v45.8.2/docs/api/extensions.md#chromeruntime) do not provide this desktop integration. The warning also appears on Web Store installs, update prompts and extension Details.

A [three-package test](../tests/e2e/arcSwitch.spec.ts) exercises an unavailable package, cancellation, an extension that must stay off and a successful install. Each request waits for the previous approval. Selection changes and retry flags stay in memory and remain separate by Profile.

### 0.39.0 · Ad blocker selection

Arc’s [2023 macOS release notes](https://resources.arc.net/hc/en-us/articles/20498377604887-Arc-for-macOS-2023-Release-Notes) describe choosing one ad blocker at import and prompting members about extra blockers. The 1.178.2 bundle includes a “Use all imported ad blockers” option, a “Takes ten seconds” sidebar subtitle and a per-Profile selector with a Next action. It also distinguishes returning members who can keep their previous blockers.

Switch begins with the original extension selection. Narrowing the blocker list only changes which packages are queued for review. The sidebar uses the update banner’s location, with update and Auto-Archive notices taking priority. Its measurements and gauge symbol are estimates. Dismissing a combination in one Profile leaves other Profiles untouched. The General sheet keeps choices pending through the final Profile and rechecks the extensions before applying them.

### 0.39.0 · Capture and Easel colors

The [Mac Capture recording](https://github.com/crabrowser/cra/issues/2154) shows a 182 × 71 pt palette and 272 × 44 pt editing strip. The usual palette stays centered on the selection, with room for its pointer. A tall rectangle in the browser test previously put the palette at y = 510 and the strip at 534, covering several drawing tools. The palette now tries above, below, then either side, with a final placement that protects the fixed controls. The fallback sequence is inferred. The same test draws on a full-height Easel with the document toolbar fixed in place.

### 0.39.0 · Daily Mini Player exceptions

[Arc's Mac release notes](https://resources.arc.net/hc/en-us/articles/20498463803799) describe turning the Mini Player off for the day or indefinitely and reversing the choice from site settings. The current app names `autoPipDisabledDeadlines` and `autoPipDisabledForHosts`. Its PictureInPicture bundle names “Open automatically” and “Keep Window on Top.” The daily menu wording and local midnight cutoff here are inferred from the earlier behavior.

Switch recognizes a host map with plist dates or Swift timestamps. This shape is inferred and tested with generated files. It discards expired dates, dates more than 26 hours ahead, and entries already covered by a permanent block. A live test uses a simulated call to check automatic entry before and after restoring the option in Site Control Center.

### 0.39.0 · Video placement with multiple displays

The [multiple display report](https://github.com/crabrowser/cra/issues/316) describes saved size and screen coordinates. Arc also distinguishes a saved corner from an absolute position. A missing display previously reset a video to the default size and upper right corner. A 400 × 225 pt window at the lower right of a disconnected screen now keeps its width and margins even when the new video changes aspect. The fallback uses the browser window’s display. The player remembers the previous display until the user moves or resizes it. Those fallback rules are inferred.

The AppKit test supplies a generated record for an absent display and checks the frame of the real player. Geometry tests also cover screen rearrangement and scaling down to fit a smaller work area.

### 0.39.0 · Reset settings

The Mac resource pack includes `/reset` and the navigable dialog `/resetProfileSettings` in 20516, with labels 5629, 5630 and 5632. [Chromium’s profile resetter](https://github.com/chromium/chromium/blob/main/chrome/browser/profile_resetter/profile_resetter.cc) groups settings, extensions and site data with separate operations.

This implementation leaves Arc’s workspace and pins alone. It presents extension disabling and data deletion separately, keeps deletion off by default, and focuses Cancel. A test with two Profiles and a pair of local extensions checks cancellation, a changed extension list, retained site storage, explicit deletion and extension state across restart.

### 0.39.0 · Settings toolbar at two pixels per point

In the [Mac light Profiles pane](https://raw.githubusercontent.com/kKr1Xx/cra/pr-images/settings-window/arc-light-profiles.png) the three custom symbols have ink centers at (274.23, 96.50), (610.87, 95.76) and (963.09, 97.97) in the 1368 × 1300 image. In 0.38, the Max flower was 1.22 px low and a path accidentally joined two separate strokes near the top of Icon. The Retina test checks those three rendered centers, overall coverage and the empty area inside the mark. The system symbols use separate optical corrections on the Mac at Retina density.

### 0.39.0 · XHTML in Finder

Arc 1.178.2 declares PDF, HTML and XHTML as Viewer types in its Mac Info.plist. The installer check reads all three type identifiers from the mounted app. Opening .xht or .xhtml uses Chromium’s XML parser and the same per-document isolation as a selected HTML file. The transfer retains a filename until the user chooses the corresponding file.

### 0.39.0 · Email links from other apps

The Mac bundle declares **Email Address URL** for `mailto`. The English permission text reads “Make %@ your default mail app?” The first website registration uses the host in this question and explains its Profile scope. macOS still owns the system default.

The incoming link confirmation is a local privacy choice. It checks the website again in both processes before opening a tab, can offer the system Mail composer when no handler is enabled and rejects attachment directives. The browser tests simulate the OS boundary with an ordinary loopback site. They check two successive requests, a revoked handler and cancellation without launching a real mail client.

### 0.40.0 · Extension setup and startup

[Chrome’s runtime API](https://developer.chrome.com/docs/extensions/reference/api/runtime#event-onInstalled) distinguishes first installation, extension updates, browser updates and Profile startup. [Chromium posts its installation event](https://github.com/chromium/chromium/blob/main/extensions/browser/api/runtime/runtime_api.cc) after a successful load. In Electron 45.8.2 a real Manifest V3 worker restored ordinary local storage and persistent alarms, but received neither setup nor startup in our test.

The browser now delivers these events to the loaded version’s own worker, merges duplicate notifications with the native event and cancels pending delivery on unload. A small Profile index tracks extension and Chromium versions to recognize updates during startup. The [lifecycle test](../tests/e2e/extensionLifecycle.spec.ts) also checks session storage, persistent and temporary alarms, disabling and developer reloads. Switch and update tests listen to signed fixture packages, including the first explicit enable after a restart.

### 0.40.0 · Switching apps during video

Arc 1.178.2 includes the labels `autoPIPOnAppSwitchDisabled` and `autoPictureInPictureOnWindowOccluded`. The latter might be a feature flag. The shipped default and delay are unconfirmed. This build requires opt-in, accepts only the former as an inverted Boolean in a reviewed import, and waits 220 ms for the window to settle.

[Electron 45’s Mac delegate](https://github.com/electron/electron/blob/v45.8.2/shell/browser/ui/cocoa/electron_ns_window_delegate.mm) reports macOS window occlusion through hide and show and ignores synthetic notifications. A partial overlap or a loss of keyboard focus leaves playback inline. The regular browser must have a playing web video in the active pane at the transition. A manual player, a call, a capture stream, an origin pause or an existing floating player prevents automatic entry. The browser asks Chromium to return only the video it opened.

### 0.40.0 · Crashed tab layout

The first [Arc capture in #2360](https://github.com/crabrowser/cra/issues/2360) has an 811 × 649 pt page. The background is #222222. The eye pixels center 68 pt above the page center. The reload line spans 227 pt, centered 82 pt below the page center. The final digit of the process code ends about 20 pt from the right edge. The earlier placeholder used the ordinary page color and stacked the code under the message.

The reconstruction uses a 96 pt face height, 64 pt gap and 16 pt line. It keeps the actual exit code reported by Electron. The fixed charcoal background in light appearance and the short-pane fallback are inferred. End the background tab from Task Manager, reload it by link and go Back. In a split, press ⌘R after selecting the stopped pane and check the other pane’s draft survives.

### 0.40.0 · Reload and Stop

The original Mac recordings in [#942](https://github.com/crabrowser/cra/issues/942) and the [refresh discussion](https://github.com/crabrowser/cra/issues/1733) show separate hit targets for Reload and its menu. In the 262 pt sidebar the 19 × 32 pt button starts at (223, 8), followed by the 14 × 32 pt chevron. The double arrow gets a wider target. The menu opens at the click location.

On a regular page Stop works immediately. Its cross appears after half a second and springs back to the arrow on completion. In Developer Mode, the single arrow stays visible. With Ignore Cache the double arrow turns on both edges of loading. A fit to twelve recorded turns gave a 0.395 s response and 0.61 damping fraction, reaching about 392° at 245 ms. The return is slightly bouncier in the recording. The reconstruction shares one curve across both directions and suppresses travel under Reduce Motion.

### 0.40.0 · Developer URL editing

The original [Developer Mode captures in #942](https://github.com/crabrowser/cra/issues/942) distinguish a click in the address from the first edit. The idle 36-character URL spans 234 pt. The first edit moves from the 41 pt inset to 49 pt and brings up the full set of Command Bar results below a 41 pt header. A loopback address uses the information glyph. Plain HTTP off loopback has a crossed red lock in the toolbar and a smaller warning in the sidebar.

The inline editor hands off the caret and the first undo boundary. It keeps marked text inline until the input method commits. Clicking outside retains the typed address only in this window. A tab, active pane, Space, Profile or page change drops it. The draft is separate from the page title, navigation, Copy Link and history. For clarity the draft keeps an information glyph instead of using a lock to describe an unvisited URL. This differs from the idle lock in the reference after clicking away.

### 0.40.0 · Extension reactivation and pending downloads

Two timing cases from the 0.39 Linux run reproduced locally. Re-enabling a Manifest V3 extension and immediately reloading its developer folder can leave a listener visible before Chromium can start the replacement worker. The keyword editor waits for a successful worker start and the subscription, with a bounded fallback for extensions that only listen from their pages. A late listener for an unloaded extension is dropped. A worker startup failure cannot indefinitely block the developer's Reload control.

Cancelling a pending download can send the completion event before Chromium finishes creating its private target directory. The private directory stays registered through a short cleanup delay, with bounded retries if still busy. The transfer is withdrawn immediately and cancellation never publishes the file. The tests cover the late writer and a real navigation during target selection.

### 0.40.0 · Loading indicator

The [ordinary slow load](https://github.com/user-attachments/assets/6d6aaf55-ad3d-4e62-b67e-e6e734372058) and [six developer reloads](https://github.com/user-attachments/assets/72d6b373-6d49-4c06-984d-f55229865b1e) give more frames than the isolated captures used for the earlier estimate. Both pulses take 1.6 s each, varying from roughly 42.4 to 48 pt across. The cosine model for each half cycle fits the captured central brightness within five luma levels. The short loads finish by fading from wherever they are in that cycle.

Across ten long-load sweeps the fitted period was 1.1252 s. The leading and trailing edges cross the 128 pt track in 375 ms each. The segment keeps moving during expansion and contraction. The track brightness and sweep use separate critically damped responses of 0.36 and 0.72 s, fitted to the transition frames. Contraction toward 45 pt uses 0.625 s. The reconstruction keeps a still peak under Reduce Motion.

### 0.42.0 · Reopening tabs from an extension

The [Chromium sessions schema](https://github.com/chromium/chromium/blob/main/chrome/common/extensions/api/sessions.json) caps the result at 25 and uses seconds since the epoch. The [desktop implementation](https://github.com/chromium/chromium/blob/main/chrome/browser/extensions/api/sessions/sessions_api.cc) returns a session ID for a closed tab and checks the caller’s URL permissions before including page details. The local adapter supports callbacks and Promises for `getRecentlyClosed`, `getDevices` and `restore`, plus `onChanged`. There are no Chrome Sync devices or closed-window records. A split counts once in the Archive, so restoring the selected page brings back the other panes as well.

[The desktop tests](../tests/e2e/extensionSessions.spec.ts) load a Manifest V3 worker and a settings document. They exercise a real close, the extension’s grant, explicit and default restoration, two simultaneous requests for the same split, a switch to an unrelated Profile and revocation. A restored web page has a new live tab ID. No browser account is involved.

### 0.43.0 · Extension request rules

In Electron 45.8.2, [the browser client](https://github.com/electron/electron/blob/v45.8.2/shell/browser/electron_browser_client.cc) selects its extension request proxy only if the session has no Electron webRequest listener. In the initial test `testMatchOutcome` reported a matching block and the page still received HTTP 200. Keeping the Profile’s site protections active requires an additional local check. The implementation uses Chromium’s [rule format](https://developer.chrome.com/docs/extensions/reference/api/declarativeNetRequest) and [dynamic file location](https://github.com/chromium/chromium/blob/main/extensions/browser/api/declarative_net_request/file_backed_ruleset_source.cc). Header predicates follow [Chromium’s matching order](https://github.com/chromium/chromium/blob/main/extensions/browser/api/declarative_net_request/request_params.cc). Query cleanup compares [escaped field names](https://github.com/chromium/chromium/blob/main/extensions/browser/api/declarative_net_request/flat_ruleset_indexer.cc) and keeps the [encoded values of unrelated parameters](https://github.com/chromium/chromium/blob/main/extensions/browser/api/declarative_net_request/ruleset_matcher_base.cc).

The six default Chromium JSON lists in [uBlock Origin Lite 2026.1223.54](https://github.com/uBlockOrigin/uBOL-home/releases/tag/2026.1223.54) contain 18,264 block and allow rules, 891 redirects and 52 header changes. The worker indexed all 18,264 block and allow entries plus all 256 redirects that remove query fields or clear a query. Support for public resources and frame policies is described below. This is a count of accepted entries. The extension itself was neither run nor redistributed. Browser tests use an independent extension and local HTTP server to verify which requests reach the server, which replies reach the page, the effect of worker and options-page edits, and behavior after a Profile switch, app restart, disable, enable and removal.

### 0.43.0 · Library button

In the [Arc recording notes](https://github.com/crabrowser/cra/issues/725) the pointer stays over the bottom left button after View Library appears. The caption changes to Exit Library about 150 ms after the click. Only the opening caption has the shortcut. Both captions sit to the right of their button. Moving off during the slide cancels the second tooltip.

### 0.43.0 · Extension frame policies

An extension’s [header rules](https://developer.chrome.com/docs/extensions/reference/api/declarativeNetRequest#rule_evaluation) can append independent restrictions on a frame. A matching allow rule for the frame or an ancestor takes precedence at the same or higher priority. The six default lists above contain 48 supported additive rules. One misspelled directive and three removal rules are skipped. The browser test checks script execution and feature access in a real document while the server’s image and microphone restrictions remain in effect.

### 0.43.0 · Public extension resources

For a matching subresource, `extensionPath` uses the extension’s [public resource declarations](https://developer.chrome.com/docs/extensions/reference/manifest/web-accessible-resources) and Electron’s [per-load identifier](https://www.electronjs.org/docs/latest/api/structures/extension). The test observes the request redirect before Chromium canonicalizes the final response URL, verifies the replacement text and script, checks the original server sees no requests, then disables and re-enables the package. In a local load of the six lists above all 635 package paths were recognized. Navigations and frames remain excluded, including 22 rules that target only subframes.

### 0.44.0 · Floating address editor

In the [Arc 1.174.1 comparison](https://github.com/crabrowser/cra/issues/691) the sidebar stays visible while the address editor is open. Moving onto the page leaves both in place. Clicking empty sidebar space closes only the editor. Clicking the page closes both, even if the pointer stops there.

### 0.44.0 · Selecting a completed address

[The two Arc keyboard sequences](https://github.com/crabrowser/cra/issues/1846) start with `twitch` and a highlighted `.tv`. Both ⌘A and ⇧⌘← followed by Delete clear the entire field. In the reconstruction the selection runs from the end of the suggested address back to the typing position. Extending to the start therefore keeps the suggested part in the range. Undo and Redo preserve that direction. Pressing Delete directly removes just the highlighted part.

### 0.44.0 · Selected rows in the Command Bar

[New Folder from Selection](https://github.com/crabrowser/cra/issues/2516) applies to both the Tabs menu and the Command Bar. The two surfaces share the availability and names for Pin, Copy URL, Markdown, Quote and New Folder. Copy counts distinct pages in the selected rows, including pages inside a folder or a split. Pin counts rows and is unavailable for folders. Changing Spaces leaves the search open in the same Profile and clears the selection. Duplicate Selection is an inferred title.

### 0.44.0 · Closing a mixed selection

The same Close action now applies to each tab in its own section. For example, with a pin and a Today tab selected, ⌘W unloads the pin and archives the Today tab. Both changes use one undo step. The explicit Archive Items and Delete actions can still remove items. The plural Close Tabs label and mixed behavior are inferred from the single-row commands.

### 0.44.0 · Copy URL from the Command Bar

At 3.47 s in [the Arc recording](https://github.com/crabrowser/cra/issues/1758), the field shows `you` with `tube.com` selected and the Copied Current URL notice is visible. Pasting into a fresh field yields `https://youtube.com/`. The reconstruction uses the highlighted web destination with the usual tracking cleanup. Only the availability of the action travels to the Mac menu. A search, action or unedited list of recents keeps the prior copy target. Closing the editor discards the temporary address.

### 0.44.0 · Site Search path segments

[The public GitHub shortcut comparison](https://github.com/crabrowser/cra/issues/1777) and Chromium’s [search template](https://github.com/chromium/chromium/blob/main/components/search_engines/template_url.cc) and [path escaping](https://github.com/chromium/chromium/blob/main/base/strings/escape.cc) distinguish paths from query values. For example, `https://github.com/%s` takes `AndyTechCoder/arc` to this repository. A query or fragment keeps `%2F`. Each occurrence of the placeholder is handled in its own component. Repeated placeholders still skip history completion, which needs one unambiguous slot.

### 0.44.0 · Fixed Site Search destinations

The [Arc shortcut report](https://github.com/crabrowser/cra/issues/1785) and Chromium’s [KeywordProvider](https://github.com/chromium/chromium/blob/main/components/omnibox/browser/keyword_provider.cc) put an exact keyword for a fixed address ahead of the literal search. There is no Tab scope. Additional words produce a regular search. This implementation keeps explicit web addresses reserved for normal navigation. Switch reads fixed HTTPS destinations from the selected Profile’s keyword table and excludes them from default search choices.

### 0.44.0 · Copying a keyboard preview

In the [Arc arrow-key recording](https://github.com/crabrowser/cra/issues/805) the field shows a short address with the matching prefix intact. A [later observation](https://github.com/crabrowser/cra/issues/1074) reports a full HTTPS address. The reconstruction retains the short display on arrow keys. Selecting the entire preview and copying gives the complete link. A partial selection copies the highlighted characters.

### 0.44.0 · Space dock hover

[The 120 Hz Arc measurements](https://github.com/crabrowser/cra/blob/main/docs/arc-reverse-engineering.md#sidebar-hover-fades-arc-11770-15-dec-2026) describe a 150 ms fade for both the icon and the fill of a normal Space button. In a partially faded button, putting the fill inside the same opacity group as the icon left the fill 11 percentage points behind after 45 ms. The two layers now fade independently. The 22 pt opening in a crowded dock and the progress of a trackpad swipe have separate timing.

### 0.44.0 · Outgoing Space

In [the Arc recording of an open Command Bar](https://github.com/crabrowser/cra/issues/721), frames 22–37 show the old and new lists one sidebar width apart. Different Profiles take their Favorites with them. A trackpad swipe already presented both lists here. For a discrete Space change, the sidebar now holds the outgoing list as a temporary inert copy while the new list takes input. A switch within one Profile leaves the shared Favorites in place even across several Spaces. The test pauses both lists and compares the first frame to the original at rest.

### 0.44.0 · Color during a Space change

[The Space swipe report](https://github.com/crabrowser/cra/issues/1420) describes a flash on release with mixed tint and transparency, especially over a live page. In the reconstruction, a held swipe left a peach floating sidebar completely unchanged until release. The destination color also covered part of the site. The new transition blends the two window fills and textures in isolation, clips them around live documents and paints the floating panel with its own colors. A canceled swipe returns to the original material.

In the Linux fixture the floating sidebar travels from RGB (240, 207, 185) through (174, 167, 195) to (109, 128, 205). The same page pixel stays (245, 241, 230) throughout. The test compares each platform against its own endpoints.

### 0.45.0 · Three-color Space gradients

[The Arc capture in the theme report](https://github.com/crabrowser/cra/issues/1581) shows pink and green at the two upper corners with teal across the bottom. The third dot sits in a separate layer. Rotating that layer by a quarter turn put teal in the upper right even before scrolling.

I compared the [paired samples with and without a third dot](https://github.com/crabrowser/cra/blob/45fa02fbc/Packages/CraCore/Tests/CraCoreTests/Fixtures/arc-three-colours-samples.txt) from a 1,280 × 1,084 point Arc window. A fit away from the Command Bar shadow put the vertical exponent near 0.99 and the strength at the bottom near 0.80 after accounting for the light ground. These are estimates from one reference theme. The renderer blends in linear light above the first two Oklab colors and applies the material afterwards. The same image uses each surface’s own dimensions, including Space previews and the floating sidebar. [The screenshot test](../tests/e2e/themeTexture.spec.ts) measures the third dot at three heights on both sides of the actual window and a Library card.

### 0.45.0 · Imported color dots

[The imported theme report](https://github.com/crabrowser/cra/issues/1330) shows the original hue handles and describes the difference between pressing a secondary dot and dragging it. With an appearance-based theme we found a separate mismatch. Changing appearance updated the glass, grain and intensity but left the light dots on the pad. Both editors now take the handles, extended components and wheel from the visible half. Changing appearance or clicking a dot preserves both fills. Undo of a change to the number of dots restores the entire pair.

### 0.45.0 · Color wheel orientation

In [the Arc blue and orange pair](https://github.com/crabrowser/cra/issues/1330), the dots are about (−72, −44) and (72, 44) from the pad center. The sampled hues are 211° and 31°. [The green sample](https://github.com/crabrowser/cra/issues/1293) lies near (−74, 40) at 151°. Tracking the white ring and its fill across [the 376-frame drag](https://github.com/crabrowser/cra/issues/1196) also places red at the right and hue increasing clockwise. The picker now uses that direction for placement, dragging and key presses. A secondary drag still turns every dot together. The original shows the dotted grid between handles without a connecting line.

### 0.45.0 · Empty color pad

[Arc’s Light and Dark panels](https://github.com/crabrowser/cra/issues/1214) both show a faint unfilled wave, an empty ring and twenty unlit dots. The thumb and dial handle disappear with the final color. A new color starts with a click on the pad or a preset. Until then, the intensity, grain, texture and color count controls ignore clicks, key presses and wheel events. Removing the last color restores the default backdrop. Picking another color before dismissal recovers the previous texture, intensity and grain.

### 0.45.0 · Search engines offered by extensions

[The Kagi report](https://github.com/crabrowser/cra/issues/1987) describes Chromium asking to disable a controlling extension before switching providers. [Chrome’s settings override manifest](https://developer.chrome.com/docs/extensions/reference/manifest/chrome-settings-overrides) defines the search template. Here an enabled extension can offer a fixed-origin HTTPS GET search with `{searchTerms}` and UTF-8 encoding. A separate native confirmation gives it control in one Profile. Choosing another engine asks to turn the extension off. A user can also relinquish just the search role under Details. No automatic changes to the home page, startup pages or suggestion provider are implemented.

### 0.45.0 · Main sidebar selection

[The Arc 1.174.2 example](https://github.com/crabrowser/cra/issues/749) shows two containers in a Swift dictionary, with `littleBrowser` and `global` keys interleaved with their values. Follow the readable global entry in either order. The largest readable collection remains a fallback for older unpaired exports. The same selection feeds import preview, the folder switch and its tab activity dates.

### 0.45.0 · Search after switching from Arc

The [Kagi migration report](https://github.com/crabrowser/cra/issues/1987) also concerns installation during the switch. The receipt distinguishes a previous offer from an enabled extension’s current provider. With a different destination in the signed test package, the native prompt uses only the fresh destination. An extension kept off has no search action. Reopening the receipt can restore the previous provider without starting any other extensions.

### 0.45.0 · Canary and Early Birds

[The Mac 1.178.2 icon discussion](https://github.com/crabrowser/cra/issues/2511) distinguishes the two extra Mac choices from the illustrated phone icons. The Mac bundle includes separate Canary and Early Birds previews. The coral tile uses the blue version of the crossing ribbons. A cream tile, fades, blue edges and dashed hidden lines distinguish Early Birds. These are new drawings using the same two paths as the original. The 128 px references place the two feet near (40.5, 86.9) and (84.2, 86.9) with an approximately 16 px ribbon.

The first seven indices stay in place. The switch recognizes `arc.canary` and `arc.earlyBirds` by the naming convention of the earlier choices. These names are inferred. Neither option selects a prerelease build or changes data collection. The packaged Dock tile reads the same selection as the running browser. About, version information, update checks and app dialogs share the artwork lookup.

### 0.45.0 · First click on the welcome screen

Before the arrow appears, a click on the welcome canvas settles the title. The delayed arrow previously intercepted a click 120 pt below its resting position while it was still completely transparent. Its pointer target now appears with the arrow. Keyboard focus can reveal it immediately. The launch test pauses at 1.2 seconds to exercise that exact point. Import tests use Escape to finish the entrance before clicking Continue.

### 0.45.0 · Text on an Easel

In the [Arc 1.178.2 pointer check](https://github.com/crabrowser/cra/issues/2244), double-clicking bare paper with Pointer starts a text field ready to type. Its left edge and vertical center meet the pointer. The Text tool uses the same placement. The selected words “Start typing to enter text” live only in the open editor. Leaving the example untouched preserves the document, its previews and any pending redo. Shift and Command keep the interaction on selection.

The [reference image at 2×](https://github.com/crabrowser/cra/issues/2243) shows a 36 × 80 pt type control 14 pt from the field with a small pointer, gray signs and a serif Aa. The white and black surfaces and the selection color come from FloatingElementBackground and EaselSelectionColor in Arc’s Easel assets. The control keeps its size when zoomed and follows the first line of a tall selection. [Browser checks](../tests/e2e/easel.spec.ts) change the system appearance with the field open, replace the example, edit a second time and check undo and redo.

### 0.45.0 · Easel zoom

[Pinching out in Arc](https://github.com/crabrowser/cra/issues/2307) keeps the sheet centered like ⌘−. In a 1024 × 640 test window, pinching out from 156.25% to 125% with the pointer near the left edge previously moved the center by 69.75 pt. The camera now keeps the point at the middle of the viewport steady, including after scrolling. Pinching in still follows the pointer. The test also sends three wheel events together and checks both scroll axes so that no sample disappears between repaints.

### 0.46.0 · Making space on an Easel

The [Arc measurement and screenshot](https://github.com/crabrowser/cra/issues/1059) show a 2 pt line and a 13 × 13 pt grip centered 17.5 pt in from the left. Every object crossing the line or lying below it receives a 3 pt blue outline. The 30 pt hit area and the stop at the top of the sheet are inferred.

Dragging freezes that set of objects and moves it vertically without changing the selection to a group. The line and grip stay in screen points. The displacement uses the current zoom. The preview leaves the document intact until release and applies the change to the latest version of each item so arriving link metadata survives. Escape cancels the gesture. [Tests](../tests/e2e/easel.spec.ts) read the outline pixels before and during a drag, check the title and mixed shapes, then exercise undo, redo and a restart.

### 0.46.0 · Easel and Note backgrounds

Arc 1.178.2’s main asset catalog gives EaselBackground and NotesBackground the same pair of colors. The Light variant is white with alpha 0.85 and the Dark variant black with alpha 0.50. The [Easel margin image](https://github.com/crabrowser/cra/issues/1059) is consistent with those values. The Space near its left edge measures approximately (236, 240, 245), the sheet (252, 253, 253). The previous solid fill measured (230, 236, 254) in the default Light Space and hid the gradient. Both editors now tint the window material, with a separate backing when in Peek.

The [document test](../tests/e2e/emptyCard.spec.ts) switches appearance while each editor is open. It samples four backing colors and checks all three channels after blending. It deselects the new Easel title first so the type menu and its shadow stay out of the samples.

### 0.46.0 · Window buttons during ⌘S

The [Mac comparison](https://github.com/crabrowser/cra/issues/2022) shows the window buttons moving with the header. In the [60 fps measurements](https://github.com/crabrowser/cra/blob/main/docs/arc-reverse-engineering.md), the changes across five frames are 108, 34, 15, 6 and 1. Treating their cumulative fractions as travel gives an estimated 85 ms curve with control points (0.11, 0.87) and (0.46, 1). The sidebar and page now use this curve together for the toggle. Hover entry keeps its separate spring, and leaving a floating sidebar still takes 102 ms.

While the sidebar moves, the same control group as the floating sidebar travels in the docked row. AppKit gets the window buttons back when the transform finishes. The [toggle test](../tests/e2e/sidebarScroll.spec.ts) freezes both transitions and samples five positions in each direction, including the three button centers on y = 24. It also checks the native handoff on Mac and verifies that Reduce Motion leaves no temporary controls behind.

### 0.46.0 · Create menu

In the [Mac screenshot of the plus menu](https://github.com/crabrowser/cra/issues/2279) the sidebar is 164 pt wide. The 210 × 290 pt menu starts 6 pt inside the window. Its straight 12 × 6 pt pointer is centered over the plus with a 10 pt gap to the button. The wider reference has a curved 26 × 12 pt pointer close to the right corner. The changeover at 194 pt inside the menu is inferred from those two positions. A 24 pt symbol box centers each drawing 28 pt from the left. New Folder includes an inner line, New Boost uses a sparkling brush and New Split pairs a plus with the ⌃⇧= hint.

The dark blue menu measures (5, 7, 39) on the paper and (46, 51, 145) on the selected row in sRGB. The [dock tests](../tests/e2e/dock.spec.ts) check both samples with a light Space in a dark app. Menus follow the [app appearance](https://github.com/crabrowser/cra/issues/822) and use the Space’s saved background, subtitle and hover colors for that appearance. With no saved colors they use the same proportions as Arc’s page palette, retaining extended channels through the mix.

### 0.46.0 · Split and shortcut checks

A [comparison with Arc 1.177](https://github.com/crabrowser/cra/issues/2387) describes Developer Mode replacing the normal toolbar in just the pane showing that site. The [Split View check](../tests/e2e/splitLayout.spec.ts) pairs two hosts. It checks the full URL, the absence of a second Reload button, where completions open, the lifetime of an unfinished edit and a change to both panes after they visit the same host.

The [five-key example](https://github.com/crabrowser/cra/issues/2348) binds Copy URL to ⌃⌥⇧⌘C. The [recorder check](../tests/e2e/settings.spec.ts) holds each modifier in turn, verifies the final C fits and searches for the binding by name. The [Create menu check](../tests/e2e/dock.spec.ts) also compares the menu and two sRGB references through the same screen profile. It saves the unmodified menu before rendering the comparison swatches.

### 0.46.0 · Recent Tabs on other keys

The [⌘D and Escape sequence](https://github.com/crabrowser/cra/issues/2366) should leave the starting tab selected while Command remains down. A later press can still switch when Command comes up. With Prefer Websites, the response from a document may arrive after the modifier is up. Pending Recent Tabs actions remember that release until the website answers. A handled key stays with the website.

For a bare function key, the behavior is an implementation choice. The browser can intercept the press and never receive the paired key-up. The [Recent Tabs checks](../tests/e2e/switcher.spec.ts) therefore expect F7 by itself to switch on press. Modified bindings still show the chooser while held.

### 0.46.0 · Corner resizing in Picture in Picture

The [lower-left corner example](https://github.com/crabrowser/cra/issues/2894) mixes a horizontal drag and a small amount of vertical drift. Comparing the horizontal change to a vertical change scaled by the video aspect could reverse direction. With a 300 × 166 video, moving right by 7 pt and down by 4 pt used to grow the player by 7 pt. The new estimate cancels opposing travel in screen points first, so that drag shrinks it by 3 pt and keeps the upper-right corner still. When both movements agree, the longer requested side determines the size.

The [geometry tests](../tests/unit/picture.test.ts) exercise all four corners, portrait and landscape video and one-point changes on both sides of the diagonal. The Mac player moves its video and the transparent control window together in a Core Animation transaction. The [AppKit test](../tests/e2e/media.spec.ts) samples both frames during a continuous drag, including a change of direction.

### 0.46.0 · Clear Archive by Profile

The [deleted Space case](https://github.com/crabrowser/cra/issues/2811) prompted a check across Profiles. Each archive entry records its own Profile. The clear confirmation and the Library already used it, but the Command Bar and menu bar tested whether there was anything archived anywhere. The [archive test](../tests/e2e/archiveActions.spec.ts) deletes a Space, checks the command is unavailable in a different Profile, then clears the archived tab in a surviving Space of its original Profile. Archived folders count even when empty.

### 0.46.0 · Browser sign-in sheets

[Arc’s HTTP sign-in box](https://github.com/crabrowser/cra/issues/2492) appears during navigation, before there’s a page with a form. [Electron’s login handler](https://github.com/electron/electron/blob/v45.8.2/shell/browser/login_handler.cc) reports a navigation flag and a separate main frame flag. An iframe can set the first one. Arc Rebuilt requires both and compares the host, port and full URL to the pending navigation, including redirects.

In 0.46.0 Basic and Digest on HTTPS or loopback used manual entry. The sheet shows the actual origin. Version 0.75.0 adds a separate account chooser on HTTPS. The [browser checks](../tests/e2e/httpAuth.spec.ts) sign in to a local fixture, exercise a retry, refuse an image and a frame, replace a Digest navigation with an unfinished draft, and check that clearing the Profile’s site data signs out.

### 0.46.0 · Retina measurements in the Create menu

At twice the logical resolution, the [original menu](https://github.com/crabrowser/cra/issues/2279) has 68 pt of visible type in **New Space**, starting 51 pt from the left. The shortcut for **New Easel** spans 34 pt and ends 21 pt from the right. To compare weight, sum each pixel’s contrast with the surrounding paper as a fraction of the brightest stroke and divide by four. The reference measures 279 square points for **New Space**. The [Mac capture](../tests/e2e/dock.spec.ts) measures 279.2. **New Folder** measures 275.5 and 277.4 respectively. These comparisons use the same display scale. Apparent stroke weight varies with the system font and display.

The menu grows to accommodate a longer shortcut. A test assigns ⌃⌥⇧⌘F12 to **New Folder** and checks that all five keys fit next to the label.

### 0.46.0 · Paste and Go

Arc’s [2023 macOS release notes](https://resources.arc.net/hc/en-us/articles/20498377604887-Arc-for-macOS-2023-Release-Notes) describe Paste and Go in the Command Bar and when holding Command over New Tab. When enabled in a regular Mac window the action appears near the top of an empty bar. [The later notes changed the default](#01080--paste-and-go-as-an-option). The field stays empty. Both orders of pressing Command and moving the pointer work in the sidebar.

On macOS 15.4 and later [AppKit can detect a probable link](https://developer.apple.com/documentation/appkit/nspasteboard/detectpatternsforpatterns:completionhandler:) without giving the browser the text. A declared URL also works on older Macs. The [Mac clipboard checks](../tests/e2e/pasteAndGo.spec.ts) change the clipboard between the offer and the click. Only a deliberate choice on the same pasteboard revision can navigate.

### 0.46.0 · Middle clicks on links

The [middle-button example](https://github.com/crabrowser/cra/issues/2890) should open a single background tab. The [test](../tests/e2e/linkPreview.spec.ts) leaves a draft in the first page, opens the second and then checks the URL, draft and selection. On Mac it sends the center button through the browser’s own window. A locally constructed Quartz event can have the correct button, point and window object but still report window number zero. Sending it through NSApp in that state delivered no mouse event to the page. The window fixture uses the [Chromium test convention](https://github.com/chromium/chromium/blob/main/ui/events/test/cocoa_test_event_utils.mm) for local events. It never posts to the desktop.

### 0.46.0 · Incoming web Handoff

Arc’s [July 28, 2022 notes](https://resources.arc.net/hc/en-us/articles/20498417809815-Arc-for-macOS-2022-Release-Notes) describe opening a page from Mobile Safari or Chrome in the Mac Dock. Arc Rebuilt already declared `NSUserActivityTypeBrowsingWeb` in its Mac property list. The [application delegate](https://github.com/electron/electron/blob/v45.8.2/shell/browser/mac/electron_application_delegate.mm) also needs a response to both the offer and the delivered activity.

The [fixture](../tests/e2e/webHandoff.spec.ts) sends a local browsing activity to the Mac delegate. It verifies the destination Space, independent Profile cookies, the fragment and the original tab. It also checks rejections with invalid event data. Apple’s cross-device discovery and signing requirements are outside this test.

### 0.46.0 · First video frame

[Arc’s automatic player](https://github.com/crabrowser/cra/blob/main/docs/arc-reverse-engineering.md#picture-in-picture-24-oct-late-evening) appears directly in position. The Mini Player’s manual return has its own travel animation. The [Mac test](../tests/e2e/media.spec.ts) asks for a bottom-left player with an imported width of 360 pt. Before the fix, the native window was still 345 × 191 pt at x = 1552 when the controls were created. On that run the controls took another 451 ms to become ready. The window moved to x = 10 and 360 × 199 pt only then.

The player now moves as soon as the browser recognizes the native video. An automatic launch and Reduce Motion both go straight to the target. For a manual launch from the Mini Player, loading the controls leaves the motion in progress.

### 0.46.0 · Recording in Recent Tabs

The [January 26, 2023 notes](https://resources.arc.net/hc/en-us/articles/20498377604887-Arc-for-macOS-2023-Release-Notes) mention a recording indicator in the Control-Tab chooser. The [switcher test](../tests/e2e/switcher.spec.ts) starts a simulated camera, creates a split, and stops the input while Recent Tabs stays open. It checks which pane carries the dot and what a screen reader can announce. The 7 pt dot and 750 ms pulse come from the sidebar. The positions beside the title and over a split pane’s icon are estimates.

### 0.47.0 · Notes export review

[Arc’s March and April 2024 release notes](https://resources.arc.net/hc/en-us/articles/20498293324823-Arc-for-macOS-2024-2026-Release-Notes) describe the phase-out of Notes and the Export Arc Notes command. The Mac 1.178.2 bundle still names an `Arc-Notes-Export-` ZIP and a fallback file naming strategy. These references do not specify a stable archive schema. Switch from Arc accepts Markdown and plain text entries it can read and reports unsupported files. It does not retrieve material from an Arc account.

Test with a local Draft, the same Draft in an export, a Note pinned in a different Profile and a separate plain text Note. Change the selected Profile, check the suggested titles, cancel and repeat. Replace the ZIP after preview. Confirm the original text is saved once, the intended pin still resolves after restart and no tab was activated. The mounted application check reads a synthetic Notes ZIP with the packaged worker and verifies the source bytes.

### 0.47.0 · Links in Notes

The [September 15, 2021 release notes](https://resources.arc.net/hc/en-us/articles/20498463803799-Arc-for-macOS-2021-Release-Notes) describe pasting an address over a selection in Arc Notes. In the local Markdown editor try a label containing square brackets and a URL with parentheses, undo once and paste ordinary text. The selected words should return after Undo. Preview should keep unmatched markup visible and open the full address only when the link is chosen. This preserves a legacy workflow for recovered Notes.

### 0.47.0 · Translation in the toolbar

[Arc’s translation measurements](https://github.com/crabrowser/cra/blob/main/docs/arc-reverse-engineering.md#page-translation-arc-117x-10-nov-2026-github-310-strings--offline-arc-dark-mode-1x-ax) put the 16 × 15 pt character bubble in a 32 × 24 pt control. Its centre sits 36 pt before Site Control Center. On a translated page the symbol is filled. The prompt uses a 17 × 10 pt typography mark. The 236 × 102 pt body starts 13 pt below the button and the tip extends 10.5 pt toward its centre. Check the right edge of a window where the card must shift to the left without moving its pointer off the button.

### 0.47.0 · Mini Player transport

In the [298 pt Arc sidebar at 2×](https://github.com/crabrowser/cra/pull/2764), the favicon placeholder is a 16 pt square. Previous, Pause, Next and volume have visible centres at x = 182, 297.5, 414 and 536 physical pixels from the left edge of the window. Their half-contrast bounds measure 26 × 22, 17 × 23, 26 × 22 and 38 × 27 px. The 1.178.2 media asset catalog defines PlaybackControlForeground as black at 50% or white at 66%. The card’s background depends on the Space.

The 0.47.0 layout reserved 8.5 pt for Pause. A later 2× comparison found that this placed Previous and Next one physical pixel too far to the right. Use the same 10 pt slot as Play, a 14 pt inset at both ends and 24 pt hit areas. Compare the folded card, the Play button after pausing and the row above the open volume slider. A call has its own layout for the tab, microphone and camera.

### 0.47.0 · Tab list scrollbars

[Arc on Mac](https://github.com/crabrowser/cra/blob/main/docs/arc-reverse-engineering.md#solid-themes-list-scroller-now-playing-many-spaces) leaves 3 pt between the tab list’s scrollbar and the page. A 4 pt knob appears during scrolling. With **System Settings → Appearance → Show scroll bars → Always**, the knob is 5 pt wide, the first 4 pt above it are clear and each row gives up 8 pt. Neither mode paints a track.

Drag the knob partway down a long list, change the setting and verify that the same rows remain in view. Collapse a large folder and check that all the space returns to the rows when they fit. In Automatic, AppKit chooses the style for the current input device.

### 0.47.0 · Speaker and call controls

The [playback and call observations](https://github.com/crabrowser/cra/blob/main/docs/arc-reverse-engineering.md#solid-themes-list-scroller-now-playing-many-spaces) put a 17.5 × 11.5 pt speaker before the tab title. Keep its slot when muting. In a split, muting changes the indicated pane without switching to it. In a call, changing a track should switch the microphone or camera mark without shifting either button. The 24 × 23 pt hover sits inside the 24 pt target.

### 0.47.0 · Live Folder exclusions

[Dia’s import guide](https://resources.arc.net/hc/en-us/articles/44413129117591-Move-from-Arc-to-Dia) describes continued GitHub updates. In Arc 1.178.2 the saved AutomaticLiveFolderData has a filter with a GitHub case and a separate set of hidden item identifiers. The filter holds repository records with an owner, name and provider. A hidden item can identify a URL or a placeholder.

The switch recognizes GitHub repository names and canonical pull request links. Placeholders, other hosts, provider settings, user information and URL parameters stay out of these filters. Reconnect a folder with a manually pinned page. Hiding or restoring a review should keep that page intact and leave the public query unchanged.

### 0.47.0 · Capture ownership and crop details

The 1.178.2 Capture record includes imagePath, sourceURL, title, dateCreated, captureType and captureLayoutInfo. The last field records the web content size, scroll offset and capture frame relative to the viewport. The record has no Profile field. Keep explicit ownership from older formats. Only images without an owner follow the destination selected on the review screen.

Check both named coordinates and Swift’s paired coordinates. A frame outside the viewport should leave a still image. Decode the PNG at switch time, use an independent filename and compare decoded pixels after restart. A file URL points to a filename in the selected Captures folder. Its original path can refer to an entirely different Mac.

### 0.47.0 · Capture actions in Media

The 1.178.2 Media menu identifies separate actions for opening and copying the source URL, Messages and AirDrop. The browser presents the same menu on the tile and the enlarged preview. Source commands require an HTTP or HTTPS address without embedded credentials. A local file with no web source has no such commands.

The [switch test](../tests/e2e/arcSwitch.spec.ts) verifies the clipboard and the exact address, including a fragment, against a local site. On macOS it substitutes a test receiver for the two native services. Recipient selection and transfer require a person with a configured Mac.

### 0.47.0 · Captures over Library

The HomeBadging records in Arc 1.178.2 distinguish a file, a Capture and a download. Capture records carry a title, image path, date and source URL. The actions include copying the source address and opening it. We use the same one-day cutoff for saved Captures as for screenshots. The exact lifetime for Arc’s in-app images still needs a timed comparison.

Save a wide selection to Library with folder access off. Hover over the badge and copy the source URL. Switch Profiles, restart and toggle **Arc Captures**. None of those actions should repeat the arrival animation. On Mac, the image in the row uses a preview up to 320 physical pixels on the long edge. Copy Image and the viewer use the full resolution.

### 0.47.0 · Library exclusions

In Arc 1.178.2 the saved Home preferences hold separate fields for badging preferences, selected page, permissions and Media onboarding. The badging dictionary maps five sources to Boolean values. Switch recognizes the source names documents, desktop, screenshot, capture and download, including Swift’s alternating key/value format. Only an unambiguous off value changes a source here.

Check **Arc preferences to apply** before committing. Cancel, repeat the switch, then restore one source manually. The source must stay selected on the next launch. The [switch tests](../tests/unit/arcSwitch.test.ts) simulate a lost receipt and an interrupted Media write. Neither should grant access or lose the explicitly hidden sources.

### 0.48.0 · Hidden files and folders

The 1.178.2 file query client stores two sets of strings in `IgnoredPaths.json`, one for files and one for directories. Switch recognizes absolute Mac paths and local file URLs. It keeps at most 50,000 unique exclusions per switch and warns if it cannot use a record. The staging journal holds path hashes until the Library can apply them. The preview and report expose the count only.

On the same Mac, hide an image and a folder in Arc before switching. Verify the image is absent from Media and the optional hover list. Replacing a file at that location should keep it hidden. Moving it gives it a new location. **Show Hidden Media** clears both imported exclusions and the files hidden by identity in this app. The original files remain in place.

### 0.48.0 · Mini Player layout at 2×

The five targets sit at 30, 91, 149, 207 and 268 pt in a 298 pt sidebar. The 16 pt placeholder has a 6 pt continuous corner. At 2× its area at full opacity is equivalent to 238 pt², compared with 237 in [the reference](https://github.com/crabrowser/cra/pull/2764).

Run the folded transport test on a large virtual desktop with `ARC_TEST_RETINA=1` and `ARC_TYPE_SAMPLES=1`. Compare the full window capture to the later cropped sample. On Linux, switching a running browser to 2× via the DevTools protocol alone retained some rounding to the original 1× grid.

### 0.48.0 · Sand texture

Arc 1.178.2 lists four WindowTheme overlays and includes a SandKnob in the Space editor. The [theme study](https://github.com/cyang2020/brk/blob/3af312e171ddf6f19fa4ae9ca349aa44626945a5/docs/arc-anatomy/visual-and-copy.md) also distinguishes the two sets of assets. The dial follows the case order Grain, Sand, Denim, Tweed. That order is inferred.

The 100 and 200 pixel Sand samples for the Metal renderer have mean brightness 167.24 and 167.25 on a 0–255 scale. Their standard deviations are 41.33 and 52.81. Neighboring pixels correlate at about 0.20 and 0.55 respectively. The [generated tiles](../scripts/space-textures.mjs) use a periodic noise field with the same contrast and grain scale. Individual speckles differ.

The [texture test](../tests/e2e/themeTexture.spec.ts) changes the live window and knob together, checks Undo and Redo and reopens the editor after a restart. Separate overlays survive in the light and dark halves of a saved theme.

### 0.48.0 · Older Space colors

Arc 1.178.2 describes three background colors in `WindowTheme.Background.Style.ColorType`. The [model notes](https://github.com/cyang2020/brk/blob/3af312e171ddf6f19fa4ae9ca349aa44626945a5/docs/arc-anatomy/model-and-shortcuts.md) and [plain background example](https://github.com/ardia-browser/ardia/blob/8fe3045f831e64d2f50746f948609695bae2a1d9/packages/import/fixtures/arc-themes/basic-appearance.json) show the nesting. Only the two blended forms carry noise and intensity modifiers. An older `basicColor` keeps its own alpha, including the endpoints. The intensity wave adjusts it linearly while it remains a plain color. Choosing a new swatch returns to the editor’s blended range. The mapping for partially transparent plain colors is inferred.

The [import tests](../tests/unit/arcFormat.test.ts) separate a fixed window appearance from the appearance of text over the background. Automatic pairs retain independent colors, overlays, materials and text after serialization. The [switch test](../tests/e2e/arcSwitch.spec.ts) checks the preview, changes an opaque color by one percent, undoes the change, tries a new swatch, undoes again and reopens the browser.

### 0.48.0 · Grain and Space previews

The 100 and 200 pixel Grain tiles in the 1.178.2 window theme catalog have alpha 66 throughout. The mean premultiplied channel values range from 48.28 to 48.70. Standard deviations average 9.74 at 1× and 13.89 at 2×. Neighboring colors correlate at approximately 0.09 across and 0.15 down at 1×, then 0.39 on both axes at 2×. I used the [DeepMap2 format notes and decoder](https://github.com/blacktop/ipsw/blob/5dafab6f85d51f0265f07c6aab2dd9decd1d908d/pkg/car/deepmap2/decode.go) to interpret the sample values. The [texture generator](../scripts/space-textures.mjs) builds new, independent color fields from these aggregate measurements.

The editor's dial is a separate 56 pt monochrome pattern with a lighter top and half opacity. In [the blue and orange example](https://github.com/crabrowser/cra/issues/1330) the middle 36 pt of the dial averages RGB (58, 54, 52) on a (42, 37, 33) panel at roughly 60% grain. The disc uses its own shading and noise. The exact lighting and the blend over each desktop remain estimates.

The Switch from Arc preview, sidebar file import, Profile badge, New Space and Library now share the window’s texture and blending direction. [Switch](../tests/e2e/arcSwitch.spec.ts), [import](../tests/e2e/library.spec.ts) and [Library](../tests/e2e/themePanel.spec.ts) tests check individual swatches, live edits and undo on neighboring cards.

### 0.48.0 · Color picker dots

The dotted sheet covers 340 pt. The editor’s source grid measures 400 × 401 at 1× and 799 × 801 at 2×. [Light and Dark](https://github.com/crabrowser/cra/issues/1214) show 80 periods per axis. The first centers are about 1.8 pt from the left and 1.3 pt down. The slight difference in pitch between axes accumulates to less than one point by the last row.

Across a 102 × 136 pixel patch in the 2× Light example, each dot darkens the pad by an average of 2.00 levels over its full cell. The [dark green example](https://github.com/crabrowser/cra/issues/1293) adds 2.30 levels over a base of 42. This implies 28% black and 36% white at 3% coverage. The [mask](../scripts/space-textures.mjs) samples a mathematical circle at each density. [The editor test](../tests/e2e/theme.spec.ts) switches modes and checks the dot opacity alongside the button positions.

### 0.48.0 · Command Bar action history

Arc 1.178.2 describes the action key as `ASE2.DedupKey.typeTravel` with a string value. Its `TypeTravelUsage` has an integer frequency and a capped stack of execution dates. The [version 1 notes](https://github.com/crabrowser/cra/blob/44c72eccde785464b71df4fcb3b6318946606882/docs/arc-reverse-engineering.md#command-bar-arc_commandbarbundle--strings--storablecommandbaradditionalrankingjson) and [version 2 study](https://github.com/cyang2020/brk/blob/3af312e171ddf6f19fa4ae9ca349aa44626945a5/docs/research/arc-command-bar-ranking/README.md) describe the two ranking files. A [public example](https://github.com/Ian-Georgii/arc-to-cra/blob/bf265d1d9d64f72d6f3c5ee9c266bd86b4875f24/tests/arcexport/test_sidebar.py) includes the nested `newNote` key. The [disk model](https://github.com/SergeSerb2/open/blob/3db8fe6ce63ffec4a93d735b3063abf9c975902a/docs/re/data-model.md) also documents Profile ownership.

The [reader](../src/main/commandChoices.ts) resolves a fixed menu identifier against the local command list. It keeps at most 15 unique dates, rejects future entries and drops ambiguous owners or aliases. The [switch tests](../tests/unit/arcSwitch.test.ts) exercise independent selection, clear history and cancellation after a failed sidebar write. The [browser test](../tests/e2e/arcSwitch.spec.ts) switches between two imported Profiles after restart. Each has a different first action. Exact ranking weights are still estimates.

### 0.48.0 · Command Bar title matches

The [query observations for Arc on Mac](https://github.com/cyang2020/brk/blob/3af312e171ddf6f19fa4ae9ca349aa44626945a5/docs/research/arc-command-bar-ranking/README.md#5-what-the-real-arc-shows) show different defaults for a whole word of a live page title and a phrase. In an open tab called “Visual fixture”, typing **fixture** selects the tab. Typing **visual fix** selects the search and lists the tab second. Typing an entire two-word title also keeps search first. A matching history page stays ahead of online suggestions. Arc 1.178.2 still lists `recentlyUseTypeTravel` among its ranking signals. The same study places the usage boost after the second run of a command.

[Ranking](../src/shared/ranking.ts) preserves direct URLs, explicit picks, custom names, Favorites and Split View targets. The scores for ties and the word boundaries around punctuation are approximations. [Unit tests](../tests/unit/tabSearch.test.ts) exercise the recorded query pairs, a recent switch, non-Latin text and dense results. The browser checks cover [background opening](../tests/e2e/command.spec.ts), [Profile changes](../tests/e2e/commandSpaces.spec.ts) and [folded folders](../tests/e2e/folderListing.spec.ts).

### 0.49.0 · Local formatted Notes

Arc 1.178.2 lists the local document folder as `StorableARCDocuments`. The `DocumentsClient` model has a `DocumentTitle`, an `ARCDocumentData` scratchpad with a block dictionary and ordered root identifiers, and a `fullBlob` block with text, properties, child references and a date. The [independent model notes](https://github.com/SergeSerb2/open/blob/3db8fe6ce63ffec4a93d735b3063abf9c975902a/docs/re/easels-notes.md#44-document-model-and-storage) and [public examples](https://github.com/etsenake/parc/blob/bd01fd78ad05e675916e1d0839be89a816d6d429/tests/ParcCoreTests/Data/Import/ArcNotesImportParsingTests.swift) informed the [reader](../src/main/arcSwitch/scratchpad.ts). These sources do not establish which encodings shipped in every version. The fixtures are synthetic.

The `TextEditor` and `ArcRichTextEditor` catalogs supply Light and Dark colors. Titles and links use #220C7F and #E6E6FF. Headings and list markers use #6E678D and #CDCDFF. The insertion point uses #2702C2 and #9380E0. The [editor](../src/ui/tools/RichNote.tsx) shares UTF-16 offsets with the Easel editor. The font sizes, insets, button placement and block spacing are estimates.

The [switch test](../tests/e2e/arcSwitch.spec.ts) changes appearance, replaces a link, pastes another one, changes list style, undoes text changes and verifies the ranges after restart. [Reader tests](../tests/unit/scratchpad.test.ts) exercise repeated IDs, unreachable text, invalid ranges, child cycles and unsupported properties. [Export tests](../tests/unit/notes.test.ts) cover ordered lists, mixed spans inside a link and literal markup.

Arc’s export includes a document title and an HTML field. The [HTML reader](../src/main/arcSwitch/noteHTML.ts) translates markup and a small set of style properties commonly found in AppKit class rules into the same local text ranges. The switch worker accepts individual files and nested ZIP entries. A matching title can reconnect a link after review. Direct import into one missing pin keeps its original title. Both paths use the worker and keep the original file unchanged. The installer check runs the reader against a two-format ZIP from the packaged app.

For people who have reorganized a Notes export, [ZIP picture recovery](../src/main/arcSwitch/noteAttachments.ts) also accepts relative PNG references inside the same archive. This is a local recovery option. The reference evidence covers inline PNGs. The [desktop switch test](../tests/e2e/arcSwitch.spec.ts) opens a referenced picture after restart and compares the embedded pixels in the new export. The [worker tests](../tests/unit/noteExport.test.ts) exercise Unicode normalization, duplicate names, document order, per-Note limits, checksums and skipped pictures.

The image format has a keyed image value in the document model. The same build contains a PNG data prefix and an image placeholder in its document export helpers. [Import](../src/main/arcSwitch/notePNG.ts) accepts inline PNGs in HTML and base64 PNGs attached to one object replacement character in a local block. [Tests](../tests/unit/noteImages.test.ts) cover edited offsets, overlapping, adjacent and unreferenced pictures, malformed input, unsupported URLs, size limits and metadata removal. The editor keeps the body and selection offsets in UTF-16. The ZIP preview reveals only a count, with a warning for omitted content.

[Formatted Note export](../src/shared/noteHTML.ts) produces a self-contained HTML page with semantic headings and lists, local PNG data and links. Plain Notes use the existing Markdown export. This choice makes the archive readable outside Arc Rebuilt. It does not imply support for importing it into a particular Arc version. The browser test checks edited data returned from the exported ZIP after a restart. Separate tests check preformatted whitespace, punctuation, empty Notes, nested lists and the explicit Markdown option.

[Arc 1.10.1 on September 28, 2023](https://resources.arc.net/hc/en-us/articles/20498377604887-Arc-for-macOS-2023-Release-Notes) added image paste in Notes. The [clipboard test](../tests/e2e/library.spec.ts) starts with a blank Note, pastes image data from the native clipboard, undoes and redoes the insertion, then copies, pastes and cuts a picture before restarting. The test checks the clipboard dimensions as well as local persistence.

### 0.49.0 · Documents in Archive

Arc 1.178.2’s Archive item contains a sidebar item, reason, date and source. Sidebar data can identify an Arc document or Easel directly. The guided switch now uses the [same reader](../src/shared/arcLocalPage.ts) for these items in both places. The document association step accepts a unique original Space. Missing and ambiguous sources remain eligible for manual link assignment. The separate file importer retains its existing web-only scope.

[Switch tests](../tests/unit/arcSwitch.test.ts) exercise a Note in a 38/62 vertical split, a folder with an Easel and local filename, a duplicate ID in another Profile, unmatched sources, an internal page and a prohibited action. [Browser coverage](../tests/e2e/arcSwitch.spec.ts) changes the Archive selection, reconnects links in the receipt, restarts, then restores a split from Library.

### 0.49.0 · Saved GitHub previews

Arc 1.178.2 describes `LiveItem.Data.pullRequest`, a GitHub payload, a per-Profile live data store, repository identifiers, author and review fields, checks, diff counts and a filter with `PullRequestAttributes.rawValue`. The [observed sidebar and live cache](https://github.com/crabrowser/cra/blob/8e754ff958e0adea79bed25efc380ab7aeb6de01/docs/live-folders.md#arcs-stored-model-victors-real-folder) and an [independent storage description](https://github.com/SergeSerb2/open/blob/3db8fe6ce63ffec4a93d735b3063abf9c975902a/docs/re/live-data.md#27-storage) informed the [local reader](../src/main/arcSwitch/livePulls.ts). A saved card requires an existing single-page live pin with the same Profile directory, URL, GitHub repository and pull number. Duplicate IDs, ambiguous owners and unrelated live content are skipped.

Arc labels include “Review Requests” and “Team Review Requests”. The order of the stored bits for authored, individual and team requests is inferred. The switch uses the three bits only to suggest choices in the disconnected folder. The user can correct those choices before explicitly enabling public queries. The [browser tests](../tests/e2e/arcSwitch.spec.ts) cover an offline hover and restart, a team-only search and reconnection with no automatic sign-in.

[Folder and menu observations](https://github.com/crabrowser/cra/blob/8e754ff958e0adea79bed25efc380ab7aeb6de01/docs/live-folders.md#arcs-folder-on-screen-captured-27-oct) describe the Pull Requests submenu, the author byline on other people’s requests and a persistent 26-point trailing warning on a failed update. The [native menu](../src/shared/sidebarMenu.ts) groups refresh, fetch status, repositories and three filters. Team setup waits for a valid public scope. The warning retries a failed network request. Successful lists are reused briefly across windows and rate limits keep their cooldown. The GitHub account and SSO integration are outside this public feed.

An incoming request starts unread. Selecting it clears the dot. Closing the page preserves the pin, while [removing it](../src/shared/pullPins.ts) remembers the URL in that folder’s hidden set. Undo and Archive restoration can recover the pin. The folder can also show its filtered list offline. After reconnecting, an original Arc live item with a matching public result gets its current preview without becoming an automatically removable row. Tests cover a manual duplicate, original names and ordering, disappearing results, hidden entries and restart.

### 0.50.0 · Links in Peek and Split View

[A comparison of Arc’s Peek and tab navigations](https://github.com/crabrowser/cra/issues/2609) prompted a check of the actual request. A fresh address-bar navigation loses the initiating document, including some sites’ referrer and opener behavior. Pinned blank targets and named children now use the same [Chromium child adoption](../src/main/ownership.ts) as normal tabs. A Peek must belong to the same window and Profile as the live source. A named page can close a parked Peek without focusing it or closing its owner.

Command, Shift and middle clicks in a regular web tab use [Chromium’s default action](../src/preload/guest.ts). Page scripts get one trusted click and may cancel it, change the target or adjust its policy. For a Split View, the isolated [guest preload](../src/preload/nativeLink.ts) follows the link from its own document with no opener. Chromium evaluates the document policy and the anchor’s `rel` and `referrerpolicy` attributes. A [page menu selection](../src/main/childLinks.ts) applies only to the selected URL, destination, frame and guest for a short interval. It does not grant general popup permission. An embedded frame’s Shift-click uses its own Chromium navigation. The [browser checks](../tests/e2e/childTabs.spec.ts) include a request-counting local server, script redirects and cancellation, and a draft in another tab.

The comparison also mentions visited-link styling. Electron 45’s renderer uses Chromium’s [default visited-link hook](https://github.com/chromium/chromium/blob/main/content/public/renderer/content_renderer_client.cc). That hook returns false. The app does not expose a Profile’s history to page scripts to simulate CSS `:visited`. The legacy webview fallback also lacks live child adoption.

[SVG anchors and image maps](../src/preload/pageLink.ts) follow the same route as HTML links. A wrapped link starts the animation at the line under the pointer. An HTML `area` has no client rectangle, so the browser uses the [region on its displayed image](../src/shared/pageViewport.ts), following [Chromium’s image map coordinates](https://github.com/chromium/chromium/blob/main/third_party/blink/renderer/core/html/html_area_element.cc). Rotation and perspective can still affect the position. If the pointer crosses onto a 5-Second Preview, the original link is watched until the card closes. Changing the destination closes the card.

Option-Command-click into Little Arc and Shift-click back to a regular window use the child’s original Chromium navigation in the same Profile. A new [browser window](../src/main/guests.ts) must match the initiating session to adopt that page. A private window takes only the destination into a separate private window. Command, Option and middle clicks within Little Arc follow the link in place. The [redirect test](../tests/e2e/childTabs.spec.ts) checks both HTTP requests, the final page’s referrer and script close. The isolated preload finishes the modifier click before navigating. Otherwise Chromium can supply a disposition that [Electron discards](https://github.com/electron/electron/blob/v45.8.2/lib/browser/api/web-contents.ts).

The [observed link menu](https://github.com/crabrowser/cra/blob/main/docs/arc-reverse-engineering.md#page-context-menus-arc-1172-6-nov-2026-victors-arc-little-arc-at-2x-ax-menu-dumps) includes **Open Link in New Tab** in Little Arc. The [menu tests](../tests/e2e/pageMenu.spec.ts) check that it leaves the independent page intact. A matching Space in a regular window receives the background tab, even if a different Space is visible. With no regular window open, the browser opens one. Routing the command to the matching Profile and keeping that tab in the background are inferred from the ordinary tab menu.

### 0.51.0 · Returning from an extension popup

[The Peek focus report](https://github.com/crabrowser/cra/issues/2304) describes continuing to type in a field in Peek after using a browser extension. On the virtual desktop, Escape returned keyboard input to the tab behind Peek. Native window activation arrived on either side of the popup’s close event.

The popup now remembers the active guest in the extension’s Profile. After the browser becomes active, the controls check that the same guest is still selected and that another surface has not taken the keyboard. [The browser tests](../tests/e2e/extensionPins.spec.ts) select two letters, close the popup with Escape, through its own script and by pressing the page, then insert text into the focused renderer. A separate test opens the Command Bar during an extension action and checks that typing goes there.

### 0.51.0 · Extension actions opened by a script

Arc’s extension controller places the popover in a titled window. [Chromium checks for an active window](https://github.com/chromium/chromium/blob/main/chrome/browser/extensions/api/extension_action/extension_action_api.cc) before responding to an extension requesting its own popup. In Arc Rebuilt, a focused options window can also open its own extension’s popup in its parent browser.

A script request now creates a single titled window and finishes when that window is shown. It uses the active page’s popup override, including in Peek. A duplicate request leaves the original window and its document alone. Tests cover a worker, an options page, a call while a popup is already open and attempts to open in another Profile.

A [shortcut report](https://github.com/crabrowser/cra/issues/1654) describes a second press of the extension action closing the floating window. This follows Chrome’s toggle convention. The popup compares the key with the shortcut actually assigned in the application menu. Both the native action and the first responder can close the same extension in the same Profile. Ordinary typing still reaches the extension.

[Chromium waits for the popup document to finish loading](https://github.com/chromium/chromium/blob/main/chrome/browser/ui/views/extensions/extension_popup.cc) before showing its window. The delayed image test holds this load open on the local server. During that interval an ordinary click or key press in the browser cancels the hidden window and still reaches the page. A changed page, a minimized browser or a pending dialog can also prevent a late popup from taking focus.

### 0.51.0 · Routes tied to a Profile

Arc 1.178.2’s public type metadata gives both link destinations a `LinkRouting.LinkDestination.ProfileDestination`. Its `profile` case carries an `ADKModels.Profile`. The latter’s coding keys are `default` and `custom`, and the custom ID names a directory and machine. The [route reader](../src/shared/arcRoutes.ts) checks these shapes and keeps just the directory for the import review. The [guided switch](../src/main/arcSwitch/prepare.ts) resolves it against newly selected Profiles. The standalone picker has no such correspondence, so it asks for a destination.

The [documented observations](https://github.com/crabrowser/cra/blob/main/docs/arc-reverse-engineering.md#air-traffic-control-arc-1170-26-oct-2026-live-via-ax--window-captures) cover the visible menu and the Space case. The available examples leave the choice between several Spaces owned by one directly named Profile unspecified. This implementation prefers the current or recently selected Space in that Profile, then its first Space. A missing destination blocks navigation. [Tests](../tests/e2e/routeImport.spec.ts) set a different site value in each Profile, open typed and external links after restart, change the destination in Settings and check the original session.

### 0.51.0 · Command names in a long list of results

[An Arc user checked a three-letter extension prefix](https://github.com/crabrowser/cra/issues/1580) against an installed action. The [crowded history example](https://github.com/crabrowser/cra/issues/1775) and [observations of Arc’s scorer](https://github.com/cyang2020/brk/blob/3af312e171ddf6f19fa4ae9ca349aa44626945a5/docs/research/arc-command-bar-ranking/README.md#3a-the-ranking-in-use-the-ase2-weighted-scorer-known) indicate a preference for names starting with the query after the second character. The [command examples](https://github.com/crabrowser/cra/blob/main/docs/arc-reverse-engineering.md#clear-cookies--cache-arc-1171-30-oct) also give **Add Split View** for **new**.

With repeated visits sharing a host prefix, the local action was previously in ninth place. [The Command Bar](../src/shared/ranking.ts) now keeps the best named action on screen. When the first site fills the rest of the address, it stays first and the typed search stays second. A stored choice and an open tab also keep their lead. A partial title match from history without a completion can yield first place to the action. This order is an approximation. The [extension test](../tests/e2e/extensionPins.spec.ts) types one letter at a time, checks the selected suffix, opens the popup with the keyboard and repeats the query.

### 0.51.0 · Several sites matching a prefix

In the [measured Wikipedia query](https://github.com/cyang2020/brk/blob/3af312e171ddf6f19fa4ae9ca349aa44626945a5/docs/research/arc-command-bar-ranking/README.md#5-what-the-real-arc-shows), **wiki** completes an open Wikipedia tab. The typed search is second, followed by Wikimedia, Fandom and wikiHow. In Arc 1.178.2’s named site data, Fandom appears under its earlier address, `wikia.com`.

The [local site index](../src/shared/topDomains.ts) can now supply three more named destinations after three letters. The set of other names and priorities is curated. History, open pages and an explicit choice keep their original URLs. [The keyboard check](../tests/e2e/commandEditing.spec.ts) intercepts HTTPS in a disposable Profile, selects Wikimedia with the arrow keys and verifies that the first request waits for Return.

### 0.51.0 · International history matches

[Arc’s Command Bar queries Chromium history](https://github.com/crabrowser/cra/blob/main/docs/arc-reverse-engineering.md#command-bar-history-and-profiles-23-nov-2026-arc-11731-729-730). [Chromium’s URL database](https://github.com/chromium/chromium/blob/main/components/history/core/browser/url_database.cc) folds the case of the title and URL and considers a Unicode form of the host. A search can use words from both fields. SQLite’s built-in `lower()` left uppercase Cyrillic and accented capitals unchanged, so previously a visit to “БЕЛАЯ РЕКА” was visible in History and missing when typing “река” in the Command Bar.

The local library now prepares search terms when a page is visited, imported, renamed or restored by deleting a later visit. Canonically equivalent spellings match across History, the Command Bar and open tabs. Original titles and addresses stay intact. A valid international domain can match its Unicode spelling. Only the canonical ASCII host is used for address previews and navigation. This uses a round-trip check and keeps that spelling out of inline completion. It does not reproduce Chromium’s entire query parser or its language-specific domain display rules.

The [library tests](../tests/unit/visits.test.ts) cover older databases, re-imports, Profile separation and deletion. The [browser test](../tests/e2e/historySearch.spec.ts) queries the background reader from two windows and checks the text that stays in the field.

### 0.51.0 · Typed addresses in suggestions

[Arc’s history item](https://github.com/crabrowser/cra/blob/main/docs/arc-reverse-engineering.md#command-bar-history-and-profiles-23-nov-2026-arc-11731-729-730) has a typed count alongside the visit count and last visit. [The published ranking observations](https://github.com/cyang2020/brk/blob/3af312e171ddf6f19fa4ae9ca349aa44626945a5/docs/research/arc-command-bar-ranking/README.md#3a-the-ranking-in-use-the-ase2-weighted-scorer-known) give typed visits weight 4 and visits overall weight 3 in the importance category. They also report a 60-day default for a missing navigation time.

[The local comparison](../src/shared/historyPriority.ts) uses those relative weights and the age of the last visit in each set of suggestions. It uses the recorded typed count, including visits brought over by the switch. A link, reload or unknown transition adds no typed credit. Deleting an earlier visit also removes its contribution. The result stays within the browser’s existing range for history bonuses. This is a partial model. The candidate set and the scores of other providers can differ, and Electron supplies no equivalent site engagement or Chromium omnibox relevance scores.

### 0.51.0 · International addresses and link routes

The [Air Traffic Control observations](https://github.com/crabrowser/cra/blob/main/docs/arc-reverse-engineering.md#air-traffic-control-arc-1170-26-oct-2026-live-via-ax--window-captures) describe case-insensitive rules and the first match choosing the destination. Chromium serializes international domains and path characters before the router sees them. A literal “BÜCHER.example/Été” used to lose to a later rule for the same site.

For a rule containing non-ASCII text, the router checks the readable spelling, including valid UTF-8 bytes in the URL. It leaves encoded punctuation such as `%2F` and `%3F` intact. The original address reaches the selected Profile unchanged. [The restart test](../tests/e2e/routeImport.spec.ts) checks both the resulting fragment and the isolation of two Profiles on the same origin. This international comparison is a local compatibility choice.

The [IDNA mapping](https://www.unicode.org/reports/tr46/) recognizes ideographic and full-width separators. Addresses such as `例え。テスト` and `टेस्ट.भारत` now go to Chromium’s URL parser before any remote suggestion lookup. The Command Bar and the main process both check the address and file rules.

### 0.51.0 · Recovering a regular sidebar

Arc 1.178.2 identifies four `BaseModels.SidebarContainerType` cases. The global sidebar is separate from three cases that carry a window ID, `incognito`, `littleBrowser` and `standalone`. Its standard window state also identifies a global, standalone or incognito sidebar context. This describes the format. It does not imply that Arc normally saves private windows to disk.

Both import paths exclude these window-specific records from regular sidebar recovery. [The file tests](../tests/unit/transfer.test.ts) exercise Swift dictionary keys, damaged pairings, conflicting tags and older unpaired data. [The guided switch](../tests/e2e/arcSwitch.spec.ts) gets a synthetic current file with a damaged global record and a readable Incognito record. It recovers the regular sidebar from a dated file and checks that the original bytes survived the switch and restart.

### 0.51.0 · Little Arc window size

Arc 1.178.2 names the preference `LittleBrowserWindow_size`. The [Little Arc observations](https://github.com/crabrowser/cra/blob/main/docs/arc-reverse-engineering.md) describe it as the last window size. The switch accepts a complete numeric pair, named width and height, or an AppKit size string. These encodings are compatibility choices tested with synthetic XML, binary and JSON data. Other encodings and full frames are ignored.

This value stays in the local Library. [The transaction test](../tests/unit/arcSwitch.test.ts) checks cancellation, an interrupted receipt and a delayed resize that predates the switch. [The window test](../tests/e2e/arcSwitch.spec.ts) changes an existing size, checks the preview and opens a new Little Arc page before and after relaunch. Measurements use points on the current display.

### 0.51.0 · Air Traffic Control

The [window observations](https://github.com/crabrowser/cra/blob/main/docs/arc-reverse-engineering.md#air-traffic-control-arc-1170-26-oct-2026-live-via-ax--window-captures) give the sheet size, control widths, item order and 76 pt row pitch. The [left half of the 2× comparison](https://github.com/crabrowser/cra/blob/main/docs/screenshots/compare-air-traffic-control.png) places the first URL field at (230, 108.5) and the destination below it at (207.5, 136.5). The 122 × 28 pt New Route button starts at (306, 32.5). The top separator is at y 83.5, above the list padding. The sampled dark fill is #161c2f. Arc’s PopoverBackground asset supplies the light fill. The menu in the reference obscures some of the first row.

A [Mac rendering check](https://github.com/AndyTechCoder/arc/actions/runs/52116131969) used a regular 13 pt SF face for the controls with a 0.1 pt stroke in dark mode. The title’s ink measured 116.5 × 11.5 pt in each application. The comparison also informed half-point adjustments for the close symbol and secondary labels. These measurements cover the sampled OS and display scale.

The [settings test](../tests/e2e/settings.spec.ts) checks the frames, keyboard loop and route visibility after the list grows. The destination control uses a native select with a separator before Little Arc. Imported rules with a direct Profile or a scoped Little Arc destination retain an extra group for reviewing that choice.

### 0.51.0 · Matching the active split pane

The window data type in Arc 1.178.2 includes a `windowContentsState` field. [The layout reader](../src/main/arcSwitch/layout.ts) recognizes this spelling as well as `contents`. It resolves the focused content through the same window’s sidebar item map. The tests cover a missing pane, a repeated mapping and a private record. The field name alone does not establish which spelling every release writes.

### 0.52.0 · Recovering open Little Arc pages

[An Arc 1.174.2 sidebar example](https://github.com/crabrowser/cra/issues/749) includes a temporary Space with a single unpinned section and no children. [Window observations](https://github.com/crabrowser/cra/blob/main/docs/arc-reverse-engineering.md#little-arc-24-oct-night--cras-little-windows) show the associated Profile, entry point and session. In Arc 1.178.2 the Little Browser container tag carries a window identifier. This is separate from the closed Little Arc entries described in [Arc’s release notes](https://resources.arc.net/hc/en-us/articles/20498293324823).

The [switch reader](../src/main/arcSwitch/littlePages.ts) joins the two current files using the explicit window key, Profile, focused Space and child under the unpinned section. A mapped focus must resolve in that window. Empty, private, ambiguous and modal records supply no page. The opt-in Archive destination is a local recovery choice. The complete pair is modeled in [synthetic fixtures](../tests/arcSwitch.ts). [The browser test](../tests/e2e/arcSwitch.spec.ts) counts requests to a local site and tries the other Profile first.

[Binding recovery](../src/main/arcSwitch/tabBindings.ts) checks the source window, temporary sidebar item and Profile against the session mapping before using numbered visits. An exact address match is necessary at the current history index. The test puts the same address in a regular tab and another window. Only the matching page receives the list. Selecting Website icons can also recover an icon from the item cache or that Profile’s Favicons file.

### 0.52.0 · Cursive and fantasy families

[Chromium’s font preferences](https://github.com/chromium/chromium/blob/main/chrome/common/pref_names.h) also cover cursive and fantasy. [Electron’s page preferences](https://github.com/electron/electron/blob/v45.8.2/shell/browser/web_contents_preferences.cc) apply family overrides to Blink’s common script. The switch reads `Zyyy` for the common family. Version 0.84.0 also preserves choices for individual writing systems.

The [Profile test](../tests/e2e/arcSwitch.spec.ts) switches from two Profiles, relaunches and compares the width of text rendered with each CSS generic family against its named font. The sample includes two other script keys with the choices reversed.

### 0.52.0 · Renamed downloads

[Arc for Mac release notes](https://resources.arc.net/hc/en-us/articles/20498293324823) describe a Library issue after Tidy Downloads renamed files. Arc 1.178.2 names a `StorableDownloadMetadata.json` store and describes a `downloadIDToFilenameMap` with a URL and date. The [reader](../src/main/arcSwitch/downloadHints.ts) supports the case where that key matches a completed Chromium download’s GUID. This mapping is tested against [synthetic data](../tests/unit/arcDownloads.test.ts). Other identifiers and layouts provide no hint.

[Reconnect Downloads](../src/main/arcSwitch/downloadFiles.ts) compares only the current folder entries matching one of the two names and the byte count. A change of name requires an exact checksum and matching extension. An ambiguous pair goes to neither file. [The browser tests](../tests/e2e/arcSwitch.spec.ts) cover review, search by both names, disconnect, manual location without a hint and a restart.

### 0.52.0 · The empty pane in Split View

The top image in the [empty pane comparison](https://github.com/crabrowser/cra/blob/main/docs/screenshots/compare-empty-pane.png) shows a 32 pt toolbar with a short address prompt. Its ink sits about 10 pt left of the pane center. At y = 130 in the 1,275 px capture, the gap between the white page and the empty pane has dark edges on both sides, with the brighter Space color at the midpoint. The empty card casts a shadow. It acquires the [focus ring](https://github.com/crabrowser/cra/blob/main/docs/screenshots/compare-two-panes.png) once a page opens.

The ordinary tab suggestions in that capture say **Switch to Tab**. Choosing a tab still adds it to the split. [The Split View checks](../tests/e2e/splitLayout.spec.ts) verify prompt alignment at both edges, the disabled close control on the original pane, and cancellation with a draft open in a two-page split.

### 0.52.0 · Favorite preview motion

The [five samples from Arc 1.172.1](https://github.com/crabrowser/cra/blob/main/docs/arc-parity.md#previews-measured-arc-11721-victors-signed-in-arc-8-nov-2026) give opacity 0.21, 0.47, 0.76, 0.95 and 1 at 60 Hz. Mail and Calendar use that curve over five frame intervals. Scale follows the same progress from 80% to 100%. The [test](../tests/e2e/appPreview.spec.ts) samples the actual animation on a mock inbox, including the stationary top-left corner.

The browser bundle used the same keyframe names in two pairs of stylesheets. Separate names restore the short scale-up on Recent Pages and the seven-point entrance of ordinary dialog sheets. The [motion checks](../tests/e2e/entrance.ts) replay the animation in the document after the stylesheets have loaded together.

### 0.52.0 · Extension font settings

[Chromium’s API schema](https://github.com/chromium/chromium/blob/main/chrome/common/extensions/api/font_settings.json) includes seven font families, three size settings, a system font list and four change events. The [extension host](../src/main/extensionFonts.ts) supports the common script `Zyyy` and, since 0.84.0, individual writing systems. The values come from the same validated preferences used in the switch. Newer grants take precedence per field. A separate Profile grant is required even for reads.

[The extension checks](../tests/e2e/extensionFonts.spec.ts) exercise a local Manifest V3 worker and its options page with promises and callbacks. They test new and loaded pages, a second Profile, relaunch, clearing one override after changing a user setting, disabling, revoking, updating, removal and a package without the permission.

### 0.52.0 · Current and last focused windows

[Chrome’s window API](https://developer.chrome.com/docs/extensions/reference/api/windows#current-window) distinguishes the window hosting an extension document from the window that most recently received focus. The same distinction applies when an extension page in the background asks for the active tab.

The [two-window check](../tests/e2e/extensionWindows.spec.ts) leaves a Notebook extension tab open, brings a separate window to the front, then creates a tab and changes the mute state from the original page. It also checks the optional `populate` flag. A separate extension settings panel has no containing tab, so `tabs.getCurrent()` returns no tab there.

### 0.52.0 · Tab details for extensions

[Chrome’s activeTab permission](https://developer.chrome.com/docs/extensions/develop/concepts/activeTab) lasts through same-origin navigation in one tab. Chromium also [checks that a title or address may be read before returning a matching tab](https://github.com/chromium/chromium/blob/main/chrome/browser/extensions/api/tabs/tabs_api.cc). Extension permissions determine what a query or event can disclose.

The [tab access tests](../tests/e2e/extensionTabAccess.spec.ts) subscribe two extensions to the same page changes, read the same window and compare their results. The [toolbar tests](../tests/e2e/extensionButtons.spec.ts) compare background workers with and without `activeTab`. A script opening an action popup does not count as a user invocation.

### 0.52.0 · Peek controls

[Arc’s three controls in the left-hand image](https://github.com/crabrowser/cra/issues/2373) have peak RGB (240, 240, 240) on black. The visible close mark is 12 × 12 pt. The diagonal arrows and split icon are about 14 pt across. On a gold Space [the measured controls](https://github.com/crabrowser/cra/blob/main/docs/arc-reverse-engineering.md#peek-and-the-copy-toasts-share-button-arc-1171-3-nov-2026-offline-arc) use a dark gold fill and light ink. The buttons now use the Space’s palette. macOS draws the symbols with AppKit, with a vector fallback for an unavailable symbol.

At rest the column starts 13 pt beyond the card and 7 pt below its top. Hover raises the button by 1 pt and widens the shadow. Press scales it to 95% while the fill stays the same. The [browser test](../tests/e2e/peek.spec.ts) checks all three positions and compares the same button at rest, on hover, during a press and after moving away.

### 0.52.0 · Display and activity permissions

Arc 1.178.2’s English resource pack names **Your device use** and **Window management** and describes both site requests. [Chromium’s Settings routes](https://github.com/chromium/chromium/blob/main/chrome/browser/resources/settings/route.ts) use `idleDetection` and `windowManagement`. The [settings registry](https://github.com/chromium/chromium/blob/main/components/content_settings/core/browser/content_settings_registry.cc) still registers Window management under the older name `window-placement`.

The [site permission checks](../tests/e2e/permissions.spec.ts) request both APIs from a page, remove the site exception, restart and verify the Profile block. The [Switch check](../tests/e2e/arcSwitch.spec.ts) uses a wildcard port, an exact origin and a Profile-wide MIDI block. It checks that an allow entry stays in the source.

### 0.53.0 · Moving and focusing windows from an extension

The [Chrome windows API](https://developer.chrome.com/docs/extensions/reference/api/windows) distinguishes an extension’s current window, the last focused window of a given type and a change to `WINDOW_ID_NONE` when the browser loses focus. Popup requests use standalone browser windows with the address visible. The extension sees the popup type on creation, on subsequent queries and in bounds events.

[Window edits](../src/main/extensionWindowFrame.ts) validate focus, attention and geometry together, preserve negative origins on secondary displays and keep the title bar on a connected screen. Changes wait for the desktop to restore a minimized, maximized or full-screen window. They require a window in the active Profile. While the window has a pending site sheet or a full-screen player, the extension receives an error.

[Extension tests](../tests/e2e/extensionWindows.spec.ts) compare the reported frame with the OS window after a resize and a separate move, follow focus out to settings and back and verify the Profile boundary. The [desktop tests](../tests/e2e/windows.spec.ts) keep a draft through presentation and restore. On hosted Macs a separate control window checks whether the Dock can complete minimization.

### 0.53.0 · Deleted Site Searches

The [Mac keyboard measurements](https://github.com/crabrowser/cra/blob/main/docs/arc-reverse-engineering.md#L142) and [the removed YouTube example](https://github.com/crabrowser/cra/issues/2563) describe a one-time set of 19 active shortcuts in Chromium’s `keywords` table. A user can remove any or all of them. A fresh Profile still has the starter set. With Profile preferences selected, a valid Site Search table now supplies the full list, including inactive entries. An active entry wins over a duplicate inactive keyword. A missing file, unavailable table or unsupported schema keeps the default set. Import examines up to 2,048 candidate rows and reports truncation.

The [switch tests](../tests/e2e/arcSwitch.spec.ts) restart the browser, compare the Command Bar in two Profiles and check the original database byte for byte. Choosing a custom default search provider still requires explicit review.

### 0.53.0 · Split insertion outline

In the left window of the [drop comparison](https://github.com/crabrowser/cra/blob/main/docs/screenshots/compare-drop-and-pinned.png), the blank slot’s top edge sits on the same textured gradient as the window frame. At x = 543–544, the two bright pixels are about 23, 18 and 16 levels above the gradient near the top and 21, 22 and 22 near the bottom. The color changes with the Space. At roughly 0.83 pixels per point this fits a two-point stroke at half strength in the light Space tint. The [later blank window observations](https://github.com/crabrowser/cra/blob/main/docs/arc-reverse-engineering.md#L622) describe a thinner light rim and the divider grip. The reconstruction retains the grip. A [replacement](../tests/e2e/splitDrop.spec.ts) still uses a stronger ring over the live page.

### 0.53.0 · Canceling a sidebar rename

Arc has a separate [custom title](https://github.com/crabrowser/cra/blob/main/docs/arc-reverse-engineering.md#L25) for a renamed item. Escape and an unchanged Return leave the original title source alone. If a loading page changes its title mid-edit, the field keeps the initial draft until a decision. A real click inside the webpage commits a changed name even when the page and the sidebar are separate native views. [Tab tests](../tests/e2e/tabTitles.spec.ts) change the title before and after the edit. The [folder test](../tests/e2e/closedFolders.spec.ts) keeps focus while hovering another closed folder as in [this report](https://github.com/crabrowser/cra/issues/2431).

### 0.53.0 · Secure DNS review after switching

[Arc’s resolver observations](https://github.com/crabrowser/cra/issues/110) distinguish the implicit system default from a selected Google template in Local State. [Chromium’s reader](https://github.com/chromium/chromium/blob/main/chrome/browser/net/stub_resolver_config_reader.cc) also accepts lists of servers and can override the saved preference through policy. The switch labels the saved setting only. It never infers the effective resolver, contacts a server or copies a custom template.

[Source tests](../tests/unit/arcSwitch.test.ts) exercise exact template matches, altered URLs, malformed modes and multiple servers. [Receipt tests](../tests/e2e/arcSwitch.spec.ts) intercept resolver calls, close and reopen the saved report, change the current resolver during review and verify that the confirmation clears. A built-in selection and Off require a separate action. A custom configuration offers directions only.

### 0.53.0 · Short movies and interrupted player drags

[Arc’s Mac controls](https://github.com/crabrowser/cra/blob/main/docs/arc-reverse-engineering.md) support manual Picture in Picture on a playing local file in Little Arc. A [Finder test](../tests/e2e/localFiles.spec.ts) plays a short WebM movie at 1.5×, opens Picture in Picture from the menu and checks the same video element on return. The threshold for ignoring short loops still applies when switching away automatically.

The [controls test](../tests/e2e/pictureControls.spec.ts) interrupts an ordinary click, a move and a corner resize. A cancellation without coordinates must never teleport the player to the screen origin. The next gesture begins at the new location.

### 0.53.0 · Site Control press feedback

In the [close-up recording](https://github.com/crabrowser/cra/issues/1815), the center of the lock moves from x 27.96 to 27.64 on hover and 28.27 on press. Its distance from the middle of the 82 pt button is about 26 pt. A one-point change in total width accounts for that movement. The highlight on Secure rises from about 89 to 104 and the one on More from 46 to 64 over approximately 100 ms. That corresponds to adding 9% white to the existing fill. Only the fill transitions.

The dark secondary labels in the full recording peak at 157–160 over backgrounds near 72–77. Use 47% white over the blurred panel and keep inactive controls at 28%. The [Site Control test](../tests/e2e/siteDetails.spec.ts) checks the setting and Boost labels, target widths and computed press color.

### 0.53.0 · First visible video frame

[Arc’s 120 Hz recording](https://github.com/crabrowser/cra/blob/main/docs/arc-reverse-engineering.md#L921) shows a single step up in luminance. Chromium [animates the window opacity](https://github.com/chromium/chromium/blob/156.0.8078.159/chrome/browser/picture_in_picture/picture_in_picture_widget_fade_animator.h). On the Intel Mac we measured values beginning at 0.01 and continuing through intermediate fractions before the first fully visible frame. The [AppKit adapter](../src/mac/picture.m) now corrects partial opacity during entry on the identified video window only. A window still waiting for its compositor at zero opacity stays hidden.

The [video tests](../tests/e2e/media.spec.ts) sample the native frame every 10 ms. For automatic entry, the first measurement precedes the controls renderer and the last comes 650 ms later. With a Mini Player origin, the horizontal position still changes during the flight unless Reduce Motion is on. The visible opacity was 1 throughout both passes on the Mac. Sampling the native property cannot rule out a compositor frame before the browser identifies the window.

### 0.53.0 · Favorite previews and Peek at 2×

In [Arc’s empty Gmail Favorite](https://github.com/crabrowser/cra/blob/main/docs/screenshots/arc-gmail-preview-empty.png) the dark surface is 480 × 128 backing pixels. Along its straight edges the two gray samples are 60 and 76 over a background near 22. The text starts 35 pixels inside the outer edge. The browser uses a 238 × 62 pt content box and two half-point strokes. The [preview test](../tests/e2e/appPreview.spec.ts) checks the second line separately and samples the original reveal timing with synthetic mail.

Measured at 2× against the [Peek comparison](https://github.com/crabrowser/cra/issues/2373), the close, expand and split marks cover about 55.6, 57.0 and 92.6 square points of ink respectively. The [Mac samples](../tests/e2e/peek.spec.ts) gave 53.8, 58.0 and 93.5 after sizing the system symbols. The ink estimates normalize each glyph against its own surface. Wallpaper, tint and OS font versions can affect the final pixels.

### 0.53.0 · Live navigation in extensions

[Chrome’s webNavigation API](https://developer.chrome.com/docs/extensions/reference/api/webNavigation) assigns a new document ID at cross-document commit. A fragment change or pushState keeps it. [Chromium parses a 32-digit hexadecimal ID](https://github.com/chromium/chromium/blob/156.0.8078.159/extensions/browser/extension_api_frame_id_map.cc) and [checks the context and optional tab and frame IDs](https://github.com/chromium/chromium/blob/156.0.8078.159/chrome/browser/extensions/api/web_navigation/web_navigation_api.cc) even when the caller provides a document ID. [The browser adapter](../src/main/extensionNavigation.ts) issues in-memory IDs for live web documents. They are local to webNavigation. Electron does not expose Chromium’s own document token or its complete transition classification.

[Navigation tests](../tests/e2e/extensionNavigation.spec.ts) follow an embedded frame, a new tab, a failed load and retry, a redirect and Back and Forward. They check permission boundaries at listener registration, delivery and lookup in the installing Profile. Each extension page or worker shares one subscription per event. Its [URL matcher](../src/preload/extensionNavigation.ts) follows [Chromium’s component matching](https://github.com/chromium/chromium/blob/156.0.8078.159/components/url_matcher/url_matcher.cc), including RE2 expressions, scheme and port constraints and stripping the fragment for comparison only. The original address reaches the listener. Prerender swaps and browser-internal frames are outside this adapter.

### 0.54.0 · Toolbars and compact page menus

The monochrome mark in [Arc’s browser pages](https://github.com/crabrowser/cra/issues/2865) changes with appearance. Arc 1.178.2’s toolbar puts the 24-point image at (21, 16) and starts the title at x = 67. The dark appearance uses a 24 × 24 view box. The light appearance fits 25 × 24 into the same box. At 48 samples per point, the dark mark covers about 141.64 square points and the [redrawn outline](../src/ui/webui/WebUI.tsx) covers about 141.89.

At narrow widths the image moves to a 256-point drawer, with a 24-point inset, a 16-point gap and a 56-point title row above a one-point divider. The drawer and its half-black backdrop both transition for 200 ms with CSS ease. [Browser tests](../tests/e2e/webToolbar.spec.ts) check the title and mark in both appearances, loop keyboard focus inside the current page’s drawer, and check cancellation with a pointer, Escape, Find and Reduce Motion. The surrounding Sidebar and other split panes remain usable.

### 0.54.0 · Failed visits and address suggestions

[The report about redirect suggestions](https://github.com/crabrowser/cra/issues/2928) is a useful test case. [Chromium’s history helper](https://github.com/chromium/chromium/blob/156.0.8078.159/chrome/browser/history/history_tab_helper.cc#L264-L278) hides URLs that only returned 400–599. A successful visit [makes an address eligible](https://github.com/chromium/chromium/blob/156.0.8078.159/components/history/core/browser/history_backend.cc#L1455-L1458). Chromium excludes 404s from the [History UI](https://github.com/chromium/chromium/blob/156.0.8078.159/chrome/browser/ui/webui/history/browsing_history_handler.cc#L577) and [extension history](https://github.com/chromium/chromium/blob/156.0.8078.159/chrome/browser/extensions/api/history/history_api.cc#L150-L155).

Arc Rebuilt skips recording 404s. Other committed HTTP errors remain in History. Each error counts toward a separate total for that Profile, address and millisecond. Deleting the only successful visit removes the suggestion. A server redirect records its committed destination. A change to a fragment or pushState on an error document retains its status. The [live test](../tests/e2e/historySearch.spec.ts) exercises these cases using an HTTP server on loopback. A [configured search engine address](https://github.com/crabrowser/cra/issues/2927) remains available for literal editing after deleting its last character.

Chromium [skips repeated visits at one address](https://github.com/chromium/chromium/blob/156.0.8078.159/content/browser/renderer_host/navigation_request.cc#L9540-L9551) when a page changes state without user input. Nine replaceState calls and a pushState at the same address once turned a single visit into eleven here. Both page hosts now refresh Back and Forward without recording each edit. Moving to a fragment and returning adds one visit in each direction. Electron does not expose Chromium’s gesture flag for these commits. Arc Rebuilt uses a pending browser navigation as its exception for a same-address update.

Both History import and the guided switch use the same [read-only query](../src/main/historySource.ts). Where present in the expected schema, Chromium’s per-visit response code distinguishes 404s even if the same address once worked. We cannot recover a status missing from older databases or from a visit already stored by a previous build.

### 0.54.0 · Choosing a passkey

Arc 1.178.2’s English resources use **Choose a passkey** and **Which passkey do you want to use for $1?**. Electron 45.8.2’s [account selection event](https://www.electronjs.org/docs/latest/api/session#event-select-webauthn-account) can deliver multiple accounts for a discoverable credential. Without a listener the [request delegate](https://github.com/electron/electron/blob/v45.8.2/shell/browser/webauthn/electron_authenticator_request_client_delegate.cc#L180-L267) cancels the operation.

The [loopback checks](../tests/e2e/passkey.spec.ts) create two synthetic accounts with Chromium’s virtual CTAP2 USB key. They exercise the browser’s actual WebAuthn request, account selection and cancellation. The [origin tests](../tests/unit/passkeys.test.ts) cover shared hosting, unrelated sites, blank names and control characters. This verifies the selection flow. Compatibility with physical keys and site-specific sign-in flows requires testing with those devices and services.

### 0.54.0 · Website icons

[Electron’s icon event](https://github.com/electron/electron/blob/v45.8.2/shell/browser/api/electron_api_web_contents.cc#L3007-L3024) contains a sorted set of addresses and discards the original sizes and link order. The earlier decoder skipped SVG candidates and failed to display a page’s only vector icon. The browser now prefers an inline icon, then an SVG, other raster formats and finally ICO. A new list or navigation supersedes outstanding work. The PNG is at most 48 pixels across, enough for a 24 pt image at 2×. Smaller raster sources keep their resolution.

The [local server checks](../tests/e2e/favicon.spec.ts) compare pixel values, confirm the absence of credentials and embedded image requests, and match the actual sidebar image to History. They also cover invalid XML, an oversized response, replacing the icon with an inline drawing and a delayed response arriving after that replacement.

### 0.54.0 · View Source

[Arc’s View Source behavior](https://github.com/crabrowser/cra/issues/348) and its ⌥⌘U menu item point to a foreground tab with a restorable `view-source:` address. The shortcut and page menu create a Today tab in the current Profile. The original form stays live. A Little Arc window sends the tab to its regular Space. The Command Bar also accepts an explicit HTTP or HTTPS source address. The sidebar, Archive and switch readers retain that scheme.

Electron 45 exposes the underlying network address in its frame and navigation events. The visible address on the WebContents distinguishes source from a running page. A [browser test](../tests/e2e/viewSource.spec.ts) exercises redirects, Back, Forward, reload, restart, the native menu and the shortcut. Separate tests check the temporary activeTab grant and webNavigation report.

An active source tab reopens directly. Chromium keeps live Back and Forward working, but Electron’s `navigationHistory.restore()` failed with `ERR_FAILED` when we supplied a source entry. The network address alone would execute the page. A saved mixed stack therefore omits inactive entries with a possible source address. This can also omit an ordinary visit to the identical URL in that tab.

### 0.54.0 · Mail preview text and leaf

At 2×, [the empty Gmail Favorite](https://github.com/crabrowser/cra/blob/main/docs/screenshots/arc-gmail-preview-empty.png) wraps onto a separate line for the leaf. The Mac check now places the first and last text pixels at x=35 and x=443 relative to the card, with the original 21-pixel ink height. The leaf uses a 16.25-point strike and sits one backing pixel left and two down. Color saturation is adjusted independently of the text.

### 0.54.0 · Links typed in the Command Bar

[An Arc user describes opening Todoist with a typed link](https://github.com/crabrowser/cra/issues/604). Browser-owned fields distinguish a registered web handler, a supported desktop app, an unsupported link, a hostname with a port and a search operator. The [desktop checks](../tests/e2e/externalLinks.spec.ts) replace the OS app lookup, confirmation and launch boundaries to exercise cancellation and a change of default app without starting any external process. The [web handler check](../tests/e2e/protocolHandlers.spec.ts) uses a real Profile registration and loopback server.

### 0.55.0 · Extension notifications

[Chromium’s implementation](https://github.com/chromium/chromium/blob/156.0.8078.159/chrome/browser/extensions/api/notifications/notifications_api.cc) generates a fresh UUID for an omitted or empty identifier, limits identifiers to 500 bytes and returns a dictionary of active IDs. The [Mac API description](https://github.com/chromium/chromium/blob/156.0.8078.159/chrome/common/extensions/api/notifications.webidl) marks button artwork, the image template’s thumbnail and the app icon mask as invisible on macOS.

The [extension checks](../tests/e2e/extensionNotifications.spec.ts) run a Manifest V3 worker and options page. They replace only the delivery and close steps for native notifications and simulate system actions. The installed extension, Profile separation, updates, mute preference, restart and events use the browser’s actual code. The built-in adapter previously gave every unnamed notification the ID `guid`. The current registry holds at most 50 active alerts per extension and Profile. Late events from an alert that has been replaced are ignored. Progress percentages and list entries use the body text. The operating system determines which buttons appear.

The checks do not measure real Notification Center presentation. System settings can suppress delivery even when the extension’s own permission is granted.

### 0.55.0 · Extension settings after switching

Chromium’s [NotifierStateTracker](https://github.com/chromium/chromium/blob/156.0.8078.159/chrome/browser/notifications/notifier_state_tracker.cc#L41-L57) registers [a list of muted extension IDs](https://github.com/chromium/chromium/blob/156.0.8078.159/chrome/common/pref_names.h). The switch intersects those IDs with the selected Profile’s extension list before its new session starts. The rollback test checks that cancelling the switch clears the imported mutes along with the panel preferences.

The [switch tests](../tests/e2e/arcSwitch.spec.ts) sign a synthetic package with a different name and version from its record in the Arc fixture. The installed extension reports denied notification access even when the host can display reminders. The receipt shows both names and the installed version. Its Options button opens the installed manifest’s page in the destination Profile’s session, leaving the receipt available. A disabled package keeps its settings page closed. The tests use local fixtures and never send a desktop alert.

### 0.55.0 · Third-party cookies

Chromium’s [Settings router](https://github.com/chromium/chromium/blob/156.0.8078.159/chrome/browser/resources/settings/route.ts#L33) and [cookie controls](https://github.com/chromium/chromium/blob/156.0.8078.159/chrome/browser/resources/settings/privacy_page/cookies_page.html) use a pair of choices under Privacy and security. The [network service](https://github.com/chromium/chromium/blob/156.0.8078.159/services/network/cookie_settings.cc#L376-L377) consults [the forced blocking feature and storage partitioning](https://github.com/chromium/chromium/blob/156.0.8078.159/net/cookies/cookie_util.cc#L1171-L1176). [Electron 45](https://github.com/electron/electron/blob/v45.8.2/shell/browser/electron_browser_main_parts.cc#L391-L396) takes startup feature switches into account after loading the application. This affects every Profile for the life of the process.

At a width of 746 CSS pixels, Chromium 156.0.8078.79 on Linux uses a 680 px settings column. Its two 48 px radio rows start 20 px in from the edge. A horizontal rule begins 36 px past the radio. Each disclosure can be opened separately, showing a 64 px first line and two 48 px rows, followed by 12 px of space. The [collapse transition](https://github.com/chromium/chromium/blob/156.0.8078.159/ui/webui/resources/cr_elements/cr_collapse/cr_collapse.css) takes 300 ms with ease-out timing. The app’s settings page follows these measurements. The original filter targets exceptions. Here it searches saved sites because individual cookie exemptions aren’t available.

The switch recognizes [cookie_controls_mode](https://github.com/chromium/chromium/blob/156.0.8078.159/components/content_settings/core/common/pref_names.h#L19) set to [1](https://github.com/chromium/chromium/blob/156.0.8078.159/components/content_settings/core/browser/cookie_settings.h#L43) as an explicit third-party block. A copied Profile cannot change the whole application’s network behavior. The preview flags restrictions that need review. The reminder records only the category of restrictions and only for the Profiles the user selects. An independent confirmation on the receipt is required to set the pending preference.

The [loopback test](../tests/e2e/thirdPartyCookies.spec.ts) uses localhost and a numeric loopback address. It sets an ordinary test cookie directly on its site, loads that site in a frame on the other one, and checks delivery and script access before blocking, after a restart and after reversing the choice. [Playwright 1.66](https://github.com/microsoft/playwright/blob/v1.66.0/packages/playwright-core/src/server/chromium/chromiumSwitches.ts#L39) normally disables storage partitioning. The [test entry point](../tests/e2e/partitioned.cjs) restores that one Chromium default before loading the production browser. Ordinary launches respect explicit switches.

### 0.56.0 · Text cursor navigation

The Mac bundle’s ArcCore strings 5069, 5070, 11277 and 11284–11286 supply the switch, shortcut and prompt labels. [Chromium checks for a focused document on macOS](https://github.com/chromium/chromium/blob/156.0.8078.159/chrome/browser/ui/browser_commands.cc) to avoid interfering with Japanese IME conversion in the address field. F7 here runs after reassigned and extension shortcuts. Pressing it to turn the feature off is immediate. The optional confirmation to turn it on uses the browser’s native message box. Its exact layout in Arc is unverified.

[Chromium’s enabled and confirmation preferences](https://github.com/chromium/chromium/blob/156.0.8078.159/chrome/common/pref_names.h) live in each Profile under `settings.a11y.caretbrowsing`. Switch copies the two booleans independently when Settings is selected. [Electron’s renderer preference](https://github.com/electron/electron/blob/v45.8.2/shell/browser/api/electron_api_web_contents.cc) moves a real text cursor in open pages without editing their markup or reloading. Tests move the caret between letters, extend a selection, check a background tab and open another Profile.

### 0.56.0 · Quick focus highlight

ArcCore label 5071 matches [Chromium’s accessibility switch](https://github.com/chromium/chromium/blob/156.0.8078.159/chrome/browser/resources/settings/a11y_page/a11y_page.html.ts). The [Chromium drawing constants](https://github.com/chromium/chromium/blob/156.0.8078.159/chrome/browser/ui/views/accessibility/accessibility_focus_highlight.cc) specify 8 pt of separation, a 2 pt stroke, a white edge and nine gradient strokes. On Mac an AppKit view ignores hit testing and uses the keyboard focus color. It fades in over 100 ms, holds for a second and fades out over 600 ms. Switching focus during that interval moves the mark immediately.

Switch copies `settings.a11y.focus_highlight` from the selected Profile. The isolated preload measures the focused element after layout, including a same-origin frame or an open shadow root. Cross-origin embedded documents aren’t covered. Without the AppKit helper the focused element gets a transient Web Animation using Chromium’s [default highlight color](https://github.com/chromium/chromium/blob/156.0.8078.159/chrome/browser/ui/color/chrome_color_mixer.cc). This fallback follows the element’s own corners and clipping. The site can observe this animation.

### 0.56.0 · Clipboard confirmations and Mac accessibility shortcuts

ArcCore strings 5072–5075 and 12002–12005 describe clipboard feedback and Mac accessibility controls. [Chromium’s page menu](https://github.com/chromium/chromium/blob/156.0.8078.159/chrome/browser/renderer_context_menu/render_view_context_menu.cc) gives feedback for a copied link, link to a highlight, image or video frame. Ordinary text selections and the addresses of images, audio and video stay quiet. Text and image confirmations wait for the clipboard write to finish. Electron offers no completion result for its native video frame command, so the video confirmation only indicates that the command ran.

[Chromium’s accessibility page](https://github.com/chromium/chromium/blob/156.0.8078.159/chrome/browser/resources/settings/a11y_page/a11y_page.ts) uses 0 for all alerts and 1 for actionable alerts. [The registered preference](https://github.com/chromium/chromium/blob/156.0.8078.159/chrome/common/pref_names.h) is `settings.toast.alert_level` in Local State. Switch maps these two values when Settings is included. The switch leaves error messages and confirmations for other actions available.

[Chromium’s Mac destinations](https://github.com/chromium/chromium/blob/156.0.8078.159/base/mac/mac_util.mm) provide the URLs for captions and trackpad gestures. The automated test checks both requests without changing any system preferences. The layout and behavior of System Settings itself depend on macOS and the hardware.

### 0.57.0 · Ad blocker choices during Switch

[Arc 1.177 observations](https://github.com/crabrowser/cra/blob/main/docs/arc-reverse-engineering.md#what-little-arcs-page-gets-boosts-blocking-theme-data-arc-11770-15-dec-2026-pauls-arc) associate **Block Cookie Banners** with the CookieMonster and AdGuard Cookie Notices entries in the enabled set of `BlockList.json`. Arc 1.178.2’s `BlockListsData` fields distinguish the optional global sets `enabledBlockLists` and `excludedHosts` from the cached rules and older dictionaries keyed by Profile. The switch leaves those older dictionaries behind. An empty set can mean all lists off. A missing, malformed or entirely unknown list produces no proposal.

Of the 46 bundled manifest identifiers in `ARCClients_BlockListClient.bundle`, 41 match optional subscriptions by ID. EasyList, EasyPrivacy, CookieMonster and AdGuardCookies map to the app’s four local snapshots. BCNYBlocklists has no equivalent. List versions and filtering engines can differ. The layout and behavior of the review belong to this app. Tests use synthetic files with strings and records carrying an ID. The encoding of real user selections in each Arc release remains unverified.

[The switch test](../tests/e2e/arcSwitch.spec.ts) rejects downloads outside the saved report, interrupts one approved download and confirms the previous list choices survive. A second attempt uses the fixed publisher address. A page loaded after restart checks actual script requests against the restored selection.

### 0.57.0 · Disabled extensions in management queries

[Chromium 156’s management implementation](https://github.com/chromium/chromium/blob/156.0.8078.159/extensions/browser/api/management/management_api.cc) includes disabled extensions. In a separate Chrome for Testing 159.0.8154.107 Profile, a manager queried a second unpacked extension, then the user turned it off and back on. The disabled entry kept its icon URLs, options URL, labels and explicit host grants. It returned `enabled: false`, `mayEnable: true` and an unknown disable reason. A content script match alone did not add a host grant. The same test with Electron 45.8.2 lost the row on disable.

[The integration tests](../tests/e2e/extensionManagement.spec.ts) exercise callbacks in a service worker and Promises in an options page. The host checks both the caller’s Profile and the required management permission. It reads a saved public summary without activating the disabled extension. Older disabled entries may lack explicit host grants and other fields until the next disable. The host supplies Chromium-style icon URLs, whose images may be unavailable in Electron. Electron reports unpacked installs as development packages and may omit update URLs. The additional API handles queries and events only. Enabling or removing packages remains a browser action.

### 0.57.0 · Two-color Space gradients

A [report about the second color in translucent Spaces](https://github.com/crabrowser/cra/issues/2944) led me to recheck the [paired Arc samples](https://github.com/crabrowser/cra/blob/45fa02fbc/Packages/CraCore/Tests/CraCoreTests/Fixtures/arc-three-colours-samples.txt). Both colors already survived the import. The two-color renderer had applied the material to the stops individually. That shifted the middle of the gradient, especially between saturated reds and blues.

I modeled the two-color patches outside the Command Bar shadow as red and blue in sRGB, with a neutral material, a 45° direction and a Display P3 capture. Fitting the intensity, base level and reach separately for each model gave about 13 levels of root mean square error per channel with the previous order and about 3 after mixing the colors first. Those are model estimates for one set of samples. The renderer keeps the [measured 76% reach](https://github.com/crabrowser/cra/blob/main/docs/arc-reverse-engineering.md#the-empty-card-and-the-gradients-direction-arc-1174-21-nov-2026-issue-669-offline-arc).

[The window test](../tests/e2e/themeTexture.spec.ts) samples the two ends and middle of the blend after reopening a Space and switches to one whose second dot extends beyond sRGB. For extended colors each sample receives the material before the display clips its channels. Existing imported Spaces pick up the change on their next draw.

### 0.57.0 · Pinch to resize a floating video

[Arc’s December 1, 2022 release notes](https://resources.arc.net/hc/en-us/articles/20498417809815-Arc-for-macOS-2022-Release-Notes) describe pinching over the Mini Video Player. Arc 1.178.2’s movable window content lists separate pinch, scroll and Command-scroll handlers. The host tracks the frame and anchor at the start of the gesture, and names leading, center and trailing resize anchors. The exact snapping threshold and sensitivity are estimates.

The Mac monitor associates the event with the attached Chromium video window. A pinch cancels an earlier drag, since [the first two fingers can start a scroll](https://github.com/crabrowser/cra/issues/573). The initial frame stays fixed as a reference while the unrounded width changes. A player within a point of its usual 10 pt inset holds that edge. Free axes expand from the center. The previous width, aspect ratio and work area determine the next frame.

[The Mac check](../tests/e2e/media.spec.ts) sends synthetic scroll and magnify events through the application with a live video, checks both native window frames and reads the saved size after minimizing. Physical trackpad feel still needs comparison on hardware.

### 0.57.0 · Profile order during Switch

Arc 1.178.2 includes a `profileOrdering` preference and Profile identifiers for the initial and custom Profiles. The Mac representation is inferred. [Switch](../src/main/arcSwitch/profiles.ts) tries this list before the [Chromium Profile order](https://github.com/chromium/chromium/blob/156.0.8078.159/chrome/common/pref_names.h) in Local State. As in [Chromium’s order validation](https://github.com/chromium/chromium/blob/156.0.8078.159/chrome/browser/profiles/profile_attributes_storage.cc), each directory has to appear exactly once. Unknown names, duplicates and partial orders leave the next source in control. A preference cannot create a Profile or point the scan at another directory.

[The import tests](../tests/unit/arcSwitch.test.ts) exercise conflicting lists and compare the fixture before and after import. [The browser test](../tests/e2e/arcSwitch.spec.ts) switches two Profiles with three interleaved Spaces, reopens the browser and checks Settings, the selected Space and the original Local State file.

### 0.57.0 · Unmatched sidebar records

[The ownership reader](../src/shared/arcProfile.ts) checks directory names in full. An older Space with no Profile field can still use the original Profile. Conflicting fields, false default markers, multiple enum cases and a directory that would have to be trimmed cannot. [Switch](../src/main/arcSwitch/source.ts) reports unmatched sidebar records and keeps valid Spaces. The standalone preview labels new recovery Profiles, avoids collisions with existing sidebar keys and leaves out Favorites with conflicting owners. No user folder is read by this fallback.

[The tests](../tests/unit/arcSwitch.test.ts) cover synthetic damaged keys in Spaces, Favorites, Boosts and Captures. [The browser test](../tests/e2e/arcSwitch.spec.ts) recovers two damaged Spaces alongside a valid Profile already called Recovered Profile 1, checks the pins in each and compares the source file byte for byte.

### 0.57.0 · Little Arc remembers a Profile for each incoming site

Arc 1.178.2 names `domainToProfilePreferences` and `shouldBypassConfirmLittleBrowserProfileDialog` separately from ordinary inter-Profile moves. [Public observations of Little Arc](https://github.com/crabrowser/cra/issues/172) and the [recorded host checks](https://github.com/crabrowser/cra/blob/main/docs/arc-reverse-engineering.md) describe choosing a Profile in the address field and using the incoming host, even across a redirect. The copy accepts a host to directory dictionary, without paths or credentials.

The [local site preview](../src/ui/setup/SiteChoices.tsx) starts with no sites selected. It groups by Profile, filters on the displayed name, directory or host and supports selecting all matches. [Storage](../src/main/storage.ts) keeps choices local and preserves existing picks during a switch. Only the counts are added to the receipt. The global confirmation preference is applied after publication, so an interrupted copy leaves it unchanged.

[Switch tests](../tests/unit/arcSwitch.test.ts) exercise ambiguous hosts, invalid directories, unapproved destinations and failed publication. [An end-to-end test](../tests/e2e/arcSwitch.spec.ts) changes the Profile selection before switching, relaunches, opens a local link from outside the browser, follows a redirect and changes Profile in the Little Arc address field.

### 0.58.0 · Floating Sidebar over live pages

A [Retina capture of Arc over a blue page and a red banner](https://github.com/crabrowser/cra/issues/2276) shows the dark panel changing from about RGB (25, 28, 55) to (57, 30, 30). On the left edge, the blue region reads (94, 96, 115) over (25, 28, 55), consistent with a one-point white stroke at 30%. Fitting the transition in the unlabelled region below the last tab gives a blur close to 30 points and saturation around 170%. The [neutral swatch](https://github.com/crabrowser/cra/issues/1304) is an estimate based on a separate report. These estimates describe the observed pixels and do not establish the system material or the user's exact settings.

The [panel](../src/ui/sidebar/sidebar.css) filters the page once. During a swipe, the two Space fills contribute in proportion to the distance travelled and their own opacity. The existing solid appearance remains available for Reduce Transparency, inactive windows and empty Spaces. [Browser checks](../tests/e2e/themeTexture.spec.ts) change the page behind the open sidebar, sample the edge, tint and blur, and [compare the swipe](../tests/e2e/paging.spec.ts) with its endpoints and cancellation in light and dark appearances.

### 0.58.0 · Opening a sidebar with an incomplete Space theme

Removing only the accent from a local saved Space caused the first window to fail during color mixing. The [disk reader](../src/main/storage.ts) and [dated backup restore](../src/shared/recovery.ts) now repair each affected Space on a private copy before validating the full sidebar. They can rebuild an accent from its swatch, keep a separate dark fill if the light fill is damaged, or fall back to an empty pad. Other Spaces keep their exact saved values. A malformed edit from an open window is rejected as a unit.

[Recovery tests](../tests/unit/recovery.test.ts) compare original bytes in the last-save backup, retain newer pins and check the wide-gamut values that copying a Space uses. [A browser test](../tests/e2e/themeTexture.spec.ts) opens the page, visits the theme editor and checks the sidebar after another launch. These checks cover saved Arc Rebuilt data. The separate Switch process leaves the original Arc folder unchanged.

### 0.58.0 · Color along the edge of a native page

On software-rendered Chromium 156 a green band changed from (0, 255, 0) to (0, 215, 1) where a native tab meets its clipped surface. The [software renderer](https://github.com/chromium/chromium/blob/156.0.8078.159/components/viz/service/display/software_renderer.cc) supplies a bitmap. [CopyOutputResult](https://github.com/chromium/chromium/blob/156.0.8078.159/components/viz/common/frame_sinks/copy_output_result.cc) converts it using libyuv's Rec.601 matrix, while [FrameSinkVideoCapturer](https://github.com/chromium/chromium/blob/156.0.8078.159/components/viz/service/frame_sinks/video_capture/frame_sink_video_capturer_impl.cc) labels the resulting I420 planes as Rec.709.

The [software path](../src/ui/browser/softwarePage.ts) keeps the original tab surface and interprets those planes with the corresponding matrix. For one exposed edge it copies just the covered strip and a margin for the mask. A missing frame leaves the video in place. GPU composition, the website's own media and screen sharing keep their normal paths. [A native-page test](../tests/e2e/edgeCalibration.spec.ts) compares both sides of the seam across 24 stripes, reverses them with the panel open and checks that docking releases the page layers.

### 0.58.0 · One destination for a horizontal gesture

[A report about competing gestures](https://github.com/crabrowser/cra/issues/2277) suggested a way to exercise this in the reconstruction. A trusted page wheel delivered 300 ms into a held Space swipe went Back even when the sidebar returned to its original Space. The previous repeat delay had expired.

[Sidebar paging](../src/ui/sidebar/paging.ts) now owns the gesture through the end of the drag and its settling animation. While the [page history indicator](../src/ui/browser/historySwipe.ts) is showing, the sidebar ignores a wheel arriving over the list. [The test](../tests/e2e/historySwipe.spec.ts) sends both the discrete Mac notice and a trusted page wheel during the hold, cancels and then checks a fresh page swipe with a late sidebar delta. It simulates the phase ordering. It does not measure a physical trackpad.

### 0.58.0 · Editing a Boost in Peek

[The Peek report](https://github.com/crabrowser/cra/issues/2309) describes the Site Control Center showing designs for the preview. With two simulated HTTPS hosts the sidebar icon, list, selected design and disabled preview all followed the preview correctly. The check exposed a separate overlap in a 640-point window. The editor hid part of Close and all of Expand and Split.

The [native palette](../src/shared/boostPanel.ts) now leaves room for the tool column if the bottom of the display moves it up. A deliberate drag can still place the palette anywhere. The in-window editor can also sit beside the controls. Where the editor fits only underneath, the Library and regular Peek reserve space for two and three buttons respectively. The horizontal clearance is a layout choice. [Site Control](../tests/e2e/siteDetails.spec.ts), [the separate palette](../tests/e2e/boostPanel.spec.ts) and [the shorter Library preview](../tests/e2e/boostLibrary.spec.ts) exercise this with real pages and locally created designs.

### 0.58.0 · Separate Save As choices

[The Save Image As report](https://github.com/crabrowser/cra/issues/2321) calls for a destination chooser even with automatic downloads enabled. In this build a second menu action used to replace the first pending choice. The test also found that Electron 45.8.2 reports the current site's origin for both menu actions. Chromium could consequently treat the second one like an automatic batch.

[The menu handler](../src/main/downloads.ts) identifies each action by a one-use fragment on the initial request. HTTP never sends that fragment. Downloads records the final URL with the original fragment or the server's replacement. This keeps the original tab and its network context even for a slow response. [The overlap test](../tests/e2e/pageMenu.spec.ts) holds back an image, downloads the very same URL normally, saves a redirected link and finally releases the image. Only the ordinary request should save automatically. [The Mac fixture](../tests/e2e/saveSheet.cjs) cancels a real Save Image As panel and checks the download's terminal state.

### 0.58.0 · Peek travel in a tall window

[Arc's swipe in the 1086 × 1324 recording](https://github.com/crabrowser/cra/issues/2363) starts with a tall card spanning x = 345…1002 and y = 42…1312. At 93.58 s, reversing the swipe puts its left edge near 310. At 94.29 s it reaches 428. The top moves with half the change in height. The controls remain on their own path behind the page.

I measured the horizontal edges in the clear lower band of the card. From frames 3649–3757 with Arc active in the menu bar, 84 frames moved the center by more than 3 pt. For each frame I estimated the scale from the width. [Using 10 pt of center travel per percent of scale](../src/shared/peekSwipe.ts) in narrow windows as well as wide ones reduced the mean absolute position error from 9.93 to 0.54 pt. This measures the relation between size and position. The physical trackpad distance and release threshold are still estimates. [The browser test](../tests/e2e/peek.spec.ts) measures the moving center in both directions and checks that the page keeps its viewport.

### 0.58.0 · Offscreen extension documents

[Chrome's offscreen API](https://developer.chrome.com/docs/extensions/reference/api/offscreen) provides a hidden document to a Manifest V3 worker. [The test](../tests/e2e/extensionOffscreen.spec.ts) loads a packaged HTML file, asks its parser to read a local title, checks the worker’s context list, then disables and re-enables the extension. Electron 45.8.2 supplies the document itself. A separate extension with only the tabs permission has no such API.

[Permission explanations](../src/shared/extensionCompatibility.ts) cover these documents, wake requests and system information. Installation, Switch, Details and updates use the same labels. Runtime requests now also use the labels and include the last site or fail closed. Previously the runtime sheet truncated the list at 1,400 characters.

### 0.59.0 · Reading List in Switch

Arc 1.178.2 includes the Chromium Reading List resources, with strings for Unread, Pages you've read, Add current tab and both status actions. I checked the [store keys](https://github.com/chromium/chromium/blob/156.0.8078.159/components/sync/model/blocking_data_type_store_impl.cc), [local record format](https://github.com/chromium/chromium/blob/156.0.8078.159/components/reading_list/core/proto/reading_list.proto) and [merge rules](https://github.com/chromium/chromium/blob/156.0.8078.159/components/reading_list/core/reading_list_entry.cc) against the Chromium source. A title edit and a change to the read state can come from different copies of the same article. Switch compares their original microsecond timestamps before converting to the millisecond dates used by the browser.

For an independent check, I created a disposable Chrome for Testing 159 Profile and used an extension with `readingList` permission to add three invented URLs, edit titles and read states and remove one entry. After quitting Chrome, the two surviving entries recovered by Switch matched Chrome's final query on all five public fields. The automated tests also cover an account tombstone next to a live local copy, independent edits in different Profiles, unread versus unseen status, a truncated record and interrupted recovery. This checks compatibility with local Chromium data. It does not establish that every Arc installation contains a reading list.

### 0.59.0 · Working with saved pages

The **Reading List** and **Add to Reading List** commands and the button on the Switch receipt are entry points in this build. I could verify the bundled labels and Chromium's panel behavior. I could not verify an Arc menu shortcut for this panel. It uses the same resizable area as extension panels and closes on a change of Profile.

I compared the empty and populated panels with a 360 × 640 Chrome for Testing window in light and dark modes. The card starts 8 px from the edge and uses a 12 px radius. Compact headings are 36 px high and rows are 48 px, with a 40 px icon area. The unread group opens initially and the read group starts collapsed. Chromium's [page handler](https://github.com/chromium/chromium/blob/156.0.8078.159/chrome/browser/ui/webui/side_panel/reading_list/reading_list_page_handler.cc) orders both groups by update time. The footer offers **Mark current tab as read** for an unread page. Adding a previously read page puts it back into Unread. Only an explicit status change updates the read date.

The panel fetches at most 80 entries per request. Its keyboard test jumps to the end of 203 items, returns to the start, then checks that the next Profile has a separate empty list. A second test goes through Switch and relaunch with different titles for the same URL in two Profiles.

### 0.59.0 · Reading List extensions

The [Chromium API](https://github.com/chromium/chromium/blob/156.0.8078.159/chrome/browser/extensions/api/reading_list/reading_list_api.cc) returns results in URL order. I recorded separate events for adding an initially read page and changing its status. A combined change to title and status also produces two updates. A title-only edit leaves the public last update time unchanged. The page and worker tests check all five public fields, fragment sensitivity, duplicate rejection and the order of the three event types. They also compare a URL under the same extension ID in two Profiles, then check revocation and package replacement. The test extension only receives access after the appropriate switches in Details have been enabled.

### 0.59.0 · Long Reading Lists

Opening the panel records the highest article ID already present in that Profile. This lets the next lookup distinguish new entries even after restarting the browser, deleting a page and adding the same URL again. SQLite indexes the read state and last update time. With 30,000 synthetic articles on the local Linux test machine, the first 80-row lookup including the seen update took 4.3 ms, down from about 504 ms when every unseen entry had to be rewritten. These timings cover database work only. A complete extension query still reads the full list and is bounded by the Profile’s article and text limits.

### 0.59.0 · Keyboard focus in the Reading List

In a disposable Chrome for Testing 159 Profile with four unread articles, I pressed Tab twice, ↓, → and Return. The next article moved up and kept focus on **Mark as read**. The [Chromium panel](https://github.com/chromium/chromium/blob/156.0.8078.159/chrome/browser/resources/side_panel/reading_list/reading_list_app.ts) remembers the item position across changes. Here the controls are recreated when the underlying list changes. The panel restores the same control at that position, falls back to the title for a shorter group and lets a deliberate focus change win while a page is loading. The test also checks that the arrows wrap past both section headings.

### 0.59.0 · Opening an article

I checked [the panel handler](https://github.com/chromium/chromium/blob/156.0.8078.159/chrome/browser/ui/webui/side_panel/reading_list/reading_list_page_handler.cc), [modifier order](https://github.com/chromium/chromium/blob/156.0.8078.159/ui/base/window_open_disposition_utils.cc) and [browser navigation](https://github.com/chromium/chromium/blob/156.0.8078.159/chrome/browser/ui/navigator/browser_navigator.cc). With the panel in a disposable Chrome for Testing 159 tab, Alt-click left the document unchanged and sent no HTTP request. Control-Alt-click, Control-click and Control-Shift-click each requested a local article once in a new tab. Chrome still reported the article as unread. The panel maps the primary modifier to Command on macOS and uses Arc's horizontal split for the split disposition. This mapping is specific to the Chromium panel. I haven't verified it against a reachable panel in Arc itself.

The article date uses the [short elapsed format](https://github.com/chromium/chromium/blob/156.0.8078.159/ui/base/l10n/time_format.cc). It starts showing minutes at 59.5 seconds, hours at 59.5 minutes and days at 23.5 hours. Long intervals keep their day count.

### 0.59.0 · First opening the address editor

In [the split address recording, item 13](https://github.com/crabrowser/cra/issues/2320) the full URL is selected, with **Reading** and **Rome** on the first row in both panes. At 1:1 scale the title gap is about 12 pt with a thin divider. The [compact editor screenshot](https://github.com/crabrowser/cra/issues/663) shows a single page title, then three recent destinations and Contact the Team. The selected globe sits directly on the highlight. A real page icon keeps its light tile.

Arc 1.178.2's SearchNullStateProvider resources name the channel, Air Traffic Control, Tips for Organizing and Help Center. The split recording shows the first three in that order. The position of Help Center in an otherwise empty bar and the exact mixture of history and recent tabs are inferred. Contact the Team opens this project's issues. The other fallback rows keep their public destinations. They make no requests when the editor opens and aren't saved as visits.

The [tests](../tests/e2e/location.spec.ts) change the selected pane and refresh only that pane while preserving a draft in its neighbor. A second check uses a local response for [a search engine address](https://github.com/crabrowser/cra/issues/2927). Removing the last character offers the original History entry. Pressing ↓, cancelling and opening the compact editor leave the request count at one.

### 0.59.0 · Keeping Zap aligned after a late frame

A page can deliver a final callback for its old position after the selection has already moved. The [stalled page test](../tests/e2e/boosts.spec.ts) changes the background, moves a link by 16 pt, and delivers a callback timestamped before the move. With the earlier check the window stayed green for the entire seven-second test. The browser now checks the frame's capture time. When only presentation time is available it allows one video interval for a queued frame. A stale callback keeps the 180 ms refresh armed. The test samples the blue background and then checks that the temporary image disappears when live updates resume.

### 0.59.0 · Editing a completed address

[Short hostnames](https://github.com/crabrowser/cra/issues/2957) and [local HTTP devices](https://github.com/crabrowser/cra/issues/2958) suggested a way to test what happens after accepting a completion. In the [local fixture](../tests/e2e/location.spec.ts), pressing → after **demoh** completed to **demohost** and appending **/jobs** produced a DuckDuckGo search. Jumping to the end of a saved printer address with native text navigation and typing **/more** changed HTTP to HTTPS. The fixture handled both schemes locally.

The editor now checks whether the shortened label still represents the visited origin. On acceptance it restores the scheme and any missing www prefix when needed, offsetting the insertion point by the same amount. This applies to inline completions and keyboard previews. Only the text visible in a completion becomes editable. A stored query or fragment stays out of an inline completion. New dotted addresses without a saved selection keep their existing HTTPS default.

### 0.59.0 · The Reading List fallback icon

When an article has no saved icon, its globe sits in the middle of a 40 pt tile. Comparing the 16 pt square with the built-in panel in Chrome for Testing 159 showed two differences. The lighter continents met at the wrong point and the opening on the right was too narrow. The revised outline uses one path with a cutout. At 1× the mean absolute RGB error dropped from 28.1 to 2.4 levels out of 255. The corresponding 2× capture averaged 1.8. The comparison used the dark panel and the same empty icon slot at both scales.

### 0.59.0 · Download arrow shape, opacity and tilt

The [hidden Sidebar recording, item 16](https://github.com/crabrowser/cra/issues/2320) has 29 distinct centers on the main path before the bounce. In the first 200 ms, the dark area grows to roughly 28 × 34 pt and reaches 93% opacity. It becomes a circle at the top. The shaft continues through vertical by a few degrees on the way down. The light rim has a thin dark outline and the shadow extends further below it. A [shorter throw with the Sidebar open](https://github.com/crabrowser/cra/issues/1747) shows the same initial stretch.

The [animation](../src/shared/downloads.ts) now scales each axis separately and turns the arrow inside that transform. Measurements compare frames at matching horizontal positions to avoid counting repeated video frames. The mean absolute height error in the first recording fell from 3.91 to 1.63 pt. The predicted inner width error fell from 2.45 to 0.53 pt. On 56 positions from the second recording, mean height error stayed at 0.23 pt and the outer width error fell from 2.24 to 0.43 pt. These are fitted estimates from compressed footage. The [browser checks](../tests/e2e/downloads.spec.ts) freeze an animation at the recorded launch point, check the transform and opacity, and sample the composited disc and white shaft above a live page.

### 0.59.0 · Recovering a language download

In [the 0.58 Mac browser run](https://github.com/AndyTechCoder/arc/actions/runs/52203948286/job/161431978834), translation needed a second attempt. A controlled interruption of one French vocabulary request reproduced the problem with a local test page. The [browser test](../tests/e2e/translation.spec.ts) now interrupts that request once and verifies that the selection translates without a second click. It passed both with the local models and with a fresh download from Mozilla's distribution service.

Each affected file gets at most two retries within the original two minutes. A stalled connection gets 20 seconds to show progress before a retry. The [downloader](../src/main/translationFile.ts) starts with an empty buffer on every attempt and checks the exact length and digest of the result. Certificate errors, redirects and invalid files stop the download. Removing downloaded languages also cancels regular transfers shared by multiple windows and waits for pending writes before deleting files.

### 0.60.0 · Keeping your place in the Library

A [Mac switch test](https://github.com/AndyTechCoder/arc/actions/runs/52203948286/job/161451458272) sometimes stopped at the first 500 downloads. With a delayed scroll notification, I saw a jump from 27,490 pt to the top as the next 160 rows arrived. Hiding number 500 discarded the loaded page from view. Leaving the moving loading label available as Chromium’s scroll anchor could also jump ahead to the end of the entire download history.

The [virtual list](../src/ui/library/ArchiveRows.tsx) now follows an entry by ID when a change above it would move a stationary viewport. It leaves an in-progress scroll alone. The [Downloads list](../src/ui/library/Library.tsx) keeps the existing SQLite cursor when a row is hidden and checks the latest crossing of the next page threshold. A [switch test](../tests/e2e/arcSwitch.spec.ts) scrolls through 1,401 downloads, hides the last recent one, checks the file that takes its place and follows each subsequent page through the final result. Searching again starts at the top.

### 0.60.0 · Filtered Downloads

The [Downloads recording, item 17](https://github.com/crabrowser/cra/issues/2320) puts the center of the first matching row 84 pt below the top of the window. Search results start immediately below the tools. Without a search, each day still has its 27 pt heading. The 720 × 480 picture occupies about 24 × 16 pt in the 24 pt slot. In frames 26–41 the pointer rests over the filename for about 500 ms before a tip with the filename appears 30 pt right and 20 pt below it. The clear control stays out of the way until a pointer or keyboard reaches it. The [download preview check](../tests/e2e/downloadPreview.spec.ts) measures the search row and tooltip, including the aspect ratio of the thumbnail on a Mac.

### 0.60.0 · Opening and closing a picture

In [item 17](https://github.com/crabrowser/cra/issues/2320), the area above the preview darkens by about 70% at rest. The panel width and shade track one another. In frame 53 the shade is 35%, half the final value. On the way back it has already dropped to about 45% in frame 110 and 5% in frame 112. Fitting the undimmed background to a critically damped step gives rates of about 38 per second on entry and 45 on return. The [motion](../src/ui/library/mediaMotion.ts) samples those responses at intervals of at most 4 ms and normalizes the endpoints. The image stays bright as the toolbar and shadow fade out. Those layer opacities are estimates.

The [preview check](../tests/e2e/downloadPreview.spec.ts) samples both the panel and shade on entry and return, checks composited pixels and reverses the opening animation with Escape. A 720 × 480 image previously started with a displayed width-to-height ratio near 0.90. The Downloads animation now keeps 1.50 on both legs. After navigating to a 320 × 480 portrait, the test checks that it shrinks to 16 × 24 pt at its own row, with focus restored there.

On Intel macOS 15 the return at 94.67 ms repeated blue pixels in short dashes across the area above the picture. The moving panel now keeps the photograph’s own blurred backing throughout the animation and samples the page behind it only at rest. In a 24 × 4 pt strip above the photo at 1×, the number of repeated blue pixels fell from 12 to zero. The same test checks the strip at 2× and keeps the 27 pt blur on the settled panel.

In [the Downloads recording, item 17](https://github.com/crabrowser/cra/issues/2320), the caret blinks again after the preview closes. Clicking a result while editing a search now returns to the same selection in the field. Opening a focused row with Return or navigating to another picture restores focus to the row instead.

### 0.60.0 · Next Image across older download pages

Previously a picture outside the loaded rows was unreachable from the preview, even when it matched the search. A [partial index](../src/main/storage.ts) now tracks completed image paths within each Profile. The [Library](../src/ui/library/useDownloadHistory.ts) checks just the metadata to enable Next Image. It requests the next picture only on navigation. File identity and type are checked again before decoding. The destination appears immediately in the list while the intervening pages load behind the preview. The selected row keeps its screen position as pages arrive. Closing restores focus after the dialog is removed, so the list receives the focus event. Tab and Shift-Tab continue from the last preview control, even when it has just become disabled.

The [regression test](../tests/e2e/downloadPreview.spec.ts) puts 1,500 documents, an image from another Profile and a picture outside the search between two matches. For the larger run use `ARC_LARGE_DOWNLOADS=1 npm run test:e2e -- downloadPreview.spec.ts -g 'image navigation crosses' --timeout=90000`. In an isolated local database with 100,000 intervening entries, the metadata lookup went from 131 pages in 550 ms to one in about 1 ms. Waiting for the intervening pages previously took 1,421 ms from the click to the title change. On three Linux desktop runs after the change the title appeared within 130–227 ms, the image was decoded by 210–307 ms and the correct file was still focused when all 100,003 matching rows had arrived. Those times include test driver overhead.

### 0.60.0 · One Archive source at a time

[Archive examples 1 and 4](https://github.com/crabrowser/cra/issues/2320) show an independent closure reason and source. Arc 1.178.2’s Library identifies one active page type, one source (all, a Space or Little Arc), and a single optional Profile in Downloads. The two pages share their filter header. Clicking a selected choice again clears just that part. The [desktop check](../tests/e2e/archiveActions.spec.ts) switches between Little Arc and a Space, preserves Manually Closed and the search text, and then changes the Downloads Profile.

The ungrouped search results begin at y = 56, following the Downloads example in item 17. The same layout in Archived Tabs is inferred from the shared list and search states. An empty result quotes the original search term, including capitalization.

### 0.60.0 · Archived page icons

On the first and third rows of [item 3](https://github.com/crabrowser/cra/issues/2320), a site without an icon has a 24 pt rounded tile. Its center is 4.8–5.3% of the way from the neighboring dark background to white. A History icon occupies the middle 16 pt of the slot, and item 1 shows Settings.

The [internal page map](../src/ui/common/webUIIcon.ts) uses the matching open-source [Chromium 156 artwork](https://github.com/chromium/chromium/blob/156.0.8078.159/components/resources/components_scaled_resources.grd) in both densities. The shared icon component retains assigned tab icons and saved favicons. The [desktop test](../tests/e2e/archiveActions.spec.ts) waits for the opening slide, checks the tile and History bounds, then decodes all six page icons and inspects the selected density. The authors and license appear in the application’s acknowledgements.

### 0.60.0 · Recent Library dates

[The filtered Archive in item 1](https://github.com/crabrowser/cra/issues/2320) shows “Yesterday” followed by “1 day ago”. The [calendar](../src/ui/library/libraryDays.ts) keeps local calendar days together. Today and Yesterday follow local midnight. For earlier evenings it uses whole days since the newest entry in that group. The seven-day cutoff is an estimate. Older entries keep their calendar dates, including the year where it differs.

The [overnight test](../tests/e2e/archiveActions.spec.ts) advances past an age boundary and then midnight with the same button focused. [Calendar tests](../tests/unit/libraryDays.test.ts) cover both clock changes in Los Angeles. The list skips repeated dates while indexing adjacent rows, schedules the next update and formats older dates only for mounted headings.

### 0.60.0 · Bookmarks tabs in Switch

A bookmark folder number can identify two different folders in two Arc Profiles. The guided switch [stages the tab](../src/main/arcSwitch/bookmarkPages.ts) at the root of the local bookmark manager. During import [the database](../src/main/bookmarks.ts) supplies the actual new folder number for the matching Profile. The current address and pinned address move together. Missing, ambiguous and unselected folders keep the manager landing page.

The [two-Profile check](../tests/unit/arcSwitch.test.ts) covers a split, two pins, three archived tabs, an ID collision and a duplicate. It also checks the unchanged source files. The [desktop test](../tests/e2e/arcSwitch.spec.ts) switches without pinning a duplicate bookmark tree, restarts the browser and selects an original manager pin. The imported “Next trip” folder opens with “Hotels” inside.

### 0.60.0 · Browser pages in the sidebar and Archive

[The first Archive example](https://github.com/crabrowser/cra/issues/2320) shows a saved site details page. [Switch](../src/shared/arcLocalPage.ts) recognizes the local page in both Arc and Chromium notation. A site detail destination must identify one web origin. The [desktop check](../tests/e2e/arcSwitch.spec.ts) switches, restarts and opens the original site’s settings, including a nonstandard port. No web view is created for the site.

History, Bookmarks and Settings searches keep their destination and discard the private search, including generated labels. Password Manager opens its local settings page. This only copies the tab. Version, Arc URLs, Credits and Acknowledgements are supported too. The [switch tests](../tests/unit/arcSwitch.test.ts) check pins, a split and the Archive. They reject commands, extension permission links, malformed searches and site arguments with extra paths or options.

### 0.60.0 · Archive type and search focus

For the [1× Archive example, item 3](https://github.com/crabrowser/cra/issues/2320), the [calibration captures](../tests/e2e/libraryLabels.ts) compare 26 weights and seven letter spacings. The Mac system typeface gains a synthetic bold stroke just past 500. Use separate weights for titles and addresses. Search and Filter have different background strengths.

In the same 1024 × 640 Mac fixture [before](https://github.com/AndyTechCoder/arc/actions/runs/52221344488) and [after](https://github.com/AndyTechCoder/arc/actions/runs/52223933548), summing each label’s contrast against the local background gives these approximate differences from the reference. The caret is outside the measurement. The recording’s resampling, compression and theme limit precision.

| Label           | Before | After |
| --------------- | -----: | ----: |
| Search Archive… |   −40% | +0.8% |
| Filter          |   +10% | −1.7% |
| Today           |    −5% | +0.1% |
| Rome            |   +46% | −0.9% |
| History         |   +52% | −1.2% |
| `arc://history` |   −31% | −2.4% |

The Downloads recording shows a colored caret. The search field follows the Mac accent. Clearing text by click or Return leaves focus in the editor so the next keystroke starts the new query.

### 0.61.0 · Media Session changes and idle players

A site can [declare playback](https://developer.mozilla.org/en-US/docs/Web/API/MediaSession/playbackState) long after it registers Play and Pause. No media element is required. The [test page](../tests/e2e/media.spec.ts) switches into the background before it starts a session. Its card now appears on playback, sends both actions to the site and disappears when the session becomes inactive.

To check the [background polling concern](https://github.com/crabrowser/cra/issues/2962) here, I measured function calls on an isolated local page in Electron under Linux. With a paused audio card behind a hidden sidebar, a 5.6 s sample in Chromium’s precise coverage profiler showed six runs of the status function. All six enumerated the document tree and searched for audio and video. The same sample recorded zero runs after switching to events. Energy use was not measured.

[The removal observer](../src/preload/mediaAttachment.ts) follows the player’s ancestors through same-origin frames. The test pauses a track, moves it into a new container, checks volume and removes the frame. Active calls and screen sharing keep a 450 ms fallback because a live track can change without an event.

### 0.61.0 · Audio without a visible player

A site can use [new Audio()](https://developer.mozilla.org/en-US/docs/Web/API/HTMLAudioElement/Audio) to play a track without adding a player to its page. The document never receives that player’s events. [The preload](../src/preload/mediaSession.ts) passes the native element to the isolated listener during Play using [Electron’s context bridge](https://www.electronjs.org/docs/latest/api/context-bridge#parameter--error--return-type-support). The site still receives its original playback promise.

[The desktop tests](../tests/e2e/media.spec.ts) play a local 60-second recording, pause it from the sidebar, loop a one-second notification and adjust the volume of the original track. A burst of 35 empty audio elements then checks that the original song stays in control. [Selection](../src/shared/nowPlaying.ts) waits for metadata and prefers a long track or live stream over a short effect. A site with an explicit Media Session can still control a short track on its own. Another test starts the recording inside a same-origin frame and closes the frame while paused. The listener tracks at most 32 off-page players with weak references. A cross-origin frame, a Web Audio graph or a player that never calls Play can still need a site-provided Media Session.

### 0.61.0 · Media Session controls without a volume slider

A page can offer Play and Pause through a Media Session without exposing an audio or video element. Electron can [mute that tab](https://www.electronjs.org/docs/latest/api/web-contents#contentssetaudiomutedmuted) but offers no continuous volume API for it. In this case the speaker toggles **Mute Tab** and **Unmute Tab**. The test checks the actual WebContents mute flag in both directions. If the site removes its only Pause handler during playback, that control becomes unavailable.

### 0.61.0 · Returning to an already translated page

I checked [the request to switch back from a context menu](https://github.com/crabrowser/cra/issues/2895) against [Arc’s translation controls](https://github.com/crabrowser/cra/blob/main/docs/arc-reverse-engineering.md#page-translation-arc-117x-10-nov-2026-github-310-strings--offline-arc-dark-mode-1x-ax), Chromium 156’s [Translate menu item](https://github.com/chromium/chromium/blob/156.0.8078.159/chrome/browser/renderer_context_menu/render_view_context_menu.cc#L5640) and its [handling of a completed translation](https://github.com/chromium/chromium/blob/156.0.8078.159/components/translate/core/browser/translate_manager.cc#L321). The menu keeps the name of the target language. Choosing the same language again opens the translated state with **Use Original**. This follows Chromium for the repeat action. The Arc captures show the popover and the menu separately.

The [local French page test](../tests/e2e/translation.spec.ts) changes a paragraph and inserts another after translation. It opens the completed translation from the context menu and goes back to French, keeping the site’s change. A second request while a job is still running leaves it alone.

### 0.61.0 · Translation after a page replaces a section

The [local document test](../tests/e2e/translation.spec.ts) swaps in a new body without navigating. The original implementation kept watching the old one. [Translation](../src/preload/translation.ts) now observes the document and collects eligible text from the current body. Revealing a hidden paragraph or enabling translation on a heading makes it eligible.

Use Original also accounts for sections that a site collapses or removes for reuse. Detached sections recover their original text when removed. The browser only restores a translation if that text is unchanged. The test checks a page edit, a hidden paragraph, a new heading and a saved copy of the old body.

### 0.61.0 · Switching the Space icon grid

In [the Arc recording from item 20](https://github.com/crabrowser/cra/issues/2320), Emoji and Icon slide under a stationary header. The search field and category controls move with the emoji. Comparing the interior of each frame with the resting grids gives 65, 130, 211 and 252 pixels of leftward travel in frames 32, 33, 34 and 36. At the same four instants the icons have 204, 143, 67 and 29 pixels still to travel. The popover is about 291 pixels wide in this recording.

[The slide](../src/ui/spaces/iconMotion.ts) fits two distances to that sequence at 272 points wide. The emoji move 264 points and the icons move 248. The intermediate curve and the behavior when switching back in midair are approximations. [The picker test](../tests/e2e/icons.spec.ts) freezes both pages after two frames at 30 fps, reverses direction, checks that the search comes back with focus and checks that Reduce Motion skips the animation. The outgoing page is inert and leaves the accessibility tree immediately.

### 0.61.0 · Drawing the 56 Space symbols

[Items 20 and 21](https://github.com/crabrowser/cra/issues/2320) show the two grids, category controls and six skin tones. I measured the center and the total contrast above the local background of each symbol. Across 56 cells, Arc averages about 88 square points of white. The previous 18-point marks averaged 134 on Mac. Keeping the 31-point pitch and fitting a 14.3-point silhouette puts the first row at 63 points from the top. The darker category strip starts 227 points down. Its eight controls use the smile, sun, cup, medal, truck, gift, heart and flag.

The saved `bag`, `musicalNote` and `code` names correspond to a basket, paired notes and plain angle brackets in these images. Ionicons outline paths normally get their stroke and fill from a web component stylesheet. The [mask renderer](../src/ui/common/SymbolMark.tsx) supplies both for Cloud Outline so the two clouds remain distinct. The [browser checks](../tests/e2e/icons.spec.ts) rasterize the marks, measure the first and last cells and check the endpoints and spacing of the tone strip.

### 0.61.0 · The edge of the Space icon popover

The Space picker and tone strip in [item 21](https://github.com/crabrowser/cra/issues/2320) have a continuous outline around the pointer. [The same shape used for Site Settings](../src/ui/common/PopoverSurface.tsx) now draws and clips the backdrop under both. The pointer can face either way. The curve gets narrower next to the window edge so its tip can stay on the button. The dashed plus on Create a Space is a rounded square, 18 points across at y 239.5 in the 820-point window.

The picker stays within the browser window. The Arc recording can extend beyond it. Its appearance also depends on the system accent and what is behind the panel.

### 0.61.0 · Sorting Today tabs from different projects

[A report of mixed-up Tidy groups](https://github.com/crabrowser/cra/issues/2974) prompted a test with three interleaved pairs of project tabs. The local fallback originally made one heading named **Project**. It now discounts generic words and keeps distinctive phrases together across sites. A model number can distinguish similar product names.

The [grouping logic](../src/shared/todayGroups.ts) also checks for distinct project names repeated in titles, including repository names in GitHub issue titles. When it sees at least two such projects it checks whether the proposed groups split them or mix them together. It keeps consistent labels and uses the visible project name for conflicts. The [unit cases](../tests/unit/todayGroups.test.ts) exercise both local results and simulated device responses. [The browser test](../tests/e2e/todayGroups.spec.ts) checks that Undo restores all six positions and the live page. These are local heuristics. The original service is unavailable and results can differ.

### 0.61.0 · Escape on the same frame as an image jump

A [Mac run](https://github.com/AndyTechCoder/arc/actions/runs/52225705780/job/161501706666) lost focus once on the way back from Preview Image. The [regression test](../tests/e2e/downloadPreview.spec.ts) sends an arrow and Escape from the active control in a single frame, before Chromium delivers the scroll event. The previous build lost focus in three consecutive runs. [The list](../src/ui/library/ArchiveRows.tsx) now keeps the destination button mounted for the closing commit. All three reruns returned focus to the correct visible image, as did a separate test with 100,000 intervening documents.

### 0.61.0 · Saving the PDF in the tab

With inline viewing on, ⇧⌘S used to propose `Rome Guide.pdf.html` for the response to a form. The command now asks [Chromium’s PDF viewer](https://github.com/chromium/chromium/blob/156.0.8078.159/chrome/browser/resources/pdf/pdf_viewer.ts) for its proposed name and [PDFium’s save blocks](https://github.com/chromium/chromium/blob/156.0.8078.159/pdf/pdf_view_web_plugin.cc). The [adapter](../src/main/savePDF.ts) verifies the document type, viewer frame, parent and URL. It passes no output path to the page. A form field can still have the insertion point when saving. PDFium commits that field as it starts a block request, so the browser waits for the edit notification before choosing the original or edited data.

[Document tests](../tests/e2e/pdfDocuments.spec.ts) save a response to one POST, compare a PDF spanning the 16 MB block boundary byte for byte, cancel, navigate away with a destination chosen and fill a real PDF field from the keyboard. Both the HTTP and local file cases check the resulting field value. The local case replaces the source on disk and verifies the grant no longer works. A [page with an embedded viewer](../tests/e2e/savePage.spec.ts) still gets the webpage formats, even with a .pdf address. These checks exercise the bundled viewer. Recheck the controller methods and save modes when upgrading Electron.

### 0.61.0 · Hovering over the address controls

The [120 Hz hover observations](https://github.com/crabrowser/cra/blob/main/docs/arc-reverse-engineering.md#sidebar-hover-fades-arc-11770-15-dec-2026) put Copy URL and Site Control Center on the address field’s ease-out curve. The browser was using the slower start of Back and Reload for the two highlights. Pausing the live transition 45 ms into the 150 ms fade gave 21% of full coverage on entry. With the [change to the button fill](../src/ui/sidebar/sidebar.css), entry and exit both came within five percentage points of the expected 45%. The [press test](../tests/e2e/copy.spec.ts) also checks the duration and curve in both directions.

### 0.62.0 · Balancing Split View

At 30 frames per second in [Arc recording 14](https://github.com/crabrowser/cra/issues/2320), the divider moves 26, 44, 60, 73, 81.5 and 84 pixels from its starting point. The [divider](../src/ui/browser/SplitDivider.tsx) interpolates the actual widths or heights over 200 ms. Each document can reflow during the move. Balance commits one undoable change. Grabbing the moving divider starts a new resize where it was drawn. Reduce Motion applies the new layout immediately.

The [split tests](../tests/e2e/splitLayout.spec.ts) sample the first five moving frames within one point at the same travel distance. They check the live viewports and the outside edge, interrupt the motion with a drag and repeat the balance vertically. At 2×, a 493 pt pair divides into two 246.5 pt panes. At 1× it divides into 247 and 246.

### 0.62.0 · Carrying a tab between Spaces

The [Space icon hold in recording 24](https://github.com/crabrowser/cra/issues/2320) also shows the list traveling behind the lifted tab. The Studio heading has roughly 121, 58, 14 and 6 pixels left to travel in successive parts of a 244 pixel slide. The arrival and departure now use the same [settling response](../src/shared/paging.ts) as a Space swipe released from rest. The previous list is inert. Shared Favorites and the lifted row stay in place. The [test](../tests/e2e/edgeDrag.spec.ts) checks the hold, movement, pointer offset, drop and cancellation with a live draft.

### 0.62.0 · Mac window material and sidebar motion

[Arc window observations](https://github.com/crabrowser/cra/blob/main/docs/arc-reverse-engineering.md#solid-themes-list-scroller-now-playing-many-spaces-arc-1171-31-oct-2026-offline-arc-issues-28-3033) distinguish the active translucent window from a flat inactive surface. A [WindowServer report](https://github.com/crabrowser/cra/issues/2955) prompted us to check what remains behind an opaque fill. The Mac app now removes the native effect after the opaque frame has painted. Either translucent Space keeps it present during an interactive swipe. A [native window test](../tests/e2e/backdrop.spec.ts) counts the AppKit views, samples the live page and checks focus and pointer input through changes of window and transparency. This measures the view hierarchy and display behavior. Power use has not been measured.

When the sidebar is hidden, the [left edge extends beyond the window](https://github.com/crabrowser/cra/blob/main/docs/arc-reverse-engineering.md#the-hidden-sidebar-from-past-the-windows-edge-arc-11722-11-nov-2026-github-350-live-arc-real-pointer-at-120-fps). The [AppKit adapter](../src/mac/edge.m) wakes on mouse movement in place of a 24 ms interval. While the browser window has focus, outside mouse movement also prompts a check of the pointer relative to that window. The adapter ignores the outside event contents and collapses positions beyond the useful area to a single exit. The [Mac test](../tests/e2e/edgeMotion.spec.ts) exercises overshoot, the return path and a stationary pointer. A timer remains available if the native monitors cannot start.

### 0.62.0 · Opening and closing pages

A main document commit now has one shared subscription per page. Installed extension changes use one pair of listeners per Profile. The [event tests](../tests/unit/browserEvents.test.ts) exercise independent consumers and cleanup. The browser checks repeated navigation, page closure and extension reloads with multiple tabs. The normal listener warning threshold remains in place.

### 0.62.0 · Older Today lists, sound and icons

Arc introduced separate unpinned tabs per window in May 2023 and returned to a shared list in August. See the [Mac release notes](https://resources.arc.net/hc/en-us/articles/20498377604887). The [sidebar importer](../src/shared/transfer.ts) now considers the older desktop containers when a shared list is absent. It keeps the order within each list and filters conflicting window bindings. A [two-window test](../tests/e2e/arcSwitch.spec.ts) reopens different documents from the same Space with history turned off.

In Arc 1.178.2 the saved tab model uses `mute` and `allowAudio`, and older records can contain `pageInfoWhenSaved`. The [reader](../src/shared/arcFormat.ts) recognizes those forms for sidebar tabs, split panes, archived pages and Little Arc. With Website icons selected, [tab artwork](../src/main/arcSwitch/itemIcons.ts) can also come from `savedFaviconPNGData`. The reader verifies bounded static PNGs, strips metadata and falls back to local icon caches. The switch tests use synthetic files and check the result after a restart.

### 0.62.0 · Late events on Mac

An [opacity trace from the Mac test runner](https://github.com/AndyTechCoder/arc/actions/runs/52238416808/job/161542059032) caught the video at 8.7% opacity partway through its move to the corner. The [native player](../src/mac/picture.m) allowed Chromium to restart a fade after one second. It now waits for the video to appear and keeps it opaque for the rest of the presentation. Closing or replacing that player ends observation. The [video test](../tests/e2e/media.spec.ts) writes zero and then a fractional value after 1.1 seconds to check both states.

A second race involved a stationary pointer. While the last native position is outside the window, a renderer hover left over from an earlier layout can no longer rearm the hidden sidebar. Compare the [two reproductions](https://github.com/AndyTechCoder/arc/actions/runs/52248721652) with [three repetitions after the fixes](https://github.com/AndyTechCoder/arc/actions/runs/52249299370).

### 0.62.0 · Search in built-in pages

ArcCore 1.178.2 packages the same toolbar search timing in Bookmarks, Extensions, History and Settings (resources 15863, 17741, 18091 and 20516). Compare Chromium's [field timing and whitespace rules](https://chromium.googlesource.com/chromium/src/+/156.0.8078.159/ui/webui/resources/cr_elements/cr_search_field/cr_search_field_mixin.ts) and [toolbar focus behavior](https://chromium.googlesource.com/chromium/src/+/156.0.8078.159/ui/webui/resources/cr_elements/cr_toolbar/cr_toolbar_search_field.ts). The pause is 500, 400, 300 or 200 ms at one, two, three or four or more UTF-16 code units. Return submits immediately outside text composition. Clearing the field cancels the pending search.

[Clock and input tests](../tests/e2e/webToolbar.spec.ts) check the last millisecond before each boundary, repeated spaces, marked Japanese text, candidate keys, compact focus and a Back command during the wait. The [navigation tests](../tests/e2e/historyPage.spec.ts) follow a completed search through Back and Forward.

### 0.62.0 · Little Arc and History

[History in Little Arc, example 9](https://github.com/crabrowser/cra/issues/2320) shows the search card at frame 27 and a full-size panel at frame 28 of a 30 fps recording. The same top-right corner stays in place. The [window code](../src/main/littleWindow.ts) now requests that size directly for built-in pages. The [test](../tests/e2e/littleSearch.spec.ts) checks the frame, the lowercase `history` host, copying with and without a search and Back. The [earlier run](https://github.com/AndyTechCoder/arc/actions/runs/52251949351) also reported only the endpoints in Electron resize events. Those events cannot reveal every compositor frame.

The [original strip crops](https://github.com/crabrowser/cra/blob/main/docs/screenshots/little-window-vs-arc.png) and frame 48 of the History recording give a smaller radius than the early visual estimate. Fitting the brightness at the four corners gave 4.84–5.04 pt for the address in the strip crops and about 4.5 pt for the destination fill. The [toolbar](../src/ui/browser/little.css) uses 5 and 4.5 pt respectively, with a separate hairline around the destination. Sampling the result at 1× and 2× gave 5.0–5.3 and 4.6–4.8 pt. The recording also agrees more closely with [the darker strip measurements](https://github.com/crabrowser/cra/issues/329) than the lighter dark-mode gradient recorded in 1.174.3. The light appearance keeps its own colors.

[Repeated openings at 60 fps](https://github.com/crabrowser/cra/blob/main/docs/arc-reverse-engineering.md#little-arc-24-oct-night--cras-little-windows) give widths of 24, 46, 65, 89, 94, 98, 99 and 100 percent. A [critically damped spring](../src/mac/little.m) with a 20% initial width and a rate of 45.25 per second fits these observations to within one percentage point if the first visible frame lands 8.3 ms after the start and one sample is missing between 65 and 89. Those timings are estimates. The [native test](../tests/e2e/littleEntrance.spec.ts) reads the actual layer transform samples, panel alpha and final viewport at normal speed and with each motion setting disabled. Chromium reads the [Mac Reduce Motion preference](https://chromium.googlesource.com/chromium/src/+/156.0.8078.159/ui/gfx/animation/animation_mac.mm) for Electron’s animation settings.

### 0.62.0 · Links from pinned pages

[Arc’s pinned link observations](https://github.com/crabrowser/cra/blob/main/docs/arc-reverse-engineering.md#peek-and-the-copy-toasts-share-button-arc-1171-3-nov-2026-offline-arc) distinguish an ordinary link to a different host from a same-host navigation. Turning off automatic Peek sends that different host to a Today tab. The [click handler](../src/preload/guest.ts) waits for the destination chosen by the page. A form submission, a cancelled click and a later navigation stay under the page’s control. [The browser test](../tests/e2e/peek.spec.ts) changes the preference on a running pinned page and checks the original draft, a changed destination, the referrer and the independent Shift-click preference.

### 0.63.0 · Switching tabs after a large import

Clicking a row in Arc activates the tab at mouse-down. A keyboard selection can arrive through a different handler. In a large Space, both used to copy the entire item table twice to change one visit time, once in the window and again in the main process.

For Spaces with at least 512 top-level entries, the [visit times](../src/shared/tabTimes.ts) of already open tabs travel in the same revision as the selection. A bounded table holds at most 128 times. The next distinct visit folds the batch into the original tab records. Opening a sleeping page, clearing an unread dot and changing the selected split pane still update the tab directly.

Recent Tabs, folder previews, Memory Saver, automatic archiving and the tab selected after closing a page all read the newest time. [Incremental saves](../src/main/sidebarChunks.ts), quit, backups and the switch from Arc write ordinary `lastActive` values. [Revision and recovery tests](../tests/unit/tabTimes.test.ts) exercise conflicting windows, malformed changes, an interrupted save, an overflowing batch and a deletion through sync. [The desktop test](../tests/e2e/largeSidebar.spec.ts) switches between two windows, closes the second, checks the file and reopens it.

[Sidebar order](../src/shared/sidebarOrder.ts) stays reusable only when the committed changes preserve the folder tree, Profile associations, group headings and pane identities. Each window can resume its own partially prepared search when the selection changes. Titles, addresses and renamed tabs use the latest revision. Moving a row or changing its Profile starts a new index.

For common prefixes a tab’s saved name and live title can be the same. Their [ranking](../src/shared/ranking.ts) reuses the comparison. A small mask checks for required letters or digits before trying all the fields. Punctuation, spacing and non-Latin characters still go through the ordinary matcher. History results can arrive after the initial selection. The Command Bar keeps the leading tabs and matching URLs for that query and revision, including duplicate URLs below the visible cutoff. A different saved pick, active tab, pane limit, recent order, switch weight or title-grouped visit can require ranking again. The cache belongs to the open bar.

The [Mac comparison](https://github.com/AndyTechCoder/arc/actions/runs/52260505204) used one Intel macOS 15 runner for both builds. It ran the [same test](../tests/e2e/largeSidebar.spec.ts) three times per build on a synthetic 30,000-tab workspace. Each number below is the median of six warm selections after three initial clicks. The first interval runs from pointer-down capture through mouse-down. The second includes the wait for two animation frames.

| Build                                                                                                         | Handler in ms  | Through two frames in ms |
| ------------------------------------------------------------------------------------------------------------- | -------------- | ------------------------ |
| [0.62.0](https://github.com/AndyTechCoder/arc/commit/d3f502b5696310dee83e3a9a9815237c24794dad)                | 97.5, 89, 67.5 | 147, 130.5, 100          |
| [Visit tracking change](https://github.com/AndyTechCoder/arc/commit/eee2db892cc5ec0422bb2f35ecbb769ed6f00d93) | 28.5, 24.5, 22 | 75, 58, 61.5             |

The comparison measures local interaction with already-open pages. The reference build ran first. Runner load and warm caches can affect the timings. All three two-window and relaunch checks preserved the selected tabs and recorded visit.

### 0.63.0 · Split Views in extensions

An extension sees one live tab per pane. The panes share a numeric `splitViewId` for the lifetime of the split in that window. An independent page reports `chrome.tabs.SPLIT_VIEW_ID_NONE` (−1). The browser refreshes the group before delivering `tabs.onUpdated` and filters `tabs.query` within the caller's Profile. A tab's `lastAccessed` time changes when it becomes active in its window. Reading it or muting a background page leaves it alone.

The [Chromium 156 tab schema](https://github.com/chromium/chromium/blob/156.0.8078.159/chrome/common/extensions/api/tabs.json), [pairing rules](https://github.com/chromium/chromium/blob/156.0.8078.159/chrome/browser/extensions/api/tabs/tabs_api.cc) and [new tab placement](https://github.com/chromium/chromium/blob/156.0.8078.159/chrome/browser/extensions/open_tab_helper.cc) describe these extension operations. These methods target the engine in this build. Support in Arc’s extension host is unconfirmed.

- `chrome.tabs.createSplit([a, b])` takes two adjacent, independent tabs and preserves sidebar order regardless of argument order.
- `chrome.tabs.create({splitWithTabId: a})` places the new pane after its partner. Passing the partner's index puts it before. Both sides share a pin state. An explicit conflict rejects the request before creating a page.
- `chrome.tabs.unsplit(id)` separates all the live panes and retires the ID. A later split in the same row gets a different ID.

[Sidebar checks](../src/shared/extensionSplits.ts) prevent crossing a sleeping tab, folder, Space or group. Favorites and managed rows are excluded. Both sides must be live, and the edit must fit the row without displacing a custom label or icon. The renderer rechecks each participant and its position before editing. [Worker and extension page tests](../tests/e2e/extensionSplits.spec.ts) exercise selection, form state, invalid requests, callbacks, promises and competing edits.

### 0.63.0 · Website appearance and sidebar ink

[Arc's swatch observations](https://github.com/crabrowser/cra/issues/2363) distinguish the app-wide Appearance menu from the chosen Space color. A [comparison report](https://github.com/crabrowser/cra/issues/2979) describes the effect on websites. The [live page test](../tests/e2e/themeTexture.spec.ts) listens for changes to `prefers-color-scheme` through a pastel swatch in Dark and a dark swatch in Light. Only changing Appearance should signal the page. Automatic returns to the system preference.

### 0.63.0 · Boost button lettering and color

[Recordings 26, 27 and 29](https://github.com/crabrowser/cra/issues/2320) show the old and new captions together partway through a Size or Case change. Projecting each frame's side fill onto the line between the settled colors for nine transitions gave about 202 ms for an ease-out fit. The editor uses 200 ms. Each face includes its lettering and fill so the dissolve stays bright. A rapid click can change the destination while it runs. The current value is readable immediately, including with Reduce Motion.

A vertical fit along both sides of the 150% button under the pointer estimates RGB (198, 32, 38) at the top and (192, 11, 16) at the bottom. The [desktop test](../tests/e2e/boostTint.spec.ts) samples the painted surface, checks both layers at 100 ms and exercises a new click during the fade. Idle 150% is extrapolated from the other idle and hovered states. Compression limits precision. On the white type card the second tile reads about 242 on hover and 216 when selected, corresponding to 5% and 15% black.

### 0.64.0 · Extension command scope

Arc for Mac 1.178.2 includes “Scope of $1 for $2”, “Global” and “Type a shortcut” in its English Chromium resources (6853–6855). The corresponding [shortcut editor](https://github.com/chromium/chromium/blob/156.0.8078.159/chrome/browser/resources/extensions/keyboard_shortcuts.ts) limits scope changes to active named commands. Chromium's [global command registry](https://github.com/chromium/chromium/blob/156.0.8078.159/chrome/browser/extensions/extension_commands_global_registry.cc) dispatches without an active tab. Arc Rebuilt additionally requires confirmation on this computer for each Profile, extension, command and key.

The [extension manager tests](../tests/e2e/extensionManager.spec.ts) exercise cancellation, conflicts, attempts to approve stale shortcuts and a foreground menu key equivalent. Both an extension page and a Manifest V3 worker check the command. The worker also asks for the active tab and checks that the key gave it no URL access. An isolated Linux display checks a real OS registration, delivery after restart with every window hidden, release on disable or removal and fresh approval after reinstallation.

### 0.64.0 · Keyboard shortcuts in Switch from Arc

The [key binding observations](https://github.com/crabrowser/cra/blob/main/docs/arc-reverse-engineering.md#key-bindings-storablekeybindingsjson--strings) describe action identifiers, key equivalents, Mac modifier flags and the numbered sidebar actions. In 1.178.2 the Swift model for `StorableKeyBindings.userOverrides` is an array of `KeyBinding`. Each binding carries an action, default attributes, state, source and priority. Both the valid and conflict cases can contain key data. Only the valid case denotes an assignment. The priority cases correspond to Prefer Websites, Use Both and Prefer Arc.

The [reader tests](../tests/unit/arcSwitch.test.ts) exercise synthetic records based on those types and the older keyed format. They include conflicting aliases and assignments, a two-way swap, reserved Quit and a removed key. The [desktop test](../tests/e2e/arcSwitch.spec.ts) reviews the assignments before selection, switches from a synthetic folder and toggles the sidebar with the imported shortcut after relaunch. It also checks the source file byte for byte.

### 0.64.0 · First frame with Reduce Motion

The [Intel Mac test](https://github.com/AndyTechCoder/arc/actions/runs/52271878038/job/161650628951) measured the opening tone picker twice at 172.48 × 32.56 points. The resting size is 196 × 37. A mutation observer in the [picker test](../tests/e2e/icons.spec.ts) confirmed the same scale of 0.88 and opacity of zero at insertion on Linux. A one-millisecond animation still starts at the initial keyframe. The reduced-motion rules now use zero duration and zero delay, keeping CSS completion events. With motion enabled the picker still springs in over 145 ms.

### 0.64.0 · Undo on AZERTY

On a French keyboard, the Z key produces the letter Z with physical code `KeyW`. The [disposable X11 test](../tests/e2e/keyboardLayout.spec.ts) reproduced a close instead of Undo in a focused textarea. It now checks typing, Undo, Close Tab and recording and using a shortcut with A in the US Q position. The [shortcut resolver](../src/shared/shortcutCode.ts) uses the Latin letter the layout produces and preserves the physical code for non-Latin input and Option symbols. Keyboard probes still pair the original physical events in the guest. The resolver does not request the keyboard layout or retain typed text.

### 0.65.0 · Deleting a Space in two windows

[The Mac behavior report](https://github.com/crabrowser/cra/issues/1943) describes choosing the Space on the left after deletion. If it was the first Space, choose the next one on the right. Every affected window uses its previous order to find the closest surviving neighbor. With a single tab selected in two windows, the active window gets the live page. With different selections, each window keeps its own page and edits.

The [Intel Mac run](https://github.com/AndyTechCoder/arc/actions/runs/52286879919/job/161700448434) checked both cases and Undo, including typed values after focus returns. It also checked a regular tab, a visible Peek and a parked Peek in the other window. Previously the latter two could close without a leave prompt. The owning window now reports temporary page and tab IDs so a destructive action can check both. If a new tab arrives during confirmation, the Space stays intact and the sheet asks for another review.

### 0.65.0 · Local Peeks and Sidebar Sync

A remote edit can remove the tab behind a local Peek. [Sync review](../src/ui/settings/SidebarSync.tsx) shows how many Peeks would close. Their IDs stay local and their contents never enter the shared sidebar. The [two-browser test](../tests/e2e/sync.spec.ts) cancels from the preview, checks the unsent form, and applies the edit a second time. Replacing a preview during review also invalidates the approval.

### 0.65.0 · New Tab and extension preferences

[New Tab after a multiple selection](https://github.com/crabrowser/cra/issues/1931) and [clicking a blank page](https://github.com/crabrowser/cra/issues/2278) have dedicated tests. Escape restores the prior selection. Choosing a destination highlights the new page alone. A blank page takes one click to dismiss the Command Bar and a double-click to reopen it.

[The extension preference report](https://github.com/crabrowser/cra/issues/2402) prompted a [storage check](../tests/e2e/extensionLifecycle.spec.ts) using synthetic preferences in four places. Local and sync extension storage, localStorage and IndexedDB retain the choices through restart and through relaunch while disabled. This covers an installed extension’s own settings. The Arc importer continues to require a fresh package and does not copy an extension’s private data.

### 0.65.0 · Peek edges and the return to a live page

The [light and dark corners](https://github.com/crabrowser/cra/issues/2005) and the [Retina right edge](https://github.com/crabrowser/cra/issues/2373) show a short shadow. Fitting the intensity loss against the neighboring background gives a Gaussian width (σ) of 3.9 to 4.2 pt, about 30% opacity and a 1 pt downward offset. The card and the separate shadow that follows the moving clip now share an 8 pt CSS blur. The [window test](../tests/e2e/peek.spec.ts) samples six distances from the left edge. At 16 pt the old shadow still darkened the page by about 6%.

The spring owns the clipping path even when its size differs from the final viewport by less than a point. A colored test page checks the visible strip, the area above and below it, then native input after opening. The link photograph stays invisible when its own fade finishes before the card removes it. On return, a resting native page can prepaint its replacement before the 260 ms spring begins. A 100 ms ceiling keeps a stalled compositor from holding up dismissal. Reversing a moving Peek keeps its current aperture.

### 0.65.0 · Translation after the article loads

A [report about German pages](https://github.com/crabrowser/cra/issues/2991) prompted two reproductions on local fixtures. A German article revealed after the first page event had no translation prompt. A French heading added to a page that switched its language to French missed the automatic rule. The page now reports late declarations under the same document key. When the initial language is unknown it samples changing page text at most eight times, with a 30 second limit on the observer. Starting translation ends detection for that document so a subsequent update cannot cancel the job or override **Use Original**.

The [document tests](../tests/e2e/translation.spec.ts) use local language packs with external model requests blocked. In the German case the translated heading and article return to their original text. The field value, code sample and page edit remain intact.

### 0.65.0 · Embedded articles

A French heading in the main document translated while the same sentence inside an embedded article stayed French. The [translation observer](../src/preload/translationDocuments.ts) now follows the bounded same-origin document tree and checks the enclosing frame, language and opt-outs. A new frame, an existing frame that navigates and a hidden article becoming visible can join the active translation. Results apply only to the same text in the same document. **Use Original** leaves edits intact.

An empty first batch can mean the page is still loading. The browser allows up to 2.5 seconds for eligible text before reporting an empty document. Cancel and navigation end the wait. The [tests](../tests/e2e/translation.spec.ts) cover these cases with a real local pack, including a sandboxed document that reports its own unchanged heading.

### 0.65.0 · Translation at the reading position

The [long article fixture](../tests/e2e/translation.spec.ts) scrolls to paragraph 91 of 110 before the user chooses Translate. The paragraph previously changed after all 90 preceding items. In three passes with an offline French pack, the first ten updates began with paragraphs 88–94, including the one being read. The median time to paragraph 91 changed from 10.3 s to 2.3 s on the Linux test host. This includes the click, worker startup and first results. The test checks order and restoration instead of imposing a speed threshold on other machines.

Model verification can overlap worker startup. After a page finishes its queue, a second page at the same origin in the same regular Profile can borrow its idle worker for the same language pair. Only one document uses it at a time. The worker's translation cache stays off. The test returns to the first article for an inserted paragraph, switches Profiles and hosts, then removes the downloaded files and tries a new article offline.

### 0.66.0 · Scroll past a hidden consent banner

A [report about a Didomi scroll lock](https://github.com/crabrowser/cra/issues/2998) concerned iOS. The [desktop test](../tests/e2e/filters.spec.ts) independently reproduced the problem with our bundled lists. When a notice arrived after the article, the filter hid it while the page kept `overflow: hidden` on its body.

The browser adds [a small scrolling rule](../src/main/bannerScroll.ts) only for a matching selector from a bundled cookie list. The rule depends on the notice still being present and its SDK’s lock class, and steps aside for a modal dialog. The test scrolls using Page Down, opens a payment dialog, checks a separate OneTrust preferences panel and turns filtering off again. The draft stays intact and no consent button is pressed.

### 0.66.0 · Page menus in the Mac language

The [Russian menu captures](https://github.com/crabrowser/cra/issues/276) show localized Chromium commands next to English entries for Little Arc, Split View and Capture Image. This affects the page menu, independently of the Profile's website languages. The [label resolver](../src/main/pageLabels.ts) uses Electron's locale, keeps those Arc entries in English and substitutes selection text only once, including when a language puts the selection before the search engine.

The [catalogue](../assets/page-menu/labels.json) has 54 captions in 54 locales alongside the default English labels. The [generator](../scripts/page-menu-locales.py) reads Chromium 156.0.8078.159 translations locally. Its [license](../assets/page-menu/LICENSE) is included in Acknowledgements. After removing keyboard mnemonics, 2,861 of the 2,916 generated captions match the corresponding Arc 1.178.2 Mac language resources. The other 55 reflect two choices. Image search follows the visible localized menu in the captures even though the underlying string in 53 language packs is English. For British English the browser uses the observed sentence case for “Copy link to highlight” and “Show all controls”.

The [desktop test](../tests/e2e/pageMenu.spec.ts) changes the locale reported by Electron inside the test process. It opens a background tab with the Russian command, then chooses right-to-left input through a Traditional Chinese submenu. This test leaves the Mac and the website language preferences alone.

### 0.66.0 · Received collections in a switch

Arc 1.178.2's `SidebarSharedObjectData` distinguishes a Space and its items, a tab with one root ID, and a list of root items. The [local reader](../src/shared/arcCollection.ts) follows just those roots in the embedded item list. It accepts HTTP and HTTPS tabs and the supported folder and split metadata. Shared Spaces can include their own icon, theme and shared Pinned and Today sections. Desktop-only sections, original Profiles, private windows, share IDs and author details stay out. A shared folder can be added at the bottom of Pinned, as described in [Arc’s Mac release notes](https://resources.arc.net/hc/en-us/articles/20498377604887).

The [switch test](../tests/e2e/arcSwitch.spec.ts) uses synthetic records. It opens a saved preview after relaunch without loading a website, then adds a Space and checks its color, icon, Profile, folder, Today tab and 32/68 vertical split with the second pane focused. A second relaunch keeps the split. [Archive coverage](../tests/unit/arcArchive.test.ts) includes a closed preview. The [input checks](../tests/unit/arcShared.test.ts) also cover conflicting IDs, cyclic references and a 220-link snapshot too large for a share URL. No connection to Arc's sharing service is involved.
The same switch recognizes both `SidebarWelcomeToArc.WelcomeToArcTabType` cases from the 1.178.2 Mac build, `legacy` and `modernGetStarted`. Each becomes a single `arc://welcome` pin or Archive entry. The [browser test](../tests/e2e/arcSwitch.spec.ts) restarts before opening the named pin and checks that all four lessons appear locally. The switch ignores any web address supplied by the tour record, rejects ambiguous enum cases and keeps query strings out of the tour route.

### 0.66.0 · Links and frame commands

The 1.178.2 Mac language packs include Reload Frame (7710), View Frame Source (7711), Copy Email Address (7731) and Copy Link Text (7732). [Chromium's menu implementation](https://github.com/chromium/chromium/blob/156.0.8078.159/chrome/browser/renderer_context_menu/render_view_context_menu.cc) strips the query before decoding a mail link and adds Copy Link Text only on a touch hit. The [browser tests](../tests/e2e/pageMenu.spec.ts) check the literal plus, escaped @, multiple recipients, omitted Bcc and body, and Russian label. They simulate touch only by changing the source type of an actual link hit.

For a plain area of a web frame, the last group before Inspect acts on that frame. View Frame Source uses Chromium's source view in the original Profile. Reload Frame asks the hit frame to reload. A stale menu must leave both the replacement and the top-level draft alone. The tests cover separate origins, a replaced child, an inline document and a sandboxed subframe. The frame commands require a live HTTP or HTTPS document with a matching origin.

### 0.66.0 · Extension capture

[Chromium's capture code](https://github.com/chromium/chromium/blob/156.0.8078.159/extensions/browser/api/web_contents_capture_client.cc) defaults to JPEG at quality 90. Its [tabs implementation](https://github.com/chromium/chromium/blob/156.0.8078.159/chrome/browser/extensions/api/tabs/tabs_api.cc) resolves a window and requests an image from the selected page. The reconstruction adds a one-shot confirmation for a recently invoked extension. In this build even an extension with access to all sites must wait for an invocation. The browser caps requests at two per second for an extension in one Profile and rejects images larger than 32 MiB.

The [desktop checks](../tests/e2e/extensionCapture.spec.ts) load a local Manifest V3 extension and supply answers to the native confirmation. They check PNG and JPEG, a cancelled request, incorrect permissions, an unrelated window, navigation during confirmation, changing tabs and the difference between an extension opening its own popup and the user invoking the action. The service worker case opens differently colored panes, decodes the resulting PNG, compares its aspect ratio to the active viewport and samples both edges.

### 0.66.0 · Window order and notification timing

The 1.178.2 scripting dictionary maps the writable `pidx` window property to AppKit’s `orderedIndex`. A [Mac check](https://github.com/AndyTechCoder/arc/actions/runs/52311546282/job/161783153976) sent a real Apple Event to move the front browser window to third position, queried by stable ID and moved it between the others. All five scripting checks passed. The same run exercised the shared Space preview and tour, Little Arc during an active transfer and the new menu actions. Its final saved-data fixture reached a locked dialog, so that test now waits for native and document focus before unlocking with a synthetic passphrase.

A [Mac swipe test](https://github.com/AndyTechCoder/arc/actions/runs/52300683384/job/161746525204) failed once before passing on retry. I could reproduce the missed notification by delaying its first exit frame 235 ms. The prior 134 ms removal timer could discard the element before any outgoing frame. [The test](../tests/e2e/copy.spec.ts) now includes that delay. Dismissal listens for completion of the current notice’s own animation, including a zero-duration exit when Reduce Motion is on. A hidden window still has a fallback timer.

### 0.67.0 · Command Bar input after switching

A first keystroke can arrive before all the imported titles are ready. When Chromium reports at least 12 ms of idle time, [preparation](../src/ui/App.tsx) now takes up to 7 ms before yielding. The usual 3 ms budget still applies to shorter gaps. Both paths check the time between batches. [Matching](../src/shared/ranking.ts) skips impossible address comparisons but still checks for a word in the title and another in the URL. A named pin prefix can lose to an exact host or the full original page title.

[One Intel macOS 15 machine](https://github.com/AndyTechCoder/arc/actions/runs/52318525727) ran [the same benchmark](../tests/e2e/largeSidebar.spec.ts) three times per workspace per build. One workspace had 30,000 numbered postcards. The other mixed custom names, repeated hosts with different paths and international titles. Each run selected a distant Today tab, reopened the app and checked the selected ID. The table shows median milliseconds from input capture to the second animation frame. The first letter has three samples per build. The last column combines seven inputs across three runs.

| Build                                                                                           | Workspace | First letter | All inputs |
| ----------------------------------------------------------------------------------------------- | --------- | -----------: | ---------: |
| [0.66.0](https://github.com/AndyTechCoder/arc/commit/b441ab226f2ecbe9a960f1332594b312406e5fd2)  | Numbered  |          289 |        103 |
| [Updated](https://github.com/AndyTechCoder/arc/commit/60e29fb04c90f83ce8d26985207a3b8836f894eb) | Numbered  |          127 |         81 |
| 0.66.0                                                                                          | Mixed     |          348 |        110 |
| Updated                                                                                         | Mixed     |          180 |         72 |

The earlier build ran first. These synthetic timings include other work on the desktop and vary with the scheduler. Some individual inputs took longer. For example, “Post” in the numbered set rose from 52 to 60 ms.

### 0.67.0 · Typed addresses and bookmark choices

Arc 1.178.2 defines a top-level `navigateWhatYouTyped` case with an associated `url`, and `chromiumBookmark` inside `chromiumArchetype` with `title` and `url`. [The importer](../src/main/commandChoices.ts) keeps only the web destination, time and digest of the prefix for these choices. [Tests](../tests/unit/commandImport.test.ts) cover both shapes and check that calculator answers, other engines, search records, malformed values, embedded credentials and internal pages do not become destinations. These examples use synthetic data.

### 0.67.0 · Finding bookmarks before the first visit

Arc’s saved choices distinguish bookmarks from visited pages. Chromium’s [bookmark provider](https://github.com/chromium/chromium/blob/156.0.8078.159/components/omnibox/browser/bookmark_provider.cc) asks for up to 50 candidates and enables prefix matching at three characters. Its [query parser](https://github.com/chromium/chromium/blob/156.0.8078.159/components/query_parser/query_parser.cc) also recognizes shorter Hangul prefixes. [Our reader](../src/main/commandBookmarks.ts) searches the active Profile, folds case and accents in canonically equivalent spellings, and accepts a Unicode spelling of an international host while keeping the ASCII URL. The star, Bookmark label, result order and eight-term limit are estimates.

The [Command Bar](../src/shared/ranking.ts) merges these results with tabs and visits. A saved choice can promote a matching destination. An open tab that matches the query takes precedence over a bookmark for that URL. Editing or deleting a bookmark updates an open Command Bar. [Tests](../tests/e2e/bookmarks.spec.ts) cover both a single bookmark and 800 bookmarks on disk. A [switch test](../tests/e2e/arcSwitch.spec.ts) checks the imported title, icon and saved choice with History and pinned copies disabled.

The read-only worker prepares a single Profile’s search fields, up to 12 million UTF-16 code units of source text. Larger collections stream from SQLite. In a Linux sample of 60,000 synthetic bookmarks, preparing fields took 419 ms. Five alternating runs per query gave the same 18 result lists as the uncached implementation. Median lookup for “p” took 18 ms after preparation, down from 491 ms. “büch” took 7 ms, down from 159 ms. These timings exclude the history query, IPC and drawing.

### 0.67.0 · Prior searches in the Command Bar

Arc 1.178.2 has a `chromiumSearchHistory` result carrying a query and a URL, distinct from `chromiumSearchSuggestion` and `chromiumHistory`. Chromium has a local [history scorer](https://github.com/chromium/chromium/blob/156.0.8078.159/components/omnibox/browser/search_provider.cc) and [removes matching URLs](https://github.com/chromium/chromium/blob/156.0.8078.159/components/omnibox/browser/base_search_provider.cc) for a deleted query. The clock, order and limits here are estimates.

The [reader](../src/main/historySearch.ts) considers up to 512 successful GENERATED visits in this Profile. It accepts a query when the URL fits the default engine’s current template. For Google it also recognizes the desktop Chromium form described below. Up to six distinct terms beginning with the typed text follow the literal search. [Keyboard and pointer tests](../tests/e2e/searchProvider.spec.ts) exercise opening a result and deleting a query across space encodings. [Visit tests](../tests/unit/siteHistory.test.ts) confirm that the same URL opened as an ordinary link survives. There is no separate database of search terms.

The [prepopulated Google template](https://chromium.googlesource.com/external/search_engines_data/+/5dc9f1afd38a8ac2b26b1972eb4fc1bbd5754e8c/definitions/prepopulated_engines.json) has additional fields after the query. The [Chromium substitutions](https://github.com/chromium/chromium/blob/156.0.8078.159/components/search_engines/template_url.cc) can include earlier input and suggestion statistics. Only the submitted query in `q` can become a suggestion. The reader requires the exact Google search path, `sourceid=chrome`, final `ie=UTF-8` and recognized fields without duplicates. Other engines and Site Search retain their exact templates. The [Switch test](../tests/e2e/arcSwitch.spec.ts) restarts, checks both Profiles and deletes the suggestion. A separate link visit to the same address remains in History and the original file is byte-identical.

### 0.67.0 · Search suggestions and web destinations

Arc’s `chromiumNavigateSuggestion` carries a title and URL. A `chromiumSearchSuggestion` carries a query and URL. Chromium’s [suggestion parser](https://github.com/chromium/chromium/blob/156.0.8078.159/components/omnibox/browser/search_suggestion_parser.cc) distinguishes navigation results using provider metadata. Our [reader](../src/main/searchSuggestions.ts) uses Google’s explicit navigation types and the optional description. It derives the displayed address and destination from the same web URL. A plain query such as a domain name searches through the current provider.

The [browser test](../tests/e2e/searchProvider.spec.ts) serves a synthetic reply in a single test Profile and checks the outgoing addresses. It exercises both decisions without contacting a live provider. Availability of navigation metadata varies by provider. Online suggestions remain opt-in.

When the query grows, [the Command Bar](../src/ui/command/useResults.ts) keeps text suggestions that still begin with the full draft until the next reply. Address rows require a reply to the exact input. This smooths a [reported interruption when typing](https://github.com/crabrowser/cra/issues/1940) in a related iPhone app. I reproduced it on desktop with a delayed provider. The test checks that a keyboard selection stays on the chosen term as the rows reorder. This detail is an inference for the Mac.

### 0.67.0 · Translation after scrolling

The [article test](../tests/e2e/translation.spec.ts) jumps to paragraph 141 as the first results arrive and inserts a caption beside it. They used to arrive in positions 141 and 161. The [queue](../src/preload/translationQueue.ts) now tracks the parents of pending text until each batch leaves for translation. Scrolling can change which paragraphs come next. Use Original cancels the observation and restores both the article and the newly added caption.

In three offline runs per setting with the French pack on Linux, lowering the background batch limit from 36 lines or 2,400 characters to 12 lines or 700 characters cut the median wait after the jump from 2,137 ms to 848 ms. On a separate 110-paragraph article the median time from translation request to the last change was 6,057 ms and 5,684 ms respectively. The tests check update order and restored content. Timing depends on the page, model and machine.

### 0.67.0 · Media in web components

A local fixture put a video inside two open shadow roots, two frames deep. Chromium announced playback, but the tab never showed a Mini Player and the automatic Picture in Picture request couldn't find the video. The [bounded search](../src/shared/shadowMedia.ts) follows open components in accessible documents. Chromium’s [playback event](https://www.electronjs.org/docs/latest/api/web-contents#event-media-started-playing) can trigger discovery without polling. A normal video playing directly in a page takes precedence.

The document can report the component itself as the Picture in Picture element. The browser checks the video’s own root before operating on it or returning it inline. The [media tests](../tests/e2e/media.spec.ts) cover tab return, playback with Picture in Picture blocked in the frame, a closed root, removing a paused component and moving an autoplaying audio element into the main document.

### 0.67.0 · Settings at both display scales

A [fresh launch of signed Arc 1.178.2 on macOS 26](https://github.com/AndyTechCoder/arc/actions/runs/52338652292) showed its farewell screen, with Settings unavailable. [The two Arc reports](https://github.com/crabrowser/cra/issues/2158) distinguish the flat, outlined selection on macOS 26.7 from the raised selection on 27.3. On a dark desktop the older treatment keeps the background continuous into the page. We use a 7 pt radius and a thin neutral edge based on the earlier outline and the description. Its precise gray is an estimate. Both styles use the desktop accent and the same 48 pt hit area. The browser sends the system version to Settings separately from the desktop and application colors.

The [Settings test](../tests/e2e/settings.spec.ts) switches between both treatments in one window and checks the fill and both edges. A second check weighs the ink in each custom toolbar drawing against the reference. On Linux, loading a 2× surface from the start displaced six of the eight drawings by one physical pixel on one or both axes compared with switching to 2× after launch. Placing the drawing cells on whole points before applying their optical shifts gave the same eight centers in both captures to 0.01 px. The Account, Max and Icon drawings were within 0.2 px of the reference on each axis.

### 0.67.0 · Printing from the page and the menu

In a [Mac test of both entry points](https://github.com/AndyTechCoder/arc/actions/runs/52336001657), a local page called `window.print()` from a button. A second run chose Print in the application menu. Both opened a 531 × 492 pt system panel with 531 × 464 pt of content on a 1920 pt wide screen. The browser window stayed 980 × 700 pt. Each panel took focus, accepted Escape and returned focus to the browser. The page received one beforeprint and one afterprint event. This tested the Mac dialog on a machine without a configured printer. No page was printed.

### 0.68.0 · Extension site access after switching

Chromium’s [extension preferences](https://chromium.googlesource.com/chromium/src/+/refs/tags/156.0.8078.159/extensions/browser/extension_prefs.cc) store `withholding_permissions` per extension. Its [permissions manager](https://chromium.googlesource.com/chromium/src/+/refs/tags/156.0.8078.159/extensions/browser/permissions_manager.cc) also reads a Profile-wide `restricted_sites` list under [extensions.user_permissions](https://chromium.googlesource.com/chromium/src/+/refs/tags/156.0.8078.159/extensions/browser/pref_types.cc). Switch checks both Preferences files. An active extension can have limited access. A list of permitted sites by itself does not indicate a restriction.

[Electron’s extension loader](https://www.electronjs.org/docs/latest/api/extensions) cannot apply those Chromium site limits. Affected packages added from the receipt therefore stay disabled from the outset. The first enable prompt names the Profile, package, version and requested permissions, including hosts supplied only by content scripts. It defaults to Keep Off. The separate store installer also checks the destination Profile’s warning list and identifies the change before allowing installation. Only IDs are needed for that check.

The [switch fixture](../tests/e2e/arcSwitch.spec.ts) uses a local signed package, checks worker events across a restart and exercises both Keep Off and Turn On. The [store fixture](../tests/e2e/sheets.spec.ts) checks that the notice and action remain visible with a second warning and 50 permission rows in a 582 × 460 pt window.

### 0.68.0 · Note and Easel tabs after Switch

Arc 1.178.2’s `SidebarArcDocument` and `SidebarEasel` records have `timeLastActiveAt` and `customInfo` fields just as a web tab does. The [sidebar reader](../src/shared/arcFormat.ts) checks the associated value for a custom icon when the outer item has none. Activity dates participate in selection, including dates on children of a Split View. An explicit selection in the saved window still takes precedence. Document activity affects the tab, leaving the Note’s last edit date alone.

The [fixture](../tests/unit/arcSwitch.test.ts) puts a Note ahead of a more recently created pin and an Easel in the second pane. It also checks unread marks and archived icons. The [browser test](../tests/e2e/arcSwitch.spec.ts) reconnects a Markdown file through the original tab and checks the icon in the sidebar again after a restart.

### 0.68.0 · Names and icons within Split View

Arc 1.178.2 stores a sidebar item’s title separately from the custom information on its tab or split. The [Mac sidebar observations](https://github.com/crabrowser/cra/blob/main/docs/arc-reverse-engineering.md#sidebar-cell) describe two ways to draw a split. One layout presents a title and an icon for each child. The other shows one title with the group’s icon or tab count. Collapsing the presentation should keep the individual labels available.

The [reader](../src/shared/arcCollection.ts) keeps each child’s custom name and icon separate from the page title and pinned destination. A saved split may also have its own label. The [workspace](../src/shared/workspace.ts) carries the child label with the page through a swap, a copy or a move. When a child becomes a standalone tab its label becomes the sidebar label again. Ordinary page titles still update on navigation. A site, an extension reading the document title and the History list still see the original title.

The [Switch tests](../tests/e2e/arcSwitch.spec.ts) cover both a pair of named web tabs and an archived Note inside a named split. Other checks exercise a [worker joining two live tabs](../tests/e2e/extensionSplits.spec.ts), [a duplicate in Recent Tabs](../tests/e2e/switcher.spec.ts) and [the encrypted sidebar’s local representation](../tests/unit/syncSidebar.test.ts). A private destination visited inside a pin stays out of that representation.

### 0.68.0 · Back after separating a split

In the [Arc 1.178.2 Back observations](https://github.com/crabrowser/cra/blob/main/docs/arc-reverse-engineering.md#back-closes-a-links-tab-and-history-outlasts-a-relaunch-arc-11721-9-nov-2026-github-273), a Today tab can go back to the tab that opened it. An explicit `referrerID` supplies this connection. The previously selected tab alone does not. A saved pin and an intact split only go back through their own page history.

The [importer](../src/shared/importOpeners.ts) maps each source ID to a fresh tab and, when available, a specific page. A duplicate ID, a link to a different Profile or an opener outside the selection cannot create a connection. After separation, the [workspace](../src/shared/workspace.ts) finds the new row containing that page. It still checks that both tabs belong to the same Space. This local connection neither grants a site access to another document nor sends a referrer to a website.

The [Mac and Linux fixture](../tests/e2e/arcSwitch.spec.ts) switches a postcard linked to the second of two panes and restarts the browser. The first Back opens the split on the second pane. Back there becomes available only after separation. It then returns to the first pane, the site that opened the second one.

### 0.68.0 · Command Bar cursor and scrolling

The [cursor](../src/ui/command/useInsertionPoint.ts) still uses Chromium's caret hit test, including when a long line scrolls. A single edit can report different selections and scroll positions before the next paint. The [browser fixture](../tests/e2e/commandPaint.spec.ts) changes the selection five times and sends a scroll notification. Measuring the field took seven layout reads before the change and one afterwards at both display scales. Composition and selected text hide the custom marker immediately.

A query starting on the first row can leave the result list alone. The [scroll test](../tests/e2e/commandEditing.spec.ts) moves a list of fifteen completions 218 points while the keyboard highlight remains at the first one. Refining the query still gives fifteen results and reveals the top row again. Arrow keys wrap, scroll and retain the selection in the completed address.

### 0.68.0 · First letters in a large Space

The [sidebar index](../src/shared/tabSearch.ts) prepares each of the 36 ASCII letter and digit keys in blocks of 64 rows during idle time for Spaces with at least 2,048 pages. That takes about 1.03 MiB at 30,000 pages. A renamed tab or a different active pane invalidates the affected block. Any unfinished rows still use the full text scorer. [Ranking](../src/shared/ranking.ts) applies recent selections by tab ID and checks only the specific addresses needed for incoming suggestions. A later word can still introduce a hostname alias or a match across the title and address. The [comparison tests](../tests/unit/tabSearch.test.ts) exercise partial preparation, changed split panes, repeated addresses and a late History response.

[An Intel Mac running macOS 15](https://github.com/AndyTechCoder/arc/actions/runs/52359429253) ran the [30,000-tab benchmark](../tests/e2e/largeSidebar.spec.ts) three times per workspace per build. Each cell below shows the median milliseconds from input capture to the second animation frame. First-letter measurements use three samples and all-input measurements use 21. The same test also reopens the browser to check the selected tab.

| Workspace              | First letter on 0.67 | First letter after changes | All inputs on 0.67 | All inputs after changes |
| ---------------------- | -------------------: | -------------------------: | -----------------: | -----------------------: |
| Numbered titles        |                  143 |                         78 |                 72 |                       49 |
| Mixed titles and hosts |                  107 |                         68 |                 66 |                       38 |

[0.67.0](https://github.com/AndyTechCoder/arc/commit/ef9c2788e801266121f452a5a5f5647ad9d6a19f) ran first. The comparison includes the [ranking changes](../src/shared/ranking.ts) and the results list scroll change. The separate caret change followed this run. Timing varies with desktop load. The mixed set's “Post” took 39 and 40 ms respectively. The same input in the numbered set went from 67 to 51 ms.

### 0.68.0 · Printing from one pane

The [Mac print test](../tests/e2e/pageDialogs.spec.ts) requests printing first from a page in the right pane, then from the File menu. It checks that AppKit's keyboard focus moves to an onscreen system panel wider and taller than 300 points and returns to the browser on dismissal. Only the active pane receives the before and after events. The [test driver](../tests/mac/appleEvents.m) sends Escape to the test process's own modal window without printing a document.

The [macOS 15 run](https://github.com/AndyTechCoder/arc/actions/runs/52359429253) passed both paths. On the [hosted macOS 26 machine](https://github.com/AndyTechCoder/arc/actions/runs/52357971695) the 533 × 608 pt panel was onscreen while User Notification Center held focus. The dedicated workflow runs this case on macOS 15. To request the same check on a Mac, set `ARC_TEST_PRINT_DIALOG=1` for `npm run test:e2e -- pageDialogs.spec.ts -g 'the page and File menu print'`.

### 0.68.0 · Links opened from a Peek

A [report about opening another window from a Peek](https://github.com/crabrowser/cra/issues/3020) describes a ticket form that refreshes its opener, closes and leaves a blank tab. The [first fixture](../tests/e2e/childTabs.spec.ts) confirmed that Arc Rebuilt already retains the Chromium opener, reloads the card in place and preserves the pin's draft. Ordinary links with `noopener` keep their separate behavior.

A second case exposed a different problem. When a permitted background window opened after switching Profiles, the child of a parked Peek went into the new Space. [Link handling](../src/ui/browser/navigation.ts) now finds the parked card's owner, leaves the current selection alone and checks the [original Profile](../src/main/guests.ts) before adding the tab. The test visits the same URL with two different Profile storage values. Returning to the original Space finds an unread tab with its own site's data and a working opener. Its Close restores the same Peek.

### 0.68.0 · Hidden sidebars after Switch

Arc 1.178.2 identifies two cases on `BaseModels.SidebarMode`, `anchored` and `noChrome`. The latter was missing from [window restoration](../src/main/arcSwitch/layout.ts). A per-window mode takes priority over the shared sidebar preferences in `StorableWindows.json`.

The [two-window fixture](../tests/e2e/arcSwitch.spec.ts) switches a shared Space with the front sidebar hidden at 246 points and the other sidebar docked at 315 points. Previously the front sidebar stayed open. Both windows now keep the intended visibility and width through restart. The [layout tests](../tests/unit/arcSwitch.test.ts) cover global preferences, window overrides, private windows and ambiguous tags.

### 0.69.0 · Conflicting sidebar locations

Arc 1.178.2 stores both `SidebarItem.parentID` and a parent’s ordered `childrenIds`. A stale child reference could place a tab in whichever Space appeared first. The [sidebar reader](../src/shared/arcContainers.ts) now checks those two directions, declines conflicting roots and leaves out private containers, including Favorites. When the parent is missing, a single unambiguous folder can still supply the location.

[Switch tests](../tests/e2e/arcSwitch.spec.ts) put the same project in a personal folder and a work folder, with the work folder recorded on the project itself. They check the preview, the resulting Profile, the original file and a restart. [Reader tests](../tests/unit/transfer.test.ts) reverse the Space order and restore the width and focus of a split using wrapped identifiers. [Shared previews](../tests/unit/arcShared.test.ts) resolve those identifiers only inside the embedded collection.

A separate pane-label test checks the saved titles before the first visit and the live title afterwards. Loading the pinned URL can change its page title while its custom sidebar name and icon stay put.

### 0.69.0 · Extension request counts

The [Arc icon measurements](https://github.com/crabrowser/cra/blob/main/docs/arc-reverse-engineering.md#L4325-L4337) put the same badge on the address bar pin and the Site Control Center tile. Both now show counts requested with `declarativeNetRequest.setExtensionActionOptions`.

Chromium [tracks counts by document](https://github.com/chromium/chromium/blob/156.0.8078.159/extensions/browser/api/declarative_net_request/action_tracker.cc#L153-L187). A main-frame action follows the pending navigation when it commits. Allow rules contribute nothing. A single rule that adds two response policies counts once. The browser [masks reads without feedback permission or an activeTab grant](https://github.com/chromium/chromium/blob/156.0.8078.159/chrome/browser/extensions/api/extension_action/extension_action_api.cc#L442-L462), even at zero. Explicit text for that tab takes priority.

The [extension checks](../tests/e2e/extensionCompatibility.spec.ts) run a local package against a test site. They exercise service worker adjustments, redirects, header changes, history updates, two origins, two Profiles and a restart.

### 0.69.0 · Archived folders and split panes

The [Archive observations](https://github.com/crabrowser/cra/blob/main/docs/arc-reverse-engineering.md#archive-storablearchiveitemsjson) and Arc 1.178.2’s `ArchiveDataStoreClient.ArchivedItemSource` describe four cases. A record can belong to a Space, Little Arc, a Blank Window or an unknown source. A private or mixed tag is never a fifth destination.

The Mac build describes the collection as an ordered dictionary keyed by sidebar item ID. The [reader](../src/main/arcArchiveRecords.ts) accepts plain records, keyed records and alternating ID and payload pairs. It checks the source, both layers of the tab and the folder tree before looking up local icons. The [tests](../tests/unit/arcArchive.test.ts) exercise a reversed private tree, a stale ID and a wrapped two-pane split. The [desktop tests](../tests/e2e/arcSwitch.spec.ts) check the review message, both original files and the saved Archive after restart.

Run `npm run test:switch -- limits --review --keyed` to exercise 120,000 ordered records, including 12,000 folders, while changing between the current sidebar and a dated copy.

### 0.69.0 · Moving a Space between Profiles

A dated sidebar can put a Space in Home while the current sidebar assigns the same identifier to Studio. Using that identifier for current files put Studio’s archived tabs in Home. The [Switch reader](../src/main/arcSwitch/source.ts) now checks the current Profile before linking a saved Space to the Archive, windows or Air Traffic Control. It also excludes archive items from a Space marked private. A repeated UUID remains ambiguous even if the user selects only one of its Profiles.

The [tests](../tests/unit/arcSwitch.test.ts) exercise both a dated copy in the Arc folder and a separately selected backup. In the [desktop check](../tests/e2e/arcSwitch.spec.ts), even a single possible destination starts at **Leave out** when the current Profile differs. Choosing a Space changes **0 of 1** to **1 of 1**. The Captures review also updates the selected count when you go back and change Profiles.

### 0.70.0 · The Spaces menu and shared Favorites

The [2× Arc menu capture](https://github.com/user-attachments/assets/5bf80786-81bf-4c7c-aa94-e7b379628638) shows the real Space list between two separators. A checkmark and an icon occupy separate columns. The eight icons occupy about 11–13 pt of a 16 pt box. The browser uses a 14 pt mask in that box and the Space’s accent as an estimate for the tint. A long label shows six repetitions of “Home” before the ellipsis. The menu takes 24 composed characters without shortening the stored name. This is a match for the sample. The original width rule is unknown.

The [menu checks](../tests/e2e/menuBar.spec.ts) go beyond the nine number keys, check a saved shortcut override and a disabled binding, sample the symbol’s color and pick a row after the list moves under it. A shortcut belongs to a position. A mouse click follows the same Space even if its position changed. Two regular windows have separate checks. Incognito hides the regular list. The most recent frame to receive focus owns both the menu and keyboard input during overlapping activation events.

On a Mac the fixture checks the installed NSMenu after its delegate receives `menuNeedsUpdate:`. [Electron](https://github.com/electron/electron/blob/v45.8.2/shell/browser/ui/cocoa/electron_menu_controller.mm#L526-L553) updates the checkmarks there and turns off automatic validation. Reading a closed menu directly can return a stale selection. [The native run](https://github.com/AndyTechCoder/arc/actions/runs/52391313991) passed all three menu tests, including the tenth Space after reordering.

[Live tests in Arc](https://github.com/crabrowser/cra/blob/main/docs/arc-reverse-engineering.md#L3308-L3324) showed different Favorites selected in two Spaces on one Profile. Our [test](../tests/e2e/favorites.spec.ts) keeps a draft in one page and switches by menu, dock and swipe. When the last Space leaves a Profile the saved tiles remain. A live page can still be unloaded, so the [leave-site check](../tests/e2e/unload.spec.ts) includes those Favorites and their Peeks. It skips them when another Space keeps the same Profile open.

After changing a Space’s Profile and changing it back in the same window, its selected Favorite is highlighted again. This lasts until you leave the Space or select something else. Arc’s observed build can leave the old document visible under a new Profile. Arc Rebuilt hides it during the change to keep signed-in pages in their original Profile. The [browser test](../tests/e2e/favorites.spec.ts) switches back to a live draft and checks that the same site starts with separate storage in the other Profile.

### 0.70.0 · Split focus and window ownership

Arc’s [window model](https://github.com/crabrowser/cra/blob/main/docs/arc-reverse-engineering.md#L529-L539) gives each window its own focused content ID. A split Favorite can have one set of pages and still have different selections in two windows. [Switch](../src/main/arcSwitch/windows.ts) resolves the front window’s visible Space first. A window that has only activity dates can identify the last pane when its timestamp is unique. A tie keeps the sidebar’s saved focus.

The [window tests](../tests/e2e/handoff.spec.ts) change the focus between two windows with the same live split. The inactive window keeps its own pane ring and sidebar highlight. [Favorites](../tests/e2e/favorites.spec.ts) also checks Space changes, a draft and a restart.

Arc 1.178.2’s type information lists `normal` and `incognito` on `ADKModels.BrowserContextType`, and `initial` and `custom` on `ADKModels.Profile`. [The mapping reader](../src/main/arcSwitch/tabBindings.ts) accepts the explicit normal case and older Profile-only records. [Synthetic imports](../tests/unit/arcSwitch.test.ts) exercise those combinations and reject contradictory windows, private contexts and repeated selections. The [browser checks](../tests/e2e/arcSwitch.spec.ts) use local pages to check Back and Forward after relaunch.

### 0.70.0 · Extension buttons that follow the page

Chromium’s [declarative content API](https://github.com/chromium/chromium/blob/156.0.8078.159/chrome/common/extensions/api/declarative_content.json) lets a browser show a button or change its icon based on page conditions. A [per-tab choice takes precedence](https://github.com/chromium/chromium/blob/156.0.8078.159/extensions/browser/extension_action.cc#L312-L326). [Programmatic queries and popups](https://github.com/chromium/chromium/blob/156.0.8078.159/chrome/browser/extensions/api/extension_action/extension_action_api.cc) ignore the result of those conditions.

Arc Rebuilt supports Manifest V3 actions, `event_rules` and `onPageChanged` from an extension page or service worker. [The browser](../src/main/extensionPageRules.ts) evaluates HTTP and HTTPS addresses up to 16,384 characters and checks bookmark permission per Profile. For a relevant rule, [the isolated preload](../src/preload/pageSelectors.ts) checks displayed elements against simple compound selectors, including in same-origin frames. It examines up to 64 documents and 512 elements per selector in a document. `SetIcon` accepts square ImageData up to 128 pixels. The experimental `RequestContentScript` action is unsupported.

[Browser tests](../tests/e2e/declarativeContent.spec.ts) check a disabled pin, a real click, icon pixels, same-document navigation, hidden and sandboxed frames, bookmark changes and revocation, extension reload and browser restart. The worker has no permission to see tab addresses. [Rule tests](../tests/unit/pageRules.test.ts) cover priority, generated IDs and rejection of malformed or oversized batches.

### 0.71.0 · Copy URL as Markdown

A [Foundation example](https://github.com/crabrowser/cra/pull/3019) shows a closing parenthesis cutting off the rest of a link. Percent-encoding a literal parenthesis can also change the address covered by a signature. The [copy command](../src/shared/urls.ts) uses the same cleaned URL for both formats. It wraps a Markdown destination containing either parenthesis in angle brackets as specified by [CommonMark](https://spec.commonmark.org/0.31.2/#link-destination). Existing escapes such as `%29` stay intact.

[Notes](../tests/unit/noteMarkup.test.ts) and [Import](../tests/unit/transfer.test.ts) read these links, including a query with `[text](link)` in it. [The menu test](../tests/e2e/commandEditing.spec.ts) copies a page with `?n=item)&id=7&utm_source=mail` both ways and checks that both keep the second parameter.

### 0.71.0 · Date on the membership card

Arc 1.178.2 includes a `localSignupDate` preference. The [preference reader](../src/main/arcSwitch/preferences.ts) accepts a property list date from 2019 onward that is no later than the current time. This is a candidate for the printed date. The correspondence to the original card is unverified. A separate checkbox shows the calendar day on this Mac even when no design is available. It starts off. A saved PNG keeps its original pixels.

The [tests](../tests/unit/arcSwitch.test.ts) use synthetic binary and XML preferences. They check that account data, strings, repeated keys, invalid dates and times of day stay out of the preview and that accepting the design alone leaves the local date unchanged. The [restart test](../tests/e2e/arcSwitch.spec.ts) checks the selected day in the editor and changes it.

### 0.71.0 · Space colors during Switch and paging

[Arc’s paired background](https://github.com/crabrowser/cra/blob/main/docs/arc-reverse-engineering.md#light-and-dark-space-themes-arc-1171-3-nov-2026-issue-155-swift-metadata--offline-arc) follows the appearance the user selected. [Switch](../tests/e2e/arcSwitch.spec.ts) previews the pending Light, Dark or Automatic setting only when Arc preferences is checked. Going Back after clearing it shows the existing appearance. Previewing a Space leaves web pages and the rest of the app alone.

The Mac desktop can stay light while the browser is dark. That affects the material underneath a Space’s color. On a dark one-color Space with a 30% intensity setting and a light desktop, the sidebar used to change from #5D5D5D to #3D3D3D when New Space opened. The Library, theme panel, incoming sidebar and draft now use the same desktop appearance as the main window. The [browser test](../tests/e2e/themeTexture.spec.ts) compares both desktop appearances and reads the incoming color during a horizontal gesture.

### 0.71.0 · Names in the extension checklist

Chromium can [reinstall the same version](https://github.com/chromium/chromium/blob/156.0.8078.159/extensions/common/file_util.cc#L174-L183) in any free directory from `_0` through `_99`. [The preferences](https://github.com/chromium/chromium/blob/156.0.8078.159/extensions/browser/extension_prefs.cc#L2398-L2405) normally store a relative path under Extensions. [Switch](../src/main/arcSwitch/extensionNames.ts) accepts the extension ID and a matching version directory in the same Profile. A missing path needs one unambiguous directory. A conflicting location leaves the extension ID in the checklist.

Chromium’s [message lookup](https://github.com/chromium/chromium/blob/156.0.8078.159/extensions/common/message_bundle.cc#L68-L84) ignores the case of the key. A regional translation can leave individual keys to a [parent language or the default catalog](https://github.com/chromium/chromium/blob/156.0.8078.159/extensions/common/extension_l10n_util.cc#L423-L445). The checklist uses the cached manifest’s locale. A [package review](../tests/e2e/arcSwitch.spec.ts) uses only the fresh download for the new name and requested access. No localized string establishes the publisher’s identity.

### 0.71.0 · Reading aloud from an extension

The [speech API](https://developer.chrome.com/docs/extensions/reference/api/tts) has separate signals for accepting a request and reporting progress. A service worker or an extension page with the `tts` permission can ask for installed voices, queue a passage, pause, resume, stop or replace a reading and request specific events. The [queue](../src/main/speechQueue.ts) follows Chromium’s [paused replacement behavior](https://github.com/chromium/chromium/blob/156.0.8078.159/content/browser/speech/tts_controller_impl.cc#L249-L263) and [32,768-byte limit](https://github.com/chromium/chromium/blob/156.0.8078.159/chrome/browser/speech/extension_api/tts_extension_api.cc#L177-L185). Each Profile has its own queue. An extension can only control or query its own readings.

[Chromium on Mac](https://github.com/chromium/chromium/blob/156.0.8078.159/content/browser/speech/tts_mac.mm#L447-L464) uses the parsed text’s byte length for the end event and native ranges for word events. The [reader](../src/preload/speaker.ts) uses Web Speech, waits for local voices to load, and reads text from simple speech markup without loading external content. It [prefers the requested dialect](https://github.com/chromium/chromium/blob/156.0.8078.159/content/browser/speech/tts_controller_impl.cc#L898-L932) and uses the app locale to break ties. Online voices, extension speech engines and speech markup effects are unsupported.

[Tests](../tests/e2e/extensionSpeech.spec.ts) exercise both extension contexts at zero volume. Machines without a local service get an empty list and an error event. The Mac tests with a local voice check word ranges, interruption, accented text and resuming in the middle of a passage.

### 0.71.0 · Addresses on the local network

A [single-label hostname with a port](https://github.com/crabrowser/cra/issues/3039) works without a scheme. In the Command Bar, `openwrt:8080` opens `http://openwrt:8080/` and an explicit HTTPS address keeps its scheme. [The browser test](../tests/e2e/secureConnections.spec.ts) also reaches `bücher` with a port, path and fragment through a loopback alias. An out-of-range port such as `nas:70000/admin` stays in the field on Return or Shift-Return. Neither the path nor the query goes to the default search service. A phone number in a `tel:` link still follows the application consent flow.

[Chromium’s input classifier](https://github.com/chromium/chromium/blob/156.0.8078.159/components/omnibox/browser/autocomplete_input.cc#L444-L487) treats most abbreviated IPv4 addresses with a zero first byte as searches. In particular, `1:20` used to produce `http://0.0.0.1:20/`. [The address tests](../tests/unit/typedLinks.test.ts) separate times from hostnames, IPv6 literals and explicitly entered web addresses.

### 0.71.0 · Concurrent downloads

Two [downloads in different Profiles](https://github.com/crabrowser/cra/issues/3052) can have the same number inside Chromium. The browser already assigns its own ID to each transfer. [A local HTTP test](../tests/e2e/downloadProfiles.spec.ts) holds the first ZIP open in Personal and completes a different ZIP with the same name in Work. It compares both files against the responses byte for byte, restarts the browser and checks the Library in both Spaces. It leaves Chromium’s download decisions in place.

An unrelated file can also arrive under a name the browser had selected before the response finished. The previous implementation could report that file as its download. [Automatic saves](../src/main/downloadHolding.ts) now use a private directory on the destination volume and publish only to a free name. A conflict at the final step gets a new name without repeating the request. The app preserves any pre-existing file, broken symlink or partial download. On Mac the reservation check also handles differences in case and Unicode normalization between active transfers. The native Save dialog still controls replacement of an existing document.

### 0.71.0 · Picture in Picture over another app

A [comparison with Arc](https://github.com/crabrowser/cra/issues/2576) recorded one visible floating window when the main browser was minimized. Clicking the player made it the key window with the `AXSystemDialog` accessibility subrole. [A Stage Manager report](https://github.com/crabrowser/cra/issues/2888#issuecomment-8109398248) and [a second click before dismissing](https://github.com/crabrowser/cra/issues/3031) show why giving the keyboard to the movie must leave the other application in front.

[On Mac](../src/mac/picture.m), the browser keeps the original Chromium widget, video surface and origin indicator together. It checks the view hierarchy and attaches the transparent controls to that window. When you switch to another application, only the controls move to a nonactivating AppKit panel. If the expected structure is missing, the browser keeps the separate controls window. An earlier experiment that moved the video to a new window appeared correct until a resize. The movie then froze at its previous size.

[Native tests](../tests/e2e/media.spec.ts) change the movie color before and after resizing. On a disposable Mac runner they also check pixels near both edges of that player. A second local process covers the fixture window for the [Little Arc link case](https://github.com/crabrowser/cra/issues/3025). Other checks use the actual AppKit hit target and first responder to pause and resume, then verify both Minimize and Close. The keyboard can belong to a nonactivating panel while the other application stays in front. The test reads the process’s activation state, since `NSApp.isActive` alone includes that panel. These checks cover two applications on one desktop. They do not turn Stage Manager on.

### 0.72.0 · Preferred languages in extensions

[Chromium’s language preferences](https://github.com/chromium/chromium/blob/156.0.8078.159/components/language/core/browser/language_prefs.cc#L110-L138) keep the selected tags in order. [The i18n API](https://github.com/chromium/chromium/blob/156.0.8078.159/extensions/browser/api/i18n/i18n_api.cc#L30-L56) returns that list. [Electron’s session override](https://github.com/electron/electron/blob/v45.8.2/shell/browser/api/electron_api_session.cc#L1025-L1037) sets the HTTP header separately. I reproduced an extension receiving `en-US, en` after choosing French, Italian and German in a Profile.

Extension pages and service workers now read the current Profile’s ordered list on each call to `chrome.i18n.getAcceptLanguages()`. For example, `fr-CA, it, de-CH` stays three entries even when the network also sends `fr` and `de` as fallbacks. Removing the preference restores Chromium’s default. [The desktop test](../tests/e2e/extensionLanguages.spec.ts) runs the same unprivileged extension in two Profiles, checks callback and Promise results before and after a relaunch, and verifies that the UI locale and built-in messages stay intact.

### 0.72.0 · Window button targets on Tahoe

[A report about unresponsive traffic lights](https://github.com/crabrowser/cra/issues/3030) prompted a check of the actual AppKit views. The [Mac test](../tests/e2e/windowButtons.spec.ts) queries the hit target at five points inside each button while the page is open. It repeats after filling the desktop, restoring the window and filling the desktop again, with the pointer inside and outside the group. In the [Tahoe run](https://github.com/AndyTechCoder/arc/actions/runs/52495796952) all three centers stayed at x = 20, 43 and 66 pt and y = 24 pt. All five points in each button reached that button or a view inside it.

The same run included a separate test of [returning to a long page](https://github.com/crabrowser/cra/issues/3040). A second app covered a scrolled 10,000-row fixture for seven seconds. The green sample stayed at RGB (19, 131, 65) and scroll stayed at 200,000 px through the first capture after uncovering. This used two apps on the same desktop. Switching between full-screen macOS Spaces remains a separate case.

### 0.72.0 · Editing long addresses

[A search address edited with ⌘L](https://github.com/crabrowser/cra/issues/2927) prompted a comparison of visits and bookmarks. At 398 characters a matching visit appeared but a bookmark with the same prefix vanished. The [bookmark reader](../src/main/commandBookmarks.ts) now compares long address prefixes literally, with or without the scheme, up to the 32,768-character bookmark limit. Keyword and title searches keep their smaller bounds. No site is contacted to find a match.

The [bookmark tests](../tests/unit/bookmarks.test.ts) cover punctuation, similar paths, different Profiles and a bookmark at the size limit. The [Command Bar test](../tests/e2e/commandEditing.spec.ts) edits the current address, checks the two suggestions, removes the scheme and opens the saved destination.

### 0.72.0 · Split panes in the sidebar and Apple Events

A window showing a shared split can have a different active pane from the window that currently owns the live pages. Moving focus to a pane without Developer Mode used to remove the outline from the other window too. [The window handoff test](../tests/e2e/handoff.spec.ts) switches back and forth while checking the active chip, its accessible name and its outline. [Split Favorites](../tests/e2e/favorites.spec.ts) expose the selected button in each Space through a relaunch.

[Apple Events](../tests/e2e/appleEvents.spec.ts) use the window and Space of the requested tab. The same split Favorite can report a different page title and URL in Personal and Work. Selecting the Favorite follows that Space’s pane. Changing the Personal URL leaves a draft in Work intact. [Catalog tests](../tests/unit/scripting.test.ts) cover five window states including a stale reference to a different tab. The active-page and permission checks still apply to page scripts.

### 0.72.0 · Find in Page with an input method

[Chromium waits for composition to finish](https://github.com/chromium/chromium/blob/156.0.8078.159/chrome/browser/ui/views/find_bar_view.cc#L543-L549) before finding the typed phrase. In an earlier build, composing とうきょう in the search field revealed a hidden section and scrolled the page 2,703 pixels before the candidate was accepted. [The browser test](../tests/e2e/find.spec.ts) now checks the page’s `beforematch` event, scroll position and previous match number. Committing 東京 finds both matches and cancelling the next candidate stays on match two. A subsequent committed search for とうきょう reveals the section.

### 0.72.0 · Command Bar input and suggestions

[The provider test](../tests/e2e/searchProvider.spec.ts) uses a local HTTPS handler with suggestions enabled. Previously it received both とうきょう and 東京 while the input method was still open. The Command Bar continues showing local matches while composing and now waits to send the final text, even when it looks the same as the last candidate. Cancelling a candidate can restore the previous response without a second request.

[The extension test](../tests/e2e/extensionOmnibox.spec.ts) follows one shortcut from its initial empty query to a committed edit. Clicking the preview during a later composition leaves the field open. Cancelling the edit restores the earlier suggestions and Return submits the same text the worker received.

### 0.72.0 · Numeric keypad shortcuts

Arc stores a shortcut as a key equivalent and modifier flags. In the [Switch test](../tests/unit/arcSwitch.test.ts), Command and keypad plus used to claim Command–equals and Fn–Command–Space lost Fn. Switch now distinguishes digits, arithmetic keys, decimal, equals and keypad Enter. Arrows retain their ordinary meaning with AppKit’s NumericPad and Function flags. Other unsupported combinations are skipped.

Electron [sets the Cocoa menu modifier mask](https://github.com/electron/electron/blob/v45.8.2/shell/browser/ui/cocoa/electron_menu_controller.mm) from Command, Control, Option and Shift. Keypad bindings therefore stay in the browser’s shortcut handlers. [The keyboard test](../tests/e2e/keyboardLayout.spec.ts) records keypad 5, invokes it over a page, then uses the number row to open the Command Bar. AppKit events on Mac and X11 events on an isolated Linux display carry the same character with different key codes.

### 0.72.0 · Reviewing extensions in Switch

A [verified test package](../tests/e2e/arcSwitch.spec.ts) with two API permissions, 175 hosts and one more site listed only under content scripts exceeded the previous native prompt’s 3,500-character ceiling. [Switch](../src/main/arcSwitch/storeExtension.ts) now uses the install card’s scrollable list. It keeps the destination Profile and confirmation controls visible. Switch uses only the signed package’s own localized name and static, bounded PNG artwork. The review shows the store ID, version, search provider notice, native messaging notice and saved shortcuts where relevant.

The [tests](../tests/e2e/arcSwitch.spec.ts) reach the last site by keyboard, cancel, check for an empty Profile, then review and install. A separate case exercises Keep Off, restart, Return and explicit Turn On. A site-limited package remains disabled until a separate decision and a check of the stored version and permission set. [The browser process](../src/main/sheets.ts) requires focus, the current request ID and a half-second delay. A store page must still be the selected guest and the original frame must still be active. A malformed or excessive list is declined as a whole.

### 0.72.0 · Extension update permissions

A signed update adding 180 sites used to fail before the review appeared. [Update](../src/main/extensionUpdate.ts) shows the extension ID, Profile, current and proposed versions and the complete list of new access. The previous version stays installed while the review is open. An automatic check can flag the new version for review. Only an interactive check presents a decision. [Browser tests](../tests/e2e/extensionUpdate.spec.ts) cancel and reopen that review, install the update, check a failed load rolls back, and disable the extension from another window while a decision is pending.

### 0.73.0 · Translation during a network handoff

The [0.71 Mac browser run](https://github.com/AndyTechCoder/arc/actions/runs/52496803562/job/162408390651) reported `net::ERR_INTERNET_DISCONNECTED` when an article needed its first language pack. Replaying that error on the first request for a [test file](../tests/unit/translationFile.test.ts) reproduced the failure. The [downloader](../src/main/translationFile.ts) now uses the same two retries and overall deadline for that brief interruption as for a network change. The [selection test](../tests/e2e/translation.spec.ts) interrupts one vocabulary download and verifies the translation without a second click. An error from the translator ends the heading check immediately.

### 0.73.0 · Presenting a local recording

[Local video presentation](https://github.com/crabrowser/cra/issues/2591) showed a gap in the set of sources a call could request. The [picker](../src/main/display.ts) used the requesting page’s Chromium session for all tab choices. Every local file has its own isolated session, so even an open video was missing. A recording now appears only in its own Profile and library, with its display name and media type. Local text, HTML, images and PDFs stay out of the list. A local document cannot request a presentation.

The [tests](../tests/e2e/presentation.spec.ts) measure changing colors in received frames, check for sound samples only after separate approval and inspect track metadata for the file name and address. They also check that another Profile cannot see the recording, a reload invalidates a choice or stops a live share, and **Share this tab instead** keeps the call’s video track alive. These checks cover sharing through the browser. They do not measure the playback controls in Google Meet.

### 0.73.0 · Optional extension access

A [test extension](../tests/e2e/extensionPermissions.spec.ts) with `storage` and optional `tabs` reproduced two problems. Its page and worker reported a grant while tab titles stayed hidden. Removing the permission returned success while both still reported access. The [browser](../src/main/extensionPermissions.ts) now uses one decision per extension installation and Profile for queries, changes and delivery of live results. The review identifies the source, version and Profile. Return alone cannot grant new access. A user can also revoke access in Details.

Checks cover the same unpacked folder in two Profiles, a listener registered before approval, partial removal, disabling during review and reloading a developer folder. A managed fixture keeps approval through restart. The test removes that grant while the extension is off, enables and approves it again, then verifies that neither an update nor a rollback inherits approval. The optional APIs currently supported are `tabs` and `webNavigation`. The browser declines requests that would require adding native Chromium privileges.

### 0.73.0 · Playback speed and idle controls

The [local video report](https://github.com/crabrowser/cra/issues/2591) mentioned a missing speed control and an intermittently visible timeline. The [player check](../tests/e2e/playerMenu.spec.ts) opens a movie through the Finder route. Chromium’s media controls use a closed shadow tree. The test locates the menu rows there, clicks **Playback speed** and **1.5**, then checks the video’s actual rate. With the pointer outside the movie, the controls fade out and stay hidden through a loop. Moving it back restores the controls. The Linux run passed three times. This checks an ordinary local movie in Little Arc with the built-in player.

### 0.73.0 · GitHub Live Folder pins and previews

Arc 1.178.2 declares an optional `SidebarTab.savedURL`, a `LiveItem.ID.url` case, and `PullRequest.number` as a Swift string. The [observed sidebar and live data fields](https://github.com/crabrowser/cra/blob/8e754ff958e0adea79bed25efc380ab7aeb6de01/docs/live-folders.md) also place the pull address on the tab. A [fixture](../tests/arcSwitch.ts) using the text number lost its preview, and a tab with only the URL ID disappeared during the switch.

The guided importer accepts a bare HTTPS GitHub pull URL from a direct child of a GitHub Live Folder when its saved address is absent. It keeps the title, position, mute and unread state even if the cached previews are unavailable or declined. When selected, saved previews require a matching Profile, pin, repository and pull number. Hover can show the user's review separately from the overall decision, unresolved conversations and stack size. Branch names stay in Arc. [Import checks](../tests/unit/arcSwitch.test.ts) exercise ambiguous IDs, misleading addresses, mismatched providers and stale caches.

### 0.73.0 · Optional bookmark and Reading List permissions

An extension declaring `bookmarks` in [optional_permissions](https://developer.chrome.com/docs/extensions/reference/api/permissions) could not register an event handler at startup. The browser now reserves the declared [bookmarks](https://developer.chrome.com/docs/extensions/reference/api/bookmarks) and [readingList](https://developer.chrome.com/docs/extensions/reference/api/readingList) APIs in extension pages and workers. A browser-owned request identifies the Profile and the collections being requested. The separate editing switch in Details also governs optional access.

The [tests](../tests/e2e/extensionPermissions.spec.ts) change bookmarks on both sides of the grant, read and edit from different contexts, then remove and restore access. A managed installation retains approved changes on restart. Revoking the read grant, changing versions or returning to the earlier version leaves edits off. Required permissions still use their own controls.

### 0.73.0 · First-launch color and grain

The 1× reference captures include two different Mac display profiles. Mapping their channels to sRGB before measuring the blue background reduced the mean difference between the two 1280 × 800 references from 1.73 to 0.64 levels per channel. The [opening gradient](../src/ui/setup/WelcomeMesh.tsx) now interpolates a 15 × 11 grid. The grain layer leaves room for brighter blue highlights. Its contrast increases slightly with the aspect ratio.

[verify-welcome.mjs](../scripts/verify-welcome.mjs) can compare mean colors over 24 pt squares outside the title, button and controls. Use the same display profile for both files. This is separate from the per-pixel score, which also measures differences in the positions of individual specks. Comparing Linux 1× captures against the same 952 × 696 Mac reference, mean absolute patch error fell from 0.74 to 0.33 levels and the 95th percentile from 1.81 to 0.79. Against the 1280 × 800 [December Mac capture](https://github.com/AndyTechCoder/arc/actions/runs/51017489762), those raw-channel readings moved from 0.97 to 0.50 and 2.59 to 1.21. The whole-frame per-pixel means changed from 3.53 to 3.38 and 3.65 to 3.54, respectively. These comparisons cover the settled opening frame.

### 0.73.0 · First press outside the Command Bar

A [Mac browser run](https://github.com/AndyTechCoder/arc/actions/runs/52509743124/job/162452214802) reported a page press under the Command Bar after activating the window at its exposed right border. The same test passed on retry. Addressing the [old native hit target](../tests/e2e/command.spec.ts) directly reproduced all three events on Linux, including a complete click.

The browser now consumes the press before recording a link or download gesture. Dismissal uses the same path as an outside press on the browser frame. A window-local sequence number prevents a late dismissal from closing a new editor. The paired release stays consumed even if the editor is already gone. Tests cover ⌘T, ⌘L, a delayed release and a following click with the bar closed.

### 0.73.0 · Welcome display comparison on Mac

The [native rerun](https://github.com/AndyTechCoder/arc/actions/runs/52519600513) produced byte-identical settled PNGs across three launches at each size. On a 1280 × 800 display, the [Arc capture with the matching ICC profile](https://github.com/AndyTechCoder/arc/actions/runs/51016667651) gives a mean patch error of 0.43 per color channel, down from 0.85. The 95th percentile fell from 2.24 to 1.05 and the whole-frame per-pixel mean from 3.51 to 3.42. Title and Continue overlap measured 99.00% and 99.16%. Against the [December capture](https://github.com/AndyTechCoder/arc/actions/runs/51017489762), overlap measured 99.03% and 99.27%. Its display profile differs. These readings cover one frame after the animation settles.

The Mac also passed three repetitions of the outside-click test at the border and three of the delayed press and release test with retries off.

### 0.74.0 · Recent Notion pages

Arc 1.178.2 includes both `app.notion.com/p/` and older `notion.so` addresses. A Favorite for the new host previously showed no card. [Recent pages](../src/shared/preview.ts) now use the document ID at the end of a Notion address to collapse a rename or move between hosts. Calendar and authentication routes stay out. The browser checks that the pin, home address, Profile and preview setting still match before returning rows.

The old title search could fill all 125 results with unrelated visits. The [history reader](../src/main/historySearch.ts) now narrows candidates by address using a partial index. Visits in the same millisecond break ties by newest row. A [browser test](../tests/e2e/previews.spec.ts) covers 130 unrelated titles, three visible pages, a renamed document and clearing history. The [large switch test](../tests/stress/arcSwitch.ts) also checks an older document among 450,000 distinct addresses. A local run took 2.2 ms for this lookup in the built reader after import.

### 0.74.0 · Insecure downloads

Arc 1.178.2’s English resources include “Insecure download blocked”, “Download insecure file” and “Downloaded insecure file” (8023, 8018, 8027). A [report about the Chromium download list](https://github.com/crabrowser/cra/issues/3051) suggested testing both ZIP and MP4 over HTTP. Before this change the reconstruction could publish the ZIP without warning. The [connection check](../src/main/insecureDownload.ts) follows [Chromium 156’s final-extension list](https://github.com/chromium/chromium/blob/156.0.8078.159/chrome/browser/download/insecure_download_blocking.cc), including its strict HTTPS exception. It checks the initiating site and intermediate HTTP hops even when the file itself ends up at an HTTPS address. Electron can omit a request initiator. In that case the check uses the associated tab.

[Review](../src/main/downloadReview.ts) is local to one transfer. Electron can deliver the final byte before the user answers. Only the browser process knows the temporary path. A pathless Library row gives the tray and Downloads a warning even then. The browser waits for the first bytes before pausing a streaming response. Pausing in `will-download` could strand the first 64,000 bytes after approval. The [two-Profile test](../tests/e2e/downloadProfiles.spec.ts) holds that stream while the second archive arrives, reads both files and verifies their entries across restart.

The tray indicator and confirmation sheet are reconstruction choices. For downloads reaching Electron through an insecure hop from HTTPS, the browser offers review even for media. Chromium can also silently cancel some mixed-content requests. There is no override here for a request rejected by the engine, and this is separate from malware detection.

### 0.74.0 · Easel text in a saved frame

Arc 1.178.2’s offline Easel viewer gives text a 5 pt inset on either side and reserves 11% of the original type size for descenders. Its fitting search stops within 0.2 pt. A three-line Space Mono heading at 44 pt previously needed 195 pt of height in an 82 pt frame. The [canvas and editor](../src/ui/tools/easelDrawing.ts) now show all three lines at 19.42 pt. The saved frame and style survive opening and closing. Shortening the text can bring it back to 44 pt. The Library and PNG export load the board’s typefaces before measuring.

The [comparison](../tests/e2e/easelArchive.spec.ts) uses seven labels in a synthetic city guide. Running the bundled viewer offline in Chromium on Linux at a width of 1,000 pt gave 46.99 pt for the title at 1× and 46.64 at 2×. The latter accounts for physical-pixel rounding below the baseline. At a width of 540 pt the three-line heading takes 19.25 pt in board coordinates. The [web page](../src/ui/tools/export/board.js) checks again on resize and when fonts finish loading. On Mac the Clean style uses the system font, which can change line breaks.

The viewer includes Regular and Bold from Inter 3.019. Using a 900 weight from the browser’s newer UI font made the Hip sample shrink to 30.77 pt instead of 31.45. Easels use a separate OFL-licensed Inter 3.019 web font with weights 400 through 700. These measurements describe the bundled export viewer. They do not establish the behavior of every version of the native Mac editor.

### 0.74.0 · Optional history and recently closed tabs

Chromium’s [Permissions API](https://developer.chrome.com/docs/extensions/reference/api/permissions) allows a package to ask for a declared permission after installation. A local Manifest V3 worker with optional `history`, `sessions` and `topSites` had no history module. The [preload](../src/preload/extensionNamespaces.ts) now prepares the declared modules in extension pages and workers. A [browser-owned request](../src/main/extensionPermissions.ts) identifies the package, version, Profile and individual requested capabilities.

The [tests](../tests/e2e/extensionPermissions.spec.ts) grant the ten most visited sites first, then confirm that history and the Archive still require approval. Returning history stops visit events and invalidates outstanding queries and edits. The test removes and re-approves access while a deletion is waiting for confirmation. The original decision cannot remove the visit. A managed package can listen for visits again after restart and its grant can be revoked while disabled.

### 0.74.0 · Color precision in three-dot Spaces

Arc’s [paired three-color measurements](https://github.com/crabrowser/cra/blob/45fa02fbc/Packages/CraCore/Tests/CraCoreTests/Fixtures/arc-three-colours-samples.txt) underlie the 76% diagonal reach and the third color’s vertical contribution. The [import test](../tests/e2e/themeTexture.spec.ts) switches between two synthetic Spaces whose colors round to identical six-digit hex codes. In the second, a blue dot has extended sRGB channels of −0.16, 0, 1.08 and the green overlay reaches 1.08. The old SVG filter clipped these before blending and showed the same lower-right patch in both Spaces.

The [renderer](../src/shared/themeGradient.ts) samples the Oklab diagonal in 100 intervals, including the endpoints and the exact 76% stop. It blends the third dot in linear light over 64 vertical intervals, then applies the material in sRGB. Only the final [image](../src/shared/rampPNG.ts) uses eight-bit channels. A shear scales the same map to each surface. The [unit tests](../tests/unit/themes.test.ts) decode the embedded pixels independently, including reversed and vertical axes. The window test measures the moving midpoint after resizing from 1,024 to 804 pt wide.

I compared a filter and the sampled map in an isolated 1,024 × 640 Chromium window at 2× on Linux. Changing the projection on successive frames gave median frame intervals of 81 ms with the extended filter and 17 ms with the 101 × 65 map. This test reused the same three colors. Changing colors also requires rebuilding the map. In the browser’s 2× screenshot the largest adjacent step in the sampled right edge fell from eight channel levels to one. These are local rendering measurements. The [texture encoder](../src/shared/rampPNG.ts) keeps ordinary materials in sRGB. When a painted channel falls outside that range by more than half a sample, it converts the full map to Display P3 and identifies its primaries, transfer and range in the PNG’s [cICP chunk](https://www.w3.org/TR/png-3/#11cICP). A [browser test](../tests/e2e/gamut.spec.ts) draws both the texture and its SVG into a Display P3 canvas. It compares the result for (1.08, −0.23, 0.5) with drawing that color directly. Without the tag and conversion the red channel measured 234 and the green 51. The reference gives 252 and 0. A display can only show colors within its own gamut.

### 0.75.0 · Full-screen video during a resize

The [0.73 Mac browser run](https://github.com/AndyTechCoder/arc/actions/runs/52522741707) once sampled the blue movie at the Escape notice and passed on retry. I reproduced two ways to get a wrong frame locally. A resize from 1,024 to 1,280 pt moved the notice after its bounds had been read. In webview mode, Chromium could also put the video above an already open popover. In that case even a full window capture showed only the movie.

The notice now returns to the top layer when Chromium finishes promoting the webview. It stays nonmodal so the movie keeps keyboard focus. The [video test](../tests/e2e/media.spec.ts) measures the current position for each capture, checks the purple tint at 8 pt from the top plus a 7 pt inset, then opens the Sidebar over the playing movie. The Linux workflow exercises both webviews and native pages.

The window uses a black background during HTML full screen and restores its previous color on exit, including transparency on Mac. This covers the gap between the browser growing and the movie submitting a larger frame. On X11 the window server can briefly expose the [desktop theme color](https://github.com/chromium/chromium/blob/156.0.8078.159/ui/views/widget/desktop_aura/desktop_window_tree_host_linux.cc) before Electron paints.

### 0.75.0 · Optional extension notifications

[Chrome’s notifications API](https://developer.chrome.com/docs/extensions/reference/api/notifications) separates an extension’s access to the API from the desktop permission level. An optional request can grant the API while notifications remain muted. Switching from Arc, returning the permission or restarting the Profile keeps that distinction.

A [test extension](../tests/e2e/extensionNotifications.spec.ts) asks for access, creates an alert and returns its permission. Its first alert and a new one deliberately share an ID. The worker receives only one click when both native objects signal. The test intercepts the desktop presenter without sending a real notification.

### 0.75.0 · Accounts for browser sign-in prompts

An [Arc export and an HTTP challenge](https://github.com/crabrowser/cra/issues/2492) can refer to the same host without identifying the same account. Arc’s CSV does not record an HTTP realm or distinguish a form login from Basic or Digest. The new action always requires unlocking, selecting an eligible account for the exact HTTPS origin and confirming. The existing challenge stays bound to the current Profile, navigation and window. The browser never offers this action for an embedded resource, a proxy, cleartext HTTP, Incognito or a Profile with filling turned off.

The [tests](../tests/e2e/httpAuth.spec.ts) import three synthetic logins and use a temporary loopback HTTPS server. One password is for the same host on another port. The other belongs to a different hostname. Only the exact match appears. The server counts answers without retaining headers. Changing pages during Digest selection, or returning to manual entry and cancelling, sends no answer.

### 0.75.0 · Selected addresses in page menus

[Chromium’s page menu](https://github.com/chromium/chromium/blob/159.0.8154.107/chrome/browser/renderer_context_menu/render_view_context_menu.cc#L3095-L3179) distinguishes a search from a navigation and omits the second navigation when the address matches the clicked link. Arc 1.178.2 has **Go to $1** at resource 7781. All 54 generated translations of this row match its Mac language packs after removing keyboard mnemonics.

[The regular Chromium caption](https://github.com/chromium/chromium/blob/159.0.8154.107/components/renderer_context_menu/render_view_context_menu_base.cc#L189) has a 50-unit limit. [Text elision](https://github.com/chromium/chromium/blob/159.0.8154.107/ui/gfx/text_elider.cc#L788-L845) favors a word boundary. Search, Look Up and extension substitutions use this length and retain whole graphemes. The menu uses the Command Bar’s address parser for a complete HTTP or HTTPS address without embedded credentials or whitespace. The [browser test](../tests/e2e/pageMenu.spec.ts) checks the selected URL including the portion hidden by the ellipsis.

### 0.75.0 · Returning to the top of an Easel

[An account of Arc’s Easel page](https://github.com/crabrowser/cra/issues/2308) describes Home returning to the title. At 125% zoom, Home in the [canvas](../src/ui/tools/Easel.tsx) could leave 125 px of horizontal scroll after a pan. The browser test now returns from (125, 786) to (0, 0) without changing zoom, selection or drawing history. On the focused canvas, ⌘↑ also returns to the start, and End or ⌘↓ moves to the bottom. These alternate keys are a reconstruction choice. Text editors handle their own caret and selection keys.

### 0.75.0 · Compact Sidebar Options

The [narrow header measurements](https://github.com/crabrowser/cra/blob/main/docs/arc-reverse-engineering.md#L5952-L5965) place the first icon at x = 27.5 pt, the first letter at x = 50.5 and the right edge of the shortcut 21 pt from the popover edge. The first enabled command is highlighted on opening. Moving the pointer transfers that highlight, and passing over disabled Reload, padding or the page clears it.

The [window tests](../tests/e2e/windows.spec.ts) check the 200 × 96 and 200 × 176 pt versions. They also move a pointer away from a [floating sidebar with its menu open](https://github.com/crabrowser/cra/issues/1939) and dismiss the menu from both sides of the sidebar boundary. The original measurements saw no Escape action. This browser retains [Escape as a dismissal](https://github.com/crabrowser/cra/issues/1938) and preserves the window and the edited page.

### 0.75.0 · Following a switch into a browsing session

The [journal](../tests/e2e/journey.spec.ts) starts with one synthetic Profile, three Spaces and four Favorites. It opens the setup picker, switches, then visits pages served directly in that Profile. These examples use photographs from the local setup tour. The test checks the original sidebar bytes after browsing. [The first Mac run](https://github.com/AndyTechCoder/arc/actions/runs/52552360617) kept the same page and its draft through Peek and a Space change. A Boost changed the paper without filtering the photo or rewriting the Space theme.

Another test opens the imported two-color theme in the editor and checks the full theme on exit. It opens five pages, checks the preview images and their order, and releases Control to return to a Favorite with a draft.

### 0.75.0 · Reviewing both sign-in fields

[Form filling](../src/preload/formFields.ts) can offer an empty username next to a password when both inputs belong to the same POST form. The browser only offers the pair from the password field. The account picker never receives the password. It shows the website, port, account label and an unchecked option. The [browser checks](../tests/e2e/savedData.spec.ts) replace one element with a clone while the picker is open, change the destination, hide or duplicate the username and override the form action with an external submit button. The positive case fills both inputs and leaves the form open.

A local HTTP server could reject a login before the window manager returned focus to the parent. The browser correctly refused the second sheet in an inactive window. [Delaying focus by 250 ms](../tests/e2e/httpAuth.spec.ts) reproduced the missing retry. The browser now waits up to one second for the same window before answering Chromium. Navigation, dismissal and ownership checks still apply.

### 0.75.0 · Speech on selected page text

[Arc’s page menus](https://github.com/crabrowser/cra/blob/main/docs/arc-reverse-engineering.md#L5731-L5735) include system actions alongside Chromium commands. The [Mac run](https://github.com/AndyTechCoder/arc/actions/runs/52554967176) inspected the live NSMenu on a heading, a text input and a plain link. The first two selections had a Speech submenu with targets for `startSpeaking:` and `stopSpeaking:`. The unselected link had Copy and Search but no Speech submenu. The check covered the menu and responder chain. It did not play audio.

On macOS 15.2 and later, the [native check](../src/mac/edit.m) asks [AppKit about Writing Tools availability](https://developer.apple.com/documentation/appkit/nswritingtoolscoordinator/iswritingtoolsavailable) and validates [the action](<https://developer.apple.com/documentation/appkit/nsresponder/showwritingtools(_:)>) against the current responder. The [page menu](../src/main/menus.ts) rechecks the focused document before dispatch. The Intel runner had a responder but no Apple Intelligence. A supported Mac with Writing Tools enabled is still needed for a positive check.

### 0.74.0 · First launch after ejecting the installer

The [0.74 installers](https://github.com/AndyTechCoder/arc/actions/runs/52536507989) produced identical settled welcome captures from the mounted image and the installed copy after eject on each processor. Against Arc, both sizes matched the title and Continue bounds. Foreground overlap below is the intersection divided by the union of the two masks. The background comparison averages RGB values over 24 × 24 pt squares outside the title, button and corner controls.

| Mac           | Arc reference | Window at 1× | Title overlap | Continue overlap | Mean absolute channel difference in the full frame | Mean in background squares | 95th percentile in squares |
| ------------- | ------------- | ------------ | ------------: | ---------------: | -------------------------------------------------: | -------------------------: | -------------------------: |
| Intel         | 1.178.2       | 1280 × 800   |        99.00% |           99.16% |                                               3.42 |                       0.43 |                       1.05 |
| Apple Silicon | 1.177.0       | 952 × 696    |        99.15% |           99.35% |                                               3.29 |                       0.41 |                       0.97 |

Channel differences are on a 0–255 scale. Both Intel captures carried the same display profile. The smaller captures had different embedded profiles, so both were converted in memory to sRGB using Little CMS with relative colorimetric intent before measurement. The smaller reference is the December 16 capture. These results cover one settled frame per size. They say nothing about motion or timing.

### 0.76.0 · Optional extension access

Chrome allows [optional permissions](https://developer.chrome.com/docs/extensions/reference/api/permissions) for features an extension offers later. Both an extension page and a service worker can ask to manage [downloads](https://developer.chrome.com/docs/extensions/reference/api/downloads) or use [speech synthesis](https://developer.chrome.com/docs/extensions/reference/api/tts). The [permission check](../src/main/extensionPermissions.ts) ties pending operations to the same Profile, installation, version and grant. An approval from a later request cannot revive an earlier operation.

An [Options window test](../tests/e2e/extensionPermissions.spec.ts) failed on all six runs under Xfwm when the browser tried to show a sheet immediately after an activation request. It passed all six after [waiting for the original parent window](../src/main/windowFocus.ts). The test suite also withdraws a request during the handoff. The [download tests](../tests/e2e/extensionDownloads.spec.ts) check event delivery and a stale Save dialog. The [speech tests](../tests/e2e/extensionSpeech.spec.ts) queue a silent line in a regular page of the extension and another in its worker, then check both after removing and restoring access.

### 0.76.0 · Reconnecting a set of project folders

The [folder search](../src/main/arcSwitch/downloadTree.ts) takes the selected folder's identity before the first page of history. An optional walk checks ordinary subfolders on the same volume. Only directory entries whose names match an eligible record reach the [file comparison](../src/main/arcSwitch/downloadFiles.ts). It checks up to four files concurrently. Files with the same name can match different saved checksums. Two copies matching the same record stay unresolved.

The [tests](../tests/unit/arcDownloads.test.ts) replace both a root during history lookup and a subfolder after file verification. In the latter test a link would still lead to the same file with the same identity and timestamps. Rechecking the parent rejects it. A [browser test](../tests/e2e/arcSwitch.spec.ts) searches by folder, selects a destination Profile, withdraws a changed match and checks the file and default location again after restart.

### 0.76.0 · Watching a video while opening another link

The [outside-link example](https://github.com/crabrowser/cra/issues/3025) also needs a check after clicking **Open in Personal**. The browser window can come forward while the movie is still its selected tab. Returning the video immediately closed and reopened the player in quick succession, even though it looked correct by the time the new page was ready.

[Window Picture in Picture](../src/main/windowPicture.ts) now leaves the player open for the incoming tab. Once the movie is in the background, normal tab switching takes over. A plain return to the movie still brings it inline immediately. If no tab arrives, a 1.2 second limit releases the hold while the movie window remains visible. Covering it again cancels that return.

The [playback checks](../tests/e2e/media.spec.ts) count the page’s actual Picture in Picture events for both a Little Arc promotion and a direct link. Each records one entry and one exit across the entire trip. The promoted live page retains its unsaved text. A separate missing-file test covers a failed open and a second window hide.

### 0.76.0 · Resuming a visit inside a pin

A saved pin can point at a journal’s front page while the last page in local history is an article. The exact-address check for ordinary tabs discards that list. [Switch](../src/main/arcSwitch/tabVisits.ts) now offers a separate review for this case. It requires the same item, Profile and tab binding used for Back and Forward. There must be a single occurrence of the pin’s exact saved address earlier in the list. Every entry from there on, including Forward pages, must have the same origin. A tab number found in two windows disqualifies the list even when the most recent visits appear to form a complete trip. This is an inference from accepted local visits. It cannot prove what was on screen when Arc quit.

The initial summary and receipt contain counts. [Opening the review](../src/ui/setup/ReviewPins.tsx) requests up to eight pairs of addresses at a time from the preview worker. Each selection is specific to one Profile and one scan. Leaving it unchecked keeps the original startup address. The [browser checks](../tests/e2e/arcSwitch.spec.ts) cover Back, Forward, relaunch and Reset on a resumed Favorite, plus paging and deselection. The [import tests](../tests/unit/arcSwitch.test.ts) cover a nested split with separate icons for its saved and resumed pages, a different Favorite pointing to the same address, repeated addresses, window conflicts, forms and cross-origin visits.

### 0.76.0 · Ending native sign-in before retry

On [the Intel Mac running 0.75](https://github.com/AndyTechCoder/arc/actions/runs/52557126489/job/162614431055), Tab in a second HTTP sign-in sheet raised an AppKit exception. AutoFill attempted to remove a window visibility observer that was no longer registered. Playwright’s automatic retry passed. The [native sheet](../src/mac/sitePrompt.m) now ends editing before dismissal on Return, Escape, a button click or navigation away. This gives AppKit the chance to end the text session while the original sheet is still visible.

The [loopback test](../tests/e2e/httpAuth.spec.ts) rejects two attempts on one navigation. It checks that each replacement sheet starts blank, types both fields again and cancels. The [Mac test control](../tests/mac/appleEvents.m) observes when password editing ends and checks that the original sheet is still visible and attached. It returns no sign-in text.

### 0.77.0 · Optional access to group names

Chrome’s [tabGroups API](https://developer.chrome.com/docs/extensions/reference/api/tabGroups) requires a separate permission from [grouping tabs by number](https://developer.chrome.com/docs/extensions/reference/api/tabs#method-group). An organizer can declare the permission as optional. The [browser checks](../tests/e2e/extensionGroups.spec.ts) cover denial, approval, events in the settings window and worker, revocation and approval again. They check that group names are available without disclosing the titles or addresses of the pages inside them.

An edit can wait twice, behind a sidebar move and behind a change to the same tab. A test holds a zoom change, submits two renames, removes access and approves it again. Both original edits must fail. A new edit still works. [The permission check](../src/main/extensionPermissions.ts) ties each request to the original grant and runs again before handing a queued change to the sidebar.

### 0.77.0 · Keeping an extension review visible

On Linux with a window manager, focusing the browser left the extension’s settings window above the permission sheet. The sheet accepted keyboard events but its buttons were covered. During a review the browser hides visible extension settings windows attached to the owner. It restores them without activating them when the review ends, provided that they still belong to that browser. An extension cannot use `runtime.openOptionsPage` to bring its settings back over a pending sheet.

The [settings test](../tests/e2e/extensionPermissions.spec.ts) edits a draft in one extension and hides a second editor before opening the sheet. It tries to reopen the first editor while the sheet is visible, checks that the original draft returns after both Cancel and Allow, and verifies that the other editor stays hidden.

### 0.77.0 · Inverting diagrams in Boosts

On a white article, Boost’s Invert Lightness turned the page black while an inline graph stayed black. The [Chromium test](../tests/e2e/boostTint.spec.ts) samples the painted line, solid shape, cutout, gradient and separate image before applying a Boost, after repeated repaints, and after Reset. It also checks a text label, a reused symbol, a wide-gamut stroke and a color changed by the site.

[Arc’s page tint](#boosts-and-zap) leaves photos unchanged. This implementation treats an inline shape’s solid fill and stroke as page colors. It skips paint servers, masks, symbols in definition trees and SVGs loaded as images. Separate images with dark artwork can still have low contrast on a dark page. The diagram test checks this implementation. Exact SVG behavior in Arc remains unverified.

### 0.77.0 · Typing with a Boost

On a white form with an explicit dark cursor, the text and background exchanged colors when Invert Lightness was on. The cursor stayed at RGB (18, 18, 18). The painter now handles caret, placeholder, checkbox and custom selection colors. It preserves placeholder opacity, transparent carets and the operating system’s default selection. The [form test](../tests/e2e/boostTint.spec.ts) changes focus between a textarea and an editable paragraph and checks the selected text through a repaint.

A [report about editing cards in a small window](https://github.com/crabrowser/cra/issues/3060) suggested checking the actual cursor on a large page. The Little Arc test opens the same boosted site with ⌥⌘N. It puts a field after 2,200 elements and samples a strip with no text or borders. It checks where the vertical line appears before typing, after inserting two spaces and after pressing Left. The tolerance is two CSS pixels from the measured text advance. This uses a local page without a Trello account.

### 0.77.0 · Advanced color controls in the floating editor

In the [Arc editor captures](https://github.com/VictorKildahl/cra/blob/main/docs/arc-parity.md#boosts-measured-arc-11721-victors-arc-7-nov-2026), the title menu sits over the still-open Advanced popover. A pointer press on the title previously dismissed the popover and shrank the panel before the menu opened. [The panel test](../tests/e2e/boostPanel.spec.ts) holds the menu open, cancels and then chooses Rename. It checks the original slider value, focus and window bounds.

In the 382 × 900 reference, the three slider centers are at y = 499, 594 and 689 px. At 588 pt tall, those are 55, 117 and 179 pt from the popover’s upper edge. The browser test checks their 186 pt widths and 19 pt insets as well. Tight letter spacing inherited from the editor had shortened the Original Saturation label by about 5 pt on Mac.

The 224 × 206 pt popover extends beyond the opaque part of the window. Without a background there, a dark vertical seam ran through the labels on a transparent surface. On Mac the [native material](../src/mac/themePanel.m) follows the popover’s scale and opacity and ignores clicks. The panel removes the mask before shrinking. The fallback uses a solid fill.

At 1× and 2×, [the panel samples on Apple Silicon](https://github.com/AndyTechCoder/arc/actions/runs/52591507040) placed the slider tracks at 55, 117 and 179 pt within 0.02 pt. Offsetting label text by half a point and adding a 0.075 pt stroke on macOS reduced squared edge differences for all three labels at both scales against the resized Arc capture. This comparison uses grayscale samples aligned to the popover. It does not measure differences in the window material or backdrop.

### 0.77.0 · Tidy across writing systems

The fallback treated a title without spaces as a single word. In a set of 16 Japanese, Chinese and Thai titles on search and reference sites it returned Miscellaneous for all 16. It now uses the local Unicode word breaker for runs in scripts where whitespace alone does not identify words. Consecutive words in a title such as 札幌観光シーズン can suggest 札幌観光 without inserting a space. The same matching works for existing group titles and repeated evidence from at least two of their members. Word boundaries can vary with the installed version of Chromium.

[The import test](../tests/unit/todayGroups.test.ts) reads three tabGroup entries in the Arc sidebar format. New pages about 京都 and 北京 go into the existing groups, while a page mentioning both stays undecided. [The browser test](../tests/e2e/todayGroups.spec.ts) checks the three resulting headings and all six tab positions before and after restart. The Apple Intelligence helper still receives the same inputs.

Two groups with the same name can have different colors, members and folded states. A heading such as “Reading” alone cannot distinguish them. Tidy uses recurring terms from the old members of each group. A third Foundation page joins the Foundation readers even when another Reading group contains Dune. A page that matches both equally stays loose. The sidebar test folds the second group, runs Tidy and undoes the assignments, checking both identities and the hidden rows.

### 0.77.0 · Optional font access

[Chrome’s font settings](https://developer.chrome.com/docs/extensions/reference/api/fontSettings) let a reading extension list installed font families, choose a family or size, check which extension controls the result and clear a choice. A package that declares `fontSettings` in [optional_permissions](https://developer.chrome.com/docs/extensions/reference/api/permissions) can ask when the user turns on a reading feature. The review describes both listing fonts and changing defaults. A package with a required permission still needs the separate switch in Details.

[Two readers](../tests/e2e/extensionFonts.spec.ts) set competing sizes on the same Profile. Approving the second gives it priority. Changing the first reader’s size in the background cannot take control. Clearing a later approval reveals the earlier choice. Removing access while font enumeration is pending prevents delivery, even after reapproval. [The restart test](../tests/e2e/extensionPermissions.spec.ts) exercises an installed package, revocation while disabled, a version change and a rollback.

### 0.77.0 · Long filenames across Profiles

A 255-character text download completed once, but the second Profile’s copy was interrupted because adding “ (1)” made the filename too long. [The browser test](../tests/e2e/downloadProfiles.spec.ts) writes distinct bodies to the same folder and checks both files, their IDs and the removal of staging folders. The automatic path now trims just the stem at a grapheme boundary. It reserves room for the extension, the conflict number and, separately, Chromium’s temporary suffix. A Save dialog’s chosen destination remains unchanged.

### 0.77.0 · Learned words after switching

[Chromium’s file reader](https://github.com/chromium/chromium/blob/156.0.8078.159/chrome/browser/spellchecker/spellcheck_custom_dictionary.cc) accepts a legacy newline list or a file with a trailing checksum. The [dictionary filename](https://github.com/chromium/chromium/blob/156.0.8078.159/chrome/common/chrome_constants.h) belongs to a Profile. The [spelling limit](https://github.com/chromium/chromium/blob/156.0.8078.159/components/spellcheck/common/spellcheck_common.h) is 99 bytes per word. The switch worker checks the original UTF-8 before any trimming or normalization, keeps the first spelling, and requires a separate picker for a backup.

[Electron’s dictionary API](https://www.electronjs.org/docs/latest/api/session#sesaddwordtospellcheckerdictionaryword) also affects the OS dictionary on macOS and Windows. No word is preselected. A native confirmation identifies the destination, quantity and system effect. [The browser tests](../tests/e2e/spelling.spec.ts) change the source after selection, try another Profile and window, cancel, search across matches and recover from an invalid checksum. They use the actual persistent dictionary on Linux and isolate OS writes on the Mac. The installer check runs the parser inside the packaged application archive.

### 0.77.0 · Accented Site Search history

The [Site Search recordings](#0360--site-search-history) show Arc selecting just the suggested ending. A switched Profile could remember “Café shelves” and still fail to complete “café” when one spelling used a separate combining accent. The [reader](../src/shared/siteHistory.ts) now uses the same canonical comparison as ordinary history. It groups equivalent spellings and finds the start of the selected ending in the saved text. The field keeps exactly what the user typed, including case. “Cafe” and “café” remain distinct.

[Switch tests](../tests/e2e/arcSwitch.spec.ts) import a keyword visit and an ordinary link on the same host, then restart the browser. The [keyboard test](../tests/e2e/searchProvider.spec.ts) covers the reverse encoding, Backspace, returning to the typed choice and submitting it. These cases extend the observed behavior to Unicode. The recordings do not establish how Arc handles these exact sequences.

### 0.77.0 · Long Site Search shortcuts

Arc’s [Web Data reader](../src/main/arcSwitch/chromium.ts) accepts up to 80 characters for a shortcut and its name. The [URL reader](../src/shared/urls.ts) supports 4,096. Both editors previously let the input field cut pasted values to 32, 42 and 2,000 respectively. A [browser test](../tests/e2e/searchProvider.spec.ts) reproduced a lost `%s` marker. Both editors now validate on Save and keep the entered text available to correct. A rejected edit leaves the previous search intact.

### 0.77.0 · One Site Search open in two windows

A name change in one editor restored a previous address over a newer edit in the other. The [shared editor](../src/ui/settings/useSearchEditor.ts) keeps the original shortcut alongside the draft. A changed or removed shortcut leaves the draft visible for copying, with Save disabled. The workspace checks again when applying an edit after another window saves. The [two-window test](../tests/e2e/searchProvider.spec.ts) switches between Profiles settings and `arc://settings/searchEngines`, saves changes in both directions and checks that Return can’t bring back a removed shortcut.

### 0.77.0 · Close button after restoring the sidebar

A [report about the macOS window buttons](https://github.com/crabrowser/cra/issues/3071) led to a new [native test](../tests/e2e/windowButtons.spec.ts). In a second browser window it checks the first button at (20, 24) against AppKit’s hit test and invokes that button. It verifies the first window becomes active again. It repeats after maximizing, hiding the sidebar and showing it again. The test only operates on the app’s active window. The [Intel](https://github.com/AndyTechCoder/arc/actions/runs/52586780866) and [Apple Silicon](https://github.com/AndyTechCoder/arc/actions/runs/52591507040) probes also delivered mouse events directly to the window. Both passed at normal size and Apple Silicon also passed when maximized. These probes cannot establish the behavior of a physical click with other apps on top.

### 0.77.0 · Apple Silicon installer checks

In the [0.76 build](https://github.com/AndyTechCoder/arc/actions/runs/52575517371), all three attempts to allocate the second Mac ended before the runner began work. The [standalone check](https://github.com/AndyTechCoder/arc/actions/runs/52595633127/job/162748122668) on `macos-latest` retrieved the original Apple Silicon DMG from that build. It verified SHA-256, the disk image, the app’s signature, its architecture and the packaged switch workers. It observed a 952 × 696 pt window both from the mounted image and from a copy after eject. That [workflow](../.github/workflows/desktop.yml) used the same Apple Silicon label first, with explicit version labels on the second and third attempts. For [0.80](https://github.com/AndyTechCoder/arc/actions/runs/52651022303), only [the third queue](https://github.com/AndyTechCoder/arc/actions/runs/52651022303/job/162983815672) started a Mac. Starting with 0.82 the order is `macos-26`, `macos-15`, then `macos-latest`. These labels can point at the same underlying image. Runner availability remains outside the project’s control.

### 0.78.0 · Optional extension panels

[Chromium registers the sidePanel permission](https://chromium.googlesource.com/chromium/src/+/main/chrome/common/extensions/permissions/chrome_api_permissions.cc) without a restriction on [requesting it later](https://developer.chrome.com/docs/extensions/reference/api/permissions). A Manifest V3 extension may supply a default page or choose one with [setOptions](https://developer.chrome.com/docs/extensions/reference/api/sidePanel#method-setOptions). Both extension pages and service workers can register listeners at startup. The browser checks the grant before handling a call, offering a menu item or delivering an event. Site Control and the Command Bar read current grants so an extension without a toolbar action can open its panel after review.

The panel tests use an unpacked notes extension and a local page. They cover declining a request, opening separate window and tab pages, giving up access from the extension, removing it in the browser, and permitting it again. Revocation clears pending gestures, paths and the icon-click preference. Closing hidden panels also destroys their Chromium views. A separate test checks that clicking a standalone extension returns to its options page once the panel permission is gone.

### 0.78.0 · Saving finished Captures

Arc 1.178.2 includes the Boolean preference `saveCaptureToLibrary` and a `saveToLibrary` field on a capture. The [Capture recording](https://github.com/crabrowser/cra/blob/main/docs/arc-reverse-engineering.md#capture-arc-1171-4-nov-2026-x-request-swift-metadata--strings--offline-arc-at-2x-120-fps-recordings) shows the Library row changing to a checkmark. The recording doesn't establish when Arc writes the file or how it handles subsequent edits. Here, turning on automatic saving requires explicit consent during a switch, in a standalone settings import or in More Settings. A checkmark in the menu covers the current image. Dismissing a finished selection or choosing an Easel commits one final PNG. Retake and opening the editor never trigger an automatic write.

[Desktop tests](../tests/e2e/captureLibrary.spec.ts) compare the file with the final bitmap, count the images in the Captures folder, check that an Easel can use the same local image and interrupt a write with an existing file in place of the folder. The normal manual Library action still saves immediately. The parent browser's choice does not carry into Incognito.

### 0.78.0 · Live Folders after creating a pull request

[Arc 1.38.0 on April 11, 2024](https://resources.arc.net/hc/en-us/articles/20498293324823-Arc-for-macOS-2024-2026-Release-Notes) describes creating a GitHub Live Folder automatically after opening a pull request. The 1.178.2 bundle still names `hasTurnedOffGithubLiveFolder`, a “Live Folder Created” introduction and an operation to reparent the pull request. Rebuilt asks before setting up public search and keeps imported folders offline until reconnected.

[Browser tests](../tests/e2e/pullCreation.spec.ts) serve local fixtures for GitHub’s compare form, a POST redirect to a new pull request and public search responses. They check the original page’s back stack, opt-out, delayed responses and the search cooldown. This verifies the specific redirect flow without submitting a live pull request. Other routes, private search, single sign-on and pull requests created through the CLI are outside this check.

### 0.78.0 · Copy a pull request number

The 1.178.2 sidebar menu names the operation `copyGithubPullRequestNumber` and contains the “Copy PR ” prefix. Rebuilt shows the number after that prefix and copies the decimal digits. The suffix, menu position and confirmation wording are approximations. The same action works for a single GitHub pull request tab, a sleeping Live Folder item and a saved offline card. It rechecks the target when the native menu closes.

### 0.78.0 · Graphics acceleration

[Arc 1.74.0 on December 19, 2024](https://resources.arc.net/hc/en-us/articles/20498293324823-Arc-for-macOS-2024-2026-Release-Notes) describes a video playback fix with acceleration off. [Chromium’s preference declarations](https://github.com/chromium/chromium/blob/main/chrome/common/pref_names.h) distinguish the user’s `hardware_acceleration_mode.enabled` from the previous launch. The switch reads only the explicit Boolean. It offers an optional reminder, then a separate action in the report.

[Desktop tests](../tests/e2e/graphics.spec.ts) change the preference, relaunch, check [Electron’s acceleration state](https://www.electronjs.org/docs/latest/api/app#appishardwareaccelerationenabled), and require four distinct presentation times from a VP8 clip in a web tab. They also cover reversing a pending choice from another window, a failed write, a managed launch and cancelling relaunch.

### 0.78.0 · Optional extension site restrictions

Chrome documents the [content settings API](https://developer.chrome.com/docs/extensions/reference/api/contentSettings) and the [optional permission request](https://developer.chrome.com/docs/extensions/reference/api/permissions). Rebuilt supports a subset of the API in a regular Profile. A user’s site denial takes priority over an extension’s exception.

[Page and worker tests](../tests/e2e/extensionContent.spec.ts) verify that declined access stays closed, a block can mute a running page, and removing the extension’s permission restores sound without changing the Profile. The [managed installation test](../tests/e2e/extensionPermissions.spec.ts) checks restart, disabling the extension, revocation while disabled, a version change and rollback.

### 0.78.0 · Localhost in the Command Bar

[Mixed-case localhost input](https://github.com/crabrowser/cra/issues/3082) already opened the local server. A DNS root dot could turn the same address into a search and an internationalized label before `.localhost` could choose HTTPS. The Command Bar now checks the host after Chromium’s URL normalization, including the [special-use suffix](https://www.rfc-editor.org/rfc/rfc6761#section-6.3). The path retains its case, as do the query and fragment. An explicit scheme still wins.

[The loopback test](../tests/e2e/secureConnections.spec.ts) opens `Bücher。LocalHost.` at the local server’s port, checks the complete address and looks for Developer Mode. [Address tests](../tests/unit/typedLinks.test.ts) check the selected command, suppression of online suggestions and the explicit port 443. Hostname choices remain separate from per-origin permissions.

### 0.78.0 · Optional extension commands

A page or worker can request [contextMenus](https://developer.chrome.com/docs/extensions/reference/api/contextMenus) if the publisher listed it as optional. Returning that permission retires open menu items, removes saved definitions and clears local callbacks. The next grant starts empty.

[The menu test](../tests/e2e/extensionMenus.spec.ts) holds a native command across removal and approval, then registers the same ID from another extension context. Only the new command delivers a link. [The restart test](../tests/e2e/extensionPermissions.spec.ts) restores a managed worker’s command after relaunch and removes it when the user withdraws the saved grant while the extension is disabled.

### 0.78.0 · Interrupted password and address imports

The protected window locks on focus loss, sleep and screen lock. An interruption between selecting the file and confirming an import now returns to the file choice for the same Profile. The window drops the file selection, typed passphrase and pending entries. A new review requires a fresh selection and unlock.

[The password test](../tests/e2e/savedData.spec.ts) changes focus during passphrase setup, locks a one-login preview, replaces the synthetic export and verifies that the new preview counts both logins. [The Switch test](../tests/e2e/arcSwitch.spec.ts) sends both a screen lock and a sleep event before selecting the matching Profile’s address file again.

### 0.78.0 · Settings toolbar artwork

In the [light Profiles capture](https://raw.githubusercontent.com/kKr1Xx/cra/pr-images/settings-window/arc-light-profiles.png), the centers of Profiles, Links and Shortcuts are at 99.93, 95.70 and 96.99 physical pixels from the top. They had been 1.59 to 1.90 pixels low on the Retina surface. The toolbar now positions the cells on whole points and adjusts the artwork inside each cell. The 1× toolbar uses vector strokes. On Retina displays it uses system symbols for General, Profiles, Links, Shortcuts and Advanced where available.

[The Settings test](../tests/e2e/settings.spec.ts) changes backing scale in the same window and measures position and weight for all eight icons. The 1× targets come from the 2× reference. We have no independent 1× Arc capture of that toolbar. The test allows half a physical pixel in each direction and 7% variation in weight.

### 0.79.0 · The Links icon across macOS versions

On [macOS 15](https://github.com/AndyTechCoder/arc/actions/runs/52626483745), the system symbol for Links had a solid title bar. At 2× its center was 1.21 physical pixels to the right of Arc’s and it used about 17% more ink. The measured outline with three dots now appears at both scales. In the [repeat capture](https://github.com/AndyTechCoder/arc/actions/runs/52636586969) it came within 0.1 physical pixels on each axis and 0.2% by weight. The test still checks the positions and weights of all eight icons.

### 0.79.0 · Extension tab openers

The [Chrome tabs API](https://developer.chrome.com/docs/extensions/reference/api/tabs#property-Tab-openerTabId) identifies the opening tab while it exists. In a separate Chrome for Testing 159 Profile with an unpacked extension and local web pages, a site link reported the opener in `onCreated`. With an explicit `tabs.create` request, the first event had no opener and the returned tab did. A self-reference, missing tab and cross-window parent failed. Updating a closed target also failed.

[The desktop checks](../tests/e2e/extensionOpeners.spec.ts) exercise both event paths, worker callbacks, changing the parent, pinning, duplication, closing and moving windows. A live pane’s ID belongs to one window and Profile. A Today tab keeps its Arc Back destination through intervening selections. A pin keeps its own history until unpinned. The extension relationship by itself sets neither `window.opener` nor the HTTP referrer.

### 0.79.0 · Following the page edge during ⌘S

The earlier estimate in 0.46.0 converted the average change in the sidebar pixels into distance. That measure includes content entering the frame. [Four 60 fps runs in each direction](https://github.com/crabrowser/cra/blob/main/docs/arc-parity.md#5-animations-and-styling) tracked the edge itself. On the first frame Arc had covered about 43% of the distance when hiding and 30% when showing. The earlier fit put both at 66%, a 52 pt difference on the way out at the default width.

Both movements still last 85 ms. Separate cubic curves fit the measured distances after each frame. The first four targets are 43%, 72%, 89%, 97% when hiding and 30%, 69%, 89%, 97% when showing. The [toggle test](../tests/e2e/sidebarScroll.spec.ts) samples the sidebar, all three window controls, the page frame and the native Chromium view at the start and through frame five. It also checks the return to native controls and the instant change with Reduce Motion. The [Library test](../tests/e2e/paging.spec.ts) uses the same native position check.

### 0.79.0 · Reconnect several local files after switching

Each restored local link starts with a filename. Only files chosen in the native picker are considered. [Matching](../src/main/arcSwitch/documentPlan.ts) compares names in Unicode NFC, retaining case and spaces. A name must occur once among the selected files and refer to just one pending document in the selected Profile. A pin and its saved home can share that document. A shared Favorite appears once even when the Profile has several Spaces.

The [review](../src/ui/setup/ReviewDocumentFiles.tsx) starts with no selection. A filtered Select All acts on all matching results, including those below the first 60. The [main process](../src/main/arcSwitch/reconnectFiles.ts) keeps filesystem paths out of the preview, checks the file identities again and rechecks the sidebar before saving. The grants belong to one Profile. A rejected edit removes its new grants. Original files remain in place.

[Unit checks](../tests/unit/reconnectFiles.test.ts) cover renamed Spaces, a lost or newly ambiguous link, Archive entries and stale selections. The [browser checks](../tests/e2e/arcSwitch.spec.ts) change a file while the review is open, cancel a review with Escape and restart before reading the chosen document. They also verify that reconnecting a file in a split leaves the selection unchanged and loads no local file.

### 0.79.0 · Return to the saved page of a local PDF

The existing local split fixture includes a PDF at `#page=3`. Preserve a single positive integer page destination with its filename in the switch receipt. Keep the path private and discard all other fragments. Both reconnection routes apply the page only to the same filename after Unicode normalization. A batch review becomes stale if that page changes before confirmation.

The restart regression builds a three-page PDF with different colors on each page. It checks Chromium’s rendered third page as well as the URL. The individual receipt check verifies the pin and home update without opening the split.

### 0.79.0 · Audio and video links to a moment or interval

The [normal play time notation](https://www.w3.org/TR/media-frags/#npttimedef) lets a link select an interval of a movie or sound. Import a single numeric `t` from local media links, with an optional `npt:` prefix and up to three decimal places. Store only millisecond values. A replacement with a different name, a reversed interval or a different kind of file never receives the time. Recheck both ends before applying a group of matches.

The file review test measures Chromium’s played range on a six-second WebM clip. Another test chooses a silent WAV from an individual pin and checks that playback starts at 12.75 seconds. This restores link destinations. It does not infer a position from viewing history.

### 0.79.0 · Cleared shortcuts and commands in a background Profile

[Chromium’s command service](https://github.com/chromium/chromium/blob/156.0.8078.159/chrome/browser/extensions/commands/command_service.cc#L674-L704) compares the saved suggestion, its `was_assigned` flag and the current binding. In Chrome for Testing 159.0.8154.107, clearing the toolbar action and a named command removed both active records. Their nonempty suggestions kept `was_assigned: true`. A command with no suggestion had that flag on a fresh install and an empty key. A global or unsupported Mac binding still counts as a current binding.

The [switch test](../tests/e2e/arcSwitch.spec.ts) reinstalls a newer package that dropped one old command and added another. The install review counts the cleared shortcut that still exists. `chrome.commands.getAll()` uses the caller’s Profile even if the foreground menu belongs to another. As in the Chrome fixture, an action without a suggested key appears first with an empty shortcut, followed by named commands in name order. The [extension manager test](../tests/e2e/extensionManager.spec.ts) checks both a worker callback and a page promise before editing, after reassignment and after clearing.

### 0.79.0 · Global extension keys after switching

Chromium’s [command service](https://github.com/chromium/chromium/blob/156.0.8078.159/chrome/browser/extensions/commands/command_service.cc#L245-L267) stores the Global flag on each binding. Switch offers reminders for named Mac commands as a separate opt-in. The verified package and Keyboard shortcuts show only matching commands. An unassigned command starts with its Scope disabled. Applying the key runs the existing shortcut conflict checks and keeps it local. Only a separate confirmation in that Profile enables Global scope.

The install check follows a Global key through a restart, a local assignment and dismissal. The approval check includes conflicts, cancellation, a busy system key, a successful registration and revocation.

### 0.79.0 · Storage in Site Settings

After a restart, a [test site](../tests/e2e/siteDetails.spec.ts) with a 64 KiB Cache Storage entry and no cookies showed only “0 cookies”. Chromium’s [Storage.getUsageAndQuota](https://chromedevtools.github.io/devtools-protocol/tot/Storage/#method-getUsageAndQuota) returned 66,048 bytes including overhead from a blank target in the same partition. The Settings tab and Peek now share this lookup and refresh when brought forward.

The restart check watches for website navigation, checks that the temporary view closes and verifies zero usage after deletion. A second check leaves a debugger on the original tab while comparing two Profiles.

The deletion check reproduced an 8 KiB file surviving a site data reset. `clearStorageData` needs the explicit [filesystem storage type](https://www.electronjs.org/docs/latest/api/session#sesclearstoragedataoptions) for origin-private storage. The test reopens the file after clearing cookies only, verifies it is gone after deleting site data and checks the same file on another host survived.

### 0.80.0 · IPv6 in the Command Bar

The [reported loopback address](https://github.com/crabrowser/cra/issues/3086) already opened as HTTP. A valid [mixed IPv6 and IPv4 literal](https://www.rfc-editor.org/rfc/rfc4291#section-2.2) with the same destination selected Search instead. The Command Bar leaves validation and normalization to the URL parser. [Tests](../tests/unit/typedLinks.test.ts) cover both fields, each partial address during typing, invalid pieces and an out-of-range port. The [browser check](../tests/e2e/secureConnections.spec.ts) visits a real loopback server and compares the case-sensitive path, query and fragment.

### 0.80.0 · Searches from extension tabs

[Chromium’s search handler](https://github.com/chromium/chromium/blob/156.0.8078.159/chrome/browser/extensions/api/search/search_api.cc#L110-L135) uses the requesting document when that document belongs to a tab. In a separate Chrome for Testing 159 session with a loopback proxy, both a current-tab and a new-tab request used the issuing window even when a different window had focus.

The [two-window tests](../tests/e2e/extensionTabs.spec.ts) previously put both results in the front window. The issuing page now keeps each search in its own window. A service worker or standalone options page continues to use the active tab in the selected Profile.

Opening an ordinary website in the same pane as a bundled extension page replaces the underlying Chromium view. Arc Rebuilt keeps the sidebar and pin identities. Where the Chrome sample kept its tab ID, Rebuilt issues a new Chromium ID and reports both IDs through [tabs.onReplaced](https://developer.chrome.com/docs/extensions/reference/api/tabs#event-onReplaced). The background pin test checks that the original page stays active and the website has no extension tabs API.

### 0.80.0 · Optional search permission

[Chromium](https://github.com/chromium/chromium/blob/156.0.8078.159/chrome/common/extensions/permissions/chrome_api_permissions.cc#L117-L118) permits an extension to request `search` at runtime. In Chrome for Testing 159, both a bundled page and its worker reported `chrome.search` as undefined before the grant. With the permission declared at installation, both reported a query function.

The [optional permission test](../tests/e2e/extensionTabs.spec.ts) cancels the request, approves it, uses a local search provider from both contexts and revokes access. Saved function references must fail in both contexts until the user grants access again. The managed package check repeats the namespace check after a restart.

### 0.80.0 · Extension commands in a background window

In Chrome for Testing 159, an extension page behind another tab saw the selected tab’s 125% zoom in that window. The front window stayed at 150% even after the extension changed the first tab to 175%. Highlighting tabs and moving a tab or group to `WINDOW_ID_CURRENT` used the extension’s own window. The [Chromium tab handlers](https://github.com/chromium/chromium/blob/156.0.8078.159/chrome/browser/extensions/api/tabs/tabs_api.cc) also use the selected page of that window for Reload and language detection.

The [two-window tests](../tests/e2e/extensionWindows.spec.ts) originally read 150% and an unknown language for the French tab. Back left its history unchanged and the two selection commands failed. The browser now resolves the containing window when the extension issues the request, before any wait for sidebar changes. Explicit live tab IDs still work across windows within the same Profile. A [capture test](../tests/e2e/extensionCapture.spec.ts) verifies that an implicit request in a background window leaves the foreground page’s recent capture choice available.

For Back and Forward at the end of history, Chrome 159 uses the same error text in both directions. [Navigation tests](../tests/e2e/extensionNavigation.spec.ts) also cover a missing tab in an extension worker and an options page. A callback receives no arguments and can inspect `runtime.lastError` while it runs. A Promise rejects with the message.

### 0.80.0 · Switches in Settings

In the [Advanced](https://raw.githubusercontent.com/kKr1Xx/cra/pr-images/settings-window/arc-light-advanced.png), [General](https://raw.githubusercontent.com/kKr1Xx/cra/pr-images/settings-window/arc-light-general.png) and [Links](https://raw.githubusercontent.com/kKr1Xx/cra/pr-images/settings-window/arc-light-links.png) Retina captures, the 42 × 26 pixel thumb is three pixels from the top and the active end of the track. Chromium had rounded both 1.5 pt insets up to 2 pt. The switch now positions the last half point during paint and keeps the slide separate.

Across six light and dark samples the mean absolute difference per sRGB channel fell from 9.1–17.2 to 1.1–2.1 levels out of 255 on the Linux renderer. The largest differences are still at the antialiased edges. The [Settings test](../tests/e2e/settings.spec.ts) samples the painted thumb and track in each pane, compares their colors and measures both centerlines. The 1× geometry is derived from the Retina measurements. A custom desktop accent overrides the blue tones.

### 0.80.0 · Dismissing a Settings sheet

The [Settings recordings](https://github.com/crabrowser/cra/blob/main/docs/arc-reverse-engineering.md#L2308) time opening at about 240 ms and dismissal at about 210 ms. The sheet and the dimmed window start closing from their current positions and opacity, even when Escape interrupts the opening. The seven-point lift and ease-in curve follow the Previews sheet here and remain estimates. Switching panes still takes one frame.

The [tests](../tests/e2e/settings.spec.ts) interrupt Air Traffic Control 85 ms into its opening, inspect both layers at the start and midpoint of dismissal and press Escape again. A separate check exercises the native dialog backdrop in Previews. In both cases the window stays open and focus returns to the original button. Reduce Motion skips the exit. A recovery key and the final confirmation for a deleted Profile leave immediately.

### 0.80.0 · Extension requests to close tabs and windows

In Chrome for Testing 159.0.8154.107, a [tabs.remove](https://developer.chrome.com/docs/extensions/reference/api/tabs#method-remove) request with three live IDs and one stale ID closed only the tabs before the stale ID. A repeated ID had the same effect. A malformed array closed nothing, an empty array succeeded, and [windows.remove](https://developer.chrome.com/docs/extensions/reference/api/windows#method-remove) rejected both an omitted ID and the current-window sentinel.

The [tests](../tests/e2e/extensionRemoval.spec.ts) originally lost both tabs after the missing ID. They now check the survivors, the error sent to a page and a service worker, and the zero-argument completion callback. A request still goes through the normal [draft review](../tests/e2e/extensionTabs.spec.ts), so the page can ask before leaving and a cancelled close keeps the same tab ID.

### 0.80.0 · Validating a tab update

In Chrome for Testing 159 an extension can still activate a tab with the older `selected` property. When both properties appear, [active](https://developer.chrome.com/docs/extensions/reference/api/tabs#method-update) takes precedence. Passing `undefined` for the optional ID and a properties object in the second position updates the current tab.

A [test extension](../tests/e2e/extensionTabs.spec.ts) passed `pinned: true` together with a malformed property. The tab used to become pinned. The browser now checks the full request before touching the tab or selection. The same test checks both spellings of the active flag from the page and its background worker.

### 0.81.0 · Recovering a dated Archive

The Mac app’s `yyyy-MM-dd-HH-mm-ss-SSS` timestamp is also recognized for files named after `StorableArchiveItems.json` or the older `StorableArchive.json`. Availability varies by source folder. The chooser only appears when it finds dated files. It lists up to 24 and reads a selected file up to 96 MiB. These limits and the recovery controls are choices in Arc Rebuilt.

The current Archive can be empty, missing or damaged without triggering automatic recovery. Selecting a dated copy leaves the sidebar selection intact, keeps archived tabs off by default and requires a destination for each group. A synthetic switch changes both versions, tries an unreadable copy and checks that only the chosen group appears after relaunch. Separate tests check reused Space and Note identifiers, private entries and the receipt left after removing a Profile.

Before assigning an Archive group, the person switching can inspect eight labels, sites or types and dates at a time. Review shares a single open disclosure and a single outstanding request with the pin visits list. The scan limits this read to groups that have a destination menu. A dated switch test pages through ten Little Arc entries, changes only the destination of a different group and checks the result after relaunch.

### 0.81.0 · Launch after an interrupted switch

Run `npm run test:switch -- limits --keyed --review --review-archive` to compare sidebar versions while keeping a dated Archive selected. The test checks the first and last pages of a 120,000-item Archive and rejects a different preview identifier. The Linux run restored the oldest of 12,000 folders with all nine children after relaunch. It also checked a million visits, 8,801 download records, the receipt and hashes of the source files.

Add `--interrupt` to stop after staging history. The test closes the database without publishing or cancelling, reopens it and runs the same recovery as the desktop app. On this Linux host the original single delete held the event loop for 5.55 seconds. With the new batches, recovery first yielded at 4.9 ms. It completed in 6.32 seconds while a 5 ms timer fired 1,107 times. Its 95th percentile gap was 7.2 ms and the longest gap was 48.1 ms. These are local samples.

Recovery removes shared downloads, settings and captures before the first window can use them. Remaining history belongs to unpublished Profile IDs. Another switch can scan during this cleanup, but waits to claim the journal. Tests interrupt cleanup again, add a visit to a live Profile between batches and verify a second recovery. A published sidebar keeps its visits and recovers its report.

### 0.81.0 · Command Bar scrolling

In [the Arc recording](https://github.com/crabrowser/cra/issues/805) five history wraps cover ten row pitches each. Matching horizontal edges of the labels between consecutive frames separates travel from changes in the selected color. In one upward pass the offsets from the bottom are 91.5, 209.5, 338, 395.5, 443.5 and 496.5 pt. In the opposite direction the offsets are 106, 164, 228, 293, 355 and 485 pt. The recording repeats and skips frames.

Those positions fit a 200 ms half cosine sampled at about 60 Hz. The middle steps measure 64–65.5 pt. The first moving frame lands about 39–61 ms into the curve. The implementation uses a two-frame lead, interpolates the first visible frame and leaves a single row at 16 ms. The timing for intermediate distances is an estimate. With a separate starting alignment for each direction the [curve test](../tests/unit/commandActions.test.ts) matches the twelve positions above within one point.

Holding Down changes the active result while the list is still traveling. As long as the target stays at the same end, a selection change keeps the original animation clock. The [desktop check](../tests/e2e/commandEditing.spec.ts) samples both runs every 32 ms, interrupts a wrap with a wheel event and checks Reduce Motion.

### 0.81.0 · A second close in Recent Tabs

The [120 Hz recording](https://github.com/crabrowser/cra/issues/2473) shows a single close. For overlapping closes we keep the measured trajectory on a card that stays in its slot. A card moving into another slot starts the next slide at its current translation plus the distance between slots. The next preview entering from the right follows the trailing card.

The [seven-tab test](../tests/e2e/switcher.spec.ts) freezes the first slide after 25 ms and closes a different card. At the standard 182 pt pitch the earlier preview still has 116.75 pt left. The later previews start with 298.75 pt left. Turning on Reduce Motion during that slide settles the images and labels immediately. The exact timing of repeated closes in Arc remains unverified.

### 0.81.0 · Moving a live group between windows

The [tabGroups.move documentation](https://developer.chrome.com/docs/extensions/reference/api/tabGroups#method-move) describes a destination index and an optional window. In Chrome for Testing 159.0.8154.107 on Linux a two-tab group kept its numeric ID, title, color and disclosure through a round trip. The extension received removal in the first window, then creation and update in the second. Moving a background group left the destination’s active page selected. Moving a group containing the selected tab selected that same tab in the destination. Chrome rejected insertion among pins and inside a different group, including on a second move within one window.

[Browser tests](../tests/e2e/extensionGroupMove.spec.ts) check those cases with live drafts. Each pane must be able to move without a reload. A group can leave a Blank Window and become a regular sidebar group. In two regular windows it stays in the same workspace. Opening one member in another window first gives each window its own extension group ID and prevents either half from moving alone. A two-pane check tries a destination using a different Profile, verifies both IDs stayed behind and retries after switching back. These transfer rules adapt Chromium’s behavior to Arc’s shared sidebar. Cross-window events in the original Arc app have not been independently measured.

### 0.81.0 · Library icon motion

The six Library animation resources in the two Mac downloads (1.177.0 and 1.178.2) matched. I rendered each reference with a local SVG animation player and each [independent drawing](../src/ui/library/RailIcon.tsx) with its own [motion timing](../src/shared/libraryMotion.ts). The comparison uses Chrome for Testing 159, fixed foreground and paper colors, a solid background and a 28 pt tile icon. It includes frames 1 through 35 for five selections and 1 through 45 for Boosts. A separate check renders the inactive drawings with transparent paper.

Mean absolute difference per RGB channel, on a 0–255 scale, over the whole selected icon including the background

| Icon           | Previous 1× | Updated 1× | Previous 2× | Updated 2× |
| -------------- | ----------: | ---------: | ----------: | ---------: |
| Media          |        5.11 |       4.20 |        3.40 |       2.27 |
| Downloads      |        4.12 |       3.33 |        1.97 |       1.35 |
| Easels         |        3.93 |       2.82 |        3.88 |       2.08 |
| Spaces         |        4.43 |       3.30 |        3.63 |       2.11 |
| Boosts         |       11.67 |       4.69 |       11.16 |       3.20 |
| Archived Tabs  |        4.69 |       4.22 |        3.49 |       2.45 |
| All 220 frames |        5.93 |       3.80 |        4.89 |       2.29 |

The original photo and card corners have a smooth transition to the flat sides. In the 128-unit drawing, the rear card tilts about 18.9° at rest. The Downloads arrowhead narrows 2.5 units by frame 11 and regains its width by frame 21. The shaft continues to lengthen through frame 35. The brush turns around the hole near (18.25, 109.5). Its bristles bend from frame 22 to 27 and straighten by 43, independently of the gap in the tile. The Archive slot bends down 2.56 units at frame 11. It is a single stroke throughout.

The [timeline test](../tests/unit/libraryMotion.test.ts) checks these positions. The [browser test](../tests/e2e/libraryRail.spec.ts) holds actual intermediate frames, checks the opening through the brush handle with transparent paper and enables Reduce Motion during a selection. The measurements compare isolated icons. Arc’s native compositing and antialiasing can still differ on a Mac.

### 0.82.0 · Group order and color in extension requests

In Chrome for Testing 159.0.8154.107 on Linux, adding tabs from both sides of a group kept each on its original side, even with the IDs in reverse order. A new group made from part of another group landed after the remaining members. Removing the second and fifth members of a six-tab group placed them on opposite sides.

[Chromium's tab strip](https://github.com/chromium/chromium/blob/156.0.8078.159/chrome/browser/ui/tabs/tab_strip_model.cc) distinguishes creating a group from joining one. [SeparateTabsByVisualPosition](https://github.com/chromium/chromium/blob/156.0.8078.159/components/tabs/impl/tab_group_tab_collection.cc) counts a split as one child and sends a middle item to the right. [The ordering tests](../tests/unit/extensionGroups.test.ts) exercise all nonempty subsets of groups with five and six rows.

In an empty window, eleven successive groups used blue, purple, pink, red, orange, yellow, green, cyan, grey, blue and purple. A creation event was followed by an update with the initial color. The bridge follows [Chromium’s least-used color rule](https://github.com/chromium/chromium/blob/156.0.8078.159/chrome/browser/ui/tabs/tab_group_model.cc) over the live groups in the destination window. These are compatibility checks against Chrome. The precise initial color in Arc’s own extension bridge remains unverified.

### 0.82.0 · Gathering live tabs

[Chrome’s grouping implementation](https://github.com/chromium/chromium/blob/156.0.8078.159/chrome/browser/extensions/api/tabs/tabs_api.cc) resolves a destination and checks all the IDs before bringing over the tabs. Chrome for Testing 159 left the destination selected even when the moved tab was active. A request from a tab in a background window used that window. Adding to an existing group used the group's window.

[The desktop tests](../tests/e2e/extensionGroupMove.spec.ts) type into both windows and immediately rename and fold the newly created group. Listeners see the color and disclosure together. Another request interleaves tabs from two Blank Windows without the metadata permission. The [transfer](../src/main/liveTabs.ts) checks the selected rows, each pane’s Profile, URL and native view, then stages the sidebar changes together. An invalid ID or a Profile mismatch leaves the original tabs in place. Pins and sleeping panes cannot be gathered this way.

The [paste check](../tests/e2e/pastedAddresses.spec.ts) uses the system clipboard and a local suggestion service. A search phrase reaches the service. An address with spaces in a path or search parameter stays local until navigation, including when pasted over a selection with ⌘L.

### 0.82.0 · Recovering a Space with unclear ownership

The guided switch can keep a readable Space whose stored Profile fields disagree. The preview lists it separately, unchecked. Selecting a different sidebar snapshot clears those selections. Each recovered Space gets a new Profile with no assumed connection to a source directory. Pages stay asleep. Known Profiles take priority within the sidebar limits.

The transfer tests use conflicting identifiers, an unreadable owner, a private window, a split with 40/60 pane widths, local and extension links, a nested folder and 30,002 links at the import boundary. Verify both a sidebar without readable Profiles and a mixed switch with ordinary Profiles. Check the original files, sidebar order, theme, source isolation and the saved receipt again after relaunch. Only matched Profiles participate in the receipt’s follow-up reviews for contact data, Notes, Easels and document files.

### 0.82.0 · Split rows in the sidebar

The [close-button measurements](https://github.com/crabrowser/cra/blob/main/docs/arc-reverse-engineering.md#closing-and-pinned-tabs-recorded-arc-1171-3-nov-2026-github-139) put a single 24 pt control six points from the trailing edge. In a hovered pinned split, the final pane ends five points before the minus. Arc uses a 14 × 2 pt stroke. The [pane observations](https://github.com/crabrowser/cra/blob/main/docs/arc-reverse-engineering.md#sidebar-corner-curves-arc-11770-15-dec-2026) show separate circular corners and a two-point inset around each close button on an active Today split.

The [desktop checks](../tests/e2e/splitLayout.spec.ts) resize the field inside the row for each of the 337 whole-point sidebar widths. Check all 3,033 pane rectangles and close controls at 1× and 2×. The initial layout left 2,016 rectangles on fractional device pixels at 1× and 1,344 at 2×. At 228 pt Chromium already rounded the visible fills to within one color level of the aligned version. Check keyboard focus at minimum width separately. The original close controls drew over all seven favicons on three- and four-pane rows.

### 0.82.0 · Separating a pane from the sidebar

Arc’s `option-click-split-tab-close-button-to-unsplit-enabled` setting and [split child controls](https://github.com/crabrowser/cra/blob/main/docs/arc-reverse-engineering.md#closing-vs-removing-pinned-tabs-arc-1170-27-oct-2026-field-metadata--live-hover-recordings) distinguish this action from archiving. On the active Today split, hold Option over a pane’s × to see **Separate from Split View**. Release it to restore **Archive this item**.

The [interaction test](../tests/e2e/splitLayout.spec.ts) changes modifiers with focus still in the page. Option-click moves the indicated page into a separate live tab, using the same focus behavior as the menu action. Its unfinished form survives, the other two pages stay together in their original order, and a subsequent plain click archives one of them.

### 0.82.0 · OpenSearch shortcuts in an Arc Profile

Chromium’s [TemplateURLRef parser](https://github.com/chromium/chromium/blob/156.0.8078.159/components/search_engines/template_url.cc#L791-L935) treats a trailing question mark differently across OpenSearch fields. Search terms, the application language and the input encoding still receive values. Optional count, starting index, starting page and output encoding become empty. Required values default to 10, 1, 1 and UTF-8 respectively.

The switch resolves these fields consistently in Web Data and Profile preferences. The [shortcut tests](../tests/unit/searchProvider.test.ts) exercise a repeated query in the path and query string, accented text and attempts to change the receiving site. The [switch tests](../tests/e2e/arcSwitch.spec.ts) verify a single reviewed provider after restart. The preview and receipt count skipped rows by Profile without showing their private text. POST bodies stay in the source database.

### 0.83.0 · Audio in a split row

A [playing tab in Arc](https://github.com/crabrowser/cra/blob/main/docs/arc-reverse-engineering.md#solid-themes-list-scroller-now-playing-many-spaces-arc-1171-31-oct-2026-offline-arc-issues-28-3033) reserves 17.5 pt for the speaker glyph. The 24 pt control extends past that slot. In a split, two 24 pt controls need a 48 pt chip even with no inset. The [desktop check](../tests/e2e/musicFavorite.spec.ts) plays a local audio file and measures both targets at each sidebar width from 164 to 500 pt. Before this change the three-pane row could overlap by 0.75 pt and the four-pane row clipped the speaker.

Our layout shares the extra space up to a 2 pt inset on each side. At narrower widths the archive control takes pointer priority and the speaker remains reachable by keyboard, including with the pointer still over the row. When a pin has a single trailing minus button, the speaker centers in a tight chip. The test mutes and unmutes the playing pane and checks that the active page stays put.

### 0.83.0 · Search after reinstalling an extension

Chromium’s [settings override handler](https://github.com/chromium/chromium/blob/156.0.8078.159/chrome/browser/extensions/api/settings_overrides/settings_overrides_api.cc#L61-L127) converts the extension’s search URL to a TemplateURL. The [OpenSearch parser](../src/main/openSearch.ts) now serves the saved Arc manifest, the freshly fetched package and the installed copy. Extension offers still require a fixed HTTPS recipient, an OpenSearch term field and a compatible GET. The browser ignores installation parameters, homepages and suggestion URLs.

The [switch test](../tests/e2e/arcSwitch.spec.ts) changes the destination between the saved and current package. Only the current destination is offered. A [reload and restart check](../tests/e2e/extensionSearch.spec.ts) changes a required field to an optional one at the same origin. If that changes the resolved URL, the extension loses its previous approval.

### 0.83.0 · Unloading an extension tab

Chromium’s [tabs.discard implementation](https://github.com/chromium/chromium/blob/156.0.8078.159/chrome/browser/extensions/api/tabs/tabs_api.cc#L4346-L4414) can choose an inactive page or target a particular ID. In a local Chrome for Testing 159 window the replacement had a new ID, the same index, URL, group, title and pin state, and an unloaded status. The extension received `tabs.onReplaced` followed by `tabs.onUpdated`. Selecting it kept that replacement ID. An explicit request could override `autoDiscardable: false`.

Arc Rebuilt keeps the selected tab and every visible split pane live even for explicit requests. It also checks the same edited forms and POST responses that Memory Saver protects, plus the Profile’s site exceptions. The [desktop checks](../tests/e2e/extensionDiscard.spec.ts) verify that the old document closes and the replacement has no URL loaded. They exercise worker callbacks with restricted metadata, duplicate requests, the last tab in a group, direct searches, window transfers, reload, Back, audio, user input and Profile boundaries.

### 0.83.0 · Returning to Today sites after switching

[Dia’s Arc import guide](https://resources.arc.net/hc/en-us/articles/44413129117591-Move-from-Arc-to-Dia) describes transferring cookies so users can stay signed in. Arc Rebuilt keeps sessions in the source app. **Sign in to websites** offers a local review of HTTPS homepages. Today is optional and a duplicate in Favorites or Pinned Tabs uses the saved home.

The [switch tests](../tests/e2e/arcSwitch.spec.ts) record synthetic requests in two separate Profile sessions. Expanding, searching, checking and changing the destination Space make no requests. Opening two sites loads only the first selected origin. Its path, query and fragment stay out of the request. The source file and the two original Today tabs stay unchanged.

### 0.83.0 · Making room for a split

In the [Arc 1.177 recording](https://github.com/user-attachments/assets/d647642c-1492-41d3-b1ea-43ba5bca1b5a) linked from [the drag comparison](https://github.com/crabrowser/cra/issues/1828), the two live pages at 78.61 s have a divider at x = 960. As the pointer opens an interior slot, the left edge of that divider moves through 932, 890, 854, 828, 776, 754, 740, 728, 726 and 724 pt. Over ten openings and reversals between 77.34 and 84.63 s, 200 ms with CSS ease-out gave a mean absolute edge error of 2.23% of travel after aligning the start of each sample.

The [gesture tests](../tests/e2e/splitDrop.spec.ts) freeze the transition while the web pages continue to run. They check the live viewport sizes, 10 pt gutters, two simultaneous empty slots, changing axis, Reduce Motion and reversing twice before a drop. Reopening a partly closed gap previously misplaced the outline by 84.09 pt in the 786 pt browser area. The new motion starts at the two visible page edges.

### 0.84.0 · Local addresses in the Command Bar

For the local network examples in [2957](https://github.com/crabrowser/cra/issues/2957) and [2958](https://github.com/crabrowser/cra/issues/2958), I compared the address field in Chrome for Testing 159.0.8154.107 with the Command Bar. The test intercepted synthetic requests in a temporary profile. `foo.local`, `news.local:8020/x`, `foo.local:443/admin` and `coffee.lan:4500/admin` used HTTP. A first visit to a plain `.lan` name without a port keeps Arc Rebuilt’s previous HTTPS default so the name stays out of web search. These are Chromium comparisons. Arc’s corresponding suggestions still need a native side-by-side check.

The [address tests](../tests/unit/typedLinks.test.ts) cover IDNA dots, explicit schemes, root dots, port preservation and unrelated public names. Strict HTTPS still upgrades these device requests. The [desktop tests](../tests/e2e/searchProvider.spec.ts) record both page and suggestion requests with online suggestions enabled. In the previous build a pause on each of three completed local names sent all three prefixes. The Command Bar now waits for this Profile’s local matches, withholds each prefix and still sends an unrelated search to the test provider.

The same Chromium session opened `forum/topic` over HTTP after visiting `http://forum/`. It used HTTPS for `securebox/today` after a visit to `https://securebox/`. In Arc Rebuilt, a successful visit can resolve a single-label name in that Profile. The destination uses the typed path, query and fragment. If both schemes have worked, HTTPS wins. Arc Rebuilt also retains a previous HTTPS origin for a new path on a local device. This is a security choice. Chrome used HTTP for `studio.local/dash` after visiting `https://studio.local/`.

The [reader](../src/main/historySearch.ts) checks the exact origin in the existing History index. At 128 or more failure rows under one of the eligible origins, it checks for a successful visit on the background thread. In a synthetic million-visit library with another 25,000 failed URLs on one host, the check previously occupied the main connection for 19–26 ms. Handing off the same case took 0.051 ms at the 95th percentile over 1,000 in-memory probes on Linux. That figure excludes the background read and page load.

The [tests](../tests/e2e/searchProvider.spec.ts) send a paste and Return in one renderer turn before any IPC reply, then check every page and provider request. They also cover cancellation, explicit searches, Little Arc and deletion of the only successful visit among 140 failures.

### 0.84.0 · The floating Split View card

The light card in Arc’s bundled `split_view.mp4` at 2.68 s covers about 291 × 469 pixels at 1.875×, or 155 × 250 pt. The proposed pane is 388 × 620 pt. In the [dark recording](https://github.com/user-attachments/assets/d647642c-1492-41d3-b1ea-43ba5bca1b5a) at 77.76 s it measures 107 × 250 pt for a third pane of 460 × 1,078 pt. It stays that size as the pointer crosses from Insert to Replace. For these sizes the short edge fits the pane’s aspect ratio up to 40% of its short edge. The rule for other aspect ratios, including stacked panes, is inferred. A 64 pt minimum leaves room for a favicon and a line of text in very thin splits.

Both recordings leave 24 pt between the 16 pt favicon and the title. The five lines of the light title and three lines of the dark title each have a 16 pt pitch. On the [Mac test host](https://github.com/AndyTechCoder/arc/actions/runs/52687548443), “VictorKildahl” measured 83.83 pt and the trailing slash brought it to 88.11 pt. Testing insets at quarter-point intervals put the matching range at 9.5 to 11.5 pt on both sides. The 11 pt inset leaves 85 pt. The tests compare the rendered words on each line with the two recordings. Corner fits to the two recordings put the nominal continuous radius near 20 pt. Of 70 corner variants rendered at both scales, the 20.25 pt curve gave the smallest combined corner difference. Of 75 shadow variants, a 20 pt blur at 25% black, 3 pt below the card, most closely matched the light recording’s edge profiles.

The card and the row stretch around the original grab point as they crossfade. A 300 ms ease-out approximates the heights sampled in the dark recording at 22.6 ms intervals. The panes below take 200 ms. The [desktop tests](../tests/e2e/splitDrop.spec.ts) freeze both faces halfway through the lift, move the pointer, reverse at the seam and switch on Reduce Motion. They also check the two card sizes, the offset of an off-center grip, the icon and the title in light and dark Spaces.

### 0.84.0 · Moving several tabs with an extension

I tested a local Manifest V3 extension in Chrome for Testing 159.0.8154.107. Starting with A B C D E F, moving A and B to index 2 first gives B C A D E F. Chrome inserts B at 3 and ends at C A D B E F. The reply contains positions 2 and 3. A later `tabs.query` puts A at 1. When a pin reaches the end of the pinned section, Chrome uses that actual position to calculate the next insertion. A request containing one ID returns a single tab even when the caller supplied a list.

The [planner](../src/shared/extensionMove.ts) matched 1,426 synthetic same-window comparisons covering returned indices, group membership, tab order and the sequence of moves and group changes. The [desktop tests](../tests/e2e/extensionTabs.spec.ts) also exercise event delivery, Undo and a live draft. Each changed group appears in `tabs.onUpdated` immediately before the corresponding `tabs.onMoved`. The sidebar commits the resulting order once. If a tab or affected group has moved before the sidebar receives the request, it can reject the edit. The planner checks the entire request first. Chrome can leave earlier tabs moved if a later ID is invalid.

Tabs stay in their own Space, section and folder. Sleeping rows do not count as slots. A split has one slot per live document, but a move that names both panes only moves the row once. The [unit checks](../tests/unit/extensionMove.test.ts) cover these cases, changes in another window and collapsing a long reorder into one undoable list change.

### 0.84.0 · Moving live tabs between windows

With a destination window, [tabs.move](https://developer.chrome.com/docs/extensions/reference/api/tabs#method-move) can interleave tabs from several senders with tabs already at the destination. The receiving window keeps its active page. If the sending window loses its active page, the next page in that group takes priority. At the end of the group, the previous member takes precedence over an unrelated neighbor. Without a group, the page to the right takes priority, then the page to the left. The sender stays in its current Space.

In Chrome for Testing 159.0.8154.107, moving a grouped tab into another window at the middle of a group failed. At a permitted gap it left its previous group. Its group change came before detachment and a replacement selection came before attachment. In a separate check, omitting `windowId` reordered tabs in place across three windows. The index passed on to the next window followed the actual position reached in the previous one.

I compared the [placement and departure rules](../src/shared/extensionMove.ts) with 505 synthetic requests in three windows. They matched the destination order, intermediate positions, group changes, movement and selection events for successful moves and rejected all 53 group interruptions. The [desktop checks](../tests/e2e/extensionWindowMove.spec.ts) exercise live documents, duplicate IDs, immediate queries, failed preflight and moves within and between windows. Arc Rebuilt checks all requested tabs and stages every arriving view before changing any window. A transfer cannot move a pin or part of a split into another window. A local reorder across several windows commits each consecutive run in a window independently.

### 0.84.0 · Fonts by writing system

A local extension in Chrome for Testing 159.0.8154.107 set, read and cleared a family for each script in the [fontSettings schema](https://github.com/chromium/chromium/blob/main/chrome/common/extensions/api/font_settings.json). All 153 codes worked, including `Zyyy` for common text. [The switch](../src/main/arcSwitch/profiles.ts) reads the same codes under each of the seven families. An extension override only owns the family and writing system it sets. Clearing the last such choice still sends a change event. Platform defaults may differ when a script has no explicit choice.

In Electron 45.8.2, [Page.setFontFamilies](https://chromedevtools.github.io/devtools-protocol/tot/Page/#method-setFontFamilies) accepted 98 of the 152 other codes. Including one unsupported code caused the entire command to fail. The [mapping](../src/shared/pageFonts.ts) keeps all 152 and filters just before applying them. **Customize fonts** identifies saved choices the renderer cannot use. The switch leaves the originals in Arc.

The [tab](../src/main/pageFonts.ts) applies its snapshot when the main document finishes loading. Earlier changes could disappear during navigation. The choice can take effect after first paint. Pages with an attached debugger, separate frame processes and documents outside HTTP and HTTPS may keep their usual defaults. The [switch test](../tests/e2e/arcSwitch.spec.ts) compares text widths for English, Russian, Japanese and both forms of Chinese against explicit font names after restart, navigation, reload and a change to the Cyrillic choice.

### 0.85.0 · Full-screen Incognito

The second [Mac screenshot in the Incognito discussion](https://github.com/crabrowser/cra/issues/1702#issuecomment-7755306713) shows Arc over 3,444 × 2,168 usable pixels. At 2×, the New Tab row spans x = 13–261 and y = 88–124 pt. The badge spans approximately 19–102 pt with its eye near x = 34. This puts its left edge four points farther left than the earlier estimate from the cropped clip. The empty page reaches the edges of the window and carries the address divider directly below the 32 pt toolbar.

Converting the screenshot’s display profile to sRGB gives #26272A for the empty page, #3D3E42 for New Tab, #171718 for the Command Bar and #4148D7 for its selected row. A [full-screen desktop test](../tests/e2e/incognito.spec.ts) switches appearance, opens the bar from the empty address strip, and dismisses it without creating a tab. At 2×, the four color samples matched on the Linux test display. The selected tab in a docked window still uses the quieter fill from the earlier clip. This comparison excludes the OS full-screen reminder and the original browser’s migration banner.

[Back and Forward lists](../tests/e2e/historyMenu.spec.ts) now have a scroll containment check. A 406 pt tall window leaves room for only part of the list. Repeated wheel movement at both ends leaves the selected document 800 pixels down the same page. This exercises the toolbar menu over a live view. A horizontal swipe still uses the separate [Chromium-style history indicator](../src/ui/browser/historySwipe.ts).

### 0.85.0 · Window buttons after full screen

[Electron’s Mac window](https://github.com/electron/electron/blob/v45.8.2/shell/browser/native_window_mac.mm) hides its controls while leaving full screen and respects the last visibility request on return. A probe on a virtual Linux display timed the main process request relative to the first animation frame at the sidebar toggle’s docked position (x = 77 pt). On four exits the request arrived 3–10 ms before that frame. Waiting through the first frame kept it behind the move on eight repeats. The [Mac test](../tests/e2e/windowButtons.spec.ts) times the real window method and checks five points on each native button after the transition. A frame timestamp alone cannot establish what was visible during a physical monitor refresh.

### 0.85.0 · Reusing the selected Profile for address review

The [switch worker](../src/main/arcSwitch/worker.ts) retains an in-memory identity for the selected Profile’s `Web Data` file. That database can contain both site search shortcuts and addresses. The initial switch only queries the shortcuts. [Address review](../src/main/addressImport.ts) stays in the protected saved data flow after a separate choice and unlock.

The [fixture](../tests/e2e/arcSwitch.spec.ts) switches two Profiles, blocks a manual choice from the wrong one, then disables the file picker to exercise **Use Switch Copy**. It checks the screen lock, cancellation, app restart, replacement with identical bytes and a newly pending write. The [file checks](../tests/unit/addressImport.test.ts) cover replaced folders and links as well. The address and passphrase in these checks are synthetic.

### 0.85.0 · The default Space in front and behind

[Two captures](https://github.com/crabrowser/cra/issues/1401#issuecomment-7638256506) of [Arc 1.177](https://github.com/crabrowser/cra/issues/1401#issuecomment-7651442886) give four sRGB samples at x = 150 pt on a 1280 × 800 window. They agree within one level. Using the stored #C8CAFF and #FFE5E5, a 45° Oklab ramp reaching the second color at 76% and a single neutral background gives a fitted color weight of 0.501 and background level 232.4. The [default theme](../src/shared/themes.ts) uses the Light half’s intensity (0.5) on 233. On losing focus the same layer adds 12.5. Dark’s 80% setting leaves 37% of the neutral material showing, so changing its level from 96 to 24 takes away 26.6. Both match the [two focus states](https://github.com/crabrowser/cra/issues/1401#issuecomment-7567384644). Custom translucent colors retain their own materials.

The top window in [this 2× capture](https://github.com/crabrowser/cra/issues/1401#issuecomment-7534224017) has a 639 × 420 pt interior at (50, 50) px. After mapping the embedded display profile to sRGB, I compared the empty card and sidebar at equal x + y to cancel the Space gradient. Six offsets put the white layer at 65.85–66.40%. The former 80% washed away too much of the color. With 66%, the inactive card’s 727 × 461 px interior at (465, 165) relative to the window had a per-channel RMS difference of 0.57 and a clear 310 × 291 px sidebar patch at (28, 403) had 0.79. These are isolated background patches on a virtual 2× display, excluding the toolbar, controls, shadow, text and banner.

[Window checks](../tests/e2e/themeTexture.spec.ts) compare the four Light samples, the top Dark sample, the card, both focus shifts and the return to the original colors. The [import check](../tests/unit/arcFormat.test.ts) requires the saved appearance pair and the unpicked pad to paint alike in both states.

### 0.85.0 · The empty toolbar and page shadow

The same [2× Light window](https://github.com/crabrowser/cra/issues/1401#issuecomment-7534224017) shows five dimmed controls around the prompt. From the left edge of the 433 pt card their centers are at 21, 58, 95, 376 and 412 pt. The label sits about 9.5 pt left of center. Darkest strokes are consistent with 25% black for controls and 60% black for text over the empty page. The [toolbar](../src/ui/browser/Toolbar.tsx) reuses the Back, Forward and Reload controls with no page. The [test](../tests/e2e/emptyCard.spec.ts) checks their positions and availability along with the Site Control Center and Split View buttons. It opens the Command Bar in the measured window and again at reduced width.

I compared the shadow at 18 pixel distances on each of four edges, away from the rounded corners, over matching gradients in the inactive window. Twelve combinations of vertical offset and blur at 25% black gave the lowest error at 1 pt down with 6 pt blur. The RMS difference of the mean edge readings fell from 3.02 to 0.67 levels. The original’s orange strip covers the bottom corners of the card. Only the two top corners could be checked directly.

### 0.86.0 · Position of the Command Bar

[Arc 1.178.1 windows at three heights](https://github.com/crabrowser/cra/issues/2006#issuecomment-7849721270) put the field 168.5 pt above the center. In the 1,325 × 684 image the dark outline spans x = 279–1044, the divider sits at y = 237 and the selected row starts at (289, 244). The top edge stays put when five rows become one. Split View uses the center of the chosen pane with the same offset before it fits the panel to the window.

The outline takes up a pixel at either side of the 766 pt span. Its upper and lower strokes extend past the 328 pt panel. On a 2× display each stroke and the field separator still occupy one physical pixel. The lighter inner stroke is one point wide. The [Incognito frame](https://github.com/crabrowser/cra/issues/1702#issuecomment-7755306713) has a lighter outer edge of its own. The [paint test](../tests/e2e/commandPaint.spec.ts) changes window height from 520 to 684 pt, checks the strokes on an odd-width window and follows the selected row into a site search.

### 0.86.0 · Close This Folder

In the [Mac recording](https://github.com/crabrowser/cra/issues/1493#issuecomment-7703906047), only the active tab is listed under a collapsed folder, but one press on the minus closes every open tab inside. The button occupies a 24 pt square with a 12 pt stroke. It takes the place of the preview action only while the folder has rows in sight. Hovering over the button cancels the preview delay so the tooltip can appear.

Between 3.60 and 3.89 seconds the next folder moves up 81 pixels at 2×. Its leading edge is at y = 188, 160, 134, 113 and 107 along that path. The title vanishes on release. The highlight and icon remain behind the folder for about five frames at 60 Hz. The [motion check](../tests/e2e/folderListing.spec.ts) samples the remaining gap 50 ms into a 250 ms slide and verifies that the departing fill has no title or interactive content. Reduced motion skips the slide.

The [close action](../src/ui/browser/navigation.ts) checks the full subtree for awake pins, including nested splits, before presenting any leave prompt. It checks membership again afterwards. A moved pin cannot be archived as a Today tab, and a new arrival cannot inherit the earlier confirmation. The browser test uses a draft in a hidden pin to check that cancelling leaves the whole set intact.

### 0.86.0 · Resizing an edited Capture

I could not verify Arc’s behavior when you resize a window during an edit. Here the choice is to protect unsaved work. Before you select a region, resizing dismisses the picker because the live page may have reflowed. Once you have a crop, [Capture](../src/ui/tools/Capture.tsx) fits the frozen page and crop together and covers any unfilled margins. Only Retake goes back to the live page.

[Edit](../src/ui/tools/CaptureEdit.tsx) keeps text, shapes and Undo in the original coordinates. The preview follows the window, including the text insertion point and handles. The [opening animation](../src/ui/tools/captureMotion.ts) runs once for 220 ms. The 255 ms return travels from the current card to the refitted selection.

The [editing tests](../tests/e2e/captureText.spec.ts) change the window while typing, compare the PNG bytes across Undo and Redo and sample both ends of the return. The [Library test](../tests/e2e/captureLibrary.spec.ts) changes the live page behind the crop and checks which image is saved after Retake.

### 0.86.0 · Extension preferences without an install list

In a temporary Chrome for Testing 159 Profile, switching Developer mode on at `chrome://extensions` wrote `extensions.ui.developer_mode: true` to Preferences. Switching it off after a restart wrote `false`. [The reader](../src/main/arcSwitch/profiles.ts) checks for a literal true and uses the same rule for `extensions.pinned_by_default`. A saved false wins over an older true in Secure Preferences.

[Switch from Arc](../src/ui/setup/SwitchArc.tsx) lists the affected Profiles for each setting. These choices used to depend on whether the Profile still had an extension to list. Automatic pinning could apply without a visible review. Developer mode was missing. The [desktop test](../tests/e2e/arcSwitch.spec.ts) switches just an empty Profile, restarts, declines a local extension installation and then approves it. Only the approved extension appears on the toolbar.

### 0.86.0 · The stars, sun and moon in Edit Theme Color

I sampled the 533 frames of [this 2× Arc 1.175 recording](https://github.com/crabrowser/cra/issues/1220#issuecomment-7521420462). In the 408 × 118 pixel crop, the three buttons are 64 pixels square with centers at x = 112, 192 and 272 and y = 58. The Auto stars are centered near (106.8, 65.4), (119.6, 53) and (108.9, 44.6). Estimating scale from the area of each star shows three distinct minima about a sixth of a second apart. The largest keeps roughly 54% of its width. At 2.4 s the middle one has almost disappeared.

The [appearance symbols](../src/ui/spaces/AppearanceGlyph.tsx) have independent moving parts. A ring of eight rays around the sun turns about 45° per second in Light and holds its angle when you switch away. The moon itself is still. Its two stars shrink in sequence and briefly grow past their resting size. The [browser checks](../tests/e2e/themeTexture.spec.ts) pause the animations, sample both 1.5 s cycles and switch on Reduce Motion.

I found no direct measurement for a button covering a color handle. The second dot in the Personal gradient sits behind Light. The [pad](../src/ui/spaces/ThemeSurface.tsx) now waits for 3 pt of movement before turning a press there into a drag. A click changes appearance. A drag moves the dot with its original grab offset, even when released over the same button. One Undo restores the previous gradient.

### 0.87.0 · Selected Favorites and sidebar addresses

The [active Mac windows](https://github.com/crabrowser/cra/issues/1396) show color inside the selected Favorite and along its edge. Over #1B1B1B, the YouTube tile is about #9A8081, with a much redder 2 pt edge. The Gmail tile carries red to gold along the top, then violet around the lower left. GitHub stays neutral. The [light window measurement](https://github.com/crabrowser/cra/issues/1048) puts Spotify’s edge near #90EAA6 on #F3F3F3 and the circular corner radius at 13 pt.

[The tray](../src/ui/sidebar/FavoriteIcon.tsx) uses the artwork at the saved address. A custom icon takes precedence. [Local color sampling](../src/shared/favoriteColor.ts) estimates other sites from a saved PNG or emoji, preserving two distinct regions when the artwork has them. It runs without a request to the site. [Browser checks](../tests/e2e/favoriteTint.spec.ts) read the fill and edges in light and dark windows. They include an unrelated domain ending in .test, a custom star and an imported two-color image.

The [Retina captures](https://github.com/crabrowser/cra/issues/1397) put the dark sidebar address, Copy Link and Site Controls near 65% white. The [standard-density rail](https://github.com/crabrowser/cra/issues/2206) has the same address contrast and lighter strokes near 54% for the two controls. The [rail measurements](../tests/e2e/sidebarDetails.spec.ts) cover both densities.

### 0.87.0 · First frame of a long address

[The long-address report](https://github.com/crabrowser/cra/issues/756) describes Arc showing the first character with the entire URL selected. A [comparison of the two entry points](https://github.com/crabrowser/cra/issues/1442) prompted a check across consecutive openings. With a 502-character address, our compact field opened scrolled about 2,940 px and the centered bar about 4,245 px. The site name was out of view in both.

[Select from the start](../src/ui/command/CommandBar.tsx) resets the horizontal offset before paint. [The test](../tests/e2e/commandFrame.spec.ts) switches between a sidebar click, ⌘T and ⌘L. It checks the first layout and nine frames after it, including focus and the selected range. → still reveals the final character and collapses the selection. Only the result list can change height while suggestions arrive.

### 0.87.0 · Clipped hostnames and the HTTP warning

In [the short-field comparison](https://github.com/crabrowser/cra/issues/1489) the beginning of the hostname stays in place. The last letters fade from 16 pt to 2 pt before Copy Link. In [the recording of an exceptionally long HTTP host](https://github.com/user-attachments/assets/122b2ed4-bc81-4144-abaa-19b1fbccf5f1), the rightmost label stays visible and the left edge fades with the controls both hidden and visible. The [warning measurement](https://github.com/crabrowser/cra/issues/1737) puts the lock’s center 17.5 pt inside the field and the label 34 pt inside.

The [sidebar](../src/ui/browser/Toolbar.tsx) uses the space available with controls hidden to choose which edge to keep. This rule for intermediate lengths is an inference from the two captures. [Address checks](../tests/e2e/addressFade.spec.ts) resize the sidebar and test both hover states, the lock hit area, loopback and HTTPS. The edit field always opens with the beginning of the address in view.

### 0.87.0 · Recovering a window layout

Arc 1.178.2 includes `StorableWindows`, `sidebarViewPreferences`, `lastFocusedSpaceID` and per-window fields such as `focusedSpaceID`, `sidebarMode`, `sidebarWidth`, `expandedItems` and `spacesWithCollapsedPinnedSections`. Support for dated copies follows the sidebar filename convention when such a copy exists. Its presence and frequency depend on the source.

[Window recovery](../src/main/arcSwitch/layout.ts) checks identifiers against the selected sidebar and exclusions in the current window file. Dated layouts supply presentation and matching selections. Session bindings and Little Arc still use the current file. Switch discards the dated file’s creation and activity timestamps. [A copied folder preview](../src/main/arcSwitch/windows.ts) must still point to a descendant before a tab can wake.

[The switch test](../tests/e2e/arcSwitch.spec.ts) changes all three menus, tries a damaged fourth file and restores different folder states and widths in two windows. On a managed X11 display the test also checks the receipt pixels. A background window can cover the receipt even while the window manager reports focus on it.

### 0.87.0 · Text center, Favorite depth and Retina sampling

In the [806 pt Arc toolbar](https://github.com/crabrowser/cra/issues/1357), the hostname spans pixels 737 through 874 at 2×. Its center is at 403 pt. Copy Link sits to its left at 352.75 pt. The toolbar now balances the text between matching tracks, keeping Share Quote and Copy to the left. It reserves the full width of the navigation buttons when a long address has to truncate. [Browser coverage](../tests/e2e/toolbarColor.spec.ts) changes the sidebar, quote and full URL in one window.

In [the selected Favorite detail](https://github.com/crabrowser/cra/issues/1237), a light background with a value near 249 falls by about 7 just above the tile and 16 just below. A black shadow at 10% with a 1 pt downward offset and 4 pt blur approximates this falloff. The [pixel test](../tests/e2e/favoriteTint.spec.ts) checks both edges and the return to the background.

When a tab is already being captured, [the toolbar and Peek](../src/main/paint.ts) crop a full frame locally to preserve the size of the shared surface. On a 2× display the 786 × 588 pt document can yield a 1572 × 1176 pixel image. Check the actual dimensions against the viewport and site zoom before mapping both crop edges. A frame from a different viewport is discarded.

### 0.87.0 · Scrollbars during a change of Space

[The Mac comparison](https://github.com/crabrowser/cra/issues/1319) describes the knob disappearing during a horizontal swipe. The [sidebar](../src/ui/sidebar/sidebar.css) hides the knob at the start of the movement, including when the pointer is over it and the Mac setting is Always. The gutter stays in place. The same rule covers outgoing copies and arriving lists for a click or a drag.

[The scrollbar test](../tests/e2e/sidebarScroll.spec.ts) cancels a swipe at an offset of 137 pt. The row stays 204 pt wide with the permanent gutter or 212 pt with an overlay. A permanent scrollbar returns after the gesture. An overlay can finish fading while the list moves.

### 0.88.0 · Holding Back, Forward and Reload

The [Arc 1.178.2 recordings](https://github.com/crabrowser/cra/issues/1750) include a two-second hold followed by a secondary click. Back waits for release. A secondary click opens history immediately. During the hold the arrow moves about 2.8 pt toward its destination and the ink reaches about 92% opacity. The 32 pt hover fill narrows to 30 pt. The [sidebar controls](../src/ui/sidebar/sidebar.css) keep their hit areas in place throughout.

In the Reload release at 4.67 s, matching the angle of the arrow in successive frames gives 76°, 56°, 34° and a peak overshoot of about 7° past rest. Fitting the frame times gives a spring response of about 0.30 s and a damping ratio of 0.625. [Reload](../src/ui/browser/Toolbar.tsx) turns the whole drawing through 90° on press. The full turn during Refresh (Ignore Cache) belongs to the inner ring.

The [navigation tests](../tests/e2e/historyMenu.spec.ts) hold past the old threshold, move off the button, open history with a secondary click and measure the held and released states. They also cover disabled arrows and reduced motion.

### 0.88.0 · Holding Library, Spaces and Create

In the [footer recording](https://github.com/crabrowser/cra/issues/1750), Library’s hover background spans 32 pt at 8.35 s and 30 pt at 8.80 s. On the active Space, the pixels at the two edges retain about 30% of the contrast between the background and fill while held. This puts the width at roughly 32.6 pt, down from 34 pt. Aligning the artwork across the frames gives scales of 95% for Library and 96% for the Space. The Plus button keeps its size.

[The footer](../src/ui/sidebar/dock.css) leaves the buttons at their resting widths throughout. The Library hover pieces and download bounce move independently of the press. [The dock test](../tests/e2e/dock.spec.ts) cancels the Library press by moving off, switches Spaces on release and checks that Create opens only on release.

### 0.88.0 · Blank Windows from a second Profile

[Measurements in Arc 1.174.3](https://github.com/crabrowser/cra/issues/954) show that File → Blank Window uses the calling Space’s Profile. [The command](../src/ui/browser/actions.ts) captures the Profile of the window receiving it. A Blank Window can open another Blank Window after the main window has changed Spaces. [The new sidebar](../src/shared/standalone.ts) starts with no tabs or Favorites. It uses the same site storage. If the Profile has since been deleted, the default Profile is used.

[The window test](../tests/e2e/profileMove.spec.ts) sets distinct local storage values for one site in two Profiles. It invokes the File menu twice, changes Spaces in the main window between invocations, and verifies that a write in the second Blank Window reaches the first and leaves the other Profile alone.

### 0.88.0 · Peek across tab changes and in Incognito

The [pinned tab comparison](https://github.com/crabrowser/cra/issues/1026) shows ⌃Tab leaving the Peek with its owner. [The Recent Tabs test](../tests/e2e/switcher.spec.ts) switches back and checks the page identity and the unsubmitted field. A pointer over the pinned row offers the close control in the same slot as the Peek icon.

[Shift-click inside Incognito](https://github.com/crabrowser/cra/issues/907) opens a card above that window. [The private window test](../tests/e2e/incognito.spec.ts) verifies that expanding it keeps the draft and the same private site storage. The regular window keeps its own storage, tab list and History.

### 0.88.0 · Resetting a pinch with ⌘0

[The Arc comparison](https://github.com/crabrowser/cra/issues/825) distinguishes a site’s saved zoom from the temporary magnification of a pinch. A page at 100% can still be magnified twice. [The command](../src/ui/browser/actions.ts) restores the Profile’s normal site zoom and asks just the [active page](../src/main/nativePage.ts) to return its visual viewport to 1×. It removes the temporary limit immediately so the next pinch works.

[The page tests](../tests/e2e/pageZoom.spec.ts) check both offsets, the visual scale, the device pixel ratio and the value of an edited field. They issue the keyboard and menu commands, combine a pinch with 110% page zoom and repeat a pinch after reset. Resetting in Peek and Little Arc leaves the magnified source page in place.

### 0.88.0 · Queuing videos in background tabs

[The Arc comparison](https://github.com/crabrowser/cra/issues/619) describes opening several videos with ⌘-click and playing them on demand. A new [native child](../src/main/nativePage.ts) starts with its opener’s viewport and enters the hidden state before navigation commits. The [guest preload](../src/preload/queuedMedia.ts) holds HTML autoplay through the first visit. The page can withdraw autoplay, change the source or remove a player while it waits. Site controls and normal playback rules still apply.

[The standalone fixture](../tests/e2e/backgroundPage.cjs) runs without Playwright attached to the browser. Before the change the first document reported that it was visible, and the WebM had already played for 0.78 seconds when checked. [The test](../tests/e2e/backgroundPage.spec.ts) now queues three local pages, checks that their media clocks stay at zero until selection and verifies that the first video continues when you return to its opener. It also checks a canceled autoplay and a removed player. Sites that implement playback themselves can behave differently.

### 0.88.0 · Air Traffic Control and inline completion

[The Profile comparison](https://github.com/crabrowser/cra/issues/864) checks which Profile learns a typed address. [The routing tests](../tests/e2e/routing.spec.ts) send a new URL from Personal to Work. After closing the tab, typing the prefix again completes it in Work. Personal has no history row or completion for that visit.

A previously visited address can also appear with its last characters selected in ⌘T. Pressing Return used to check the prefix against Air Traffic Control and then open the full address in Personal. The [Command Bar](../src/ui/command/CommandBar.tsx) now checks the accepted address. The [new tab](../src/ui/command/run.ts) receives only the URL across Profiles, leaving the original history title behind. This extends the typed-address rule to a visible completion. A history URL with an undisplayed query or fragment stays in the source Profile.

### 0.88.0 · Capture in Little Arc

[The Little Arc report](https://github.com/crabrowser/cra/issues/835) covers both ⇧⌘2 and Capture Image… on the page. [The test](../tests/e2e/site.spec.ts) draws a 144 × 96 image under the Little Arc toolbar and compares the pixels and dimensions of a 78 × 50 manual selection with the same region from the full image. Retake clears the selection. Saving to the Library adds one item to the original workspace.

### 0.88.0 · Closing a full-screen film

[The Arc comparison](https://github.com/crabrowser/cra/issues/636) describes closing a tab with ⌘W while its video fills the display. [The test](../tests/e2e/media.spec.ts) plays a local stream and checks both starting states. Closing the film restores the window frame, original backing color and previous tab. A browser already in full screen stays there.

On Linux the native window entered full screen just before Chromium reported the element, and destroying the tab omitted its exit signal. The browser now remembers its geometry when it [grants the existing request](../src/main/sessions.ts). [The player](../src/main/player.ts) uses that state on cleanup. macOS keeps its separate in-place presentation.

### 0.88.0 · Zoom settings from the browser Profile

[Chromium’s zoom preferences](https://github.com/chromium/chromium/blob/main/chrome/browser/ui/zoom/chrome_zoom_level_prefs.cc) use `x` followed by the relative path in hex. The main Profile has an empty relative path. The same key format appears in [Chromium 90](https://github.com/chromium/chromium/blob/90.0.4430.212/chrome/browser/ui/zoom/chrome_zoom_level_prefs.cc). An embedded app can have a different default and its own value for the same website.

[Switch from Arc](../src/main/arcSwitch/profiles.ts) reads the browser partition and drops site levels equal to the default. It checks legacy Profile keys only when the newer fields are absent. An empty map after a reset stays empty. The [import tests](../tests/unit/pageZoom.test.ts) exercise both orders of conflicting records. The [setup and restart test](../tests/e2e/arcSwitch.spec.ts) restores a 90% browser default with 100% and 120% site exceptions while leaving the other Profile unchanged.

### 0.89.0 · Full-screen sidebar entry

[The 1.178.1 comparison](https://github.com/crabrowser/cra/issues/2001) tested the pointer at 3, 5, 6, 8, 10, 12 and 20 pt from the full-screen edge. The sidebar appeared about 100 ms after entering the first five points, including a stop at exactly 5. The [pointer tracker](../src/shared/edge.ts), [AppKit monitor](../src/mac/edge.m) and webview hit area include that boundary in full screen. The ordinary window keeps its 130 ms dwell and the extra time for a moving pointer outside.

[The motion tests](../tests/unit/edge.test.ts) replay 1 pt every 60 ms and half a point every 80 ms. [The browser test](../tests/e2e/windows.spec.ts) waits at 6, enters at 5 and moves to 4. It checks the sidebar at 99 and 100 ms. Before the change the sidebar was still hidden at the final check.

### 0.89.0 · Peek in Light and Dark

The [Light screenshot](https://github.com/crabrowser/cra/issues/1869) has 3,036 exact RGB (253, 253, 255) samples in a 61 × 62 px crop of Close at 2× and 132 at (47, 57, 255) on the mark. The previous Light result used (9, 13, 79) and (236, 237, 255). [The theme](../src/shared/themes.ts) now selects the browser appearance independently of the Space. It uses the saved palette when present, with the corresponding Space tints as a fallback.

The [browser test](../tests/e2e/peek.spec.ts) switches Light → Dark → Light with the Space held dark and the same Peek open. All three controls follow the appearance without losing the text being edited. The 2× Light crop contains both reference colors and the same 87 px center spacing. Curved edges and type rendering can differ by a device pixel.

### 0.89.0 · Downloads in Little Arc

In [the comparison film](https://github.com/crabrowser/cra/issues/1928), Arc on the left shows a transfer from 5.93 s. The video scales the axes differently. Relative to the 22 pt spacing between the window buttons and the 46 pt toolbar, the 267 × 52 px card is about 240 × 54 pt. Its left edge is 20 pt inside the window and its bottom edge is 26 pt up. The dark fill goes from RGB (13, 13, 13) to (27, 27, 27) in about two frames as the pointer arrives at 7.1 s. The 30 pt progress circle and both text origins stay put while the middle of the name yields to the cancel button. The label retains tenths of a megabyte even for a 181.9 MB file.

[Little Arc](../src/ui/sidebar/Downloads.tsx) tracks starts in this window while the main Library keeps the shared Profile history. An unfinished transfer takes precedence over a later completed one. The film switches to the main Library before cancellation. The light colors, keyboard focus, handling of concurrent transfers and return to the saved file on completion are implementation choices. [The browser checks](../tests/e2e/littleDownloads.spec.ts) hold local HTTP responses open, sample the painted window above the native page and confirm cancellation in the Library. Another [check](../tests/e2e/littleSearch.spec.ts) covers a transfer originating in the main window.

### 0.89.0 · Where the next Save dialog starts

[This comparison with Arc](https://github.com/crabrowser/cra/issues/1091) describes saving a series of files to a project folder. [Chromium’s target selector](https://github.com/chromium/chromium/blob/main/chrome/browser/download/download_target_determiner.cc) uses `SaveFilePath()` for a prompted download and `DownloadPath()` for an automatic one. [Changing the configured path](https://github.com/chromium/chromium/blob/main/chrome/browser/download/download_prefs.cc) resets both.

[The download tests](../tests/e2e/automaticDownloads.spec.ts) inspect Chromium’s proposed filename before supplying the file choice. They restart between saves, then check a separate queue of three Save sheets with the middle one cancelled. [The page test](../tests/e2e/savePage.spec.ts) saves a live webpage to a separate directory and checks where an automatic download lands. [The directory tests](../tests/unit/saveDirectory.test.ts) cover isolation, disappearing volumes, folder replacement, clearing history and a delayed sheet returning after a reset.

### 0.89.0 · Save preferences from Arc

[Chromium’s preference names](https://github.com/chromium/chromium/blob/main/chrome/common/pref_names.h) distinguish `download.default_directory` from `savefile.default_directory`. The [Save page type](https://github.com/chromium/chromium/blob/main/content/public/browser/save_page_type.h) uses 0 for HTML Only, 1 for Complete and 2 for Single File. The Mac menu uses indices 2, 0 and 1 respectively. The switch records the menu choice with the imported Profile and removes it if publication fails. It keeps only the last component of an eligible custom folder path as a hint. [The browser test](../tests/e2e/savePage.spec.ts) switches two Profiles, picks two different local folders, reopens the browser and checks what reaches the Save sheet when a page in the imported Space is saved.

### 0.89.0 · Cancelling the folder picker

Choosing **Other…** in **Settings → Profiles → Download location** and cancelling previously turned off **Ask every time**. The picker now reports cancellation separately from a confirmed path. [A Settings check](../tests/e2e/downloadProfiles.spec.ts) cancels first, then picks a different folder ending in “Downloads” and resets it to the system location. The comparison uses the whole location. The [switch screen](../src/ui/setup/SwitchArc.tsx) and More Settings also retain the displayed choice on cancellation.

### 0.89.0 · Stepping through Find results

[The four Mac screenshots and key sequence](https://github.com/crabrowser/cra/issues/1812) show Arc’s 300 × 32 point panel. The arrow centers are at 226 and 252 points. Close is centered at 284 with a 26-point hover square and three points of clearance. The matched count and the red **NOT FOUND** label end just before the first available button. The arrows disappear with an empty query or no results.

[The Find test](../tests/e2e/find.spec.ts) keeps a backward selection across two forward and two backward steps, including both wrap points. It checks the three control frames and leaves modified arrows and text composition to the input method. On an unsuccessful search, ↓ keeps the caret in place without issuing another search.

### 0.89.0 · Peek on a Favorite

[Two Mac screen recordings](https://github.com/crabrowser/cra/issues/1767) show the 20-point badge traveling as it springs. The first recording puts the Favorite at x = 8…65, y = 145…192 and the resting badge at x = 49…69, y = 141…161. During entry the badge center passes through (37.5, 156.5), (47, 154.5) and (61, 150.5). During dismissal the icon passes through (52, 156.5) and (40.5, 165). These paths fit an entry starting nine points above and left of the tile center and an exit to the tile center. The dark placeholder measures about 34 over black. The badge keeps the established response of 400 ms and damping ratio of 0.6.

[The test](../tests/e2e/peek.spec.ts) freezes both directions at 100 ms on a wider tile, measures the center and size, then checks the resting frame, parked state and removal. A pinned row keeps its separate in-place animation.

### 0.89.0 · Favorite alignment at both display scales

[The 1× sidebar](https://github.com/crabrowser/cra/issues/1763) shows the margins around Gmail, while the [2× window pair](https://github.com/crabrowser/cra/issues/2290) has two Gmail icons in each row. In the active window the light in the first mark is centered 0.44 physical pixels left and 0.21 above its tile center. Previously launching at 2× put it 1.11 pixels high, even though changing from 1× to 2× gave 0.11. The layout now rounds each center in sidebar coordinates and gives the drawing a whole-point origin. The Gmail viewport has an extra point of vertical clearance. Both local 2× paths measured 0.39 pixels left and 0.17 above center.

[The sidebar checks](../tests/e2e/sidebarDetails.spec.ts) measure the rendered artwork on the 228-point sidebar, then use the keyboard to set a 230-point width in the separate 12-Favorite case. Each of the four columns is then 47.5 points wide. The test verifies both the whole and half-point origins.

### 0.89.0 · Tab title tooltips

[The 48-second Arc recording](https://github.com/crabrowser/cra/issues/1773) shows a stationary pointer at 0.608 s and a title at 2.243 s. The next two appear 152 and 114 ms after the last movement on their respective rows. The title stays in place during movement within a row. At 2.4 s its left edge is about 13 points to the right of the pointer, and the corner facing the pointer has a smaller radius. A two-line title plus the rename hint occupies 58 points. The hover delays here are 1,600 and 130 ms. The allowance of 300 ms to reach the next row is an estimate.

Tabs without a custom name show **Double-click to rename** under the title. The recording shows the hint on repeated visits. The three-line limit on very long titles is an estimate. [The tests](../tests/e2e/tooltip.spec.ts) freeze the browser clock, change rows, pause, cross the gap to Archive, leave for a page and press Escape. The embedded page renderer can receive a mouse move without delivering a matching pointer exit to the shell. In that case the first mouse move in the page dismisses the tooltip. The page still receives Escape.

### 0.90.0 · First Sidebar drag

[Arc’s drag behavior](https://github.com/crabrowser/cra/blob/main/docs/arc-reverse-engineering.md#L5946-L5949) includes a one-time notice at the top right. Arc 1.178.2 retains the `hasHiddenSidebarWithGesture` preference. Switch accepts only a boolean true with **Arc preferences** selected. A missing or false value leaves any existing dismissal intact.

The default key is ⌘S. The hint uses the actual binding after the switch. [The gesture tests](../tests/e2e/arcSwitch.spec.ts) import a previously dismissed hint and a custom ⇧⌘U shortcut in separate sessions, relaunch and drag the divider closed. [The Settings test](../tests/e2e/settings.spec.ts) removes the shortcut before dragging.

### 0.90.0 · Capture gesture hint

The [Capture walkthrough](https://github.com/crabrowser/cra/blob/main/docs/arc-reverse-engineering.md#L5127-L5135) describes the one-time message alongside the selection instructions. The hint appears when those instructions appear, including on **Retake** after **Capture Image…**. Opening an image straight into the actions menu no longer counts as seeing the tip.

Arc 1.178.2 includes `captureShortcutLastSeen` and `dragToCaptureDisabled`. The first key’s storage format can vary. The importer recognizes a property list Date between 2019 and now and retains only a boolean. Unknown encodings leave the local choice alone. [The switch test](../tests/e2e/arcSwitch.spec.ts) uses a synthetic Date, then opens Capture after restarting. The [image menu](../tests/e2e/pageMenu.spec.ts) and [ordinary selection](../tests/e2e/site.spec.ts) tests exercise Retake in both cases.

### 0.90.0 · Returning from a full-screen film

A Mac browser resized to 876 × 552 at (23, 52) could return to its initial welcome frame of 952 × 696 at (36, 31) after leaving the enclosing Space. [The movie test](../tests/e2e/media.spec.ts) compares both frames, first after closing the movie and then after exiting full screen. [Electron’s asynchronous transition](https://github.com/electron/electron/blob/v45.8.2/shell/browser/native_window_mac.mm#L646-L681) can outlast the command that started it.

The browser remembers its live, unzoomed frame on entry. If the returned frame differs on the same display and the earlier frame still fits, it reapplies that frame. [The placement tests](../tests/unit/windowSession.test.ts) cover monitor moves, changed work areas and zoomed windows where AppKit retains control.

### 0.90.0 · Peek symbol weights

The [Light reference](https://github.com/crabrowser/cra/issues/1869) gives about 55.6, 57.3 and 92.6 square points of ink for Close, Expand and Add To Split. These figures sum the red-channel change from the background, normalized to the darkest ink in each crop and divided by the four pixels per square point. They describe coverage, not path identity.

Sampling the [three system symbols](../src/shared/systemSymbols.ts) on a Mac at 4× and displaying at 2× gave 55.60, 57.26 and 92.63 at the selected point sizes. [The fallback vectors](../src/ui/browser/Panes.tsx) gave 55.48, 57.02 and 92.88 in the [2× browser test](../tests/e2e/peek.spec.ts). The buttons keep their 34 × 33 pt hit areas and 43.5 pt pitch.

### 0.90.0 · Find typography on Mac

The [Find recording](https://github.com/crabrowser/cra/issues/1812) shows the “1/27”, “3/27” and “NOT FOUND” states at the same trailing edge. I compared those regions against Mac renders across 18 font weights, ten tracking values and six sizes. At 1× the closest overall count samples used 10.5 pt at weight 520. The red label used 10.25 pt at weight 650. Both use −0.1 pt tracking. The two arrowheads have separate subpixel vertical offsets and stroke weights so the down arrow stays legible at the same line height. [The keyboard tests](../tests/e2e/find.spec.ts) keep the control bounds fixed as match counts change.

### 0.90.0 · Full-screen window and video notices

The [two Arc screenshots and Escape sequence](https://github.com/crabrowser/cra/issues/1398) show separate entry and exit hints. The 2× entry notice is about 411 × 84 pixels and the second press offer is about 411 × 94 with a 221 × 38 edit link. The [video comparison](https://github.com/crabrowser/cra/issues/1373) reports no second reminder when a page plays a movie inside an existing full-screen window. The [window tests](../tests/e2e/windows.spec.ts) cover both Library paths, a site calling preventDefault, a modal dialog, and the shortcut editor. [The movie test](../tests/e2e/media.spec.ts) checks for an unwanted duplicate on entry.

The window’s explicit exit request is idempotent. A press that dismisses a browser panel or that the page consumes does not count as a second press. Reopening a saved window in full screen skips the entry hint.

### 0.91.0 · Following a link to another Space

In [the Arc recording](https://github.com/crabrowser/cra/issues/1184), the Personal Space receives a link while Test stays open. Even with the sidebar in view, “New Tab Created in Personal” appears over the page. At 1× the notice starts near 2.23 s, overshoots to 44 pt high at 2.44 s and settles to 42 pt at y = 18 pt. It starts to shrink at 7.19 s.

[Native link handling](../src/main/guests.ts) checks Chromium’s destination against the user’s click before starting a request in a different Profile. Within a Profile, Chromium keeps the original child and the link’s referrer policy. Across Profiles, the [window](../src/ui/browser/navigation.ts) checks the rule again and opens just the address. It carries no opener, site storage, form body or referrer. A redirect can move an unread background tab to another Space in its existing Profile only at the first page commit. An explicit rule for the original address takes priority.

[Routing tests](../tests/e2e/routing.spec.ts) cover both mouse buttons, the clickable notice, referrer and storage isolation, unread state, redirects and a user selecting the tab before the short link resolves.

### 0.91.0 · Command-click on Reload

[An Arc user describes ⌘-click on Reload](https://github.com/crabrowser/cra/issues/1149) to keep their place and open a fresh copy. The sidebar, toolbar and Developer Mode share the [same control](../src/ui/browser/Toolbar.tsx). Shift brings the new copy to the front. During a load the button remains Stop.

[The browser test](../tests/e2e/refresh.spec.ts) navigates to another page, edits a form, uses both gestures and checks the tab order. Back visits the previous page in the copy while the original still contains the draft.

### 0.91.0 · Active downloads in the Library

In the [Arc recording](https://github.com/crabrowser/cra/issues/1172) the 288 × 56 pt row has the same circular indicator as the shelf. Its center is 26 pt from the left. The filename and progress label begin at 52 pt, and the menu is centered 26 pt from the right. Hovering shows a live rate with a one-decimal reading such as “9.7 MB/s” in a separate bubble. The [row](../src/ui/library/DownloadRow.tsx) shares the indicator and progress formatter with the shelf. More includes Pause, Resume and Cancel. A blocked file still requires explicit review.

[Transfer tests](../tests/e2e/downloadProgress.spec.ts) change the rate while the pointer stays still, check that pausing dismisses the bubble and revisit Downloads from the footer ring after opening Archived Tabs. [Little Arc](../tests/e2e/littleDownloads.spec.ts) follows actions on the same transfer in the main window.

### 0.92.0 · Requests for site access

In the [Arc camera prompt](https://github.com/crabrowser/cra/issues/943), the pointer meets the address field 2 pt above its bottom edge. The 236 × 119 pt body starts 9 pt below that edge. The 32 pt symbol and the three lines of text are inset 10 and 50 pt respectively. Not Now and Allow each occupy 104 × 32 pt. The brightest parts of the text on the dark surface are about two-thirds of the way from the material to white.

The [regular window](../src/ui/browser/PermissionPopover.tsx) shares the Site Controls surface, width and spring. Little Arc keeps its inset card. The [browser tests](../tests/e2e/permissions.spec.ts) exercise a simulated camera and microphone, the toolbar and sidebar, a window without either field, a second split pane, Little Arc and a decision made in settings. The visible host always comes from the requesting security origin.

### 0.92.0 · Dark toolbar during loading

[The Arc comparison](https://github.com/crabrowser/cra/issues/84) distinguishes switching back to a known tab from waiting for a new page. The toolbar now uses the same appearance choice as the page canvas when there is no sample yet. A replacement document at a different address clears the old sample on commit. A same-document change, reload or cold launch at the same address keeps it.

[Toolbar tests](../tests/e2e/toolbarColor.spec.ts) change the appearance while an image is held back, follow a link to a page with a blocking stylesheet and release the image only after the new page appears. A separate restart case checks that a stored light sample takes precedence on a dark launch.

### 0.92.0 · Auto-Archive in the switch review

[Arc’s release notes](https://resources.arc.net/hc/en-us/articles/20498293324823-Arc-for-macOS-2024-2026-Release-Notes) describe separate Profile timers. [The Little Arc notes](https://resources.arc.net/hc/en-us/articles/20498377604887-Arc-for-macOS-2023-Release-Notes) describe a six-hour default for those windows. Before copying, the review shows the resolved Today interval beside each Profile that has one. The receipt repeats it for the selected destination. A per-Profile preference takes precedence over a Profile record, which takes precedence over the global fallback.

[The reader](../src/main/arcSwitch/profiles.ts) accepts one recognized Swift case or raw value. A malformed record or a disagreement at the same level leaves the Profile on Never and adds a review note. [The tests](../tests/unit/arcSwitch.test.ts) exercise both orders of conflicting cases, duplicate Profile records, Never, older durations, explicit opt-out and an archive sweep a year later.

### 0.93.0 · File kinds and sites in Downloads

[Two finished files in Arc](https://github.com/crabrowser/cra/issues/898) read “Movie from pixabay.com” and “Disk Image from superlogical.com”. [The Lagoon search in item 17](https://github.com/crabrowser/cra/issues/2320) shows just “Image”. Arc’s download strings describe the generic subtitle as “Download from [source domain]”.

[Downloads](../src/ui/library/DownloadRow.tsx) uses the Finder type for files on disk and a [short list](../src/shared/downloadMenu.ts) of common extensions for history and other platforms. Only a web hostname belongs in this line. File sizes remain accessible descriptions. The browser keeps the From Arc marker for transferred files and gives moved, replaced and insecure files their own warnings.

### 0.93.0 · From progress ring to movie frame

In the [running example](https://github.com/crabrowser/cra/issues/1172) the ring center and filename start are 26 and 52 pt into the row. [The completed file](https://github.com/crabrowser/cra/issues/898) has a 24 pt image centered at 22 pt with the label at 44 pt. [The transfer test](../tests/e2e/downloadProgress.spec.ts) checks both states of the same row.

For MP4, M4V and MOV files on Mac, the visible [Downloads](../src/main/downloads.ts) rows and the tray ask Quick Look for a 96 px thumbnail. A stalled provider can hold up at most twelve pending requests. The browser checks the stored file version, link count, execute bits and container header and discards a late result if the file changed. Without a usable preview it keeps the system file icon. [The movie test](../tests/e2e/downloadPreview.spec.ts) uses a silent two-color clip and switches files while the thumbnail service is answering.

### 0.93.0 · Weekly Library headings

[The second day group in Downloads](https://github.com/crabrowser/cra/issues/898) says “1 week ago”. The [calendar](../src/ui/library/libraryDays.ts) groups adjacent local dates by whole weeks after seven full days, preserving the Today and Yesterday boundaries. At 30 days it returns to calendar dates. That upper cutoff is an estimate.

[The overnight check](../tests/e2e/archiveActions.spec.ts) keeps focus on the oldest row as two groups join, another label changes from one day to two, and local midnight passes. [The unit tests](../tests/unit/libraryDays.test.ts) cover each week boundary, the year crossing, localization and both daylight saving changes.

### 0.93.0 · Back to Tab for shared Favorites

[This account of the Arc player](https://github.com/crabrowser/cra/issues/843) describes returning to the Space where the video was playing. Shared Favorites could previously open in the current Space and replace its selection. The [window](../src/ui/store.ts) now remembers the last visible Space on each live pane. The sidebar player, Mac video controls and floating document header use that hint only if the Space still belongs to the same Profile. A moved tab follows its current location.

[The floating call](../tests/e2e/documentPicture.spec.ts) and [audio tests](../tests/e2e/media.spec.ts) open a Favorite in Work, switch to Personal, then use Back to Tab and check both selections. The Mac video case plays in Personal first, visits the same Favorite in Work, and uses the floating video controls after returning to Personal.

### 0.93.0 · Ordinary pins and cross-Space splits

[The follow-up in Arc 1.174](https://github.com/crabrowser/cra/issues/716) reports a visit to a pin in another Space appearing in History. [The Mac release notes](https://resources.arc.net/hc/en-us/articles/20498293324823-Arc-for-macOS-2024-2026-Release-Notes) also describe selecting a Split View from another Space through the Command Bar. [Ranking](../src/shared/ranking.ts) leaves ordinary pins in their own Space, including nested pins. It keeps existing handling for Today, shared Favorites and Split Views.

[The Home and Work example](../tests/e2e/commandSpaces.spec.ts) changes a live page in Work and checks that opening its history entry in Personal starts a fresh page. The change remains visible when you return to Work. [The split case](../tests/e2e/commandSplit.spec.ts) still visits both panes in a closed folder across Spaces.

### 0.94.0 · New Tab under the pointer

[The 1.174.1 measurements](https://github.com/crabrowser/cra/issues/788) give the sidebar color as RGB 242, 224, 155 and the hovered New Tab row as 233, 216, 149. In [the same color fixture](../tests/e2e/sidebarDetails.spec.ts) the previous white wash gave 248, 239, 203. The new black fill measures 233, 216, 149 at 1×. The plus uses 50% black and the label 30% while the pointer is over the row. Its raised tile appears when the Command Bar opens. In a dark Space the row follows the ordinary hover fill and keeps its normal label.

### 0.94.0 · The last page frame behind Zap

With the software compositor, a page can finish changing while Arc Rebuilt copies its previous frame for a floating control. The [Zap test](../tests/e2e/boosts.spec.ts) holds that copy on orange, lets the live surface go blue, then stops further frame notifications. The old canvas stayed orange. [The renderer](../src/ui/browser/softwarePage.ts) now subscribes before the copy and takes the newest frame if a notification arrived in the meantime. It reuses one buffer. The test samples both the corrected canvas and the browser window.

### 0.94.0 · Check counts on pull requests

[A Mac user’s account of the Live Folder card](https://github.com/crabrowser/cra/issues/837) describes a passed count beside the total. The exact typography is an estimate. For [local cards](../tests/e2e/arcSwitch.spec.ts), the total includes Arc’s `passedCount`, `inProgressCount`, `pendingCount` and `failingCount`. A saved list of failure names can be shorter than the failure count. For [connected folders](../tests/e2e/pulls.spec.ts), the card uses the returned check runs. As elsewhere in the preview, neutral and skipped checks count as successful. It omits the fraction if a response indicates more results, and never needs another request for the fraction.

### 0.94.0 · Little Arc’s search card

[Arc 1.172.1, recorded at 120 fps](https://github.com/crabrowser/cra/issues/337) distinguishes two entrances. An empty ⌥⌘N card starts at 480 × 323 pt and settles at 490 × 329 pt in about 100 ms. Its starting scale is 98%. Centering it and using the existing spring for this smaller movement are estimates. A link from another application retains the separate pointer animation measured for 0.62.0. [The native test](../tests/e2e/littleEntrance.spec.ts) checks both sets of layer transforms.

The [single-result capture](https://github.com/user-attachments/assets/ee1fe37c-9d5d-403f-baf5-772c853d011d) shows a 64 pt field and a 46 pt row from y 70 to y 116. The lower edge follows at y 128. Clicking the exposed gradient keeps focus in the search. Across 40 patches below the bar, the difference between the average red, green and blue values in Arc and a 2× software render averaged 0.36 levels on a 0–255 scale. The largest channel difference among these patches was 1.59. This comparison covers the gradient and shadow, excluding text, corners and the screen behind the window. The standard dark selection samples near #4247D0. Custom highlights still use the Space palette.

[Opening a site](https://github.com/user-attachments/assets/8a12f093-41bd-4bcd-88d7-808a03f9c64a) switches straight to 1185 × 832 pt at the same top-right anchor. The proportions agree with [the History recording](https://github.com/crabrowser/cra/issues/2320). The new default replaces the earlier 790 × 610 estimate. A saved size still wins. The [layout](../src/shared/littleFrame.ts) clips either size to available space on smaller displays.

[Escape, ⌘W and switching apps](https://github.com/crabrowser/cra/issues/336) dismiss an empty card with a roughly 190 ms fade. The exact delay before fading after a focus change is an estimate. The [window](../src/main/littleWindow.ts) stops the dismissal if focus returns or a page opens. The [calculator check](../tests/e2e/littleSearch.spec.ts) covers a related case. Enter copies the answer and dismisses an otherwise empty card. An outstanding copy cannot dismiss a page opened in the meantime.

### 0.95.0 · Recovering Blank Windows

[Observed macOS records](https://github.com/crabrowser/cra/blob/main/docs/arc-reverse-engineering.md#blank-window-and-dragging-a-tab-out-arc-1172-6-nov-2026-219-220-offline-arc-on-a-fake-home-ax--2x-window-captures) pair a standard window with a standalone sidebar by window ID. Its one Space owns a temporary set of tabs. Closing it removes those records. The [importer](../src/main/arcSwitch/blankWindows.ts) offers up to 20 windows and 2,048 web pages from the current pair of files. The [matching rules](../src/main/arcSwitch/windowSidebars.ts) exclude ambiguous IDs, private contexts and inconsistent Profile records. Dated and separately supplied sidebars cannot establish a match.

The switch previews counts only. **Blank Windows** and **Reopen active tabs** are separate choices. The first opens the windows after publication, passing tabs directly to their in-memory workspaces. The second permits loading a page whose focus belongs to that window. The [Electron test](../tests/e2e/arcSwitch.spec.ts) counts local requests before and after a click, closes the window, restarts and checks that its tabs stayed out of the main workspace and Archive.

A matched Split View preserves its axis, saved proportions, group and pane names, and the window’s selected pane. Opener relationships use new IDs and resolve only inside the same window. The [test fixture](../tests/arcSwitch.ts) points the window at a different pane than the split’s default. The Electron check loads both local pages, picks **Move to…** and verifies the selected pane and 40/60 split again in the destination Space.

For **Back and Forward**, every temporary page needs an exact window, item, Profile, machine and tab number match. A regular tab with the same address cannot receive its history. A Blank Window’s pending navigation stays out of the database. The main process consumes the list when the page loads or follows an explicit move to the same Profile. Clearing a visit through History while the tab sleeps also removes the affected list. The [transaction tests](../tests/unit/arcSwitch.test.ts) exercise separate consent and exact matching, including individual panes. The [browser tests](../tests/e2e/arcSwitch.spec.ts) traverse real pages before and after a transfer and exercise deletion before first load.

### 0.96.0 · Reviewing Arc’s update preference

The Mac reference bundle pairs “Automatically update my Arc” with `automaticallyUpdateArc`. The two settings imports recognize that top-level Boolean. They leave the change unchecked even if Arc had updates disabled. This build can check the public Desktop feed and display a notice. Installation remains manual. The [browser test](../tests/e2e/preferenceImport.spec.ts) uses a local replacement for the feed to count requests and verify the notice changes as soon as the choice is saved.

### 0.96.0 · Today groups in temporary windows

Arc stores [a group title and its children](https://github.com/crabrowser/cra/blob/main/docs/arc-reverse-engineering.md#tidy-tabs-arc-1171-4-nov-2026-swift-metadata--strings-victors-arc-with-arc-max-on-offline-arc-at-2x-120-fps) in the unpinned section. The temporary importer walks each group once, gives it a new ID in that window, and checks its own expansion list. The most recent valid activity or creation time for a tab or any of its panes determines the last visit. Repeated dates for the same key are ignored.

The [switch fixture](../tests/arcSwitch.ts) includes a closed group with an unread page and a two-pane Split View. In the [desktop test](../tests/e2e/arcSwitch.spec.ts) expanding the group reveals the selected pane and moving the whole window to a Space preserves both memberships. A second window in the [unit test](../tests/unit/arcSwitch.test.ts) reuses the same source ID with a different fold state.

### 0.96.0 · Returning to a pin after Add To Split

In [the Arc comparison](https://github.com/crabrowser/cra/issues/2004), the remaining pane after closing the new one looks like the original pin. It is now a Today tab. The [desktop regression](../tests/e2e/peek.spec.ts) checks that the original pin keeps its place, a live draft in Peek stays in the split, a new-window link on the remaining Today tab opens a tab and following that link from the pin still opens Peek.

[Two Arc users saw different launch behavior](https://github.com/crabrowser/cra/issues/2283) on the same version. The current light sweep follows the repeated cold launch on Arc 1.178.2. The reference app has a `software-update-relaunch-animation-enabled` flag. This build does not query Arc’s flag service.

### 0.97.0 · Matching the launch animation after a switch

The 1.178.2 bundle names `StorableFeatureFlags.json`, `StorableFeatureFlags.flags` and string fields `id` and `value` on each record. [Recordings on the same release](https://github.com/crabrowser/cra/issues/2283) show both launch patterns. Interpreting a single `software-update-relaunch-animation-enabled` value of `"false"` as **After updates only** and `"true"` as **Every launch** is an inference. No saved Arc user file was available to confirm these spellings. Unrecognized or duplicate records leave the existing behavior unchanged.

The [switch test](../tests/e2e/arcSwitch.spec.ts) checks that the imported setting survives closing the app. The [launch test](../tests/e2e/windowSession.spec.ts) seeds a previous build, checks how many light sweeps start and opens the same build again. It passed with a simulated numbered upgrade and with an unnumbered development build. An unread update notice does not cause the light to play again.

### 0.97.0 · Command Bar destinations

Arc 1.178.2 includes `TopDomains.json` and `popularDomains.json`. Of the 162 new addresses, 23 occur in the named list and the remaining 139 in the popular list. That brings coverage of the named list from 362 to 385 entries. The index deliberately omits short links, advertising endpoints and obsolete destinations. Order and display labels are our own. The first 641 two-character completions retain their priority.

For example, typing `medi` offers Medium with MediaFire below the search row. Adding `af` selects just the suffix of `mediafire.com`. A visit to `www.mediafire.com` takes the place of the generic result for both prefixes. Browser tests intercept requests in the active profile with online suggestions off. Typing, selecting and editing these results stays local until Return.

### 0.97.0 · Undo during a sidebar rearrangement

A page gets first use of ⌘Z and ⇧⌘Z. The native event and the browser’s question about it can arrive at the guest in either order. The guest used to forget an early keydown after 32 ms even though the main process allows 500 ms. A [deliberately delayed message](../tests/e2e/todayGroups.spec.ts) reproduced a missed Undo after Tidy with all three headings left in place. This reproduces a symptom seen on a Mac runner without establishing its cause on that machine.

The guest now matches physical key, modifiers and repeat state. Only the two non-repeating editing shortcuts retain an early event for the full request deadline. They return a token and a handled flag. The test delays the Undo message by 120 ms and lets the site consume an interleaved Redo. The original Today order returns and a fresh Redo reapplies Tidy.

### 0.97.0 · Reconciling extension records

For each Profile, Switch matches extension IDs across `Preferences` and `Secure Preferences`. Protected metadata takes precedence when present. The two manifests are never combined. A disabled state, nonempty list of disable reasons, legacy bitmask or unfamiliar state on either side keeps the reviewed copy off. An unpacked copy on either side prevents automatic store matching. Removal markers in [Chromium’s external uninstall list](https://github.com/chromium/chromium/blob/main/extensions/browser/extension_prefs.cc) and [older state 2](https://github.com/chromium/chromium/blob/120.0.6099.109/extensions/common/extension.h) suppress the entry entirely.

Any current finding in [Chromium’s three blocklist fields](https://github.com/chromium/chromium/blob/main/extensions/browser/blocklist_extension_prefs.cc) keeps the item on the receipt without a download, store link or review action. This conservative choice includes warnings a user could override in Chromium. A previous acknowledgment alone does not count. The native handler also declines an install request for that item. Tests compare hashes and modification times of the source fixture and check that a fresh package disabled in the other file does not run its worker.

### 0.97.0 · One-pixel Mac text samples

The [Intel Mac sample run](https://github.com/AndyTechCoder/arc/actions/runs/52787996389) captured the [camera prompt](https://github.com/crabrowser/cra/issues/943) and [Downloads labels](https://github.com/crabrowser/cra/issues/898) at 1×. For each fixed region, estimate foreground coverage after subtracting the local background. Sum absolute differences in coverage, divided by the summed pixelwise maximum. Lower values indicate closer glyphs in those particular captures. These results do not measure the whole window or Retina output.

The permission question went from 0.301 to 0.174 and its actions from 0.291 to 0.176. The search, date, filename and source text in Downloads ranged from 0.122 to 0.195. Filter still measured 0.450. Its center of mass was 0.71 px to the right of the reference. The next adjustment fixes its text box at 34 pt and applies opacity after rendering the outline and fill. The dark camera question also composites its strokes together.

The [next Mac run](https://github.com/AndyTechCoder/arc/actions/runs/52797876118) brought the Filter difference down to 0.125. Its apparent opacity went from 0.704 to 0.597, matching the reference. The permission question measured 0.163 and the actions stayed at 0.176.

### 0.98.0 · Window controls in the Library

The [Downloads capture](https://github.com/crabrowser/cra/issues/898), the [recording at five seconds](https://github.com/crabrowser/cra/issues/1172) and [item 17](https://github.com/crabrowser/cra/issues/2320) place the three window controls at x = 23, 46 and 69 pt. They line up with the search field at y = 28 pt. The standard sidebar uses x = 20, 43 and 66 pt at y = 24 pt.

The 56 pt high rail header absorbs the previous 8 pt gap above the first tile. [The moving group](../tests/e2e/paging.spec.ts) and AppKit settle at the same centers. On older versions of macOS, AppKit keeps the system button spacing. [The native test](../tests/e2e/windowButtons.spec.ts) checks hit targets inside all three buttons before, during and after a Library visit, with and without motion.

### 0.98.0 · Extensions in Developer Mode

The two [Mac screenshots](https://github.com/crabrowser/cra/issues/2375) show a separate puzzle-piece menu. The empty menu measures 500 × 192 pixels at 2×, with a 24 × 12 pixel tip centered under its button and a 12 pixel inset from the window edge. With one action the height grows to 306 pixels. The icon is 24 pt across and a 1 pt separator sits between the list and the two footer buttons.

[The desktop tests](../tests/e2e/extensionPins.spec.ts) measure both layouts. They pin and unpin an action without dismissing the menu, follow the tip as the puzzle piece moves, launch a popup and run a test extension on alternate panes while keeping a draft intact. In a short lower pane the menu can open upward so that all actions remain accessible. The scrolling and keyboard behavior there are implementation choices.

### 0.98.0 · Mini Player controls for an embedded playlist

In [Arc’s expanded player](https://github.com/crabrowser/cra/blob/main/docs/arc-reverse-engineering.md#L3563), the first row shows the tab title. Next and Previous depend on the site’s Media Session handlers. The [desktop tests](../tests/e2e/media.spec.ts) put two players in separate same-origin frames with a third playlist on the parent. The browser keeps the tab title and calls only the selected player’s handlers. When a frame has no playback handlers the host can supply them.

A second test loops a one-second sound in both documents. Only the frame declares a Media Session. Pausing the player leaves the outer notification playing. A longer paused track still wins over either short effect. The choice of precedence between players is an implementation decision.

### 0.99.0 · Pinching a floating call

[Arc’s August 24, 2023 release notes](https://resources.arc.net/hc/en-us/articles/20498377604887-Arc-for-macOS-2023-Release-Notes) describe resizing the Google Meet window with a trackpad. The [Mac monitor](../src/mac/scroll.m) distinguishes the beginning and end of a magnification from a two-finger drag. The [window](../src/main/documentMotion.ts) tracks the fractional frame during the gesture, keeps the controls 32 pt high, and moves the document around the point under the fingers. Resizing by hand or moving to a different display clears those fractions.

[An AppKit test](../tests/e2e/documentPicture.spec.ts) sends 24 small movements and cancels the last event. A 400 × 240 document should become 410 × 246 and reopen at that size. The [geometry tests](../tests/unit/documentPicture.test.ts) cover reversal, screen edges and moving the window between samples. These tests use a local interactive document. They don’t validate a call on Google’s service.

### 0.99.0 · Stepping back in Recent Tabs

The April 13 and 27 entries in [Arc’s Mac release notes](https://resources.arc.net/hc/en-us/articles/20498377604887-Arc-for-macOS-2023-Release-Notes) describe pressing the grave accent key with Control to step backward. Arc 1.178.2 still identifies an alternate for the previous-tab command. The primary shortcut in Settings stays ⇧⌃Tab. The alternate uses the [same command](../src/shared/commands.ts), yields to a custom binding and turns off when the user clears or remaps the backward shortcut.

[The browser test](../tests/e2e/switcher.spec.ts) starts from a focused page, reverses twice with Control held, moves forward with Tab and releases Control to switch. Linux uses a saved binding in that test.

### 0.99.0 · Optional bookmark recovery

[Chromium’s bookmark storage](https://github.com/chromium/chromium/blob/main/components/bookmarks/browser/bookmark_storage.cc) can make a `.bak` copy of local bookmarks before a write. If the current file is missing or unreadable, the [scanner](../src/main/arcSwitch/source.ts) checks for a usable local `Bookmarks.bak` within the same Profile. A valid empty tree takes precedence. Recovery requires selecting that individual backup in the [switch review](../src/ui/setup/SwitchArc.tsx). Both the bookmark manager and optional pins use the same choice.

[The file tests](../tests/unit/arcSwitch.test.ts) cover bad input, duplicate or wrong Profile IDs, disabled categories, links to other files, independent icon counts and unchanged source files. [The browser test](../tests/e2e/arcSwitch.spec.ts) changes the Profile selections, checks that recovery resets, recovers one tree without pins and opens both Profiles’ managers after relaunch.

### 0.99.0 · Confirming a new Space

[Arc’s February 2, 2023 entry](https://resources.arc.net/hc/en-us/articles/20498377604887-Arc-for-macOS-2023-Release-Notes) describes a notification when the sidebar is hidden. The [form](../src/ui/spaces/NewSpace.tsx) checks the saved sidebar mode because the draft temporarily occupies the sidebar. After the new Space takes over it shows “New Space Created”, the message in Arc 1.178.2. The [browser checks](../tests/e2e/paging.spec.ts) cover cancellation, a visible sidebar, completing the animation and undoing the creation.

### 0.99.0 · More Settings on the Mac

[Three Mac screenshots](https://github.com/crabrowser/cra/issues/1768) show Appearance, Downloads and About at 1,266 points across. The [browser checks](../tests/e2e/browserSettings.spec.ts) measure the 692 × 36 search field at (348, 11) and 680-point cards at (354, 122). The Appearance card is 294 points tall, Downloads is 113 and About is 177. The lower About card starts at 344. The three selected rows begin at 265, 442 and 659. The [settings icons](../src/ui/webui/SettingsIcons.tsx) use a 20-point grid. This build retains its independent name, version and local Profile label. AI innovations opens the same controls as Max. Search and the section header open additional pages for features specific to Arc Rebuilt.

The [Profile reader](../src/main/arcSwitch/profiles.ts) and [app preferences](../src/main/arcSwitch/preferences.ts) recognize Chromium’s [keyboard, Split View and quit settings](https://github.com/chromium/chromium/blob/main/chrome/common/pref_names.h). The app prefers the Mac quit setting when both exist. The two Profile preferences default to enabled. Edge drops respect the Profile of the receiving window.

Electron does not expose a live switch for tabbing through links. During normal Tab and Shift-Tab navigation with this option off, the [preload](../src/preload/tabOrder.ts) temporarily omits implicit links from Chromium’s focus order. It leaves page shortcuts, typing and explicit focus targets intact. Access is limited to the main document, accessible frames and bounded traversal of open shadow roots. [Split drop tests](../tests/e2e/splitDrop.spec.ts) check sidebar reordering, preserving an edit, switching back on and creating a real split.

### 0.99.0 · Easels with accented names

The [collection test](../tests/e2e/easelArchive.spec.ts) uses `Café à Kyoto` in the gallery and the canonically equivalent decomposed spelling on disk. In the first run the creation date and sharing badge disappeared and the edit date became the time of import. [The reader](../src/main/easelSource.ts) now matches the direct child folders it actually finds. It can recover a picture whose name is escaped in one object and plain text in another. The test reopens the board and checks the original files after relaunch.

[ZIP tests](../tests/unit/easelArchive.test.ts) exercise sibling boards, repeated references, duplicate filenames, lookalikes and encoded path elements. Only the last component uses [canonical normalization](https://unicode.org/reports/tr15/). The parent directory stays exact. A second possible match cancels the lookup, including when one spelling matches byte for byte.

### 0.99.0 · Developer toolbar alignment

I compared the [first](https://github.com/AndyTechCoder/arc/actions/runs/52806296912) and [second](https://github.com/AndyTechCoder/arc/actions/runs/52808247968) Intel Mac runs to the empty [Arc menu](https://github.com/crabrowser/cra/issues/2375) at 2×. The two labels were 2 physical pixels high. Moving them down 1 pt reduced the difference from 0.541 to 0.154. For each comparison I subtracted the background, scaled the ink to a range of zero to one and divided the sum of absolute differences by the sum of the brighter pixels in the two masks.

Six toolbar icons moved half a point on Retina displays. The largest changes were Split View (0.633 to 0.154), Network (0.469 to 0.065) and the console (0.560 to 0.211). The portrait and extensions icons stayed in place. In a separate check, shifting any of the eight 48 × 48 pixel samples by a whole pixel in either direction now makes the fit worse. Differences in outlines and text rasterization remain.

### 0.99.0 · Web Page exports saved together

The [browser test](../tests/e2e/easelArchive.spec.ts) saves an editable board as a web page, then imports a ZIP containing that page under its original filename and as a separate `index.html`. The previous reader found one board and reported one missing picture. Now both pages and the original have independent local pictures on relaunch. The test compares the original HTML and ZIP bytes after import.

The [reader](../src/shared/easelArchive.ts) uses the same PNG checks for standalone files and ZIPs. The [archive tests](../tests/unit/easelArchive.test.ts) exercise a larger embedded image, unrelated pages, overlapping names, duplicate data blocks and damaged picture lists. Recognizing named pages inside a ZIP is an Arc Rebuilt convenience. Arc’s normal collection still gives priority to each board’s `easel.json`.

### 0.99.0 · Extension requests to clear browsing data

[Chrome’s API](https://developer.chrome.com/docs/extensions/reference/api/browsingData) separates settings from removal. In an empty Chrome for Testing 159 Profile the optional namespace is absent before approval. A required permission exposes `settings`, `remove` and individual removal methods. The [preload](../src/preload/extensionTabs.ts) follows that visibility change in both pages and workers. Arc Rebuilt reports its own Profile defaults and rejects requests for protected data, including saved passwords.

The [request parser](../src/main/extensionDataRequest.ts) checks the full request before showing a confirmation. This confirmation is an Arc Rebuilt safeguard. [Electron’s cache mask](https://github.com/electron/electron/blob/v45.8.3/shell/browser/api/electron_api_session.cc) includes Cache Storage. The [browser](../src/main/extensionBrowsingData.ts) therefore calls `clearCache()` for HTTP cache alone. The [tests](../tests/e2e/extensionBrowsingData.spec.ts) compare real cache hits, offline storage, two sites, two Profiles and a downloaded file. They also revoke and restore a grant while a request waits, then retry a saved reference to the API after revocation.

### 0.99.0 · Observing Little Arc as it opens

The [card test](../tests/e2e/littleEntrance.spec.ts) can see a focused search field before the window opens. After applying [the first-paint rule](../src/ui/App.tsx) the native window may still need two compositor frames. The test keeps recording until the native window is visible. [Three consecutive Mac passes](https://github.com/AndyTechCoder/arc/actions/runs/52821159952) include the shortcut card, link entrance and both reduced-motion paths.

### 0.100.0 · Older Profile restrictions

Chromium reads [two WebKit flags](https://github.com/chromium/chromium/blob/main/chrome/common/pref_names.h#L379-L382) [in addition to site settings](https://github.com/chromium/chromium/blob/main/chrome/browser/chrome_content_browser_client.cc#L5015-L5027). The [switch](../src/main/arcSwitch/profiles.ts) keeps an explicit `false` as a Profile block. An `on` value never clears a saved restriction. The [browser test](../tests/e2e/arcSwitch.spec.ts) opens one HTTP page in two imported Profiles and checks both inline and external scripts and images. The [existing limits of document policy](privacy.md) still apply to these blocks.

### 0.100.0 · Text and graphics in switched Profiles

[Chromium](https://github.com/chromium/chromium/blob/main/chrome/browser/chrome_content_browser_client.cc#L5007-L5032) reads `intl.charset_default` and `disable_3d_apis`. [Electron](https://github.com/electron/electron/blob/v45.8.3/shell/browser/web_contents_preferences.cc#L442-L487) can set the fallback encoding and restrict WebGL 1 and 2 at view creation. [The Profile controls](../src/ui/webui/Other.tsx) are local additions. [Normalized encodings](../src/shared/pageDefaults.ts) exclude UTF-16, stateful encodings and unknown labels. The controls leave hardware acceleration independent.

A Shift_JIS sample alone can't demonstrate fallback. [Blink can detect it](https://github.com/chromium/chromium/blob/main/third_party/blink/renderer/platform/text/text_encoding_detector.cc) even in a Profile with a different default. The [switch test](../tests/e2e/arcSwitch.spec.ts) serves unlabelled UTF-8 bytes over loopback HTTP. It checks the resulting text, changing the Profile fallback, precedence of HTTP, HTML and byte order marks, a second Profile and a reset. It checks Chromium’s WebGL refusal reason because machines without a graphics driver can also fail to create a context.

### 0.100.0 · Saving a page from an extension

[Chrome’s API](https://developer.chrome.com/docs/extensions/reference/api/pageCapture) takes one tab ID and returns a Blob. In Chrome for Testing 159 an optional grant was absent until permission. With the required permission, a loopback test returned a Blob with an empty media type and text from below the viewport. This matches [Chromium’s file-backed Blob](https://github.com/chromium/chromium/blob/main/extensions/browser/api/page_capture/page_capture_api.cc#L185-L225). [The extension preload](../src/preload/extensionTabs.ts) creates the Blob in the requesting page or worker.

[Arc Rebuilt](../src/main/extensionPageCapture.ts) uses Chromium’s [in-memory snapshot](https://chromedevtools.github.io/devtools-protocol/tot/Page/#method-captureSnapshot). Electron lacks the frame filter used by Chrome. Arc Rebuilt requires one origin throughout the frame tree, a fresh user action and confirmation for each save. The [browser checks](../tests/e2e/extensionCapture.spec.ts) exercise both caller types, an embedded page on a second origin, cancellation and revoking a permission during a request.

### 0.100.0 · Settings icons and the frame edge

The [Appearance, Downloads and About samples](https://github.com/crabrowser/cra/issues/1768) start with a single horizontal strip of the grey window frame above the rounded top corners. The [comparison](../tests/e2e/browserSettings.spec.ts) includes it in the crop only. Coordinates relative to the document are one point higher. This keeps the [56-point toolbar](https://github.com/chromium/chromium/blob/156.0.8078.159/ui/webui/resources/cr_elements/cr_toolbar/cr_toolbar.css), its 24-point mark at y = 16, the compact menu button at y = 12 and the first Settings menu item at y = 64.

[Chromium’s Settings menu](https://github.com/chromium/chromium/blob/156.0.8078.159/chrome/browser/resources/settings/settings_menu/settings_menu.html) names the icons. The [extractor](../scripts/settings-icons.py) takes the rounded variants and the external link symbol from the same public source release as the page menu. On Linux the average absolute pixel difference across those 16 icons dropped from 0.149 to 0.079. Each icon is normalized by its reference coverage. The [toolbar and drawer tests](../tests/e2e/webToolbar.spec.ts) cover both appearances, focus and cancellation.

### 0.100.0 · Chrome constants in extension pages and workers

In two fresh test Profiles, the same extension compared the names and values available in its page and its Manifest V3 worker. The [preload](../src/preload/extensionConstants.ts) adds 32 missing names with 175 values that match Chrome for Testing 159 in both contexts. It keeps existing host definitions and leaves missing modules alone. [One integration check](../tests/e2e/extensionConstants.spec.ts) queries normal windows, creates a cyan tab group in Today and searches completed downloads using the supplied constants.

The [Chrome storage limits](https://developer.chrome.com/docs/extensions/reference/api/storage#property-sync) differ. Electron accepted both a string with 8,192 characters plus its key and a batch of 513 small entries in a test extension's local `storage.sync` area. The preload leaves the host’s limits intact.

### 0.100.0 · Reveal a file from a download manager

[Chrome’s downloads API](https://developer.chrome.com/docs/extensions/reference/api/downloads#method-show) has two Finder commands. Both return immediately. The host resolves `show` by numeric ID within the extension’s Profile and `showDefaultFolder` using that Profile’s download preference. No directory path crosses the extension bridge.

The browser checks the grant, the active window and the Profile again after looking up the file. A listener can call `show` during the completion event, before the file’s identity has been recorded. The [reveal handler](../src/main/extensionDownloads.ts) waits up to twenty short intervals for this exact transfer and still requires a matching file version. The [browser test](../tests/e2e/extensionDownloads.spec.ts) changes the file in place, tries from a second Profile and selects a custom folder for a Manifest V3 worker.

### 0.100.0 · One-time opening from a download manager

[Chrome’s open method](https://developer.chrome.com/docs/extensions/reference/api/downloads#method-open) requires `downloads`, `downloads.open` and user interaction. With an absent ID, Chrome for Testing 159 returned a rejected Promise in both a page and a Manifest V3 worker. A callback received `runtime.lastError` instead. The older TypeScript declarations still say `void`.

[The browser](../src/main/extensionDownloads.ts) records the gesture when an extension receives a toolbar action, command, menu selection or native input in an extension window or panel. One attempt consumes it, including a refusal. Both grants must be live before the input and remain valid after the native question. The gesture expires in five seconds. The selected tab, Profile and focused window must still match. Only a verified, non-executable document or media file from the original transfer can reach the default app. The question shows the filename, source origin and requesting extension, with **Cancel** selected.

[The desktop tests](../tests/e2e/extensionDownloads.spec.ts) exercise a native key, a pointer click, a page, a background worker and separate permission review. They intercept the operating system call and change the downloaded file while the question is open. They also cover cancellation, replay, changes to executable mode and permission removal.

### 0.100.0 · Attachments, Profile changes and pasted spaces

I checked [a report about blank tabs](https://github.com/crabrowser/cra/issues/3163) against the running browser. A link with `target="_blank"`, explicit `opener` and `noopener` links and both forms of `window.open` each made one request and saved one file. [The test](../tests/e2e/pdfDocuments.spec.ts) checks the selected tab, Today and Archive. [A second test](../tests/e2e/downloadProfiles.spec.ts) closes the initiating tab during a transfer, changes Profiles and saves another file with the same name. The first transfer still belongs to the original Profile on disk and after relaunch.

[Spaces in addresses](https://github.com/crabrowser/cra/issues/3160) already survive the bar. [Local paths](../tests/e2e/localFiles.spec.ts) written as `file:/…`, `file:///…` and `file://localhost/…` offer **Open File** alone. Each suggests the same path to the system file picker. Cancelling leaves the text editable. [View Source](../tests/e2e/viewSource.spec.ts) preserves the query, with its space escaped once.

### 0.100.0 · Fractional positions in Settings

I compared sixteen variations in the [Mac test run](https://github.com/AndyTechCoder/arc/actions/runs/52831833143) with [Arc’s Appearance page](https://github.com/crabrowser/cra/issues/1768). At a width of 1,266 points the nearest sample put the card at 353 + 37/64 points. Moving by 5/64 from the preceding layout reduced the normalized difference for **Font size** from 7.9% to 0.7%. All eight sampled row and menu values had less than 1% difference. This measures the letter shapes on the same baseline, independently of background color.

The [Chromium layout](https://github.com/chromium/chromium/blob/156.0.8078.159/chrome/browser/resources/settings/settings_ui/settings_ui.html) uses a base column of 680 ÷ 0.96 points. With the menu constrained to 266 points, the central column takes half the remaining width. Accounting for the one-point rim on both sides gives the observed offset. [Section headings](https://github.com/chromium/chromium/blob/156.0.8078.159/chrome/browser/resources/settings/settings_page/settings_section.css) inherit 108% of 13 points. The [browser test](../tests/e2e/browserSettings.spec.ts) checks these values before rounding. The [seven-point dropdown arrow](https://github.com/chromium/chromium/blob/156.0.8078.159/ui/webui/resources/cr_elements/md_select_lit.css) is a 2:1 triangle centred vertically in the field. Its normalized pixel difference on the Linux test display went from 25.8% to 7.1%.

### 0.100.0 · Dragging a switch

[Chromium’s switch](https://github.com/chromium/chromium/blob/156.0.8078.159/ui/webui/resources/cr_elements/cr_toggle/cr_toggle.ts) treats five horizontal points as an intentional drag. [Settings and Extensions](../src/ui/webui/BrowserSwitch.tsx) now capture a press on the track, change the value as the pointer crosses the threshold and allow reversal until release. Moving further in the selected direction leaves the value unchanged. The follow-up click is consumed, including when a drag made no change. The row label still works as a button.

The [26 × 16 pt track](https://github.com/chromium/chromium/blob/156.0.8078.159/ui/webui/resources/cr_elements/cr_toggle/cr_toggle.css) keeps each knob centre eight points from the end. At rest the off and on diameters are 8 and 12 pt. Holding the button adds 2 pt. The knob moves and changes diameter in 80 ms with linear timing. The [Settings test](../tests/e2e/browserSettings.spec.ts) presses, drags both ways, releases and checks key repeat. [Developer mode](../tests/e2e/extensionManager.spec.ts) also opens by dragging its switch.

### 0.100.0 · About Arc

[Chromium’s About page](https://github.com/chromium/chromium/blob/156.0.8078.159/chrome/browser/resources/settings/about_page/about_page.ts) spins its logo ten turns counterclockwise in half a second. I used the same timing curve and the [regular product name weight](https://github.com/chromium/chromium/blob/156.0.8078.159/chrome/browser/resources/settings/about_page/about_page.css), and kept the independent project name and actual engine version visible. Clicking the logo again starts a fresh spin. Enter and Space work too. The [browser test](../tests/e2e/browserSettings.spec.ts) checks the animation and macOS Reduce Motion behavior. Disabling animations in Arc Rebuilt also suppresses the spin.

### 0.100.0 · You and Google

[Arc’s Settings rail](https://github.com/crabrowser/cra/issues/1768) uses **You and Google** at the top. I opened the [People page](https://github.com/chromium/chromium/blob/156.0.8078.159/chrome/browser/resources/settings/people_page/people_page.html.ts) and its children in a fresh Chrome for Testing 159 Profile. It directed `/account` and `/syncSetup` to `/people`. Those addresses now lead to the same section at `arc://settings`. The Profile portrait and **Customize profile** both lead to the existing editor.

On `arc://settings/googleServices`, **Improve search suggestions** shares the setting with Search engine. Both respect the chosen provider. Changing it leaves other Profiles and the global default alone. The [browser test](../tests/e2e/browserSettings.spec.ts) switches it both ways, finds it through Settings search and restarts. The page omits Chrome sign-in and Google’s browsing data collection. Neither is supported here.

### 0.100.0 · Import bookmarks and settings

I compared the dialog in a fresh Chrome for Testing 159 Profile with [Chromium’s People page](https://github.com/chromium/chromium/blob/156.0.8078.159/chrome/browser/resources/settings/people_page/people_page.html.ts). The link and `arc://settings/importData` open the dialog over You and Google. No file picker opens until **Choose File**. The first source imports into the Profile’s bookmark collection using the same file limits and revision checks as Bookmark manager. **Arc** opens the switch review. **Sidebar or history file** opens the separate import flow.

The [bookmark test](../tests/e2e/bookmarks.spec.ts) cancels both the page dialog and native picker, imports a nested folder with one accepted link and one rejected link, checks Undo, imports again and opens the Arc switch. It compares pinned tabs and source bytes, then checks the result after relaunch.

### 0.100.0 · Activating the browser as Settings closes

[One Mac run](https://github.com/AndyTechCoder/arc/actions/runs/52823967227/job/163516521687) left the browser hidden after closing Settings. I reproduced this by delivering activation in the accepted close event while the window still reported itself visible. The active window lookup now excludes a frame from the moment the close is accepted. If an unload check or another dialog prevents the close, the frame still counts. [The test](../tests/e2e/windows.spec.ts) cancels once, then closes the same Settings window and retrieves the same browser.

[An Intel Mac trace](https://github.com/AndyTechCoder/arc/actions/runs/52836542370) followed the minimized shell for 36 seconds with 30 tabs in Today. The largest burst after minimizing coincided with V8 marking and compacting the heap. The renderer working set fell from 250 to 207 MiB. A separate layout pass ran later. This single synthetic run measures the shell process, excluding the tabs’ renderers.

### 0.100.0 · Clicks that land on different rows

[A report about a single click starting Rename](https://github.com/crabrowser/cra/issues/3139) reproduced here when the second click landed on a folder after a different row received the first. I kept Chromium’s double-click timing and checked the identity of the row or split pane and the window’s focus history. The [Sidebar tests](../tests/e2e/tabTitles.spec.ts) change the hit target in both directions. Genuine double-clicks still rename tabs and folders. [Favorites](../tests/e2e/favorites.spec.ts) still return to their saved page.

I also checked [leaving a split name untouched](https://github.com/crabrowser/cra/issues/3138) and [unpinning](https://github.com/crabrowser/cra/issues/3145). Return and blur preserve the two live labels. Pinning the split and moving it back to Today preserves the selected row, both documents and an unsent draft.

### 0.100.0 · Button text on Downloads

[The Mac comparison](https://github.com/AndyTechCoder/arc/actions/runs/52838588040) sampled ten minimum widths against [Arc’s Change button](https://github.com/crabrowser/cra/issues/1768). At the [Chromium minimum](https://github.com/chromium/chromium/blob/156.0.8078.159/ui/webui/resources/cr_elements/cr_button/cr_button.css) of 5.14 em the system text used 47 + 35/64 points, flanked by 16 points of padding and a one-point border. Rounding the control to 82 points moved the label left by 15/64 of a point. Comparing the normalized text masks gave a difference of 0.142 before the change and 0.012 afterward. The bundled fallback font is narrower, so the 82-point minimum stays in place outside macOS. The [Settings test](../tests/e2e/browserSettings.spec.ts) checks the Mac inset before rounding the control bounds.

### 0.101.0 · Time-limited site blocks

Chromium’s [content setting preferences](https://github.com/chromium/chromium/blob/156.0.8078.159/components/content_settings/core/browser/content_settings_pref.cc) record expiration separately from the lifetime and session model. The switch decodes the [absolute timestamp](https://github.com/chromium/chromium/blob/156.0.8078.159/base/json/values_util.cc) in microseconds since 1601 and rounds up to the next whole millisecond when needed. It skips elapsed blocks, session-only rules, unsupported scopes and grants. Repeated old and new names for one restriction keep the longest applicable block.

A browser test opens a page with two scripts blocked by a domain rule. After a simulated wake past its deadline, the rule disappears from the open Settings tab and both scripts run on reload. Later notification and image blocks remain. The import test checks the original deadline against the selected Profile and confirms a grant alongside the block stays behind.

### 0.101.0 · Download manager filename suggestions

I measured `downloads.onDeterminingFilename` with a Manifest V3 extension in Chrome for Testing 159.0.8154.107. The test served a text attachment from a local server and left Chromium’s native download behavior at its default. For the same ID, `onCreated` showed an empty filename, the listener received `Guide.txt` and `onChanged` reported the chosen destination. An extension gets the filename here without the local folder.

The [renderer binding](https://github.com/chromium/chromium/blob/156.0.8078.159/chrome/renderer/resources/extensions/downloads_custom_bindings.js) accepts the first answer and keeps the callback live only for a listener returning true. The [browser implementation](https://github.com/chromium/chromium/blob/156.0.8078.159/chrome/browser/extensions/api/downloads/downloads_api.cc) uses a 15-second deadline. Browser tests cover a page listener, a worker that waits for a lookup, a competing manager, revocation and cancellation after the last byte arrives. The recreation uses load order for competing suggestions and requires confirmation for replacement.

### 0.101.0 · Full screen and keyboard permissions

The [Chromium registry](https://github.com/chromium/chromium/blob/156.0.8078.159/components/content_settings/core/browser/content_settings_registry.cc) distinguishes a keyboard lock request from mouse lock and treats automatic full screen as a separate permission. In Chrome for Testing 159.0.8154.107 with KeyboardLockPrompt enabled, the **Keyboard override** page has two default choices and two lists with Add buttons. **Automatic full screen** shows only the lists. Site details lets a user opt in for a single origin. The [full screen implementation](https://github.com/chromium/chromium/blob/156.0.8078.159/content/browser/web_contents/web_contents_impl.cc#L12806-L12823) also checks the time since the last exit.

Tests use a local site that locks Escape and handles key events. A separate page asks for full screen without user activation, exits, tries again immediately and later enters from a click with the exception removed. Both permissions require a secure top-level origin. The importer carries supported blocks and their expiration dates. The layout check measures the 160 × 24 filter, 49-point choices and 67 × 36 buttons against Chromium. The generator in `scripts/settings-icons.py` now reads the category symbols from Chromium’s settings and privacy icon sets and checks their view boxes.

### 0.101.0 · Recent activity and Site settings

Chrome for Testing 159.0.8154.107 at 1266 × 840 CSS pixels places the first Location row at y = 320 and the first disclosure at y = 644. The camera icon starts 20 points inside the card and the label starts at 60. The [site settings page](https://github.com/chromium/chromium/blob/156.0.8078.159/chrome/browser/resources/settings/site_settings/site_settings_page.ts) groups content settings separately. The recreation includes the available categories and restores the open groups, focused button and scroll position after a subpage visit.

The [recent settings helper](https://github.com/chromium/chromium/blob/156.0.8078.159/chrome/browser/ui/webui/settings/recent_site_settings_helper.cc) orders sites by the newest current change. With more than three sites, the fourth site’s newest change sets a cutoff within the top three. Location, camera, microphone, notifications and background sync have priority in the [summary](https://github.com/chromium/chromium/blob/156.0.8078.159/chrome/browser/resources/settings/site_settings/recent_site_permissions.ts). A test uses an HTTP origin with a port and a second HTTPS origin, changes a decision, resets it and reopens the browser.

On Electron 45.8.3, a local test embedded localhost from a loopback IP and enabled Chromium’s third-party cookie blocking. With a user gesture and a test-only grant, the Storage Access API promise resolved and the permissions query reported granted. The frame still reported no storage access and could not read the unpartitioned test cookie. The Embedded content page therefore exposes the effective cookie setting. It makes no promise of per-pair grants.

### 0.101.0 · Safety Check and unused permissions

I set temporary grants for localhost and a reserved test domain in Chromium 159, then reopened a disposable Profile with two examples of removed permissions. The Site settings entry led to `chrome://settings/safetyCheck`. At 1266 points the review occupies a 680-point card with an 88-point header, 64-point site rows and a 20-point undo glyph. The recreation reports local password filling, browser versions and HTTPS warning settings. Chromium’s password, update and Safe Browsing services are separate.

Chromium’s [content settings utility](https://github.com/chromium/chromium/blob/156.0.8078.159/components/content_settings/core/browser/content_settings_utils.cc) rounds visits to seven days relative to the Windows epoch. Its [unused permissions manager](https://github.com/chromium/chromium/blob/156.0.8078.159/chrome/browser/ui/safety_hub/unused_site_permissions_manager.cc) checks for visits strictly older than 60 days and gives unscheduled grants a fresh interval. [Safety Check](https://github.com/chromium/chromium/blob/156.0.8078.159/components/safety_check/safety_check.cc) retains the review for 30 days. The [preference](https://github.com/chromium/chromium/blob/156.0.8078.159/chrome/browser/ui/safety_hub/safety_hub_prefs.h) is separate from the removed items themselves.

Tests exercise old camera and microphone decisions, a domain with two eligible grants, one visited origin with an explicit port, wake, restart, the cleanup opt-out and undo after a later denial. The Profile tracks only eligible grants. Clearing its site permissions also discards its weekly records and pending reviews.

### 0.102.0 · Filling a saved address

The picker uses the [HTML autofill field names](https://html.spec.whatwg.org/multipage/form-control-infrastructure.html#autofill) for the address fields supported by the switch. Chromium’s [address filling code](https://github.com/chromium/chromium/blob/156.0.8078.159/components/autofill/core/browser/filling/addresses/field_filling_address_util.cc) distinguishes multiline street addresses from single-line fields. Arc Rebuilt keeps a line break in a text area and uses a comma and space in a text field. The isolated confirmation and unchecked fields are local design choices.

A test imports a synthetic Arc Profile, selects two fields from its saved address and checks that the result contains only those values and the original postal code. The browser tests use a reserved test host. They cover separate recipients, billing, a nonempty city, duplicate fields, hidden fields, a changed submission address, a replaced control, field length limits and the order of the first input event. No list of option labels, typed text or site-defined names is sent to the picker.

### 0.102.0 · Default permission controls

I compared Chromium’s Location, Camera, Images, Sound, and Notifications pages at 1,266 points. The default control begins 20 points inside the card. The icon starts at 56 and the text at 82. A second line under the blocked choice increases its row height from 49 to 65 points. Camera and Location show existing decisions without Add buttons. The keyboard, full screen, camera and images tests measure both controls and the sections below them.

[WebUI settings icons](../scripts/settings-icons.py) includes 21 more symbols, using the blocked variants in Chromium 156’s [privacy set](https://github.com/chromium/chromium/blob/156.0.8078.159/chrome/browser/resources/settings/privacy_icons.html.ts) and Settings. The extra local controls for pointer lock, screen wake lock, persistent storage and Bluetooth use Lucide for the blocked icon. The device categories keep the Profile’s per-site controls, including **Can ask**. The browser never pairs a device on behalf of a site.

### 0.102.0 · Quiet site requests

Chromium’s [preference names](https://github.com/chromium/chromium/blob/156.0.8078.159/components/content_settings/core/common/pref_names.h) and [registered defaults](https://github.com/chromium/chromium/blob/156.0.8078.159/chrome/browser/permissions/quiet_notification_permission_ui_state.cc) pair `enable_quiet_permission_ui` with `enable_cpss` for each category. I changed Notifications to **Collapse all** and Location to **Expand all** in a disposable Chromium 159 Profile. After quit, the corresponding boolean pairs were true/false and false/false. A fresh Profile starts with **Collapse unwanted requests** selected.

The switch accepts those booleans independently of the deny rules. Contradictory pairs or non-boolean values keep the local default. The address buttons open the existing Arc-style permission prompts. The rule based on three consecutive dismissals is a local approximation of adaptive requests. The browser does not call Chromium’s permission prediction service.

### 0.102.0 · Nested Boost designs

Arc 1.178.2’s BoostData record has a title and host pattern beside an optional InternalData object. The latter holds the font, text transform, zoom, colors, Zaps and code. Previously the switch could look inside the object and lose the host around it. It now checks the outer and inner Profile and host identifiers together. A record without a Profile follows the account-level destination picker.

The switch fixture covers a dictionary with alternating BoostID and design records, a wrapped object, a JSON string and conflicting owners or hosts. Designs start disabled. The importer accepts single hosts only, and the original files remain untouched.

### 0.102.0 · Reviewing a Boost script

Arc 1.178.2’s Boost records can carry a JavaScript string inside the design, or a flag indicating that code exists. The flag and a Boost ID alone cannot reconstruct source text. Compare a local pair of designs with a cached account record. An inconsistent embedded site disqualifies the script. The destination for shared designs applies to shared drafts too.

The switch separates design import from script approval. In the Home fixture, select one draft and leave a second one unchecked. After restart the visual changes can be enabled in Fieldwork without granting the code access. Opening the JS tab, canceling review or editing CSS also leaves it inactive. Approve only the exact origin in the test browser. The separate window case exercises discard after a CSS edit. These are safeguards for moving between browsers, independent of how Arc shares a Boost.

### 0.102.0 · Personal Boost style sheets

Arc’s design record stores a CSS string. A personal sheet can contain more than the small set of declarations available to public Boost links. The switch offers those sheets as separate text drafts. The shared link format and its allowed rules stay the same.

The fixture uses a personal media query and an independent script. Both travel under the original Boost title. Opening Code, turning on the design and canceling review leave the test page unchanged. After CSS approval a 13 px heading spacing persists across restart and pages on the same origin. A page at a second port on the same host keeps its original spacing. The JavaScript stays off.

### 0.102.0 · Editing site exceptions

Checked on a clean Chrome for Testing 159.0.8154.107 Profile at 1266 × 840 in both appearances. The links below point to the source version used by this build, Chromium 156.0.8078.159. In **Site settings → Images**, the [site entry](https://github.com/chromium/chromium/blob/156.0.8078.159/chrome/browser/resources/settings/site_settings/site_list_entry.html) has a 16-point icon, its title starts 32 points into the row and its action button is 32 × 32. The 128 × 124 menu opens at the top right of that button and has three 36-point rows. Camera and Location use a delete button. Opening a single site and returning with the subpage arrow goes back to Images and clears its local filter. The default globe uses Chromium’s [light and dark assets](https://github.com/chromium/chromium/blob/156.0.8078.159/ui/resources/ui_resources.grd) at one and two times scale. Copyright The Chromium Authors. See [the license](../assets/page-menu/LICENSE).

Add and Edit are 512 × 198, with a 472 × 36 input starting 20 points from the left and 75 from the top. A one-line error adds five points to the height. The backdrop has 60% black. The tests cover the dialog’s keyboard loop, cancellation, validating the field, changes from another window, exact origins on nonstandard ports, domain blocks, device exceptions and the actions on live pop-up and download rules. Permissions remain limited to single web origins. Ambiguous addresses, paths and wildcard grants stay unavailable here.

### 0.102.0 · One site in More Settings

In Chrome for Testing 159.0.8154.107, [Site Details](https://github.com/chromium/chromium/blob/156.0.8078.159/chrome/browser/resources/settings/site_settings/site_details.html) at 1,266 × 840 points places the usage row at y148 and the reset button at y220. The first selector starts at y262. The controls measure 200 × 36, on a 48-point pitch that grows by 16 for a line of secondary text. The reset and delete prompts measure 512 × 141 and 512 × 227 for a short host. The site title keeps the HTTP scheme, omits HTTPS and preserves explicit ports, including bracketed IPv6 hosts. The storage and sign-out symbols come from the [All sites icon set](https://github.com/chromium/chromium/blob/156.0.8078.159/chrome/browser/resources/settings/site_settings/all_sites_icons.html.ts).

The controls follow capabilities available here. The built-in filters and automatic Picture in Picture mirror Site Control Center, including its **Off for Today** choice. Motion sensors still require permission. **Delete data** warns about device access, sign-outs and offline data. The [browser checks](../tests/e2e/siteControls.spec.ts) save a draft in local storage, cancel the dialog, check that the draft survived and then delete it. Local storage can fall outside the quota estimate. Keyboard focus and pointer hover both reveal the action at zero measured usage.

### 0.103.0 · Find in the switch review

This is a convenience for the local transfer. The browser’s Find command targets visible review text while the switch is open. It leaves hidden disclosures, background tabs and source files alone. On the receipt, opening and closing **What was copied** updates the count. The [browser tests](../tests/e2e/arcSwitch.spec.ts) exercise first launch, the native menu above a running page, search across 88 download matches and moving keyboard focus to a result without changing any selection.

### 0.103.0 · Names for imported Profiles

A switch creates fresh Profile IDs. **Copy as** changes the display name for a selected copy, including destination pickers for exported Spaces and Archive groups. It keeps the original name and directory on the local receipt so another scan can flag a possible repeat. Matching names alone never link records. When comparing a different saved version in the same scan, only selections with the same source name and folder retain an edited name. Unchecking a Profile clears its edit.

The [switch tests](../tests/unit/arcSwitch.test.ts) exchange names on two Profiles and check the owner IDs in Spaces, history and the receipt. The [desktop tests](../tests/e2e/arcSwitch.spec.ts) change a sidebar version, switch into an occupied workspace, rename the result in Settings after restarting and check both the destination and a repeat scan.

### 0.103.0 · Clean addresses on the Mac clipboard

The [essential shortcuts window](../src/ui/essential.html) describes ⇧⌘C as copying the current URL without trackers. [Escaped field names](https://github.com/crabrowser/cra/issues/3195) and [unmatched brackets in titles](https://github.com/crabrowser/cra/issues/3196) provided useful test cases. The cleaner recognizes a single layer of ASCII escapes in known keys. Its comparisons leave the remaining fields in their original order with their original encoding. Signed URLs with recognized signature fields pass through intact.

For a single web address, [Electron’s ClipboardItem](https://github.com/electron/electron/blob/v45.8.3/docs/api/clipboard-item.md) offers the same cleaned URL as text and as a native Mac link. It sends no page title. AppKit can offer Paste and Go for a declared URL on older versions of macOS. Markdown, multiple links and local file paths remain text. The [desktop check](../tests/e2e/commandEditing.spec.ts) also checks the live tab and the address of the underlying document.

### 0.103.0 · All sites

I compared Chromium 156’s [site entry](https://github.com/chromium/chromium/blob/156.0.8078.159/chrome/browser/resources/settings/site_settings/site_entry.html) with a 1266 × 840 Chrome for Testing 159.0.8154.107 Profile containing cookies, local storage and Cache Storage for reserved domains. The first row starts at y236, with 58 points between domains. The title starts 72 points inside the card and the first child adds 60. The remove button uses [icon_delete_gray.svg](https://github.com/chromium/chromium/blob/156.0.8078.159/ui/webui/resources/images/icon_delete_gray.svg). The per-site and all-data confirmations measure 512 × 180 and 512 × 204 with one-line labels. The card keeps the [measured Mac position](#01000--fractional-positions-in-settings).

[The new checks](../tests/e2e/allSites.spec.ts) return to the same scroll position after opening the 42nd host in a list, leave the other Profile’s cookies untouched and keep origin-specific preferences when clearing shared cookies. They also measure storage after closing a tab, without loading the site again. [Stored site data](privacy.md#stored-site-data) explains the limits. A filter applies to individual entries before grouping. Selecting one port excludes a shared cookie row. Sending that port to Electron’s general cookie deletion call would also delete the host’s shared cookies. Such a selection now removes only the chosen origin’s storage.

### 0.103.0 · Zoom, PDF and link providers

In Chrome for Testing 159.0.8154.107 I opened PDF documents, Zoom levels, Protocol handlers, Third-party cookies, Fonts, Images, Security, Manage search engines and Google services at 1266 × 840. Each subpage starts at y56, has a minimum height of 784, square corners and 60 points of bottom padding. The individual cards on top-level pages keep their rounded corners.

The [zoom list](https://github.com/chromium/chromium/blob/156.0.8078.159/chrome/browser/resources/settings/site_settings/zoom_levels.html) identifies the host 92 points inside the card. The 32-point remove controls start at x628 and advance by 49 points. After deleting a keyboard-selected exception, the next control gets focus. Removing the last one puts focus on Back. **PDF documents** keeps Arc’s name and uses the built-in Chromium choice icons at y214 and y263.

I compared the [protocol handler list](https://github.com/chromium/chromium/blob/156.0.8078.159/chrome/browser/resources/settings/site_settings/protocol_handlers.html) with test mail and calendar providers. The browser groups them by task, identifies the default on a second line and keeps saved choices visible when the Profile blocks link handling. The 128 × 88 action menu lines up with the right edge of its button and stays in the page. A stored handler from Arc still needs an explicit choice under **Set as default**. The [layout checks](../tests/e2e/siteLists.spec.ts) also cover keyboard selection and a 360-point page. The icons come from a saved website visit in the same Profile or the built-in globe. Opening a list does not fetch new website icons.

### 0.103.0 · Extension details in a switch

The [Extensions routes](../src/shared/webUI.ts) accept a single package ID and an optional Permissions anchor. The [guided importer](../src/shared/arcLocalPage.ts) keeps the general list as the fallback. It resolves a saved page against its own source Profile during **Start Switch**, before testing Archive entries for duplicates. The original application does not have the recreation’s **View in saved switch** action.

The [switch tests](../tests/e2e/arcSwitch.spec.ts) save two copies with the same extension, restart and check that the original pin directs focus to the first copy’s review row without a store request. A separate test uses a locally generated package. It cancels the offer, checks approval and then confirms that the pin shows Permissions for the new version, with notifications still off. The source folder stays unchanged.

### 0.103.0 · Inspect views and extension layout

I compared Chromium’s [extension card](https://github.com/chromium/chromium/blob/156.0.8078.159/chrome/browser/resources/extensions/item.html.ts), [view labels](https://github.com/chromium/chromium/blob/156.0.8078.159/chrome/browser/resources/extensions/item_util.ts) and [manager](https://github.com/chromium/chromium/blob/156.0.8078.159/chrome/browser/resources/extensions/manager.css) with Chrome for Testing 159.0.8154.107. The test extension had two open documents using the same package path. Its 400 × 208 developer card at (340, 203) showed the ID text at y309, followed at y329 by **Inspect views**, the filename and **1 more…**. Details lists both documents. [The browser tests](../tests/e2e/extensionViews.spec.ts) check the attached document and invalidate closed and reloaded views.

I measured 17 widths from 786 to 2560 points. At 1266, Details and Keyboard shortcuts start at x338.5. At 1000 the left edge is x160. At 1001 the sidebar appears and the card moves to x272.25. At 1600 the two rails have the same width, with a 680-point card centered between them. The third column of extension cards follows a separate centering rule beyond 2168.

Electron 45.8.3’s [service worker inspection method](https://github.com/electron/electron/blob/v45.8.3/shell/browser/api/electron_api_web_contents.cc#L4030-L4045) opens the first service worker it finds. It cannot select the requested package and Profile. Arc Rebuilt limits inspection links to the [package documents it owns](../src/main/extensionViews.ts). A live popup can be inspected from inside it. The [side panel tests](../tests/e2e/extensionPanel.spec.ts) check menu ownership across window moves and retirement of the inspection target on close.

### 0.103.0 · Extension options after a version change

Chromium’s [extension options](https://developer.chrome.com/docs/extensions/develop/ui/options-page) can live in the manager or in their own tab. Arc Rebuilt keeps those two choices under the installed package’s control. The importer can recognize an Options route or match a stored package HTML path against that Profile’s manifest. It keeps a local link to the **Extension options** control. No package document opens during the switch.

The [switch test](../tests/e2e/arcSwitch.spec.ts) changes the declared path between the source and the offered package. It confirms the pin opens the current settings only on request and the old path, search and fragment stay out of the workspace. The [manager tests](../tests/e2e/extensionManager.spec.ts) cover an extension that's off and an upgrade without an options page. The [geometry test](../tests/e2e/extensionViews.spec.ts) checks that the first entry under Inspect views and Permissions is one line below its heading and indented by 20 points, matching [Chromium’s list spacing](https://github.com/chromium/chromium/blob/156.0.8078.159/chrome/browser/resources/extensions/detail_view.css).

### 0.104.0 · Reading position after relaunch

Two [restoration tests](../tests/e2e/scrollHistory.spec.ts) failed on the earlier build. Back opened an article at the top even though the saved position was 1,045 pixels down. On a different page, pressing an arrow key before the cover image arrived left the browser free to jump 1,137 pixels once it loaded.

On a page with a fixed-height body and a reserved scrollbar, both outer boxes can keep their size while the document gains thousands of pixels of scroll range. During the existing four-second wait for a saved point, the browser checks the available range every 150 ms in addition to listening for resizes. It stops as soon as the saved position fits. Pointer, touch, wheel and keyboard input can cancel the pending restore from the start of the document. These checks use synthetic pages and retain only document coordinates. A site with manual scroll restoration still controls its position.

### 0.105.0 · Changing the default search engine

[Chromium’s list dialog](https://github.com/chromium/chromium/blob/156.0.8078.159/chrome/browser/resources/settings/search_page/search_engine_list_dialog.css) uses a 360 px scroll limit. Chrome for Testing 159.0.8154.107 showed three regional options in a 512 × 322 px panel at 1266 × 840. With eight sample names in the same component it measured 512 × 538 at (377, 151). Each row was 48 px high with a 16 px icon and a 20 px radio button. I measured the first radio at (837, 259). Tab enters the selected row. Home and End select the first and last choices.

The recreation lists its supported engines and names the Profile. A custom search shows its origin. When an extension controls search, the previous choice can be restored after native review. The suggestions switch is still available on this page. In a 360 px split the alert in Chromium extended past the right edge. [The browser tests](../tests/e2e/searchPicker.spec.ts) require both buttons to stay reachable, check focus after cancel and save, and reopen the saved choice after a restart.

### 0.105.0 · Live Calendar attendance

Arc’s [June 27 and July 18, 2024 release notes](https://resources.arc.net/hc/en-us/articles/20498293324823-Arc-for-macOS-2024-2026-Release-Notes) describe declined events and joining a video call from a Favorite. The [Outlook response names](https://learn.microsoft.com/en-us/graph/api/resources/responsestatus?view=graph-rest-1.0), [Calendar attendee responses](https://developers.google.com/workspace/calendar/api/v3/reference/events) and [iCalendar participation values](https://www.rfc-editor.org/rfc/rfc5545#section-3.2.12) distinguish a confirmed event from an attendee’s decision to join.

In a local Outlook fixture, the preview treated `notResponded` as acceptance. A copy of the same block without a response could also bring back a declined meeting. The [reader](../src/main/appPreview.ts) now keeps event and response attributes separate. The [calendar](../src/shared/calendar.ts) combines duplicates for the same occurrence. An accepted event tomorrow or later in the day has its own times and stays independent.

There is no call to Graph or the Calendar API. In the [desktop test](../tests/e2e/appPreview.spec.ts), an unanswered invitation and a tentative one stay on the grid, a canceled meeting disappears and the shortcut reports no upcoming call. After the page shows an accepted response, Refresh brings back the countdown and Join opens the matching video link.

### 0.105.0 · Outlook Mail and Calendar Favorites

The Arc 1.178.2 Mac app names `outlook.cloud.microsoft` alongside `outlook.office.com`, `outlook.office365.com` and `outlook.live.com`. Microsoft [describes its current domain](https://learn.microsoft.com/en-us/microsoft-365/networking/cloud-microsoft-domain?view=o365-worldwide). The [preview](../src/shared/appPreview.ts) checks the exact HTTPS host, view and numeric account slot. A [switch test](../tests/unit/arcSwitch.test.ts) restores a sleeping Calendar Favorite on the new host with its own meeting options and leaves Outlook previews off.

I reproduced two problems with local inbox fixtures. In-page navigation to account 2 left account 1’s mail on screen. A contact list before the inbox supplied the first card. [The fix](../src/ui/sidebar/AppPreview.tsx) discards the Outlook preview and pending reads when its visible document changes. The [inbox reader](../src/main/appPreview.ts) requires an inbox path and checks visible message rows. An explicit read flag and the Mark as unread action no longer count as unread indicators. The test switches the document back to account 1 and opens the newly displayed message in that account.

### 0.105.0 · Mouse buttons over a link

[Chromium on Mac](https://github.com/chromium/chromium/blob/156.0.8078.159/components/input/web_input_event_builders_mac.mm#L237-L249) maps buttons 3 and 4 to Back and Forward. [History changes on release](https://github.com/chromium/chromium/blob/156.0.8078.159/content/browser/web_contents/web_contents_impl.cc#L4885-L4904). The browser keeps this behavior when it draws part of a page under the link address or Find field. A history button can’t click the link underneath it, jump to a different pane or return to an opener. A Command Bar or a modal sheet keeps history commands off the page.

[Desktop tests](../tests/e2e/nativePages.spec.ts) send Back and Forward over an active link and check the location and page clicks. The Mac fixture targets only the test app’s own key window. A physical mouse and third-party driver are still untested.

### 0.106.0 · Command Bar artwork

[The 71-second Arc Actions recording](https://github.com/crabrowser/cra/issues/3208) scrolls through 100 rows. The window stays at 766 × 330 pt. The first through fifth tile centers are 50 pt apart, 32 pt from the left edge, with the first at y = 94 pt. With a 24 pt tile, Unpin has a thin upright pin while Pin to a Space has a filled one. The directional splits reuse the horizontal or vertical drawing. Downloads has a circled arrow, Clear Today has bubbles, and Capture in Portrait Mode has a flower. Switch to Dark Mode has two stars. New Google Meet uses a video camera instead of the document in New Google Doc.

The [Command Bar](../src/ui/command/CommandGlyph.tsx) draws these using this Mac’s system symbols and [individual ink bounds](../src/shared/systemSymbols.ts). The symbol names, sizes and weights are inferred from the recording. A missing symbol falls back to a vector. The order in the recording reflects one person’s choices, so the browser continues to rank actions from local use.

The [same recording](https://github.com/crabrowser/cra/issues/3208) distinguishes “Clear Today” from the keyboard editor’s “Clear Unpinned Tabs” and “JavaScript Console” from “Toggle Console.” The original names and aliases remain searchable. Open General Preferences has the shortcut for Settings. The heart beside Set as Default Browser is decorative. A custom shortcut takes precedence. [Switch keeps command usage](../tests/e2e/arcSwitch.spec.ts) by ID, including for commands whose displayed titles changed.

[Actions](../src/shared/commands.ts) includes the window controls, Toggle Sidebar, Reveal Current Tab, Select All, Copy and Paste and Match Style. These rows appear after entering Actions. Entering a normal search for "quit" cannot quit the app. Quit Arc goes through the browser’s usual confirmation, including the setting to skip it. The sidebar commands share their custom key bindings with the menus.

For web pages, [the native editing commands](../src/main/commandEditing.ts) belong to the window, tab, frame and control that opened Actions. A new navigation expires the command even when it returns to the same URL. The control comparison uses a weak reference in a Chromium isolated world. The comparison returns a yes or no answer. As of 0.108, the initial check also reports which edits are available. Chromium handles the clipboard. [The isolated clipboard test](../tests/e2e/commandActions.spec.ts) changes the address and then changes focus to another input and an iframe in separate attempts. Each attempt must leave the page untouched.

The same [Actions recording](https://github.com/crabrowser/cra/issues/3208) shows **Pin to Personal**, **Focus on Personal** and **Move to Today in Test** as separate rows. The last has the shortcut for toggling the current pin. [The destination picker](../src/shared/ranking.ts) keeps these distinct from a generic Move and from folder suggestions. The [browser test](../tests/e2e/commandSpaces.spec.ts) changes the shortcut, unpins a tab, moves the live page into another Space and cancels a cross-Profile move with a draft in the page.

### 0.106.0 · Storage measurements for older sites

With [288 newer visits](../tests/e2e/allSites.spec.ts), a site with a 64 KiB cache and a cookie could show an unknown size, then disappear on clearing just the cookie. [All sites](../src/main/siteUsage.ts) now checks the full list of eligible origins within the same three-second deadline. It puts recent cookie-bearing addresses and saved exceptions first, preserves exact schemes and ports and retries a failed query once. A successful zero and a failed measurement remain distinct. The browser test checks that no origin is opened and that no paths, cookie contents or history-only entries reach Settings.

### 0.106.0 · Casting while the browser is busy

Delayed video work could leave Cast showing **Connecting** or sending stale pictures. The capture loop now waits for the current VP8 picture to finish. While it waits, the track processor keeps only the newest frame. Audio runs independently. The sender also refines its estimate of the renderer’s clock as the message queue drains, keeping the 800 ms stale-packet limit in effect. The [local receiver test](../tests/e2e/cast.spec.ts) holds back the first encoded picture for 200 ms, checks that the next one waits, verifies both tracks after an audio interruption and checks that Stop releases them.

### 0.107.0 · Join Meeting in Actions

[The recording of Actions](https://github.com/crabrowser/cra/issues/3208) and the [command availability report](https://github.com/crabrowser/cra/issues/3207) show a list that changes with the window. **Join Meeting** now appears only for an accepted, unfinished event with a video link in a live Calendar Favorite. The command can still be used early or with the automatic link set to **Never**. The Command Bar receives a yes or no answer and keeps the query in focus when the meeting ends. The [browser test](../tests/e2e/appPreview.spec.ts) changes the clock with the search open, leaving an in-person event and a tentative video invitation on the calendar.

### 0.107.0 · Closing a group of Little Arc windows

The [Little Arc window observations](https://github.com/crabrowser/cra/blob/main/docs/arc-reverse-engineering.md#L822) place **Close Little Arc Windows** in Window. Window and Actions offer it while at least one Little Arc window is available. Typing the same words into ordinary search remains a search. Both use the Dock’s close operation, which checks every document before closing the first window. [The browser test](../tests/e2e/unload.spec.ts) cancels from Window, checks the unsent draft and both panels, then confirms from Actions and checks both Archive entries. The optional switch of Command Bar preferences recognizes the corresponding action counts for this and Join Meeting.

### 0.107.0 · Swiping past a preview

[The hover problem](https://github.com/crabrowser/cra/issues/3210) suggested checking both a title tip and the interactive card anchored to a sidebar row. In the reconstruction, opening a folder by hovering prevented a swipe into Library. The [test](../tests/e2e/previews.spec.ts) now opens and closes Library under the same pointer, checks the Archive search field and follows a discrete Mac swipe to the next Space. A search opened with the folder’s own button keeps its query and keyboard focus. A hover preview yields at the start of the swipe, including when a native gesture arrives without a wheel event.

### 0.107.0 · Local calendar times and replies

When a loaded calendar presents a visible time range, Arc Rebuilt can use the language of that event or its container. The [label reader](../src/shared/calendarLabels.ts) recognizes short and long month names, today and common response labels in Dutch, French, German, Italian, Portuguese and Spanish. It uses the browser’s local calendar data. A numeric date such as 8/9 remains ambiguous and a pair of numbers such as 10–11 needs a clock marker or a local time phrase. Explicit timestamps take precedence.

[Calendar tests](../tests/unit/calendar.test.ts) exercise 144 month and language combinations, adjacent dates, overnight ranges and shared AM/PM markers. [Rendered fixtures](../tests/e2e/appPreview.spec.ts) mix French and German rows in Google, Outlook and Notion Calendar. The tests check which call appears, which invitations stay on the grid, whether a declined meeting is hidden and that titles stay out of the saved workspace.

### 0.107.0 · Reset and shortcut hints

In [Arc’s Actions list](https://github.com/crabrowser/cra/issues/3208), **Reveal Current Tab** shows ⌃␣ and **New Folder…** has no keycap. The [Mac test](../tests/e2e/commandActions.spec.ts) also checks the accessible name of the Space key and verifies that a shortcut assigned to New Folder appears on its row. The existing default shortcut still works.

**Reset all tabs in this Space** follows the tabs that the [operation](../src/main/tabBatch.ts) can reset. A Favorite or a pin in a closed folder counts. Today tabs and empty folders leave the menu item disabled and the action out of the list. That last case is a usability inference.

### 0.108.0 · Paste and Go as an option

Arc removed the automatic clipboard suggestion in [1.36.0 on March 28, 2024](https://resources.arc.net/hc/en-us/articles/20498293324823-Arc-for-macOS-2024-2026-Release-Notes). In a regular Mac window both the empty bar and New Tab now leave the clipboard alone by default. The older behavior is available through **More Settings → System → Offer Paste and Go**, an option specific to this build.

The [tests](../tests/e2e/pasteAndGo.spec.ts) cover the default, enabling it, changing the clipboard, withdrawing permission while a choice is pending and reopening the browser. The explicit **Paste URL as New Tab** shortcut works independently.

### 0.108.0 · Action icons and imported menu usage

The `arcTypeTravelIcon` and `arcTypeTravelID` fields in Arc 1.178.2’s Mac menu give more precise names than the visible labels. For example, Restore Data uses the optical drive, Add Split View uses two squares within one outline and Separate Page from Split View uses scissors. [The drawings](../src/ui/command/CommandGlyph.tsx) pair the system names with vector alternatives. Point sizes and ink boxes are estimates from the [desktop recording](https://github.com/crabrowser/cra/issues/3208). Assignments for commands without menu artwork, including the vertical split, are inferred.

A keyboard shortcut can use one ID while Actions uses another. [Switch](../src/main/arcSwitch/menuCommands.ts) translates usage separately. **Copy** and **Copy URL** keep distinct counters, as do the similarly named Reveal commands and the commands for resetting and expanding pins. If two IDs in one Profile refer to the same command, the reader still drops both. The [browser test](../tests/e2e/arcSwitch.spec.ts) switches two Profiles using the Actions ID for Downloads and checks the first row in each Profile after relaunch.

Arc’s menu has separate identifiers for **Cut**, **Paste**, **Paste and Match Style** and **Paste URL as New Tab**. The first two appear in [Actions](../src/shared/ranking.ts) for writable text controls and rich editors in the main document. Cut also requires a selection. Neither appears for password fields. Chromium does the edit. The [browser checks](../tests/e2e/commandActions.spec.ts) cover preserving italics inside a shadow root, cutting that selection, moving the selection before Return and changing a field to read-only while Actions is open.

Mac menu search terms include **Request**, **Quit App** and **Paste Without Formatting**. The latter two stay in Actions. Typing **Back** or **Forward** in Actions gives priority to the available navigation command so a match on “Backup Notes” or window cycling cannot displace it in a fresh Profile. The [navigation test](../tests/e2e/commandActions.spec.ts) changes a page’s address, goes back and then goes forward again.

### 0.109.0 · Extension shortcuts in a side panel

The [extension panel](../src/main/extensionPanelView.ts) can receive key events before the application menu. Its focused page now checks the same bindings as a browser tab. A matched key belongs to the invoked action. It cannot also start a gesture in the extension that owns the panel.

The [keyboard test](../tests/e2e/extensionPanel.spec.ts) opens a panel with its toolbar shortcut. Its textarea takes focus and accepts a draft without a click. A second shortcut invokes a named command once with the active browser tab. The first shortcut then closes the panel and returns typing to the web form. Tested on Linux with native pages and embedded webviews.

### 0.109.0 · Suggested download folders

Chromium’s [download API](https://github.com/chromium/chromium/blob/156.0.8078.159/chrome/browser/extensions/api/downloads/downloads_api.cc) checks a portable relative path after replacing percent signs with underscores. Arc Rebuilt [checks individual components](../src/main/downloadDirectory.ts), including their Unicode compatibility forms. For a download from a page, a manager’s `onDeterminingFilename` suggestion can still save automatically only if it names a single file. Subfolders always require the Save dialog. Withdrawing access while a folder prompt is open cancels the proposed save.

The user reviews missing folders and picks the file in a native Save dialog. The browser retains the destination directory identities until publication. [Tests](../tests/e2e/extensionDownloads.spec.ts) cancel each prompt before the first network request, keep an existing file using a numbered name, check the next Save location and change the parent of an unfinished transfer. [Directory tests](../tests/unit/automaticDownloads.test.ts) also cover a replacement link to the original folder, cancellation after creating a child and a new file placed there before cleanup.

For an explicit `downloads.download` request, an overwrite preference suggests the original filename in the Save dialog and shows the reason for the choice. The browser requests native overwrite confirmation and checks the chosen file again before replacing it. The [replacement test](../tests/e2e/extensionDownloads.spec.ts) cancels first and verifies that the edited document survives, then approves a new request and checks the replacement.

### 0.110.0 · Reviewing Arc’s content exceptions

In a fresh offline Chrome for Testing 156.0.8078.159 Profile, choosing **Allow** on the Site settings page for `https://site.example` wrote `https://site.example:443,*` under `profile.content_settings.exceptions`. The entries for `javascript`, `images`, `sound`, `background_sync` and `popups` all stored the number 1 and a change timestamp. Chromium’s [pattern parser](https://github.com/chromium/chromium/blob/156.0.8078.159/components/content_settings/core/common/content_settings_pattern_parser.cc) distinguishes this exact port from a wildcard.

[Switch](../src/main/arcSwitch/restrictions.ts) offers these five permanent, canonical exceptions individually. [Tests](../tests/unit/restrictions.test.ts) cover ambiguous spellings, conflicting blocks, expiration and excluded permissions. The [browser test](../tests/e2e/arcSwitch.spec.ts) switches a Profile with JavaScript blocked by default, drops selections when the Profile is deselected and verifies the reviewed site can open a window without a gesture after restart. Site settings can then revoke the exception.

### 0.110.0 · Space swatches and palette lightness

I compared the 36 named picker colors in Arc 1.178.2’s BaseAssets catalog with [the 18 measured palettes](https://github.com/crabrowser/cra/blob/main/docs/arc-reverse-engineering.md#the-spaces-primary-palette-arc-11722-17-nov-2026-issue-490-offline-arc). The first four Brand colors use sRGB. Brand5 uses linear sRGB and the other colored presets use Display P3. Retaining those channels through the 40° turn reproduces the nine measured second colors without correcting individual stops.

For every measured tone, the difference in P3 HSL lightness from its swatch is within 0.03 percentage points of a whole number. Starting at the original lightness, advance in one percentage point steps. Weight the linear P3 values by 0.2126, 0.7152 and 0.0722. The darkest tone stops at or below 0.1 and the shaded tone at or below 0.5. The middle tone starts from shaded and rises to at least 0.3. The light tone rises to at least 0.85.

The [picker and palette](../src/shared/colors.ts) reproduced 216 reported extended sRGB channels with a mean absolute difference of 0.025 and a maximum of 0.060 on a 255-point scale. These are numeric comparisons against rounded measurements. The [browser test](../tests/e2e/themeTexture.spec.ts) selects the mint preset, reads the four painted colors from a Display P3 canvas and verifies the result again after restart. Imported themes still use their own saved palette when available.

### 0.110.0 · Command and hover colors

[Measurements of the saved blue and gold palettes](https://github.com/crabrowser/cra/issues/1971) and the [Arc 1.178.1 numeric samples](https://github.com/crabrowser/cra/blob/main/Packages/CraCore/Tests/CraCoreTests/ArcThemeDataTests.swift) give a way to check the interaction colors even when an imported Space only has a base color. Both samples have a channel outside sRGB. Clipping gold before the blend changes the blue channel of its light selection from 145 to 153.

In light appearance, the field selection, current command and pointer highlight use 40%, 50% and 20% of the deepest tone over white. In dark appearance, the current command uses 65% of that tone over 45% white. Hover uses 35% over 20% white. The two layers have a combined opacity of 80.75% and 48%, respectively. An explicit saved color still takes priority.

The [browser test](../tests/e2e/gamut.spec.ts) starts from a single gold stop without a primary or semantic palette and paints the computed selection, row and Developer toolbar colors on a canvas. The first two follow appearance. The Developer toolbar keeps the dark focus over black in both cases.

### 0.110.0 · Recent Tabs and shortcut widths

The [two-tab reference](https://github.com/crabrowser/cra/issues/1526) has a 791 px frame at 2×. The test originally checked a 2× viewport on a 1× desktop. Running it with the whole browser at 2× showed a 790 px frame. The dark backing layer now starts at a whole 396 pt before scaling to its final width. Both paths show the same outer pixel, inset line, 315 px first thumbnail and 316 px second thumbnail. The [double-scale job](../.github/workflows/desktop.yml) includes this [test](../tests/e2e/switcher.spec.ts).

I measured [Close Tab and Next Tab in Actions](https://github.com/crabrowser/cra/issues/3208) against [seven variations on an Intel Mac](https://github.com/AndyTechCoder/arc/actions/runs/52921989263). At 1×, ⌘W and ⌘D were about one pixel too far right and ⌥⌘↓ about two. The [shortcut style](../src/ui/command/command.css) now uses the regular Mac padding with additional letter spacing for a second modifier. The two longer keycaps span 38 and 51 pixels and share their right edge. The [test](../tests/e2e/commandActions.spec.ts) also checks that the Actions pill has reached the screen before taking the sample.

### 0.111.0 · Tooltip colors

The [Light and Dark comparison](https://github.com/crabrowser/cra/issues/1100) uses the **browser appearance** for Archive this tab and View Library, including over a Space with its own fixed appearance. The [two dock samples](https://github.com/crabrowser/cra/issues/152) show the active Space supplies the colors when hovering over a different Space. The badge and shortcut keys both use the light hover and contrast colors. Imported title and background entries follow the browser. The neutral tab title and Site Control Center tips keep their separate dark materials.

On an uncolored Space in Light, the previous Archive tip had an RGB background of (9, 13, 79) and text of (221, 223, 255). The [browser test](../tests/e2e/tooltip.spec.ts) now reads (233, 234, 254) and (10, 13, 75). Switching the desktop to Dark while View Library is visible changes the two colors without moving the card or changing the keys. A second Space has a light sidebar and four distinct imported tooltip colors. The test paints those colors again after loading the saved Space.

### 0.111.0 · Favorite cards in a fixed Space

The [Light Calendar reference](https://github.com/crabrowser/cra/issues/992) uses the browser appearance. A [Calendar test](../tests/e2e/appPreview.spec.ts) in a Space locked to Dark exposed that changing the browser to Light previously left Mail and Calendar dark. Both now follow the browser. The Space keeps its sidebar material. [Folder previews](https://github.com/crabrowser/cra/blob/main/docs/arc-reverse-engineering.md#L3385-L3400) retain their separately measured material and position.

The [Recent Pages report](https://github.com/crabrowser/cra/issues/376) identifies the supported sites and how the preview gets its list. In the absence of a measured Figma or Notion card, this build uses the 238 pt frame, three-point Favorite overlap and light or dark material of the measured Mail and Calendar cards. A pinned row opens beside the sidebar. The [test](../tests/e2e/previews.spec.ts) checks both a two-file list and an empty list without loading Figma.

At 1× the [349 pt reference](https://github.com/crabrowser/cra/issues/992) has a 333 pt grid after the outer insets. In each row the three 106 px tiles start at x = 8, 122 and 235. Rounding the origins to half points first made the middle tile a pixel too narrow and moved the third one a pixel right. For thirds on a standard display, each origin and width now rounds independently to the nearest pixel. The Calendar icon starts at (168, 106) and the card at (225, 134) relative to the window. The [test](../tests/e2e/appPreview.spec.ts) keeps fractional widths and half-point origins on Retina displays.

### 0.112.0 · Typed addresses after a redirect

The [Chromium History backend](https://github.com/chromium/chromium/blob/156.0.8078.159/components/history/core/browser/history_backend.cc#L1159-L1218) stores the transition and its contribution to autocomplete separately. In a fresh Chrome 159 test Profile, typing a local address which redirected with 302 left the destination with transition `0xa8000001`, one visit and zero typed visits. Treating every TYPED transition as a typed address raised that destination’s score. A direct HTTP to HTTPS upgrade can keep the extra credit.

The [reader](../src/main/historySource.ts) checks Chromium’s per-visit flag. A file without that column uses the [older transition rule](https://github.com/chromium/chromium/blob/156.0.8078.159/components/history/core/browser/history_backend.cc#L369-L378). The [Command Bar](../src/main/historySearch.ts) and extension history now agree on the typed count while retaining the original transition. Running the saved Chrome test through the importer gave the same three pairs of typed and total counts as the source, (2, 2), (0, 2) and (0, 1). The [tests](../tests/unit/historyImport.test.ts) also cover removing either visit and repeating the import. The corrections apply to newly imported visits. Old copies that retained only the transition can’t identify an upgrade.

For [new visits](../src/shared/redirectVisit.ts), a redirect from the address chosen in the Command Bar keeps the original transition type. Only an unchanged address or an equivalent HTTP to HTTPS upgrade keeps typed credit. I compare the first and committed addresses. If an upgrade has intervening redirects the result can differ from [Chromium’s comparison of the first two addresses](https://github.com/chromium/chromium/blob/156.0.8078.159/components/history/core/browser/history_backend.cc#L1159-L1170).

Chromium [starts a Top Sites segment](https://github.com/chromium/chromium/blob/156.0.8078.159/components/history/core/browser/history_backend.cc#L1225-L1229) at the beginning of the chain. This build retains only its final page in History. It now avoids treating redirect destinations and typed or bookmarked Back and Forward entries as new segments. Those visits can establish a day of use when choosing imported Favorites. They receive no bonus for a direct visit.

### 0.112.0 · Favorite preview shadow

The [Light Calendar screenshot](https://github.com/crabrowser/cra/issues/992) gives an unobstructed strip to the right of the preview. Comparing the color there to the clear page gives an attenuation of 18.5%, 12.7%, 6.3% and 2.7% at offsets of 2, 8, 16 and 24 pixels from the rim. [The previous Mac build](https://github.com/AndyTechCoder/arc/actions/runs/52926918837) produced 12.3%, 7.1%, 2.8% and 0.8%. A fit along all four edges places the shadow about five points below the card with a standard deviation of 15 pt. The [browser test](../tests/e2e/appPreview.spec.ts) samples the green channel of the saved 1× window. The dark shadow is unchanged. The [updated Mac measurement](https://github.com/AndyTechCoder/arc/actions/runs/52928843892) at the same offsets gave 18.4%, 12.4%, 6.3% and 2.4%. This sample still has a slightly darker top and bottom edge.

### 0.112.0 · Reloads and URL counts

I compared three local test addresses in a fresh Chrome 159 Profile with an extension granted access to that Profile’s history. The start page had four rows in `chrome.history.getVisits` and one visit in `chrome.history.search`. Its three later rows were reloads, including Back to a reloaded page. The second page and a redirect destination each had two rows and one visit. All three URL counts now agree after importing that file. [Chromium’s writer](https://github.com/chromium/chromium/blob/156.0.8078.159/components/history/core/browser/history_backend.cc#L1439-L1467) updates the time of a reload without incrementing the existing URL’s count.

The [reader](../src/main/visitCounts.ts) starts with one for the earliest remaining visit and excludes subsequent reloads. Individual timestamps, the visible History log, error tracking and the original History database remain unchanged. The Command Bar uses the URL count. The existing indexes include every visit, so a [ranked query](../src/main/historySearch.ts) can stop once the next address could no longer enter the result. A test ranks a page with 80 reloads against pages with two and three separate visits. Another pages through ties with accented titles and checks each address appears once.

### 0.113.0 · Empty cards over a fixed Space

The [Light and Dark comparison in Arc 1.174](https://github.com/crabrowser/cra/blob/main/docs/arc-reverse-engineering.md#the-empty-card-and-the-gradients-direction-arc-1174-21-nov-2026-issue-669-offline-arc) ties the empty card to **View → Appearance**. An imported Space with its own window appearance used to change the card as well. In Light the empty page now has a white veil and dark controls, even over a navy sidebar with white text. In Dark the same card adds about 20 to each channel of the Space color and uses the Space’s ink. The default Incognito card keeps its graphite material.

The [window test](../tests/e2e/emptyCard.spec.ts) changes appearance over a fixed navy Space, switches to a fixed pastel Space and changes appearance again, checking the card pixels and address text. The combination of a fixed window appearance and the other browser appearance is inferred from the separate material measurements.

### 0.113.0 · Regional search shortcuts

I tried the [Amazon India case](https://github.com/crabrowser/cra/issues/3216) with a synthetic Arc Profile. After the switch and a restart, typing **amazon** completed the address **amazon.com**. Tab offered the active **Amazon India** shortcut. The [test](../tests/e2e/arcSwitch.spec.ts) accepts it, searches for “tea & coffee” and checks the exact origin, path and single decoded search term. The response comes from a local handler. The imported destination already won over the address completion.

The **Site Search shortcuts** section under Profile preferences lets you keep the active state from Arc or copy an active shortcut as inactive. An approved custom default takes priority. The preview shows origins and masks URL-like keywords. Only row IDs from the current scan can change the activation state. The [import tests](../tests/unit/arcSwitch.test.ts) exercise two aliases for one site, a fixed address, an inactive entry, a private query string and stale choices. The [window test](../tests/e2e/arcSwitch.spec.ts) covers filtering and pausing matches past the first forty rows.

### 0.114.0 · Missing icons on sleeping tabs

[Chromium 156](https://github.com/chromium/chromium/blob/156.0.8078.159/components/favicon/core/favicon_backend.cc#L653-L696) can look up an icon by host when a page has no mapping. Its [database](https://github.com/chromium/chromium/blob/156.0.8078.159/components/favicon/core/favicon_database.cc#L732-L778) prefers regular pages over redirects. To keep the switch local, the [reader](../src/main/arcSwitch/chromium.ts) uses this fallback only for sidebar pages in the same Profile. It also requires a matching scheme and port, a database with page types and a single unambiguous icon ID. A truncated scan disables the fallback. The exact matches for all other categories get first use of the image budget.

The [tests](../tests/unit/arcSwitch.test.ts) exercise a site on port 8443, a redirect with a different icon, an older database, conflicting pages, a broken 32 px PNG and a valid 16 px alternative. The [desktop check](../tests/e2e/arcSwitch.spec.ts) switches two Profiles with the same sleeping Favorite, restarts and checks that only the one with a local icon displays it.

### 0.114.0 · Icons on the same host

[Two local servers](../tests/e2e/favicon.spec.ts) return different pages from two ports at 127.0.0.1. The first page has a blue square and links to the second, which has no icon. The sidebar, in-memory tab and History all kept the blue square on the second port. The [navigation handler](../src/ui/browser/WebPage.tsx) now clears it before recording a new origin. Back restores the first icon. The test runs with both native views and webviews.

In [the Calendar screenshot](https://github.com/crabrowser/cra/issues/992), the graduation cap at x = 61, y = 223 pt matches [Google Scholar’s favicon](https://scholar.google.com/favicon.ico). The local fallback drawing has the same 16 × 14 px bounds in a 16 pt box at 1×. Saved and user-selected artwork still takes precedence. The other blue checkmark has no verified site attribution.

### 0.114.0 · Memory Saver levels

Arc 1.178.2’s English locale resources 5378–5383 name and describe Moderate, Balanced and Maximum. Settings resource 20516 binds the group to `performance_tuning.high_efficiency_mode.aggressiveness`. [Chromium’s preferences](https://github.com/chromium/chromium/blob/156.0.8078.159/components/performance_manager/public/user_tuning/prefs.h#L23-L51) distinguish the level from the On switch and the older timer. The [importer](../src/main/arcSwitch/preferences.ts) checks these values independently and the review shows the remembered level even when off.

[Chromium 156’s policy](https://github.com/chromium/chromium/blob/156.0.8078.159/chrome/browser/performance_manager/policies/memory_saver_mode_policy.cc#L90-L225) gives a hidden page six, four or two hours. It restarts the interval after a mode change and checks [returns to a tab](https://github.com/chromium/chromium/blob/156.0.8078.159/components/performance_manager/user_tuning/tab_revisit_tracker.cc#L139-L149). Here the counters are per live page and window. The [window checks](../tests/e2e/activeSites.spec.ts) return to one page six times and another five, then switch from Moderate to Maximum. The recreation keeps the earlier timer as an extra option, uses a minute task to check idle pages and retains its separate five-minute Energy Saver limit.

### 0.114.0 · The empty address field and the play tile

On the [349 pt Mac sidebar](https://github.com/crabrowser/cra/issues/992), the empty address hint starts at x = 43 and covers rows 59 through 68. After comparing 1,000 weight, spacing and smoothing combinations at 1×, the reconstruction uses weight 490 with 0.02 px tracking. The green channel’s root mean square error in the 143 × 20 px crop fell from 11.28 to 3.20 levels after normalizing the field backgrounds. The three dots still extend one pixel farther right. The occupied host and Retina hint keep their previous settings.

The YouTube Favorite occupies 20 × 14 px in the same capture. The [active dark tile](https://github.com/crabrowser/cra/issues/1396#issuecomment-7537458754) has a central width around 33.3 px across a tile 83 px tall. The [independent drawing](../src/ui/sidebar/FavoriteIcon.tsx) now scales down inside its 20 pt frame with a small edge filter only at single density.

### 0.115.0 · Inactive tabs and performance alerts

Arc 1.178.2’s Settings resource 20516 places **Performance issue alerts**, **Inactive tabs appearance** and site exceptions together in General. Its locale resources 5400–5405 describe the controls. Resources 11978–11985 include the alert, the singular and plural review titles and the pause actions. Switch reads only the three explicit booleans in `performance_tuning` in Local State. It ignores the notification history, last-shown timestamps and any malformed values. New workspaces keep the unmarked sidebar and start with alerts off. The separate automatic pause control exposes Chromium’s `tab_freezing.enabled` setting.

[Chromium 156’s ring](https://github.com/chromium/chromium/blob/156.0.8078.159/chrome/browser/ui/views/dotted_icon.cc#L18-L86) has a 160° stroke centered on the left and four 25° strokes on the right, with 20° gaps. A [regular tab](https://github.com/chromium/chromium/blob/156.0.8078.159/chrome/browser/ui/views/tabs/tab/tab_icon.cc#L313-L338) has room for a 20 pt ring and a 14 pt icon in the center. The icon shrinks over 250 ms and the ring fades in over one second. The recreation applies those measurements to sidebar rows, scaling for Favorites and small split icons. I haven’t verified that Arc’s native sidebar paints this Chromium indicator.

Alerts use the browser’s local sustained-CPU samples and [Chromium’s minimum interval and frequency limits](https://github.com/chromium/chromium/blob/156.0.8078.159/components/performance_manager/features.cc#L98-L130). They use Arc Rebuilt’s toast and review sheet. The [live browser test](../tests/e2e/backgroundPage.spec.ts) substitutes CPU readings for four tabs. It checks that an edited form, a site exception and the active page stay running. The fourth tab pauses only after confirmation when Memory Saver is off. Adding its site to the exception list resumes the hidden page with its scroll position and script state intact.

### 0.116.0 · Site requests per Profile

Arc 1.178.2’s resource 20515 places **Site requests** on the cookies page when the universal opt-out setting is available. Locale resources 5564–5569, 5967, 5970 and 5977 give the labels and help text. [Chromium](https://github.com/chromium/chromium/blob/156.0.8078.159/components/universal_optout/prefs.h) stores eligibility and the user’s choice separately. Arc Rebuilt offers the control without looking up a region. Importing Profile preferences takes a true `universal_optout.enabled`. It never uses `eligible` to opt someone in.

With Chromium 156’s opt-out settings enabled, both labels start 60 pt from the left edge of a 680 pt card. The first row is 64 pt tall. The second is 104 pt high after a 12 pt gap. [The icon catalog](../scripts/settings-icons.py) includes the rounded forward and front-hand paths from the 24 and 20 unit grids.

[Two browser tests](../tests/e2e/siteRequests.spec.ts) read the actual request headers at a loopback server and check the first script in a new page. One changes each preference without disturbing a draft. The other checks a frame and a service worker. Electron 45.8.3 [limits preloads](https://github.com/electron/electron/blob/v45.8.3/shell/renderer/renderer_client_base.cc#L241-L254) in subframes. The frame gets the HTTP signal but can lack the Navigator property. The test checks that the shell bridge, process and require stay unavailable there.

### 0.117.0 · New Tab Created and Copy URL

In [the Arc comparison](https://github.com/crabrowser/cra/issues/1531), the left image shows **New Tab Created** over a charcoal page with the #1A1A1A Space swatch. On its centerline the background runs from about 24 down to 18.5 on the 0–255 gray scale. The full-width button had been adding a translucent white fill and a second border in Dark. Removing both brings the Linux 1× sample to 23 and 18, and 2× to 22 and 19. The button still covers the full 42 pt height. Hovering keeps the same fill.

[The background tab observations](https://github.com/crabrowser/cra/blob/main/docs/arc-reverse-engineering.md#return-in-the-command-bar-and-closed-folders-that-keep-their-tab-arc-1171-2-nov-2026-issue-85) place the card 8 pt below the page top and 9 pt inside its right edge. Its width starts at 41%, reaches about 104% after 200 ms and settles by 400 ms. A second command adds a 4.4% pulse. The [motion test](../tests/e2e/copy.spec.ts) samples both sides of 60 ms, where five separate easing curves had introduced a pause. It repeats the command during the spring and checks the displayed size before and after the new pulse starts.

The [native page tests](../tests/e2e/nativePages.spec.ts) hold back the first video frame and still image. The page used to cover the notice during that delay, hiding its entrance. While waiting, the window shows the live document behind the controls and leaves the keyboard in the page. A separate click check covers Split View, where the neighboring pane stays in front if the notice and its shadow end outside that pane.

### 0.118.0 · Preloading connections

Arc 1.178.2’s resource 20516 identifies the Speed control as `net.network_prediction_options`. The [Chromium enum](https://github.com/chromium/chromium/blob/156.0.8078.159/chrome/browser/preloading/preloading_prefs.h) maps 0 and the deprecated 1 to Standard, 2 to Off and 3 to Extended. The [import test](../tests/unit/arcSwitch.test.ts) checks all four values, including import without approval and a second Profile that has no recorded choice.

The 680 pt Chromium 156 card puts the toggle above Extended and Standard. In a saved Profile the explanations initially stay closed. Turning the switch on selects Standard and opens its explanation. An arrow opens the two-column explanation independently of the radio selection. The radio centers are at 28 pt and their labels at 56 pt. The Help link uses [Chromium’s preloading topic](https://github.com/chromium/chromium/blob/156.0.8078.159/chrome/common/url_constants.h#L469-L471).

This version prepares a single connection through [the Profile’s Electron session](https://www.electronjs.org/docs/latest/api/session#sespreconnectoptions). It leaves full-page prefetching and Google’s proxy service out. Standard stays within a site, including the private suffix boundary. Extended allows other sites. The [browser test](../tests/e2e/preloading.spec.ts) serves the source locally and directs the connection to a loopback listener. It verifies an empty HTTP request log before navigation and the same client port on the first page request. [Separate checks](../tests/unit/preloading.test.ts) exercise cancellation during DNS, proxy routes, mixed public and private answers, and independent connection budgets.

### 0.119.0 · Typed addresses through multiple redirects

In [Chromium History](https://github.com/chromium/chromium/blob/156.0.8078.159/components/history/core/browser/history_backend.cc#L1159-L1206) only the first redirect can carry typed credit from HTTP to an equivalent HTTPS address. A later hop can return to exactly that address without inheriting the credit. Comparing just the two endpoints in 0.112.0 missed that distinction.

The browser now counts main-frame redirects for the pending navigation. The [native page](../src/main/nativePage.ts) forwards the event without its address. Committing or replacing the navigation discards the count. The [loopback test](../tests/e2e/historySearch.spec.ts) checks direct and indirect upgrades against ranked History. Only the two committed addresses appear, and the direct upgrade alone counts as typed.

### 0.120.0 · Returning from Library with the pointer at rest

While Library is open, its window can remove the sidebar and build it again. Chromium may send another `pointerover` to the underlying folder during that change. A [trace of the two swipes](../tests/e2e/previews.spec.ts) confirmed unchanged pointer coordinates and no intervening movement. At the end of the return spring, waiting another 430 ms was enough for the folder to take focus again.

[Preview handling](../src/ui/sidebar/previewHover.ts) now stays attached to the window through the whole trip. A genuine move can still start a new hover inside the same row. The [five-tile drag test](../tests/e2e/favorites.spec.ts) also checks the 0.111.0 rounding rule at both scales. In the 228 pt sidebar the fifth tile starts at x = 81 on a 1× display and 81.5 on Retina.

### 0.121.0 · First play and returning to a playing tab

[Chromium 156](https://github.com/chromium/chromium/blob/156.0.8078.159/media/base/media_switches.cc#L1779-L1795) defaults to requiring document activation for audible playback. Electron allows it unconditionally by default. In a fresh Chrome for Testing Profile the [same test page](../tests/e2e/autoplay.spec.ts) produced `NotAllowedError` on an audio element, a suspended AudioContext and a playing muted video. Clicking Listen started both audio paths. The old browser played the audio immediately. Ordinary pages and popups now use Chromium’s document activation policy. Media engagement exemptions, including Chrome’s list of popular sites, can still differ.

In a [second window](../tests/e2e/handoff.spec.ts) the native surface travels with its active media. The embedded fallback can reload the document, which loses activation. If that blocks resuming a previously playing recording, the window offers **Resume**. The [handoff](../src/main/playbackHandoff.ts) keeps the blocked element and source in an isolated world for up to five seconds. The browser checks the window, tab, URL, frame and current recording before forwarding a click. Switching the source, navigating or starting playback on the page invalidates the offer.

### 0.122.0 · Link updates arriving before a move

In a Mac test the native mouse move reached the host 133 ms after a link target update. The [connection hint](../src/main/linkPreloading.ts) now accepts either order. If the target comes first, it expires in 200 ms without any movement. Following movement, the browser waits for the pointer to settle and asks an isolated world whether the hovered HTML link still has the expected origin. The answer is a boolean. A cross-frame or ambiguous match in that order skips the hint.

The [local fixture](../tests/e2e/preloading.spec.ts) changes a link under a stationary pointer, replays a stale target and checks a valid move with the target delivered first. The [Mac Copy URL check](../tests/e2e/commandEditing.spec.ts) now checks the default clipboard setting and explicitly turns on the optional hint before requesting Paste and Go.

### 0.123.0 · Destinations in the switch review

In the two-Profile [setup test](../tests/e2e/arcSwitch.spec.ts), **Archived tabs** showed **2 of 3** and the Little Arc destination was several screens below it. Tabbing from the checked row skipped that decision. The Profile picker for Captures had the same problem.

The destination controls now follow their category in visual and keyboard order. Each Archive group keeps its own paged review. The totals, the default assignments and the checks on Profile changes are unchanged. Both keyboard tests failed on the previous layout, then passed at 1× and 2×. The tests also cover an older Archive, missing destinations, changes of Profile, Find and the saved result after restart.

### 0.123.0 · Distinguishing Spaces without changing their names

A switch with three Spaces called Fieldwork in two Profiles called Home used to show identical choices. The [switch test](../tests/e2e/arcSwitch.spec.ts) saw three bare names. It now checks the preview, the destination of a Little Arc item, and the “Open sites in Space” picker before restarting. The item stayed in the second Space of the first Profile, all three original names survived, and the source file remained byte-for-byte identical.

[Display labels](../src/shared/reviewNames.ts) compare normalized names and show a position within the list or the original Profile directory where needed. A literal name like “Notes (1)” can collide with a generated label. In that case the whole list gets positions. The choices use the original IDs. The same rule applies in the separate file importers and Air Traffic Control destination lists.

### 0.124.0 · Stationary pointer in the Mac connection check

The [Mac input comparison](https://github.com/AndyTechCoder/arc/actions/runs/52956288087) recorded a move to (70, 270) over the private DNS test link. After 67 ms, with no second move, the page reported leaving that link and entering a different one at (56, 216). Cancelling the first connection hint was correct. The [fixture](../tests/e2e/preloading.spec.ts) now lays out the links in three columns so both positions land on the same link. The test checks the status pill before each lookup. It still crosses a link quickly, rejects private endpoints, checks socket reuse and verifies the absence of page requests before navigation.

### 0.124.0 · Site icons for extension pages and workers

In the [extension test](../tests/e2e/extensionFavicon.spec.ts), a request to the extension’s own `/_favicon/` URL hung both with and without permission. [Chromium 156](https://github.com/chromium/chromium/blob/156.0.8078.159/chrome/browser/extensions/favicon/favicon_util.cc) checks Manifest V3 and the `favicon` grant, looks up the page, optionally falls back to the host and uses a default bitmap in the current appearance. The local implementation supports HTTP and HTTPS pages. It limits fallback to the same scheme, host and port. Access is for the extension’s own context. Ordinary sites and content scripts cannot request images through this path.

The Profile checks a single address in History and its imported bookmark images. A [short-lived request](../src/main/extensionFavicon.ts) holds the address on the browser side. The response checks permission again and contains only a static PNG. The Chromium 32 px defaults matched the existing 2× images byte for byte. The two 64 px defaults are from the same revision.

The tests compare the center pixel in an extension document and a worker, load a regular image, check a different Profile, deny another extension, return optional permission and undo a bookmark import. An extension that can read icons may infer whether an address has a saved icon. This is separate from sharing a bookmark tree or a list of visits.

### 0.125.0 · Hyperlink auditing

[Chromium 156](https://github.com/chromium/chromium/blob/156.0.8078.159/chrome/common/pref_names.h#L890-L891) stores this choice as `enable_a_ping` at the root of Preferences. The [browser client](https://github.com/chromium/chromium/blob/156.0.8078.159/chrome/browser/chrome_content_browser_client.cc#L4770-L4771) applies it to Blink. Arc Rebuilt imports an explicit opt-out. It offers a switch in the affected Profile so the choice can be reversed.

A loopback comparison found that Electron 45 reports both link audits and normal page beacons as `ping`. The Profile’s request handler checks for a POST with a `Ping-To` header. The [switch test](../tests/e2e/arcSwitch.spec.ts) follows links with two audit URLs after a restart, reverses the choice twice, sends page beacons alongside each click and checks Do Not Track and Global Privacy Control in separate Profiles.

### 0.126.0 · Extension privacy settings

Electron 45 exposes [Chromium’s privacy settings](https://github.com/chromium/chromium/blob/156.0.8078.159/chrome/common/extensions/api/privacy.json) for hyperlink auditing and network prediction. A callback in an extension document and a background worker went unanswered for both settings. The browser now handles `get`, `set`, `clear` and `onChange` for these two fields. The [Chromium mapping](https://github.com/chromium/chromium/blob/156.0.8078.159/chrome/browser/extensions/api/preference/network_prediction_transformer.cc) reports both Standard and Extended as enabled.

An approval is specific to one Profile and extension build. The extension can restrict a setting without replacing the user’s selection. Disabling traffic takes precedence over enabling it. An extension cannot use a write to turn on preloading without the user’s consent. Incognito requests are rejected.

[Desktop tests](../tests/e2e/extensionPrivacy.spec.ts) count real link audit posts to loopback, observe worker and document events, and pause DNS resolution to check that a new restriction cancels a pending connection. The [permission lifecycle test](../tests/e2e/extensionPermissions.spec.ts) covers restart, revocation while disabled, a version change and rollback.

A temporary Chromium 156 Profile with a local extension setting network prediction to false showed a 20 × 20 puzzle symbol 24 px before the switch. The explanatory text stays in place. The tooltip sits 14 px above the icon, with 200 px of text and 8 px of padding on each side. The [Chromium tooltip](https://github.com/chromium/chromium/blob/156.0.8078.159/ui/webui/resources/cr_elements/cr_tooltip/cr_tooltip.css) fades to 90% opacity in 500 ms after a 500 ms delay. The test checks pointer and keyboard access, spacing, focus text and dismissal.

### 0.127.0 · Frequent destinations in the Command Bar

[Arc’s ranking observations](https://github.com/cyang2020/brk/blob/3af312e171ddf6f19fa4ae9ca349aa44626945a5/docs/research/arc-command-bar-ranking/README.md#3a-the-ranking-in-use-the-ase2-weighted-scorer-known) put a Profile’s most-visited rank in the importance group with weight 2, best first and a default of 20. The [local scorer](../src/shared/historyPriority.ts) uses one-based positions for the ten actual addresses from the separate [Top Sites reader](../src/main/topSites.ts). Only an exact address receives this signal. The browser has incomplete referring chains, so the set can differ from Chromium’s.

The [desktop test](../tests/e2e/historySearch.spec.ts) pauses the scoring worker. A second query and keyboard selection complete during the pause. The more frequently chosen destination moves up after scoring, the highlighted address stays selected, and forgetting the promoted address removes it from the open list.

### 0.127.0 · Keyboard focus on extension controls

The [Mac check](https://github.com/AndyTechCoder/arc/actions/runs/52961168758) reached **Preload pages** with a valid extension indicator and a disabled switch. The tooltip disappeared before the keyboard user could read it. Returning Settings to the top and focusing the offscreen indicator reproduced this on Linux. A scroll can arrive after focus. The tooltip now follows the indicator while it remains visible and dismisses when it leaves the viewport. The regression test waits for full opacity before pressing Escape.

### 0.128.0 · Site scores from Arc

[Arc’s ranking observations](https://github.com/cyang2020/brk/blob/3af312e171ddf6f19fa4ae9ca349aa44626945a5/docs/research/arc-command-bar-ranking/README.md#3a-the-ranking-in-use-the-ase2-weighted-scorer-known) give site engagement a weight of 2 in the importance group. The [local scorer](../src/shared/historyPriority.ts) applies it to close History matches sharing the exact scheme, host and port. The Profile’s most visited rank still applies only to the exact address.

A clean Chromium profile gave the first typed navigation 3 points. [Chromium’s defaults](https://github.com/chromium/chromium/blob/156.0.8078.159/components/site_engagement/content/site_engagement_score.cc#L61-L90) give eligible navigations 1.5 points and a daily first visit another 1.5, with a limit of 15 per day and 100 total. The [History store](../src/main/visitScores.ts) multiplies the score by 0.984 per complete two hours and stops using it below 0.5. It follows [the navigation types Chromium credits](https://github.com/chromium/chromium/blob/156.0.8078.159/components/site_engagement/content/site_engagement_service.cc#L166-L177) when available. It leaves out activity signals from input, playback and installed web apps.

The [switch reader](../src/main/arcSwitch/engagement.ts) adjusts the total at preview time and drops the original timestamp. Only the newest successful visit within 28 days on the same origin can carry it with **Browsing history**. Unknown sites, wildcard settings, future dates and failed responses cannot introduce an aggregate. A foreign key removes scores with their visits during cancellation and interrupted import recovery. A partial History deletion removes the affected origin’s score even if other visits remain. The [desktop check](../tests/e2e/arcSwitch.spec.ts) switches with **Profile preferences** off, restarts, checks isolation and order and clears History.

### 0.129.0 · Familiar addresses, Favorites and recent panes

[Arc’s ranking observations](https://github.com/cyang2020/brk/blob/3af312e171ddf6f19fa4ae9ca349aa44626945a5/docs/research/arc-command-bar-ranking/README.md#3a-the-ranking-in-use-the-ase2-weighted-scorer-known) give global site rank a weight of 1 in the importance group. Lower is better, with 505 as the fallback. The [History scorer](../src/shared/historyPriority.ts) uses the [observed positions](../src/shared/siteRanks.ts) of the 383 distinct hosts in the existing address index that also appear in Arc 1.178.2’s named list. This uses one-based positions and the first occurrence of repeat hosts. The exact upstream match rule is uncertain. We allow a leading www on ordinary web ports, keep subdomains separate and leave the order of inline completions unchanged. [The desktop check](../tests/e2e/historySearch.spec.ts) compares a familiar host with a lookalike and a typed destination.

For a typed query, [open tabs](../src/shared/ranking.ts) receive equal boosts for a Favorite and a navigation less than one hour old. Each adds three points to our local comparison before the multiword title limit. This approximates the two observed equal boosts in Arc’s different scoring system. A previous explicit choice still takes precedence. [A navigation](../src/ui/browser/WebPage.tsx) belongs to its own live pane. A failed page, session resume or same-address state rewrite cannot refresh the clock. That time is local to the live page. A [large sidebar test](../tests/unit/tabSearch.test.ts) checks that prepared matches respect changes to the set of recent panes.

### 0.130.0 · Distinguishing Actions with similar names

Arc 1.178.2’s Mac menu supplies a small built-in preference for eight actions supported here. The `arcTypeTravelCandidateBump` values are 1.5 for Export Arc Notes, 1.3 for Share Arc, 0.9 for New Note in Split View, 0.5 for Toggle Sidebar and Reveal Current Tab, and 0.1 for Essential Keyboard Shortcuts, Reveal Arc Data and Copy Arc Info. The menu also includes a legacy Boost action that is unavailable here.

The [ranking observations](https://github.com/cyang2020/brk/blob/3af312e171ddf6f19fa4ae9ca349aa44626945a5/docs/research/arc-command-bar-ranking/README.md#3a-the-ranking-in-use-the-ase2-weighted-scorer-known) describe separate contributions for title coverage, trigger phrases and the fixed preference. Applying the raw preferences alone made **Copy Arc Info** lead **Copy URL** for “copy”. Our [comparison](../src/shared/ranking.ts) uses fractional title coverage for prefixes, adds a quarter point when a matching phrase also exists, and scales the menu preference to less than a tenth of a point. These are local approximations. The empty list, the minimum length before a regular search can run a command and the preference for explicit choices stay in place.

The [desktop test](../tests/e2e/commandActions.spec.ts) enters Actions with Tab, types **Note**, edits the new document, then uses a slash and space followed by **keyboard** to open the floating shortcut guide. The [unit cases](../tests/unit/commandActions.test.ts) distinguish **Notes**, **Note Split**, **Split View**, **Export**, **Export Notes** and **Download**.

### 0.131.0 · Search suggestion controls

Chromium’s [privacy schema](https://github.com/chromium/chromium/blob/156.0.8078.159/chrome/common/extensions/api/privacy.json#L110-L114) exposes `chrome.privacy.services.searchSuggestEnabled` as a [ChromeSetting](https://developer.chrome.com/docs/extensions/reference/api/privacy). The [Profile controller](../src/main/extensionPrivacy.ts) can veto a search suggestion request across all regular windows. The [request handler](../src/main/ipc.ts) checks the active Profile, engine, user preference and extension controls. It discards even a late reply from a provider that ignores cancellation. The [Command Bar](../src/ui/command/useResults.ts) removes any visible online completions while retaining local matches and the query.

[Desktop tests](../tests/e2e/extensionPrivacy.spec.ts) exercise a service worker, extension options, both settings pages and a delayed local response. Required and optional grants from earlier versions retain their original scope after a restart. The [blank window check](../tests/e2e/extensionBlankWindow.spec.ts) also exercises a [tab manager workflow](https://github.com/crabrowser/cra/issues/578) that starts with `about:blank`, adds a tab, navigates the original tab and closes just the new window.

### 0.132.0 · Live Calendar times and Favorite spacing

In [Arc’s light Calendar screenshot](https://github.com/user-attachments/assets/77e83cbc-74b3-42bd-8222-5dd6ac4f6687) the 14 pt day icon is centered in a 47 pt Favorite when there is no subtitle. With **Show Time to Next Meeting** enabled, the earlier layout positioned the countdown over the day. The [tray style](../src/ui/sidebar/preview.css) now raises the icon by 7 pt, leaves the countdown below it and allows for the larger inactive-tab ring. The gap with a countdown is an estimate. Hiding the countdown restores the measured position.

The [clock change report](https://github.com/crabrowser/cra/issues/3231) prompted checks beyond the 23 and 25 hour days in California. When clocks advance at midnight in Santiago, setting the minutes relative to the beginning of that date placed a 3 PM meeting at 4 PM. The [reader](../src/shared/calendar.ts) now sets the hour explicitly and considers a repeated hour before treating the end as tomorrow. A [desktop test](../tests/e2e/appPreview.spec.ts) switches the display to Lord Howe Island on October 4, 2026. Its 30 minute clock change previously put the 3 PM grid line at 3:30. The current time marker and meeting lengths still follow elapsed time. The 3 PM event and its hour line now start together, 42 points below 2 PM.

### 0.133.0 · Notion Calendar preview settings

Arc 1.178.2 includes `notionCalendarPreviewEnabled` in the defaults list alongside Outlook and Google Calendar. Its [preview keys](https://github.com/crabrowser/cra/blob/main/docs/arc-reverse-engineering.md#L2315-L2318) also use the earlier name `cronPreviewEnabled`. The [Switch reader](../src/main/arcSwitch/preferences.ts) accepts either boolean as one service preference. A saved Off wins a conflict. An ambiguous value cannot enable access.

**Live Calendar settings** restores individual pins and leaves the service switches alone. The [desktop check](../tests/e2e/arcSwitch.spec.ts) selects **Mail and calendar previews** separately, completes the switch, restarts and checks that the Google and Notion choices survived. The [unit cases](../tests/unit/arcSwitch.test.ts) cover both spellings, disagreement and malformed values, including an integer in place of a boolean.

### 0.134.0 · Folder outlines and Space symbols

In [the black Space](https://github.com/user-attachments/assets/99220349-6521-4504-9588-915f99deaa40) the closed folder’s front is black, its tab is 150 gray and the solid outline is 240 gray. The lightning bolt in the Space heading reaches the same value as the outline. [The red Space](https://github.com/user-attachments/assets/d15d4af8-b642-4fc6-9710-7792fe7877e1) shows the same relationship with a tinted outline. The muted value belongs to the Space name. The matching dark ink in Light is inferred.

In the [18 pt drawing](../src/ui/common/Icons.tsx), two-point arcs join the tab to the lip. The flat rear panel starts shading when the folder previews or opens. The [desktop measurement](../tests/e2e/sidebarDetails.spec.ts) samples the Space symbol and each of three folders at a pitch of 41 pt. In a 40 × 40 pixel crop around the first folder at 2×, the mean absolute green-channel difference from the black reference fell from 1.33 to 0.67 on a 0–255 scale on Linux. The curves still differ in antialiasing. This comparison uses the reference’s background and stored tones to isolate the drawing.

On the Apple Silicon runner, the same test gave 1.02 in that 40 × 40 crop. The flat part of the folder matched in all 40 rows at a column 3 pt left of center. With the icon centers aligned, Stuff, AI and Watchlist also matched their reference ink bounds at a threshold of 20 above the background.

### 0.135.0 · Space heading weight

Against the same two 2× captures, the 16 pt lightning bolt covers about 69 square points. The unmodified [Ionicons mask](../src/ui/common/SymbolMark.tsx) covered 64 on the Mac. A 0.25 pt round stroke and a 1/16 pt upward correction bring the Linux render to 68.95. The test measures integrated coverage inside the full 16 pt square so changes in shape weight are visible even when the bounds stay the same. This adjustment is specific to the measured symbol size.

The follow-up Apple Silicon check measured 69.38 square points for the 16 pt bolt. At 2×, in a 36 × 36 pixel crop, its mean absolute green-channel error against the black reference fell from 3.88 to 1.77 on a scale of 0–255.

### 0.135.0 · WebRTC routing on Switch

Chromium [stores](https://github.com/chromium/chromium/blob/156.0.8078.159/chrome/common/pref_names.h) `webrtc.ip_handling_policy` and [applies](https://github.com/chromium/chromium/blob/156.0.8078.159/chrome/browser/renderer_preferences_util.cc) a Profile default separately from per-URL exceptions. The planner retains [three recognized restrictions](https://github.com/chromium/chromium/blob/156.0.8078.159/third_party/blink/public/common/peerconnection/webrtc_ip_handling_policy.h) and warns if the source has URL rules. Electron exposes [a single preference](https://github.com/electron/electron/blob/v45.8.3/shell/browser/api/electron_api_web_contents.cc) for a page. A session-scoped [listener](../src/main/rtcPolicy.ts) applies it at creation and updates open pages on edits. The choice in [Settings](../src/ui/webui/Privacy.tsx) appears only in affected Profiles. Its wording and placement are specific to this build.

The [desktop test](../tests/e2e/siteRequests.spec.ts) checks Chromium's preference at navigation, during live edits, on a new tab, in another Profile and in a new private window. The [setup test](../tests/e2e/arcSwitch.spec.ts) covers review and import. These checks use synthetic data without starting peer connections. They do not measure transport behavior over a physical network.

### 0.136.0 · Extension routing controls

The [Chromium API](https://github.com/chromium/chromium/blob/156.0.8078.159/chrome/common/extensions/api/privacy.json) exposes `chrome.privacy.network.webRTCIPHandlingPolicy`. The bridge implements its four enum values, get, set, clear and change events in extension pages and workers. [Priority and grant checks](../src/shared/extensionPrivacy.ts) keep the most restrictive route in force. Timestamp order breaks ties between extensions. Rejecting weaker settings, requiring separate consent for older approvals and excluding Incognito are safeguards in this browser.

The [tests](../tests/e2e/extensionPrivacy.spec.ts) cover required and optional permissions, two extensions in the same Profile, independent approvals, event visibility, clearing a limit, restart, revocation and Chromium’s effective setting. The tests inspect browser preferences locally without making calls.

### 0.137.0 · Peek frame recovery

A native tab can deliver its first video frame and stop updating without reporting an error. On a moving Peek, the [page layer](../src/ui/browser/pageLayer.ts) checks for another frame once after 260 ms. If the track has stalled, a current image of that tab covers it until a new frame arrives. The check stops when the Peek settles. Reconnecting a failed stream also refreshes an older image while keeping it visible until the replacement is ready.

The [Peek tests](../tests/e2e/peek.spec.ts) freeze the first frame, change the page color and check the new image, live handoff, final cleanup and clipping during the spring. The [native page tests](../tests/e2e/nativePages.spec.ts) also hold back the entire video during a reconnect. These recovery timings come from testing this renderer.

The [Cast fixture](../tests/fixtures/castRoom.ts) now uses the same [Electron bundling settings](../scripts/electron-target.json) as the app, including the loader for built-in site icons. The Little Arc download test waits for the first chunk before pausing and comparing both windows.

### 0.138.0 · Pinned tab navigation and Developer Mode

The [2× pinned tab comparison](https://github.com/crabrowser/cra/issues/139) puts the navigation slash 4 pt past the favicon in a 4 × 15 pt box. The [sidebar](../src/ui/sidebar/sidebar.css) draws it with a rounded 2 pt stroke at 30% opacity. A resting Retina label now ends 10 pt from the row edge, with the [trailing controls](https://github.com/crabrowser/cra/issues/243) retaining their separate spacing.

The [hover report](https://github.com/crabrowser/cra/issues/189) estimates 160 ms for the title slide and subtitle fade. Holding Command changes the words in place. In Developer Mode, the host and port now also appear on pins inside folders. Hovering the favicon replaces that line while the title stays at the same height. A live pull request that shows its author keeps that byline. The [desktop measurements](../tests/e2e/sidebarDetails.spec.ts) cover both transitions, the marker, the nested row and reduced motion.

### 0.139.0 · Extension autofill controls

Chromium’s [privacy.services](https://github.com/chromium/chromium/blob/156.0.8078.159/chrome/common/extensions/api/privacy.json) separates `autofillAddressEnabled` and `autofillCreditCardEnabled`. The [privacy bridge](../src/main/extensionPrivacy.ts) applies these settings to the two manual fill offers. A restriction leaves the underlying Profile preference intact. A choice from an older version does not grant these controls. Read, set, clear and change notifications all use the same permission check.

The [form tests](../tests/e2e/savedData.spec.ts) change the effective setting while a synthetic form and an address chooser are open. They check that the corresponding menu command disappears, password filling stays separate and a late restriction prevents delivery to the page. The [extension tests](../tests/e2e/extensionPrivacy.spec.ts) cover old managed and optional grants, worker events, the consent text and restart.

### 0.140.0 · Locking during field review

An unfinished passphrase in the [field chooser](../src/ui/saved/Fill.tsx) stayed in the input if the window locked before the first submission. The form was already in its locked state and remained mounted. The lock handler now clears the field even in this case. A [desktop test](../tests/e2e/savedData.spec.ts) sends the screen-lock event during typing, verifies the box is empty, unlocks again and checks that suspend removes the list of matching entries.

### 0.141.0 · Blank Favorites

The [blank Favorite report](https://github.com/crabrowser/cra/issues/3237) prompted two [desktop checks](../tests/e2e/favorites.spec.ts). Opening a new tab from `about:blank` leaves the tile and its live page alone. Entering `about:blank` over a saved website opens a Today tab and leaves the website’s draft intact. After a restart a saved blank page is empty again.

The [switch test](../tests/e2e/arcSwitch.spec.ts) changes one Favorite and a closed tab in a two-Profile fixture. It checks both original files after the switch, the receiving Profile, the saved home, the archived address and the contents of the reopened tab. Other `about:` addresses, fragments and queries stay outside the [address parser](../src/shared/urls.ts).

### 0.142.0 · Returning from Little Arc

Restoring an archived page in Little Arc focuses the new window. On a slow Mac, the “Click to view” button in the Library could disappear before the restored page was ready. The [notice](../src/ui/store.ts) now allows 30 seconds away from the Library window and the usual 4.85 seconds on return. Those intervals are reconstruction choices. The [Archive tests](../tests/e2e/archiveActions.spec.ts) advance the clock during a short read and a long absence, then check the next restore and the new window’s Back history.

### 0.143.0 · Where a visit came from

[Chromium’s History API](https://github.com/chromium/chromium/blob/156.0.8078.159/chrome/browser/extensions/api/history/history_api.cc#L80-L132) uses the referring visit and whether a visit originated locally. Its [database](https://github.com/chromium/chromium/blob/156.0.8078.159/components/history/core/browser/visit_database.cc#L141-L190) remaps references from other devices to local visit IDs. The [reader](../src/main/historySource.ts) asks SQLite for a boolean and resolves the local references only among accepted visits. It leaves out hidden rows, forward references, missing parents and ambiguous times. A second pass [connects both ends](../src/main/visits.ts) after the URL batches have been written. Deleting either visit removes the connection.

For a new page [Chromium checks the actual referrer](https://github.com/chromium/chromium/blob/156.0.8078.159/chrome/browser/history/history_tab_helper.cc#L280-L292). The [browser](../src/main/visitReferrer.ts) matches the request to the previous visit in that same tab, including a referrer shortened to its origin. A typed address, an unrelated earlier visit or a link that sends no referrer cannot establish a connection. A page opened in a separate tab starts its own record.

The [extension checks](../tests/e2e/extensionHistory.spec.ts) import 516 visits across multiple batches, restart, grant History access and remove a page with 512 outgoing references. The [switch check](../tests/e2e/arcSwitch.spec.ts) follows two visits to the same address, including Back. A local stress run on a synthetic chain read 1,000,000 visits and 999,999 references under a 512 MB JavaScript heap limit. A 10,000-visit sample was written to a separate in-memory library and cleared.

### 0.144.0 · Following a link from a frequent site

On desktop, Chromium [groups a visit with the page that led to it](https://github.com/chromium/chromium/blob/156.0.8078.159/components/history/core/browser/history_backend.cc#L590-L649) and [excludes visits from other devices](https://github.com/chromium/chromium/blob/156.0.8078.159/components/history/core/browser/history_backend.cc#L252-L289). If you type a newspaper’s homepage and follow links to three articles, those visits help the homepage move up the list. They do not add the articles to the list. The [ranking](../src/main/topSites.ts) follows recorded connections within this Profile, counts activity on the local day of each visit and shows the latest direct address for each group. A missing visit, a failure or a redirect breaks the chain.

The [browser test](../tests/e2e/extensionHistory.spec.ts) checks direct navigation, a redirect and a link that sends no referrer. The [ranking tests](../tests/unit/topSites.test.ts) cover imported visits, branching, a separate Profile and deleting a connecting visit. The background reader looks up each connection by Profile, address and time. A stress run followed a synthetic chain of a million visits in about ten seconds. Ordinary History searches use a separate worker.

### 0.145.0 · Reopening the Command Bar

A visit, a title change or an import can change a Profile’s ranking. Saving a window position or browsing in a different Profile cannot. The [background reader](../src/main/topSitesReader.ts) shares pending work and keeps results for up to four Profiles for 30 seconds or until the next local midnight. Deleting a visit discards both the cached list and outstanding replies for that Profile, including reads that a more recent request already replaced.

The [desktop check](../tests/e2e/historySearch.spec.ts) holds a completed response from the SQL worker, removes one of two addresses and then lets the response reach the Command Bar. The late list is empty. The next request sees the surviving address. [Library tests](../tests/unit/topSitesCache.test.ts) exercise Profile switches, repeat imports, worker startup failure and midnight.

### 0.146.0 · Clicking New Tab twice

In the [Arc recording](https://github.com/crabrowser/cra/issues/3240) at 60 fps, the New Tab row lights up and the page loses its fill on frame 102, counting from zero. The rows exchange fills again on 163. The Command Bar is gone on 164. The same change repeats through nine more pairs of clicks. The [sidebar](../src/ui/sidebar/Sidebar.tsx) now keeps the open page’s identity separate from the highlighted row. Changes between those two fills and shadows take effect in one frame.

The [outside-click handler](../src/ui/index.tsx) lets the button handle its own second click. Dismissing on press caused a second open on release. The [tests](../tests/e2e/command.spec.ts) check the styles when the selection first changes, restore a page’s text selection, cancel a typed search and release the pointer outside the row. Leaving the button before releasing keeps the search and its highlighted text available.

### 0.147.0 · Pictures in repacked Notes

The [Notes importer](../src/main/arcSwitch/noteExport.ts) indexes the selected ZIP before opening pictures. Only a visible image reference inside a recognized HTML document can select a relative PNG. The [archive tests](../tests/unit/noteExport.test.ts) cover ambiguous names, virtual subfolders, checksums and repeated references against both the Note and batch limits. In a formatted Note, deleting a picture creates an undo step separate from the preceding typing. The [clipboard test](../tests/e2e/library.spec.ts) changes the selection and deletes the picture in one editor command, before the next selection event.

### 0.148.0 · Full-length Notes

The exported HTML heading can take 200 characters on top of a million-character body. The worker now checks the length after identifying that heading. The [export tests](../tests/unit/noteExport.test.ts) round-trip a full-length formatted Note, a multibyte Markdown body, escaped HTML text and a picture without style ranges. The [document limits](privacy.md#notes) keep the aggregate at 16 MiB.

### 0.149.0 · Retina sidebar labels

The [Mac measurements](https://github.com/AndyTechCoder/arc/actions/runs/52998865788) compare 160 combinations at twice the display scale with [pinned and Developer Mode titles](https://github.com/crabrowser/cra/issues/139), a [long hovered title](https://github.com/crabrowser/cra/issues/243) and a short “Example Domain” title. Normalizing the foreground against its row background lets dark and light captures share the same scale. In those four ordinary label crops the mean absolute errors fell from 6.89, 10.05, 7.11 and 3.67 to 2.75, 2.70, 2.44 and 2.39. The slash also has a half-point paint offset to prevent the rasterizer rounding its top down to 11 pt. The [row checks](../tests/e2e/sidebarDetails.spec.ts) keep the original 1× tracking and check the hostname stays inside its label at 2×.

### 0.150.0 · Retina New Tab suggestions

The [New Tab recording](https://github.com/crabrowser/cra/issues/3240) gives a 2× reference for the empty field and its first four tabs. In the [Mac comparison](https://github.com/AndyTechCoder/arc/actions/runs/53002654572), the search symbol fills the same 24 by 24 pixels and the placeholder spans the same 355 pixels. The selected label uses the sixth weight and spacing sample. Its right edge and the long GitHub title now land within one physical pixel of the recording. The [layout check](../tests/e2e/commandPaint.spec.ts) measures the icon and the text independently of the trailing action, including at a shorter label. The title adjustments apply to the unscoped New Tab panel on Retina Macs.

### 0.151.0 · Translation in extension privacy settings

Chromium describes [translationServiceEnabled](https://chromium.googlesource.com/chromium/src/+/156.0.8078.159/chrome/common/extensions/api/privacy.json#120) as a switch for translation offers. Here extensions can restrict those offers and automatic translation in one Profile. Manual translation and the Profile’s saved language choices remain available. The [desktop tests](../tests/e2e/extensionPrivacy.spec.ts) cover older approvals, settings changes in a second extension, background worker calls, automatic downloads, manual translation and restoring the original setting after revocation.

### 0.152.0 · Referrers after a switch

Chromium stores [enable_referrers](https://github.com/chromium/chromium/blob/156.0.8078.159/chrome/common/pref_names.h#L895) and applies it in [navigation](https://github.com/chromium/chromium/blob/156.0.8078.159/content/browser/renderer_host/navigation_request.cc#L423) and [network contexts](https://github.com/chromium/chromium/blob/156.0.8078.159/services/network/network_context.cc#L1981). The [switch test](../tests/e2e/arcSwitch.spec.ts) exercises a Profile restart, a link overriding the site policy, a redirect, the first inline script, frames, an explicit fetch referrer and a separate Profile. The [embedded-frame limit](privacy.md#referrers) follows from Electron’s [preload scope](https://github.com/electron/electron/blob/v45.8.3/shell/renderer/renderer_client_base.cc#L241). Embedded websites continue to run without Node integration.

### 0.153.0 · Extension referrer controls

Chromium’s [referrersEnabled](https://github.com/chromium/chromium/blob/156.0.8078.159/chrome/common/extensions/api/privacy.json#L157) controls the outgoing `Referer` header. The [extension tests](../tests/e2e/extensionPrivacy.spec.ts) compare a site's requests with the extension's change events. Each event carries a setting and the extension's level of control. An existing grant requires separate approval before reads, writes or events.

### 0.154.0 · Switch to Tab arrows

In 111 frames of the [New Tab recording](https://github.com/crabrowser/cra/issues/3240), each side of the selected result has a 24 pt tile with 4 pt corners. The arrow shaft sits 12.5 pt from the top. The previous system glyph sat a point too high and had a narrower head. The [Retina test](../tests/e2e/commandPaint.spec.ts) checks the corners, center and baseline across four suggestions. The [keyboard checks](../tests/e2e/command.spec.ts) cover changing the selected result.

### 0.155.0 · Signing back in from bookmarks

The [switch checklist](switch-from-arc.md) is specific to Arc Rebuilt. When a switch copied bookmarks, you can review their HTTPS sites in the destination Profile without adding copies to the sidebar. The [browser checks](../tests/e2e/arcSwitch.spec.ts) change a bookmark during review, switch Profiles, and observe which homepages load after confirmation. The chooser skips page paths and never reads login state.

### 0.156.0 · Side panel position

Chromium’s [extension API](https://github.com/chromium/chromium/blob/156.0.8078.159/chrome/browser/extensions/api/side_panel/side_panel_service.cc#L360-L371) reads [side_panel.is_right_aligned](https://github.com/chromium/chromium/blob/156.0.8078.159/chrome/common/pref_names.h#L1217-L1223) for the current Profile. The switch copies only a Boolean. A missing value keeps the existing right edge. Arc’s separate preferred width still applies across Profiles. **More Appearance settings** holds the control, preserving the six rows in [Arc’s Mac Appearance screenshot](https://github.com/crabrowser/cra/issues/1768).

The [live browser check](../tests/e2e/extensionPanel.spec.ts) changes sides with an unfinished draft, resizes both dividers and floats the sidebar over the document. The [window background](../src/ui/browser/windowMaterial.ts) leaves the panel’s document clear so its exposed portion stays visible when the browser controls come forward. The [Reading List check](../tests/e2e/readingList.spec.ts) verifies the side after a restart and in a second Profile.

### 0.157.0 · Keeping precise location blocked

Chromium 156 [validates both location fields](https://github.com/chromium/chromium/blob/156.0.8078.159/components/content_settings/core/browser/geolocation_setting_delegate.cc#L20-L47). The Profile default requires matching values. A site can block precise access while allowing approximate access or asking first. The [desktop default](https://github.com/chromium/chromium/blob/156.0.8078.159/components/content_settings/core/common/features.cc#L42-L48) uses [precise location or denial](https://github.com/chromium/chromium/blob/156.0.8078.159/content/browser/geolocation/geolocation_service_impl.cc#L81-L107). The switch therefore keeps a supported precise denial as a Location block in that Profile. The [browser test](../tests/e2e/arcSwitch.spec.ts) switches two Profiles, restarts and checks that a request from a loopback test page with a simulated position returns PERMISSION_DENIED without opening a location prompt.

### 0.158.0 · Finder drops and the Location shortcut

A [Finder drop report](https://github.com/crabrowser/cra/issues/3247) names a file by reference instead of its path. On a user selection, [Foundation](https://developer.apple.com/documentation/foundation/nsurl/filepathurl) can resolve that reference after a rename. The [file checks](../src/main/finderReference.ts) accept only the numeric local form and use the same path rules as the picker. A [Mac test](../tests/e2e/externalDrop.spec.ts) creates two documents and a web shortcut, renames one document and removes the other before dropping them.

The [second ⌘L report](https://github.com/crabrowser/cra/issues/3242) describes closing the address editor even after typing. The existing toggle passed new checks in [a normal tab, after ⌘T and in Peek](../tests/e2e/location.spec.ts), and in [Little Arc](../tests/e2e/little.spec.ts). Closing preserves the live page and its selection.

### 0.159.0 · Returning to a video

A [report about Douyin on another Mac browser](https://github.com/crabrowser/cra/issues/3245) describes a feed that closes the video when its small player exits. A [local reproduction](../tests/e2e/media.spec.ts) in Chromium lost both the video route and playback when switching back. The automatic player now keeps its own exit separate from the site's player on those two HTTPS origins. The test switches twice, then lets the site open and close its own player. A lookalike origin continues to receive both events. The fixture uses a local video and a simulated feed. It does not check the live service.

### 0.160.0 · Do Not Track in extensions

[Chrome’s privacy API](https://github.com/chromium/chromium/blob/156.0.8078.159/chrome/common/extensions/api/privacy.json#L162-L166) defines `websites.doNotTrackEnabled` as a Boolean that sends `DNT: 1` when true. In an Electron 45 test extension, both a regular page and the service worker lacked the setting. The [desktop check](../tests/e2e/extensionPrivacy.spec.ts) changes it in the worker, observes the settings page and extension events, and inspects outgoing requests and the first script on a loopback site. The request switches on only for the approved Profile. A user’s own signal takes precedence, including one [copied from Arc](../src/main/arcSwitch/profiles.ts). Older grants keep their original scope.

A checked switch controlled by an extension was missing its thumb in light mode. I measured the [Chromium switch](https://github.com/chromium/chromium/blob/156.0.8078.159/ui/webui/resources/cr_elements/cr_toggle/cr_toggle.css#L68-L89) in a temporary Chrome for Testing 159 Profile. At 1×, the disabled track is 26 × 16 with a 12% tint and no border. Its 12 px thumb starts at x = 12. Light mode uses white over tinted #1f1f1f, dark uses #1f1f1f over tinted #e3e3e3. The settings test checks both appearances.

### 0.161.0 · Archived website icons

In a fresh Chrome for Testing 159 Profile, a local page, two section links and an address changed through `pushState` had separate [icon mappings](https://github.com/chromium/chromium/blob/156.0.8078.159/components/favicon/core/favicon_database.cc). The switch now checks the exact address for each pane in a current Archive when a unique Space establishes its Profile. Saved artwork comes first. The sidebar’s broader fallback stays separate. A dated Archive can carry a static PNG of its own.

The [desktop test](../tests/e2e/arcSwitch.spec.ts) switches two Profiles with the same archived address and checks both after restart. The Archive shows the icon for the exact section even when the document has a different icon. The other Profile has no saved icon and keeps the placeholder.

### 0.162.0 · Retina addresses in New Tab

I sampled the title and address of the last history result in the [2× New Tab recording](https://github.com/crabrowser/cra/issues/3240) independently. At 36% of the address’s own contrast, its ink spans pixels 392–866 from the left edge of the card. Using the brighter title as a reference drops parts of the dash and the final character.

Across 360 Mac samples of the same line, the closest fit used half a point of space before the address, 0.004 em tracking and the system font’s native smoothing. The [desktop check](../tests/e2e/commandPaint.spec.ts) seeds a local history record, checks the title alignment and measures the full address alongside four open tabs. The adjustments apply to unselected history rows in the centered New Tab field at high resolution.

### 0.163.0 · Icons in older sidebars

Arc’s `SidebarItemsFaviconCache` uses an item identifier. An old sidebar can have the same identifier attached to another website. The [switch tests](../tests/unit/arcSwitch.test.ts) reproduce that collision with a Favorite and a split. The current sidebar keeps its item cache. A chosen JSON file, a dated alternative and automatic recovery from damage all read embedded PNGs first, then consult the original Profile by address. Turning off **Website icons** excludes both sources.

The [desktop test](../tests/e2e/arcSwitch.spec.ts) switches from a dated sidebar with a conflicting icon in the current folder. It checks the recovered Favorite, Space colors and History after restart and verifies that the current icon file is unchanged.

### 0.164.0 · Older autofill extensions

[Chromium 156](https://github.com/chromium/chromium/blob/156.0.8078.159/chrome/browser/extensions/api/preference/preference_api.cc#L443-L455) still accepts `privacy.services.autofillEnabled`. In Chrome for Testing 159, setting it notified listeners for cards, addresses and the combined control, in that order. Setting it again after changing just one category reapplied that category. Clearing the combined control released only that control. A fresh Profile with both individual settings off reported the combined control’s default value of true.

[The desktop test](../tests/e2e/savedData.spec.ts) switches between callbacks in a service worker and promises in the extension page. Both require the existing address and payment approval. An extension trying to enable both options while one is disabled by the user gets an error before either is changed. The password preference and saved entries are outside this API.

### 0.165.0 · Site-specific autofill limits

[Chromium 156](https://github.com/chromium/chromium/blob/156.0.8078.159/components/autofill/core/common/autofill_prefs.h#L149-L164) stores these rules under `autofill.types_blocked`. I loaded a temporary Profile in Chrome for Testing 159 with three rules. The settings API returned the same domain and subdomain pattern, all-sites wildcard and explicit port, with the original categories. Address filling uses `contact_info`, cards use `payments` and `all` covers both. Passwords are managed separately.

[The switch test](../tests/e2e/arcSwitch.spec.ts) restarts two Profiles, opens a local checkout form under different HTTPS origins and checks each native field menu. Removing the address block on a site keeps that site's card restriction. The [matcher tests](../tests/unit/fillBlocks.test.ts) cover exact origins with a trailing DNS dot, subdomains, IPv6, non-default ports and invalid input.

The second Profile in this test opens at 90%. Four of five repetitions exposed a mismatch between the live page at 90% and the browser interface at 100%. A title or load update queued before a zoom request could arrive afterward with the old scale. [Native pages](../src/main/nativePage.ts) now report the applied scale back to the interface. All five repeat runs then agreed, including the coordinates used to open the field menu.

### 0.166.0 · Extension rules for autofill by site

[Chromium's privacy API](https://github.com/chromium/chromium/blob/156.0.8078.159/chrome/common/extensions/api/privacy.json#L16-L43) names the fields `urlPattern` and `blockedTypes`. A temporary extension in Chrome for Testing 159 could set an HTTPS domain, its `[*.]` subdomains and an all-sites rule. It rejected a `*.` prefix and unknown categories.

This implementation keeps a separate list for each approved extension. Only that extension sees its list in `get` and `onChange`. The Profile and other extensions' restrictions stay effective. The [desktop check](../tests/e2e/savedData.spec.ts) changes an address rule on a live form, checks the Settings indicator and revokes access with the Profile's own payment restriction still in force. [Approval checks](../tests/e2e/extensionPrivacy.spec.ts) cover both required and optional permissions.

### 0.167.0 · Peek at fractional site zoom

At 90% page zoom a 128.19 CSS pixel link in the [desktop fixture](../tests/e2e/peek.spec.ts) painted 116 pixels across on a standard display. Rounding the width in isolation lost the final column. At 2×, rounding the position to whole points also picked up a strip of the page behind the link.

[Peek](../src/shared/peekMotion.ts) now rounds each edge to the display grid after applying page zoom. Chromium takes whole points for a [capture](../src/main/paint.ts), so the browser requests the enclosing rectangle and trims it to the painted edges. The test pauses both springs and checks the first and last frame against the source pixels, including the absence of the surrounding paper color. The 3 million point area limit applies to the enclosing capture.

### 0.168.0 · Capture Image, frames and live Easels

The [90% zoom test](../tests/e2e/pageMenu.spec.ts) compares the saved crop to the colored pixels in the original page. On a 2× display the page painted a 230 × 58 image. The old selection was 231 × 57. Rounding both [edges](../src/shared/capture.ts) fixes one error, but Chromium's integer CSS viewport can still move a corner. The [media menu](../src/main/pageMedia.ts) also uses the measured page size divided by its site zoom.

For [nested frames](../src/main/menuFrame.ts) each parent supplies the dimensions of its own content box, accounting for fractional borders, padding and CSS scaling. Only the geometry passes between projections. [Desktop coverage](../tests/e2e/frameMenu.spec.ts) combines a 125% transform, 110% page zoom, two frames and a pinch, with a separate case for asymmetric padding. [Live Captures](../src/main/liveCapture.ts) now use the original selection to crop each backing image, avoiding a second round of scaling from the integer click target.

### 0.169.0 · Bring an Easels export into the first switch

The [Arc export guide](https://resources.arc.net/hc/en-us/articles/25583851606039-How-Do-I-Export-My-Data-from-Arc) treats the Easels ZIP as a separate collection. The [switch](switch-from-arc.md#copy-your-workspace) now accepts it on **Choose what comes over**. The browser suggests a Profile for a matching identifier or an unambiguous title. A board known to an excluded Profile stays unassigned. **Assign all boards** and the individual controls let you override the suggestions. Import from a receipt is still available.

The [reader](../src/main/arcSwitch/easels.ts) associates the export with the current preview. Pictures are decoded in the sandbox and only the selected boards’ images enter the [switch journal](../src/main/arcSwitch/journal.ts). The original ZIP stays untouched. A viewer with the two inert data attributes in the opposite order can now supply a board. The importer continues to reject repeated data blocks and executable content.

[Transaction tests](../tests/unit/arcSwitch.test.ts) cover a missing image batch, interruption after staging, selection changes, duplicate board IDs and a picture used twice on one board. [Desktop tests](../tests/e2e/arcSwitch.spec.ts) change the destinations, replace and remove a collection, cancel before confirmation and restart after import. They check Profile ownership, an original split, saved image size and the counts in the receipt.

### 0.170.0 · Bring exported Notes into the first switch

[Add Notes](../src/ui/setup/SwitchNoteExport.tsx) uses the same [local file reader](../src/main/arcSwitch/noteExport.ts) as the receipt. The [switch worker](../src/main/arcSwitch/switchNotes.ts) previews the Library, sidebar and Archive that the selected Profiles would receive. It returns names, counts and possible destinations. The reviewed Note bodies and pictures stay in the worker until the user confirms the switch. [Destination changes](../src/shared/switchNotes.ts) follow the current selection and preserve deliberate overrides where possible.

[Tests](../tests/unit/arcSwitch.test.ts) cover changed destinations, mismatched previews, duplicate suppression, unselected Profiles and the final transaction. [Desktop checks](../tests/e2e/arcSwitch.spec.ts) change the ZIP on disk, toggle local Notes, cancel an import and combine a formatted Note with an Easel. Both pictures and both original links survive a restart.

### 0.171.0 · Prepare pictures only for included Easels

The [picture review](../src/ui/setup/ReviewPictures.ts) converts one picture at a time in the sandbox. It keeps converted pixels only for the current selection. Changing the destination Profile can reuse those pixels. Leaving a board out drops unneeded pictures. If the selected PNGs exceed 128 MB, you can adjust the selection in place.

[Unit checks](../tests/unit/easelArchive.test.ts) exercise the combined byte limit, reuse, cancellation and unreadable images. A [desktop check](../tests/e2e/arcSwitch.spec.ts) holds a real canvas conversion open while assigning a different board. The late result is discarded, the third board’s picture stays undecoded and only the selected board’s 83 × 20 picture reaches the new Profile.

### 0.172.0 · New Folder shortcut on Mac

The visible [Arc Tabs menu](https://github.com/crabrowser/cra/blob/main/docs/arc-reverse-engineering.md#L312) and [Actions recording](https://github.com/crabrowser/cra/issues/3208) show New Folder without a key equivalent. The [shortcut experiment](https://github.com/crabrowser/cra/issues/2516) uses an assigned key. The Mac default now leaves it unassigned in the menu, Actions, Settings and key handler. In particular, the [switch](../tests/unit/arcSwitch.test.ts) keeps an explicit ⌥⇧⌘N assignment. The desktop checks cover a custom shortcut with [one active tab or several selected tabs](../tests/e2e/sidebarSelection.spec.ts).

### 0.173.0 · Copy Image

[Arc users observed](https://github.com/crabrowser/cra/issues/2058) that **Copy Image** is silent. [The follow-up](https://github.com/crabrowser/cra/pull/2129) distinguishes this behavior from the Chromium clipboard confirmation preference. Link, highlight and video frame confirmations still use that setting.

The [page menu](../src/main/pageMedia.ts) checks that the original image is still under the pointer’s saved position. Normal HTTP and HTTPS images use [Electron’s native copy command](https://github.com/electron/electron/blob/v45.8.3/shell/browser/api/electron_api_web_contents.cc), which addresses the main frame and returns no completion status. SVGs with recognizable filenames and local data images keep the renderer’s PNG path. Subframes still use the displayed crop.

In the [desktop test](../tests/e2e/pageMenu.spec.ts), a 272 × 170 PNG on a different origin appears in an 86 × 54 box, clipped and backed by green. The previous copy had the dimensions of the box and an opaque corner. The new clipboard PNG has the original size, a transparent corner and the red center at normal zoom, 110% page zoom and after pinch magnification. Separate tests check the SVG’s PNG dimensions, an image moved while the menu was open, and a failed clipboard write.

### 0.174.0 · Dark New Tab colors

[Arc’s dark Command Bar](https://github.com/user-attachments/assets/7adfd9db-7a0e-4c71-851c-692c0ca8f2db) spans a dark sidebar and a brighter photograph. The [separate 2× recording](https://github.com/crabrowser/cra/issues/3240) gives a second sample over a graphite page. The darkest part of the panel was closer to 21 than the previous 26 on a 0–255 scale. The [new fill](../src/ui/command/command.css) allows a little more of the page through. It measures 21 over black and 46 over white in the same window. Little Arc and private windows retain their own materials.

For each inactive tab, I compared the brightest text pixels with the adjacent background, including the lighter tile behind the arrow. The tab title covers about 80% of the difference from the background to white. The placeholder covers 55%, **Switch to Tab** 33% and its arrow 66%. The [desktop checks](../tests/e2e/commandPaint.spec.ts) verify these levels, both panel extremes and the blur of fine stripes behind the card.

### 0.175.0 · Download manager controls

Chromium’s [download API](https://github.com/chromium/chromium/blob/main/chrome/common/extensions/api/downloads.webidl#L609-L629) and [implementation](https://github.com/chromium/chromium/blob/main/chrome/browser/extensions/api/downloads/downloads_api.cc#L1727-L1826) give each manager one choice per Profile. Calling `setUiOptions({ enabled: true })` releases that extension’s request to hide progress, including when a second extension keeps the UI hidden and the first call reports an error. Chrome for Testing also returned no arguments to a successful callback and threw immediately for an extra option or a missing boolean. The older `setShelfEnabled` takes one boolean and returns immediately.

[The new controls](../src/main/extensionDownloadUI.ts) apply to the flight, progress badge and automatic preview. They leave the Library, active transfers, confirmation sheets and blocked files available. [Desktop tests](../tests/e2e/extensionDownloads.spec.ts) exercise a background worker, two managers, separate Profiles, optional permission removal, unloading, a blocked ZIP and an ordinary text file.

### 0.176.0 · Display density behind browser controls

While the 90% zoom indicator was visible, an Apple Silicon test captured a 786 × 580 point document as **983 × 725 pixels** on a 1× screen. The page reported a pixel ratio of 1.125 instead of 0.9. Waiting for repaint, invalidating, or waking the same tab produced the same dimensions. [Chromium’s tab capture code](https://github.com/chromium/chromium/blob/156.0.8078.159/content/browser/media/capture/web_contents_frame_tracker.cc#L225-L241) can [increase the device scale on Mac](https://github.com/chromium/chromium/blob/156.0.8078.159/content/browser/renderer_host/render_widget_host_view_mac.mm#L2738-L2751) when a stream requests more pixels than the tab contains.

The [internal video layer](../src/main/nativePage.ts) now requests just the physical pixels in the pane, rounded up to an even width and height. [Resize and power changes](../src/ui/browser/pageLayer.ts) update the same track. This matters when you open Find in a narrow pane and then widen it. Keeping the original limit turned a 786 × 614 frame into 742 × 580 in a resize check. The new [desktop test](../tests/e2e/nativePages.spec.ts) checks both directions, keyboard focus and the page’s pixel ratio. Other streams, including a website’s camera and screen sharing, keep their own constraints.

### 0.177.0 · Search suggestions button and Switch to Tab

The [2× recording](https://github.com/crabrowser/cra/issues/3240) places the information symbol at y = 63.5 px in the dark Command Bar. The [drawing](../src/ui/command/command.css) now sits a quarter point higher inside its original 24 pt button. On Apple Silicon the mean absolute difference in grayscale levels in the 38 × 37 px crop fell from 13.68 to 5.29 on a scale of 0–255. The recording is compressed, so small edge differences remain.

For Switch to Tab, I compared the recording with [a second screenshot](https://github.com/user-attachments/assets/7adfd9db-7a0e-4c71-851c-692c0ca8f2db) and tested 783 combinations of size, weight and tracking per selection state. At 13 pt with normal tracking, weight 490 brought the selected label’s mean difference in normalized brightness from 6.02 to 4.96. Fractional sizes shifted the score by about 0.2. The [desktop check](../tests/e2e/commandPaint.spec.ts) keeps the integer size, button position, stroke and label weight consistent.

### 0.178.0 · File actions from a download manager

[Chromium’s download commands](https://github.com/chromium/chromium/blob/156.0.8078.159/chrome/browser/extensions/api/downloads/downloads_api.cc#L1440-L1511) distinguish erasing a history record, removing a completed file and reviewing a dangerous transfer. The host extension library returned success without acting on the last two requests. [The download bridge](../src/main/extensionDownloads.ts) now answers both through promises or callbacks. A held file has no published path or usable extension ID, so only the browser can review it.

This build adds a confirmation with **Cancel** selected and uses the system Trash. [Desktop checks](../tests/e2e/extensionDownloads.spec.ts) cover cancellation, failure, a replacement while the sheet is open, loss of access, and a successful move within a temporary Profile. The test substitutes a local move at the OS boundary. It checks that the manager receives an `exists` change and that the history entry remains. Another test moves a file outside the browser, searches twice, restores it, and replaces it. Each change sends one event in the original Profile.

### 0.179.0 · Back and Forward after server redirects

I followed local links in two temporary Chrome 159 Profiles. A 302 followed by a 301 stored three rows at the same microsecond. The flags were `0x10000000`, `0x80000000` and `0xa0000000`. Typing the starting address added `0x08000001` to each. Only the destination had a tab and window. The [Chromium transition definitions](https://github.com/chromium/chromium/blob/156.0.8078.159/ui/base/page_transition_types.h) distinguish chain boundaries, server redirects and history traversal.

[The reader](../src/main/arcSwitch/tabVisits.ts) checks at most 20 earlier steps per chain against the existing lookup budget. SQLite compares the full timestamps before conversion to milliseconds. The intermediate steps supply no sidebar addresses or history titles. The destination still has to match a local visit in the accepted History and the preceding page must match in that tab. In a trip with three redirects, Back, Forward, a new branch and a reload, the recovered list matched all six pages and the selected index. A new typed address with no recorded predecessor still starts a fresh list.

The [tests](../tests/unit/arcSwitch.test.ts) cover both signed and unsigned flags, a one-microsecond mismatch, a loop, forms, client redirects, a hidden step, a visit from another computer and a different tab. The [switch test](../tests/e2e/arcSwitch.spec.ts) visits both ends of a three-page list across a restart and checks that History contains none of the intermediate addresses.

### 0.180.0 · Site Control Center colors

[Arc’s dark 2× screenshot](https://github.com/crabrowser/cra/issues/723) has identical colors inside the pinned extension badge and the enabled Picture-in-Picture circle. Converting its display profile to sRGB gives **#ecedff**. The light panel gives **#1f2aff**. These match the light and deep tones of Arc’s default Space. The [⌘E observation](https://github.com/crabrowser/cra/blob/main/docs/arc-reverse-engineering.md#site-control-center-and-pinned-extensions-arc-1170-26-oct-2026-live-via-ax--captures) puts the same color on the 2 pt picker ring, **#faeec2** for the cream Space.

[Site Control Center](../src/ui/browser/toolbar.css) now uses the Space’s dark foreground color when saved or its light tone otherwise. Inactive discs still let the page underneath affect their brightness. The [extension test](../tests/e2e/extensionPins.spec.ts) switches between three Spaces while the app stays in light mode. I checked the pixels of the ring, the badge and an enabled setting independently in the 2× captures. All three used the expected color in each Space.

### 0.181.0 · Several individual Easels in one switch

[Arc for Mac](https://resources.arc.net/hc/en-us/articles/25583851606039-How-Do-I-Export-My-Data-from-Arc) offers both Export All Easels and Export as Web Page. [The chooser](../src/main/easelFiles.ts) accepts multiple individual boards in one pass. Each board keeps its selected place in the preview and resolves only its own artwork. File, byte and board limits apply across the entire selection. A gallery scan or ZIP read needs a single selection.

[File tests](../tests/unit/easelSource.test.ts) cover identical folder and picture names, unrelated pages and a linked folder. [The desktop test](../tests/e2e/arcSwitch.spec.ts) assigns an HTML board and a JSON board to different Profiles, tries an invalid replacement and verifies both destinations after restart.

### 0.182.0 · Easels saved as images

Arc’s [Export as Image](https://resources.arc.net/hc/en-us/articles/25583851606039-How-Do-I-Export-My-Data-from-Arc) writes a PNG or JPEG. [The file reader](../src/main/easelSource.ts) accepts these only when individually selected. A single picture gets its post-decode aspect ratio, space around it and no second canvas heading. A board saved as an image can reconnect by a unique matching title. Its original text and links are pixels.

[Library tests](../tests/e2e/easelArchive.spec.ts) mix PNG, JPEG and a truncated picture. [Setup](../tests/e2e/arcSwitch.spec.ts) checks that the failed conversion blocks publication, verifies the keyboard action to omit it, and opens the saved picture after restart. The switch worker also rejects an incomplete image even if the review is bypassed.

### 0.183.0 · Notes from more than one export

[The Notes reader](../src/main/arcSwitch/noteExport.ts) combines explicitly selected ZIPs and loose Notes in picker order. Only display names get a ZIP prefix. Titles and picture lookups use each archive’s own contents. All ZIPs share the same count and byte limits, including decoded and repeated pictures. [Tests](../tests/unit/noteExport.test.ts) exercise identical filenames under different roots, missing pictures, a damaged final ZIP and totals across files.

[The review](../src/ui/setup/ReviewNotes.tsx) filters by source before searching and paging. Explicit assignments survive a change to the suggested destination. [The desktop test](../tests/e2e/arcSwitch.spec.ts) assigns 43 work Notes, leaves one out through search, assigns a second ZIP and reconnects a loose file to its pin. A failed replacement retains the original review. After restart the two same-named Notes still have separate owners and bodies.

### 0.184.0 · How an extension sees an address typed in the Command Bar

A local test extension in Chrome for Testing 159.0.8154.107 saw `typed` and `from_address_bar` on a new address. A 302 added `server_redirect` on arrival. Back and Forward restored the original type with `forward_back`, even when the previous entry was a fragment or the page had used pushState. Reload changed the type for the next traversal. Retyping the address kept `typed`.

[Navigation kinds](../src/main/navigationKinds.ts) pair a Command Bar action with a single main frame start. A veto or an unrelated load cancels the hint. [The adapter](../src/main/extensionNavigation.ts) keeps observed entries with the live tab and forgets them on history deletion. A restored stack has no saved transition labels. Electron exposes positions and URLs, so a new link to the identical address at the identical forward position can still resemble traversal.

[The desktop tests](../tests/e2e/extensionNavigation.spec.ts) check the event type and ordered qualifiers through redirects, reloading, in-page changes and a new address after Back. [Unit tests](../tests/unit/navigationKinds.test.ts) exercise cancellation, repeated addresses and changes to the size of the history list.

### 0.185.0 · Form navigation and page redirects

With empty local forms, Chrome for Testing 159.0.8154.107 reported `form_submit` for a clicked GET, requestSubmit and a script calling submit. Replacing the document with location.replace produced `client_redirect`. When the server replied with a 302, Chrome reported that qualifier first and `server_redirect` second. On returning to the document, `forward_back` took the place of the server qualifier.

[The isolated preload](../src/preload/navigationCause.ts) observes the source control and navigation type on trusted Navigation API events in the top frame. It sends a label alone, clears canceled actions and leaves the page’s navigation untouched. The [live entry list](../src/main/navigationKinds.ts) separates the type of the current event from the type used if you return to a replaced fragment. A page that submits a form into another frame or a new window can still appear as a link.

[Extension tests](../tests/e2e/extensionNavigation.spec.ts) follow empty forms, cancellation, redirects, anchor changes, pushState and replaceState. [Unit tests](../tests/unit/navigationKinds.test.ts) cover ordered qualifiers and repeated visits to replaced addresses.
