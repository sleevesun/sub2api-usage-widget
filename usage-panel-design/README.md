# Sub2API Usage Widget

A lightweight Tauri 2 tray widget for Windows and macOS. It reads the active Codex provider configuration, queries Sub2API `/v1/usage`, and keeps the API key inside the Rust backend.

## Behavior

- Starts hidden and stays in the system tray.
- Left-clicking the tray icon toggles the usage panel, initially sized at 420 x 760.
- Drag the title or empty area at the top to move the panel. Header buttons retain their normal click behavior.
- Drag any panel edge or corner to resize it; the minimum panel size is 380 x 640.
- The floating orb keeps a visible circular body while loading, on read failures and at 0% quota. It independently reads initial usage when the shared cache is empty, and retains the last quota after later failures.
- Confirmed unrestricted quotas show `∞` with animated liquid and bubbles. The decorative water level stays inside the orb so its waves remain visible; it does not represent a remaining percentage.
- The panel stays open when it loses focus. Use the top-right collapse button, an explicit close action, or the tray icon to hide it instead of exiting the app.
- Refreshes usage in the Rust process every 10 minutes by default.
- Supports 5, 10, and 30 minute refresh intervals.
- Can send one system notification when the remaining quota falls below $20.
- Keeps API keys out of frontend storage and never returns a full key to the webview.
- Lets users override a missing or outdated Codex API key from the settings panel.
- Lets users set a custom Sub2API base URL from the settings panel; it overrides the Codex provider URL for this widget only.
- Validates a custom key before saving it to Windows Credential Manager or macOS Keychain.
- Falls back to `.codex/auth.json` when no custom key is stored.
- Requests 28 days of usage history and presents today, this week by day, the last 15 days, or four natural weeks including the current week.
- The model table follows the selected trend period and shows actual cost, request count, Token count and nullable TPS. The current service does not provide model TPS; the column displays a dash instead of inferring speed from global duration. Queries use inclusive dates in Asia/Shanghai; failed queries offer a retry without showing another period's values.
- Detects a custom API key's quota reset after a later refresh observes its used amount decrease; the service API does not provide an authoritative reset timestamp for every key.
- Displays Codex Radar in a default matrix or three Top 5 rankings: score, score/USD and score/minute. Both views dynamically include only GPT-6, GPT-6.1 and GPT-6.2 families. The rankings default to the strict raw score > 90 filter; the expanded view shares this setting.
- Matrix cells show Bench score out of 150, estimated USD cost and model execution minutes. Unknown results differ from tiers explicitly marked unsupported. Model versions descend, then highest score; known effort columns precede future tiers.
- Reads `https://codexradar.com/` anonymously through Rust and parses `home-overview-data` → `scores.rows`, preserving available round metadata. No usage credentials are attached. The orb does not read benchmark data.
- Caches complete snapshots for ten minutes and coalesces concurrent reads. Manual refresh bypasses the cache; failures preserve a complete previous round with a stale status. The shipped executable does not depend on a preview server.

## Codex Configuration

The backend reads `CODEX_HOME` when it is set. Otherwise it uses:

- Windows: `%USERPROFILE%\.codex`
- macOS: `~/.codex`

Expected files:

```text
.codex/
  auth.json       # OPENAI_API_KEY
  config.toml     # model_provider and model_providers.<name>.base_url
```

The settings panel follows Codex unless a custom Sub2API address is explicitly selected.
Use HTTPS whenever possible. HTTP is allowed on localhost, 127.0.0.1 and [::1].
On trusted networks, private IPv4 addresses (10/8, 172.16/12 and 192.168/16)
also support HTTP after explicit confirmation. HTTP exposes the key and usage data
in transit. Changing the address or key requires a new confirmation, including
when following Codex. All other hosts require HTTPS.
Changing a target while keeping an existing key requires confirmation. Legacy overrides
without a verified binding require a one-time review before the first request.
Use the restore checkbox to validate the Codex address and key together before removing
the override. Changing only the refresh interval preserves the current address mode.

The desktop backend stores non-secret settings in usage-preferences.json. It validates
account responses before replacing a snapshot, joins concurrent reads and restarts
the refresh timer on save. Missing amounts remain unknown. Only an explicit unrestricted
mode displays an unlimited balance. The two windows share a revisioned snapshot.
Public pages warm on hover or focus and load on selection. Local TPS polls only while
enabled and visible. Narrow model tables show tokens and TPS in a second line.

## Prerequisites

Windows:

1. Install Rust with [rustup](https://rustup.rs/).
2. Install Visual Studio 2022 Build Tools with `Desktop development with C++` and a Windows 10/11 SDK.
3. Install WebView2 Runtime if it is not already present.

macOS:

1. Run `xcode-select --install`.
2. Install Rust with [rustup](https://rustup.rs/).

Node.js and pnpm are required on both platforms.

## Development

```bash
pnpm install
pnpm tauri:dev
```

The browser-only design preview is available with:

```bash
pnpm dev
```

Browser preview usage data is static and does not read local Codex credentials.
Codex Radar data is live, using a development-only Vite adapter for the same
public homepage as the desktop app.

## Build

```bash
pnpm test:data
pnpm test:usage
pnpm test:bench
pnpm test:windows
pnpm test:updates
cargo test --manifest-path src-tauri/Cargo.toml
pnpm build
pnpm release:windows
```

Installers are written under `src-tauri/target/release/bundle/`.

## Windows Release

The generated NSIS installer is:

```text
release/v0.4.4/Sub2API-Usage_0.4.4_x64-setup.exe
```

The portable executable is:

```text
release/v0.4.4/Sub2API-Usage_0.4.4_x64-portable.exe
```

The portable EXE runs directly without an installer. Clients with the in-place
updater verify the portable EXE and replace the current file at its existing path.
The release also includes a signed NSIS installer for older clients. See
[Windows updates](docs/windows-updates.md) for the first transition from an older
portable client. `SHA256SUMS` covers both EXEs, both signatures and the manifest.

The previous portable build remains available for rollback:

```text
portable/Sub2API-Usage-Portable-RadarBench-20261026.exe
```

Launching the executable normally starts it hidden in the system tray. Use the
following command when the panel should open immediately for manual testing:

```powershell
.\src-tauri\target\release\sub2api-usage-widget.exe --show
```

## Local Codex TPS

The model-consumption TPS column supports opt-in local Codex sampling. Expand
“本机 Codex TPS” below the model table, enable it and restart Codex. TPS includes
network and first-token waiting and uses new complete HTTP/SSE samples; it is
independent of account-wide consumption. See [Local Codex TPS](docs/local-codex-tps.md)
for scope, privacy, reversible configuration and verification.

## In-app updates (Windows)

Version 0.4.1 and later check shortly after startup and every thirty minutes while the
main window is visible. Failed checks retry after five minutes; foreground and
network recovery events also recheck after that interval. A settings badge and
main-panel notice show discovered updates, and open the update settings directly.
Failed checks have a distinct retry notice and retain any known update. Settings
contains release notes, download progress and an explicit download/install button.
No update is downloaded until accepted. The orb never checks updates.
Browser previews and other platforms display the Windows support limitation.

The stable manifest is:

```text
https://github.com/sleevesun/sub2api-usage-widget/releases/latest/download/latest.json
```

The app uses the official Tauri updater, HTTPS and an embedded public key.
In-place updates require a writable program folder and reopen the EXE at the
same path. The compatibility installer for old clients uses the current user's
installation scope. The application identifier and credential storage remain unchanged.
Save pending settings before accepting the update.

Release setup and publication instructions: [docs/windows-updates.md](docs/windows-updates.md).
