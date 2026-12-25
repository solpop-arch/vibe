# Design System — Vibe

## Product Context

- **What this is:** A native desktop companion app for developers using AI coding CLIs. Sits beside the terminal while AI writes code, auto-refreshes when files change.
- **Who it's for:** Solo developers (and small teams) doing AI-assisted coding with tools like Claude Code.
- **Space/industry:** Developer tools — specifically AI coding companion apps.
- **Project type:** Desktop app (Tauri v2), two-pane layout (file explorer + file viewer).

## Aesthetic Direction

- **Direction:** Brutally Minimal — cool ink on neutral paper, one accent color
- **Decoration level:** Minimal — UI chrome disappears, content is everything
- **Mood:** A reading surface, not an IDE. Printed manual, not terminal. The tool recedes. The code fills the window and nothing fights it.
- **Design insight:** Every dev tool competes to be the primary environment — dense, powerful, loaded with debuggers and build tools. When coding with AI, you don't need any of that. The real collaboration happens through documents. Vibe's design reflects this: *more ambient* than the category norm — readable, calm, focused on documents and context rather than controls.

## Typography

- **Directory names:** Instrument Serif italic — every dev tool uses grotesque-only. The serif italic makes folders feel annotated rather than computed. The single most surprising choice.
- **UI / filenames / metadata:** Geist 14px — more stable than Inter at small sizes, excellent tabular numbers for file sizes and line counts. Not the overused Inter.
- **Code / file content:** JetBrains Mono — `letter-spacing: 0.01em` applied. Barely perceptible. Makes code feel like typeset prose rather than a terminal dump. 편집기에는 자간을 넣지 않는다(WebKit에서 긴 파일 타이핑이 몇 배 느려진다). 합자는 끄고 원문 그대로 보인다.
- **Loading:** 앱에 넣은 글꼴만 쓴다. CSP(`style-src 'self'`)가 바깥 글꼴을 막는다. `@fontsource`의 Instrument Serif, `@fontsource-variable`의 Geist·JetBrains Mono를 버전 고정으로 두고 `client/src/fonts.css`가 Latin·Latin Extended의 보통·이탤릭만 싣는다. 라이선스(SIL OFL 1.1)는 `client/public/licenses/`.
- **글꼴 묶음:** `client/index.html`의 `--font-ui`·`--font-title`·`--font-code` 셋만 쓴다. 모두 `'Apple SD Gothic Neo'`가 한글을 받는다. 코드 뷰어·마크다운 코드 블록·diff·편집기는 `--font-code` 하나다.
- **한글 읽기:** 문서 언어는 `ko`. 본문은 `word-break: keep-all` + `overflow-wrap: anywhere`, 넓은 표는 표만 가로로 민다. 한글에는 가짜 기울임을 만들지 않는다(본문 강조만 예외). 영문 이탤릭은 실린 글꼴을 쓴다.
- **마크다운 제목:** H1 28px(Instrument Serif italic) · H2 19 · H3 17 · H4 15 · H5 14 · H6 13(`--muted`)
- **Scale:**
  - `xs`: 10px (swatch labels, explorer root header)
  - `sm`: 11px (footer shortcuts, metadata, labels)
  - `base`: 13px (tree items, UI text)
  - `md`: 14px (Geist body, directory serif)
  - `lg`: 15px (viewer content prose)
  - `xl`: 18–32px (Instrument Serif display use)

## Color

- **Approach:** Ink & Indigo — 중성 바탕, 차가운 먹색 글자, 강조색은 하나. 색마다 역할을 맡긴다.
- **색 벌:** `Indigo`(기본)와 `Rust` 둘이며 각각 라이트·다크가 있다. 푸터의 Theme 단추를 눌러 밝기와 색을 함께 고르고, 다음 실행에도 유지된다. 모르는 저장값은 Indigo로 보인다. 브랜드 기본은 Indigo이고 앱 아이콘·파비콘은 늘 Indigo다.
- **구조:** `client/index.html`의 `:root`·`[data-theme="dark"]`가 Indigo, `[data-palette="rust"]`(+`[data-theme="dark"]`)가 아홉 색(`bg`·`surface`·`surface-2`·`text`·`muted`·`accent`·`accent-sub`·`link`·`border`)만 덮어쓴다. 색 벌을 더하려면 이 변수 묶음 둘과 `client/src/palettes.js` 한 줄이면 된다. `client/public/appearance.js`가 첫 화면이 그려지기 전에 저장값을 적용한다.
- **역할 분리:**
  - `--accent` — 활성 파일, 변경 표시, 미저장, 포커스, 로고 마침표. 바뀐 것과 지금 보고 있는 것.
  - `--link` — 마크다운 링크, 백링크·깨진 링크 출처 경로, 링크 그래프 노드. 다른 문서로 가는 길. Indigo에서는 `--accent`와 같고 Rust에서는 파랑이다.
  - `--search-match` / `--search-current` (yellow) — 검색 결과 형광. 모든 색 벌이 같다.
