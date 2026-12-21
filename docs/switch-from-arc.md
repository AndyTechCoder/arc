# Switch from Arc on a Mac

Arc Rebuilt 0.2.0 can copy your local Arc workspace into fresh, separate Profiles. Browse the preview first. You can try it alongside your existing browser, keep a backup and change your default browser later.

> **Save your exports before December 22, 2026.** [The Browser Company says it will deactivate Arc accounts on that date](https://resources.arc.net/hc/en-us/articles/25583851606039-How-Do-I-Export-My-Data-from-Arc). A local copy cannot bring back data that only lived on Arc’s servers. Export Easels while Arc can still open them.

## Before you switch

1. **Export the items that need Arc.** In Arc for Mac 1.171.0 or later, choose **Window → View Library → Easels → Export All Easels**. Keep the ZIP intact. This includes the Easels you created. Save any other work you need and have permission to keep. Copy Notes and any custom Boost CSS or scripts you want to keep. Check extensions for their own export options.
2. **Save a portable list of links.** In Arc, choose **Settings → Advanced → Export Data**. Keep `Arc Data Export.md` as a fallback. It has fewer details than the sidebar file.
3. **Choose how to handle logins.** If you use an independent password manager, continue using it. To import saved website passwords, use Arc’s Password Manager export for each Profile while you still have access. Keep the CSVs separate and local on encrypted storage. The exported files are **plain text**. Never send them to anyone or attach them to a bug report. Make sure you have your sign-in and two-factor recovery methods.
4. **Quit Arc with ⌘Q.** Wait for it to finish, then back up `~/Library/Application Support/Arc` and `~/Library/Preferences/company.thebrowser.Browser.plist` to private, encrypted storage. In Finder press ⇧⌘G to enter a folder path. If restoring from a copy, put the copied plist at the top level of the copied Arc folder. Leave the originals alone. Make a separate backup of `~/Library/Application Support/Arc Rebuilt` while it’s closed if you already use it.
5. If you have enabled Arc Rebuilt’s optional folder sync, pause it on the participating computers before importing. Confirm the result before resuming so the new sidebar doesn’t reach other devices prematurely.

## Install

Open [Desktop builds](https://github.com/AndyTechCoder/arc/actions/workflows/desktop.yml), sign in to GitHub and select a successful 0.2.0 or later run on `main`. On your Mac, check **Apple menu → About This Mac**. Download the `-mac-arm64.dmg` for an Apple chip or the `-mac-x64.dmg` for Intel. The installers are separate, with a SHA-256 checksum in the job summary. For example, from the folder containing the download, run `shasum -a 256 Arc-Rebuilt-0.2.0-mac-arm64.dmg` and compare the result for that exact file. Discard a download with a different checksum.

Open the disk image, drag **Arc Rebuilt** to **Applications**, eject the image and open the installed copy. These are development builds with a local ad hoc signature and no Developer ID notarization. If macOS blocks launch because it cannot verify the developer, review [Apple’s guidance](https://support.apple.com/en-us/102445). If you verified the build and trust its source, use **System Settings → Privacy & Security → Open Anyway** for this app. Keep macOS security protections enabled. Stop if macOS reports damage or malware.

## Copy your workspace

1. Click the arrow on first launch and choose **Switch from Arc…**. In an existing window use **Arc → Switch from Arc…** or type **Switch from Arc** in the Command Bar. Use a regular window.
2. Choose **Choose Arc Folder…**. Select the folder named **Arc** containing `StorableSidebar.json` or `User Data`. The usual location is **`~/Library/Application Support/Arc`**. Keep Arc closed. You can also choose the private backup you made. The live folder picker checks whether Arc is running. The app reads the standard Mac preference file only for the standard Arc location.
3. Check Profile names and directory names, Space order, theme swatches and visit counts. Select the Profiles you need. **Continue** takes you to the categories. For an existing workspace, global settings, shortcuts, window layout and link routing start unchecked. Assign unmatched archive groups such as Little Arc to individual Spaces or leave them out. Review any warnings.
4. Keep **Reopen active tabs** off for a quiet start. Turning it on can contact websites when a Space opens. **Restore other windows** is separate and optional. Choose **Start Switch** and keep the window open through the final save.
5. Read **What was copied** and **Things to check**. Select a destination Profile under **Finish setting up**. Complete the steps below for each Profile that needs them. To return later, use **Switch from Arc… → View last switch** and select the earlier switch if needed. Running a new switch makes **another independent copy**. It does not update the first copy.

### Finish setting up

- **Passwords.** Choose **Import Passwords… → Choose CSV…** and select that Profile’s export. Create a unique passphrase of at least 12 characters or unlock the existing vault. Keep your passphrase safe. There is no recovery service. Review the counts, then confirm **Import Passwords**. Only supported HTTPS origins, usernames, passwords and notes are eligible. Identical records are skipped. Conflicting passwords or notes for the same origin and username are left for you to resolve. Check the entries in **Settings → Profiles → Passwords**. Once verified, delete the plaintext CSV and empty it from the Trash. Copies in backups or cloud folders may remain.
- **Addresses.** Choose **Import Addresses… → Choose Web Data…**. Pick the file named `Web Data` in the matching `Arc/User Data/Default` or `Arc/User Data/Profile N` folder. This is separate from site search shortcuts, which are in a different table of the same file. Review the count before saving. To edit, open the Passwords manager and choose **Menu → Addresses**. Only supported local contact and postal fields are eligible. The same encrypted vault protects this Profile’s passwords, addresses and manually entered cards.
- **Filling a form.** Right-click a supported field in a regular HTTPS tab. Check the origin and the field shown in the protected window before confirming the selection. Only that field is filled. A password matches an exact HTTPS origin, including its port. Sites can read the value you enter. This build has not had an independent security audit.
- **Extensions.** Expand **Extensions**, check each name and choose **Review…**. This contacts the Chrome Web Store for a fresh package, checks publisher identity and asks you to review access. Original order, pins and previous disabled status are recorded where available. Review disabled items before choosing to install them. Developer extensions and unavailable or incompatible packages may require separate installation. Check your extensions’ own sign-in or restore instructions for their data.
- **Easels and Notes.** Choose **Import Easels…** and select the ZIP or an individual `easel.json`. Check the suggested Profile for each board before saving. A matching pin reconnects in place. Open an unresolved sidebar link to select a local board or a text or Markdown copy of the Note. Rich text and live or embedded content may become text, images or links. Keep the original ZIP to view the exported gallery.
- **GitHub Live Folders.** Review the public search before reconnecting. The original pinned links stay in the folder. If a folder only contains pull requests for one repository, its name is suggested. To do this later, right-click the folder and choose **Reconnect GitHub Live Folder…**. Private feeds and GitHub sign-in from Arc do not transfer.

## Check the result

| Area | What to verify |
| --- | --- |
| Profiles and Spaces | Order, shared Favorites, Space names, icons and supported theme colors, light and dark variants, gradients and tint. Compare unusual symbols or color effects visually. |
| Tabs | Pinned and Today tabs, nested folders, custom titles, mute, unread state, split direction, sizes and focused pane where available. Tabs are restored as links. Unsaved forms and each tab’s back and forward stack stay behind. |
| Library | Check archived tabs and dates, local captures, Notes and Easels in each Profile. Search Downloads for older names. Download history retains source links and sizes. Actual files stay in their original locations. |
| History and bookmarks | Check a recent visit and an old visit in the correct Profile. Check Command Bar suggestions and the Bookmarks folder in each Profile’s first Space. |
| Behavior | Check the selected Space, sidebar width and visibility, folders, window layout, Peek, Little Arc, auto-archive intervals, custom shortcuts, Air Traffic Control, search and zoom. Review site restrictions and grant permissions again as needed. |
| Boosts | Compatible local visual designs arrive disabled. An ID without a local design cannot recreate a Boost. Scripts are never turned on by the switch. |
| Site access | Sign in again. Site cookies, active sessions, account tokens, payment data, passkeys, general form history, extension storage, caches and site databases are outside this switch. Check passkeys with the provider that holds them. |

[Dia’s Arc importer](https://resources.arc.net/hc/en-us/articles/44413129117591-Move-from-Arc-to-Dia) maps each Space to a Dia Profile and describes a transfer of cookies. Arc Rebuilt keeps Arc’s Space and Profile grouping, including nested folders. It uses separate login and address reviews and does not transfer signed-in sessions. It can reconnect local documents from separate exports. Arc accounts, hosted sharing and Arc Sync are unavailable here.

## If something is missing

- **No Spaces or a count looks wrong.** Cancel before confirming. Recheck the top-level folder and the Profile directories. A complete copy should include the sidebar, `User Data/Local State` and the relevant directories. Back up again after a clean quit if a SQLite file is busy. Don’t edit database files to make them import. If only a Markdown export is available, choose **Import → Choose File…**. See [individual imports](../README.md#move-a-workspace) for one missing History, Archive, routing or settings file.
- **The switch was interrupted.** Reopen Arc Rebuilt and check the sidebar and switch receipts before retrying. The app stages data under new Profile IDs, saves a local sidebar checkpoint and publishes the new sidebar atomically. On startup it checks for interrupted staging. The original is never moved or deleted.
- **Undo.** Choose **Help → Restore Data** and inspect the manual backup from immediately before the switch. This restores the sidebar across regular windows. It does **not** roll back Profiles, history, settings, credentials or every Library item. For a complete rollback, quit Arc Rebuilt, keep a copy of the newer data, and restore the entire Arc Rebuilt folder from your separate pre-switch backup. Don’t replace the Arc folder. Keep your original exports until you have checked all Profiles and restarted.
- **Large libraries.** A scan accepts up to 100 Profiles, 30,000 sidebar links, four panes per split and up to 20 regular window layouts. Favorites beyond 12 become pins. History is limited to one million distinct visits per Profile. The source archive can contain up to 120,000 entries. Oversized, unsupported or incomplete inputs may be skipped or require separate handling. Review the counts and notices. See [privacy and limits](privacy.md#switch-from-arc).

Use a synthetic example when reporting problems. Never share a browser data folder, password export, personal ZIP, private URL or unredacted screenshot.
