# Development guide

## Run the project locally

Install Git and Node.js 24 with npm. Open a terminal in the repository root.

```sh
node --version
npm ci
npm run check
```

A successful run ends with zero failing tests. The checks use Node's built-in test runner. No API keys, local services or device permissions are needed. Run `npm test` to repeat the suite. On Windows, use `npm.cmd` if PowerShell blocks the npm script.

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

1. Open the repository root in desktop VS Code 1.100 or newer. Press F5 and select **Run VS Meet** to launch a development window with the test folder.
2. Find VS Meet in the Activity Bar and navigate the sidebar with Tab and Enter.
3. Enter a display name and switch between Create Room and Join Room without losing the name.
4. Verify that an empty name and a malformed room code produce accessible validation messages.
5. Confirm that opening the sidebar never starts the microphone or camera.

Room admission requires Phase 3. Before wiring media into the sidebar, separately test microphone and camera consent in VS Code's integrated browser, including denial, background audio and cleanup. Record OS, VS Code version and observed behavior.

[Return to the README](../README.md)
