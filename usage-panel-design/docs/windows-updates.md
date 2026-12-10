# Windows application updates

## Current delivery

The app is connected to the public `sleevesun/sub2api-usage-widget` repository.
Version 0.3.0 introduced signed Tauri updates for Windows x64; v0.4.3 retains
the same application identifier, signing public key and endpoint:
`https://github.com/sleevesun/sub2api-usage-widget/releases/latest/download/latest.json`.
The endpoint follows the latest published stable Release. v0.3.0 can check,
download and apply the higher signed release from its existing settings panel.
Already released clients through v0.4.2 use the NSIS installer even when the old
copy was portable. Clients with the in-place updater download the signed portable
EXE, replace the running program at its existing path, and reopen it. The folder
must be writable. For the first transition from an older portable client, exit it
and manually replace its EXE with the new portable build to avoid running NSIS.
The update source must remain publicly downloadable without
an embedded GitHub token. A machine that cannot reach GitHub may fail to check
or download updates with the GitHub-only releases through v0.4.4. New builds check the Gitee manifest first and use the GitHub endpoint as fallback for manifest discovery.

## Signing material

The updater public key is committed in `src-tauri/tauri.conf.json`. The encrypted
private key and its password are local files outside the checkout:

```text
%USERPROFILE%\.codex\keys\sub2api-usage-widget\updater.key
%USERPROFILE%\.codex\keys\sub2api-usage-widget\updater-password.txt
%USERPROFILE%\.codex\keys\sub2api-usage-widget\updater.key.pub
```

Back up the private key and password in a secure location. Do not regenerate or
replace the key for later releases: installed clients trust the existing public
key. Never paste either private file into an issue, source file or build log.
Updater signing is separate from Windows Authenticode publisher signing. No
Windows publisher certificate is configured by this change.

For GitHub builds, the repository owner must add these Actions repository secrets
under Settings → Secrets and variables → Actions:

- `TAURI_SIGNING_PRIVATE_KEY`: the contents of `updater.key`.
- `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`: the contents of `updater-password.txt`.

The initial Release can be published from the verified local artifacts without
uploading signing secrets. Configure these secrets separately when enabling
cloud signing. The workflow skips builds with a notice until both are configured;
it also skips already published versions without changing their assets.

## Local release

From `usage-panel-design`:

```powershell
pnpm install --frozen-lockfile
pnpm test:data
pnpm test:usage
pnpm test:windows
pnpm test:bench
pnpm test:updates
cargo test --locked --manifest-path src-tauri/Cargo.toml --lib
pnpm release:windows
```

The build script reads the protected local signing files without printing them,
generates the installer, signs both Windows EXEs, prepares the manifest, and
verifies both files with the embedded public key. Verification also rejects
tampering without executing either file. Output:

```text
release/vVERSION/Sub2API-Usage_VERSION_x64-portable.exe
release/vVERSION/Sub2API-Usage_VERSION_x64-portable.exe.sig
release/vVERSION/Sub2API-Usage_VERSION_x64-setup.exe
release/vVERSION/Sub2API-Usage_VERSION_x64-setup.exe.sig
release/vVERSION/latest.json
release/vVERSION/SHA256SUMS
```

Upload these exact six files to the matching `vVERSION` Release. Both manifest
URLs include the tag and the exact filename; renaming assets breaks
updates. Keep all assets from the same successful build. The portable EXE is
copied from the executable used to generate the installer, without a second build.

## Subsequent releases

1. Increment `package.json`, `src-tauri/Cargo.toml` and `src-tauri/tauri.conf.json`
   to the same higher stable version. Refresh the Cargo lockfile for the package
   version and add `docs/releases/vVERSION.md` with the release notes.
2. Run the local release checks. After approved source changes are pushed,
   pushing `vVERSION` triggers the repository-root
   `.github/workflows/release-windows.yml`. Manual workflow dispatch builds
   downloadable artifacts without publishing a release.
3. A tag build prepares a **draft** Release containing both EXEs, their signatures
   and `latest.json`. Check that all assets are present, the tag/version matches
   and the installer works, then explicitly publish it as a stable Release and
   make it the latest release. Drafts and prereleases are not a stable update.
   The workflow refuses to replace assets for an already published tag; corrections
   require a higher version and a new tag. Reruns may only update a draft.
4. With 0.3.0 installed on a test machine, check for the higher version, confirm
   the notes, accept installation and verify the new version, saved API settings,
   window/orb behavior and tray. This full upgrade cannot be verified before a
   higher signed release is available. Do not test by publishing a fake version
   or downgrade to all users.

The manifest keeps `windows-x86_64` for old clients and adds
`windows-x86_64-portable` for in-place updates. Keep both entries in stable releases.
Test the portable flow from a renamed EXE in a writable directory, including
restart at the original path and cleanup of the temporary backup. macOS and Linux update
distribution require their own build/signing/platform entries.
The existing macOS workflow remains available for manual artifact builds and
does not publish or change stable Releases.

## Gitee mirror

After signing both Windows artifacts, run `node scripts/prepare-update-release.mjs --gitee ChordSun/sub2api-usage-widget` from the app directory. This prepares `release-gitee/vVERSION/` with the same signed binaries, their signatures, a Gitee-specific manifest, and matching checksums. Upload the binaries under the matching Gitee `vVERSION` release. Verify both downloads and then publish the mirror manifest at the branch path used by the client.

Windows packaging prepares and verifies both sets of artifacts. Publish the Gitee manifest last at `https://gitee.com/ChordSun/sub2api-usage-widget/raw/main/latest.json`. Keep this file in place when synchronizing the source repository.