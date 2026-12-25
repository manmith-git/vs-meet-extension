# VS Meet

**A shared coding session for one host and up to three guests in VS Code.**

Imagine inviting a teammate to fix a bug. You select a project folder, share a room code and approve their request. They open the file in their own editor, you talk through the problem, and both of you can edit the same function.

**Phase 5 · Video preview** — Talk and see up to three teammates in a 2×2 grid. Both devices start off. Switch video on or off independently of audio, or leave the call while staying in the room. Shared editing is planned.

[Session flowchart](docs/architecture.md) · [Roadmap](ROADMAP.md) · [Development setup](docs/development.md) · [Contributing](CONTRIBUTING.md)

## Design decisions

| Area | Plan |
| --- | --- |
| Rooms | Four people including the host, nine-character room codes and host approval |
| Calling | WebRTC mesh with up to three connections per person, STUN by default and optional TURN |
| Meeting UI | HTML, CSS and vanilla JavaScript, with a 2×2 video grid |
| Workspace | VS Code Explorer and native editors backed by a virtual file system |
| Collaboration | Yjs for concurrent edits, cursor presence and selections |
| Backend | Node.js, Express and Socket.IO with temporary in-memory rooms |

## Check the project

With Git, Node.js 24 and npm installed, run the following in a terminal.

```sh
git clone --branch feat/phase-5-video https://github.com/manmith-git/vs-meet-extension.git
cd vs-meet-extension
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

**To meet across computers**, choose **VS Meet · Singapore** under **Room server** on every machine before creating or joining a room. The [hosted preview](https://vs-meet-rooms.onrender.com/health) runs on Render Free. A sleeping instance can take about a minute to start. Use test names and trusted teammates. Direct media can reveal network addresses to peers.

The default **Local server** keeps signaling on this computer. For self-hosting, set **Room server settings** on each client. See the [server guide](server/README.md).

## Get involved

The [roadmap](ROADMAP.md) covers the remaining network tests and planned workspace integration. See the [development guide](docs/development.md) for the project layout and acceptance checks.

Read the [community guidelines](CODE_OF_CONDUCT.md) before contributing. Use the [security policy](SECURITY.md) to report a vulnerability privately.

[MIT License](LICENSE) · [Changelog](CHANGELOG.md)
