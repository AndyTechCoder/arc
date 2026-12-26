# Your data in Arc Rebuilt

This project runs locally without an Arc account. It does not upload your workspace to the project maintainers or The Browser Company.

## What happens when you type

**Online search suggestions start off.** The Command Bar checks open tabs, local history, a list of common addresses, folders, commands and shortcuts. Arithmetic is evaluated locally. Picking a result can change the order of later results in that Profile. A local database keeps up to 2,048 associations between a hash of a query and the chosen result, which can include a URL. Short queries can be guessed from their hashes. For closely matched tabs, each window can consider its last ten switches per tab across up to 80 tabs. This list contains IDs and times and stays in memory. Clearing history discards it for that Profile. The database also keeps counts and the last 15 selection times for each command or extension chosen in the Command Bar. Clearing history removes counters and times for actions last used during the selected period.

For large libraries, a separate thread reads the regular local database to find suggestions. The index contains titles and addresses. Deleting the corresponding page removes its index entry and learned selections. Private windows keep their own in-memory database.

Spell checking can be turned off separately under **More Settings → Languages** in each Profile. The switch copies only this setting from Arc. It skips custom dictionaries and online spelling service preferences. On macOS, spell checking uses the system service. On Linux, Chromium can download dictionaries from Google's servers when spell checking is enabled. The download request names a dictionary and language. Spell checking then runs locally.

In **Settings → Profiles**, choose the Profile and turn on **Include search engine suggestions** to send eligible text to the selected provider after a short pause. Google, DuckDuckGo and Bing have suggestion integrations. Choosing a custom engine turns off remote suggestions for that Profile. Its URL must keep the same destination when the search terms change. Ordinary web searches and selected-text searches use that engine, and Instant Links opens its search pages without querying a built-in engine for results. Queries that already look like addresses, scoped Site Search terms and Incognito suggestions stay local while you type. Submitting a web search sends the terms to its provider, including in Incognito. Opening a site contacts that site and may load resources from others.

**ChatGPT in the Command Bar** is off by default. Enabling it adds a local suggestion and a dedicated composer. In that composer typing stays on the device. Choosing Ask ChatGPT or submitting a message opens `https://chatgpt.com/?q=…` with your text in the URL. The site receives the message and can associate it with your signed-in account. The URL can be saved in the sidebar, local history, exported tabs and backups. A regular search outside the composer still follows your search provider settings.

## Instant Links

Instant Links starts off. In a regular browser window, pressing Shift-Return on a search can turn the text into several queries using local rules or the on-device model. The browser sends the queries to the Profile’s search engine. If it cannot read any results from Google, it also tries Bing. The lookup omits cookies and referrer and runs no page scripts. Kagi and Perplexity open standard search pages. Option-Shift-Return opens a search on Perplexity.

Matching results open automatically in the selected Profile, including background tabs. Those visits use your normal cookies and permissions. They can appear in History, the sidebar and backups. Results may be inaccurate. For sensitive searches use ordinary Return to review links yourself. Closing the pending row stops the lookup but cannot recall requests already sent.

## Link previews

5-Second Previews starts off. When enabled in a regular browser window, resting the pointer on an eligible link contacts the destination even if you never click. The site can see your IP address and the requested path, including query parameters. No Profile cookies, referrer or form contents are included. The request follows up to three HTTPS redirects and may also retrieve a same-origin page image and icon. It skips local, private, nonstandard-port and proxy-only destinations. Incognito, Little Arc and Blank Window omit the feature.

The browser extracts a limited amount of text without executing scripts. The on-device model, when available, can also use the terms from a Google results page to select relevant facts. Otherwise local rules choose sentences from the article. This operation does not use a cloud summarizer or add a visit to History. Login walls, JavaScript-only pages, site restrictions and network failures may leave only a title or no preview. Check the original before relying on a summary.

## Managed Macs

Arc Rebuilt checks for a mandatory Boolean `arcMaxDisabledByOrgPolicy` in the macOS configuration profile for `com.andytechcoder.arc-rebuilt` or `company.thebrowser.Browser`. A forced value of true in either domain turns off all six Max features. The app asks the system for this specific restriction. Ordinary preferences, website settings and imported files cannot set a management policy. These checks do not contact an organization or require an Arc account.

While restricted, Settings shows the Max switches as off. The app keeps personal choices separate from the restriction. It skips those switches during import. Max requests are checked in the main process. Changes propagate to open windows on focus and at ten-second intervals. Applying the policy cancels outstanding link previews and Instant Links. A message being composed with the Max shortcut closes without becoming a search query. Removing the restriction restores the saved choices. The policy does not block visiting websites directly or choosing an ordinary search engine.

## Tidy features

**Tidy Tabs** starts off. Clicking Tidy in a regular window uses Today tabs in that Space. Local rules check for exact heading names and distinctive words repeated by pages under the same heading. When further sorting is needed, the browser can pass the titles and host names of loose tabs, plus up to 24 existing heading names, to the on-device model. Grouped page titles and tab identifiers stay out of that request. When that service is unavailable, the list has more than 40 loose tabs, or the answer is incomplete, local rules look for shared phrases and common topics. Group membership is stored with your tabs.

