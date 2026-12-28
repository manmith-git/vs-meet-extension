# VS Meet

**A shared coding session for one host and up to three guests in VS Code.**

Invite a teammate to review a bug. Share a room code, approve their request and choose the files they can read. They open the code in their own editor while you talk through the problem.

## Get started

This checkout is the **0.11.0 preview candidate**. For all features, install the [matching VSIX and room server](docs/distribution.md). The [published 0.10.0 preview](https://github.com/manmith-git/vs-meet-extension/releases/tag/v0.10.0) uses the previous Explorer view and lacks terminal sharing.

1. In desktop VS Code, choose **Extensions: Install from VSIX…** and select the extension package. Open **VS Meet: Open Room Setup**.
2. To see shared folders alongside your project, choose **Save workspace as…** before connecting if prompted. No files are shared by this step.
3. Choose the same server on each computer. Create a room, share its code privately, then admit each guest. Use **Join call** for audio and video.
4. Select **Share for live editing…**, choose safe files and confirm. Each participant can now select **Add to current workspace**. The new folder appears in the normal Explorer. **Open a shared file…** also works without workspace setup.
5. To show a test run, select **Share terminal output…** and choose one integrated terminal. Guests can follow new output in a read-only terminal.

Use disposable files and trusted teammates. The server can read chat, shared text, edits and shared terminal output. See [terminal sharing](docs/terminal.md) for privacy and compatibility.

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

## Share files

Use the matching server for guest removal, file sharing, live cursors and chat.

For live editing choose **Share for live editing…** and select text files up to 16 KiB each. Everyone opens the shared copy from **VS Meet · Live** in Explorer. The host uses **VS Meet: Save Shared File to Disk** to persist a reviewed revision. Ctrl+S updates the virtual buffer only.

Use **VS Meet + local server** with **Local server** selected on both clients. In the host sidebar choose **Share folder…**, review and select safe files, then confirm **Share snapshot**. Guests choose **Add to current workspace** or **Open a shared file…**. Select **Stop sharing** to revoke future access. The relay can read requested files and guests can keep copies. See the [workspace guide](docs/workspace.md) for exclusions and limits.

## Get involved

The [roadmap](ROADMAP.md) covers reliability, security and distribution. See the [development guide](docs/development.md) for the project layout and acceptance checks.

Read the [community guidelines](CODE_OF_CONDUCT.md) before contributing. Use the [security policy](SECURITY.md) to report a vulnerability privately.

[MIT License](LICENSE) · [Changelog](CHANGELOG.md)
