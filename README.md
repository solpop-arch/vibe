# vibe

**Your window into AI-native coding.**

Run `vibe .` in any project directory. That's all you need.

<p align="center">
  <img src="./assets/screenshot-light.png" width="720" alt="Vibe — light mode" />
</p>
<p align="center">
  <img src="./assets/screenshot-dark.png" width="720" alt="Vibe — dark mode" />
</p>

When AI changes your code, vibe shows you what happened, lets you review the changes, and edit files to steer direction — all in real time. No debugger, no compiler. Just documents, edits, and context.

[한국어 설명 (Korean README)](./README.ko.md)

<br>

## 🚀 Getting Started

Download the latest version from [GitHub Releases](https://github.com/solpop-arch/vibe/releases).

- **macOS (Apple Silicon)**: `vibe_x.x.x_aarch64.dmg`
- **macOS (Intel)**: `vibe_x.x.x_x64.dmg`
- **Windows**: `vibe_x.x.x_x64-setup.exe`
- **Linux**: `vibe_x.x.x_amd64.AppImage`

On macOS, open the DMG and drag the app to your Applications folder.

<br>

## What you can do

**Browse and edit files** — Explore your project as a file tree. Markdown is rendered, code is syntax-highlighted. Edit and save in place.

**See AI changes in real time** — When an AI CLI like Claude Code modifies a file, vibe auto-refreshes. If you're editing, it tells you the file changed on disk and keeps your text.

**Git diff** — See which files changed with status badges. View diffs inline or side-by-side.

**Project dashboard** — When you open a project, vibe greets you with a dashboard instead of a blank editor. See your codebase at a glance:

- **Changed files** — uncommitted git changes, newest first, so you can immediately see what your AI CLI just touched (recently modified files when the tree is clean or not a repo)
- **Documents** — markdown docs grouped by top-level folder (collapsed by default), with pinning
- **Link health** — broken links and orphan docs, collapsed to a one-line summary (hidden when there are none)
- **Header** — branch, working tree state, file and doc counts

This is especially useful when returning to a project after an AI session — you can quickly orient yourself without digging through the file tree.

**Multiple projects** — Switch projects from the top of the file list or with ⌘O, and jump to the first nine with ⌘1–9. Each project remembers its open tabs and folders.

**Light, dark and color** — Indigo by default, or Rust, each in light and dark. Press `?` to pick; ⌘⇧L (Ctrl+Shift+L on Windows/Linux) switches light and dark.

<br>

## Usage

Open the app and pick a folder. Or launch from the terminal:

```bash
vibe /path/to/project    # Open a specific folder
vibe .                   # Open current directory
vibe /path/to/file.md    # Open a file in a tab
vibe                     # Folder picker dialog
```

On macOS another program can hand a file or folder to the app, whether or not it is already running:

```bash
open -a vibe /path/to/file.md
```

A file opens in the current project if it is inside it. Otherwise vibe switches to the deepest registered project that contains it, or else to its folder, and asks first if a tab has unsaved edits. A folder opens as a project. The `vibe` command handles its argument only when it starts a new app; to send files to a running one, use `open -a`.

<br>

## Keyboard Shortcuts

On Windows and Linux `⌘` is `Ctrl`. Press `?` in the app to see this list.

| Key | Where | Action |
|---|---|---|
| `⌘O` / `⌘⇧O` | Anywhere | Switch project / Add a folder |
| `⌘1`–`⌘9` | Anywhere | Open project 1 to 9 |
| `⌘P` | Anywhere | Open a file by name or path |
| `⌘⇧D` | Anywhere | Show changed files, and go back |
| `⌥⌘↓` / `⌥⌘↑` | Anywhere | Next / previous changed file |
| `⌃Tab` / `⌃⇧Tab`, `⌥⌘→` / `⌥⌘←` | Anywhere | Next / previous tab |
| `⌘W` / `⌘⇧T` | Anywhere | Close tab (quits when none is open) / Reopen closed tab |
| `⌘[` / `⌘]` | Anywhere | Back / Forward |
| `⌘B` / `⌘⇧E` | Anywhere | Show or hide the sidebar / Go to the file tree |
| `⌘R` | Anywhere | Refresh |
| `⌘⇧L` | Anywhere | Light or dark |
| `⌘+` / `⌘-` / `⌘0` | Markdown, Editing | Text size |
| `?` | Anywhere | Shortcuts, light or dark, and color |
| `↑` / `↓` | File tree | Move |
| `→` / `←` | File tree | Open / close a folder, or step in / out |
| `Enter` | File tree | Open |
| `A` / `⇧A` | File tree | New file / New folder |
| `R` | File tree | Rename |
| `C` | File tree | Copy path |
| `⌘⌫` | File tree | Move to Trash |
| `E` | Reading | Edit |
| `D` / `V` | Reading | Show changes / Leave the changes view |
| `⇧D` | Changes | Side by side or inline |
| `⌘F` | Reading | Search in the file |
| `Space` / `⇧Space` | Reading | Page down / up |
| `⌘S` | Editing | Save |
| `⌘⇧V` | Editing | Edit or preview (markdown) |
| `⌥Z` | Editing | Wrap lines |
| `Esc` | Anywhere | Close search, stop editing, leave changes, then the file tree |

> Tip: Right-click a file or folder for the same actions. Drag the sidebar's right edge to resize it. Double-click the edge to reset to the default width.

<br>

## Build from source

<details>
<summary>For developers — click to expand</summary>

### Prerequisites

- [Rust](https://rustup.rs/) (1.87+)
- [Node.js](https://nodejs.org/) (18+)

### Build

```bash
git clone https://github.com/solpop-arch/vibe.git
cd vibe
cd client && npm install && cd ..
npx @tauri-apps/cli@^2 build
```

The built app is generated at `src-tauri/target/release/bundle/`.

### Development

```bash
npx @tauri-apps/cli@^2 dev
```

### Tech Stack

Tauri v2 · Rust · React + Vite · react-markdown · react-syntax-highlighter · notify crate · git2 (libgit2)

</details>

<br>

## License

[Mozilla Public License 2.0](./LICENSE)

Bundled fonts (Instrument Serif, Geist, JetBrains Mono) are under the [SIL Open Font License 1.1](./client/public/licenses/).
