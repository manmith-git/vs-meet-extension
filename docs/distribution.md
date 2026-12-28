# VS Meet 0.11.0 · Installation and distribution

This preview targets desktop VS Code 1.100 or newer. Each participant installs the VSIX. **VS Meet · Singapore** hosts rooms for the team. Node.js 24 is required only to run your own server or build from source.

## Install the preview

Download the [0.11.0 GitHub preview](https://github.com/manmith-git/vs-meet-extension/releases/tag/v0.11.0) or build from source. The hosted server supports 0.11.0. For self-hosting use the matching server ZIP.

| File | Purpose |
| --- | --- |
| `vs-meet-extension-0.11.0.vsix` | Extension for every desktop |
| `vs-meet-server-0.11.0.zip` | Portable Node.js room server with production dependencies |
| `SHA256SUMS.txt` | SHA-256 hashes for both files |

Compare each hash with the value from the trusted build. In PowerShell, run `Get-FileHash -Algorithm SHA256 *.vsix,*.zip` in the download folder. On Linux, run `sha256sum -c SHA256SUMS.txt`. A matching checksum alone does not identify the publisher.

1. In VS Code, open **Extensions**, select **… → Install from VSIX…**, and select the VSIX. Alternatively, run `code --install-extension vs-meet-extension-0.11.0.vsix`. Reload the window if prompted.
2. Run **VS Meet: Open Room Setup** and choose **VS Meet · Singapore** on every computer. For local testing, follow the self-hosting instructions below and choose **Local server**.
3. Enter a display name, create a room and copy the code. A teammate can join with the same server and code. The host chooses **Admit**.
4. Try **Room chat**, then open a call with both devices off. For coding, choose **Share for live editing…** and select disposable text files. Use **Add to current workspace** in each [prepared window](workspace.md#use-the-current-workspace) or **Open a shared file…**. The host reviews changes before writing to disk.
5. End the room. If you started a local server, press Ctrl+C in its terminal. For recovery limits, see [connection recovery](reliability.md).

### Optional self-hosting

Extract the server ZIP into its own folder. In that folder, run `node server/index.js`. No npm install or build is needed. Leave the terminal running. Check [server health](http://127.0.0.1:3737/health) for `{"status":"ok"}`.

Local server always points to the current computer. For internet use, run one [portable server](portable-server.md) behind trusted HTTPS or use the matching source revision on a managed service. In **Room server settings**, set `vsMeet.serverUrl` to the HTTPS origin, without a path. Select **Custom server** on all clients.

Room codes expire on host exit or server restart. A sleeping service may need up to 90 seconds for initial connection. WebRTC calls may need a TURN relay on restrictive networks. Read the [call guide](../meeting/README.md) before testing outside a trusted network. A working room server alone does not guarantee media connectivity.

### Remove or roll back

Save any unsaved drafts before closing the room. From **Extensions**, uninstall VS Meet or choose **Install from VSIX…** with the previous trusted version. Stop the server and start its matching build. Create a fresh room and reapprove participants.

## Build from a clean checkout

Run these commands with Node.js 24 and npm in the repository root.

```sh
npm ci --ignore-scripts
npm run check
npm run package
npm run verify:release
```

The packaging script uses a local ZIP library, a fixed set of application files and the production dependencies in the lockfile. It writes an unsigned VSIX and a separate server ZIP. Verification checks the hashes and dependency versions, then extracts the archives outside the checkout. It runs the server entry point, checks health, admits three guests and exercises editing, cursors, chat, terminal output, call assets and guest removal. The test uses loopback and no physical devices.

## Verify the installed extension

Start with a fresh checkout or an unused `.vscode-test/release-0.11.0` folder. The following PowerShell commands install only into the test profile and extract the portable server beside it.

```powershell
$root = Join-Path $PWD '.vscode-test/release-0.11.0'
if (Test-Path $root) { throw 'Use a fresh test folder or checkout.' }
$profileArgs = @('--user-data-dir', "$root/user", '--extensions-dir', "$root/extensions")
code @profileArgs --list-extensions
code @profileArgs --install-extension "$PWD/dist/vs-meet-extension-0.11.0.vsix"
code @profileArgs --list-extensions --show-versions
Expand-Archive -LiteralPath 'dist/vs-meet-server-0.11.0.zip' -DestinationPath "$root/server"
```

The first list should be empty and the second should contain only `manmith-git.vs-meet-extension@0.11.0`. Open the checkout in VS Code and run **Test installed VS Meet VSIX** under **Run and Debug**. The test host loads the installed directory explicitly, checks its path, invokes the sidebar command, opens a temporary room with the extracted server and exchanges a chat message. Check `.vscode-test/install-result.txt` for the result.

## Marketplace package

GitHub Actions uses the [official packaging tool](https://code.visualstudio.com/api/working-with-extensions/publishing-extension) to produce the pre-release VSIX attached to the GitHub release. This does not submit it to the Marketplace. The offline build above is for local development.

Run the following from a clean checkout with npm registry access. The new build replaces the local VSIX and checksums in the build directory.

~~~sh
npm ci --ignore-scripts
npm run package:marketplace
npm run verify:release -- --marketplace
~~~

The build stages approved runtime files, packages them with **@vscode/vsce 4.1.1** and marks the VSIX as a pre-release. Verification checks the listing, MIT license, versioned links and package contents before running a four-client room with the extracted server. Recheck the downloaded VSIX in an isolated profile using the steps above.

Before submitting, sign in to [Manage publishers](https://marketplace.visualstudio.com/manage) and confirm you control **manmith-git**. If a different publisher ID is needed, change it in the extension manifest, launch configuration and installation instructions and rebuild. Keep credentials out of the repository. Submit only the verified VSIX as a pre-release after approval. A subsequent stable release needs a distinct, higher version.

## Marketplace checks

Use the [support guide](../SUPPORT.md) for issues. Run the VS Code workspace test once with a native shell and confirm the report includes **integrated shell output delivered**. A shell-unavailable result skips real output capture. Check a four-person room across two networks, including real devices, deny/retry permissions, and repeat a call with a working TURN relay. Rejoin after a host restart. Check the minimum supported VS Code version and the current stable build. Test on Windows, macOS and Linux before advertising cross-platform compatibility.

## Maintainer release checklist

- Update the manifest, lockfile, changelog, installation examples and versioned launch target together. Run the build and native checks above.
- Review the branch and CI results before merging. Pushing the `v0.11.0` tag to this repository triggers the preview release job. It waits for checks, builds the VSIX, server ZIP and checksums, then verifies the published downloads. The local build never publishes.
- For Render, review the branch and free plan in the existing service. Use one instance with `npm ci --omit=dev --ignore-scripts`, `npm start`, Node.js 24, `HOST=0.0.0.0` and the platform-provided port. Keep the health path at `/health`. Schedule deployment when rooms are empty. Verify health, admission, chat, shared editing and a call on the deployed origin before updating the hosted preview instructions.
- Check publisher access, public source links and the packaged preview on a clean profile before Marketplace submission.

[Back to VS Meet](../README.md)
