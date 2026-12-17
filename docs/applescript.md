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

The window lists tabs from the current Space first, then the other Spaces in sidebar order. Shared Favorites appear once. For a single Space, use `tabs of active space of front window`. A tab's `location` is `topApp`, `pinned` or `unpinned`. A split row represents its selected pane.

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

The dictionary covers the browser commands above. Complex AppleScript object expressions, inserting at a particular tab index and changing an existing window's mode are unsupported. Setting the window's index to 1 brings it to the front.
