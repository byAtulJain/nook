# Nook Notch — Privacy Policy

**Effective Date:** December 21, 2026  
**Publisher:** byAtulJain  
**Application:** Nook Notch (Microsoft Store & GitHub Releases)

Nook Notch is designed to be **100% local-first**. Your clipboard history, screenshots, color samples, media session metadata, open window list, tasks, and preferences stay strictly on your Windows device and are never transmitted to any remote server.

---

## 1. Data Collection & Transmission

**Nook Notch (the Windows desktop application) collects, transmits, sells, and shares zero personal data.**

- **Zero Telemetry or Analytics in the Desktop App:** Nook Notch includes no analytics SDKs, usage trackers, advertising libraries, or telemetry endpoints.
- **Zero Cloud Accounts or Sync:** No account registration, login, or cloud backend is required or used.
- **Zero Outbound Network Requests:** Nook Notch does not make background network connections or upload crash dumps, clipboard contents, screenshots, or keystrokes.
- **Official Website (`nooknotch.site`):** Separately from the offline desktop application, the informational marketing website at `https://nooknotch.site` uses Google Analytics 4 (`G-28HFKKCZS6`) strictly to measure aggregate page views and download button clicks, and stores optional release-alert emails or feedback only when explicitly submitted by a visitor.

---

## 2. Local On-Device Storage

All application state is stored locally in standard per-user Windows directories (never inside the read-only application installation directory):

| Data | Default Local Path | Purpose |
| --- | --- | --- |
| **Settings & Preferences** | `%APPDATA%\nook\settings.json` | Stores your theme, display selection, hotkeys, pinned apps, focus durations, and tutorial completion flag. |
| **Clipboard Vault** | `%APPDATA%\nook\clipboard-history.json` & `%APPDATA%\nook\clipboard-cache\` | Stores recently copied text, links, code snippets, file references, and image thumbnails locally for quick recall and pasting. |
| **Tasks Checklist** | `%APPDATA%\nook\tasks.json` | Stores your Mode 4 quick checklist items across restarts. |
| **Screenshots** | `%USERPROFILE%\Pictures\Nook Captures\` (configurable) | Saves fullscreen and region-snip PNG screenshots created only when you explicitly trigger a capture. |

*(When installed from the Microsoft Store via MSIX, Windows automatically redirects `%APPDATA%\nook\` to the isolated per-user MSIX package `LocalCache\Roaming\nook\` directory.)*

---

## 3. Windows API Usage (Local-Only)

Nook Notch uses standard Windows Win32 and WinRT desktop APIs (`runFullTrust`) exclusively to power its local productivity features:

- **Global Hotkeys (`WH_KEYBOARD_LL`):** Detects only your configured shortcut chords (such as `Ctrl+Alt`, `Ctrl+Alt+1`–`4`, `Alt+1`–`3`, and `Ctrl+Alt+Left/Up/Right`). Keystrokes are **never** logged, recorded, stored, or transmitted. Hotkeys can be paused anytime from the Dashboard or System Tray.
- **Outside-Click Collapse (`WH_MOUSE_LL`):** Active only while the Notch drawer is expanded, checking pointer coordinates in memory against the Notch bounds so clicking outside collapses it smoothly. Pointer coordinates are immediately discarded.
- **Clipboard Listener (`WM_CLIPBOARDUPDATE`):** Listens for local copy events to populate your local Clipboard Vault.
- **Media & Audio Controls (Windows SMTC & Core Audio):** Reads currently playing media title/artist/artwork from local Windows media sessions and toggles local speaker volume or microphone mute state. Nook Notch **never records microphone audio** or inspects audio streams.
- **Window Switcher & Screen Capture (`EnumWindows`, Electron `desktopCapturer`, pixel sampling):** Enumerates open desktop window titles for Mode 2 window switching and captures screen frames or pixel hex values **only** when you explicitly click Snip, Screen, or Pick Color.

For full technical details, see [SECURITY.md](SECURITY.md).

---

## 4. User Control & Data Deletion

You have complete control over all locally stored data at all times:

- **Clipboard Vault:** Delete individual entries, clear unpinned entries, or clear the entire vault from the Notch or Companion Dashboard.
- **Tasks:** Toggle, delete individual tasks, or clear completed tasks anytime.
- **Settings:** Reset all preferences to defaults from **Dashboard → Preferences**.
- **Full Removal:** Uninstalling Nook Notch (and optionally deleting `%APPDATA%\nook\` and your screenshots folder) permanently removes all local data from your PC.

---

## 5. Children's Privacy

Because Nook Notch does not collect or transmit any personal information from any user, it does not knowingly collect personal information from children under 13 (or the applicable age of digital consent in your jurisdiction).

---

## 6. Changes to This Policy

If this Privacy Policy is updated in future versions of Nook Notch, the updated policy will be published at this location in the public repository with a revised effective date.

---

## 7. Contact

If you have questions or concerns about this Privacy Policy, please open an issue on GitHub:

- **Support & Privacy Inquiries:** [https://github.com/byAtulJain/nook/issues](https://github.com/byAtulJain/nook/issues)
- **Private Security Vulnerability Reports:** [https://github.com/byAtulJain/nook/security/advisories](https://github.com/byAtulJain/nook/security/advisories)
