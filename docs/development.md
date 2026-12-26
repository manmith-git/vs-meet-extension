# Development guide

## Run the project locally

Install Git and Node.js 24 with npm. Open a terminal in the repository root.

```sh
node --version
npm ci
npm run check
```

A successful run ends with zero failing tests. Node's test runner starts temporary servers on available loopback ports. No API keys, existing services or device permissions are needed. Run `npm test` to repeat the suite. On Windows, use `npm.cmd` if PowerShell blocks the npm script.

## Repository map

| Directory | Responsibility |
| --- | --- |
| [extension](../extension/README.md) | VS Code commands, sidebar, file provider and editor integration |
| [meeting](../meeting/README.md) | HTML, CSS, JavaScript and WebRTC media controls |
| [server](../server/README.md) | Room admission, signaling and workspace authorization |
| [shared](../shared/constants.js) | Shared room limits and media defaults |
| [tests](../tests/repository.test.js) | Automated checks for the repository and settings |
| [docs](architecture.md) | Architecture and contributor setup |

The root package is the VS Code extension. Its private flag prevents accidental npm publication. The source is public under the MIT license.

## Phase 2 acceptance checklist

1. Open the repository root in desktop VS Code 1.100 or newer. In Run and Debug, select **VS Meet + local server** and press F5. If a server is already running, select **Run VS Meet** instead.
2. Find VS Meet in the Activity Bar and navigate the sidebar with Tab and Enter.
3. Enter a display name and switch between Create Room and Join Room without losing the name.
4. Verify that an empty name and a malformed room code produce accessible validation messages.
5. Confirm that opening the sidebar never starts the microphone or camera.

## Phase 3 acceptance checklist

For a single computer, run the combined debug configuration once. To test another participant, launch a separate development window from the root in a terminal with the following command. The separate user data directory keeps the two development sessions independent.

```sh
code --new-window --user-data-dir .vscode-test/guest --extensionDevelopmentPath=. --disable-extensions tests/fixture
```

1. In both development windows, open **VS Meet: Open Room Setup**. Give each participant a distinct display name.
2. Create a room and copy the code. In the guest window, choose **Join Room**, paste the code and click **Request to join**. Confirm the guest sees a waiting screen.
3. Deny the request. Try again and admit it. Verify that both windows show two participants, including the host.
4. Hide and reopen the sidebar. Confirm membership persists. Leave as the guest and check the host count falls to one.
5. End the room as host and confirm the old code fails. Stop the combined debug session to stop its local server.

Run `node --test tests/rooms.test.js` to exercise more clients, including simultaneous approvals and replacement of a departed guest. See [server configuration](../server/README.md) for testing across machines.

## Phase 5 call checks

Run `npm run check` for the room and voice protocol tests. For an optional WebRTC test, pass the path of an installed Chromium-based browser. This example uses Edge on Windows.

```powershell
node scripts/voice-smoke.js "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"
```

The script creates a disposable profile, opens four local tabs, uses fake cameras and microphones and disables sound output. It simulates a permission denial, checks decoded video frames and audio energy from three peers per tab, requests ICE restarts, stops one camera, checks continued audio, mutes one participant and checks that ending the room releases every track. It uses no STUN or TURN servers.

### Manual acceptance

1. Follow the room checks with one host and three guests. Choose **VS Meet · Singapore** on every client or use one shared HTTPS server. Test on two networks with headphones.
2. Select **Join call** in each sidebar. Check that each participant sees four people, starts muted and can hear others after they unmute. Verify **Enable sound** if autoplay is blocked.
3. Deny one microphone prompt. Confirm that participant can listen and remain in the room. Grant access to speak and verify independent mute from both the tab and sidebar.
4. Select **Start video** on each device. Check the 2×2 layout and mirrored self-preview. Stop one camera from the sidebar and verify that the camera indicator disappears, the other tiles remain active and everyone can still hear each other. Test a denied camera prompt too.
5. Switch to a source file, confirm background audio and return to voice. Try **Move call to browser**. Confirm the new tab starts muted and the old input stops.
6. Interrupt a media path while keeping signaling connected. Verify recovery. Close one tab and rejoin from the sidebar without consuming an extra seat. End the room and check microphone indicators.
7. Repeat with [relay-only settings](../meeting/README.md) on each computer. Record the OS, VS Code version and results without logging credentials, SDP or addresses.

### Local verification on 25 December 2026

On Windows with VS Code 1.151.1 the integrated browser opened muted and closing its tab preserved the room. Edge 159 decoded all twelve inbound video streams and received audio from every peer on loopback with synthetic devices. Physical cameras and microphones, background playback, separate networks and a real TURN relay still need manual verification.

## Phase 6 workspace checks

Run `node --test tests/workspace.test.js tests/explorer.test.js` for preview filters, three guests, authorization, revocation, blocked WebSocket upgrades and read-only provider checks. Link fixtures need permission to create filesystem links. Windows reports a skip when the test account lacks permission.

Choose **Test VS Meet workspace** in Run and Debug to exercise a real VS Code document using a synthetic local room. Follow the [workspace walkthrough](workspace.md) for a manual check. Confirm a guest cannot save to the share and that the host can stop sharing during a call.

## Phase 7 editing checks

Run `node --test tests/editing.test.js` for concurrent operations, a four-editor room, rejoining, access checks and host saves. **Test VS Meet workspace** in Run and Debug exercises real VS Code documents with synthetic local data, including read-only and live files. The test writes its result to `.vscode-test/workspace-result.txt`. For a manual run, follow [Live editing](editing.md).

## Phase 8 presence and chat checks

Follow the [two-window walkthrough](presence.md) to check the sidebar and editor together. Run `node --test tests/social.test.js tests/cursors.test.js` for room isolation, chat validation, simultaneous edits, editor decorations and cleanup. **Test VS Meet workspace** also checks a guest selection, a host cursor, chat delivery and switching to a private tab in a native editor.

For an optional sidebar check, pass the executable path of an installed Chromium browser. The script loads the real sidebar with a simulated VS Code bridge and checks plain text rendering, deduplication, drafts, limits and cleanup.

```powershell
node scripts/chat-smoke.js "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"
```

## Phase 9 reliability checks

Run `node --test tests/reliability.test.js` for simultaneous admission, removal, transport drops, an in-flight file read and a server restart on the same port. Use **Test VS Meet workspace** to verify that a recovered draft opens as an untitled plain-text editor. Follow the [restart walkthrough](reliability.md#repeat-the-restart-check) for manual testing.

The sidebar check above also exercises the recovery controls. The four-person WebRTC check removes an active guest and verifies that the guest releases both synthetic devices before the host closes the room.

## Phase 10 distribution checks

Run `npm run package` and `npm run verify:release`. The verification starts the extracted server on loopback and exercises four clients from the unpacked VSIX. Use the [clean install steps](distribution.md#verify-the-installed-extension) for native activation and sidebar checks.

## Singapore deployment check

Choose **Test VS Meet Singapore** in Run and Debug to create a temporary hosted room with four synthetic participants. This opt-in test sends sample text and call signaling to the hosted server. It checks admission, chat, snapshot reads and revocation, live edits, cursors, guest removal and room cleanup. It never requests a microphone or camera. Results appear in `.vscode-test/hosted-result.txt`. Use the manual call checks above to verify media across networks.

[Return to the README](../README.md)
