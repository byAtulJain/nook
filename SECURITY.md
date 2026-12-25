# Nook Notch — Security Policy

## Supported Versions

Security fixes are provided for the latest release of Nook Notch on Windows 10/11 (x64):

| Version | Supported |
| --- | --- |
| `1.x` (latest) | Yes |
| Older pre-releases | No |

## Reporting a Vulnerability

Please **do not** report security vulnerabilities through public GitHub issues.

Report vulnerabilities privately using GitHub Security Advisories:

- **Private Advisory Portal**: [https://github.com/byAtulJain/nook/security/advisories](https://github.com/byAtulJain/nook/security/advisories)

When reporting an issue, please include:

- A clear description of the vulnerability and its potential impact.
- Step-by-step reproduction instructions or a minimal proof of concept.
- Your Windows version, Nook Notch version, and whether you ran the installed build or built from source.

### Response Expectations

- **Initial acknowledgment**: within 72 hours.
- **Triage & fix plan**: within 7 days for confirmed vulnerabilities.
- **Coordinated disclosure**: we will coordinate a fix and release prior to public disclosure and credit reporters who wish to be acknowledged.

## Security Model & Windows API Usage

Nook Notch runs entirely in standard user space (**no administrator privileges / UAC elevation required**) and makes **zero outbound network connections**. Because Nook Notch is a desktop productivity utility that integrates tightly with Windows, its native bridge (`native/nook-bridge/`, compiled to `nook-bridge.exe` with an automatic Python fallback `bridge.py`) uses specific Win32 and WinRT APIs. Each capability is strictly scoped to its documented feature:

### 1. Global Hotkeys (`WH_KEYBOARD_LL`)
- **Source**: `native/nook-bridge/KeyboardHook.cs`
- **Purpose**: Detects user-configured global shortcut chords (`Ctrl+Alt` to toggle the notch, `Ctrl+Alt+1/2/3/4` to switch modes, `Alt+1/2/3` to quick-paste top Clipboard Vault slots, and `Ctrl+Alt+Left/Up/Right` to dock the notch to screen edges).
- **Privacy guarantee**: Only key-state transitions matching configured hotkey chords are acted upon. Keystrokes are **never** logged, stored on disk, or sent over any network. Global hotkeys can be paused at any time from the Dashboard or System Tray.

### 2. Outside-Click Collapse (`WH_MOUSE_LL`)
- **Source**: `native/nook-bridge/OutsidePointerWatcher.cs`
- **Purpose**: Active only while the Notch is expanded to detect a click outside the Notch bounds so the overlay collapses smoothly without stealing window focus.
- **Privacy guarantee**: Pointer coordinates are checked in memory against the Notch bounding rectangle and immediately discarded.

### 3. Clipboard Vault (`WM_CLIPBOARDUPDATE`)
- **Source**: `native/nook-bridge/ClipboardWatcher.cs`, `src/main/clipboardStore.ts`
- **Purpose**: Subscribes via `AddClipboardFormatListener` to record copied text, URLs, code snippets, images, and file references in the local Clipboard Vault for quick recall.
- **Privacy guarantee**: Entries are kept strictly on the local machine in `%APPDATA%\nook\clipboard-history.json` and `%APPDATA%\nook\clipboard-cache\`. Users can delete individual entries, clear unpinned history, or clear the entire vault at any time.

### 4. Media & Audio Integration (Windows SMTC & Core Audio)
- **Source**: `native/nook-bridge/MediaAudioController.cs`
- **Purpose**: Reads local playback metadata and album artwork from Windows System Media Transport Controls (`GlobalSystemMediaTransportControlsSessionManager`) and controls local master speaker volume and microphone mute state via Windows Core Audio (`IMMDeviceEnumerator` / `IAudioEndpointVolume`).
- **Privacy guarantee**: Nook Notch never records microphone audio or inspects media streams—it only reads/toggles endpoint volume and mute state and forwards standard playback transport commands (play/pause, next, previous).

### 5. Window Management, Capture & Local Storage
- **Source**: `native/nook-bridge/WindowManager.cs`, `src/main/screenshotService.ts`, `src/main/settingsStore.ts`, `src/main/tasksStore.ts`
- **Purpose**: Enumerates open top-level windows for Mode 2 window switching, launches user-pinned apps, captures fullscreen/region screenshots or eyedropper colors strictly on explicit user action, and persists settings and tasks locally.
- **Local storage paths**:
  - `%APPDATA%\nook\settings.json` — preferences, pinned apps, and hotkey bindings
  - `%APPDATA%\nook\clipboard-history.json` & `%APPDATA%\nook\clipboard-cache\` — local Clipboard Vault
  - `%APPDATA%\nook\tasks.json` — Mode 4 Tasks Checklist
  - `%USERPROFILE%\Pictures\Nook Captures\` (configurable) — user-initiated screenshots
- **Electron renderer isolation**: All renderer windows (`Notch`, `Dashboard`, `Capture`) run with `contextIsolation: true` and `nodeIntegration: false`, communicating exclusively through the typed IPC surface in `src/preload/preload.ts` and `src/shared/ipc.ts`.

## Verifying Official Releases

Official release artifacts are built in GitHub Actions from public source code and published with SHA-256 checksums (`SHA256SUMS.txt`). See [CODE_SIGNING_POLICY.md](CODE_SIGNING_POLICY.md) for full details on our SignPath Foundation code signing pipeline.

To verify a downloaded installer on Windows PowerShell:

```powershell
# 1. Verify SHA-256 checksum against SHA256SUMS.txt from the GitHub Release
Get-FileHash .\Nook-Setup-1.0.0.exe -Algorithm SHA256

# 2. Verify Authenticode code signature (on signed releases)
Get-AuthenticodeSignature .\Nook-Setup-1.0.0.exe | Format-List Status, SignerCertificate, TimeStamperCertificate
```