- **Claude 계열과 구분:** 아이보리 바탕 + 따뜻한 먹 조합(Claude/Anthropic)을 피한다. 바탕은 중성, 글자는 차가운 먹색.
- **대비:** 본문 글자·`--muted`·`--accent`·`--link`·`--warning`·`--error`는 `--surface`·`--bg` 위에서 WCAG AA 4.5:1 이상(`client/src/styles.test.js`). 예외는 Rust 라이트의 `--accent`(`--bg` 위 4.4, `--accent-sub` 위 4.2)다.
- **색은 변수로만:** 컴포넌트에는 색 값을 적지 않는다. 값은 `client/index.html`의 CSS 변수에만 둔다. 색 벌이 함께 쓰는 변수는 아래 Semantic 외에 코드 블록 바탕 `--code-bg`, 창 뒤 어둠막 `--scrim`, 그림자 `--shadow`·`--shadow-strong`, `--on-error`, 분류색 `--git-*`·`--pin`·`--lang-*`다. 구문 강조 색은 Prism 테마(oneLight·vscDarkPlus)를 따른다.

### Indigo (default)

| 변수 | Light | Dark |
|---|---|---|
| `--bg` | `#F6F7F9` | `#101218` |
| `--surface` | `#FFFFFF` | `#171A22` |
| `--surface-2` | `#ECEEF2` | `#1F232D` |
| `--text` | `#161B26` | `#E6E8EE` |
| `--muted` | `#5B6270` | `#8C93A3` |
| `--accent`, `--link` | `#3B4BA8` | `#8FA3F0` |
| `--accent-sub` | `#E8EBF8` | `#1B2038` |
| `--border` | `#DDE0E6` | `#2A2E3A` |

`--surface` 위 대비(Light / Dark): text 17.2 / 14.2, muted 6.1 / 5.6, accent 7.6 / 7.2.

### Rust

| 변수 | Light | Dark |
|---|---|---|
| `--bg` | `#F5F5F3` | `#111315` |
| `--surface` | `#FFFFFF` | `#181B1E` |
| `--surface-2` | `#EBEBE8` | `#1F2327` |
| `--text` | `#17202A` | `#E6E8EA` |
| `--muted` | `#5F6670` | `#8B929A` |
| `--accent` | `#C24E1F` | `#EC7A45` |
| `--accent-sub` | `#FBEDE6` | `#2B1B13` |
| `--link` | `#1F5FA8` | `#7FB0E6` |
| `--border` | `#DCDDDA` | `#2A2F34` |

### Semantic (색 벌 공통)

```css
--success:  #3A7D52  (dark: #4A9E68)
--warning:  #8F5F14  (dark: #C89040)
--error:    #9B3030  (dark: #D96464)
--search-match:   rgba(254, 213, 74, 0.45)  (dark: 0.22)
--search-current: rgba(254, 196, 0, 0.75)   (dark: rgba(254, 213, 74, 0.45))
```

- **Dark mode strategy:** 라이트와 같은 먹 계열의 near-black. 순수 #000은 쓰지 않는다.

## Logo (추가 — 2026-04-19)

브랜드 마크. 기존 로고 타이포(Instrument Serif italic)는 유지하고, 끝에 accent 색 마침표를 붙여 vibe의 "액션이 완결되는 지점" 의미를 시각화한다. 이것만으로도 Claude 계열 브랜드와 구분된다.

```jsx
<span className="vibe-logo">
  vibe<span className="vibe-logo-dot">.</span>
</span>
```

```css
.vibe-logo {
  font-family: var(--font-title);          /* Instrument Serif */
  font-style: italic;
  color: var(--text);
}
.vibe-logo-dot {
  font-style: normal;                       /* 마침표는 이탤릭 아님 */
  color: var(--accent);                     /* 항상 accent — 고른 색 벌을 따른다. 검정 금지 */
}
```

