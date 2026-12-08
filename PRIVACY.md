# Privacy policy: hgroups browser extension

*Last updated: 2026-12-07*

The hgroups extension ("tab groups from your terminal") is a companion to the open-source
[hgroups command-line tool](https://github.com/abloch/hgroups). It lets the hgroups program that you
installed on your own computer list and organize your browser tabs and tab groups.

## What the extension accesses

To do what you ask on the command line, the extension can read and change your open tabs and
tab groups: tab titles, web addresses (URLs), group names and colors, window and position
information. It can also open, move, group, ungroup and close tabs when you run a command that
does so.

## Where that information goes

Only to your own computer. The extension talks to the hgroups background program on
`127.0.0.1` (the loopback address of your machine, port 47625). That traffic never leaves your
computer. The extension has no other network access.

- No data is sent to the developer or to any server on the internet.
- No analytics, advertising, tracking or crash reporting.
- The extension does not store tab data, and does not use cookies, page content or browsing history beyond the list of currently open tabs.
- Data is not sold, shared or used for any purpose other than carrying out the command you ran.

## Remote code

The extension runs no remote code. It runs a fixed list of browser tab, tab group and window
calls that is built into the extension; any request outside that list is refused.

## What the command-line tool does with the data

The `hgroups` program shows the results in your terminal. If you choose to connect it to an AI
assistant with `hgroups mcp`, the tab information the assistant requests is passed to that
assistant under that assistant's own privacy terms. That is entirely your choice and is off by
default.

## Contact

Questions or concerns: open an issue at https://github.com/abloch/hgroups/issues.
