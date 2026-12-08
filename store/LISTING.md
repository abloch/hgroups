# Chrome Web Store listing

Everything to paste into the Developer Dashboard (https://chrome.google.com/webstore/devconsole).
Package: `make extension-zip` creates `dist/hgroups-extension-<version>.zip`.
Screenshots: `store/screenshots/` (regenerate with `node store/screenshots.mjs`).

## Store listing tab

**Name** (from manifest, 38 characters): hgroups: tab groups from your terminal

**Summary** (from manifest.description, max 132): Companion for the hgroups command-line tool (required): list, search, group, sort and close tabs from your terminal.

**Category:** Productivity (Developer Tools is also reasonable)
**Language:** English
**Visibility:** Public (searchable in the store). Set under the Distribution tab. Regions: all regions, or restrict if you prefer.

**Detailed description**

```
IMPORTANT: this extension does nothing on its own. It is the browser half of "hgroups", a free open-source command-line tool, and only works once you have installed that tool on your computer (Node.js 20 or newer; macOS tested, Linux should work). Install instructions: https://github.com/abloch/hgroups

hgroups lets you manage the browser you already use from the terminal: list, search, group, sort and close your tabs, with no remote-debugging flag and no browser restart. This extension is the bridge. It has no buttons, popup or settings; after installing it, run "hgroups status" in a terminal and it should say "extension: connected".

WHAT YOU CAN DO FROM THE TERMINAL
• See every window, tab group and tab as a tree (or as JSON for scripts)
• Search tabs by text, /regex/, domain, group or window
• Create, rename, recolor, collapse, move and ungroup tab groups
• Open tabs into a group, move tabs between groups and windows, pin and unpin
• Organize automatically: group tabs by site, group by topic using your own rules file, sort tabs, remove duplicates
• Optional MCP server so an AI assistant you choose can inspect and organize your tabs

SAFE BY DEFAULT
• Anything that closes tabs shows exactly which tabs first and asks you to confirm
• --dry-run previews any change without touching your tabs
• Close commands need an explicit selector, so nothing closes "everything" by accident

PRIVATE
• Tab data only travels between this extension and the hgroups program on your own computer (127.0.0.1)
• No servers, no accounts, no analytics, no tracking
• Open source (MIT): https://github.com/abloch/hgroups

Works in Google Chrome and other Chromium browsers that support tab groups. Not affiliated with or endorsed by Google.
```

**Icon (128x128):** `extension/icons/icon-128.png` (also inside the package)
**Screenshots (1280x800):** upload in this order, with these captions in mind
1. `1-list.png`: every window, group and tab as a tree
2. `2-search.png`: search by text, domain or group
3. `3-organize.png`: preview and apply grouping by site
4. `4-safe-close.png`: closing previews first
5. `5-setup.png`: three-step setup
**Small promo tile (440x280):** `promo-small-440x280.png`
Marquee promo tile: not needed.
**Official URL / Homepage:** https://github.com/abloch/hgroups
**Support URL:** https://github.com/abloch/hgroups/issues

The screenshots are real output from the current CLI and daemon running against an in-memory
stand-in for the browser seeded with sample tabs (no personal tabs). The extension itself has no
UI, so there is no browser-window screenshot to show.

## Privacy tab

**Single purpose**
```
Let the hgroups command-line tool, which the user installs on their own computer, list, search, group, sort and close the user's browser tabs and tab groups.
```

**Permission justifications**

`tabs`
```
Needed to read the title and URL of open tabs (so the CLI can list and search them) and to open, move, pin and close tabs when the user runs those commands.
```
`tabGroups`
```
Needed to list tab groups and to rename, recolor, collapse and move them when the user runs the matching commands.
```
`alarms`
```
Manifest V3 service workers are stopped when idle. A 30-second alarm restarts the worker so it keeps listening for commands from the local hgroups program.
```
Host permission `http://127.0.0.1/*`
```
The extension polls the hgroups background program, which listens only on the loopback address 127.0.0.1 on the user's own computer, to receive commands and return results. No other host is contacted.
```

**Remote code:** No, I am not using remote code. (All code is in the package; the extension executes only a fixed allow-list of chrome.tabs, chrome.tabGroups and chrome.windows calls.)

**Data usage** (check only what applies, then certify all three statements)
- Web history: yes. URLs and titles of open tabs are read, but only sent to the local program on the user's own machine.
- Everything else: no.
- Certify: not sold to third parties; not used or transferred for unrelated purposes; not used for creditworthiness or lending.

**Privacy policy URL:** https://github.com/abloch/hgroups/blob/main/PRIVACY.md
(needs the repository public and this file pushed to `main`)

**Test instructions for the reviewer** (Privacy tab, "Test instructions"; the extension needs the CLI, so say how to try it)
```
The extension has no UI. It is the browser half of an open-source command-line tool and is only active when the tool's local program is running.

1. Install Node.js 20+, then: git clone https://github.com/abloch/hgroups && cd hgroups && make install PREFIX="$HOME/.local"  (or run directly: node bin/hgroups.js <command>)
2. Install this extension.
3. Run: hgroups status    -> "extension: connected"
4. Run: hgroups tabs      -> lists the open tabs and groups
5. Run: hgroups organize site --dry-run   -> previews grouping; nothing changes
6. Run: hgroups organize site             -> creates tab groups by site
The extension only talks to 127.0.0.1:47625 (see extension/background.js).
```

## Before you submit

- Public listings get a stricter, slower review than unlisted ones, and anyone can find and rate the extension. Because it is useless without the CLI, expect a few negative reviews from people who install it alone; the first line of the description is there to limit that.
- Do not use a name or imagery that suggests Google or another browser vendor made it (the current name does not).

- The repository must be public and `PRIVACY.md` pushed, or host the policy elsewhere and change the URL.
- The extension works only with the CLI, so the first line of the description must stay as written; reviewers reject extensions that do not make that clear.
- Bump `version` in `extension/manifest.json` for each new upload.
- First-time developer accounts pay a one-time US$5 registration fee and need 2-step verification.