**규칙:**
- 마침표는 **항상** `--accent` 색. `--text` 검정으로 두지 않는다.
- 마침표 타이포는 **normal**(이탤릭 아님) — 점이 이탤릭으로 찌그러지지 않도록.
- 최소 렌더 크기 24px. 그 이하에서는 앱 아이콘(파비콘/dock)처럼 "마침표가 시각적으로 보장되는" 별도 에셋 사용.
- 앱 아이콘, 파비콘, DMG 배경, About 모달 모두 마침표 일관 반영.

## Spacing

- **Base unit:** 8px
- **Density:** Comfortable — more generous than a dense IDE, less spacious than a marketing site
- **Scale:** `2xs(2) xs(4) sm(8) md(16) lg(24) xl(32) 2xl(48) 3xl(64)`

## Layout

- **Approach:** Grid-disciplined — strict two columns, predictable, familiar to developers
- **Explorer pane:** 기본 220px. 오른쪽 가장자리를 끌어 180~480px(창 너비의 60%까지), 더블클릭하면 기본값. `⌘B`로 숨긴다.
- **Viewer pane:** flex 1 (fills remaining space)
- **Max content width in viewer:** 72ch for prose/markdown, full width for code
- **Line height in viewer:** 1.75 — generous, reading-focused
- **Border radius:** `sm:4px md:6px lg:8px window:10px`
- **No toolbar.** 두 단이 전부다. 뷰어 위에는 열린 파일이 있을 때의 탭 바(30px, `--bg`, 활성 탭은 `--surface` + `2px` `--accent` 밑줄)와 파일 헤더(34px)가 있고, 창 아래에는 22px 푸터(`--bg` 위 `--muted` 글자, `1px` 윗선)가 있다. 푸터는 단축키 설명이지 도구 모음이 아니다.
- **밝기·색 고르기:** 푸터의 Theme 단추가 작은 메뉴(Brightness: Light/Dark, Color: Indigo/Rust)를 연다. 방향키·Enter로 고르고 Esc로 닫는다. `⌘⇧L`은 밝기만 바꾼다. 바로 바뀌고 다음 실행에도 유지된다. 단추는 독립 컴포넌트(`AppearanceMenu.jsx`)다.

## Explorer Conventions

- Directory names: Instrument Serif italic, 14px
- File names: Geist, 13px
- Active file: accent `·` dot to the left (not a background fill)
- Hovered item: `background: var(--surface-2)` + `2px` left border in `--accent`
- Explorer root header: `11px`, uppercase, `letter-spacing: 0.08em`, `--muted` color

## File-Changed Indicator

- Badge with `background: var(--accent-sub)`, `color: var(--accent)`, pulsing opacity animation
- 2s ease-in-out infinite — `0%/100%: opacity 1`, `50%: opacity 0.6`
- Reads as: "something happened" — not alarming, just warm acknowledgement

## State Indicators

- **원칙:** 상태 표시는 가볍고 subtle하게. 큰 점(●)이나 무거운 아이콘 대신, 색상 변화 + 가벼운 텍스트 기호로.
- **Unsaved (dirty):** 파일명 색상 `var(--text)` → `var(--accent)` 전환 (150ms) + 이름 뒤 ` *` (애스터리스크). 무거운 ● 금지.
- **Externally changed:** 헤더에 작은 텍스트 배지 `changed externally` (10px, warning 글자색만, 배경 없음). 모달이나 알림창 아님.
- **Git status badge:** `●` 9px — 파일/대시보드 문서 행 우측 끝. 상태별 색상:
  - `added` → `var(--success)` 초록
  - `untracked` → `var(--git-untracked)` 청록
  - `modified` → `var(--warning)` 주황
  - `deleted` → `var(--error)` 빨강
  - `renamed` → `var(--git-renamed)` 청회색
  - 접힌 폴더는 bubble-up. 우선순위: deleted > modified > renamed > added > untracked