**Tidy Tab Titles** starts off. Pinning a tab in a regular window gives the local naming helper its title and host name. It does not need the address path or page contents. On Apple Silicon with macOS 26 or later the helper checks for the on-device [Foundation Models](https://developer.apple.com/documentation/foundationmodels) service. It runs without tools or conversation history. If the model cannot answer, local rules supply the name. The new name is stored with the pin.

**Tidy Downloads** starts off. It uses the original filename, source tab title and host name locally. The naming helper never opens the file. Automatically saved documents, images, videos, audio and ZIP files in a regular browser window or Little Arc qualify. Save As, prompted saves and other window types are excluded. Opening, dragging or revealing the download while a suggestion is pending cancels the suggestion. Existing files keep their names. A new name keeps the original extension and may include a number to avoid a collision. The browser uses a hard link in the same folder to preserve metadata and skips volumes that do not support this operation. Undo needs the same unchanged file and an available original name.

## On this computer

**View → Appearance** applies to all windows, including Blank and Incognito. Changing the setting in any window also changes the saved preference. Websites can detect the current light or dark mode through the standard `prefers-color-scheme` media query. Sharing your Space palette is a separate setting.

Each regular Profile has separate Chromium site storage, cookies, history, permissions, extensions and Favorites. Spaces with the same Profile use that same sign-in state. A Blank Window also uses its opening Profile for browsing data. A new set of tabs in a Blank Window doesn't give you a private session.

The membership card uses a name, nickname and color you choose in Settings. The sidebar stores those choices. A separate date in the library records the day the local database was created, using today if the file system has no creation date. These details are visible on the image you save, copy or share. **Gift Arc to a Friend** only shares the public project address. It includes no account details or browsing history.

On macOS the application directory is `~/Library/Application Support/Arc Rebuilt/`. `Sidebar.json` and a backup contain the workspace, including tab addresses, pinned destinations, archived tabs, documents, Boosts and preferences. `Library.sqlite` contains visit records, navigation history, Command Bar preferences and download records. Saved navigation contains page addresses, titles and document scroll offsets for up to 49 entries per tab. Separate visits to the same address can have different positions. The browser excludes Chromium’s serialized page state, which can contain form values. Treat these files as private. Anyone who can read them can recover information about your activity.

History records the time, address and title of each visit in the current Profile. An index groups visits by address and local calendar day. The library stores the time zone used for that index and rebuilds it if you change zones. A previous version only stored a count and the last visit for each address. Those counts stay with the last known date. Searching on the History page runs locally and keeps the search out of the tab address.

Deleting a History row removes the visits it covers, clears the learned Command Bar choice for that address and drops navigation stacks that contain it in this Profile. A visit made after you opened a confirmation stays in History. Other days, other Profiles, open tabs and archived tabs are separate.

With **When opening Arc, restore windows from previous session** enabled, the library also saves each regular window’s bounds, chosen Space, selected tab IDs, sidebar width, toolbar visibility and folder state. Closing a window removes it from the session. Quitting with windows open keeps them for relaunch. The session does not reopen Blank, Incognito, Little Arc or Settings windows. Turning the preference off leaves your tabs in the sidebar.

Under **Settings → General → Previews Settings** you can turn off folder search and recent pages on hover. Recent pages for Linear, Notion, Figma and Confluence come from the current Profile’s local history. Hovering does not load those websites. Choosing a recent page opens its address.

Mail and calendar previews start off. You can enable each service separately in **Previews Settings**. This choice applies to regular browser windows across Profiles. The preview only uses the pinned tab’s own Profile and account slot. For Gmail the browser checks that account’s [unread Atom feed](https://developers.google.com/workspace/gmail/gmail_inbox_feed) when you hover, then every 30 seconds while its card is open. The request uses the Profile's session and disallows redirects. If the feed is unavailable, Gmail can show unread rows from the loaded inbox. Outlook uses its loaded inbox.

Live Calendar reads timed events from a loaded calendar tab. A Calendar Favorite refreshes while the window has focus, normally every five minutes. Opening the preview or using **Join Meeting** also refreshes data older than a minute. Calendar titles, times, video links and mail snippets can appear on screen, including in screen shares. These results stay in memory. Choosing a message or meeting opens a normal tab, so addresses and titles may then appear in history. Disable individual services under **Previews Settings**. For one Calendar Favorite, use the gear in its preview to disable Live Calendar.

The browser samples a 2 × 12 point strip in the top-right of a visible page after loading. It keeps a single RGB color with the tab to restore the toolbar color on restart. The sample stays local and the browser discards its pixels after averaging them.

Tab previews are small images of the web page, including anything visible in it. The app keeps up to 40 in memory per workspace.

A command chosen from a page’s context menu can act inside an embedded frame, including one from a different site. Chromium identifies the frame. For embedded media and text controls, the browser asks each enclosing document for its frame geometry and runs the requested control action in the clicked frame. Site scripts may observe those operations. The browser does not grant the frame a privileged bridge. Embedded image captures use the visible pixels inside the frame, cropped by the browser.

### Moving a tab between windows

A shared tab can be active in only one regular window at a time. Selecting it in another window of the same workspace moves the running page and its history, form controls and scripts. The other window shows a dimmed still of the selected page, including any visible edits. The still is captured from the page itself and held in memory while visible. This requires the same workspace, Profile, page and address. The browser does not capture another application or the desktop. Clearing History discards the displayed still. An unanswered permission request is canceled. An approved screen share stays active while both windows are open. Moving the sender stops a Cast session. Each move invalidates the old window’s control over the tab.

If the live document is unavailable, its address no longer matches or movable pages are disabled with `ARC_NATIVE_PAGES=0`, the browser may reload the tab. It passes Chromium’s session history in memory within the same Profile. Chromium may restore form edits. The browser tries to resume ordinary audio and video at the same position, speed and volume. It matches the source and duration using a temporary SHA-256 digest and discards that transfer when the page loads or the transfer expires. Streams, protected media, blob URLs and pages without Web Crypto support are excluded from this fallback. Keep important drafts saved.

With movable pages, the browser draws the Command Bar directly over the live page. Some effects, such as a moving Peek, a floating sidebar or the Boost selector highlight, temporarily use a silent video surface from that tab through Chromium’s local display capture API. Only a disposable frame in the trusted browser interface can request this surface. It cannot select a screen, window, camera, microphone or different Profile. No stream goes to a website or to disk. The browser releases the surface when the effect ends or the tab moves.

When a top-level page reports an input edit, Arc Rebuilt keeps a flag in memory to protect the tab from automatic sleep and archiving. This signal contains no field value. The flag resets on a new document. A site can ask for confirmation before leaving. The prompt displays the site's origin and a browser message. The [limits of this check](reference.md#unsaved-changes) matter for pages without a normal form.

- **Clear Browsing Data** in Settings or the Command Bar lets you clear history, cookies and site data, or cache for the selected Profile. Clearing history also removes saved navigation records and learned Command Bar selections in the chosen period. It leaves the sidebar, pinned destinations, archived tabs and downloaded files in place.
- **View Archive** lets you remove archived tabs. **View Downloads** manages download records and files. Exports, copies and backups you keep are separate.
- Incognito uses a separate in-memory session and disables extensions and online suggestions. Option–Command-clicking a sidebar page offers to open its address in a regular Little Arc. Choosing **Open in Little Arc** can put that address in your regular history. Cookies and unsent form edits stay in Incognito. Downloaded files, anything you copy or share, and records held by sites, networks and your operating system may remain after the window closes.

### Switch from Arc

The [guided switch](switch-from-arc.md) is available in a regular browser window. Choose a closed Arc folder or backup through the system picker. **Use a separate sidebar backup** lets you select one additional file containing sidebar JSON or a Markdown export. The most recent folder can be suggested for the matching address import until you quit. Its full path stays out of the receipt. A worker reads known files inside that folder, skips links and special files and uses read-only SQLite access with a limited selection of tables and columns. For the standard Arc application support folder it can also read supported preferences from `~/Library/Preferences/company.thebrowser.Browser.plist`. For another copy it only looks for this file inside the selected folder. The preview scans supported categories so it can show counts. You choose which Profiles and categories to save. The worker discards the snapshot when you cancel, close its window or let the review expire after 15 minutes.

**Include cached Boost designs** also looks for Arc’s local Firestore cache at `~/Library/Application Support/firestore/Arc/bcny-arc-server/main` when you select the original installation. Uncheck it before choosing the folder to skip that read. For a backup, the worker stays inside the folder you selected. It reads a bounded snapshot in memory, checks the active manifest and checksums, and accepts only current documents in Arc’s Boost collection. It does not open a database connection, write temporary files or contact Firebase. Only compatible visual settings and site names, titles, local font family names, selectors and supported CSS can transfer. Scripts, deleted designs, creator identifiers, account records and preview images are excluded. The switch leaves designs off until you review and enable them.

When **Browsing history** is checked, **Back and Forward** can save linked web visits for individual tabs. It matches item, window and Profile IDs in `StorableSessionRestorationData.json` against the current sidebar, regular window records and the same Profile’s local History database. The importer skips ambiguous matches and requires the current tab address to agree. It uses only visits already accepted for history import. It reads no Chromium session files or page state. Addresses and titles can still contain personal information. As with other restored tabs, opening one can contact the site.

Each selected Profile gets a new identity even if a local Profile has the same name. The switch stages visits and pictures under new IDs, checks counts, saves a manual sidebar backup, then replaces the sidebar file in one rename. On startup the recovery record distinguishes a completed publication from an abandoned copy. Earlier switches are available under **View last switch**. A receipt can contain Profile and folder names, counts, extension identities and versions and warnings. Deleting a Profile also removes it from the saved receipts. Old disk backups may retain earlier copies.

Selecting **Profile preferences** imports supported permanent blocks for the Profile and exact web origins. Device chooser approvals and site permission grants stay behind. The preview flags restrictions that have a time limit, name a particular embedding site, use a wildcard or block only one location accuracy. Review these in Site settings. Older local network blocks apply to both **Local network** and **Apps on device**. Newer Profiles can have separate decisions for the two.

Website icons are optional. The switch can read small local PNGs from Arc’s sidebar and archive icon folders and Chromium’s Favicons database. A saved tab’s icon takes priority over an icon for its address. History icons are limited to matching visits in the same Profile. Imported tabs can remain closed. Choosing to reopen active tabs can load websites. Download history contains names, dates, source addresses, sizes and, when available, completion times and SHA-256 checksums. The switch discards the original directory paths. These records alone give the browser no access to the files. URLs, search choices, names, browsing history, documents, captures and sidebar data can contain private information. These are stored in the local workspace outside the passphrase-protected manager. The optional folder sync pauses locally at the time of saving unless you choose **Keep syncing my sidebar** for the same connection. If you resume it later, it can send eligible changes to your other devices. Local file tabs can keep a filename and a new placeholder ID. They never inherit access to a path. You can reconnect a file with the system picker for that Profile.

Web access for an extension review goes to the Chrome Web Store. Only approve fresh packages from publishers you trust. **Review in order** requests one at a time and stops on a cancellation or error. An approved extension that was off in Arc stays disabled without loading its code. Enable it later in Manage Extensions. Supported extension shortcuts can be saved with the install list. They require a matching active extension. Review the keys and site access before approving the installation. Extension storage, permission grants, site sessions, payment data and Arc account records are excluded. Mail and calendar preview settings have a separate unchecked option. Turning them on can show messages or meetings across Profiles on hover after sign-in. Visual Boosts start off. Reconnecting a GitHub Live Folder enables periodic public searches. The folder scan does not contact GitHub. See [saved entries](#saved-passwords-and-cards) for password and address import.

The switch accepts up to 100 Profiles, up to 30,000 sidebar links, a sidebar file of up to 96 MB and up to 120,000 source archive rows. It can expand the normal archive capacity for a combined library up to 250,000 rows. File, row, image and memory limits apply. Inspect the preview and receipt before relying on the copy. The following sections describe the separate, single-file tools.

### Settings import

Arc Rebuilt reads the preferences file you choose, up to 8 MB. The main process checks the top-level dictionary for Boolean switches in a binary or XML property list. The preview receives the filename, matching switches and a one-use reference that expires in ten minutes. Closing it leaves your settings unchanged. Choosing a new file invalidates the previous review. The original file stays untouched.

The supported switches control Peek for external links and Shift-clicks, Little Arc on Option-Command-click and its global shortcut, Tidy Tabs, Tidy Tab Titles, Tidy Downloads, 5-Second Previews and Instant Links. Only settings that differ appear for selection. Changes apply across Profiles. Turning on the global shortcut, automatic renaming, link previews or instant search results requires a separate checkmark. Hovering can contact a site before you click. Instant Links can send searches to Bing. Automatic download renaming changes filenames on disk.

Missing values keep their current settings. The importer ignores account data, sign-ins, shortcuts other than the Little Arc switch, sync settings and automatic enrollment in future Max features. An older Shift-click preference has an inferred meaning. The preview labels that choice and leaves it unchecked.

### Air Traffic Control import

When you import an Arc sidebar, each Space gets a new local ID. Its original Space UUID stays with it in the local workspace and sidebar backups. It is omitted from sidebar sync. A later import of `StorableLinkRouting.json` in a regular window uses this UUID to suggest destinations even after a rename. A missing or ambiguous Space starts at **Skip**. Select a Space manually if you imported a Markdown export or have more than one copy of a Space.

Only the file you select is read. The preview does not navigate to any site. URL patterns can include private query text. Review which Profile each link will open in before you import. An imported default changes the destination for links arriving from other apps. Selected rules take priority in file order. Identical entries use the existing rule. All remaining rules stay below them in their previous order. Cancel or press Escape to leave the router unchanged.

The reader supports version 1 files with up to 1,000 rules and 2,048 characters per pattern. Each rule must contain a single **Contains** or **Is equal to** condition. Supported destinations are **Most Recent Space**, **Little Arc** and individual Spaces. A Little Arc destination can also use a specific Space’s Profile. This choice takes priority over a Profile remembered for the site. Restoring an archived tab keeps its local history in the original Profile, even when a Little Arc rule points elsewhere. The preview counts unsupported entries, including destinations tied directly to a Profile. Accepted rules are editable in **Settings → Links → Air Traffic Control**.

### Archived tabs import

In a regular window, choose **Import → Choose File…** and select a copy of `~/Library/Application Support/Arc/StorableArchiveItems.json`. The preview shows the source, one example title, the date range and counts. A saved Space identifier from a sidebar import can suggest a unique destination. Other groups start on Skip. Choosing a Space puts those tabs in its Profile. The preview belongs to the window where you chose the file and expires after ten minutes.

The Archive accepts web tabs with HTTP and HTTPS addresses. They keep their closure times, automatic or manual close information, saved titles, custom names, supported symbols and mute settings. Imported pages have fresh local IDs. Importing does not contact the sites, record visits, transfer sessions, load saved icons from remote servers or run scripts. You can restore a tab from **Library → Archived Tabs**. The page loads when you open the restored tab.

The importer keeps a split together when its record explicitly links two to four valid panes in the same source. The preview counts that as one tab. You can search by the title or address of any pane. Incomplete and conflicting splits leave their supported tabs available individually. Legacy Space identifiers can suggest a destination when a record lacks source information.

When the file contains explicit folder records, the preview counts them separately from tabs. The importer keeps names, supported icons, disclosure state and the order of unambiguous children from the same source. The Archive stores each tab once. **Restore Folder** puts the remaining tabs back as sleeping pins. Deleting a folder from the Archive leaves the pages available individually. A folder that once held a live feed comes back as an ordinary folder.

The standalone import fills the available places across Profiles, starting with the newest selected entries. The default limit is 10,000 entries. The guided switch can import a larger archive and reserves room for up to 10,000 more closures. Each later close at capacity replaces the oldest entry. Existing entries take priority during import. A matching list of addresses in the same order, destination Space, Profile and closure time counts as a duplicate. For pins explicitly listed in a folder, the importer matches existing copies one at a time so two identical pins stay separate. Local files, browser pages and incomplete entries are skipped.

### Command Bar choices

In **Switch from Arc**, **Recent tab switches** is a separate choice. Only the current sidebar can connect a switch to an imported web tab or a Split in the same Profile. A newer switch updates that tab’s last active time in the sidebar. For the 80 most recently used tabs, the window can also remember up to ten switch times each to sort close matches. These extra times disappear when you close the window or clear that Profile’s history. The receipt contains counts. The standalone file importer below ignores switch times.

In a regular browser window, **Import → Choose File…** accepts Arc’s `StorableCommandBarAdditionalRanking.json` file. A worker reads only the selected file. The preview shows source Profile names and counts. An exact, unambiguous Profile name match preselects a destination. Check the destinations before continuing. Choosing the same destination twice combines choices from those Profiles. Cancel leaves all saved choices alone. A preview expires after ten minutes.

Each saved choice pairs a digest of the typed text with a web address and a time. The address can include a private path or query. As with choices learned here, the address is readable in the local database. The import skips searches, commands, files, embedded credentials and unsupported entries. It never visits a page. Only matching results that would already appear can move up the list. An existing local choice wins. Among imported choices the most recent wins. Each destination holds up to 2,048 choices. Use **Clear Browsing Data → Browsing history → All time** in the destination Profile to remove them along with the rest of its history.

### History import

Only a regular browser window can import a History file. Quit the source browser first so its recent visits have been written to disk. A background worker opens the selected SQLite file read-only and closes it before confirmation. It keeps a temporary in-memory copy of eligible HTTP and HTTPS addresses, page titles and visit times. It does not open the pages, fetch icons or read stored cookies and passwords. Addresses may contain sensitive query strings and titles may contain personal information. These will be visible in the destination Profile’s History and Command Bar.

A visit already present at the same address and millisecond is skipped. The importer leaves out hidden entries, subframes, intermediate redirects, credentials in URLs and invalid times. Chromium stores one title per URL. Older visits can therefore show the page’s latest title. Importing does not change the title of a newer local visit.

The preview expires after ten minutes. The source is limited to a 1 GB regular file, two million matching records, one million distinct visits and 64 MB of title and address text. Stop or dismiss the import to cancel subsequent batches. Visits already added remain available until you delete them or clear History.

On Mac, Back and Forward gestures use local AppKit events from the active window. The browser keeps a two-finger gesture in memory to measure movement. Only a completion fraction or cancellation reaches the browser interface and the isolated page helper. The positions are neither saved nor sent to sites.

## Mac automation

Apps that macOS allows to send Apple Events to Arc Rebuilt can inspect regular windows, titles and URLs and control tabs. The browser withholds Incognito tab and Space details. The optional **Allow JavaScript from Apple Events** switch applies only to this launch and requires a separate confirmation. It lets authorized apps read and change the selected website using JavaScript. A website may be signed in. Review [script permissions](applescript.md#permissions-and-limits) before enabling it.

## Secure connections

**Always use secure connections** is a per-Profile preference. It starts off in a fresh Profile. When enabled in `arc://settings/security`, the browser first tries HTTPS for ordinary top-level HTTP GET visits. The public setting covers registered public domains and public IP addresses. The stricter setting also covers private names and addresses. Localhost and loopback addresses remain available for local sites. The browser uses the destination name or IP without an extra DNS query. It leaves form submissions using POST, subresources and embedded frames to Chromium.

If the server does not accept a secure connection, **Continue to site** can send the original HTTP request, including its path and query, over an unencrypted connection. Do this only if you understand the risk. There is no permanent list of exceptions. **Go back** from the next warning can return to the exact page you just approved in that tab. A new visit asks again. A direct HTTPS visit and a certificate error never get this option.

When the main switch is off, the second switch can apply warnings only in newly opened Incognito windows. The Arc switch copies supported HTTPS preferences. Previous decisions to visit HTTP sites stay behind.

## Do Not Track

In **More Settings → Privacy and security**, confirm **Send a "Do Not Track" request with your browsing traffic** to send `DNT: 1` on HTTP and HTTPS requests from that Profile. New Incognito windows inherit the choice. Switching it off stops sending the header on the next request, including requests from pages that are already open.

This is a voluntary signal. Sites can still track you. The switch leaves the separate ad and tracker filters unchanged. Electron controls the JavaScript value of `navigator.doNotTrack`, so a site that checks only that value may miss the request.

## DNS and internal settings

When you choose website languages, Chromium sends the ordered list to sites in the `Accept-Language` request header. A distinctive list can make your browser easier to recognize. Incognito sends only the first selected tag. These preferences belong to the Profile. JavaScript’s `navigator.languages` continues to use the languages supplied by the system and Electron.

Opening **Customize fonts** asks macOS for font family names. The browser keeps the chosen names and sizes in the Profile. The list stays on the device and is available only to the browser interface. Web pages do not gain local font access from these settings.

The default is Chromium’s automatic mode. It uses your system’s resolver and can upgrade to DNS over HTTPS when supported. In `arc://settings/security`, choosing a specific provider sends lookups to that provider without a fallback to unencrypted DNS. An unreachable provider may prevent sites from loading. To undo the change, reopen the same settings page offline and select **OS default (when available)**.

The choice affects every Profile and window, including Incognito. Only a regular window can change it. The address for a custom provider can contain private information. Arc stores it locally in the library database and leaves it out of the Sidebar and its backups. A settings link can open the page but cannot set the resolver. The chooser does not send test queries.

The **All sites** list combines saved site settings with cookie counts grouped by domain. The main process reads cookies from the current Profile. The settings tab receives domain names and counts only. A site using only local storage may be absent. Deleting data for one site may sign you out of related subdomains.

The **All Site Settings** Peek can also show Chromium’s count of bytes in quota-managed storage for the current origin. This figure can exclude local storage and cache files. If a matching page is available in this window and its developer tools are closed, the browser briefly attaches Chromium’s debugger to that page and requests the aggregate usage. It skips this step when another debugger is connected. The origin in the settings address excludes the page path and query. The settings tab receives no cookie names or contents.

## Pop-ups

A fresh Profile blocks automatic pop-ups. An ordinary click, middle-click or key press sent to the web page can open one window or tab within five seconds. A site may open a blank window and fill it in the same click. The browser also recognizes a permitted notification click. An explicit site block on separate windows still applies, including to interactive Picture in Picture. Settings for each origin and Profile are available in `arc://settings/content/popups`.

**Pop-ups Blocked** shows up to 25 requests for the current document. It omits query strings and fragments from the menu. Choosing one address starts a fresh tab without giving the site an opener. **Always Allow Pop-ups** changes the site permission for future requests. It does not open the list. A blank window or form submission requires a new attempt on the page.

This list stays in memory. It contains web addresses up to 8,192 characters, including the query and fragment needed to open one, but no form bodies or referrers. A new document in the tab clears the list. History changes within the same document keep it. A site granted pop-ups can open tabs while it is in the background. Incognito starts with automatic pop-ups blocked and keeps its changes in memory.

## Site access

A click on a native web notification selects the originating live document if it still has permission. The browser does not keep a separate message history. macOS can keep notifications in Notification Center under its own settings.

For a failed HTTPS navigation the browser can show the certificate’s subject, issuer and validity dates in **Advanced**. It reads them from the rejected top-level connection in memory. It neither contacts the site again to fetch them nor adds a trust exception. A new page navigation clears these details.

Browser Reload checks whether the active document came from a form submission or an evicted cache entry. When it might repeat the action, the sheet identifies the origin. Continue requests a reload of that same document in Chromium. A browser window transfer, a changed active tab or navigation cancels a pending decision. The check remembers the request method in memory and doesn’t store form fields or upload contents. Chromium can keep submitted data in the live history entry until the tab is closed. Website scripts control their own requests.

When a website calls `window.prompt()`, a browser dialog shows the requesting origin above the question. **OK** returns your text to that page. **Cancel** or Escape returns no answer. The browser does not write the response to its history or saved entries. The site can use or store an answer you submit. Keep passwords and payment details out of these prompts.

Only the active top-level HTTP or HTTPS document can ask for text. The same browser sheet shows alerts and confirmations from that page or a frame of the same origin. Alerts have one **OK** button. Confirmations offer **OK** and **Cancel**. A sandbox policy that blocks modals also blocks these questions. The second question offers **Prevent this page from asking again** for all three kinds of messages until the next document loads. Switching tabs or navigating away cancels the pending question.

The **JavaScript** and **Images** controls add restrictive content policies to HTTP and HTTPS page responses. Reload for changes to take effect. These policies preserve any restrictions already set by the site. They do not stop a running script, remove installed workers or change extension permissions. Responses provided by a service worker can bypass network filters. Pop-up controls apply to separate windows with features requested by the site. Links that open tabs continue to use normal Arc navigation. Muting a tab overrides a site's Sound setting.

A permission request shows the website's host and any nonstandard port. **Not Now** declines this request. **Allow** remembers the choice for this origin in the Profile. Click the information badge or right-click the request for **Allow Once** and **Block**. Using the lock on the card or **Site Control Center** lets you review or change permissions. A site setting changed there also resolves its pending request.

For USB, serial, HID and Bluetooth, **Can ask** only enables a chooser. The site still needs you to choose a device. Check the host, port and device name before you click **Connect** or **Pair**. If several devices have the same label, unplug the others first. A connected site can exchange data with the device.

USB, serial and HID selections are scoped to the site and Profile for the session. The browser keeps its device handles in memory. **Reset Permissions** under the site lock, blocking the device category or clearing that site's data discards the browser’s choices. Switching away from the tab, moving it into another window or leaving the document cancels a pending request. Close the tab to stop an existing connection. To unpair a Bluetooth device from the computer, use the operating system’s Bluetooth settings.

Extensions and custom Boost scripts you enable may see and change page contents. Install only extensions you trust. A page capture may include names, account details or other private information. Review the image or document before sharing it.

**Block Ads** and **Block Trackers** in Settings → General start on. More Settings → Privacy and security → Security controls the same two switches. The first version used one switch. Your existing choice carries over to both. Use **Block Ads & Trackers** in Site Control Center to make an exception for one origin in this Profile. **Block cookie banners** in More Settings → Privacy and security starts off. It uses separate rules. Hiding a notice leaves the consent decision to you. If the page becomes unusable, turn the setting off and reload.

**Ad Block Settings…** lets you select individual subscriptions. Four [subscription snapshots](../assets/filters/NOTICE.txt) ship with the app. For an optional list, the download dialog names the publisher host. Choosing Download or confirming an update requests the files directly from that host over HTTPS. It receives your IP address and the requested file names. There are no scheduled downloads. Files are processed locally and saved in the Content Filters folder. Uncheck a downloaded list to reveal its delete button. Pausing a category preserves your list choices. Regional lists follow Block Ads.

**Speed up Arc** offers a choice when more than one known blocker is enabled in an active Profile. Review the list before confirming. Other blockers in the dialog will be disabled. They stay installed and can be turned back on through Manage Extensions. Choosing an extension pauses the built-in ad and tracker lists in that Profile. Disabling the chosen extension restores the built-in settings. Cookie banner filtering remains independent.

Filtering runs locally. The browser compares requests to the rules. For element hiding, the page’s isolated helper passes classes, IDs and link targets to the browser process on your computer. It does not send them to the list publishers. The browser ignores scriptlets and response rewrites in subscriptions. Changing the settings updates CSS immediately. Reload to retry requests the browser already blocked.

**Allow websites to get your theme data** in Settings → Advanced starts off. When enabled, top-level HTTP and HTTPS pages can read the colors of their Space as CSS properties. This includes Peek and Little Arc. Incognito receives no colors. The properties contain no Profile or Space names, but a distinctive palette can help websites recognize your browser. Turning sharing off removes the properties from loaded pages. It cannot erase colors a site has already recorded.

**Arc → Check for Updates…** contacts GitHub’s public API for successful `main` builds of this project. It sends no Profile cookies, account token, browsing data or local commit ID. As with any network request, GitHub sees your IP address. Opening the download page loads GitHub in a regular tab. The browser never runs a downloaded update on its own.

**Settings → General → Automatically check for updates** starts off. When enabled, a regular window checks the same GitHub feed once a day and retries after an hour if the check fails. Closing the last regular window or switching this off cancels the background request. Private windows don’t make scheduled checks or show build notices. The app stores the last check, the latest build number, timestamp, run ID and Git commit, a dismissed build number and the installed build information in the local Library. **See What’s New** opens a GitHub comparison of the previous and current build commits in a regular tab.

Arc Rebuilt is a development build. It has no automatic security update channel. Keep an independent backup and use a separate test profile when evaluating it.

Closing an active pin stores its last page in a window-local list of up to 50 recently closed pins. ⇧⌘T restores it in sequence with closed Today tabs and Peeks. The list is discarded on window close or when that Profile’s history is cleared. Normal navigation history uses the same on-disk policy as other tabs.

### Protocol handlers

A website can offer to handle a link type in a regular browser window. Check the host and port in the question. **Allow** makes that site the default in this Profile. **Block** prevents this origin from asking about the same protocol again. **Ignore** or Escape leaves your choice unchanged.

Clicking a matching link sends the whole address to the selected website. This can include recipients, message text or a calendar address. The resulting page can appear in History. Only a direct click in the active page can use this choice. If a page changes the address during the click, the browser does not pass it to the saved website.

Open **More Settings → Privacy and security → Site settings → Protocol handlers** to switch providers, remove a site or turn handling off for the Profile. Removing the default leaves the protocol without a website until you choose another. Resetting that site's permissions removes its registrations and blocks. Incognito windows do not use or save website handlers. This setting leaves the default apps on your Mac unchanged.

### Links to other apps

A click can open email, phone, text message, FaceTime, Spotify, Apple Music or iTunes Store links. **Open** passes the complete address to the default app once. The address can include recipients, a draft and other private details. The other app may handle the request immediately. **Cancel** or Escape keeps the link in the browser.

**Always open** is available for a direct link from HTTPS or a local development site. The Profile remembers the site's origin, link type and receiving app's display name. It does not save the message in the permission. The browser asks again if the handler name changes. A button or a link rewritten by a page requires a separate confirmation. An Incognito choice ends with its window.

To revoke a choice, open **Site Control Center**, click the connection status, and change the app’s entry to **Ask** or **Block**. Switching tabs or leaving the page cancels a pending app request.

## Playback and calls

The mini player uses audio and video elements and the website’s Media Session handlers. On web pages, the app observes handler registration and whether a site’s successful camera or microphone request still has live tracks. This includes same-origin frames after they load. The app does not initiate those requests. No stream, recording or device identifier goes to the sidebar. It receives player text, playback status and which controls the page supports. Click the site icon to go back to the tab. Closing the player for a call hides the controls without hanging up or turning off the camera or microphone. Manage access in Site Control Center.

For video Picture in Picture on a Mac, the app attaches a sandboxed local controls window to Chromium’s video window. It receives the source host, timing and playback state. It has no site session or live video feed. Dragging or resizing can save the screen identifier and position in the local library for reuse across regular tabs. Video playback remains in the original document. If the app cannot identify a unique floating video window, Chromium keeps its own controls.

With interactive Picture in Picture, the website owns the area **below** the strip showing its host. It keeps the site's session and can display live meeting content there. The browser leaves that content in the site. A separate sandboxed header shows the host and provides the exit controls. A site that already has an active camera or microphone can register a handler to open this window automatically when you switch tabs. It must have permission and both automatic switches must be on. The site controls what happens when you close its interface. Return to the call to check that you have left it. Closing or navigating the source page closes the floating document. Manually positioning this window in a regular tab saves its display identifier and coordinates in the local library. The position entry has no address or tab identifier. Incognito leaves that entry alone.

For `https://meet.google.com` the floating document can show a chat shortcut in the header. An isolated script watches for an available chat button or menu item by its English control label. It reports whether the control is visible and selected. Pressing the shortcut invokes that control in the meeting. It does not read or store the conversation, type text or send a message. The shortcut may be absent on different Meet layouts and languages.

The Mini Player and automatic video window can follow HTML media in the main document and accessible same-origin frames. Cross-origin players, custom players and sites that override media APIs may offer fewer controls. The browser respects the document’s Picture in Picture permissions policy. If the video element requests inline presentation with `disablePictureInPicture`, the browser temporarily clears that hint on the selected video while floating it. It restores the value on exit or a failed request, leaving any replacement value set by the site alone.

To turn off automatic Picture in Picture, open **Settings → Advanced** or use the per-site switch on HTTPS pages. The floating window’s **Open automatically** command also saves a per-site preference. Existing per-site choices remain editable in Site Control on HTTP pages.

## Screen sharing

A secure, top-level site can request a presentation after a user action. The picker starts with no source selected. **Arc Tab** lists loaded tabs in the same Profile and session, including other browser windows. **Window** and **Entire Screen** ask the operating system for previews only when you choose that category. A window or screen can include private information from other Profiles or applications. Check the whole preview before you share. You may need to allow screen recording in your operating system.

When you press **Share**, the browser starts capture. The selected site's top document receives the video from the chosen surface. Audio is off by default and is available only when a site requests audio and you select **Also share tab audio**. The website can transmit or record what you share. You can keep browsing while you present. A shared tab continues to share when you navigate within it.

**Stop Sharing** releases the source separately from your camera and microphone. Closing or navigating the requesting page also ends the presentation. Arc Rebuilt uses Chromium's local media pipeline and does not save these streams. It denies the older direct desktop capture API to websites. Custom capture clients, embedded frames and services that require native Chrome capture handles may be incompatible.

## Cast

Opening Cast starts local network discovery for video receivers. The chooser uses multicast DNS and shows the names advertised on your network. It stops discovery on dismissal or selection. A name alone does not prove which screen you’re about to use. Confirm the receiver and check what’s visible before you select it.

The receiver must answer a signed challenge over its TLS connection before the browser releases a capture source. Each media track uses a new key. Tab mirroring sends pictures and tab audio. Screen mirroring sends the entire selected display, including notifications, private windows and other applications, without system audio. The receiver and anyone who can see or record it can access the material you cast. No browser feature can take those copies back.

The indicator and **Stop casting** remain available after switching tabs. Closing or navigating the originating page, closing the window or losing the receiver ends the stream. The browser keeps a short, in-memory buffer of encrypted packets for retransmission. It does not save recordings or send media through an external relay.

### When a site asks to cast

A secure top-level page can open the chooser after an action such as a click. A website presentation loads a separate page from that site in a temporary session after you select a receiver. It has no Profile cookies or permissions. The site's original page and presentation can exchange text and binary messages. This connection never gives the site your desktop, receiver addresses or a list of device names. Selecting **Cast tab** or **Cast screen** in Sources instead starts browser mirroring and declines the site's request.

## Local documents

**File → Save Page As** (⇧⌘S) writes the chosen page to disk and lists it in Downloads. The Mac panel offers **Webpage, Complete** (HTML and a nearby folder), **Webpage, Single File** (MHTML) and **Webpage, HTML Only**. Keep the companion folder beside the HTML. A newer save uses a numbered folder if the original folder already exists. On other platforms use `.html`, `.mhtml` or `.htm` respectively.

The offline viewer opens Chromium’s single-file archives (.mhtml or .mht), including the images, fonts and stylesheets they contain. It skips scripts and embedded frames. Links open only when clicked. The viewer accepts up to 96 MiB and 8,192 parts, with at most 20 MiB per HTML or CSS part. A page that depends on a live application may look different or lose interactivity.

For a Complete save with a resource folder, the browser records the folder identity, member names and file metadata with its download in the local Library. Only the Profile that saved the page can use this record. The viewer checks the selected HTML file and its original folder, skips replaced or changed resources, ignores extra files and uses the same offline restrictions. Moving a pair on the same volume can preserve the association. Copying, editing or renaming files can break it. Forgetting the download or deleting its Profile removes the record. A subsequent Open File without that record uses the ordinary single-document rules below. Use Single File for a portable offline copy.

A saved page can contain private text, addresses and pictures from the site. Anyone with access to the files can read them. In a private window, the file remains on disk when the window closes. A local document uses its original format when copied.

Opening a document through Finder, a drop on the browser interface or the native file picker gives the browser access to that file. A path typed or pasted in the Command Bar is a starting location for the picker. You still choose the file. The browser skips hidden filenames, links, directories and unknown file extensions. A file replaced by another one needs a new selection. This also applies to editors that replace the file on every save.

Each document opens in a sandboxed, in-memory Chromium session. Its address inside the page includes a random identifier and its filename. Self-contained HTML can run inline scripts. The session blocks requests for other files and network resources, denies device and screen permissions, and has no Profile cookies or extensions. Clicking an HTTP or HTTPS link opens it separately in the current Profile. Use a local web server to preview a site that needs separate scripts, images or styles. Verify the source before opening an unfamiliar document.

Regular tabs and their archives retain filenames and identifiers. To reopen a document, the browser keeps the path and file identity in the local Profile’s Library database. It removes unused entries on a clean startup when neither a tab nor an archived item needs them. Deleting the Profile clears its entries. Incognito keeps its records in memory. A file tab does not enter browsing history, exported bookmarks or Sidebar Sync. The address field can display the actual path. **Copy URL** and **Copy URL as Markdown** put the file address on your clipboard, where it can include your local account name.

## Media in the Library

The app keeps the last Library section and the Auto-Archive introduction flag in this Mac’s Library database. The Arc preferences step can restore those two choices. It ignores Media folder approvals. Opening the Library in a Blank or Incognito window leaves your regular window’s choice alone.

Local files start off. **Library → Media → Show Media** lets the app list images and videos in the selected folders on this computer and watch for changes. **Choose Folders…** lets you change the sources first. The × on the introduction hides the card for this launch without scanning or enabling any folders. Choose **Learn more** to return to the introduction. This setting applies to regular and Blank windows across Profiles. Incognito and Little Arc cannot request the list. Arc Captures saved within the browser remain specific to each Profile.

- **Documents**, **Desktop** and **Downloads** refer to the system folders. The app skips subfolders, hidden names, symbolic links, hard links and executable files. macOS can ask for access. Supported previews depend on installed codecs.
- **Screenshots** looks for the Mac screen-capture mark in those three folders and in the system screenshot location, independently of the switches for ordinary pictures. Hovering over Library includes marked files less than a day old. Turning off Screenshots removes them from Media and the hover list.
- The interface gets filenames, dates and temporary references. The browser streams previews locally in the interface session. Dragging a file to a site or sharing it with another app can give that destination the file.
- Right-click **Media → Hide Media** to turn off the folder watches and invalidate local previews. **Hide from Arc** on one file leaves it in place. **Show Hidden Media** clears the list of hidden items. **Move to Trash** asks for confirmation and moves the original.

The app stores switches and hashes for hidden file identities in `Media.json`. It keeps file locations in memory. Sync excludes these preferences and local files.

## Download actions

Clicking a downloaded PNG, JPEG, GIF, WebP, AVIF or HEIF image opens a local preview. The arrows stay within the same Profile and the filtered set of loaded downloads. The browser checks the saved file version and image signature before reading it. A changed or missing file, a symbolic link or a record imported from Arc cannot supply a preview. The interface releases its temporary image URL when you change images or close the viewer. The Mac can draw small thumbnails from the same files for the list. Neither action enables access to Media folders.

The viewer can open an image in Preview or a video in QuickTime Player on your Mac. Open from the file menu continues to use the default app. Only the image types listed above have in-place previews from Downloads. Some very large files and formats that need a native decoder may have no preview on other systems.

**Automatic downloads** governs additional files from a site after the first download. A request may have already reached the server when this question appears. Chromium pauses those transfers and can buffer files in private system temporary directories. Approved transfers keep the original response. Declining, moving the page to another window or leaving while the prompt is open cancels the pending requests and discards their temporary files. Like other system temporary files, they can remain after an abrupt crash. The browser’s own Save As command has its own file picker.

Quitting with a live or paused transfer asks whether to keep browsing. Closing an Incognito window asks about its own transfers. A cancelled quit, including a site asking you to stay, leaves downloads alone. Regular downloads can keep running after you close their window on Mac.

**Open when done** is a one-time choice for an individual document or media download. It clears on a second click, cancellation, failure, closing the requesting window or a restart. Arc Rebuilt keeps the selected filename instead of using Tidy Downloads for that transfer. The browser checks the file name, identity and executable bits before asking the system to open it. Applications, archives, scripts and installers are ineligible.

The sidebar tray and Library use the same file menu. **Copy** puts a file reference on the Mac clipboard for Finder. Option-click that command to copy the download link instead. Other platforms copy the path. **Hide from Arc** removes the history entry and leaves the file in place. Imported entries stay disconnected until you choose files and folders.

**Reconnect Downloads…** checks only the chosen folder’s top level for the selected Profile. The browser reads file contents locally to compare a saved checksum only when the name and size already match. If Arc saved no checksum, a folder match requires a modification time within two seconds of completion and a separate review. **Locate Download…** allows you to choose one file and confirm a match without a checksum or timestamp. Both workflows skip links, executable files, ambiguous folder matches and files whose contents disagree with a saved checksum. Neither runs during the initial import. No file is moved or uploaded.

Confirmed links store a local path and file identity in download history. That lets the Library and recent downloads tray show the file. The browser checks the file again before opening it. For file types outside the supported media and document list, clicking reveals the file instead. **Disconnect File** removes the saved path and identity. Reconnected downloads cannot be moved to the Trash from this menu and stay hidden from extensions using the downloads API.

New downloads and saved pages record the device, file number, creation and modification times and size locally. **Move to Trash** asks for confirmation, then checks that the original file still matches before asking the system to move it. This action is unavailable on older rows with no recorded identity. A saved page’s companion folder stays in place. The browser never permanently deletes a file if Trash is unavailable.

## Other items in Downloads

Right-click the Library icon and turn on **Show Recent Items from Downloads on Hover** to include items from other apps in this Profile’s hover list. This option starts off and works independently of Show Media. It uses the system Downloads folder, even if the browser saves to another location. macOS may ask for access. Incognito and Little Arc cannot use it.

While the list is active the app watches the folder, reads names and modification dates, and requests system icons for visible rows. It skips hidden names, links, incomplete Chromium downloads and folder contents. Files downloaded by other apps or other users of the same system account can appear. **Library → Downloads** continues to show the browser’s records.

**Remove from List** hides an outside item without changing it on disk. Right-click Library and choose **Show Hidden Downloads on Hover** to restore hidden items. The browser keeps this preference and hashes of hidden file identities locally. Switching off the option stops the watch and invalidates temporary references. Dragging an item into a website or another app gives that destination the item. For programs and unknown file types, clicking the name shows the item in the system file manager.

## Easels

Adding or pasting a web address on the canvas, including dropping a tab, asks the destination for its page title, description and preview artwork. The request uses the address without its fragment. The site can see the request, your IP address and any query parameters in that address. This lookup omits cookies and the referring page, follows no redirects and only fetches artwork on the same origin. A blocked or unavailable page still makes a usable card. Reopening a saved card does not repeat the lookup.

Importing an Easel reads object data and local pictures. It does not run the archive’s JavaScript, load websites, open embedded browsers or use links to existing media in your Profile. A loose `easel.json` can reference ordinary files inside its adjacent `images` directory. The importer checks paths and excludes symbolic links. New documents and pictures get fresh identifiers. The import limits are 128 MB per archive (also applied to the selected decompressed entries), 250 Easels, 2,048 selected files, 8 MB per JSON file and 20 MB per image. Large pictures are resampled to at most 3,200 pixels per side. A missing picture can leave a placeholder. Formatted text keeps up to 100,000 UTF-16 units and 4,096 ranges per object. Only standard headings, list markers, inline marks and HTTP or HTTPS links are supported. Text inside a formatted object is rendered as text, even if it looks like HTML.

An imported browser or video stays offline until you choose its button. **Browse in Easel** is also available on regular link cards and website captures in a normal window. One interactive card per window can run at a time. It uses a separate in-memory Chromium session with no extensions, saved Profile data or page bridge. Downloads, permission prompts, automatic pop-ups and redirects to a different origin are blocked. A page can still see your IP address and anything you enter.

YouTube and Vimeo players open using a recognized video ID. The YouTube WebView identifies the client by the Arc Rebuilt application ID. Playback depends on the publisher’s policies and network availability. Other providers keep their links. The arrow and links you follow outside the preview open normal tabs with your Profile. Switching away from the editor, closing the preview or pressing Escape inside the preview discards the temporary page. Returning to the board does not reopen it.

The ZIP of exported Easels includes each board’s text, artwork, link destinations, player addresses and capture source URLs. The offline web view is a rendered image with clickable links. Anyone with the archive can read the data. Review the contents before sharing.

Copying an object writes a picture, address or text to the system clipboard. An accompanying random marker allows pasting the editable object into another Easel in the same Profile while the app is running. Other apps can read the ordinary clipboard content. Image files saved in an Easel live under `Captures` in the application data directory.

### Portrait Mode

**Use Desktop Wallpaper** asks macOS for the desktop picture on the focused window's display. The app checks for a regular local image and reads a still frame for the preview and capture. It does not take a screenshot of your desktop. It strips file metadata, keeps the image in memory and remembers the background preference. Future Portrait previews use the current picture until you change that preference. The picture becomes visible around the page when you copy or save the result. The Space theme fills the background on Linux or if a still image is unavailable.

### Live captures

A cropped, element or visible-page capture keeps the page address, viewport, scroll position and rectangle with its original image. **Show Live Website** asks for confirmation once per open editor. A live card opens the original web address in a sandboxed Chromium page with separate in-memory storage, muted sound, blocked downloads and device access denied. The site and its subresources can see your IP address and ordinary web requests. The card does not share your Profile’s cookies, saved sign-ins or extensions. Some sites may look different, require sign-in or refuse to load.

Select a card and click it to interact. A link opens in a normal tab, which uses your Profile. The browser limits a window to four simultaneous live cards. Switching away from the Easel discards the live session. Returning to the still-open editor can load the site again. Choose **Show Screenshot** to stop. Restarting the app, opening an imported collection or viewing an export starts with the saved image. A full-page capture has no single viewport and stays a picture.

## Shared links

**Share Quote** builds a text-fragment link, formatted quotation and PNG card on your device and writes them to the clipboard. The URL includes words from your selection, even in plain text. Anyone with the link can read those words. The recipient’s app decides which clipboard format to use. This build has no hosted preview service. Turn off the button under **Settings → Advanced → Enable Shared Quotes**.

A single-page Share submenu on a Mac uses the system share menu. For a group of tabs, the share sheet builds a snapshot locally. It includes the website addresses, labels, folders and split orientations. A pin contributes its pinned destination. Internal pages, Notes, Easels, Favorites from outside the selection, site data, and history are excluded. URLs themselves can contain sensitive information, including access tokens. Review the list before copying.

The group link embeds this data in the address. It is an unencrypted, URL-safe encoding of a JSON document under `arc://share/#`. There is no server or revocation mechanism. Pasting the link into Arc Rebuilt displays its contents without loading the websites. Adding them to the sidebar generates fresh IDs and sleeping tabs. The HTML option produces a standalone document with escaped labels, a restrictive content security policy and ordinary web links.

## Page translation

Language detection uses the page’s declared language or a local sample of text. It does not contact a service. Choose **Translation Available** in the address field, the translation icon in the toolbar, or **Translate to…** in the page menu to start. Arc Rebuilt downloads missing language files from [Mozilla’s public model registry](https://github.com/mozilla/translations) on `storage.googleapis.com` without Profile cookies. The storage provider can see your network address and the requested language files. Page text, its URL and the words you select are not sent for translation. The page itself can observe changes to its text.

For **Translate Selection**, the browser uses the actual text selected in a web page. It detects the language of that passage locally and can fall back to the displayed page language. The panel retains the selection until you dismiss it, change tabs or navigate. Copying a result puts it on the system clipboard. Language choices in this panel leave your Profile preferences unchanged. Editable fields do not offer this action. Selections above 5,000 characters offer full-page translation instead.

You can opt into automatic translation for specific languages per Profile. The active document can then cause a model download when the browser has focus. Automatic translation waits for you to bring a background tab forward. It stays off in Incognito. Pairs imported from Arc wait for you to select **Enable** under **More Settings → Languages**. Site and language exclusions take precedence. You can still translate manually from the page menu.

A local WebAssembly worker translates text in the main document. It skips form controls, editable fields, code and text marked as untranslatable. **Use Original** puts the original text back wherever the site has left the translation in place. Subframes, text inside images, some dynamic layouts and text divided across many elements may be untranslated or incomplete.

Downloaded files are checked against their published length and SHA-256 digest before use, including on cache hits. Regular windows share the files under `Translation Models` in the application directory. Incognito may read installed packs but keeps new ones in memory. In **More Settings → Languages**, remove language files, select the target language or reset the list of sites where you suppressed the prompt. **Settings → Advanced → Reset Translated-site Prompts** clears automatic rules, suggested pairs and exclusions across all Profiles. It preserves target languages, downloaded files and the **Offer to translate pages** switch.

## GitHub Live Folders

Creating a Live Folder explicitly enables a public GitHub search. The browser sends the username, optional repository and optional team slug to `api.github.com`. It requests up to 100 open pull requests per selected filter and keeps the most recently updated 100 unique entries. The active browser checks roughly every five minutes. Results can be incomplete if a search exceeds its limit. Hovering a pull request with folder previews enabled can request the public pull request, the checks for its head commit and up to 100 public reviews. GitHub's unauthenticated rate limits apply. The browser sends no login cookies or API tokens. Private repositories and private team membership are unavailable.

For the hover card, the main process keeps a short-lived summary of reviewer names, decisions, numeric review links, file and comment counts and check results. Review bodies and API links do not enter the sidebar. The next hover can reuse a summary for up to two minutes unless the search reports a change. If the review history spans more than one page, the card links to GitHub for the full history. Opening that page or another link in the card uses the current browser Profile, including any GitHub sign-in in that Profile. The Live Folder never submits a review or changes a pull request.

The folder keeps the search terms and the displayed entries in your local sidebar. Right-click the folder and choose **Repositories** to hide a project. Hidden repository names and their most recent results are saved locally, so you can show them again while offline. This choice applies to the automatic rows in that folder. It does not change the search sent to GitHub. Open, renamed and customized tabs stay in place. An automatic entry does not open its website until you select the tab. Refreshing a Live Folder can remove an unmodified, sleeping entry that no longer matches. Manually pinned pages and open documents stay put. To stop these requests, right-click the folder, choose **Edit Live Folder…**, then **Stop updates and keep tabs**. Duplicating the folder makes a static copy. Workspace imports do not activate a remote feed.

Deleting a GitHub Live Folder stops its requests and remembers the last folder name, search terms and hidden repositories in that Space for the same Profile. To review them, right-click the sidebar and choose **Live Folders → GitHub**. **Restore Live Folder** starts a new search using the settings you approve. **Forget previous settings** clears the saved form. Tabs that were in a deleted folder are in the Archive until removed or expired.

## Page menu searches

The selected-text search command uses your Profile’s search engine. **Search Google for Image** sends the image URL to Google Lens when selected. Images, video frames and image captures are copied or saved locally. For cross-origin images that can’t be decoded directly, a copy can include only the currently visible portion, including anything covering it.

## Sidebar sync

**Settings → Account → Sync Sidebar** connects Arc Rebuilt on this computer to a folder you choose. It starts off. Your file provider, such as iCloud Drive or Dropbox, handles transport. Keep the folder available offline. Wait for it to reach the second computer before connecting there. If you see a _new_ Recovery Card when joining, cancel and check that you selected the same folder and that all files have arrived.

- Each computer shares the names, order, icons and colors of Spaces, folders, pinned web addresses and open Today tabs, including titles, splits and full URLs. A URL can contain search terms, invite tokens or private fragments. Navigating away from the saved location of a pin keeps the visited address local to that computer.
- Favorites, Profiles, permissions, page history, cookies, saved credentials, private windows, notes, Easels, Boosts, GitHub Live Folders and embedded document state stay local. The receiving computer assigns new Spaces to its first Profile. Opening a link there uses that Profile’s cookies. Check Profile assignments before opening sensitive links.
- Each computer keeps its own encrypted file in `Arc Rebuilt Sync`. When two people or devices change the same item offline, one edit can win. The app resolves content and position independently by revision number, breaking ties with a random device identifier. Deletions leave markers. Devices that have been offline can still hold older copies. Two independently imported collections can contain duplicates.
- When a computer receives a newer version of a Today tab, that tab gets a new local Auto-Archive interval, even if its address is unchanged. Ordinary polling and reordering do not reset the interval. Restoring a tab between syncs counts as an edit. If one computer automatically archives a tab while another restores, edits or pins the same version, the deliberate change takes priority. The archived copy can still be opened separately. Activation times and Archive entry IDs stay on the computer where they were recorded.
- Local edits and file notifications can update the sidebar in the background. While a regular browser or Settings window has focus, the app also checks the folder after 12 seconds without an inspection, in case the provider missed a notification. Background windows, screen lock and sleep stop that timer. After one minute of system inactivity, the timer checks for activity once per minute without reading the folder.
- When a change would interrupt loaded pages, sync waits. Open **Manage… → Review Changes…** to see the affected titles and sites. Save your work before applying. Cancel keeps the pages open and leaves changes pending. **Pause** stops this computer from sending and receiving edits. On resume, local changes, including restored backups, can propagate to other devices.
- **Turn Off…** disconnects this computer. Its sidebar, existing backups and the files in your shared folder stay in place. The device count includes files left by disconnected computers. Removing a Profile or clearing history cannot erase data held by offline devices or earlier file versions retained by your provider. To start over with a fresh key, disconnect all copies, choose a different empty parent folder and store the new card separately.

### Protect your Recovery Card

Anyone with the phrase and the folder can read and modify the synced data. Store the card securely outside the folder. The PNG contains the complete phrase in clear text. Copying it can also expose it to clipboard history, handoff services and other apps. While unlocked, **Manage… → View Card…** can display it again. There is no password reset or recovery service. This phrase is independent of Arc’s original service and the local password manager.

The Recovery Phrase encodes 32 random bytes and a transcription checksum. Each file uses AES-256-GCM with a fresh random nonce and authenticated file purpose. The folder provider sees filenames, sizes, timestamps and activity. Encryption alone cannot prevent rollback or loss of files. The app rejects corrupt data, unexpected file types and folders above its limits of 64 device files, 64 MiB combined or 16 MiB per file. It cannot verify that every offline device has sent all changes.

`Sidebar Sync.json` keeps the folder path and device identifiers. If you choose to remember the key, this file also holds the system-encrypted phrase. When secure OS storage is unavailable, enter the phrase after each restart. The device’s sync checkpoint is encrypted. The ordinary workspace and local backups are still readable by your local account. This independent implementation has not had an external security audit. Use disposable data to evaluate it.

## Sidebar backups

**Help → Restore Data** manages dated copies in `Sidebar Backups` under Arc Rebuilt’s data folder. They include open and pinned URLs, titles, favicons, Favorites, splits, Spaces, themes and folder metadata. They can reveal sensitive links. They exclude site permissions, cookies, Boosts, archived tabs, document bodies, downloads and browsing history. A Note or Easel link in a backup needs the original document to still exist.

After setup, the app takes a checkpoint at startup or on a sidebar save, at most once every 30 minutes. It retains the most recent 24 within a week, then up to one per UTC day for the rest of that week. It also keeps the last ten **Before Restore** copies and ten **Before Sync** copies from incoming changes. **Save Backup** copies stay until you remove them. Removing a Profile deletes dated copies that include it. Clearing history or the Archive leaves dated copies in place. To delete one, select it in Restore Data, click the trash can and confirm.

Restoring a local backup closes regular tabs and Peeks across regular windows. It keeps current site permissions and does not re-enable a deleted GitHub Live Folder. Link rules targeting a Space that goes away are removed. Page history, form state, scroll positions and window layouts are outside the backup. **Import from File…** lets you add selected Spaces as sleeping tabs with fresh identifiers. The importer reads web links only and never loads executable Boosts or other preferences from the file.

## Extensions

The browser can load compatible Manifest V3 extensions from the Chrome Web Store and local developer folders. Electron implements a subset of Chrome's APIs. An extension can install successfully and still have missing features. Automatic updates are off by default. Only load code you trust, including the contents of any folder you choose to load unpacked. The browser reads that folder again when you restart or re-enable the extension.

In **Manage Extensions**, open **Details** to inspect permissions and site patterns. A right-click on the extension's icon also shows its requested access to the current site. These are read-only descriptions of manifest requests. Electron does not implement Chrome’s controls for withholding individual site permissions. Keyboard shortcuts apply inside the browser and are saved per Profile.

Extensions can see live browser tabs in their own Profile across Spaces and windows. A split has one tab ID per running pane. The list excludes sleeping sidebar links, files and private windows. Extensions can see which live tabs are selected and change the selection. Highlighting one pane selects its split. A selection can include Favorites and rows from one Space at a time. A request to close a pane or window goes through the browser's unsaved-changes checks. Extension-created windows are standalone windows with the normal address controls, even for popup requests. An extension can close a standalone window in its own Profile. It cannot close a shared browser window through `windows.remove`.

Extension options use the installed extension’s own Profile. **Options**, **Extension options** and requests from the extension use its declared settings page. An extension that requests a tab gets one tab across the Profile’s Spaces. An extension that requests embedded settings opens in a separate settings window. The sidebar saves a reference by extension ID. Query parameters and fragments from the live settings page stay out of that address. An extension can still put private information in its own title.

An extension page or background worker can use `tabs.create` or `windows.create` to open an HTML document shipped with that extension. It can update and duplicate its own package tabs. Each opening gets a different random sidebar reference, even if the filename is the same. The Profile’s local database keeps the last 512 references and the corresponding paths inside the package. Removing an extension from Manage Extensions clears its references. The running page gets the requested query and fragment. The reference and the database entry omit both. A reload of a live tab can keep its current address, while a restart restores the original file without the route. Extensions that can inspect live tabs can still see the current URL.

Automatic zoom normally changes the saved zoom for that host in the current Profile. An extension can also choose temporary per-tab zoom, handle scaling itself, or lock zoom to the Profile default. These choices live with the running tab. A full navigation releases manual or isolated zoom. Disabling the extension also releases its lock.

An extension with the `contextMenus` permission can add commands to the page and extension icon menus in its Profile. When you select one on a page, the extension can receive the page and frame addresses, the selected text and the link or media address under the pointer. The click supplies those details even if the extension has no general permission to read tabs. For extensions with a Manifest V3 background worker, the browser saves menu definitions and checkmarks locally. Uninstalling the extension removes those registrations.

A Manifest V3 extension with the `sidePanel` permission can display one of its packaged pages beside the website. Opening a panel through the API requires a recent action in the same window for that extension and current page. The panel runs in the extension’s Profile and keeps that extension’s own permissions. Opening it does not add access to the site. Web links open as browser tabs. Switching tabs or Profiles may hide a panel without stopping its scripts. A panel attached to a live tab moves with that tab between windows in the same Profile. A window-wide panel stays in its own window. To end that panel, switch back and close it. The panel’s preferred width and whether the extension opens it on an icon click can survive a restart. Unsaved content inside it may be lost when closing, moving a tab to another window, disabling the extension or quitting.

**Allow access to most visited sites** shares up to ten web addresses and page titles with an extension that requests `topSites`. You can enable it in **Manage Extensions → Details**. The browser ranks typed and bookmarked pages from the last 90 days in this Profile, including imported visits. The address can include a search or other private details. Choose extensions you trust. This setting starts off, is independent of browsing history access and gives no visit counts, dates or editing rights. Turning it off stops new requests. Removing the extension forgets your choice.

**Allow access to browsing history** is off for each extension in each Profile, including extensions installed after a switch. To enable it, open **Manage Extensions → Details** on an extension that requests the `history` permission. This lets its extension pages and background worker read web addresses, titles, visit counts, dates and how pages were opened. It includes imported visits. A permitted extension can also learn about new visits and removed addresses. Extensions can send what they read to their own services. Turning access off stops further queries and events. It cannot retract data already shared.

The browser asks separately for each addition or deletion, even when the extension can read history. Check the extension, Profile and address or time range before accepting. A deletion also clears related navigation snapshots and completion choices. **Delete All History** includes imported visits in this Profile. You can cancel with Escape. Disabling an extension pauses its access. Removing it forgets the grant. A package that moves to a different folder needs approval again.

A loaded extension that declares the required `downloads` permission can observe new HTTP and HTTPS transfers in its own Profile. It can read the final URL, filename, media type, byte counts, times and transfer status. Download managers can also request 16 or 32 pixel icons by download ID. The browser selects artwork by file type. A custom icon or a Quick Look thumbnail can reveal the contents of a file and stays private. The browser withholds the local folder, page referrer, private and imported records, and manually saved pages. A search covers up to 500 recent records. An exact numeric download ID also works for an older entry. The extension may pause, resume or cancel a transfer and remove an individual finished or cancelled entry by ID. Removing the entry leaves the file on disk. A download ID grants no ability to open or delete a file.

An extension with that permission can request an HTTPS download in its active Profile. Localhost and loopback can also use HTTP. A native Save dialog names the requesting extension and the source. It appears before the request even if you normally skip the chooser. The browser uses that Profile’s network session, which can include cookies for the site. The extension can suggest one filename. It cannot provide a folder, headers, a request body or silent overwrite instructions. Arc Rebuilt checks the origin again before accepting the response and stages the file privately until it can publish it to the destination you chose. A redirect to a different origin cannot supply the file. The requesting extension’s name and ID stay with the transfer record, visible to download managers in that Profile.

For a store extension, **Details → Check for updates** checks just that extension. **Automatic updates** checks it when you turn the switch on, then every six hours while the Profile is in use, with a one-hour retry after a failed check. Disabled extensions pause until enabled again. Choices, last check times, versions and results stay in the local Profile. Removing an extension forgets its update record. **Developer mode → Update** reloads enabled developer folders and checks all enabled store extensions. Automatic checks never reload developer folders.

Update checks send the extension ID, its version and the Chromium version to `clients2.google.com/service/update2/crx` without your Profile’s cookies. A worker verifies a newer CRX3 package against the key matching its extension ID. A version from the same publisher can change how it uses existing access. Automatic updates allow such changes. A version with new permissions, site patterns or changes to script scope waits for **Review update**. A manual check retrieves and verifies the current package again before asking. Cancel leaves the installed version in place. If Chromium fails to load the new version, the browser attempts to restore the previous package.

**Pack extension** works locally with Manifest V3 folders up to 64 MB. It saves a signed `.crx` and, unless you chose an existing key, a new private `.pem` next to it. Keep that key private and backed up for future versions. Check the source folder for secrets before sharing the package. The packer skips hidden files and common key formats and rejects symbolic links.

Disabling an extension removes its buttons and stops loading it for that Profile. Reload any open pages to discard changes an extension has already made. Pin order, installed files and extension data remain available. The local library remembers extension IDs, paths and display details, including those of disabled extensions. Removal deletes the installed store package or forgets a developer folder. Your original developer files stay on disk. Removal does not guarantee erasure of all site data or data that an extension sent elsewhere.

## Saved passwords and cards

**More Settings → Autofill and passwords** has separate controls for usernames and passwords, payment methods and addresses. Each switch governs which right-click actions appear in that Profile. Turning one off leaves the saved entries alone. Switching from Arc with settings selected respects the address and payment autofill opt-outs in Chromium preferences.

The **Manage Passwords** command opens `arc://password-manager/passwords`. Opening or restoring this page does not open the protected window. When you select **Open Password Manager**, the main process checks the active page, Space, Profile and focused browser window. Only the result of the request to show the window returns to the tab. The same applies to the manage buttons at `arc://settings/payments` and `arc://settings/addresses`.

**Settings → Profiles → Passwords** and **Credit Cards** manage entries you add here. This is development software without a security audit. Use sample entries when testing. Choose a new passphrase of at least 12 characters for each Profile. Keep it somewhere safe. There’s no reset or online recovery. This browser never imports site cookies or payment information.

**Import Passwords** in the switch receipt or **Import CSV** in the Passwords manager opens a separate file picker for a password export. CSV files are plaintext. Keep them private and remove temporary copies and Trash contents after verification. No one needs your CSV to provide support. The importer accepts UTF-8 Arc or Chromium exports with `url`, `username`, `password` and an optional `note`. HTTPS logins are stored by exact origin. Paths, queries and fragments are discarded. The preview reports duplicates, unsupported entries and conflicts without displaying passwords. Rejecting a review or locking the manager leaves existing entries intact. It accepts a file up to 12 MB and 50,000 rows. The complete vault must fit within 4 MB before encryption.

**Menu → Addresses** in that same window supports local address fields. To import, explicitly select the matching Profile’s `Web Data` file from a closed copy of Arc. The reader selects supported address tokens for local records only, excluding synced account records, payment tables and general form history. It recognizes current and legacy local address tables, up to 2,000 local records and 50,000 selected tokens. Names, organization, address lines, locality, region, postal code, country code, phone and email can be stored. Check the preview and confirm before saving. Neither a password export nor contact fields are part of the initial folder review.

The app encrypts this Profile’s entries together in the local Library database. It uses scrypt with a random 16-byte salt, N = 131072, r = 8 and p = 1 to derive a 256-bit key. Each save uses AES-256-GCM with a fresh random 12-byte nonce, a 16-byte tag and the format and Profile ID as associated data. The passphrase stays out of the Library. Website names, usernames, notes, contact information, card numbers, expiration dates and nicknames are inside the encrypted record. The app never requests a card security code. Deleting a Profile deletes the corresponding record. Copies in disk backups may remain.

The manager uses a separate, sandboxed window without network traffic or extensions. It locks when the window loses focus, on a screen lock or suspend event and after three minutes without interaction. Lists show sites and usernames, address summaries or the card nickname and last four digits. Opening an entry for editing loads its full contents into the window. The value stays masked until you choose Show. Revealing, copying or filling sensitive data may expose it to other software or people with access to your screen. Encryption protects data at rest. It cannot protect a compromised computer or guarantee erasure from memory, operating system backups, swap or crash dumps.

In a regular tab, right-click a supported field and choose **Select password**, **Fill Username…** or the matching address or payment field. Unlock and choose an entry. Check the displayed origin and confirm the field to fill. Logins must match the exact HTTPS origin, including the port. For addresses and cards, you decide which site should receive the selected value. A site and its scripts can read a value once filled. Never confirm on an unfamiliar site.

This action only supports a visible top-level field on a secure page. Usernames, address and card fields must have the corresponding HTML autocomplete attribute. Third-party payment frames and many custom widgets won’t offer it. The picker checks the target again, fills one field and leaves submission to you. It doesn’t put the value on your clipboard. The page can still react to input, submit a form or change fields on its own.

## Task Manager

Task Manager reads the operating system process ID, resident memory and CPU counters reported by Electron. Shared memory may appear in several rows. Tab titles, icons and end actions are scoped to the current workspace. Processes belonging to other workspaces can appear without tab details. The window stores display preferences and its last frame. It doesn’t save the search or a log of tasks.

The Network estimate counts the declared sizes of completed HTTP responses over roughly two seconds, excluding cached responses. It misses uploads, ongoing streams and responses without a content length. Counters contain byte counts and timing only. The observer detaches within four seconds of the last refresh. These measurements stay on the device.

**End Task** can discard unsaved edits and interrupt playback or calls. A tab needs its own renderer to be ended this way. The process ID, creation time, page identity and ownership are checked again when you click. The sidebar item and its committed navigation history remain available for Reload.

## Inactive tabs

Leaving a tab hides its page and lets Chromium pause animation frames and limit timers in the background. The browser asks Chromium to keep the page hidden when it updates a tab preview. Audio can keep playing.

Memory Saver in More Settings → Performance unloads inactive pages while leaving their tabs in the sidebar. It starts at 30 minutes. Active pages, playback, calls, shared screens, parked previews and edited forms are protected. Several frequently updated apps stay live, including Notion, Slack workspaces, Google documents, Gmail, Outlook, Linear and some messaging sites. A live page can still run scripts and use the network. Close it to stop that document.

An extension can ask Memory Saver to keep one running tab in memory. This choice follows the tab into another window and ends when the extension releases it or is disabled. Your Auto-Archive timer, manual closes and the site exception list still work independently. Extensions can also tell when Chromium has frozen a busy background page.

Each Profile has its own **Always keep these sites active** list. The picker shows hostnames from open web pages in the Profile across regular windows. No site needs to be contacted to build the list. Manual entries can include a scheme, port, path prefix or query. The full rule is saved in the sidebar, so omit private query values. An exception keeps a live page out of Memory Saver and resumes it if frozen. It does not open a sleeping link, change Chromium’s normal background timer limits or prevent Auto-Archive.

With Memory Saver on, a background tab that keeps using most of a CPU core can pause before the idle deadline. The browser asks Chromium to freeze the page in memory. Selecting the tab resumes it. A site may need to reconnect to a server. Turning off Memory Saver also resumes paused tabs. No process samples are saved. The browser skips active downloads, captured pages, pages open in Developer Tools and any process it cannot attribute to a single tab.

Auto-Archive follows the separate timer in Settings → Profiles. Pin a tab to keep it in the sidebar past that timer. Reloading a discarded page can reset in-page state.

### Little Arc site preferences

When you choose a different Profile in Little Arc's address field and confirm, future links from other apps for that host can use the new Profile. The choice stays in the local Library. The matching key uses SHA-256 of the host without the leading `www.` and does not include a path, port or query. This hash is not encryption and a guessed site can be checked against it. Opening a link alone does not record a preference. To replace it, choose another Profile for that site. Deleting a Profile clears its choices.

The Profile change starts a new page with that Profile's own cookies, extensions, search engine and site settings. On the first history entry the app reopens the original address, which may redirect to sign-in again. On a later entry it opens the current address. The switch does not copy forms, site storage, cookies or session history across Profiles.

### Shared Boosts

On a boosted page, search for **Share Boost**. You can also right-click an entry in Library → Boosts. A link contains a fixed copy of the site name, design, optional creator name and drawing, and the optional screenshot crop. Check the preview for private information. The link can include the name of a font from an imported Boost, selected static CSS and Zaps. Font files stay on the device. Unsupported rules are left out with a notice. A Boost containing JavaScript cannot be shared.

No upload is required. The entire link goes to the clipboard. People who receive it can see its contents, and copies can persist in tabs, archives and backups. You cannot revoke a copy. Paste it into the Command Bar in a regular Arc Rebuilt window. Before choosing **Add Boost**, verify the site and review the changes. Names, signatures and screenshots are unverified. Only this Profile switches to the new design. The previously active Boost stays in your Library.
