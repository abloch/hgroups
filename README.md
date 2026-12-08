# hgroups

**Manage your browser's tabs and tab groups from the terminal.**

`hgroups` lists, searches, groups, sorts and closes tabs in a running Chromium-based browser
(built for Helium; Chrome works the same way). It works on the browser you already
use, with your tabs as they are right now. It needs no remote-debugging flag and no restart.

```console
$ hgroups tabs
Window 1 (4 tabs)
  [Work] group 3, blue, 2 tabs
      11 *  Pull request #42 · acme/api   https://github.com/acme/api/pull/42
      14    Sprint board                   https://acme.atlassian.net/jira/…
      12    Hacker News                    https://news.ycombinator.com/
      13    Inbox                          https://mail.google.com/

$ hgroups organize site --dry-run
new group "github" (window 1, blue): 3 tabs
dry run: nothing changed

$ hgroups tabs close --domain news.ycombinator.com
      12    Hacker News                    https://news.ycombinator.com/
Close 1 tab? [y/N]
```

*(Output above is illustrative.)*

## Features

- List tabs and groups as a tree per window, or as `--json` for scripts.
- Search by text, `/regex/`, domain, group or window.
- Create, rename, recolor, collapse, move and ungroup groups; open new tabs, optionally into a group.
- Move tabs between groups and windows.
- Organize automatically: group by site, group by topic (your own rules file), sort, remove duplicate tabs.
- Safe by default: anything that closes tabs shows a preview and asks first. `--dry-run` previews any change.
- MCP server (`hgroups mcp`) so AI assistants can inspect and organize your tabs, with closing restricted to tabs they name by id.
- Shell completion for bash and zsh, including your live group names and tab ids.

## Requirements

- Node.js 20 or newer
- A Chromium-based browser with tab groups (developed against Helium; Chrome uses the same extension APIs)
- macOS (developed and tested there); Linux should work but is untested

## Installation

```sh
git clone <this repository> helium-groups
cd helium-groups
sudo make install                          # installs to /usr/local
# or, without sudo:
make install PREFIX="$HOME/.local"         # make sure ~/.local/bin is on your PATH
# or with Homebrew's prefix:
make install PREFIX="$(brew --prefix)"
```

`/usr/bin` is intentionally not used: it is managed by the operating system (on macOS it is
read-only), and `/usr/local` is the standard place for locally installed programs.

`make install` puts the program in `$PREFIX/lib/hgroups`, links it to `$PREFIX/bin/hgroups`, and
installs the bash and zsh completion files. `make uninstall` removes everything. Override
`BINDIR`, `LIBDIR`, `BASH_COMPDIR`, `ZSH_COMPDIR` or `DESTDIR` for custom layouts or packaging.

Without installing, you can run it straight from the checkout: `node bin/hgroups.js <command>`
(or `npm link` to get an `hgroups` command).

### Load the browser extension (once)

The CLI talks to the browser through a small companion extension.

1. Run `hgroups extension` to print the extension folder.
2. Open `chrome://extensions` in your browser (Helium may show `helium://extensions`).
3. Turn on **Developer mode** and click **Load unpacked**, then choose that folder.
4. Run `hgroups status`. It should report `extension: connected`.

After updating hgroups, reload the extension on that page so it picks up new features.

### Shell completion