- **File-changed pulse:** accent-sub 배경 + 4px 도트, 2s ease-in-out 펄스. 인지만 시키고 방해하지 않음.
- **Broken / Invalid Links:** 존재하지 않는 내부 링크·이미지를 가리키는 마크다운 엘리먼트.
  - 인라인 링크: `var(--error)` 색 + `text-decoration: underline dotted 1.5px`, `cursor: help`, `title="Broken link: <href>"` 네이티브 툴팁. 클릭은 `preventDefault` — 이동 없음.
  - 이미지 placeholder: `1.5px dashed var(--error)` 박스 + `⊘` 글리프 + `image missing: <src>` 라벨. 모노폰트.
  - 외부 URL(http/https/mailto/tel)과 앵커(`#section`)는 broken 판정 대상 아님 — 오프라인 원칙상 외부 검증 없음.
- **공통 기조:** "something happened"를 알리되 alarming하지 않게. 협업 도구답게 차분하게.

## Motion

- **Approach:** Minimal-functional — only transitions that aid comprehension
- **Easing:** `enter: ease-out`, `exit: ease-in`, `move: ease-in-out`
- **Duration:** `micro: 50–100ms`, `short: 150ms`, `medium: 250ms`
- **What gets animation:** file-changed badge pulse, hover state transitions (150ms)
- **What does NOT get animation:** file tree navigation, pane switching — instant

## Decisions Log

| Date | Decision | Rationale |
|------|----------|-----------|
| 2026-04-04 | Light-first default | Vibe is a reading tool. Books default light. Every other dev tool defaults dark because they're writing-focused. Vibe differentiates here. |
| 2026-04-04 | Instrument Serif italic for directories | No dev tool uses serif. Makes folders feel annotated. Single most surprising visual choice. |
| 2026-04-04 | Rust/ember accent (#C85A2A / #E8703A) | VS Code=blue, Cursor=teal, Zed=purple. Warm rust signals "something changed" without alarm. Analog, immediate. |
| 2026-04-04 | Warm dark (walnut) over cold dark (slate) | Consistent with warm light palette. Feels ambient. Coheres with the "reading surface" identity. |
| 2026-04-04 | Geist over Inter | Inter is overused in dev tools. Geist is stable at small sizes with better tabular numbers. |
| 2026-04-10 | Dirty indicator: `*` + color, not `●` | 큰 점은 "맹구 코" — 우리 기조(ambient, reading surface)에 안 맞음. 색상 전환 + 가벼운 기호로 충분. |
| 2026-04-18 | Git badge 5-color: added=green, untracked=teal, modified=orange, deleted=red, renamed=steel blue | 상태별 의미가 다르므로 색으로 구분. 우선순위 있는 bubble-up으로 폴더에도 반영. |
| 2026-04-19 | 팔레트 cool-shift (neutral chroma 감소, rust accent 유지) | Claude의 warm cream/coral 팔레트와 시각적으로 가까워져 브랜드 혼동 발생. "warm paper reading surface" 기조는 유지하되 neutral만 덜 따뜻하게. 이전 팔레트는 섹션으로 보존. |
| 2026-04-19 | 로고 마침표 — normal weight, accent 색 고정 | "액션이 완결되는 지점"의 브랜드 시그니처. 로고 타이포(Instrument Serif italic)는 유지. 앱 아이콘·파비콘·DMG·About 모달 일관 반영 필요. |
| 2026-04-19 | 대시보드·IA 전면 개편 defer — markdown 1급 시민(v1.1.0) 우선 | 옵시디언 앵커 함정 경계. 조용한 도구 기조는 단계별로 조정. markdown 기능이 새 surface(그래프, 링크 탐색 등)를 만들면 그때 [`vibe-design-system-v2-proposal.md`](./vibe-design-system-v2-proposal.md)를 재료로 재설계. |
| 2026-12-06 | 팔레트 Ink & Rust — 중성 종이, 차가운 먹 글자, 링크 파랑·검색 노랑 분리 | cool-shift 뒤에도 라이트 바탕·글자가 Claude/Anthropic 팔레트와 거의 같았고, muted·accent가 AA 미달. rust 하나가 활성·변경·링크·검색을 다 맡아 의미가 섞였다. 참고: awesome-design-md (Perplexity 먹 글자, PlanetScale 주황=행동·파랑=링크, GitBook 단일 액센트). |
| 2026-12-25 | Indigo를 기본 색으로, Rust는 고를 수 있게 남김 | 주인 결정. 강조색은 늘 하나이고, 색 벌은 변수 묶음으로만 더한다. 아이콘·파비콘·로고 기본색은 Indigo. |
