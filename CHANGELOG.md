# Changelog

## [Unreleased]

### Added
- Open files directly — `open -a vibe <file or folder>` on macOS and `vibe <file>` on first launch; a file outside the current project switches to the deepest registered project holding it (else its folder), after asking about unsaved tabs
- Per-project memory — open tabs, the active tab and expanded folders are restored when returning to a project, and launching without a folder reopens the last project
- `⌘P` opens a file by name or path; `⌥⌘↓` / `⌥⌘↑` walk through changed files; `⌘⇧T` reopens a closed tab
- Right-click menu in the file tree — new file or folder, rename, copy path or relative path, Move to Trash
- `←` and `→` close and open folders in the file tree
- Links to a section of another document (`other.md#section`) go to that section
- A file that can't be read gets its own screen with Try again and Copy path

### Changed
- Deleting in the explorer asks first and moves to the Trash
- Creating or renaming over an existing name is refused
- A home-sized folder shows and watches its top level only; a folder with more than 50,000 entries shows its top level only
- Overwrite, delete and discard questions are asked in the app, with Cancel as the default
- Coming back to the window re-reads the open files
- The first screen lists projects with search and keyboard selection; removing one can be undone
- Changed files can be walked with the arrow keys, and "+N more" opens the rest
- Tabs with the same file name show their folder; the inline diff wraps long lines
- Larger body text (15px) in documents; wide tables scroll on their own; smaller git status dots
- Project switcher at the top of the sidebar (and in the tab row when the sidebar is hidden): press the project name or `⌘O` to search and switch projects, or `⌘⇧O` to add a folder; clicking `N changed` returns to the dashboard without closing open tabs
- The bottom status bar is now read-only — it shows context shortcuts, git branch (when the sidebar is hidden), relative file path, line count and unsaved state, with no buttons
- New default colors: Indigo, with a matching logo dot and app icon. The earlier rust accent stays selectable as "Rust"
- Pressing `?` opens shortcuts, light/dark and color selection, git badge legend and version in one panel (`⌘⇧L` still switches light/dark)
- `Esc` steps back and then returns to the file tree instead of closing the tab; `⌘W` closes tabs, and quits only when none is open
- Delete in the file tree is `⌘⌫` (`Ctrl+⌫` on Windows and Linux) instead of `D`; markdown preview is `⌘⇧V`
- The save question names the unsaved files and starts on Save
- A file changed on disk while you edit it is announced on its own line with a Load from disk button
- Changed files show a small dot that moves up to the folder when it is closed; the side-by-side diff marks lines with + and −
- Copying a path says so for a moment
- Easier-to-read muted text and clearer separation between links, changes and search matches

### Fixed
- Your own saves no longer show as "changed externally"; real outside changes are flagged on every edited tab and checked again before saving
- Unsaved text is asked about before switching projects, closing, quitting (Cmd+Q), deleting or renaming; failed saves are shown on screen
- A file that can't be read can no longer be edited and saved over
- Dock quit, logout and restart on macOS no longer drop unsaved text
- Renaming a link moves the link, not the file it points to
- A file deleted while being edited can be saved again
- Ticking a checkbox and editing at once no longer loses the tick; your own deletes and renames are not marked as changes
- The app's own fonts now ship inside it — the security policy had been blocking them
- Korean text no longer breaks in the middle of a word, and Korean titles are no longer slanted
- Wrapped lines in the editor keep their line numbers; side-by-side diff shows both sides, and long sentences wrap
- Editing, viewing a diff, switching tabs or an outside change no longer loses your place
- Table-of-contents and footnote links work; numbered and quoted checkboxes can be ticked
- Hard-to-see hints on the start screen and line numbers are readable
- Projects are no longer limited to 10 — adding an eleventh dropped the first
- Files with Windows line endings keep them, and the cursor no longer drifts while editing them
- Answering "Create it again?" or "Overwrite?" never replaces a version that arrived in the meantime
- Reloading the window can no longer drop unsaved text
- Links with `./` or `../` open the same tab as the file tree
- Wrap lines (`⌥Z`) works on a Mac keyboard
- Keys go where the focus is: Enter and Space press a focused button, and the file tree stays quiet while the dashboard is in use
- Faster file tree and `⌘P` in large projects

## [1.2.0] - 2026-05-12

링크 그래프 시각화. v1.1.0에서 만든 인덱스를 대시보드 미니 그래프로 노출 — 문서 의존성을 한눈에 본다. 뷰어 한도/안정화 + 마크다운 소프트 줄바꿈 + 라이선스 전환.

