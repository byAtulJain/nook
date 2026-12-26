<p align="center">
  <img src="assets/icons/nook-mascot.png" alt="Nook Notch logo" width="84" height="84" />
</p>

<h1 align="center">Nook Notch</h1>

<p align="center">
  A lightweight, local-first Windows top-edge dynamic notch utility — clipboard vault, workspace capture, focus timer &amp; live media controls, and quick tasks in one matte-minimalist overlay.
</p>

<p align="center">
  <a href="https://apps.microsoft.com/detail/9NHWCJW7F17T?cid=github-readme">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="https://get.microsoft.com/images/en-us%20light.svg" />
      <source media="(prefers-color-scheme: light)" srcset="https://get.microsoft.com/images/en-us%20dark.svg" />
      <img src="https://get.microsoft.com/images/en-us%20dark.svg" alt="Download Nook Notch from Microsoft Store" height="48" />
    </picture>
  </a>
</p>

<p align="center">
  <a href="https://nooknotch.site"><img src="https://img.shields.io/badge/Website-nooknotch.site-1A1918" alt="Nook Notch Official Website" /></a>
  <a href="https://github.com/byAtulJain/nook/actions/workflows/ci.yml"><img src="https://github.com/byAtulJain/nook/actions/workflows/ci.yml/badge.svg" alt="CI" /></a>
  <a href="https://github.com/byAtulJain/nook/releases"><img src="https://img.shields.io/github/v/release/byAtulJain/nook?display_name=tag&color=C85A32" alt="Latest Release" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-3E6B55" alt="MIT License" /></a>
  <img src="https://img.shields.io/badge/platform-Windows%20x64-1A1918" alt="Windows x64" />
</p>

---

**Nook Notch** docks cleanly at the **top, left, or right edge** of your chosen monitor (`screen-saver` z-order), passes mouse clicks straight through everywhere outside its pill, expands smoothly on hover or hotkey, and stays 100% local on your machine. When Focus Timer and Media Playback run together, the compact pill widens smoothly to a **384px dual-activity bar** showing live album art alongside your Pomodoro countdown.

<p align="center">
  <img src="docs/images/notch-dual-pill.png" alt="Nook Notch widened 384px dual-activity compact pill showing live album artwork and Pomodoro focus timer" width="540" />
</p>

## Four Modes, One Compact Surface

### Mode 1 — Clipboard Vault (`Ctrl+Alt+1`)
Tracks copied text, URLs, code snippets, images (with thumbnails), and files locally. Deduplicates re-copied items, protects pinned snippets, displays numbered slots, and lets you paste the top three items directly from anywhere with effortless one-hand `Alt+1`, `Alt+2`, and `Alt+3`.

<p align="center">
  <img src="docs/images/notch-mode1-clipboard.png" alt="Nook Notch Mode 1 Clipboard Vault with numbered quick-paste slots" width="620" />
</p>

### Mode 2 — Workspace & Capture (`Ctrl+Alt+2`)
Jump between open Windows applications, launch pinned apps or your quick folder, capture fullscreen or drag-to-snip region screenshots, and sample pixel-accurate colors with the built-in screen eyedropper.

<p align="center">
  <img src="docs/images/notch-mode2-workspace.png" alt="Nook Notch Mode 2 Workspace and Capture tools" width="620" />
</p>

### Mode 3 — Focus & Media Hub (`Ctrl+Alt+3`)
Built-in Pomodoro focus and break timer with native Windows notifications, live album art posters and transport controls via Windows SMTC, master volume slider, speaker and microphone mute toggles, and one-click workstation lock.

<p align="center">
  <img src="docs/images/notch-mode3-focus.png" alt="Nook Notch Mode 3 Focus and Media Hub with live album artwork" width="620" />
</p>

### Mode 4 — Tasks Checklist (`Ctrl+Alt+4`)
Capture, check off, and manage quick to-do items right inside the existing notch layout—zero extra window footprint, persisted locally across restarts and synced live with the Dashboard.

<p align="center">
  <img src="docs/images/notch-mode4-tasks.png" alt="Nook Notch Mode 4 Tasks Checklist inside the notch" width="620" />
