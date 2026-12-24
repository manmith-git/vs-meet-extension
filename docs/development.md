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

## Before Phase 4

Test microphone and camera consent in VS Code's integrated browser, including denial, background audio and cleanup. Record OS, VS Code version and observed behavior.

[Return to the README](../README.md)
