# vibe

**AI 네이티브 코딩을 위한 창.**

프로젝트 디렉토리에서 `vibe .` 한 줄이면 됩니다.

<p align="center">
  <img src="./assets/screenshot-light.png" width="720" alt="Vibe — 라이트 모드" />
</p>
<p align="center">
  <img src="./assets/screenshot-dark.png" width="720" alt="Vibe — 다크 모드" />
</p>

AI가 코드를 바꾸면, vibe에서 바로 확인하고, 직접 고쳐서 방향을 잡습니다. 디버거도 컴파일러도 없습니다. 문서를 쓰고, 읽고, 고치는 것. 그게 AI와의 협업입니다.

[English README](./README.md)

<br>

## 🚀 시작하기

[GitHub Releases](https://github.com/solpop-arch/vibe/releases)에서 최신 버전을 다운로드하세요.

- **macOS (Apple Silicon)**: `vibe_x.x.x_aarch64.dmg`
- **macOS (Intel)**: `vibe_x.x.x_x64.dmg`
- **Windows**: `vibe_x.x.x_x64-setup.exe`
- **Linux**: `vibe_x.x.x_amd64.AppImage`

macOS는 DMG를 열고 앱을 Applications 폴더로 드래그하면 됩니다.

<br>

## 이런 걸 할 수 있습니다

**파일 탐색과 편집** — 프로젝트 파일을 트리로 탐색하고, 마크다운은 렌더링해서 보여주고, 코드는 구문 강조로 보여줍니다. 바로 편집하고 저장할 수 있습니다.

**AI 변경 실시간 감지** — Claude Code 같은 AI CLI가 파일을 수정하면 자동으로 새로고침됩니다. 편집 중이면 파일이 디스크에서 바뀌었다고 알려 주고, 쓰던 글은 그대로 둡니다.

**Git diff** — 어떤 파일이 바뀌었는지 뱃지로 표시하고, 변경 내용을 인라인 또는 나란히 diff로 볼 수 있습니다.

**프로젝트 대시보드** — 프로젝트를 열면 빈 에디터 대신 대시보드가 표시됩니다. 코드베이스를 한눈에 파악하세요:

- **변경된 파일** — 커밋하지 않은 git 변경을 최신순으로 표시. AI CLI가 방금 무엇을 건드렸는지 바로 확인 가능 (변경이 없거나 git 저장소가 아니면 최근 수정 파일을 표시)
- **문서 목록** — 마크다운 문서를 최상위 폴더별로 그룹화(기본 접힘), 고정(Pin) 지원
- **링크 상태** — 깨진 링크와 고아 문서를 한 줄 요약으로 접어서 표시 (없으면 숨김)
- **헤더** — 브랜치, 워킹 트리 상태, 파일·문서 수

AI 세션을 마치고 프로젝트로 돌아왔을 때 특히 유용합니다. 파일 트리를 뒤지지 않아도 상황을 빠르게 파악할 수 있습니다.

**여러 프로젝트** — 파일 목록 맨 위나 ⌘O로 프로젝트를 바꾸고, 앞의 아홉 개는 ⌘1~9로 바로 갑니다. 프로젝트마다 열어 둔 탭과 펼친 폴더를 기억합니다.

**밝기와 색** — 기본 색은 Indigo이고 Rust도 고를 수 있으며, 둘 다 라이트·다크가 있습니다. `?`를 눌러 고르고, ⌘⇧L(Windows·Linux는 Ctrl+Shift+L)은 라이트·다크만 바꿉니다.

<br>

## 사용법

앱을 열면 폴더 선택 화면이 나옵니다. 터미널에서 실행할 수도 있습니다:

```bash
vibe /path/to/project    # 특정 폴더 열기
vibe .                   # 현재 폴더 열기
vibe /path/to/file.md    # 파일을 탭으로 열기
vibe                     # 폴더 선택 다이얼로그
```

macOS에서는 다른 프로그램이 파일이나 폴더를 앱에 넘길 수 있습니다. 앱이 켜져 있든 꺼져 있든 됩니다.

```bash
open -a vibe /path/to/file.md
```

지금 프로젝트 안의 파일은 그대로 탭으로 열립니다. 밖의 파일이면 그 파일을 담은 가장 깊은 등록 프로젝트로, 없으면 파일이 든 폴더로 바꾸며, 저장하지 않은 탭이 있으면 먼저 묻습니다. 폴더는 프로젝트로 열립니다. `vibe` 명령의 인자는 앱을 새로 띄울 때만 처리하므로, 켜진 앱에 파일을 보낼 때는 `open -a`를 씁니다.

<br>

## 단축키

`⌘`는 Windows·Linux에서 `Ctrl`입니다. 앱에서 `?`를 누르면 같은 목록이 나옵니다.

| 키 | 어디서 | 동작 |
|---|---|---|
| `⌘O` / `⌘⇧O` | 어디서나 | 프로젝트 전환 / 폴더 추가 |
| `⌘1`~`⌘9` | 어디서나 | 1~9번 프로젝트 열기 |
| `⌘P` | 어디서나 | 이름이나 경로로 파일 열기 |
| `⌘⇧D` | 어디서나 | 바뀐 파일 보기, 다시 누르면 돌아가기 |
| `⌥⌘↓` / `⌥⌘↑` | 어디서나 | 다음 / 이전 바뀐 파일 |
| `⌃Tab` / `⌃⇧Tab`, `⌥⌘→` / `⌥⌘←` | 어디서나 | 다음 / 이전 탭 |
| `⌘W` / `⌘⇧T` | 어디서나 | 탭 닫기(탭이 없으면 앱 종료) / 닫은 탭 다시 열기 |
| `⌘[` / `⌘]` | 어디서나 | 뒤로 / 앞으로 |
| `⌘B` / `⌘⇧E` | 어디서나 | 사이드바 보이기·숨기기 / 파일 목록으로 가기 |
| `⌘R` | 어디서나 | 새로고침 |
| `⌘⇧L` | 어디서나 | 라이트 / 다크 전환 |
| `⌘+` / `⌘-` / `⌘0` | 마크다운, 편집 | 글자 크기 |
| `?` | 어디서나 | 단축키, 라이트·다크, 색 |
| `↑` / `↓` | 파일 목록 | 이동 |
| `→` / `←` | 파일 목록 | 폴더 펴기 / 접기, 안으로 / 밖으로 |
| `Enter` | 파일 목록 | 열기 |
| `A` / `⇧A` | 파일 목록 | 새 파일 / 새 폴더 |
| `R` | 파일 목록 | 이름 바꾸기 |
| `C` | 파일 목록 | 경로 복사 |
| `⌘⌫` | 파일 목록 | 휴지통으로 옮기기 |
| `E` | 보기 | 편집 |
| `D` / `V` | 보기 | 바뀐 곳 보기 / 보기로 돌아가기 |
| `⇧D` | 바뀐 곳 보기 | 나란히 보기 전환 |
| `⌘F` | 보기 | 파일 안 검색 |
| `Space` / `⇧Space` | 보기 | 한 쪽 아래 / 위로 |
| `⌘S` | 편집 | 저장 |
| `⌘⇧V` | 편집 | 편집 / 미리보기 전환(마크다운) |
| `⌥Z` | 편집 | 줄 바꿈 전환 |
| `Esc` | 어디서나 | 검색, 편집, 바뀐 곳 보기를 차례로 닫고 파일 목록으로 |

> 팁: 파일이나 폴더를 우클릭해도 같은 일을 할 수 있습니다. 사이드바 우측 가장자리를 드래그하면 너비가 조절됩니다. 더블클릭하면 기본 너비로 복원됩니다.

<br>

## 소스에서 빌드하기

<details>
<summary>개발자용 — 클릭해서 펼치기</summary>

### 필수 조건

- [Rust](https://rustup.rs/) (1.87+)
- [Node.js](https://nodejs.org/) (18+)

### 빌드

```bash
git clone https://github.com/solpop-arch/vibe.git
cd vibe
cd client && npm install && cd ..
npx @tauri-apps/cli@^2 build
```

빌드된 앱은 `src-tauri/target/release/bundle/`에 생성됩니다.

### 개발 모드

```bash
npx @tauri-apps/cli@^2 dev
```

### 기술 스택

Tauri v2 · Rust · React + Vite · react-markdown · react-syntax-highlighter · notify crate · git2 (libgit2)

</details>

<br>

## 라이선스

[Mozilla Public License 2.0](./LICENSE)

함께 실은 글꼴(Instrument Serif, Geist, JetBrains Mono)은 [SIL Open Font License 1.1](./client/public/licenses/)을 따릅니다.