</p>

### 3-Way Edge Docking & In-App Microsoft Store Updates
- **3-Way Edge Docking**: Snap the Notch horizontally to the **Top** center (`Ctrl+Alt+Up`) or vertically along the **Left** (`Ctrl+Alt+Left`) or **Right** (`Ctrl+Alt+Right`) edge of your display, switchable from global hotkeys, the Notch header, the Dashboard, or the System Tray.
- **In-App Microsoft Store Updates**: Packaged Microsoft Store installations check for updates automatically using native Windows Store APIs (`Windows.Services.Store.StoreContext`) and surface a quiet update pill in the Notch, Dashboard, and System Tray — with manual **Check for Updates** available anytime in **Dashboard → Preferences**.

### Companion Dashboard & System Tray
Open the 1080×720 Dashboard from the notch or System Tray to search the full Clipboard Vault, manage tasks, preview the notch live, switch between **Alabaster (Light)** and **Obsidian (Dark)** themes, pick your target monitor, and customize every shortcut.

<p align="center">
  <img src="docs/images/dashboard-overview.png" alt="Nook Notch Companion Dashboard Overview" width="760" />
</p>

### 4-Step Hands-On Interactive Tutorial
First-time users are greeted with a calm 4-step animated hands-on tour anchored directly below the live Notch. Each step highlights the real Notch controls and reacts automatically as you open the notch, copy text, switch modes, or dock to another edge. Replay the tour anytime from **Dashboard → Overview (`Hands-On Tour`)**, **Dashboard → Preferences**, or **System Tray → Interactive Tutorial**.

## Global Shortcuts

| Shortcut | Action |
| --- | --- |
| `Ctrl+Alt` | Show / hide the Notch |
| `Alt+1` | Paste Clipboard Vault slot `#1` |
| `Alt+2` | Paste Clipboard Vault slot `#2` |
| `Alt+3` | Paste Clipboard Vault slot `#3` |
| `Ctrl+Alt+1` | Open Mode 1 — Clipboard Vault |
| `Ctrl+Alt+2` | Open Mode 2 — Workspace & Capture |
| `Ctrl+Alt+3` | Open Mode 3 — Focus & Media Hub |
| `Ctrl+Alt+4` | Open Mode 4 — Tasks Checklist |
| `Ctrl+Alt+Left` | Dock Notch to Left screen edge |
| `Ctrl+Alt+Up` | Dock Notch to Top screen edge |
| `Ctrl+Alt+Right` | Dock Notch to Right screen edge |
| `Esc` | Cancel active Region Snip or Eyedropper overlay |

All hotkeys can be remapped or paused from **Dashboard → Shortcuts & Modes** or the System Tray menu.

## Website & Installation

