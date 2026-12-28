# VS Meet

**Pair program, talk and run a code review with up to four people in desktop VS Code.**

Create a room and invite up to three guests with a private code. Work in the same files with live cursors, follow a build in a read-only terminal and join a WebRTC call without leaving the project.

## Start a session

1. Install VS Meet in **desktop VS Code 1.100 or later**. For manual installation, download the [0.11.0 preview](https://github.com/manmith-git/vs-meet-extension/releases/tag/v0.11.0) and use **Extensions: Install from VSIX…**.
2. Run **VS Meet: Open Room Setup**. For shared folders, open a local project and choose **Save workspace as…** if prompted. You can also open individual shared files without preparing a workspace.
3. Select **VS Meet · Singapore** on every computer. No server installation is needed. Allow up to 90 seconds for the free service to wake up. **Local server** is for a server running on your computer.
4. Enter a display name, create a room and share the code privately. Guests choose **Join Room**. Verify each name before selecting **Admit**.
5. Select **Join call** for voice or video. The microphone and camera start off. Use the browser option if the call tab cannot access your devices.

## Work together

- **Share folder…** lets the host pick a read-only snapshot. **Share for live editing…** allows guests to edit selected text files up to 16 KiB each.
- **Add to current workspace** shows the shared folder alongside your project in Explorer. Only the host can write a reviewed revision to disk with **VS Meet: Save Shared File to Disk**.
- **Share terminal output…** streams new output from one shell with VS Code shell integration. Guests choose **View read-only terminal**. Membership changes stop the stream.

## Privacy and limits

Use trusted teammates and disposable projects. The room server can read chat, shared files, edits and terminal output. Guests can keep copies. Avoid credentials and personal data. Direct calls can expose network addresses to peers. Restrictive networks may need a TURN relay. Ending a room or restarting the server expires its code. Save changes before leaving.

[Self-hosting and installation](docs/distribution.md) · [Terminal privacy](docs/terminal.md) · [Support](SUPPORT.md) · [Report a security issue](SECURITY.md)

## Collaborate

Use [room chat and live cursors](docs/presence.md) to follow teammates. Choose a read-only snapshot or explicitly allow edits. The host reviews and saves changes to disk. See the [editing walkthrough](docs/editing.md).

The host can [remove guests](docs/reliability.md) during a session and recover unsaved drafts after a connection loss. A returning guest needs fresh approval.

[Session flowchart](docs/architecture.md) · [Roadmap](ROADMAP.md) · [Development setup](docs/development.md) · [Contributing](CONTRIBUTING.md)

## Design decisions

| Area | Plan |
| --- | --- |
| Rooms | Four people including the host, nine-character room codes and host approval |
| Calling | WebRTC mesh with up to three connections per person, STUN by default and optional TURN |
| Meeting UI | HTML, CSS and vanilla JavaScript, with a 2×2 video grid |
| Workspace | VS Code Explorer and native editors backed by a virtual file system |
| Collaboration | Host-ordered text operations with concurrent changes rebased in JavaScript |
| Backend | Node.js, Express and Socket.IO with temporary in-memory rooms |

## Check the project

From the repository root, run the following with Node.js 24 and npm.

```sh
npm ci
npm run check
```

The tests run temporary Socket.IO servers on loopback. They verify approval, the four-person limit, isolation and cleanup without opening a camera or sharing files.

## Try a room

1. Open this repository in desktop VS Code. Under **Run and Debug**, choose **VS Meet + local server** and press F5.
2. In the development window, run **VS Meet: Open Room Setup**. Enter a display name and select **Create room**.
3. Copy the code. A guest on the same server can select **Join Room**, enter the code and request access.
4. Select **Admit** or **Deny**. A guest can leave at any time. Ending the room or disconnecting the host invalidates the code.
5. Choose **Join call** in each sidebar. Select **Unmute** in the call tab to speak or **Start video** to share your camera. If sound is blocked, select **Enable sound**. See the [call guide](meeting/README.md) for browser fallback and privacy details.

**To meet across computers**, choose **VS Meet · Singapore** under **Room server** on every machine before creating or joining a room. Terminal controls appear only with the updated server. The [hosted preview](https://vs-meet-rooms.onrender.com/health) runs on Render Free. A sleeping instance can take about a minute to start. Use test names and trusted teammates. Direct media can reveal network addresses to peers.

The default **Local server** keeps signaling on this computer. For self-hosting, set **Room server settings** on each client. See the [server guide](server/README.md).

## Get involved

The [roadmap](ROADMAP.md) covers reliability, security and distribution. See the [development guide](docs/development.md) for the project layout and acceptance checks.

Read the [community guidelines](CODE_OF_CONDUCT.md) before contributing. Use the [security policy](SECURITY.md) to report a vulnerability privately.

[MIT License](https://github.com/manmith-git/vs-meet-extension/blob/v0.11.0/LICENSE) · [Changelog](CHANGELOG.md)
