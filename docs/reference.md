# Reference and verification

## Target

The reference download started at [arc.net/download](https://arc.net/download). The macOS download pointed to [Arc-latest.dmg](https://releases.arc.net/release/Arc-latest.dmg) and resolved to [Arc 1.177.0, build 92859](https://releases.arc.net/release/Arc-1.177.0-92859.dmg). The disk image examined was 471,358,159 bytes with SHA-256 `02ec223dea91c36d30c72399ed1abb32478b4ec3c20ddd18f89cd347803a7a69`.

On December 20 the same download resolved to [Arc 1.178.2, build 93916](https://releases.arc.net/release/Arc-1.178.2-93916.dmg), 472,736,317 bytes with SHA-256 `4fc4d200b4d82759a9fb6dff550ba59260648d80104e117d391de9ee96f131a4`. The HFS+ image passed an integrity test. Both menus were read from `Base.lproj/MainMenu.nib`. The new entry **Export Data…** comes between Import and Check for Updates. This implementation sends it to the [same Markdown export as Settings](https://resources.arc.net/hc/en-us/articles/25583851606039). The destination of the new item is inferred. The optional macOS comparison now uses that newer signed build. Earlier screenshots remain labeled by version.

The reference bundle was inspected offline for version information, menu labels, keyboard equivalents, window composition and frame sequences in the bundled 60 fps tutorials. The tutorials show an earlier Arc design. When they disagree with later observations, prefer the newer desktop behavior. The repository contains an independent implementation and screenshots of that implementation. It does not need the Arc application to run.

## Visual checks

Measurements are in logical screen units at 100% zoom. On a Retina display compare geometry in points and capture pixels at the real device scale. The 1,920 × 1,200 teaching footage was normalized to a 1,024 × 640 window. This is a repeatable fixture size for checking the browser shell.

| Area                 | Reference measurement                                                                                                                                                                                                                               | Where to inspect                                                                    |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| Check for Updates…   | 270 × 342 window, 64 pt app icon, version at y 175, 170 × 48 button at x 50, y 256. Builds come from this project’s Actions workflow                                                                                                                | `src/ui/updates.css`, `tests/e2e/updates.spec.ts`                                   |
| First launch         | 952 × 696 on a 1,024 × 768 display, title 545 × 60, Continue 68 × 40                                                                                                                                                                                | `src/ui/setup/`, `scripts/verify-welcome.mjs`                                       |
| Sidebar              | 228 wide, 8 inset for the address field at y 46, field height 36                                                                                                                                                                                    | `src/ui/sidebar/`                                                                   |
| Translate            | 36 pt URL field with a 17 pt prompt, 32 × 24 toolbar button, 236 × 102 pt popover body, 104 × 32 buttons                                                                                                                                            | `src/ui/browser/Translation.tsx`, `tests/e2e/translation.spec.ts`                   |
| Capture Image        | On a 1,688 pt page, place a 160 pt image at x 627.5, surrounded by the 4 pt ring. The 273 pt menu begins at 801.5                                                                                                                                   | `src/shared/capture.ts`, `tests/e2e/pageMenu.spec.ts`                               |
| Loading              | A 48 × 4 pulse above the page, then a 130 × 4 sweep at 3 seconds. Stop belongs to the main frame                                                                                                                                                    | `src/shared/loading.ts`, `tests/e2e/loading.spec.ts`                                |
| Developer Mode       | Separate Reload and chevron hover targets, persistent cache preference per hostname, a one-time shortcut, and the site popover anchored to the sidebar                                                                                              | `src/ui/browser/Toolbar.tsx`, `tests/e2e/refresh.spec.ts`                           |
| Main page            | x 228, y 10, right and bottom margins 10                                                                                                                                                                                                            | `src/ui/browser/Panes.tsx`                                                          |
| Present a tab        | 2 pt system yellow inset on the sidebar row and page, 24 pt source switch action beside the archive button. The picker and stop control are independent designs                                                                                     | `src/main/display.ts`, `src/preload/shareHost.ts`, `tests/e2e/presentation.spec.ts` |
| Link preview         | 24 pt capsule 8 pt from the bottom left of the hovered pane, 12 pt medium text, 10 pt horizontal padding and 20% white rim                                                                                                                          | `src/shared/linkPreview.ts`, `src/ui/browser/panes.css`                             |
| Favorites            | 47 high, 8 gap, four tiles in one row down to 228, then two rows at 227                                                                                                                                                                             | `src/shared/sidebar.ts`                                                             |
| Copy URL             | The sidebar’s 30 pt and toolbar’s 24 pt buttons draw a check between 170 and 310 ms and restore their links after 1.26 s. Keyboard and Developer Mode copies show only the toast                                                                    | `src/ui/browser/CopyButton.tsx`, `tests/e2e/copy.spec.ts`                           |
| Empty Space          | A floating sidebar stays open across blur. The empty card uses white at 65% in Light or 10% in Dark and shares the page shadow                                                                                                                      | `src/ui/App.tsx`, `tests/e2e/windows.spec.ts`                                       |
| Window dragging      | 60 pt from the card's top including the toolbar, 14 pt clear for the scrollbar. The first drag event sets the origin                                                                                                                                | `src/shared/windowDrag.ts`, `src/main/windowDrag.ts`, `src/mac/window.m`            |
| Haptics              | One change per drop position, including when crossing the halfway point of a row. Sidebar width and trackpad paging use alignment feedback. Physical feel needs a local Mac check                                                                   | `src/shared/sidebar.ts`, `src/mac/window.m`                                         |
| Full screen          | Hidden sidebar removes the 10 pt inset and rounding. The floating sidebar sits 5 pt in on the full screen, 5.5 in a window. The reveal settles after a 4 pt overshoot                                                                               | `src/shared/edge.ts`, `tests/e2e/windows.spec.ts`                                   |
| Folder expansion     | Each child advances the following row by 41 points. Open in 200 ms with ease-out, close in 250 ms with the default timing curve. Hidden children disappear at the start of closing                                                                  | `src/ui/sidebar/FolderContents.tsx`, `tests/e2e/disclosure.spec.ts`                 |
| Folder preview       | 240 wide, 45 row pitch and a maximum height of 320, 4 from the sidebar                                                                                                                                                                              | `src/ui/sidebar/TabPreview.tsx`                                                     |
| Split drop           | At 60 fps the line disappears on frame 161 and the half-row target appears on 174. The dragged row keeps its width. A page-edge drop opens a pane immediately                                                                                       | `src/shared/splitDrop.ts`, `tests/e2e/splitDrop.spec.ts`                            |
| Swipe                | 1 point per point of drag, 417 travel for Library, damped release at 30.6 rad/s                                                                                                                                                                     | `src/shared/paging.ts`, `tests/e2e/paging.spec.ts`                                  |
| Dock                 | 50 high, 34 × 32 Space targets, 28 high tooltips, 210 × 290 Create menu with six rows                                                                                                                                                               | `src/ui/sidebar/Dock.tsx`, `tests/e2e/dock.spec.ts`                                 |
| Downloads            | 90 point rise, acceleration 2630 points per second squared, 32 point Library thumbnail, 56 point recent-file rows                                                                                                                                   | `src/shared/downloads.ts`, `tests/e2e/downloads.spec.ts`                            |
| Tab Switcher         | 941 × 190 for five tabs, 158 × 105 preview inside each tile                                                                                                                                                                                         | `src/ui/browser/Switcher.tsx`                                                       |
| Command Bar          | 766 × 328 at x 129 and y 151 with five results                                                                                                                                                                                                      | `src/ui/command/`                                                                   |
| Split panes          | At 1024 × 640 each frame is 388 points wide with a 10 point gap. Focus adds a 2 point inset ring in the Space’s shaded dark color. Hover reveals the inactive toolbar’s secondary controls. A split keeps both bars when View → Show Toolbar is off | `src/ui/browser/panes.css`, `tests/e2e/splitLayout.spec.ts`                         |
| Expand Current Split | A 1708 point row becomes 220, 1248, 220. A 1064 point stack becomes 210, 614, 220. Zero width factors persist through imports and window resizing. The divider starts at the rendered edge                                                          | `src/shared/splitLayout.ts`, `tests/unit/splitLayout.test.ts`                       |
| Background media     | 33 points at rest, 65.5 expanded and 98.5 with the volume drawer. The last card ends 50 points above the bottom. Up to two more peek out by 7 points each, then open with 5 point gaps in 200 ms                                                    | `src/ui/sidebar/NowPlaying.tsx`, `tests/e2e/media.spec.ts`                          |
| Toolbars             | 32 standard, 40 in Developer Mode                                                                                                                                                                                                                   | `src/ui/browser/toolbar.css`                                                        |
| Settings             | 684 × 650 window, 508 × 500 link routing editor                                                                                                                                                                                                     | `src/ui/settings/`                                                                  |
| Site controls        | 262 wide and a 48 × 32 opening tool cell                                                                                                                                                                                                            | `src/ui/browser/SiteControl.tsx`                                                    |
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

Run `node scripts/verify-welcome.mjs actual.png reference.png` with two matching, settled 1× window captures for a fresh comparison. Without a reference image it checks expected bounds, visible area and four background samples. Pass the logical width and height after the two filenames for Retina captures. CI uses the PID of the launched app and a window ID to avoid capturing unrelated windows. macOS runners can have Reduce Motion enabled, so the test suite also pauses the animation at three known times in a separate window.

The December 17 Intel reference window for 1.177.0 measured 1280 × 800. Its title covered x 369–912, y 340–400. The white Continue button occupied x 606–674, y 425–465, using exclusive upper bounds. This sets the cap for the initial frame on large displays. On a fresh login the Accessibility action on the initial arrow opened Arc’s signup closure notice. The optional CI check verifies the initial image and presses only that arrow. It never enters credentials, accepts terms or interacts with the following screen.

The [first same-size Intel comparison](https://github.com/AndyTechCoder/arc/actions/runs/50071789537) gave 96.56% foreground overlap on the title, 99.31% on the arrow and a mean difference of 4.10 per channel. These are baseline readings before the aspect-dependent color adjustment. Three independent launches on the 1920 × 1080 display showed the blue panel at x 320, y 70 during the full-display transition. On the smaller display it appeared at x 36, y 31. Placement between sizes, texture, glow and timing use interpolation. The outer shade now fades down to 15% brightness and releases as the title arrives. The user’s Reduce Motion setting skips that effect.

### Setup after Continue

The [Intel reference run](https://github.com/AndyTechCoder/arc/actions/runs/50071789537) shows a white sheet with 47 scallops over the blue background. The 36 × 30 line mark is centered at (319, 125), followed by a two-line headline at y 166 and 198. Its 151 × 40 primary button starts at (244, 339). The heading and mark use original paths here. A local setup replaces the Dia download and sign-in actions. You can customize the first Space, start with two sleeping Favorites or import data without creating an account.

The right-hand demonstration uses a 774 × 464 drawing space scaled to 79.4% of window height. The 548-frame loop follows the 30 fps sequence in Arc’s AuthFeature resources. The sidebar moves over frames 46–57 and 85–98. The two Space swipes start around 229 and 269, followed by a split Easel with a fast and slow color cycle. The moving controls and page layouts are approximations. The photographs are replacements under the [Pexels License](https://www.pexels.com/license/). The credits and individual source URLs are in [the notice generator](../scripts/notices.mjs). The demo uses no remote pages. Reduce Motion leaves the unobstructed gallery visible.

Run `npm run test:e2e -- intro.spec.ts` to capture the launch states, gallery, customization controls and example pages. The loop test advances a browser clock through the holds and back to the first scene. It checks the theme changes and fails on HTTP or HTTPS requests from the setup page.

## Getting Started

Arc 1.177 includes a modern Getting Started page alongside the legacy guide. The four lessons in its WelcomeToArcFeature resources cover pins, Spaces, Split View and New Tab. Each example runs 510 frames at 60 Hz. The tour here draws a local 960 × 600 stage from scratch. The folder drop at frame 229, Space changes at 140 and 290, split at 191, resize from 383 and Command Bar at 94 follow the respective recordings. The colored light comes from gradients based on samples of the two background treatments. The positions of the lesson controls, text sizes and reveal curves are estimates. No signed-in screenshot of this page was available.

Open **Arc Basics → Learn Arc in Minutes** for the older guide. Reduced motion leaves the examples paused until Play. The player keeps the position for the last twelve tour pages in each window only in memory. No visit to an example website is required. The replacement photos come from [Pixabay](https://www.pexels.com/photo/262048/), [Tobias Bjørkli](https://www.pexels.com/photo/2360673/) and [Ella Olsson](https://www.pexels.com/photo/3026804/) under the [Pexels License](https://www.pexels.com/license/). The application includes their credits in the third-party notices.

## Sources

- The Browser Company's [macOS release notes for 2024–2026](https://resources.arc.net/hc/en-us/articles/20498293324823-Arc-for-macOS-2024-2026-Release-Notes) and [2023 release notes](https://resources.arc.net/hc/en-us/articles/20498377604887-Arc-for-macOS-2023-Release-Notes) describe how behavior changed over time.
- The official [export instructions](https://resources.arc.net/hc/en-us/articles/25583851606039-How-Do-I-Export-My-Data-from-Arc) and [service retirement FAQ](https://resources.arc.net/hc/en-us/articles/44413577819159-Arc-Sunset-Frequently-Asked-Questions) inform the local-first design and migration options.
- [How-To Geek's Mac review](https://www.howtogeek.com/887230/arc-browser-review/) shows historical first-run typography, button placement and the Getting Started page.
- The community's [Arc observations](https://github.com/VictorKildahl/cra/blob/main/docs/arc-reverse-engineering.md) and [comparison notes](https://github.com/VictorKildahl/cra/blob/main/docs/arc-parity.md) provide recent measurements, including panel geometry, color samples and interaction sequences. These are secondary observations and need independent checks against the target machine.
- [Arc screenshots and recordings](https://github.com/VictorKildahl/cra/issues/942) show the Developer Mode controls, reload menu, sidebar, popover placement, and drag behavior. The [side-by-side split recordings](https://github.com/VictorKildahl/cra/issues/1125) distinguish the time spent near an insertion line from the hold in the middle of a row.
- [Arc’s saved icon identifiers](https://github.com/VictorKildahl/cra/blob/main/Packages/CraCore/Sources/CraCore/ArcSpaceIcon.swift) supply the names and ordering of the 56 symbols. The artwork uses [Ionicons](https://ionicons.com/), with a 24-symbol subset for folders.
- Arc’s [Live Folders](https://techcrunch.com/2024/04/11/arc-browsers-live-folders-will-auto-update-tabs-for-you/) are described in the 2024 release notes and illustrated in press screenshots. The recreation uses opt-in public GitHub searches. Its username form and pull request details are independent implementations. The tests supply fixed API responses for sorting, checks and offline behavior.
- The [2023 release notes](https://resources.arc.net/hc/en-us/articles/20498377604887-Arc-for-macOS-2023-Release-Notes) describe Share Quote in the address field and page menu. The [text fragment](https://developer.mozilla.org/en-US/docs/Web/URI/Reference/Fragment/Text_fragments) approach links directly to the passage. The card is an independent design available to local clipboard clients. Pasting the URL alone will not generate the hosted social image described in the notes.
- [Public sidebar fixtures](https://github.com/VictorKildahl/cra/tree/main/Tests/Fixtures) and [saved window colors](https://github.com/VictorKildahl/cra/blob/main/Packages/CraCore/Tests/CraCoreTests/Fixtures/arc-window-themes.json) helped check the shape of Arc's on-disk JSON. The test suite builds its own small samples and imports no account or cookie data.
- [Sidebar and export observations for Arc 1.170](https://github.com/bnfy/blanc/blob/main/docs/evidence/arc-1-170-mac-sidebar-and-export-2026-10-23.md) describe the distinction between a Markdown export and a saved sidebar.

The toolbar, keyboard and trackpad use the [link opener](https://github.com/VictorKildahl/cra/issues/370) when a Today tab reaches its first history entry. A [Little Arc window](https://github.com/VictorKildahl/cra/issues/495) closes at that point. ⌘← and ⌘→ give the active editor or a page shortcut first use of the key. Windows and Linux browser button events stop at the beginning of the current page's history. These events are simulated in tests. The two-finger gesture uses trusted horizontal wheel deltas, skipping scrollable containers and pages that opt out of overscroll. The 64 point threshold, release debounce and progress indicator are approximations. The automated tests inject wheel events, so native trackpad momentum still needs testing on hardware.

Favorite handling follows the observed [menu close](https://github.com/VictorKildahl/cra/issues/740), [audible page](https://github.com/VictorKildahl/cra/issues/803), [navigation away from home](https://github.com/VictorKildahl/cra/issues/804) and [Command-click](https://github.com/VictorKildahl/cra/issues/801) cases. Electron’s current audio flag determines whether ⌘W unloads a Favorite. The same rule applies to a split if any pane is audible. Tab-level muting and split Favorites still need direct comparison.

When a split includes a pin or Favorite, its live document moves to Today. The saved item keeps its place in the sidebar and starts at its original URL the next time it opens. The Today copy and original have separate page identities to prevent two copies of the same audio from playing. The [Split View observations](https://github.com/VictorKildahl/cra/blob/main/docs/arc-reverse-engineering.md) document the copies. Reloading the original at its pinned URL and moving the proportions with a reordered pane are implementation choices.

A pane drop on an existing split's edge inserts a pane. The reference shows a ring when the pointer is over the center of a pane, but does not show the result of releasing there. This implementation exchanges the pane with the dragged row, preserving both live documents and making no new archive entry. The seam and edge hit regions are estimates.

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

The bundled lists are fixed snapshots. The current implementation matches subresource requests and injects ordinary CSS into top-level web pages. It omits scriptlets, extended selectors, automatic updates, regional subscriptions, and proprietary lists. Results differ on some sites.

## Site shortcuts and Peek

Arc's shortcut priority values and the two Peek confirmation states are described in [the independent macOS measurements](https://github.com/VictorKildahl/cra/blob/main/docs/arc-reverse-engineering.md). The isolated preload checks whether a trusted keydown was canceled after the page's handlers have run. A matched command is scoped to the focused page. The browser allows 500 ms for a response. With **Use Both**, an unanswered shortcut counts as used by the site. **Edit the Shortcut** opens the same action in Settings. Cross-origin subframes and native browser shortcuts can handle keys differently.

The close control changes to a red confirmation when a Peek has a live microphone or camera. The reference gives a 10 second reset for a call and 1 second for Escape, with a 0.25 second spring response and 0.8 damping. Asking for confirmation when a site keeps Escape is an inference from those states. The original caller was unverified. At narrow widths the pill shifts left just enough to keep its label visible.

## Mac menus

The [File](https://github.com/VictorKildahl/cra/issues/279) and [Tabs](https://github.com/VictorKildahl/cra/issues/622) captures distinguish hidden keyboard commands from the items drawn in the menus. File keeps the Note shortcuts without showing those rows. Share opens the system picker at the top center of a web page and has no effect in an empty Space. Tabs shows the destination of an open Peek or Little Arc. The menu checkmarks track the active window for Stay On Top and the app for Appearance.

Release Notes opens this project's commit history. Contact the Team opens the project's issues page. No report is filed automatically. The Help Center links to The Browser Company’s documentation for the original browser. Reveal Arc Data opens this app's data folder and Copy Arc Info copies only version and platform details.

## Mac scripting

The public class, property and command identifiers come from the reference bundle's `Arc.sdef`. The [AppleScript observations](https://github.com/VictorKildahl/cra/issues/428) describe how the open Space affects a window's tab list. `src/mac/ArcRebuilt.sdef` declares the supported subset for this app. Native handlers parse allowlisted Apple Events into a browser object model and defer the reply while the browser acts. The sender cannot request an arbitrary Cocoa property. Scripts may navigate to web URLs only. The privacy restrictions on Incognito, active-page JavaScript and consent duration are project choices.

## Find

[The November 22 screenshot](https://github.com/VictorKildahl/cra/issues/689) shows a 300 × 32 pt bar inset 10 pt from the top right, a 5 pt radius, and an empty field with a search symbol and close control. The shape and layout were checked against that capture. The result count layout is an estimate. In Electron's [Find API](https://www.electronjs.org/docs/latest/api/web-contents#contentsfindinpagetext-options), `findNext` is true for a new search. Enter, ⇧Enter and ⌘G continue the same search. The last term stays in the window, separated by Profile. Closing the window or clearing the Profile's history forgets it. The Find and Replace item in Arc’s menu is disabled on normal web pages.

## Link previews

[The 2× captures and recording](https://github.com/VictorKildahl/cra/issues/689) show a fade of about 0.2 seconds with immediate changes to the words while modifiers are held. The 50 ms grace period on exit is an estimate to keep the capsule visible across small gaps. [Space colors and combined modifiers](https://github.com/VictorKildahl/cra/issues/1771) informed the fill and wording. A separate [Mac comparison](https://github.com/VictorKildahl/cra/pull/1837) shows a preview at the lower left of each hovered surface, including a Peek, Little Arc or inactive split. That comparison used 1.178. The first reference disk image here was 1.177.

The [Arc 1.178 click measurements](https://github.com/VictorKildahl/cra/blob/main/docs/arc-reverse-engineering.md#little-arc-copy-url-and-shift-click-arc-1171-3-nov-2026-x-dm-offline-arc) supersede the earlier behavior in 1.171. Inside Little Arc, ⇧ and ⌥⇧ open a regular window. ⌘, ⌥ and middle-click navigate in place. With the Little Arc modifier enabled, ⌥⌘ opens another Little Arc.

The URL comes from Chromium. When an embedded frame disappears without clearing it, the browser discards the preview. Chromium does not always identify which frame the pointer is over. In that case an unrelated frame unloading can also clear the preview.

## Permission requests

The [Little Arc permission measurements](https://github.com/VictorKildahl/cra/blob/main/docs/arc-reverse-engineering.md) and [issue about local network access](https://github.com/VictorKildahl/cra/issues/371) show a small, nonmodal card. With two lines of text it measures 232 × 126 pt, 12 pt inside the upper left corner of the page, with a 24 pt badge and two 96 × 32 pt buttons. The same colors and placement are used in regular windows, Peek and splits. Long origins can wrap, and narrow panes adapt the width.

The question uses the actual requesting host and port to help identify the website even when its page title is misleading. The temporary refusal and extra options under the information badge are implementation choices.

## Recording indicators

The [Arc call observations](https://github.com/VictorKildahl/cra/blob/main/docs/arc-parity.md) place a 7 pt red dot at the usual favicon position and move the favicon 14 pt. Each half of the pulse lasts 750 ms. A split shows it on the individual pane. A Favorite uses the tile corner and a Peek uses its owner. The amount of white in the pulse and those two placements are estimates.

The indicator follows successful main-frame camera and microphone requests and live clones of their tracks, including muted tracks. A stopped track or a committed navigation clears it. The page bridge cannot see all embedded frames, extensions or captures by the OS. Check the system privacy indicators as well.

## Unsaved changes

A web navigation can deliver Electron's [will-prevent-unload](https://www.electronjs.org/docs/latest/api/web-contents#event-will-prevent-unload). Chromium makes the check and the browser asks whether to override a veto. Deleting a webview from an Electron window can destroy its contents without that event. The app asks affected interactive top-level documents about a cancelable `beforeunload` event before committing a close, Archive, Profile change, tab transfer or quit. Cancel preserves the whole selection. After 1.6 seconds of silence, the prompt identifies an unresponsive page.

This extra check is synthetic. Sites that accept only trusted browser events, nested frames, pages without user activation and applications with custom saving behavior can differ. Switching a shared tab with an edited field prompts for a veto if the transfer could reload it. Moving an intact document preserves the edit without sending a synthetic unload event. Normal focus changes without an edit never trigger this extra check.

### Pinned extensions

[The 4 November measurements](https://github.com/VictorKildahl/cra/blob/main/docs/arc-reverse-engineering.md#pinned-extensions-with-the-toolbar-hidden-and-in-a-narrow-toolbar-arc-1171-4-nov-2026-x-report-offline-arc) put 30 pt controls on a 28 pt pitch. The right edge is 4 pt inside the field. A reserve of 120 pt separates the observed inline and grid arrangements. That threshold is inferred from cases 7 pt apart. The grid balances rows with a minimum tile width of 28 pt. With the toolbar visible, the centred address takes priority and the earliest pins disappear first. Toolbar capacity uses the measured widths of local controls, so the exact breakpoints can vary with the host name and available actions.

[Extension icons and popups](https://github.com/VictorKildahl/cra/blob/main/docs/arc-reverse-engineering.md#extension-action-icons-badges-and-tooltips-arc-1171-2-nov-2026-issue-106-offline-arc--probe) use action artwork ahead of the top-level icon. One, two and four digit badges occupy 7, 8 and 14 pt. The half-point clearance shows the underlying button. Keyboard-launched windows start 40 pt right and 10 pt below the browser’s upper-left corner based on [the December measurement](https://github.com/VictorKildahl/cra/issues/1703). Button popups start under their button, an estimate. The browser uses a titled window with bounded content sizing. An explicit drag on macOS records a preferred position. Calls made by extensions themselves through `chrome.action.openPopup` still use the extension library's panel.

## Confirmation sheets

The Mac [Quit capture in Light mode](https://github.com/VictorKildahl/cra/issues/990), [extension install capture in Dark mode](https://github.com/VictorKildahl/cra/issues/998) and [measurements of the other confirmations](https://github.com/VictorKildahl/cra/blob/main/docs/arc-reverse-engineering.md#confirmation-dialogs-arc-11721-7-nov-2026-pr-224-offline-arc-on-a-fake-home-2x-window-captures) give a 450 pt card, 37 pt buttons and a 1.5 pt lip. The Quit card is 248 pt tall. The extension card without permissions is 243 pt. Rename Space is 221 pt tall, with a 375 × 36.5 pt field. Text wraps and the surface scrolls for long names or requests.

These are modal dialogs in the browser's top layer. The title bar and system animation can differ from a native AppKit sheet. The light secondary colors for text and destructive actions, the drop timing and the long permission list are estimates. The list uses the requested API names and site patterns so it can cover a manifest without silently dropping entries. Adding is gated for half a second after the UI acknowledges the request.

The tests use an isolated Profile, a local document at the store URL and the store library's own preload. They check the disabled interval, the Escape response, 50 distinct entries including a site declared only in a content script, and cancellation on navigation. A separate set of fixtures runs local extension code, including a sandboxed Manifest V3 worker. These tests do not download third-party code from the live store.

### Easel editor

The [Easel measurements](https://github.com/VictorKildahl/cra/blob/main/docs/arc-parity.md#easels-measured-arc-11721-offline-copy-7-nov-2026) describe the order and placement of the drawing tools, the title selection, the shape menu and the size of the link card. The [resize observations](https://github.com/VictorKildahl/cra/issues/680) cover text wrapping and edge hit areas. The export viewer in the reference DMG also documents normalized geometry, named palettes, arrow proportions and text sizes. The editor uses a 1000-unit board scaled to the pane. Its toolbar and control sizes stay in screen points as the board zooms. Tests check the title, resize, palette, layering, arrows and the system clipboard in the running app.

The type choices use system fonts, Inter, EB Garamond and Space Mono. Text wrapping and baseline placement can vary with font metrics. The [later toolbar observations](https://github.com/VictorKildahl/cra/blob/main/docs/arc-parity.md#easel-toolbar-measured-arc-11731-17-nov-2026) specify a divider and Duplicate after Freehand. The bar is 313 × 44 with Duplicate and 272 × 44 without. Hover and selection reveal the tool letters. The image context menu retains access to captures, Sticky Note, Link and Pan. Cloud collaboration and presence are unavailable. Share offers an image or a local web page.

The importer follows the layout in `ARC_EaselUI.bundle`'s export README and viewer and [Arc's export instructions](https://resources.arc.net/hc/en-us/articles/25583851606039-How-Do-I-Export-My-Data-from-Arc). The tests use synthetic archives with the viewer's normalized frames, z-order and object fields. They verify edit, export, independent re-import and restart, and reject path traversal and linked files. Files created by every version of Arc have not been tested. Simplified rich text, browser embeds and missing files are counted at import.

### Live Capture

The offscreen browser uses the CSS viewport and crop from the original guest. Tests place a 300 × 230 rectangle 400 px down a scrolling local page, then change the source and sample the pixels at the same point before and after a click, a reload and **Show Screenshot**. The server also checks the absence of Profile cookies. The saved image remains the fallback. This is a periodically refreshed view for clicks and links. Text entry, media playback and persistent live sessions are outside the current implementation.

### Capture

The [Capture observations](https://github.com/VictorKildahl/cra/blob/main/docs/arc-reverse-engineering.md#capture-arc-1171-4-nov-2026-x-request-swift-metadata--strings--offline-arc-at-2x-120-fps-recordings) describe a 75% Rec. 601 background, a 4 pt ring and 2 pt of clearance for an element. The transition samples a damped spring at 8 ms intervals. The [menu measurements](https://github.com/VictorKildahl/cra/blob/main/docs/arc-parity.md#capture-menu-measured-arc-11731-17-nov-2026) give the 273 pt width, 30 pt search field and 40 pt row pitch. Search filtering and the up/down selection model are inferred. The Mac Messages row opens a system composer or the available Share services. Other platforms omit that row.

The [Edit behavior](https://github.com/VictorKildahl/cra/issues/851) uses a 272 × 44 pt version of the Easel toolbar. The editor centers the original bitmap at one point per pixel and scales down large captures to fit. The tools move outside very small images. Dismissal flattens annotations at the original pixel dimensions. The test suite samples a saved stroke and compares a copied image to the edited capture. The cursor art, typography and exact toolbar tint remain approximations.

The [Portrait measurements](https://github.com/VictorKildahl/cra/issues/1295) describe 260 × 220 pt of content inside a 286 × 246 pt native window. The preview keeps the desktop page layout. The output frames a 4320 px page with 384 px margins, a 17 px glass ring and a 2 px rim. An aspect-filled Mac desktop picture or a gradient fills the remaining area. The gradient's saturation, the interpolated slider colors and the independently typeset watermark are approximations. Tall images are reduced to keep the canvas within 32 megapixels and 16,000 px on its longest edge. Clipboard output is PNG.

### Swiping beyond the last Space

[Measurements of the edge gesture](https://github.com/VictorKildahl/cra/blob/main/docs/arc-parity.md#new-space-past-the-last-space-arc-11731-18-nov-2026) give 15 points of travel for the disc to appear and 22.5 for the ring to fill. It has to stay full over 100 ms before release. The 82 pt wide gradient is estimated. Unit tests compare the 0.4 s, damping 0.8 spring at 60 and 120 Hz. A browser test injects gesture boundaries and checks that a quick flick, reversal or momentum never opens a draft.

On macOS a local AppKit scroll monitor reports gesture boundaries for the active app window. The DOM supplies the distances. With a mouse or on systems without phase information the browser estimates release after 82 ms of inactivity and counts only the interval between actual samples for a hold. Physical trackpad tuning and haptics still need comparison on hardware.

### Creating a Space

[Frame measurements from Arc 1.173.1](https://github.com/VictorKildahl/cra/blob/main/docs/arc-parity.md#create-a-space-measured-arc-11731-18-nov-2026) place the name field 231 pt from the top and the bottom of **Create Space** 94 pt from the bottom. The rows lose their glyphs at 227 pt. The Profile control stacks at 190 pt. The outgoing list and incoming form share one animated offset. The old web page stays mounted at its original width, including with a floating sidebar.

The card turns around its horizontal axis with a 150 pt perspective. A critically damped 0.8 s spring controls the travel and angle from 0.3 s on. The browser tests stop the animations at 150, 400, 514, 1400 and 2100 ms, sample the painted frames, and verify the new Space opens. The line art, glow, transform between the two faces and swipe easing are approximations. Escape and Return cancel and submit. Both the timing of those keys and the blank draft on reopening are implementation choices.

### Boosts and Zap

[Arc 1.172.2 measurements](https://github.com/VictorKildahl/cra/blob/main/docs/arc-parity.md#zap-measured-arc-11722-victors-arc-on-examplecom-12-nov-2026) give the 58 pt shelf, 38 pt restore cells and 4 pt yellow outline offset. The [follow-up to issue 478](https://github.com/VictorKildahl/cra/issues/478) and [slider observations](https://github.com/VictorKildahl/cra/blob/main/Packages/CraCore/Sources/CraCore/BoostZap.swift) show how hovering across the orange action highlights progressively larger groups. The live browser test uses a 415 pt link, expects the popover to be 426 pt wide and verifies that choosing or cancelling a group sends no clicks to the page.

The browser draws the menu and highlights above the guest. The isolated preload maps the pointer to the page, ranks CSS selectors by count, and returns bounds in viewport fractions. The selector ranking is independent. It limits groups to 100 matches and treats an iframe as one element. The shelf scrolls on overflow. Undo and Restore take effect without a reload. Small windows shorten the editor to keep Done available. The control shapes, wrapping on small panes and light shelf colors are estimates.

The [editor captures](https://github.com/VictorKildahl/cra/blob/main/docs/arc-parity.md#boosts-measured-arc-11721-victors-arc-7-nov-2026), [motion observations](https://github.com/VictorKildahl/cra/blob/main/Packages/CraCore/Sources/CraCore/Boost.swift) and [hover report](https://github.com/VictorKildahl/cra/issues/1045) inform the two color handles, frame and panel. The browser tests measure the editor at the start and midpoint of its 280 ms opening, then during the 350 ms expansion to Code and 130 ms contraction. Its right edge stays fixed. Each drag has one undo step and a recently closed editor forgets its position.

## Page color and first paint

The [toolbar measurements with a ten percent stripe](https://github.com/VictorKildahl/cra/issues/629) and [frame-by-frame color changes](https://github.com/VictorKildahl/cra/issues/84) distinguish the visible page from its theme-color tag. This build averages a 2 × 12 pt sample just inside the upper right corner after the document finishes. The size approximates the observed mix over thin stripes. A 155 ms fade, a one-pixel separator and centers at 21, 58 and 95 pt match the measurements. Peek and the Zap shelf use the same sample. A page that finishes while hidden is sampled when it comes forward.

A new page has a white toolbar until the first sample. The initial page surface follows View → Appearance until a paint notification, then the document's own color scheme. [The recordings before first paint](https://github.com/VictorKildahl/cra/issues/46) also show a restored tab keeping its old toolbar color while the page loads again. The browser tests hold a stylesheet and an image separately, measure the composed pixels, navigate, scroll, switch tabs and relaunch.

## Peek placement and gestures

[The sidebar comparison](https://github.com/VictorKildahl/cra/issues/648) shows one destination at a time. With the address in the sidebar, it follows the Peek. With the toolbar on, the card has its own 32 pt strip. The card keeps the same live web page when expanded, parked behind another tab or joined to a split. If a page warns about unsaved work, cancelling the warning keeps the draft.

[The recordings](https://github.com/VictorKildahl/cra/issues/944) show a 1400 × 1078 pt parent moving 9 pt inward on every edge, including the shadow. The promoted page takes the available width in one frame. Its edges move outward about 9.5 pt at 113 ms and return by 249 ms. The frame measurements also show a dashed gold outline around the source tab, with the site's icon toward the right or over the top-right corner of a Favorite.

[Measurements of Arc 1.177](https://github.com/VictorKildahl/cra/blob/main/docs/arc-reverse-engineering.md#peeks-springs-the-page-behind-it-and-arcs-spring-presets-arc-11770-17-dec-2026-github-1757-and-1826-static) put Peek's opening response at 245 ms with a damping ratio of 0.865. Closing uses 225 ms and 0.895. The page behind it draws back on the closing spring to 30% opacity and returns on the opening spring. The link picture fades independently, starting 78.75 ms into a close. We sample those responses for Chromium and keep the website's viewport fixed. The tool-column timing and shadow blur are estimates. A frame test samples both directions from a link in the lower-right of a real website, including the small overshoot. Reduced motion skips the transition.

Along [the Mac resize band](https://github.com/VictorKildahl/cra/blob/main/docs/arc-reverse-engineering.md#peek-the-windows-shadow-and-its-edges-arc-11721-6-nov-2026-pr-222-offline-arc), dismissal leaves 2 pt at the top and 3 pt at the right and bottom. A swipe starts on the exposed page beside the card. A rightward start can reverse past its starting point. A leftward start leaves the card still. At a width of 1128 pt, the left edge moved 1.39 pt for each point of lost width. At 1232 pt it moved 1.32 pt. The control column moves in the opposite direction and passes behind the card. [The longer swipe](https://github.com/VictorKildahl/cra/issues/1728) shows increasing resistance. The formula for trackpad travel and the 60 pt release threshold are estimates. The app uses AppKit scroll boundaries on macOS and an idle timeout for devices without finger-up events.

## Mail and Calendar Previews

Arc’s [2022](https://resources.arc.net/hc/en-us/articles/20498417809815-Arc-for-macOS-2022-Release-Notes), [2023](https://resources.arc.net/hc/en-us/articles/20498377604887-Arc-for-macOS-2023-Release-Notes) and [2024–26](https://resources.arc.net/hc/en-us/articles/20498293324823-Arc-for-macOS-2024-2026-Release-Notes) release notes describe unread mail, short and recurring meetings, RSVP filtering, the tile countdown and ⌃⌘J. The [November 8 measurements](https://github.com/VictorKildahl/cra/blob/main/docs/arc-parity.md#previews-measured-arc-11721-victors-signed-in-arc-8-nov-2026) document the 238 pt card, 84 pt messages, 270 pt cap, 255 pt calendar and 42 pt hour. The seven settings and empty mail copy also appear in the reference material. The original calendar returned an error during the reported measurements. The event blocks and Join treatment here are estimates.

The browser uses [Gmail’s Atom feed](https://developers.google.com/workspace/gmail/gmail_inbox_feed) or reads the rendered rows in an already open mail or calendar tab. The account slot comes from the pin. The tests use synthetic service documents in a temporary session with all HTTPS requests handled locally. Live account flows, site markup and localization can differ. There is no Microsoft Graph OAuth registration or Google API client. Notion Calendar reads the visible Notion view. Events lacking parseable times, a day or visible meeting URLs may be missing or have no Join action. English time labels and machine-readable timestamps are supported.

## Library rail

The [Library measurements](https://github.com/VictorKildahl/cra/blob/main/docs/arc-reverse-engineering.md#library-rail-tiles-and-their-icons-arc-11740-20-nov-2026-arm64-disassembly-of-homebuttonpagesidebaritemswift-and-homepageview-and-a-2x-capture) put the rail divider at x 112, the tiles at x 8 and the icon center 31.5 pt below the top of a full-height tile. Pressing a tile insets its background by 2 pt. At 64 pt or less per slot, the icons keep their size and the labels give way to tooltips.

The six reference clips in `ARC_HomeButton.bundle` were examined locally at frames 1, 11, 19, 24 and 30. The markers in 1.177.0 put selection at frames 1–35, or 1–45 for Boosts, at 60 fps. `RailIcon.tsx` draws new vector shapes, with approximate deformations for the brush, arrow and archive slot. `libraryMotion.ts` describes the measured offsets, rotation and timing. Transforms are applied in SVG coordinates on every repaint to keep the ink sharp on 1× and 2× displays. No Lottie files or player are bundled.

## Empty tab area

In [the color comparison](https://github.com/VictorKildahl/cra/issues/669), the empty dark page follows the Space gradient. [Measurements](https://github.com/VictorKildahl/cra/blob/main/docs/arc-reverse-engineering.md#the-empty-card-and-the-gradients-direction-arc-1174-21-nov-2026-issue-669-offline-arc) show a 17–22 level increase per channel on Dark and a 69–80 percent white layer on Light. The browser adds 20 before the window material is composited, keeping its transmission unchanged. The light opacity is interpolated from the theme's brightness. The desktop test samples four heights on dark and pastel themes and compares the pixels with the material alone.

## Browser settings

Arc’s [Advanced pane](https://github.com/VictorKildahl/cra/blob/main/docs/arc-reverse-engineering.md) links to a second destination at `arc://settings`. The [resolver observations](https://github.com/VictorKildahl/cra/issues/110) put Secure DNS in the Security section with automatic mode and no chosen endpoint. The provider templates follow [Chromium’s public list](https://github.com/chromium/chromium/blob/main/net/dns/public/doh_provider_entry.cc). Electron exposes [configureHostResolver](https://www.electronjs.org/docs/latest/api/app#appconfigurehostresolveroptions) for the process.

The settings tab is implemented in the trusted window. The reference Chromium 156 Linux settings page in an empty profile measured 56 px for the header, 266 px for navigation and 680 px for full-width sections. The drawer takes over at 980 px. This build bases the breakpoint on the pane width so it works inside Split View. It includes the preferences backed by the local browser, with a smaller list of sections than Chrome. Google services, password sync and enterprise policy controls are absent. Back and Forward between sections stay in this window. Reopening the browser restores the section address.

The tests use a local server, temporary Profiles and fake media devices. They exercise the automatic and disabled DNS modes and record the secure provider API arguments without routing test activity through a third-party resolver.

## Loading in full screen

The [full-screen measurements](https://github.com/VictorKildahl/cra/issues/548) place the indicator in a band 3 to 7 pt below the top edge in every window layout. In full screen with the Sidebar hidden, the toolbar stays visible and supplies the contrast color. Returning to a window restores View → Show Toolbar. Putting a video into element full screen still hides browser controls. The loading test holds an HTTP response open, verifies the bar's position over the dark toolbar, then checks the return to a window.

The normal Mac command uses a native Space. A macOS login session without a running Dock uses an in-place presentation and saves the ordinary frame separately. Set `ARC_IN_PLACE_FULLSCREEN=1` before starting the app to request that presentation in a remote session where Spaces hangs. GitHub’s hosted Intel Macs use this option after failing to finish the native transition. The standard Apple Silicon runner uses system Spaces. The full-screen tests issue the browser command and check the OS and page dimensions independently. The isolated test browser runs with an sRGB output profile for reproducible pixel samples. A packaged build uses the display's profile.

## Back and Forward menus

The [2× Back menu and hold timing](https://github.com/VictorKildahl/cra/issues/416) show a 220 pt panel with 8 pt insets and 40 pt rows. The arrow tip sits 10 pt below the button. Titles start 40 pt in and have 160 pt of room. A 780 ms press threshold allows a frame for presentation. The menu lists the nearest entry first, keeps repeated URLs separate, and uses cached per-Profile icons. Twelve entries per direction is a Chromium convention. The maximum in Arc has not been confirmed.

## Membership card

Arc’s [July 2022 notes](https://resources.arc.net/hc/en-us/articles/20498417809815-Arc-for-macOS-2022-Release-Notes) describe the card in Preferences. The February 22, 2024 update adds anniversary stickers. The [Settings comparison](https://github.com/VictorKildahl/cra/issues/372) and [card observations from December 4](https://github.com/VictorKildahl/cra/blob/main/docs/arc-parity.md) describe a 240 × 360 pt card, 5% enlargement, up to 2° on each axis and the return to flat over about 300 ms. The light fades over 800 ms. Only the original rectangle accepts pointer movement. Reduce Motion holds a stationary light.

The drawing, stamps, color choices and nickname are original, and the printed date belongs to the local library. No account service or invitation code is involved. The desktop tests compare the saved PNG and clipboard pixels to the flat 3× drawing and check that the gift sheet only exposes the repository URL. These checks do not compare the artwork with an authenticated Arc account.

## Page swipes

The same local AppKit phase monitor used for moving between Spaces also reports to the isolated preload in each visible pane of the key window. Chromium supplies the trusted wheel events, including the target and distance. A pause while fingers are down keeps the current progress. Releasing settles it once. Cancelling, switching pages or moving vertically cannot commit a later horizontal delta. Momentum never starts another trip. The fallback for hardware without phases still waits for 86 ms of inactivity.

Tests simulate gesture boundaries around real Chromium wheel events inside a tab, over the browser settings scroll area and on the bar in Little Arc. They cover a hold, reversal, cancellation, inertia, page-owned scrolling and a change of address during a gesture. Physical trackpad response still needs checking on macOS.

## History

[View History](https://github.com/VictorKildahl/cra/issues/590) opens with ⌘Y in the current Space’s Profile. Archive is separate. For the Chromium content inside the Arc frame, I measured a local Chromium 156 session at pane widths on either side of 1024 px. The compact menu opens a 256 px drawer. On wider panes the same navigation stays on screen. The tabs sit directly under a 56 px header. The first row starts at y = 197 px, with a 36 px pitch and a 32 px checkbox target.

The local page implements search, filtering by site, date ranges, clearing history, multi-selection and opening visits. By group uses hostnames. It has no remote topic service or synced devices. Tests use generated visits to check these layouts, keyboard focus, the drawer, navigation, menu actions and selection after a concurrent visit. Database tests also cover migration and the repeated hour at the end of daylight saving time.

## Managing extensions

The [pinned icon capture](https://github.com/VictorKildahl/cra/issues/695) documents the placement of the extension’s own commands, site access, Options, pin, removal and management items in the Mac context menu. The built-in manager follows the corresponding WebUI in [Chrome for Testing](https://googlechromelabs.github.io/chrome-for-testing/) 159.0.8154.107. Measurements came from a local Linux instance with disposable Manifest V3 extensions at multiple pane widths. Cards are 400 × 160 with a 12 px gap. The grid gains a second column at 932 px, moves the 256 px drawer into the layout at 1001 px, then gains columns at 1188 and 1650 px. The tests exercise both sides of each breakpoint, nested menu events, extension actions and named shortcuts.

Electron implements a subset of the Chrome extension APIs. Requested host patterns are read-only. The manual updater checks signatures, asks about additional access and restores the previously loaded version when Chromium rejects an update. Tests use local, signed fixtures and controlled responses. The CRX3 reader was also checked with a public Google Translate package without running that extension.

## Command Bar details

The [history capture](https://github.com/VictorKildahl/cra/issues/779) shows the keyboard selection staying on View History while the pointer reveals Delete Suggestion on a different row. The [pin replacement](https://github.com/VictorKildahl/cra/issues/1537), [one-letter completion](https://github.com/VictorKildahl/cra/issues/1244) and [marked Japanese text](https://github.com/VictorKildahl/cra/issues/1803) captures distinguish the command, history and search treatments. The foreground shortcut is a single 23 pt tile. Search results omit the arrow and icon tile. In [the keyboard recording](https://github.com/VictorKildahl/cra/issues/805), a typed query cycles through fifteen results with five in view. The last wrap traverses ten row pitches in about 160 ms. The edit field previews the selected result while the list keeps matching the typed prefix.

The ten hosts in the installed build’s `command_bar_behavior.json` supply the grouping rule for pages that share a title. A live tab takes precedence over an equivalent visit unless the user chose a different page for that exact query. This is an approximation of Arc's ranking. The original model and its per-user weights are unavailable. Tests exercise both wraps, keyboard and pointer deletion, native composition updates, restoring an autocompleted field on redo and replacing a pin with a live form still in the page.

## Scrolling and keyboard navigation in the sidebar

The pinning film in the disk image gives a 1024 × 640 reference window. The desktop test uses a local travel journal with the same row titles and compares the two Favorite frames, three folders, divider, New Tab, Today, dock and page. Dropping the second tab into the open folder moves its left edge from x 8 to 24 and its top from y 404 to 305.

[Window measurements](https://github.com/VictorKildahl/cra/blob/main/docs/arc-reverse-engineering.md#sidebar-scrolling-arc-1170-25-oct-2026-ax-tree--window-id-captures) and [selection observations](https://github.com/VictorKildahl/cra/issues/47) distinguish the fixed Favorites and header from the scrolling tab list. The list keeps 121 pt of space below a long list and scrolls only as far as needed. A background link can put its parent just out of sight. The jump button returns to that parent. The button size, dark hairline and scroll curve are estimates. This implementation remembers scroll offsets separately for each Space in the window.

The [keyboard measurements](https://github.com/VictorKildahl/cra/issues/1387) and [floating sidebar recording](https://github.com/VictorKildahl/cra/issues/1094) distinguish three uses of Reveal Tab in Sidebar. With the sidebar address visible, focus goes to its search field while a ring moves among the visible rows. With the toolbar visible it reveals the tab. With the sidebar hidden it toggles an overlay without changing the page width.

[Press measurements](https://github.com/VictorKildahl/cra/blob/main/docs/arc-reverse-engineering.md#pressing-a-sidebar-row-arc-11721-11-nov-2026-static-method-lists-and-disassembly) give a 200 ms response and damping ratio of 0.5. A tab or New Tab settles at 0.992 scale. A Favorite settles at 0.99. The desktop test samples the overshoot at 116 ms and verifies that a plain press can wake a page while keeping the drag in the sidebar. When an Easel is open we defer the switch until release so the board stays available as a drop target. During a drag the outer 24 pt of the list scroll continuously. Scroll speed and the distance from the edge are estimates.

## ChatGPT in the Command Bar

The [2× shortcut and composer screenshots](https://github.com/VictorKildahl/cra/issues/828) show a 766 × 64 pt field. The 76 × 24 pt scope starts 54 pt from the left. Text starts at 140 pt. A dark composer uses #64AB9C, measured on the pill in the screenshot. The scope is opt-in. The shortcut falls back to an ordinary new tab when disabled. Return opens a web URL because the original service is no longer available. The tests intercept the entire HTTPS session and check the exact encoded query, both aliases and the independent Ask suggestion.

## Page names in the sidebar

Arc 1.177’s `web_content_behavior.json` contains title conventions for 52 sites. Some strip a suffix, some depend on the path, and others distinguish a folder from a conversation. The implementation derives the displayed name at render time. The underlying title remains available for History, saved pins and exports. The rules apply independently of Max. Tests include all 52 sites, similar-looking host names, changing page titles, renamed pins and splits.

[Pinning measurements](https://github.com/VictorKildahl/cra/blob/main/docs/arc-reverse-engineering.md#tidy-titles-and-tidy-tab-titles-arc-1171-4-nov-2026-swift-metadata--strings-victors-arc-60-fps-recordings) give the two-name selection rule, a 72 pt blend at 1180 pt/s, a 550 ms sweep, and a 3.1 s hint after the sweep. The test measures the running animations and checks that intervening edits and unpins win. Dragging a tab into Pinned also starts the rename. The delay is at least one second. Generated names can differ from Arc. The browser tests use local rules so results stay reproducible even when Apple Intelligence is available.

## Tidy Tabs

The [Mac release notes](https://resources.arc.net/hc/en-us/articles/20498293324823) describe separate Clear and Tidy actions and a loading indicator scoped to the active Space. [Measurements in Arc 1.171](https://github.com/VictorKildahl/cra/blob/main/docs/arc-reverse-engineering.md#tidy-tabs-arc-1171-4-nov-2026-swift-metadata--strings-victors-arc-with-arc-max-on-offline-arc-at-2x-120-fps) give the six-tab threshold, the wave’s 12.75 pt period, 3 pt amplitude, five cycles per second and the broom’s single 900 ms rotation. The browser test uses a 347 pt sidebar, including the half-point divider centered at x 291 and 41 pt group spacing. It exercises the live page during reordering, links, the native context menu, reopening the workspace, folder creation, archiving and Undo.

The original categorization service is no longer available. The replacement keeps existing headings, joins matching names and leaves the sidebar in place when all loose pages are unrelated. The Mac helper returns topic labels in input order. It has no access to tab identifiers. Existing Arc `tabGroup` entries import even with Tidy disabled.

## Moving between Spaces

In the [December drag recording](https://github.com/VictorKildahl/cra/issues/1125) a copy of the entire row follows an arrow cursor, with the close control in the copy and the original still selected. Holding in the central half changes an insertion line into a split proposal. This takes priority over the older movement in the disk image's pinning film, which shifts neighboring rows during the drag.

[The edge gesture](https://github.com/VictorKildahl/cra/issues/499) pages the sidebar while holding a row. The timing and distances are estimates. Hold for half a second from 6 pt inside to 24 pt outside either edge. Re-enter the list before paging again. A pane proposal, a Favorite placement or vertical scrolling takes priority. Escape cancels and returns to the starting Space. A test keeps a draft in the live page across a successful move and a canceled one.

## Sidebar row motion

[Arc 1.175’s rapid archive recording](https://github.com/VictorKildahl/cra/issues/1347) left one page after eight presses on the first of nine rows, with 166–185 ms between clicks. A Playwright test holds the pointer still and repeats those eight clicks through the web contents lifecycle. Outgoing titles fade in a layer that ignores pointer input and accessibility. Pins move from the last displayed position in 120 ms, matching the pinning footage. The easing, 220 ms exit fade and 225 ms regrouping interval are estimates. Reduced motion skips these effects.

## Tidy Downloads

[Measurements from Arc 1.171](https://github.com/VictorKildahl/cra/blob/main/docs/arc-reverse-engineering.md#tidy-downloads-arc-1171-4-nov-2026-strings--victors-arc-60-fps-recordings) put a 65 pt body and 9 pt tail 1 pt above the bin. The entrance scales from 55% to 105% and settles in 550 ms. The strike starts after 500 ms and takes 150 ms. The card stays for 7.96 seconds and withdraws in 120 ms. The dark colors, 8 pt margins and text sizes follow those measurements. The light variant, sparkle pattern and interpolation between keyframes are estimates.

The former Max service’s responses cannot be reproduced. The replacement suggests a new name on the device, with a rule-based fallback. The first eligible change waits until 2.6 seconds from initiation, or for the download and local inference to finish, whichever takes longer. The rename and undo tests check the actual file, the Library entry and another file with the same desired name.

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

The [light Links pane](https://raw.githubusercontent.com/kKr1Xx/cra/pr-images/settings-window/arc-light-links.png) and [scrolled dark pane](https://raw.githubusercontent.com/kKr1Xx/cra/pr-images/settings-window/arc-links-bottom.png) show the 563 pt illustration at (60, 135), a 143 pt scroll to the bottom and content blurring under the toolbar. The lower edge of the 684 × 135 pt artwork in the disk image has a measured 16.912 pt period. Rounding the period at each wave displaces the last crest. The toolbar symbols use different optical widths within their 24 pt cells. Arrow keys, Home and End move tab selection and keyboard focus together.

For visual checks, an isolated Linux window rendered at 2× was compared with the reference PNGs after display-profile conversion and averaging 2 × 2 samples per point. Mean absolute difference per RGB channel was about 2.2/255 across the Max banner and 2.7/255 across the light Links illustration. These are crop measurements. The fonts, account name, shortcut labels, new privacy text and initial switches differ elsewhere. Recheck on Mac after changing text metrics.

### Advanced and Export Data

The [light](https://raw.githubusercontent.com/kKr1Xx/cra/pr-images/settings-window/arc-light-advanced.png) and [dark](https://raw.githubusercontent.com/kKr1Xx/cra/pr-images/settings-window/arc-advanced.png) screenshots show three groups 81, 173 and 122 pt high, separated by 10 pt. The Shared Quotes hint follows the current Copy URL binding. The first group is 41 pt shorter outside macOS because the trackpad haptics switch applies to Macs.

[Arc’s export instructions](https://resources.arc.net/hc/en-us/articles/25583851606039-How-Do-I-Export-My-Data-from-Arc) describe a direct Markdown save dialog. Export Data uses that path. More Settings offers HTML bookmarks as a separate export. Language packs have a sheet reachable through Language Settings in the Translate menu.

### General, Previews and updates

The [General pane](https://raw.githubusercontent.com/kKr1Xx/cra/pr-images/settings-window/arc-light-general.png) has 73 and 90 pt cards. The [Previews sheet](https://raw.githubusercontent.com/kKr1Xx/cra/pr-images/settings-window/arc-general-previews-sheet.png) is 422 pt across with a 28.5 pt checkbox pitch, a 16 pt checkmark field and a 91.5 pt Done button. The sheet uses the document top layer. The controls are keyboard accessible and return focus to their opener. Learn more explains how this browser obtains mail and calendar information.

The [update observations](https://github.com/VictorKildahl/cra/blob/main/docs/arc-reverse-engineering.md) include the installed and available states, a heart and an action opening release notes. The reference banner itself wasn’t captured. Our banner’s dimensions and animation are estimates. Because builds have no trusted automatic installer, the opt-in switch checks for published builds and the notice opens a manual review window. A newer numbered installation can show a GitHub comparison with the earlier installed commit. Source checkouts show the latest successful build without making claims about which version is newer.

### Profiles

The [light](https://raw.githubusercontent.com/kKr1Xx/cra/pr-images/settings-window/arc-light-profiles.png) and [dark](https://raw.githubusercontent.com/kKr1Xx/cra/pr-images/settings-window/arc-profiles.png) panes show a 205 × 478 pt list and three 341 pt cards starting at y 160, 294 and 458. The five action marks are separate vector drawings with appearance-specific colors sampled after converting from the source display profile. An isolated 2× Linux render differed across the dark and light panel bodies by an average of 4.34 and 4.27 RGB levels per channel respectively, including different preferences, Space counts and fonts. This comparison includes background pixels and excludes the toolbar.

Passwords and Credit Cards use a separate, local-only window. The password form follows a fresh Chrome for Testing 159 profile at 980 × 656, including the 512 px dialog, field widths and 36 px controls. The saved data belongs to this implementation only. It has its own passphrase, no Google accounts, no cloud service and no card security code field. See [local data](privacy.md#saved-passwords-and-cards).

### Background pages

Arc 1.177’s web content configuration lists 21 keepalive patterns and a separate suspension blocklist for Notion. Memory Saver uses the corresponding host families and product paths. These exceptions apply to a live page in a regular window. They don’t override manual closure or the Profile’s Auto-Archive interval. The end-to-end test uses a local response for the Notion URL, checks that a JavaScript marker survives beyond the 30-minute idle limit and that older Today tabs still archive after 12 hours.

The browser scans each Space and its Profile’s Favorites to identify live pages. A local synthetic case with 5,000 Today tabs and the last 240 open took about 343 ms to find each open page separately. A single walk took about 0.9 ms including the inactivity check on the same machine. This measures a lookup on in-memory data. Rendering thousands of sidebar rows or opening hundreds of Chromium guests has separate costs.

### Icon choices

The [Icon pane at 2×](https://github.com/kKr1Xx/cra/blob/pr-images/settings-window/arc-icon.png) shows the block starting at (64, 108), 81 pt rows, a 22 pt radio and a 64 pt drawing. The seven appearances use new paths, gradients, crossing masks and an optical distortion in the build script. The design credit in the list identifies the Candy Arc reference. The source application’s preview and Dock bitmaps are not included. Choosing a row updates the running app’s Dock or window icon and saves the choice locally. The Finder bundle retains the standard icon. With new Arc accounts unavailable, all seven choices are accessible without referrals.

### Shortcuts pane

The [initial view](https://raw.githubusercontent.com/kKr1Xx/cra/pr-images/settings-window/arc-shortcuts.png) has a 380 × 36 pt introduction, a 340 pt list starting at y 174 and 48 pt rows. The [Archive selection](https://raw.githubusercontent.com/kKr1Xx/cra/pr-images/settings-window/arc-shortcuts-detail-archive.png) has 64 pt illustrated keys at x 420 and 488, the priority selector and an individual reset. In the [search view](https://raw.githubusercontent.com/kKr1Xx/cra/pr-images/settings-window/arc-shortcuts-search-command-e.png), filtering to Open Extensions keeps the previous selection and two empty keycaps. The [options menu](https://github.com/VictorKildahl/cra/issues/374) leads to the extension key editor. Additional actions in this project remain assignable under More Shortcuts. The gesture and tab ordering controls use the labels observed in the 1.177.0 Settings strings.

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

## Video Picture in Picture

The [four Retina crops in issue 246](https://github.com/VictorKildahl/cra/issues/246) show Arc at 224, 277, 396 and 801 points wide. [Measurements on Arc for Mac](https://github.com/VictorKildahl/cra/blob/main/docs/arc-reverse-engineering.md#picture-in-picture-24-oct-late-evening) include the window limits, 10-point inset, 33% shade and its 200 ms fade, plus a 5-point progress bar with 15-point drag area. Moving the pointer 60 points above the scrubber halves the sensitivity, down to one sixteenth. The [gesture report](https://github.com/VictorKildahl/cra/issues/886) distinguishes lifting the fingers from a flick that begins momentum.

The window starts with the video element’s displayed width constrained to these limits. Screen placement and a corner throw use logical points. The exact initial width and spring tuning are estimates. The Mac player reserves the top 30 pt for [Chromium’s native origin indicator](https://github.com/chromium/chromium/blob/156.0.8078.129/chrome/browser/ui/views/overlay/video_overlay_window_views.cc). Chromium controls when that label is visible. The custom controls use the same host as an accessible name and avoid drawing a second copy over it. Keyboard navigation reveals the focus ring. Site-owned Document Picture in Picture and embedded players can have different controls. The overlay does not change Chromium’s media trust policy.

`pictureControls.spec.ts` exercises the four reference widths plus the skip-button threshold, the origin clearance and the pointer and keyboard controls. `media.spec.ts` checks real video playback, the native widget relationship on macOS, returning to the source, and the player in the sidebar.

## Library Media

The first visit uses the heading and explanatory text from Arc 1.177.0’s HomeButton module. Its asset catalog gives the light and dark card colors (#ffffff and #131418), text (#704067 and #e1cede), Display P3 gradient endpoints (#0047ff and #ff9999), and the translucent Preview toolbar fill (#f8f8f8 or black at 66%). The illustration is original. The folder controls and privacy copy explain the local implementation.

[Measured grid and preview](https://github.com/VictorKildahl/cra/blob/main/docs/arc-parity.md#library-measured-arc-11721-victors-arc-8-nov-2026) place two square thumbnails 16 pt apart with 12 pt insets and an 8 pt row gap. An image expands from its tile over approximately 210 ms to a 77% × 75.5% panel with a 46 pt header, 15 pt picture inset and a blurred duplicate behind it. The easing and badge hold are estimates.

The Mac thumbnail test uses an 864 × 576 PNG and checks for a 320 px thumbnail followed by the original 864 px preview. Image I/O reads the same validated file descriptor on a worker. A supported image can also stream directly to Chromium if the decoder returns no thumbnail. Videos use the first playable frame including on macOS.

[The December 10 side-by-side check](https://github.com/VictorKildahl/cra/issues/1468) puts the first-use gate before system screenshots join recent downloads. Mac tests set a binary property-list screen-capture attribute on a generated picture inside an isolated test folder. The remaining checks use temporary folders and a generated VP8 clip to cover file arrivals, folder switches, previews, video playback, access from an ordinary website and revocation. A physical Mac’s folder-consent flow and all third-party screenshot utilities have not been verified.

## Page magnification

[Mac observations on Arc 1.174.3](https://github.com/VictorKildahl/cra/issues/856) show a percentage in the upper right. The [Blink presets](https://github.com/chromium/chromium/blob/156.0.8078.129/third_party/blink/common/page/page_zoom.cc) use the full 1/3 and 2/3 factors with 33% and 67% labels. The notification responds to a click by disappearing while leaving the new magnification in place. Subsequent changes bump the existing notification for 200 ms and restart the 4.85 second hold. The full-size browser and Little Arc have different insets.

The same notification surface uses the current Space’s raw light or dark color stops. [December 14 measurements](https://github.com/VictorKildahl/cra/blob/main/docs/arc-reverse-engineering.md) support the HSL adjustments in Display P3 and the white 30% backing under the 80% fill. The background tab action focuses its page and leaves the notification up until the normal timeout.

## Local documents

The [Arc field notes](https://github.com/VictorKildahl/cra/blob/main/docs/arc-reverse-engineering.md) describe local HTML in the Command Bar, a file-based movie in Little Arc, and Picture in Picture over a local video. Arc Rebuilt keeps ⌘O for promoting a page into a Space. It adds an Open File action to the Command Bar and asks for confirmation in a file picker when the input is a path. This is a deliberate difference from automatic navigation to typed file URLs.

The desktop tests exercise both page hosts. They use a generated video through the Finder event handler and a locally printed PDF through the Chromium viewer. A check on the captured pixels checks that the viewer painted the printed page. Finder registration and physical drags need testing on a Mac with the app installed.

## Developer Tools

The [Arc field study on DevTools docking](https://github.com/VictorKildahl/cra/blob/main/docs/arc-reverse-engineering.md#devtools-docking-arcs-way-25-oct) identifies Chromium's dock, drag divider and device toolbar. [Chromium 159’s window controller](https://github.com/chromium/chromium/blob/159.0.8154.107/chrome/browser/devtools/devtools_window.cc#L1003) and [desktop entry point](https://github.com/chromium/chromium/blob/159.0.8154.107/chrome/browser/devtools/devtools_window_views.cc) distinguish inspection from toggling. Opening a panel while tools are closed selects it. A toggle closes a docked inspector and brings a floating one forward. Inspect leaves the tools open.

Browser, Little Arc, Blank and Incognito windows put the page and inspector inside one rounded native view. The Chromium frontend chooses the side and remembers the split. In a 786 × 580 test pane, a fresh profile left 231 × 580 for the document on right or left docking and 786 × 280 on bottom docking. These vary with the user's preferences and window size. The fallback webview host uses detached tools.

### Little Arc destinations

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

[Measured Little Arc motion](https://github.com/VictorKildahl/cra/blob/main/docs/arc-reverse-engineering.md#little-arc-24-oct-night--cras-little-windows) gives a 120 ms entrance, a fixed page layout, no opacity ramp and a saved size. The starting width of up to 88 pt, the easing curve, and the 790 × 610 pt initial size are estimates. The pointer origin is clamped to the new surface. The Mac animation applies one transform to the layer containing the controls and page. It skips the transform if either the app or OS requests reduced motion.

[Full-screen observations](https://github.com/VictorKildahl/cra/issues/186) and [the black background case](https://github.com/VictorKildahl/cra/issues/277) informed the native window choice. The Mac host uses a nonactivating panel at regular level with auxiliary full-screen behavior. It requests primary status only to enter its own native full screen. The window test covers normal level, a resize in two different panels, in-place full screen on hosted Intel, retention across launch and centering on the current display. Opening from a separate full-screen Mac app on a different display still needs a hardware check.

[The December 9 Tabs menu check](https://github.com/VictorKildahl/cra/blob/main/docs/arc-reverse-engineering.md#the-o-icon-in-the-toolbar-and-tabs-menu-arc-11761-9-dec-2026) shows a Space emoji next to the ⌘O menu item. The toolbar omits that emoji. The menu draws one composed character on the Mac, or a 2× template from the same set of 56 symbols used by the picker. The short title in Settings follows the MainMenu nib. ⌘W dismisses a Space lookup and returns focus to the page.
