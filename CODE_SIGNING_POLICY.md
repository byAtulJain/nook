# Nook Notch — Code Signing Policy

Free code signing provided by [SignPath.io](https://signpath.io), certificate by [SignPath Foundation](https://signpath.org).

This document defines the code signing governance, build integrity requirements, signed artifact scope, and user privacy commitments for **Nook Notch** (`https://github.com/byAtulJain/nook`).

## Team Roles

To maintain clear accountability over every signed release of Nook Notch, project roles are assigned as follows:

| Role | GitHub Account | Responsibilities |
| --- | --- | --- |
| **Author / Committer** | [`byAtulJain`](https://github.com/byAtulJain) | Authors source changes, updates release tags, and maintains CI/CD build workflows. |
| **Reviewer** | [`byAtulJain`](https://github.com/byAtulJain) | Reviews all code changes, dependency updates, and pull requests prior to merge onto `main`. |
| **Approver** | [`byAtulJain`](https://github.com/byAtulJain) | Manually inspects and approves every production signing request in SignPath before a release certificate is applied. |

Additional security controls enforced on team accounts:

- Multi-Factor Authentication (MFA) is required on both GitHub and SignPath accounts for all maintainers and approvers.
- No external or unreviewed pull request can trigger a production code signing request.
- Official signed releases are produced only from protected release tags (`v*`) or explicit maintainer-dispatched runs of `.github/workflows/release.yml`.

## Build Integrity & Origin Verification

All officially signed Nook Notch binaries are built **exclusively from public source code** in this repository on GitHub-hosted `windows-latest` runners via [`.github/workflows/release.yml`](.github/workflows/release.yml):

1. **Automated Verification Before Packaging**: Every release run installs locked dependencies (`npm ci`), runs TypeScript type checking (`npm run typecheck`), compiles the native C# Win32 bridge (`nook-bridge.exe`) and Electron/React bundles (`npm run build`), and runs the full unit test suite (`npm test`).
2. **SignPath Origin Verification**: Unsigned build artifacts are uploaded directly as GitHub Actions workflow artifacts and submitted to SignPath by their immutable `github-artifact-id`. SignPath verifies the artifact's origin, repository, workflow, and commit directly with GitHub before allowing approval or signing.
3. **Zero Local-Build Signing**: Developer-compiled local binaries are never uploaded or submitted for official release signing.
4. **Two-Stage Signing Pipeline**:
   - **Stage 1 (Inner Executables)**: `build-unpacked` builds the unpacked Electron application (`release/win-unpacked/`) and uploads `Nook.exe` and `resources/bridge/nook-bridge.exe` (preserving relative paths). `sign-inner-binaries` submits that artifact (`artifact-configuration-slug: nook-binaries-zip`, `signing-policy-slug: release-signing`) to SignPath for manual approval and signing.
   - **Stage 2 (NSIS Installer)**: `package-installer` overlays the signed inner binaries onto `release/win-unpacked/`, verifies that both carry `Valid` Authenticode signatures (`Get-AuthenticodeSignature`), packages the NSIS installer (`Nook-Setup-<version>.exe`) using `electron-builder --prepackaged` without modifying or re-signing the inner executables, and uploads the unsigned installer. `sign-installer-and-release` submits the installer (`artifact-configuration-slug: nook-installer-exe`, `signing-policy-slug: release-signing`) to SignPath, generates `SHA256SUMS.txt`, and publishes the signed installer and checksum manifest to GitHub Releases.

## Signed Artifact Scope

Every official signed release of Nook Notch signs both the inner application executables and the outer Windows installer:

| Stage | Artifact Path | Description |
| --- | --- | --- |
| Stage 1 (Inner) | `Nook.exe` | Packaged Electron desktop application executable (Windows x64). |
| Stage 1 (Inner) | `resources/bridge/nook-bridge.exe` | Native C# Win32 bridge compiled from `native/nook-bridge/*.cs` via `csc.exe` (Windows x64). |
| Stage 2 (Outer) | `Nook-Setup-<version>.exe` | Windows x64 NSIS setup installer containing the signed `Nook.exe` and `resources/bridge/nook-bridge.exe`. |

Every GitHub Release also includes a `SHA256SUMS.txt` manifest so users can independently verify file integrity before installation.

## Enabling SignPath in GitHub Repository Settings

The release workflow in [`.github/workflows/release.yml`](.github/workflows/release.yml) automatically switches between pre-approval unsigned releases and full two-stage SignPath EV signing based on a repository variable:

1. **Repository Variable** (*Settings → Secrets and variables → Actions → Variables*):
   - `SIGNPATH_ENABLED` = `true` (when unset or not `'true'`, the workflow publishes an unsigned GitHub Release with `Nook-Setup-<version>.exe`, `Nook-Portable.exe`, and `SHA256SUMS.txt`).
2. **Repository Secrets** (*Settings → Secrets and variables → Actions → Secrets*):
   - `SIGNPATH_API_TOKEN` — API token for the SignPath CI submitter user.
   - `SIGNPATH_ORG_ID` — SignPath Foundation organization ID.
3. **SignPath Project Configuration** (`project-slug: nook`, `signing-policy-slug: release-signing`):
   - Artifact configuration `nook-binaries-zip`:
     ```xml
     <artifact-configuration xmlns="http://signpath.io/artifact-configuration/v1">
       <zip-file>
         <pe-file path="Nook.exe">
           <authenticode-sign />
         </pe-file>
         <pe-file path="resources/bridge/nook-bridge.exe">
           <authenticode-sign />
         </pe-file>
       </zip-file>
     </artifact-configuration>
     ```
   - Artifact configuration `nook-installer-exe`:
     ```xml
     <artifact-configuration xmlns="http://signpath.io/artifact-configuration/v1">
       <zip-file>
         <pe-file path="Nook-Setup-*.exe">
           <authenticode-sign />
         </pe-file>
       </zip-file>
     </artifact-configuration>
     ```

## Privacy Policy

Nook Notch operates **100% locally** on the user's Windows device:

- **No Data Transmission**: Clipboard vault entries (`clipboard-history.json` and `clipboard-cache/`), screenshots, screen color picks, active media session metadata, open window titles, user settings (`settings.json`), and tasks (`tasks.json`) are stored exclusively on the local device and are **never transmitted** to any external server, cloud service, telemetry endpoint, or analytics provider.
- **No Telemetry or Tracking**: Nook Notch contains no analytics SDKs, crash-reporting uploaders, advertising libraries, or background network calls.
- **User Control Over Local Data**: All local data resides in standard per-user directories (`%APPDATA%\nook\` and `%USERPROFILE%\Pictures\Nook Captures\` by default) and can be inspected, cleared from within Nook Notch, or deleted at any time.

## License & Security

- Nook Notch is open-source software licensed under the [MIT License](LICENSE).
- To learn about Nook Notch's Windows API hooks and how to privately report a security issue, see [SECURITY.md](SECURITY.md).
