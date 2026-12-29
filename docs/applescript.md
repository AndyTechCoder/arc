# AppleScript on macOS

The packaged **Arc Rebuilt.app** includes a dictionary for windows, Spaces and tabs. Choose **File → Open Dictionary** in Script Editor and select the app. In an existing Arc workflow, change the target to `application "Arc Rebuilt"`. Finish the browser's first-run setup before trying these examples.

## Find an open tab

```applescript
tell application "Arc Rebuilt"
    tell front window
        set matchingTabs to every tab whose URL contains "example.com"
        if (count of matchingTabs) > 0 then
            select item 1 of matchingTabs
        else
            make new tab with properties {URL:"https://example.com/"}
        end if
    end tell
end tell
```

The window lists tabs from the current Space first, then the other Spaces in sidebar order. Shared Favorites appear once. For a single Space, use `tabs of active space of front window`. A tab's `location` is `topApp`, `pinned` or `unpinned`. A split row represents its selected pane. If Personal and Work show different panes of the same split Favorite, asking for its URL by Space returns that Space’s choice. A reference through a window follows that window’s selection.

## Switch Spaces and open a page

```applescript
tell application "Arc Rebuilt"
    tell front window
        focus space "Work"
        set newPage to make new tab with properties {URL:"https://example.org/"}
        return {id of newPage, URL of newPage}
    end tell
end tell
```

You can also use `title of active tab of front window`, `loading of newPage`, `set URL of newPage to "https://example.net/"`, `go back newPage`, `go forward newPage`, `reload newPage`, `stop newPage` and `close newPage`. Closing a tab follows the browser’s ordinary rules for pinned pages and drafts. A website may still be loading when a command returns.

## Place tabs in the sidebar

```applescript
tell application "Arc Rebuilt"
    tell front window
        set adjacent to make new tab at after active tab with properties {URL:"https://example.net/"}
        set location of adjacent to "pinned"
    end tell
end tell
```

Use `before` or `after` a specific tab to keep the new tab beside it, including inside a folder or Today group. An explicit `location` in the properties must agree with the neighbor. Use `at end of tabs of active space` or `at beginning of tabs of active space` for the edges of Today. Set `location` to `"pinned"` or `"topApp"` to target the pinned section or the Profile's Favorites instead. The limit of 12 Favorites applies. Changing a location keeps the page running and can be undone in the browser.

## Read tabs in multiple windows

```applescript
tell application "Arc Rebuilt"
    return URL of every tab of every window
end tell
```

The result keeps a list of tabs for each window in front-to-back order. An Incognito window contributes an empty list. Use `title of every tab of every space of front window` for one list per Space. A Favorite shared by two Spaces appears in both of their lists, and only once in the window’s flat tab list.

## Reorder windows

```applescript
tell application "Arc Rebuilt"
    if (count of windows) > 1 then
        set windowID to id of front window
        set index of window id windowID to 2
        return index of window id windowID
    end if
end tell
```

Window positions count from 1 at the front. Use the window's ID to keep working with the same window after moving it. Setting an index outside the list returns error −1719. Settings and temporary panels don't occupy slots in the browser's window list.

## Open a separate window

```applescript
tell application "Arc Rebuilt"
    make new window with properties {incognito:true}
end tell
```

Use `make new window` for a regular window. Making a tab directly on the application opens Little Arc.

```applescript
tell application "Arc Rebuilt"
    make new tab with properties {URL:"https://example.com/"}
end tell
```

## Permissions and limits

macOS manages the sending app's permission under **Privacy & Security → Automation**. Only grant access to trusted apps. Browser scripts can see URLs and titles in ordinary windows, change tabs and navigate to websites. Incognito windows report their mode but hide their tabs and Spaces. Scripts may only supply HTTP or HTTPS addresses without embedded usernames or passwords.

**View → Developer → Allow JavaScript from Apple Events** is off at launch. Turning it on requires a separate confirmation and lets authorized apps run code on the selected, loaded website in a regular or Blank Window. Such code could read private page content or act with your signed-in permissions. Turn the switch off after use. Quitting resets it.

The dictionary covers the browser commands above. Replacing a tab with an insertion command, changing an existing window's mode and moving tabs between Profiles are unsupported. Little Arc and Blank Windows do not accept pins or Favorites.
