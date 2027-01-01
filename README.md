# Arc Rebuilt

An independent desktop browser modeled on Arc for macOS. It uses Electron and Chromium for real pages, a custom interface written in TypeScript and React, and a local workspace. It runs without an Arc account.

![The Fieldwork Space after importing its theme, Favorites, folder and tabs](docs/screenshots/switched-space.png)

## Install on your Mac

Use macOS Ventura 13 or later. Download the disk image from a [successful Desktop run](https://github.com/AndyTechCoder/arc/actions/workflows/desktop.yml). Choose `-mac-arm64.dmg` for Apple Silicon or `-mac-x64.dmg` for Intel. Verify the SHA-256 checksum in the run summary, open the disk image and drag **Arc Rebuilt** to **Applications**. The build is ad hoc signed and has no Apple notarization. See the [installation and switch guide](docs/switch-from-arc.md#install).

On first launch click the arrow, then **Switch from Arc…**. To bring over your local workspace later, quit Arc and choose **Arc → Switch from Arc…** in a regular Arc Rebuilt window. If the folder contains dated copies, **Sidebar version** lets you preview each one. For a backup elsewhere, choose **Use a separate sidebar backup** and select a matching JSON file or `Arc Data Export.md` after the Arc folder. Leave **Include cached Boost designs** checked to look for compatible visual changes stored on this Mac. Choose their destination Profile in the preview. For personal CSS and JavaScript, choose individual Boost drafts. They stay off until you review each one under **Code** and approve it for a site. [Save exports first, review what transfers and finish setting up each Profile](docs/switch-from-arc.md).

## Run it

Use Node.js 24, npm, and a desktop session. On macOS, use Xcode Command Line Tools to build the small universal AppKit module for window dragging and haptic feedback. A local build without the compiler uses Electron window movement.

```sh
npm ci
npm run setup:electron
npm start
```

`npm run dev` restarts the app when files in `src/` change. The browser uses its own **Arc Rebuilt** application data directory. On a Mac that's `~/Library/Application Support/Arc Rebuilt/`. Development and packaged builds share this directory.

[Desktop builds](https://github.com/AndyTechCoder/arc/actions/workflows/desktop.yml) are attached to workflow runs on `main`. Choose Apple Silicon or Intel for your Mac. **Arc → Check for Updates…** looks up the latest successful build on request. When a matching installer is available, **Download** opens its GitHub link. The version, chip and size link underneath the status opens the full build page. A Mac running the Intel app through Rosetta gets the Apple Silicon installer. **Settings → General → Automatically check for updates** adds a daily check and a sidebar notice. You install updates yourself. After upgrading between numbered builds, choose **See What’s New** to compare them or **Gift Arc** to open the project sharing dialog. Mac installers are kept for 30 days. Sign in to GitHub to download them. These are development builds with an ad hoc signature. They have no Apple Developer ID or notarization, so macOS may block downloaded copies. Building from source is an alternative.

## Try a browsing session

On the first launch, click the arrow and choose **Start Browsing**. Use **Pick a theme and Favorites** to customize the first Space or **Import Spaces or bookmarks…** to bring over an export. Arc Rebuilt keeps your setup on this device and never asks for an Arc password.

**Getting Started** plays four short demonstrations of pinning, switching Spaces, splitting a tab and opening the Command Bar. Click a lesson to jump to it. The demonstrations work offline. Open **Arc Basics → Learn Arc in Minutes** for a guide you can follow at your own pace.

1. Click **New Tab** or press ⌘T. Repeat either action to cancel and return to the page. Type an address or a search, or press Tab with an empty field to see commands. ⌘L selects the current address. In Split View, the first row shows the pane titles in order. Press Return to refresh the selected pane or type to replace its address. With a site shortcut such as `git` in the field, press Tab to search GitHub. ⌘Return opens a result in the background and keeps the bar open.
2. Use ⌘D to pin. Command-click or Shift-click more tabs and press ⌘D to pin the selected Today tabs together. With only pinned tabs selected, ⌘D moves them to Today. You can undo the whole move at once. Drag a tab into a folder or up to Favorites. Hover over a closed folder and type to filter its tabs. Double-click a Favorite to go back to its saved page. Clicking either half of a split Favorite selects that pane, and double-clicking returns just that pane. Double-click a tab's title to rename it. ⌘W archives a Today tab or closes a pinned page while keeping its pin. ⇧⌘T brings back a closed tab.
   On a quiet Favorite, ⌘W switches away and keeps the page loaded. A Favorite away from its saved address returns home in the background. An audible Favorite unloads. Choose **Close Tab** in a Favorite’s own menu to unload it even when silent. ⌘-click the tile to move the live page to Today and reload the saved address.
3. Right-click a pinned tab and choose **Edit Pinned Page → Edit…** to change where it resets. In the Today list, hold Option while opening a tab’s menu to archive above it or archive the other tabs.
4. Shift-click a link to Peek. With Peek enabled, a pinned page or Favorite can also open a popup in the card. Turn off automatic Peek in **Settings → Links** to open links to other sites in Today and keep your pin in place. Shift-click has its own switch. Swipe right on the area beside it or press Escape to dismiss it. Use ⌘O to keep it. Use ⌃⇧= to add a split and ⌃⇧1 through ⌃⇧4 to focus a pane. **View → Expand Current Split** gives that pane the available room. Drag the divider to resize. Double-click it or press Return with the divider focused to balance just the two adjacent panes. Grab it again mid-slide to take over. To combine rows, hold a tab over the left or right half of another row and drop it. The split takes the target’s place in Pinned or Today. Hold Option to drop a copy. Dropping onto a page edge creates a split in Today and keeps the original pins. Pin a finished split with ⌘D. In an open Today split, Option-click a pane’s × in the sidebar to move just that page into its own tab and keep its contents.
5. Tap ⌃Tab to return to the previous tab. After duplicating a pin, ⌃Tab opens the copy and a second press returns to the original. Hold Control to browse the five most recent tabs in this window. A visit in another window leaves this order alone. A pulsing red dot marks a live camera or microphone, including the individual pane in Split View. Swipe horizontally over the sidebar to switch Spaces, or use ⌥⌘← and ⌥⌘→. Swipe right in the first Space to open Library without resizing the page. In the last Space, swipe left, hold until the ring fills, then lift to create a Space. Swipe back to cancel. Drag a Space icon in the bottom row to reorder it. To move a tab, hold it over a Space icon until the sidebar slides across. Drop it on the icon to pin it, move it up to choose a position, or press Escape to keep browsing that Space without moving the tab. When the icons shrink to dots, hover over a dot to see the Space and its shortcut. Spaces with the same Profile share Favorites and sign-ins. Use a separate Profile for an independent cookie jar, history, extensions and site preferences.
6. With the address field in the sidebar, press ⌃Space and use ↑ and ↓ to browse tabs, folders and Favorites. Press Return to open the highlighted item or type to search. With the sidebar hidden by ⌘S, ⌃Space toggles a temporary sidebar over the page. ⇧⌘D toggles the toolbar. Open Site Control Center to change site preferences, create a Boost or capture the page.
7. Open Library with ⇧⌘L to find downloads, screenshots, Easels, Notes, Spaces, Boosts and archived tabs. Hover over Library to see recent downloads and Captures. Right-click a Capture to open its source page or copy its address. Drag a file from there to another application, or right-click for file actions. ⌘, opens Settings.
8. Start audio, switch tabs, and hover over the mini player above the Space icons. Pause there to keep the controls handy. If you pause on the page before switching, the player stays hidden. Click its speaker to change volume or its site icon to return to the tab. If a site offers playback commands without a volume control, the speaker mutes and unmutes the tab. Calls can offer microphone and camera controls when the site supports them. Closing a call card hides it and leaves the call running.
9. When a call asks to present, choose **Arc Tab**, **Window**, or **Entire Screen**. A tab can be a website or an audio or video file you’ve opened in this Profile. Pick a source and click **Share**. Sound stays off unless you select **Also share tab audio**. A shared tab has a yellow outline. Hover over a different loaded tab and choose **Share this tab instead** to switch during a call. [Screen sharing and privacy](docs/privacy.md#screen-sharing)
10. Choose **View → Cast** or right-click a page and choose **Cast…**. Select a Cast receiver to mirror the tab with sound. For an entire display, choose **Sources → Cast screen**, select a receiver and then select a screen. Click **Stop casting** to disconnect. Physical receiver compatibility is unverified.

Drag one web link from another browser onto an empty window to open it in a new tab. Drop it on a web page to open a Peek while keeping the page in place. The page’s own drop targets and editable fields take priority.

With ⌘T open, use ⌥⌘← or ⌥⌘→ to switch Spaces. Your query stays with you in the same Profile. Switching Profiles clears the field, suggestions and search scope. Search for a page in any pane of a Split View, then press Return on **Switch to Split View** to focus that pane.

In **Library → Spaces**, use **Clear** on a card to archive its unused Today tabs. The page behind the Library and tabs in use in other windows stay open. Choose **Undo** to restore the group. Drag a tab between cards, onto a folder or along the edge to reach a Space offscreen. Drag a card by its bottom handle to reorder Spaces. Escape cancels the drag.

Choose **Delete Space** to remove an empty Space immediately. Press ⌘Z to bring it back, including any Air Traffic Control rules that sent links there. A Space with tabs or folders asks for confirmation first.

Press Tab in an empty Command Bar or type a slash followed by a space to enter Actions. Type **keyboard** for the floating shortcut guide or **Edit Keyboard Shortcuts** to change a binding. Try **Note** for a new document and **Note Split** to open one alongside a page. Other actions include **Favorite Tab**, **Undo**, **New Google Sheet** and **Manage Search Settings**. Selecting a document provider opens its creation page in the active Profile. The service may ask you to sign in. Set the default for **New Note** under **Settings → Profiles → New documents**.

A page can start a muted video on its own. If a site is silent, click its Play button to start sound. Switching windows keeps a playing tab live. If the browser has to reload the tab during a move, **Playback paused → Resume** can continue a matching recording at its previous position, volume and speed.

To keep watching when you hide or minimize a browser window, enable **Use Picture in Picture over other apps** at `arc://settings/system`. On Mac this also works when another window fully covers the video’s window. A partially covered window stays inline. When a link opens in Little Arc, choose **Open in** to move the page into your Space and keep watching. Select the movie’s tab to bring it back inline. This option starts off and applies to regular browsing windows.

Right-click a control on the floating video or the header of a floating document. Uncheck **Keep Window on Top** to let other windows cover it. Use **Open automatically** to change the site’s preference in this Profile. Choose **Turn Off for Today** to pause automatic entry until local midnight. You can resume early in Site Control Center. Both options follow **Settings → Advanced → Enable Picture in Picture when you leave a video tab**.

During a call, a compatible site can bring its meeting controls into a [floating window](docs/privacy.md#playback-and-calls) when you switch tabs. Use **Back to Tab** beside the site name to return. For HTTPS pages, change **Automatic Picture-In-Picture** between **Allowed** and **Blocked** in Site Control Center. Local HTTP pages show **Insecure** and only display this switch if you already made a choice for that site. On Google Meet, **Show in-call messages** appears in the strip when the floating document offers a recognized chat control. Live Meet sessions have not been verified.

To change the speed of a local movie, move the pointer over the video, click **⋮** at the bottom right and choose **Playback speed**. Scroll the list for faster rates.

In a full-screen window, the page gets the first chance to use Escape. When **⎋ again to exit fullscreen** appears, press Escape again to leave. If the Library is covering a page, the first press closes the Library. With no page open, Escape in the Library leaves full screen immediately.

While a video is full screen, press ⌘S to reveal the sidebar without interrupting playback. Press ⌘S again to tuck it away or Escape to exit full screen. Swipe up or right on the Escape reminder or another notification in the upper-right corner to dismiss it.

Play a video and choose **Extensions → Picture in Picture**, or search for **Open Picture in Picture**. With the Mac player controls, Space toggles playback and the arrow keys skip 15 seconds. Drag the scrubber upward for finer control. Two-finger scrolling moves the floating player. Pinch to resize it. The player stays at its corner or, away from an edge, grows around its center. Hold ⌘ and scroll to resize it around the pointer. **Minimize** keeps playback running, **Close** pauses, and double-clicking the video returns to its tab. The floating window can also open automatically when you switch tabs during playback. Return to the tab to continue inline. Paused videos stay put. Change this in **Settings → Advanced**.

Right-click **Back** or **Forward** to jump to a page in that direction. Holding the button waits for you to release it. Drag away before releasing to cancel.

Use ⌃⌘← and ⌃⌘→ to go backward and forward through the tabs you visited in this window. Under **Settings → Shortcuts**, select **Open Command Bar (Alternate)** to add another key alongside ⌘L. Back and Forward also have separate alternate bindings.

In the Command Bar, type **Pin to** while a tab is open to see every folder. Add a Space or folder name to narrow the list. For example, **pin to work notes** can find **Work / Projects / Release Notes**. Selecting a folder takes the tab with you to that Space. To reveal a folder without moving your tab, type its name and choose **Open**.

The Command Bar and History match a title like `CAFÉ` even if you type the accent separately. You can also find `xn--bcher-kva.example` by typing `bücher`. Frequent and recent visits help order similar results, with extra weight for addresses you typed.

Use ↑ and ↓ to preview up to fifteen regular search matches. Press ⇧⌘C on a web result to copy its full address without leaving the Command Bar. On a plain search, the shortcut still copies the current page. To delete a visited page from History, hover over that suggestion and click ×, or select it and press ⌥⌘⌫. When a pinned tab has moved away from its home address, type **Replace Pin with Current Page** to keep the new address without reloading the page.

To make a shortcut, open `arc://settings/searchEngines` and click **Add**. Use `https://github.com/%s` with the shortcut `gh`, then type `gh`, press Tab and enter `AndyTechCoder/arc`. For a direct shortcut, save `https://github.com/AndyTechCoder/arc` with the shortcut `repo`. Type `repo` and press Return. Adding words after `repo` runs an ordinary search.

Type `3 × (5 + 2)` in the Command Bar. Choose the calculator row to copy `21`. The built-in calculator also handles `200 − 10%`, `12% of 32`, `sqrt(16)`, `2π`, `5!` and `12 mod 5`. With Google as the default and **Include search engine suggestions** on, try `5 miles to km`. If Google returns a conversion, choose **Copy** beside it to copy the value and units. Return on the search row still opens the search.

For the default search engine, a clock marks earlier searches in this Profile. The text you typed stays first among searches. Select a previous query to search again or press ⌥⌘Delete on it to remove that suggestion. This works even with online suggestions off.

At `arc://settings/searchEngines`, click the pencil to rename a built-in engine or give it a shortcut. For example, give DuckDuckGo the shortcut `dd`, type `dd` in the Command Bar, then press Tab to search there. The results address stays fixed. Use **More actions** to change the default or remove a different engine from the Profile.

Inside Site Search, the Command Bar completes a previous search from this Profile and selects just the suggested ending. Keep typing to replace it, press Backspace to remove it or press ⇧Return to search for exactly what you typed. The arrow keys let you choose a different match. If another window disables the shortcut or changes its address, the draft stays in the field for copying. Press Esc to choose a new destination.

Press ⌘Y to see the current Profile’s History. Use ⌘F to search titles and addresses, or choose **Actions → More from this site** on a row. Shift-click a second checkbox to select a range. Open the selected pages together or delete their visits for the dates shown. **By group** organizes visits by site. Archived tabs remain in Library.

Type `host:example.com receipt` in History to find receipts on a domain and its subdomains. Use ⌘L to copy a search from History, Settings or Bookmarks. For example, `arc://settings/?search=memory` opens matching settings. Back and Forward remember these searches in the current window. Restarting clears the terms.

To clear a Profile’s recent history, open `arc://settings/clearBrowserData` and choose a period from **Last 15 min** to **All time**. Use **Show more** to select download history or reset site settings. Clearing download history leaves the files on your computer. Cookies, cache and site settings each apply to all time and start unchecked.

Command-click a folder to select it alongside the current tab. Shift-click to extend that selection within Pinned or Today. Drag the highlighted rows together or right-click one to copy, share, move or group them. You can also press ⌘T and type `/ New Folder` to collect the selection, or `/ Copy URLs` to copy its links. Click an empty part of the sidebar to clear the selection. To assign a keyboard shortcut to **New Folder…** on Mac, open **Settings → Shortcuts**.

Press ⇧⌘C to copy the current address without common tracking tags. The page you’re viewing keeps its original address. On Mac, apps that accept links receive the same cleaned address as plain text editors. Use ⇧⌥⌘C to copy a Markdown link with the page title.

On Mac, press ⌥⌘V to open a copied URL in a new tab or edit ordinary text before searching. To use the older **Paste and Go** suggestion, turn on **Offer Paste and Go** in **More Settings → System**. Copy a web address, then hold ⌘ over **New Tab** or open the empty Command Bar. Detecting a link in plain text requires macOS 15.4 or later. [How clipboard detection works](docs/privacy.md#paste-and-go)

Right-click a folder and choose **Copy All Links**. In the destination folder, **Paste as New Tab** accepts up to 32 web addresses, one per line. It opens the first link and keeps the others asleep. ⌘Z removes the whole batch.

When a collapsed folder shows three dots, hover over its row and click **−** (**Close This Folder**). This closes every open tab inside, including tabs in nested folders. Your pins stay where they are. Cancelling a page’s request to leave keeps the whole group open.

After **Delete Folder**, press ⌘Z to bring back the folder and all its tabs together. To bring them back one at a time, press ⇧⌘T in the same window. The first press restores the empty folders in place. Each later press restores one tab or split. You can also restore individual tabs in **Library → Archived Tabs**.

Open **Extensions → Manage Extensions…** to search, disable, pin or remove extensions for the current Profile. Right-click an icon in the toolbar or Site Control Center to see its own commands and requested site access. Hold ⌘ and tap E to cycle through extensions, then release ⌘ to open the selected one. You can also find extensions by name with ⌘T. To close an extension popup, press Escape, use the extension’s shortcut again or click outside it. If you were typing in Peek, the selection stays in place. Choose **Options** to open the extension’s settings. If it uses a tab, opening Options again takes you back to that tab in its original Space. Extensions can also open their own bundled HTML pages as separate tabs or windows. For example, you can pin a setup guide and return to it later.

In **Details → Site permissions**, see what the enabled extensions in this Profile request. Choose **See extension permissions for other sites** to group website patterns by domain. Press ⌘F to find a site or an extension. Select an extension to see its settings or turn it off across the Profile.

A pinned extension can light up or change its icon when the page offers something it can use. For example, a travel extension might light up when a booking form appears. With `declarativeContent` alone, the browser checks those conditions locally and keeps the address and page contents private from the extension.

Check **Manage Extensions → Details → Permissions** before enabling a package. An extension with `webNavigation` can see the addresses of live web pages and embedded frames in its Profile, including changes made while its icon is closed. Access to saved browsing history is a separate choice.

An extension can ask to show desktop notifications when you use a reminder feature. Check its name and Profile before choosing **Allow**. To silence it for just this Profile, open **Manage Extensions → Details** and turn off **Allow notifications**. This dismisses its current alerts and keeps its other features available.

**Manage Extensions → Details → Allow privacy settings** lets an extension restrict address and payment autofill, link auditing, [referrers](docs/privacy.md#referrers), page preloading, online search suggestions, [translation offers](docs/privacy.md#page-translation) and [WebRTC network routes](docs/privacy.md#webrtc-ip-handling) in one Profile. The extension can read those settings. This permission does not share saved entries, search queries or call details. Older approvals keep their limits. Choose **Allow autofill controls**, **Allow referrer controls**, **Allow search suggestion controls**, **Allow translation controls** or **Allow WebRTC controls** separately in Details. Turn access off to remove that extension’s restrictions.

For an extension with the `fontSettings` permission, **Manage Extensions → Details → Allow font settings** lets it list your installed fonts and change the default type in new tabs. Under **Customize fonts**, you can follow the link back to its controls. Turning off access restores the defaults you saved in that Profile.

If an extension offers a compatible search engine, open **Manage Extensions → Details → Use as default search engine**. Check the recipient and confirm for this Profile. Turn the switch off to return to your earlier choice and keep using the extension. Choosing a replacement engine under **Settings → Profiles** asks to turn off the whole extension for that Profile.

Some extensions have a **Command Bar shortcut** under **Manage Extensions → Details**. Type the full keyword, check the extension name next to the puzzle piece, then press Tab. The extension receives what you type next and can offer suggestions. Press Escape to leave the shortcut. Use ⌘⌥Delete on a removable suggestion to ask the extension to forget it.

When an extension moves several tabs in one window, each tab stays in its own Space, section and folder. A Today tab moved between two members of a group joins them. You can undo the entire reorder in one step.

An extension can also bring live Today tabs from several windows into one Space in the same Profile. A split travels as one row. The destination keeps its selected page. If an active tab leaves a window, the browser prefers a sibling from its group before selecting a nearby tab.

Tab organizers can gather live Today tabs from several windows into a group in the same Profile. Keep the participating Spaces visible in their windows. The group appears as a regular header in the sidebar. A split stays together even if the extension selected only one pane. With the **tabGroups** permission, an extension can name a group, color its marker, fold it or move it. To move a whole group between windows, open all of its tabs in one window and use the same Profile in both windows. Click a title to unfold it, or right-click and choose **Remove header** to keep its tabs loose.

Some organizers ask for **tabGroups** when you first use them. Check the extension and Profile before choosing **Allow**. You can withdraw that permission under **Manage Extensions → Details**. If it’s the only optional permission, choose **Remove optional access**.

An extension can also open a page in Split View, pair adjacent live tabs or separate a split. Use tabs from the same Space and the same Today group or pinned folder. The split keeps each tab’s custom name and icon. A Live Folder connection or a change to the selected tabs during the request prevents a merge.

Press ⌘T and choose **Add to Reading List** to save a web page. Choose **Reading List** to show the panel beside the current tab. Hover over a row to change its read status or delete it. In this panel, ⌘-click opens an article in the background, ⇧⌘-click brings it forward and ⌥⌘-click opens a split. Use ↑ and ↓ for articles and ← and → for their controls. Expand **Pages you've read** to revisit a page. An extension that uses `chrome.readingList` needs **Allow access to Reading List** under **Manage Extensions → Details**. Editing saved pages has a second switch.

An extension with **pageCapture** can ask to save a web page as a single MHTML file. Check the site and extension name. **Allow Once** shares the entire page, including content below the fold. A page with an embedded frame from another origin can’t be shared this way.

For a compatible screenshot extension, select a web page and invoke the extension. Check the extension name and site in the confirmation. **Allow Once** shares one image of the visible page. In Split View it includes only the selected pane. [Capture permissions](docs/privacy.md#extensions)

To use an extension that reopens closed tabs, go to **Manage Extensions → Details → Allow access to recently closed tabs**. It can list and reopen up to 25 recent web tabs in that Profile. A split comes back together in its Space. [See which pages qualify](docs/privacy.md#extensions) before enabling it.

For a compatible extension, right-click its icon and choose **Open side panel**. Some extensions also open it when you click their icon or press their shortcut. You can use extension shortcuts while typing in the panel. Press the same toolbar shortcut again to close an action panel. Drag the divider to resize. Double-click it to restore the default width. To move the panel or Reading List to the left, open **More Settings → Appearance → More Appearance settings → Side panel position** in the current Profile. A panel can follow a single tab or stay open across tabs in one window and Profile.

Some extensions ask to **Show an extension page beside your tabs** when you first use the feature. Choose **Allow** for the Profile where you want the panel. Save your work before removing that permission in **Manage Extensions → Details**. Removal closes even the panels hidden behind other tabs.

A download manager can ask for **downloads** access when you use it. Review the extension and Profile before choosing **Allow**. To withdraw optional access, go to **Manage Extensions → Details → Optional permissions**. Imported download records stay private even after you reconnect the files.

With access, a download manager can request a file from an HTTPS link. Check the host and extension in the Save dialog and choose where the file should go. If the manager suggests new subfolders, review their names before choosing **Create Folders**. Cancelling leaves the link unopened. The manager can track web transfers in its Profile, request a file-type icon, reveal a finished download or the Profile’s downloads folder in Finder, pause, resume or cancel a transfer, and remove an individual finished entry from the tray and Library. Removing the entry leaves the file on disk.

To move an actual download to the Trash from an extension, use the manager and check the file, site and folder in the browser’s confirmation. **Cancel** keeps the file. **Move to Trash** leaves the history entry in Library. [What the manager can see](docs/privacy.md#extensions) explains how moved files and blocked transfers are handled.

A manager can also suggest a filename for a document, image, audio file or video that you download from a page. An automatic save keeps the file type and adds a number if the name is taken. A suggested subfolder always opens a Save dialog, where you have the final choice. See [download permissions](docs/privacy.md#extensions) for the limits.

An extension with `downloads.open` can also ask to open a downloaded document or media file after you use the extension. Check the extension, file and source site in the confirmation. **Open Once** opens the file in its default app.

In the manager, choose **Keyboard shortcuts** to assign keys to an extension or one of its commands. To use a named command in other apps, change **In Arc** to **Global** and approve the key for this Profile. Choose **In Arc** again to release the system shortcut.

To inspect an extension page, turn on **Developer mode** at `arc://extensions`. **Inspect views** opens DevTools for the named document. If an extension has more than one page open, use **Details** to see them all. For a toolbar popup that closes when you click away, right-click inside the popup and choose **Inspect**. The same menu works in an options window or side panel. Extension service workers have no inspection link.

For a Chrome Web Store extension, open **Details → Check for updates** or turn on **Automatic updates** for that extension in this Profile. Use **Review update** if a new version requests more access. Turn on **Developer mode** to load an unpacked folder, pack an extension or check all enabled extensions at once. Extensions that require `history`, `sessions`, `topSites` or `contentSettings` at install time also need your approval under **Details**. If an extension asks for optional access while you use it, check the Profile and the list before choosing **Allow**. You can share just the ten most visited pages in this Profile and revoke that access in **Details**. See [extension access and compatibility](docs/privacy.md#extensions) before loading code or sharing a package.

In Little Arc, right-click a link and choose **Open Link in New Tab** to keep reading while the link opens in the matching Space. If no regular window is open, Arc Rebuilt opens one.

Hover over a link and hold a modifier to see where it will open. ⌘-click opens it in the background, ⇧⌘-click switches to it, and ⌥-click adds a split. When you queue video links with ⌘-click, HTML autoplay waits until you visit each tab. After playback starts, you can switch back and keep listening. ⌘F searches the current pane. In the Find field, use ↓ and ↑ to move between matches without moving the caret. ⌘G repeats the search and ⇧⌘G goes back. On macOS, ⌘J scrolls to the current text selection.

Choose **Window → Stay On Top** to float just that window. **View → Appearance** changes the browser and sites that follow the system color scheme in every window. You can keep websites dark in a pastel Space. Choose **Dark**, then pick a swatch in **Edit Theme Color…**. The sun and moon buttons change the same app-wide setting as the View menu.

Fresh installations ask before quitting after setup. Cancel with Escape or choose **Quit, and don’t ask again** to skip this warning next time. You can turn it back on in **Settings → General → Warn before quitting**. Download and unsaved-page checks work independently of this choice.

Use ⌘N for another window with its own selected tab, sidebar width, toolbar and open folders. Quit with both windows open to bring them back together next time. Change this under **Settings → Advanced → When opening Arc, restore windows from previous session**.

Press ⌃⌘N or choose **File → Blank Window** for a fresh sidebar in the current Profile. Its tabs stay separate while sites keep the same sign-in. Opening another Blank Window from there keeps that Profile, even if you’ve changed Spaces in the main window.

When switching from Arc, select **Blank Windows** to recover open temporary windows from the current sidebar. Leave **Reopen active tabs** unchecked to keep their sites closed until you select a tab.

Drag a Today tab outside the window to move it into a Blank Window. In another window’s sidebar, drop on an insertion line, a folder or a Favorite slot to choose its exact position. A pin makes a separate copy in a Blank Window. Use **Move to…** beside **This Window** to return the tabs to a Space. A transfer within a Profile keeps running pages, including background tabs and splits.

Drag selected text, a link, or up to 32 files into the sidebar. A text selection starts a search with the destination Profile’s engine. Dropping onto a closed folder keeps it closed. You can also drag a web address from the sidebar or the single-page toolbar into another app. Finder web shortcuts open as links and follow Air Traffic Control.

In Split View, drag a pane by its toolbar to move it. Drag the divider to resize or double-click to balance. With the divider focused, use the arrow keys to adjust by 8 points, hold Shift for 40 points or press Return to balance. Undo restores the previous layout. Search for a pane by its individual name in the Command Bar. Separating a split brings back the individual tab names and icons, even if you gave the split a name of its own.

Use **Mute All Tabs** or **Unmute All Tabs** from ⌘T to control loaded tabs in the current Profile across windows. Incognito stays separate. Each pane can also be muted from its sidebar speaker. **Reset All Tabs in This Space** returns pins and Favorites to their saved addresses, including those in folders.

Choose one of nine Dock icons in **Settings → Icon**. Canary and Early Birds change the artwork only. They leave the update channel and privacy settings alone. The packaged app includes a Dock tile plug-in so macOS can show your choice while the browser is closed. Finder keeps the signed app’s original icon.

Right-click Arc Rebuilt in the Mac Dock for **New Window**, **New Incognito Window**, **Show Little Arc Windows** and **Close Little Arc Windows**. If a page asks to stay, choosing **Cancel** keeps the group open.

Press ⌥⌘N for Little Arc. Start typing in the card at the top right of the screen. Choose a result to open the page in that window. Escape, ⌘W or switching windows dismisses the card. Once you open a page, switching windows leaves it open.

A fresh Mac install also listens for this shortcut in other apps when the key is free. Change it in **Settings → Shortcuts → New Little Arc Window**. Turn off system-wide use under **Settings → Links**. Follow a link to reveal the Back arrow. At the first page, ⌘[ leaves Little Arc open and a two-finger swipe back closes it.

If macOS sends a page from another device through Handoff, Arc Rebuilt opens it using your external link rules. Handoff availability depends on your Mac, your devices and the app’s signing status. [What the browser receives](docs/privacy.md#web-handoff)

Under **Settings → Links → Air Traffic Control…**, send matching addresses to a named Space. If two Spaces have the same name, look for the Profile beside each one. An imported rule’s extra Profile choices remain available until you close the editor.

The first matching rule wins. A new address typed into ⌘T and the Restore arrow in Archived Tabs follow matching Space and Little Arc rules. Accepting an inline completion for a full address also follows the rule. A completion with a hidden query or fragment stays in its original Profile. An address opened from Peek with ⌘O can follow a Space rule. When a ⌘-click or middle-click opens a link in another Space, click **New Tab Created** in the top right to go there. A link you follow directly can open in another Profile. A redirect can move the new tab between Spaces in the same Profile until you select it. The default destination is for links from other apps. Rules imported from Arc can also name a Profile directly. Those rules open in that Profile’s most recent Space when available, or its first Space. A Little Arc rule with a Profile keeps the main window where it is.

Click an archived title to preview the page without removing it. Close the preview to keep the Library search in place, or press ⌘O to open the live page in the Space you were reading. The Restore arrow returns the tab to its original Space unless a rule matches. A split stays together when the destination would be Little Arc. Moving across Profiles opens only the web addresses after confirmation. ⇧⌘T in a regular window skips Little Arc entries.

Option–Command-click a sidebar tab, Favorite or split pane to open its address in Little Arc while keeping your place. Incognito asks before opening the address in a regular window. Its **Open in** button follows the last browser window you used. Press ⌘O to continue there or ⇧⌘O to search Spaces and pick one with Return. A move within the same Profile keeps the running page, including unsent forms. Another Profile opens the address in its own session. With more than one Profile, click the name in Little Arc’s address field to switch. The app remembers this choice for future links to that site on this computer.

Open **Settings → Account** to customize your local membership card, then save it as a PNG, copy it or share it on a Mac. The tab takes your first name after you edit it. **Edit Name…** also lets you choose a design or enter the original date you joined Arc. If Switch offers a sign-up date, compare it with your card before selecting it. Clear the date field to use the date this library was created. **Gift Arc to a Friend** shares a link to this project.

Already saved a PNG of your Arc card? Choose **Edit Name… → Import PNG…**, review the preview and click **Save**. This keeps the original artwork, name and date as a fixed image. Choose **Use Editable Card → Save** to remove the image and return to your local design.

A Gmail, WhatsApp Web or X Favorite gets a small dot when its page title reports unread items. Right-click it and toggle **Show Unread Badge** to change that setting for the site in this Profile. The dot works with Previews off and sends no extra requests.

Under **Settings → General → Previews Settings**, choose which mail and calendar sites can show details in your sidebar. On a supported site, open **Site Control Center → Previews** to change the same setting. The switch for recent pages applies to all supported project sites. Pin a signed-in inbox or calendar, switch tabs and hover the pin. Right-click a Calendar Favorite to adjust the countdown and Join button. ⌃⌘J opens an active video call or the next one today. [Previews](docs/privacy.md) depend on the service's current page layout and show only events and meeting links the open page exposes. Gmail can also use its unread feed.

In **Library → Boosts**, click a saved design to edit it over a live Peek. Click Done to close the editor or close Peek to return to the same search results. The site opens in a fresh page in your current Profile. Your existing tabs stay in place.

On a Mac, the Boost editor can extend past the edge of the browser. Drag the background to move it. **Code** expands the panel to the left when there’s room. Reopening the editor brings it back to the right edge. On a small display the controls stay inside the browser.

In **Code → CSS**, start a rule and type a few letters of a property. Use ↑ and ↓ to select a suggestion and Tab to insert it. Click a color swatch to adjust the value on the live page. Escape closes the picker. CSS and JS keep separate drafts and undo histories while the editor is open. The editor runs locally. In **JS**, ⌘S opens a confirmation before saving changed code for the site.

In **New Boost**, move the large handle to tint light colors. Drag the small one to change the hue of the shadows. Use **Advanced color controls** to adjust contrast, brightness and how much of the original saturation to keep. **Reset to original colors** keeps your other edits. Click **Size** to cycle site zoom through 110%, 125%, 150%, 90% and back to the site’s own setting. Your usual zoom shortcut can take over at any point. Click **Case** to cycle uppercase, lowercase, capitalized and original text. Opening an inactive design previews how it looks. It stays off until you enable it.

Choose **Zap** and click part of the page. Move across **Zap all related elements** to preview larger groups, or use the arrow keys. Click to hide the highlighted items. Restore them with the buttons on the shelf, then choose **Done**.

Choose **Change Icon…** on a tab or **Change Space Icon…** on a Space. Type a name or paste an emoji. For a skin tone, hold the emoji and slide to a choice, or right-click it. You can also press Option–Down Arrow on a search result, use the arrow keys and press Return.

Right-click a Space name, its bottom icon, or the empty sidebar for Space actions. **Export into Folder** moves pinned and Today tabs into another Space and removes the original Space. Favorites stay with the original Profile. **Live Folders → GitHub** can follow public pull requests you opened, personal review requests or team requests. When you submit a new pull request on GitHub, choose **Set Up** in the suggestion to start a folder. A connected folder can use your existing Today tab when its public search finds that pull request under your username. Turn off suggestions in **More Settings → System**.

When switching from Arc, you can import saved review cards for matching pins and read them offline. Review the filters and enter your GitHub username before you reconnect a folder. Right-click the Live Folder and open **Pull Requests** to refresh, switch filters or choose **Repositories** to hide or restore projects. A warning on the folder retries a failed update. New requests arrive unread. To keep one out of the list, remove the pin. Use **Pull Requests → Show Hidden Pull Requests** to restore hidden entries. Right-click a pull request and choose **Copy PR #…** to copy just its number. This works for saved cards while offline. Hover over a pull request to inspect its reviews and checks. A count such as **6/8** means six of eight checks have passed. The card omits the count when GitHub only returns part of the list. Select a reviewer to see their review on GitHub, or a failed check to open the run. See [what it sends](docs/privacy.md#github-live-folders).

Press ⇧⌘S for **Save Page As**. Choose **Webpage, Complete** to keep the HTML and a folder of resources, **Webpage, Single File** to carry an offline copy in one file, or **Webpage, HTML Only** for just the markup. Keep Complete saves and their resource folders together. Reopen a Single File save with **Open File** for an offline view with scripts and external requests disabled. [How saving works](docs/privacy.md#local-documents)

To open a local document, press ⌘T, type **Open File** and choose a file. You can also drop files onto the sidebar or use **Open With** in Finder. Typing a path or file URL starts the file picker at that location. Try a PDF, image, text file, supported audio or video, a web archive (.mhtml or .mht), or self-contained HTML or XHTML. [Local documents](docs/privacy.md#local-documents) open in their own sessions. Click the site controls for zoom and **Show in Finder**.

Press **⇧⌘L** to open the Library. Each regular window remembers its section. New windows and the next launch start on the most recent section you opened on this Mac. Blank and Incognito windows start on Media and keep their selection separate.

Open **Library → Media** and choose **Show Media** to include local pictures and videos. Close the introduction with × to leave folders off for this launch. **Learn more** brings it back. Right-click Media to choose sources. Click a tile to preview it, use ← or → to move between items, and press Space or Escape to go back. Drag an item onto a webpage or into another app. With **Screenshots** selected on macOS, the Library button also lists screen captures from the last 24 hours alongside downloads. [How Media uses local files](docs/privacy.md#media-in-the-library)

To keep part of a website, take a Capture with ⇧⌘2. The same shortcut works inside Little Arc. To capture an image, right-click it and choose **Capture Image…**. Drag a rectangle or click an element. Choose **Edit** to add text, arrows, shapes or images. To add a caption, click or drag out a text box. Shift–Return starts a new line. Use **Aa** to cycle through typefaces. Right-click an annotation to change its layer order, copy it or duplicate it. You can resize the window as you type without losing your caption or changing the saved resolution. Click outside the editor to keep the changes. Press ⌘C to copy or ⌘S to save. The menu stays open so you can keep the same image in **Library**, type in **Send To** to find an Easel, or choose **Retake**. Click the dimmed page to finish.

To save future captures automatically, turn on **Save Captures to Library** in **More Settings → Downloads → More Downloads settings**. Clear the checkmark in a capture’s menu to skip just that image. Finishing with a click on the dimmed page, a second press of Escape or a selection of an Easel saves the final image. Retake discards the selection. Incognito and Portrait Mode are excluded.

Select **New Easel** or an existing board to keep a Capture with its source. Right-click the saved picture and choose **Show Live Website** to [load its current contents](docs/privacy.md#live-captures). Choose **Show Screenshot** to return to the original.

Open a new **Easel** with ⌃⇧E. Name it, pick a drawing tool or paste an image or web address. Double-click empty paper and type to add text. Press Escape to dismiss an untouched example. Pinch in to zoom toward the pointer and out to keep the middle of the view steady.

With the canvas focused, V selects the pointer, I inserts an image, T adds text, O draws an ellipse, R draws a rectangle, A draws an arrow and P draws freehand. Right-click **Image** to see recent captures and more tools. Drag a tab into the middle of the canvas to add a [link preview](docs/privacy.md#easels). Drag a handle to resize, hold ⌘ while moving to skip alignment guides or hold Space to pan. Press Home or ⌘↑ to return to the top left at the current zoom. End or ⌘↓ takes you to the bottom. Move the pointer to the left edge and drag the small handle up or down to change the space above all the outlined items. Escape cancels the drag. Right-click the canvas to switch between Vibrant and Chill. Choose **Share Easel** for an image or a web page.

The packaged Mac app has an [AppleScript dictionary](docs/applescript.md) for windows, Spaces and tabs. JavaScript from Apple Events starts disabled.

Use **Help → Essential Keyboard Shortcuts** to keep a small guide above your browser. It shows five commands with your current keys. Choose **View All** for the full list.

In **Settings → Shortcuts**, search for a command by name or keys, such as `command e`. Click the white keycap to record a shortcut. Escape cancels and Delete clears it. Selecting **Go to Sidebar Item 9** lets you switch between the last and ninth items and choose whether to include Favorites. Select **Capture…** to change the modifier-drag shortcut. The **…** menu also opens Extension Shortcuts.

On Linux most Command shortcuts use Control. Alt plus a number switches Spaces. Ctrl+Shift+1 through 4 choose split panes, and Ctrl+Alt+Shift+2 starts Capture. In **Settings → Shortcuts**, **Use Both** gives the site first use of a shortcut. This is the default for Show/Hide Sidebar and Add Split View. If the site handles the shortcut, press it again while the prompt is visible to use the browser action, or click **Edit the shortcut** to change its priority. **Prefer Websites** skips that prompt and is the default for Preferences. **Prefer Arc** runs the browser action first. Under **Advanced**, turn on **Allow window dragging from the top of webpages** to move the browser from the page itself. Text fields, links with hand cursors and the scrollbar remain available. On a Mac with a supported trackpad, the **Haptic feedback when reordering tabs** switch controls the ticks at drop positions and sidebar snap points.

| Find an open tab                                                                     | Search inside a folder                                                                            |
| ------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------- |
| ![The Command Bar with suggestions from Fieldwork](docs/screenshots/command-bar.png) | ![Folder preview with a search field and three pinned pages](docs/screenshots/folder-preview.png) |

| Peek at a link                                                                    | Switch between tabs                                                        |
| --------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| ![A garden photo essay in Peek over the original page](docs/screenshots/peek.png) | ![Five recent tabs in the Tab Switcher](docs/screenshots/tab-switcher.png) |

| Edit a Space                                                                              | Change a website with a Boost                                            |
| ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| ![The Space theme picker showing both colors from the import](docs/screenshots/theme.png) | ![The Boost editor changing the page colors](docs/screenshots/boost.png) |

The [Mac browser tests](https://github.com/AndyTechCoder/arc/actions/runs/52561405462) captured these views after switching from a [sample Arc workspace](tests/e2e/journey.spec.ts). The journal pages run offline with [photos from Pexels](scripts/notices.mjs#L58). See also the [first launch](docs/screenshots/first-launch.png) of [0.74 on an Intel Mac](https://github.com/AndyTechCoder/arc/actions/runs/52536507989) after installation and disk ejection.

On a managed Mac, an administrator can turn off Max with the [Arc Max policy](docs/privacy.md#managed-macs). In that case the switches stay off and your saved choices are preserved.

Open **Settings → Max** to enable the six features individually or together. Everything starts off. The independent “Automatically enable future Arc Max features” switch applies only to new features after an update. [Review what the browser sends](docs/privacy.md#instant-links) before enabling them.

With **Settings → Max → Instant Links** enabled, type a search in ⌘T and press ⇧Return to open a result directly. Try `compare Paris and Rome in split view` or `make a folder of 3 museums in Milan`. While the flower spins you can close the pending row to cancel. Queries can go to Bing if Google returns no readable results. See [search privacy](docs/privacy.md#instant-links).

Turn on **Settings → Max → 5-Second Previews** to preview story links on Hacker News, results on Google and links in posts on X. Elsewhere hold Shift before moving onto a link. Pause about a second to open the card. The browser contacts the linked site and looks for a public page without using your cookies. Use the share button to copy a summary or its image. See [preview privacy and limitations](docs/privacy.md#link-previews).

Under **Settings → Max**, enable **Tidy Tabs** to group your Today tabs. With six or more tabs, hover over the line above New Tab and click **Tidy**. Click a heading to fold or reopen the group in this window. Hover over a group heading to create a pinned folder or close the group. Right-click the heading and choose **Remove header** to keep the tabs without the group.

Enable **Tidy Tab Titles** to shorten the names of new pins. The Mac version can use Apple Intelligence on supported systems. The fallback uses local naming rules. Double-click a pinned name to edit it. The [site-specific formatting](docs/reference.md#page-names-in-the-sidebar) of ordinary page titles works with this setting off.

When a site starts several downloads from one action, the first file can proceed. Choose **Allow**, **Allow Once** from Permission options, or **Not Now** for the others. Manage site exceptions at `arc://settings/content/automaticDownloads`.

Click the progress ring at the bottom of the sidebar to open **Library → Downloads**. Hover over a running transfer for its speed. Use **More** to pause, resume or cancel it.

Direct downloads go to **Library**. When the initial response is a file, the temporary tab closes and the transfer continues. Hover over **Library** for recent downloads. To include items from other apps, right-click **Library** and enable **Show Recent Items from Downloads on Hover** for the current Profile. The [folder option](docs/privacy.md#other-items-in-downloads) leaves the Downloads history unchanged.

Click a finished image in **Library → Downloads** to preview it. Use ← and → to move through images in the filtered list, Escape to return, or **Open in Preview** on Mac. This works even when Media folders are off.

In Little Arc, a download appears at the lower left of the page. Hover over the file or move focus to it to reveal **Cancel Download**. Click its name to open **Library → Downloads** in the main window. Other Little Arc windows stay clear.

Click a document or media transfer in the tray or **Library → Downloads** to set **Open when done** for that file. Click again to turn it off. Right-click a completed file to copy it for Finder, hide the entry or move the file to Trash. [Download actions](docs/privacy.md#download-actions) explains which transfers can open automatically and how the browser checks a file before moving it.

With **Tidy Downloads** enabled, Arc Rebuilt can give automatically saved documents, media and ZIP files clearer names. Click the undo arrow above the Library icon to restore the original name. In Little Arc the arrow appears above the file at the bottom left. The feature ignores Save As and Incognito downloads. See [how it handles files](docs/privacy.md#tidy-features).

Enable **Settings → Max → ChatGPT in the Command Bar** for ⌥⌘G, or type `gpt` followed by Tab in the Command Bar. Return opens the prompt on ChatGPT’s website. The prompt appears in the address and in local history. See [what is sent](docs/privacy.md#what-happens-when-you-type).

A network error keeps its place in Back and Forward. After **No internet**, the active tab tries once when the connection returns if the page used an ordinary GET request. Background tabs wait for you to select them. Select **Details** for connection help. On a certificate warning, **Advanced** can show the issuer, subject and dates. A failed connection can’t be approved there. If reloading a page would send a form again, the browser asks first. Press Return or Escape to cancel. Choose **Continue** only if you intend to repeat the action.

If the active page stops responding, **Wait** gives it time to recover. Return and Escape both wait. **Exit Page** can discard unsaved work. It’s available only when the page has its own renderer. If a tab crashes, click the inline **reload** link to resume browsing with its Back history intact.

To investigate a slow page, open **Help → Troubleshooting → Open Task Manager**. Search by tab name, Profile or process ID. Double-click a tab to return to it. Right-click the table to change columns. **End Task** stops the selected page processes and can discard unsaved work. The tabs stay in the sidebar. Select a stopped tab and click **Reload** to use it again. See [which tasks can be stopped](docs/reference.md#task-manager) and [how usage is measured](docs/privacy.md#task-manager).

Type **Manage Search Settings** or **Manage Passwords** in the Command Bar. Both open in the current Profile. Under **More Settings → You and Google**, select the name to edit it, pick a theme color or avatar, or jump to another Space that shares the Profile. The color changes the default Profile portrait. Each Space keeps its own theme. Under **Autofill and passwords**, choose which right-click actions to offer for addresses, payment methods and logins. Opening a page leaves the [protected manager](docs/privacy.md#saved-passwords-and-cards) closed until you choose its button.

Under **You and Google → Google services**, **Improve search suggestions** controls the same preference as **Search engine → Include search engine suggestions**. Enabling it sends search text to this Profile’s search engine when you type in the Command Bar. It works with Google, Bing and DuckDuckGo and stays off in Incognito. Arc Rebuilt doesn’t sign you in to Chrome or turn on Google Sync.

To limit cookies shared across websites, visit `arc://settings/cookies`, choose **Block third-party cookies**, then click **Relaunch**. This control affects all Profiles on this computer.

Under **Site requests**, enable **Send an opt-out request to sites regarding use of your data** to send Global Privacy Control. **Do Not Track** is a separate choice. Each Profile has its own switches. [How sites receive these requests](docs/privacy.md#global-privacy-control)

Open **Settings → Advanced → More Settings…** or type `arc://settings` in the Command Bar. Search for DNS, downloads, memory, site search or permissions. Under **Search engine → Manage search engines and site search** choose **Tab** or **Space or Tab** for site shortcuts. Try typing `youtube.com` in the Command Bar, then press the shortcut and type a query. To use a custom site for ordinary searches, choose **⋮ → Make default** next to its address. **Deactivate** keeps a shortcut in **Inactive shortcuts** until you activate it again. The default engine belongs to the Profile. **Site settings** applies to the current Profile. You can block requests for a permission by default and make exceptions for specific sites. **Use secure DNS** applies to all windows and starts with the system provider.

Choose **Site settings → View permissions and data stored across sites** or enter `arc://settings/content/all`. Sort by visits, storage or name. Expand a domain to see individual origins, including separate ports. Opening a site and going back keeps your filter and place in the list. [What the storage numbers include](docs/privacy.md#stored-site-data) explains the limits and which settings each delete action affects.

Open `arc://about` for the directory of internal pages. Choose `arc://version` to check the running build, engine versions and architecture. Its copy button copies only the version string. Find and Print work inside both pages.

In **More Settings → Privacy and security → Site settings**, open **Notifications** or **Location**. Under **How to show requests**, choose **Collapse all requests in the address bar** to get a bell or location symbol. Click it to review the request. **Expand all requests** opens the prompt directly. The recommended choice collapses requests after three dismissals for that kind of access in this Profile’s current session.

Open **More Settings → Reset settings** or `arc://settings/reset` to restore one Profile’s search, site permissions, link handlers, PDF, zoom and language defaults. Check the Profile name before confirming. You can leave extensions enabled. Deleting site data is optional and may sign you out or remove offline work. Your Spaces, pinned tabs, bookmarks, custom search shortcuts, history and saved passwords stay.

In **More Settings → System**, turn off **Use graphics acceleration when available** to try software rendering if videos or pages display incorrectly. Choose **Relaunch** or quit and reopen the browser. The setting applies to all Profiles and Incognito on this device. You can turn it back on the same way.

On **Appearance**, **Downloads** and **About Arc**, move the pointer over the section or use Tab to reveal the ••• button beside its heading. You can also search settings for “App icon”, “Save Captures” or “updates” to jump directly to those options. **On startup** is under **You and Google**. **AI innovations** shares the controls in **Settings → Max**.

In **More Settings → Appearance**, turn off **Pressing Tab on a webpage highlights links, as well as form fields** to skip ordinary links with Tab and Shift-Tab. A site can still set an explicit focus order. This works in the main document, frames the page can read and open web components. It may miss links in isolated frames, closed components or very large component trees. The Split View switch on the same page stops dragging a tab to the left, right or bottom edge from creating a split. The menu commands still work. Both choices apply to the current Profile. **Show warning before quitting** applies to the whole app.

In **More Settings → Appearance**, choose the default **Page zoom** for this Profile. Use ⌘+ and ⌘− to change a site, or ⌘0 to return to the Profile default. Under **More Appearance settings**, **Zoom levels** lists the sites you’ve changed. A pinch on the page zooms in temporarily without changing the saved percentage. Press ⌘0 to clear that magnification too. In Peek or Little Arc, the page behind it keeps its own pinch position.

In **More Settings → Languages**, choose **Add languages** and search by name, local spelling or language code. Use the three dots beside a language to move it up or down. The next request in this Profile uses the new order, even from a tab that’s already open. Sites that use JavaScript to check your system language may still show a different language.

Open **Languages → Customize spell check** or `arc://settings/editDictionary` to add or remove words. To bring over a dictionary, choose **Import Learned Words…** and [review the selection](docs/screenshots/switch-learned-words.png). The browser keeps a list for each Profile. On Mac, adding or removing words also affects the system dictionary and can change spelling in other apps.

Use **Appearance → Font size** or open `arc://settings/fonts` to choose type for new pages. **Customize fonts** previews the minimum size, regular text, fixed-width text and mathematical notation. Each Profile keeps its own choices. If you brought over fonts for particular writing systems, scroll to **Writing system** to edit or remove those choices separately. Existing tabs retain their current type until reopened.

For web PDFs, choose **More Settings → Privacy and security → Site settings → Additional content settings → PDF documents**. Each Profile can open PDFs in Arc or download them. Sites can still supply an attachment. Open a saved PDF from Finder, or view it inline. Press ⌘F to find text and ⇧⌘S to save a PDF copy, including text entered into a form. For a local document, choose a different filename to keep the original.

Under **More Settings → Performance**, choose a Memory Saver level. Moderate waits six hours, Balanced four hours and Maximum two hours. Repeatedly revisited tabs can stay live longer. Use **Custom timer** for a fixed delay. Turning Memory Saver off remembers your selection. [How Memory Saver works](docs/privacy.md#inactive-tabs)

Turn on **Inactive tabs appearance** to mark unloaded tabs with a dotted ring. To decide when to pause a busy tab, turn on **Performance issue alerts** and turn off **Pause busy background tabs**. Choose **Review** when an alert appears. Selecting a paused tab resumes it.

Reopening a saved tab or a closed pin checks for a newer copy of the page. Other saved tabs wait until you visit them. Back and Forward keep their own reading positions. A restored page can require another sign-in. Unsubmitted form contents are kept out of the saved navigation history.

In **More Settings → Performance → Always keep these sites active**, choose **Add** to keep an open site running or enter a rule manually. Use `example.com` for a domain and its subdomains, `.example.com` for one host or `https://.example.com/desk` for a path on that host. These exceptions apply to Memory Saver in the current Profile. Auto-Archive has its own timer.

Open **More Settings → Performance → Speed** to [prepare HTTPS connections](docs/privacy.md#preloading-connections) as you hover. Standard stays within a site. Extended can connect directly to other sites, which can see your IP address before you click. Both leave the page request until you open the link. Preloading starts off in each Profile.

Under **More Settings → Performance**, Energy Saver turns on at 20% battery while unplugged. You can choose to use it whenever your computer is unplugged or turn it off. [What it changes](docs/reference.md#battery-saver)

To use webmail or a calendar site, allow that provider when it asks to open those links. Type `arc://settings/handlers` to [change the default website](docs/privacy.md#protocol-handlers) for this Profile or review providers imported from Arc.

When a site asks to open mail, phone or music links, choose **Open** for this request or **Always open** to remember the receiving app. You can [change your choice](docs/privacy.md#links-to-other-apps) under the site lock.

Choose **Arc → About Arc Rebuilt** for the current build, Chromium version and license links. You can also enter `arc://credits` or `arc://acknowledgements` in the Command Bar. Use **⌘F** in either document to search its visible text.

Click a web notification to return to the live tab and split pane that sent it, even in a different Space or window. This uses the website’s notification permission and your system’s notification settings.

In **More Settings → Privacy and security → Security**, turn on **Always use secure connections** to try HTTPS first. Choose public sites or include private sites like an intranet. If a site only speaks HTTP, review the warning before deciding whether to visit. [How the warnings work](docs/privacy.md#secure-connections)

Open **Site Control Center** beside the URL. Hover over **Settings** and click **More**, or choose **… → All Site Settings…**, to manage the current site in a Peek. The permissions and data controls work separately. **Ads and trackers** and **Automatic picture-in-picture** share your Site Control Center choices. Choosing **Off for Today** pauses automatic playback in a floating window until local midnight. Changes to JavaScript, images and content filtering take effect on reload. Use **More Settings → Privacy and security → Site settings** to set defaults and exceptions for the Profile.

Under **Customized behaviors**, click a site to see its permissions. Use **⋮** to edit the site address, switch between Allow and Block, or remove an exception. For permissions like Camera and Location, click the trash button to remove a decision.

To block a permission across a site and its subdomains, choose **Add** in the blocked list and enter `[*.]example.com`. Use `https://[*.]example.com:443` to limit the rule to HTTPS on one port. An explicit choice for a single site takes precedence. Choose the default again to follow the broader rule.

When a page tries to open an unsolicited tab or window, select **Pop-ups Blocked** next to its address. Choose a destination to open just that page, or **Always Allow Pop-ups** and repeat the action on the site. Manage exceptions in `arc://settings/content/popups`. [How pop-ups work](docs/privacy.md#pop-ups)

To connect a device to a site, choose it in the [device chooser](docs/privacy.md#site-access). Review or block USB, serial, HID and Bluetooth requests under **More Settings → Privacy and security → Site settings**. **Local network** manages access to other devices. **Apps on device** handles services on the same Mac. The lock in Site Control Center includes **Reset Permissions**.

**Settings → General** has separate controls for ads, trackers and cookie banners. Use **Ad Block Settings…** to choose among four [bundled lists](assets/filters/NOTICE.txt) or download optional regional and privacy lists. To allow ads and trackers on one site, open **Site Control Center → Block Ads & Trackers**. See [filtering and downloads](docs/privacy.md) for what stays on your device.

Compatible Manifest V3 extensions can [block page requests](docs/privacy.md#extensions) using built-in lists, saved rules and temporary rules. They can also upgrade HTTP links to HTTPS and remove tracking fields from URLs. On permitted sites they can substitute public resources from their own package and add restrictions on scripts, frames and browser features. External redirects and other header changes from those lists are unsupported.

An extension can [ask to delete browsing data](docs/privacy.md#extensions) in its Profile. Check the extension, time range, sites and data listed in the confirmation. **Cancel** is the default. Deleting download history keeps your files on disk.

An extension can ask for **site restrictions** when you use a feature. Approving this request lets it read site settings and block features in the current Profile. To remove its rules, open **Manage Extensions → Details** and turn off **Allow site restrictions**. Your own site choices stay in place.

An extension with the `tts` permission can read aloud using [local system voices](docs/privacy.md#extensions). If it requests this permission later, review the extension name and Profile. Removing **tts** under **Details → Optional permissions** stops the reader and clears its queue. A reader can keep speaking after you close its popup. Use its controls to pause or stop. Disabling the extension also stops its speech.

Some extensions show how many requests they changed or blocked on the current page. Open **Site Control Center** to see the count on the extension icon. Pin the extension to keep the count beside the address.

During **Switch from Arc**, extensions with limited site access stay off. [Review the change in access](docs/switch-from-arc.md#finish-setting-up) before enabling them. To bring over filter lists, choose **Review ad blocker lists after switching**. Compare active lists in the report. Confirm the publishers of any missing downloads before applying the selection. To pause built-in blocking on individual sites in the new Profiles, select those sites separately under **Ad blocker exceptions**.

When ad blockers overlap, click **Speed up Arc** above the Space icons. Choose the built-in blocker or an extension for this Profile. To review multiple Profiles together, use **Settings → General → Speed up Arc**. Go back to change a selection before you confirm.

Choose **Edit Theme Color…** from the Space menu. In **Library → Spaces**, click the paintbrush on a Space card to edit its colors alongside the card. The palette can extend outside the browser window. Click the stars, sun or moon to set Auto, Light or Dark for all windows. If a button covers a color dot, drag from the dot to adjust the color. Drag the wave to adjust intensity. Click the center of the dial to cycle through Grain, Sand, Denim and Tweed. Drag the rim or scroll over it to change the amount. Use ⌘Z or ⇧⌘Z to undo or redo edits while the picker is open. Dismissing it saves the result.

To let sites adapt to your Space, enable **Settings → Advanced → Allow websites to get your theme data**. Sites can use properties such as `var(--arc-palette-background)` and `var(--arc-palette-title)`. See [site access](docs/privacy.md#site-access) for the privacy implications.

On a foreign-language page, choose **Translation Available** under the URL, then **Translate**. Use **Options** to change languages or stop seeing prompts for the site. **Use Original** restores the page. The browser downloads language packs from Mozilla on demand and translates locally. If the article loads after the page opens, the offer can appear once the text arrives. This includes articles inside open web components. [How translation handles your data](docs/privacy.md#page-translation).

To translate a passage, select text on a web page and right-click **Translate Selection to…**. Switch between the language tabs, copy the result or choose **Translate Full Page**. Under **Translate Options**, correct the source language or choose another target. The choices apply to this passage.

On Mac, select some text on a page or in a text field. Right-click and choose **Speech → Start Speaking**. To stop, use **Edit → Speech → Stop Speaking**. On macOS 15.2 and later, **Writing Tools…** can also appear when the Mac and the focused view support it.

Open **More Settings → Accessibility** to turn on **Navigate pages with a text cursor**. On a webpage, F7 (fn-F7 on some keyboards) also switches this on or off. Move the cursor with the arrow keys and hold Shift to select text. An assigned F7 shortcut takes priority. To make focus easier to follow, turn on **Show a quick highlight on the focused object**. Try Tab and Shift-Tab on a form. On a Mac, **Caption preferences** and **Swipe between pages** take you to System Settings.

**Copy Image** copies silently. For a common PNG or JPEG in the main page, the browser can copy the original pixels even if the image is shown smaller or clipped. Use **Capture Image…** for its appearance on the page. Turn off **Copied to clipboard confirmations** in Accessibility to silence page menu confirmations for links and video frames across all Profiles.

In **More Settings → Languages**, choose the destination and add languages to **Automatically translate these languages** or **Never offer to translate these languages**. Each Profile has its own choices. New pages translate when you bring them forward. Choose **Use Original** to keep that document in its original language until the next load. Imported automatic pairs start off. Click **Enable** beside each pair you want to use.

Use ⌃D or the Developer Mode switch in Site Settings. The choice follows that exact hostname through HTTP and HTTPS and across ports within the current Profile. Localhost, its subdomains and 127.0.0.1 start in Developer Mode. Site permissions stay separate for each origin.

In Developer Mode, click anywhere in the URL to edit at that character, or press ⌘L to select the whole address. Start typing for suggestions. Click back into the page to keep an unfinished edit. Press Return in the address to go there or Escape to discard it. Switching tabs clears the draft.

The puzzle piece in the Developer Mode toolbar opens **Extensions** for that pane. Click an extension to run it, or use its pin to keep it on the toolbar. Use ↑ and ↓ to choose an action, → to reach its pin, and ← to return. **Add Extension…** opens the Chrome Web Store. **Manage Extensions…** opens the current Profile’s extension list.

⌘-click **Reload** to duplicate a tab in the background. Add Shift to open the copy immediately. The original keeps its scroll position and any unsent edits.

Click the chevron beside Reload and choose **Refresh (Ignore Cache)**. The double arrow indicates that subsequent reloads will skip the cache for this host in the current Profile. Choose **Reload** in the same menu to switch back.

In Developer Mode, JSON responses open as a collapsible tree. **Raw** shows the original text. ⌘-click a disclosure triangle to expand or collapse siblings. Use **More Settings → System → JSON Formatter in Developer Mode** to choose a theme or turn it off for this Profile. While the viewer is active, the DevTools console has a `json` value for the response.

Enter a supported app link in ⌘T or ⌘L. A regular Profile uses its chosen web handler first. Desktop apps require confirmation each time. For example, enter `todoist://` to open Todoist. [Read what happens to private app links](docs/privacy.md#links-to-other-apps).

Press ⌥⌘U or choose **View Page Source** from the page menu to see the HTML in a new Today tab. You can also enter `view-source:https://example.org/` directly. Closing the source tab returns you to the original page with your edits intact.

Open **Developer Tools** with ⌥⌘I. Choose a dock side in the tools’ own menu or move them into a floating window. The Console, Network and Inspect buttons also appear on the Developer Mode toolbar.

## Move a workspace

For the [guided switch](docs/switch-from-arc.md), select your **Arc** application support folder once. Preview your Profiles with their Spaces and choose categories, window layout and archive destinations. If the current sidebar is damaged, review a dated backup before switching. Select individual [Spaces with an unknown Profile](docs/switch-from-arc.md#recover-a-space-with-an-unknown-profile) to recover their web links, folders, split layout and appearance in separate fresh Profiles. The regular sidebar preview skips Incognito and other window-specific containers. **Back and Forward** appears under **Browsing history** for tabs with matching visits. Expand **Review pages visited from pins** to resume a page while keeping the pin’s original address for Reset. **Recent tab switches** can restore the order and recent use of tabs matched by Profile in the current sidebar. Choose **Command Bar actions** to carry over which commands you use most in each Profile. Finish with separate reviews for passwords, addresses, extensions, GitHub Live Folders and Easels. Before quitting Arc Rebuilt, choose **Import Addresses… → Use Switch Copy** to review this Profile’s local addresses without locating its file again. You’ll still unlock the Profile and confirm the count. To sign in again, choose **Sign in to websites**. Review HTTPS homepages from your pins and optionally from Today or the Profile’s bookmarks, then open the ones you choose in a Space in the selected Profile. To link imported download history to existing files, choose **Reconnect Downloads…** on the receipt and review matches in a folder you select. To return to a checklist, choose **Switch from Arc… → View last switch**. The individual import tools below are useful for partial exports.

To reconnect old downloads, select a Profile on the Switch receipt. If you organize files by project or year, check **Include subfolders** before choosing **Reconnect Downloads…**. You can search the results by folder name. Check the names and select only the files you want to use in Library. The originals stay in place.

**Arc → Export Data…** or **Settings → Advanced → Export Data** saves `Arc Data Export.md` with the links in every Space. To save sidebar links as bookmarks, use **More Settings → You and Google → Export bookmarks as HTML**.

Under **More Settings → You and Google → Import bookmarks and settings** (`arc://settings/importData`), choose **Arc** to review a switch, **Sidebar or history file** to preview a separate import, or **Bookmarks HTML File** to add bookmarks to this Profile. The file picker accepts HTML and Chromium bookmark JSON. Check the count before clicking **Done**. **Undo** is available briefly until another edit.

For the Profile's separate bookmark collection, open `arc://bookmarks` or **More Settings → You and Google → Bookmark manager**. Use **More actions → Import bookmarks** to read an HTML or Chromium JSON file here. **Export bookmarks** saves that collection as HTML. To move several items, select them with Shift or ⌘ and drag to a folder, or use ⌘X and ⌘V. A double-click opens a folder or a bookmarked website. Search includes nested folders and addresses. Use **Show in folder** on a result to see its neighbors.

**Switch from Arc** preserves the collection per Profile and offers a separate pinned copy. Press ⌘T and type a few letters of a bookmark’s name or address to open it. Unvisited bookmarks are searchable even if you skipped the pinned copy. Editing or deleting a bookmark leaves pins unchanged. New bookmark access for extensions is off until you enable it in **Manage Extensions → Details**.

Search the Command Bar for **Import**. Select a copy of Arc's `StorableSidebar.json`, an Arc Markdown export, a bookmarks HTML file, or a Chromium bookmarks JSON file. Inspect the preview before importing. The importer adds entries without writing to the original file. A saved sidebar can restore Profile groupings, shared Favorites, nested folders, links to the originating tab, split proportions and focus, mute settings, and supported Space colors. A Markdown export contains less information about how tabs were arranged.

To bring over [archived tabs](docs/privacy.md#archived-tabs-import), choose `StorableArchiveItems.json` from the same folder in a regular window. If you already imported your sidebar, matching Spaces are selected for you. Review the destinations and choose **Import**. Find those tabs under **Library → Archived Tabs** in the destination Profile. Importing keeps the pages closed. If the archive lists folders, you can search by folder name and restore its remaining tabs together. Restoring a folder keeps the pins asleep until you open them.

To bring over Air Traffic Control routes, import `StorableSidebar.json` first. In **Import → Choose File…** select `StorableLinkRouting.json` from the same folder. Review the destination of each rule and the default. Choose **Skip** for any you want to leave out. Rules that name a Profile directly start at **Skip** for a standalone file. **Switch from Arc…** can match them to the Profiles you select. Imported rules go above existing ones. [How Spaces and Profiles are matched](docs/privacy.md#air-traffic-control-import)

To bring over Arc’s saved behavior, use **Import → Choose File…** in a regular window. On Mac, press ⇧⌘G and enter `~/Library/Preferences/company.thebrowser.Browser.plist`. You can also choose a copy on another computer. Review the Peek, Little Arc and Max switches, then confirm the changes you want. [What transfers](docs/privacy.md#settings-import)

To bring over browsing history, quit the source browser and choose **Import → Import Browsing History…**. On Mac, use ⇧⌘G in the file picker to open `~/Library/Application Support/Arc/User Data/`. Select the file named `History` inside `Default` or another Profile folder. Check the count and date range, choose the destination Profile and confirm. Repeat for each Profile. Existing visits stay in place. After import, use **Choose Favorites and Pinned Tabs…** to review frequently visited sites and add the ones you want. The guided Arc switch keeps your original sidebar. [Import details and limits](docs/privacy.md#history-import).

You can also bring over [Command Bar choices](docs/privacy.md#command-bar-choices). In a regular window choose **Import → Choose File…** and select `~/Library/Application Support/Arc/StorableCommandBarAdditionalRanking.json`. The file picker brings over web choices. Use **Switch from Arc…** to include action history or recent tab switches. Review the destination Profile for each row. If you usually choose a particular address after typing a few letters, it can move up when those letters match a tab, address or history suggestion here. Import history separately if you want those visits too.

**Help → Restore Data** previews the Spaces and counts in a saved sidebar. Choose **Save Backup** for a checkpoint you control. **Restore…** replaces tabs, Favorites and Spaces in every regular window. Save any page edits first. To undo the replacement, open Restore Data again and choose **Before Restore**. To add just one Space, choose **Import from File…** and select a dated JSON copy or `Sidebar.json` from another Arc Rebuilt workspace. Only web links and their arrangement import this way. [Backup contents and retention](docs/privacy.md#sidebar-backups)

**Add Notes…** during the guided switch lets you include Notes ZIPs and individual HTML, Markdown or text files together. **Show Notes from** lets you assign each export separately. Check where each title will go. Reconnect original links or save copies in the appropriate Profiles. You can include Easels in the same switch.

Select **Add Easels…** during the guided switch or **Help → Import Easels…** later for an [Arc Easels export](https://resources.arc.net/hc/en-us/articles/25583851606039-How-Do-I-Export-My-Data-from-Arc). Choose a ZIP or an unzipped export folder on a Mac. For individual Easels you can select several board folders, HTML files or JSON files together. Keep each board’s `images` folder beside its `easel.json` or `index.html`. Select individual PNG or JPEG exports to keep each as a single movable picture. For editable objects, use the ZIP or web page. If a board’s JSON is missing or damaged, the importer looks for the copy inside Arc’s exported web page. It adds editable copies to **Library → Easels**. Imported rich text keeps headings, lists, links and inline styles. Double-click a word to edit it. Select text and use ⌘B, ⌘I or ⌘U for bold, italics or underline. Use **Browse in Easel** or the play button to open an imported browser or supported YouTube or Vimeo player. The arrow opens the original link in a regular tab. Escape closes an inline page. **Export All Easels** saves a ZIP with a sortable gallery, offline web pages, editable JSON and pictures. Unzip it and open `index.html`. To send just one board, right-click its Library tile and choose **Export as Web Page…**. That single file includes the board’s pictures and editable data. Both formats keep text selectable and wait for a click before loading a website or video. [Import limits and privacy](docs/privacy.md#easels)

Keep a separate backup of your original profile. Cookies, active sign-ins and Arc Sync stay behind. Saved HTTPS logins can be imported from an export through the separate [password review](docs/switch-from-arc.md#finish-setting-up). The browser can export links as Markdown or bookmark HTML and save documents for offline viewing. **Local Notes** in **Switch from Arc…** can restore formatted text from the original Mac document folder. Choose **Help → Export Arc Notes** to save all Notes in the current Profile as a ZIP. Formatted Notes are self-contained HTML files and text Notes are Markdown files. On a switch receipt, **Import Notes…** lets you reconnect sidebar links and choose a Profile for each Note in a ZIP or a selection of HTML, Markdown and text files. HTML Notes keep supported headings, lists, emphasis, web links and embedded PNG pictures. If you repacked your Notes with a picture folder, include it in the ZIP to recover relative PNG links. [Review Notes before importing](docs/privacy.md#notes)

While editing a Note, select a few words and paste a web address to make them a link. Use **Preview Markdown** to follow it or **Edit Note** to change the text.

Right-click a folder, split or selection to share it. **Copy Link** creates an `arc://share/` link for someone to paste into Arc Rebuilt. **Save HTML…** saves the list for any browser. Review the addresses before sharing. Anyone with the file or link can read the included titles and URLs. A shared snapshot stays the same when you edit the original.

## Sync your sidebar

Sync starts off. Open **Settings → Account → Sync Sidebar → Turn On…** and choose a folder that syncs across your computers. Store the Recovery Card separately. Once the folder has finished syncing, choose it in Arc Rebuilt on the next computer. Enter your Recovery Phrase, check the counts and choose **Merge Sidebars**. This works between copies of Arc Rebuilt. Arc accounts, original Arc Recovery Cards and Arc Search on mobile use different services.

The shared sidebar includes full web addresses and titles. Closing a synced tab affects the other computers. When a change would close a loaded page, you can review the list in Account. **Help → Restore Data** keeps local **Before Sync** copies. Read about [what is encrypted and how changes merge](docs/privacy.md#sidebar-sync) before connecting a real workspace.

## Scope and privacy

This is an independent reconstruction in development. The Browser Company has no involvement in the project. There is no connection to Arc's account, Sync, Max or cloud sharing services. Site compatibility, extension APIs, platform gestures, accessibility and rendering can differ from Arc. Chromium builds used by Electron do not include all proprietary media and identity services. This project has no automatic security update channel. Use an isolated test profile while evaluating it.

- **Settings → Profiles → Passwords** and **Credit Cards** manage [encrypted local entries](docs/privacy.md#saved-passwords-and-cards) protected by a separate passphrase. Find **Addresses** in the Passwords manager menu. Right-click a compatible field in a regular HTTPS tab, review the site and confirm Fill. At checkout, right-click a shipping field. Check any other empty fields you want to share, then confirm the field count. To fill both fields on a sign-in form, right-click the password field, choose **Select password**, unlock the Profile and check **Include username** if offered. For a [browser sign-in prompt](docs/privacy.md#browser-sign-in-sheets), choose **Use Saved Password…** and check the exact site and port before signing in. There is no recovery service. Use sample data while testing this unaudited build.
- When a compatible security key offers more than one account, check the site in [Choose a passkey](docs/privacy.md#passkeys-on-a-security-key) and select the account. This build does not support security key PIN entry, Touch ID or iCloud passkeys.
- A shared tab can be active in one normal window at a time. Selecting it in another window of the same workspace moves the running document with the tab, including unsent edits and playback. If a transfer needs a reload, it may lose drafts. For troubleshooting, launch with `ARC_NATIVE_PAGES=0` to use the reload path. See [how tabs move](docs/privacy.md#moving-a-tab-between-windows).
- Sidebar state, documents and preferences live in `Sidebar.json`. History, downloads and Profile bookmarks use SQLite. These files are readable by the local account. Private windows use in-memory browser state. Files explicitly downloaded remain on disk.
- Page contents are sandboxed with context isolation. Only the trusted interface gets the browser's IPC bridge. Optional extensions and custom Boost JavaScript can change sites and read page data. Only use code you trust.
- [Online search suggestions](docs/privacy.md) are off by default. Turning them on sends search text to the configured provider. Browsing and extensions can contact external services.

## Test and package

```sh
npm run check
npm test
npm run test:e2e
# Run on a Mac to produce Apple Silicon and Intel disk images in release/
npm run package:mac
# Optional ZIP archives for the two architectures
npm run package -- --mac zip --arm64 --x64
```

To verify a large migration independently, run `npm run test:switch`. The [three test sizes](docs/reference.md#large-switch-tests) use generated files and check restart, source integrity, archive and history counts. No Arc installation is needed. A separate [large sidebar benchmark](docs/reference.md#050--large-workspaces-window-buttons-and-editable-easels) exercises selecting tabs, searching and restarting with up to 30,000 entries.

The desktop suite uses temporary profiles and a local HTTP server. With a headless Linux desktop use `xvfb-run -a -s '-screen 0 1600x1000x24' npm run test:e2e`. On a disposable `xvfb-run` display, set `ARC_TEST_VIRTUAL_SCREEN=1` to include global shortcut and French keyboard tests. These require `libxtst6` and `x11-xkb-utils`. The Linux notification tests use a private D-Bus service. On Ubuntu install `libnotify4`, `dbus-daemon`, `python3-gi` and `gir1.2-glib-2.0`. Tests capture actual application windows in `test-results/`. Generated files and reference binaries are excluded from the repository.

Run `ARC_TEST_DOWNLOAD_MODEL=1 npm run test:e2e` to test translation with French and German models from Mozilla. For offline tests, set `ARC_TEST_MODELS` to a directory containing the verified French-to-English files named by their SHA-256 digests. Add the German-to-English files to include the German article test. Without either variable the tests requiring real models are skipped.

To prepare both packs once, run `node_modules/.bin/tsx tests/stress/languageModels.ts /path/to/fixture` with a dedicated folder. The Desktop workflow verifies those files on participating runners. The first page translation test starts with an empty browser cache and serves the real files as gzip responses from the fixture. The browser checks the requests, decompresses the data and verifies each file before saving it. The test checks all three saved files. Other tests can start with the languages already downloaded.

[Implementation and reference notes](docs/reference.md) cover measurements, visual checks and areas that still need side-by-side comparison. Build-time notices for bundled dependencies are in `dist/THIRD-PARTY-NOTICES.txt`.