`make install` already puts the completion files where bash-completion and zsh look for them
(zsh needs that directory on `fpath` before `compinit`, which Homebrew's zsh setup does).
Or load it from your shell's startup file:

```sh
# ~/.bashrc
eval "$(hgroups completions bash)"

# ~/.zshrc (after compinit)
eval "$(hgroups completions zsh)"
```

It completes commands, flags, colors and, from the running browser, group names and tab ids.
Without a connected extension only the static parts complete.

## Usage

Run `hgroups --help` for the full list. Common tasks:

### Look at your tabs

```sh
hgroups list                 # tabs and groups, per window (same as `hgroups tabs`)
hgroups groups               # groups only
hgroups tabs search github   # text in title or URL
hgroups tabs --domain google.com --window current
hgroups tabs --group none    # tabs that are not in any group
hgroups tabs --json          # machine-readable
```

### Open tabs and create groups

```sh
hgroups tabs new example.com docs.example.com --group Work
hgroups group new Research arxiv.org scholar.google.com --color purple
hgroups group create Reading 12 14 --color red     # group existing tabs by id
```

### Rename, recolor and move

```sh
hgroups group rename Reading "To read"
hgroups group color "To read" cyan
hgroups tabs move 12 --to-group Work               # into a group
hgroups tabs move 12 --to-group none               # out of its group
hgroups tabs move 12 --window 2 --index 0          # to another window
hgroups group move Work --window 2
hgroups group collapse --all
```

Groups can be given by id or by (part of) their title. Tabs cannot be renamed: a tab's title
comes from its page and browsers offer no API to change it.

### Organize

```sh
hgroups organize site --dry-run          # group tabs by domain, preview first
hgroups organize site --min 3 --regroup
hgroups organize topic --rules ~/.config/helium-groups/topics.json
hgroups sort --by domain                 # groups first, then tabs; also title|url|accessed
hgroups tabs dedupe                      # close duplicate URLs, keeps one of each
```

Topic rules map a group name to patterns (plain text or `/regex/`) matched against title and URL:

```json
{
  "Work": ["github.com", "/jira/"],
  "News": { "match": ["bbc", "nytimes"], "color": "red" }
}
```

### Closing tabs

Closing always shows the affected tabs and asks. Use `--dry-run` to only preview and `--yes` to
skip the question. With no terminal (scripts, pipes) it refuses unless you pass `--yes`. Close
commands also need an explicit selector, so a bare `hgroups tabs close` never closes everything.

```sh
hgroups tabs close --match "/youtube|twitter/"
hgroups group close Reading --yes
```

### Selectors

Commands that act on tabs accept these, combined with AND:

| Selector | Meaning |
|---|---|
| `12 14 …` | tab ids |
| `--match TEXT` or `/regex/` | in title or URL |
| `--domain D` | host is `D` or a subdomain |
| `--group NAME\|ID\|none` | tabs in that group, or in no group |
| `--window ID\|current` | tabs in a window |
| `--all` | every tab |

## Command reference

```
hgroups <command> [subcommand] [arguments] [options]
```

Every command exits with status 0 on success and 1 on error (the message goes to stderr).
`hgroups --help` (or `hgroups help`) prints a summary.

### Options

| Option | Short | Applies to | Meaning |
|---|---|---|---|
| `--yes` | `-y` | anything that closes tabs | Do not ask for confirmation |
| `--dry-run` | `-n` | close commands, `organize`, `sort` | Show what would happen and change nothing |
| `--json` | | `tabs`, `groups` | Print JSON instead of text |
| `--all` | `-a` | selectors, `group collapse/expand` | Every tab, or every group |
| `--window W` | `-w` | selectors, `tabs new`, `tabs move`, `group move`, `organize`, `sort` | A window id or `current`. For the move commands it names the destination |
| `--group G` | `-g` | selectors, `tabs new` | A group (id or part of the title), or `none` |
| `--match TEXT` | `-m` | selectors | Text, or `/regex/`, in a tab's title or URL |
| `--domain D` | `-d` | selectors | Tabs whose host is `D` or a subdomain of it |
| `--color C` | `-c` | `group create`, `group new` | `grey blue red yellow green pink purple cyan orange` |
| `--index N` | | `tabs new`, `tabs move`, `group move` | Position in the tab strip (0 is first) |
| `--to-group G` | | `tabs move` | Destination group, or `none` to take tabs out of their group |
| `--by KEY` | | `sort` | `domain` (default), `title`, `url` or `accessed` |
| `--level L` | | `organize site` | `domain` (default) or `host` |
| `--min N` | | `organize` | Smallest number of tabs that justifies a new group |
| `--rules FILE` | | `organize topic` | Topic rules file |
| `--regroup` | | `organize` | Also move tabs that are already in a group |

**Selectors** choose the tabs a command acts on. Tab ids, `--match`, `--domain`, `--group`,
`--window` and `--all` can be combined and every one must match. Commands that act on
selected tabs (`close`, `move`, `pin`, `group create`, …) refuse to run with no selector at all;
`tabs dedupe` with no selector looks at every tab. Matching is case-insensitive.
Find tab and group ids with `hgroups tabs` and `hgroups groups`.

### Viewing

#### `hgroups tabs` (aliases: `list`, `ls`, `tabs list`)

Lists tabs as a tree: one block per window, with each group's tabs indented under a header
showing its id, color, collapsed state and tab count. Each line shows the tab id, flags
(`*` active tab, `p` pinned), title and URL. Accepts selectors to narrow the list, and `--json`
for the raw tab objects as the browser reports them.

```sh
hgroups tabs --window current
hgroups tabs --group Work --json
```

#### `hgroups tabs search <text>`

Shorthand for `hgroups tabs --match <text>`. Several words are joined with spaces. Can also be
combined with other selectors, for example `hgroups tabs search invoice --domain google.com`.

#### `hgroups groups`

Lists tab groups, one per line: id, window, color, number of tabs, title and whether it is
collapsed. `--json` prints the raw group objects.

### Tabs

#### `hgroups tabs new [url…]`

Opens one tab per URL, in the background so your current tab does not change. A URL without a
scheme gets `https://`. With no URL it opens a blank new-tab page.

| Option | Effect |
|---|---|
| `--window W` | Open in that window (default: the browser's choice) |
| `--index N` | Insert at that position; several URLs go in consecutive positions |
| `--group G` | Put the new tabs into an existing group |

```sh
hgroups tabs new example.com --group Work
```

For a new group, use `group new`. It prints the new tab ids.

#### `hgroups tabs focus <id>`

Switches to a tab and brings its window to the front.

#### `hgroups tabs move <selectors> …`

Moves tabs. At least one of the following is required:

- `--to-group G` moves them into group `G`. The tabs join that group's window if they are elsewhere.
- `--to-group none` takes them out of their groups. The tabs stay in their window.
- `--window W` and/or `--index N` move them to another window or position.
  Here `--window` is the destination, not a filter.

```sh
hgroups tabs move 12 14 --to-group Reading
hgroups tabs move --domain github.com --window 2
```

#### `hgroups tabs pin <selectors>` / `hgroups tabs unpin <selectors>`

Pins or unpins the selected tabs. Pinned tabs are moved to the front and leave their group
(a browser rule), and `organize` and `sort` leave pinned tabs alone.

#### `hgroups tabs ungroup <selectors>`

Removes the selected tabs from their groups. Same as `tabs move … --to-group none`. Tabs that
are not in a group are ignored.

#### `hgroups tabs close <selectors>`

Closes the selected tabs. Lists them first (up to 25, then a count) and asks for confirmation
unless `--yes` is given. `--dry-run` only lists. Requires a selector.

```sh
hgroups tabs close --match "/youtube|twitter/" --dry-run
hgroups tabs close --domain news.ycombinator.com --yes
```

#### `hgroups tabs dedupe`

Finds tabs that open the same page and closes the extras, after the same preview and
confirmation as `tabs close`. Details:

- Only `http` and `https` tabs count. URLs are compared ignoring the `#fragment`.
- From each set of duplicates it keeps one tab, preferring the active tab, then a pinned one,
  then one that is in a group, and otherwise the first (lowest window and position).
- Accepts selectors to limit the search, for example `--window current`.

#### `hgroups tabs rename`

Not supported. A tab's title is set by its page and browsers have no API to change it. The
command exits with an explanation. See `group rename` for groups.

### Groups

A group is identified by id or by its title. `Work` matches a group titled "Work" exactly,
or else any group whose title contains it. If that is ambiguous you get a list of matches
and need to use the id.

#### `hgroups group new <name> [url…]`

Opens new tabs and puts them in a new group called `name`. With no URL it makes a group with
one blank tab. `--color C` sets the color (the default is picked from the name, so the same
name always gets the same color). `--window W` chooses the window.

```sh
hgroups group new Research arxiv.org scholar.google.com --color purple
```

#### `hgroups group create <name> <selectors>`

Puts tabs that are already open into a new group. If the tabs are in several windows, one
group is created per window, since a group cannot span windows. `--color C` as above.

```sh
hgroups group create Reading 12 14
hgroups group create Docs --domain readthedocs.io
```

#### `hgroups group add <group> <selectors>`

Adds the selected tabs to an existing group. Tabs in other windows are moved over.

#### `hgroups group rename <group> <new name>`

Renames a group. The new name can be several words without quotes.

#### `hgroups group color <group> <color>`

Changes a group's color.

#### `hgroups group collapse <group>` / `hgroups group expand <group>`

Collapses a group to its header or expands it. With `--all` and no group name, applies to every group.

#### `hgroups group ungroup <group>`

Dissolves a group. Its tabs stay open, ungrouped, and the group disappears.

#### `hgroups group move <group>`

Moves a whole group, with its tabs, to `--index N` in its window or to another `--window W`.
One of the two is required.

#### `hgroups group close <group>`

Closes every tab in the group (the group disappears with them). Lists the tabs and asks
first, like `tabs close`. Supports `--dry-run` and `--yes`.

### Organizing

These commands work on all windows, one window at a time, unless you pass `--window W`.
They never touch pinned tabs. Always try them with `--dry-run` first.

#### `hgroups organize site`

Groups tabs by website. By default `github.com`, `gist.github.com` and `www.github.com` all go
to a group titled `github`; `--level host` instead uses the full host name (`gist.github.com`).
Only `http` and `https` tabs are considered.

- A tab that is already in a group is left alone unless `--regroup` is given.
- If the window already has a group with the same title, tabs are added to it.
- A new group is created only when at least `--min` tabs would go in (default 2), so one-off
  sites stay ungrouped.
- New groups get a color derived from their name.

```sh
hgroups organize site --dry-run
hgroups organize site --level host --min 3 --window current
```

#### `hgroups organize topic`

Groups tabs by your own rules instead of by site. Rules are read from `--rules FILE`, or else
`~/.config/helium-groups/topics.json`: a JSON object from group name to patterns, each plain
text or `/regex/`, tested against the title and URL together. The first group whose patterns
match wins. Give a group a color with the object form.

```json
{
  "Work": ["github.com", "/jira|confluence/"],
  "News": { "match": ["bbc", "nytimes"], "color": "red" }
}
```

It follows the same rules as `organize site`, except that `--min` defaults to 1.

#### `hgroups sort`

Reorders the tabs in each window. The result is: pinned tabs first (unchanged), then groups
ordered by title, then ungrouped tabs. Tabs inside each group, and the ungrouped tabs, are
ordered by `--by`:

| `--by` | Order |
|---|---|
| `domain` (default) | by site, then title. Tabs without a web address go last |
| `title` | alphabetical |
| `url` | alphabetical |
| `accessed` | most recently used first |

It reports per window whether the final order matches the plan. `--dry-run` only reports
which windows would change.

### Setup and maintenance

#### `hgroups status`

Shows whether the background daemon is running and whether the extension is connected.
Run this first if something does not work.

#### `hgroups extension`

Prints the folder of the browser extension and the steps to load it.

#### `hgroups completions <bash|zsh>`

Prints the shell completion script for that shell. See [Shell completion](#shell-completion).

#### `hgroups mcp`

Runs the MCP server for AI assistants on stdin/stdout; see [Use with AI assistants](#use-with-ai-assistants-mcp).

#### `hgroups daemon [stop]`

The daemon that connects the CLI to the extension normally starts itself on first use and keeps
running. `hgroups daemon` runs it in the foreground (useful for debugging); `hgroups daemon stop`
stops a running one.

## Use with AI assistants (MCP)

`hgroups mcp` runs a [Model Context Protocol](https://modelcontextprotocol.io) server on
stdin/stdout, so an AI assistant can work with your tabs. It needs the same setup as the CLI
(extension loaded, browser open) and has no dependencies.

Add it to your client's MCP configuration. For Claude Desktop (`claude_desktop_config.json`) and
most other clients that use the `mcpServers` format:

```json
{
  "mcpServers": {
    "hgroups": { "command": "hgroups", "args": ["mcp"] }
  }
}
```

For Claude Code: `claude mcp add hgroups -- hgroups mcp`. If your client does not find `hgroups`
on its `PATH`, use the full path (`which hgroups`) as the command, or `node` with
`/path/to/helium-groups/bin/hgroups.js mcp`.

**Tools**

| Tool | What it does |
| --- | --- |
| `list_tabs`, `list_groups` | Same output as `hgroups tabs` (filters: `query`, `domain`, `group`, `window`) and `hgroups groups` |
| `find_duplicates` | Shows duplicate tabs; closes nothing |
| `open_tabs`, `focus_tab` | Open http(s) tabs, optionally into a group; switch to a tab |
| `create_group`, `add_to_group`, `ungroup_tabs`, `ungroup_group`, `rename_group`, `set_group_color`, `collapse_groups`, `move_group`, `move_tabs`, `pin_tabs` | Same as the matching `hgroups group` / `hgroups tabs` commands |
| `organize_tabs`, `sort_tabs` | `hgroups organize` and `hgroups sort`, with `dry_run` to preview |
| `close_tabs` | Closes exactly the tab ids it is given (at most 50 per call) |

**Safety.** The CLI asks for confirmation before closing, which cannot work in an MCP session.
Instead, closing is only possible through `close_tabs`, which accepts nothing but a list of tab ids:
no text match, domain, group or "all" selector, and no closing a whole group or all duplicates in
one step. Unknown ids fail the whole call before anything is closed. The server also sends the
assistant instructions (list before acting, preview bulk changes, announce what will be closed,
leave pinned and active tabs alone unless asked), but those are guidance, not enforcement; whether
your client asks you to approve each tool call is up to the client. Closed tabs are not restorable
through this server (use your browser's "reopen closed tab").

## How it works

```
hgroups CLI --HTTP--> local daemon (127.0.0.1:47625) <--long-poll-- extension --> chrome.tabs / chrome.tabGroups
```

- The CLI sends calls to a small daemon on localhost, which starts automatically on first use
  (`hgroups daemon stop` stops it).
- The extension polls the daemon and runs a fixed allow-list of `chrome.tabs`, `chrome.tabGroups`
  and `chrome.windows` calls, then returns the results. It has no other capabilities.
- The daemon listens on loopback only and rejects requests from web pages and unexpected hosts,
  so websites cannot drive your browser through it.
- Extension permissions: `tabs`, `tabGroups`, `alarms` (to keep the connection alive) and
  access to `http://127.0.0.1/*`.

Set `HGROUPS_PORT` to change the port for the CLI; the extension uses 47625 unless you edit
`BASE` in `extension/background.js`.

## Troubleshooting

- **`Chrome extension is not connected`**: load the extension (above) and keep the browser open.
  `hgroups status` shows the state. After an update, reload the extension.
- **A command says an API is not allowed**: the installed extension is older than the CLI; reload it.
- **Completion shows no group names**: the browser must be running with the extension connected.

## Development

```sh
npm test       # or: make test
```

The tests run the real CLI and daemon against an in-memory fake of the Chrome API
(`test/mock-chrome.js`), so they do not touch your browser.

To publish the extension, `make extension-zip` builds the upload package in `dist/`; the store
listing text, permission justifications and screenshots are in `store/` (see `store/LISTING.md`),
and the privacy policy is `PRIVACY.md`.

```
bin/          CLI entry point
src/          commands, MCP server, daemon, planning (grouping and sorting), formatting
extension/    the companion browser extension (Manifest V3)
store/        Chrome Web Store listing text, screenshots and the script that renders them
completions/  bash and zsh completion
test/         tests and the fake browser
```

## License

MIT, as declared in `package.json`.