Explore features, interactive preview, and the community roadmap at [**nooknotch.site**](https://nooknotch.site).

### 1. Microsoft Store (Recommended)
Install the free, Microsoft-signed package directly from the [**Microsoft Store**](https://apps.microsoft.com/detail/9NHWCJW7F17T?cid=github-readme) (or via [**nooknotch.site**](https://nooknotch.site)) for automatic updates and seamless Windows 11 Smart App Control compatibility:

<a href="https://apps.microsoft.com/detail/9NHWCJW7F17T?cid=github-readme">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://get.microsoft.com/images/en-us%20light.svg" />
    <source media="(prefers-color-scheme: light)" srcset="https://get.microsoft.com/images/en-us%20dark.svg" />
    <img src="https://get.microsoft.com/images/en-us%20dark.svg" alt="Download Nook Notch from Microsoft Store" height="48" />
  </picture>
</a>

### 2. GitHub Releases
Direct Windows 10/11 (x64) packages are also published on [**GitHub Releases**](https://github.com/byAtulJain/nook/releases):

- **Installer**: `Nook-Setup-<version>.exe` (NSIS installer with Start Menu & Desktop shortcuts and clean uninstall)
- **Portable**: `Nook-Portable.exe` (standalone zero-install executable)
- **Microsoft Store Package (MSIX/AppX)**: `Nook-Notch-<version>.appx` (Store-compliant Desktop Bridge package built from public source in GitHub Actions)
- **Checksums**: `SHA256SUMS.txt` is published alongside every GitHub Release for independent SHA-256 verification

## Build from Source & Local Launch

### Prerequisites
- Windows 10 or Windows 11 (x64) with built-in .NET Framework 4.x (`csc.exe`, preinstalled on Windows)
- Node.js 22+ (`npm.cmd` / `npx.cmd`)

### Clone, Build & Test

> **Windows PowerShell note:** Use `npm.cmd` and `npx.cmd` in Windows PowerShell to avoid execution-policy script wrappers.

```powershell
git clone https://github.com/byAtulJain/nook.git
cd nook
npm.cmd ci

# Type-check main, preload, shared, renderer, and tests
npm.cmd run typecheck

# Full build (native C# Win32 bridge + esbuild main/preload + esbuild renderers)
npm.cmd run build

# Run unit test suite
npm.cmd test
```

### Launching Locally

- **Recommended (one-click, no console window)**: Double-click **`Start Nook.vbs`** in the repository root. It launches `node_modules\electron\dist\electron.exe` directly against `dist\main\index.js` with `WindowStyle = 0` and supports `--minimized` (useful in `shell:startup`).
- **From PowerShell**:
  ```powershell
  npm.cmd start
  ```

### Packaging Windows Artifacts Locally

```powershell
# Unpacked application directory (release/win-unpacked/)
npm.cmd run dist:dir

# NSIS setup installer (release/Nook-Setup-<version>.exe)
npm.cmd run dist:nsis

# Standalone portable executable (release/Nook-Portable.exe)
npm.cmd run dist:portable

# Microsoft Store AppX/MSIX package (release/Nook-Notch-<version>.appx)
npm.cmd run dist:appx
```

### Windows 11 Smart App Control Note
On Windows 11 systems with **Smart App Control** enabled, unsigned local binaries may be blocked by the OS:

- When running locally from source via `Start Nook.vbs` or `npm.cmd start`, Nook Notch uses the signed Electron runtime and automatically falls back to `native/nook-bridge/bridge.py` on Python if an unsigned local `nook-bridge.exe` is blocked (you can also set `NOOK_BRIDGE_MODE=python`).
- Local `npm.cmd run dist:dir` and `npm.cmd run dist:portable` builds succeed on Smart App Control PCs; `npm.cmd run dist:nsis` invokes a freshly-compiled unsigned NSIS uninstaller-generator stub that Smart App Control blocks locally, so NSIS installers are built cleanly on GitHub Actions `windows-latest` runners (or non-SAC Windows machines).
- Official signed releases sign `Nook.exe`, `resources/bridge/nook-bridge.exe`, and `Nook-Setup-<version>.exe`.

## Website & Community Roadmap (`web/`)

The official website is live at [**https://nooknotch.site**](https://nooknotch.site). The [`web/`](web/) directory contains the self-contained full-stack Nook Notch landing page and PostgreSQL-backed community roadmap (React 18 + Express + PostgreSQL 16 + Docker Compose + GitHub Actions CI/CD). See [`web/DEPLOY.md`](web/DEPLOY.md) for local preview and VPS deployment instructions.

## Distribution, Security & Privacy

Nook Notch is **100% local-first**: clipboard history, screenshots, color picks, media session info, preferences, and tasks stay solely on your device and are never transmitted to any remote server or analytics service.

All official Windows artifacts—including the Microsoft Store MSIX/AppX package (`Nook-Notch-<version>.appx`), NSIS installer, and portable executable—are built transparently from public source code in GitHub Actions and published with `SHA256SUMS.txt` checksums on GitHub Releases. Microsoft Store submissions are signed by Microsoft upon Store certification.

- [Privacy Policy](PRIVACY.md) — 100% local-first guarantee, on-device storage locations, and user data control
- [Security Policy](SECURITY.md) — Win32/WinRT API transparency and private vulnerability reporting
- [Code Signing Policy](CODE_SIGNING_POLICY.md) — build integrity, release workflow governance, and signing architecture
- [MIT License](LICENSE)