### Added
- Dashboard markdown link graph — interactive force-directed graph of md↔md links; root files anchor left, deeper docs push right via depth-weighted forceX; click node to open
- Rust command `get_graph_data` — returns nodes + edges with depth and orphan flags (200-node cap), shares `is_orphan_inner` with the Orphan Docs panel so both views stay consistent
- Loading indicator on first file reads (centered "loading…"); OS cache hits remain instant

### Changed
- File / diff size cap raised 1MB → 2MB
- Files larger than 1MB fall back to plain virtualized rows — prism tokenizes synchronously and would freeze the UI
- Link graph excludes docs with neither incoming nor outgoing md links — already surfaced in the Orphan Docs panel; removes duplication and keeps fit-to-viewport sane
- Graph wheel-zoom requires an explicit click first (was hijacking page scroll); Esc or cursor-leave releases. Subtle inset outline + top-right hint label marks the active state
- Per-node collide radius computed from label width so labels no longer overlap neighbors
- Markdown soft line wrap — single newlines render as `<br>` via remark-breaks, matching Obsidian / GitHub conventions
- License: MIT → Mozilla Public License 2.0 (file-level copyleft; combining MPL files into a Larger Work with other-licensed code remains allowed)

## [1.1.0] - 2026-04-20

마크다운 1급 시민화 — 문서 간 링크 그래프를 중심으로 편집기가 구조를 이해한다.

### Added
- Link graph infrastructure — background-built project-wide markdown index, watcher-driven incremental updates, `link-index-ready` event
- Internal link navigation — `[text](./foo.md)` opens in the viewer; external URLs open via OS (scheme whitelist: http/https/mailto/tel); `↗` icon marks external links
- Backlinks panel — collapsible "Referenced by" section under each markdown file with source path, line, and snippet
- Broken link detection — red dotted underline + native tooltip for broken inline links; dashed placeholder box for broken images
- Dashboard "Broken Links" section — source:line + link kind + broken href, click-to-open (hidden when empty)
- Dashboard "Orphan Docs" section — markdown files referenced nowhere (hidden when empty)
- File-view history — back/forward buttons and `⌘[` / `⌘]` / `⌘←` / `⌘→` shortcuts to retrace link-driven navigation
- Per-entry scroll memory — revisiting a file via back/forward restores its last scroll position; Esc back to dashboard clears history

### Branding
- Cool-shift palette — neutral chroma reduced to visually separate from warm cream/coral palettes. Rust accent (`#C85A2A` / `#E8703A`) retained as brand signature.
- `vibe.` logo mark — Instrument Serif italic `vibe` with an accent-colored period. Applied to window title, dashboard header, About modal, splash.
- New app icon — `v.` monogram (Instrument Serif italic `v` + rust dot). Regenerated full macOS / Windows / iOS / Android icon set via `tauri icon`.
- SVG favicon at `client/public/vibe-mark.svg`.

## [1.0.2] - 2026-04-18

### Added
- In-viewer search (Ctrl+F) — code and markdown, with highlight and navigation
- Copy All button — copies full file content to clipboard (works with virtualized viewer)
- Word wrap toggle in edit mode (Ctrl+W)
- Dashboard document pinning — pin frequently used docs to the top
- About modal (`?` key) — app version and git badge color legend
- 5-color git badges — distinct colors for added/untracked/modified/deleted/renamed
- Document description extraction — shows first paragraph preview in dashboard

### Fixed
- Gitignored files incorrectly showing git badges in the explorer
- About modal version hardcoded to 1.0.1 — now reads dynamically from Tauri API
- Scroll position reset when switching from view mode to edit mode

### Changed
- Design system alignment (sidebar 220px, border-radius, warm black shadows)

## [1.0.1] - 2026-04-10

### Added
- Space/Shift+Space page scroll in viewer
- Project name in title bar
- Absolute path drag and copy
- Collapsible document groups in dashboard

### Fixed
- Dashboard data accuracy and auto/manual refresh
- External file change detection in edit mode (ref-based comparison)
- Line number scroll sync in edit mode

## [1.0.0] - 2026-04-09

### Added
- File explorer (tree, keyboard navigation, create/delete/rename)
- Markdown viewer with edit and preview toggle
- Code viewer with syntax highlighting (react-window virtualization)
- Git diff (inline/side-by-side) + per-file status badges + auto-refresh
- Project dashboard (language breakdown, document list, recently changed)
- Multi-project switching (Cmd+1-9)
- File watching + auto-refresh
- GitHub Actions CI/CD (tag push → automated build and release)
