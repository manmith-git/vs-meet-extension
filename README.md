# VS Meet

**A shared coding session for one host and up to three guests in VS Code.**

Imagine inviting a teammate to fix a bug. You select a project folder, share a room code and approve their request. They open the file in their own editor, you talk through the problem, and both of you can edit the same function.

**Phase 2 · Sidebar preview** — Open the checkout in desktop VS Code and press F5. In the development window, run **VS Meet: Open Room Setup**. Create and Join validate your details locally. Calls and shared workspaces are still planned.

[Session flowchart](docs/architecture.md) · [Roadmap](ROADMAP.md) · [Development setup](docs/development.md) · [Contributing](CONTRIBUTING.md)

## Design decisions

| Area | Plan |
| --- | --- |
| Rooms | Four people including the host, nine-character room codes and host approval |
| Calling | WebRTC mesh with up to three connections per person, STUN and TURN |
| Meeting UI | HTML, CSS and vanilla JavaScript, with a 2×2 video grid |
| Workspace | VS Code Explorer and native editors backed by a virtual file system |
| Collaboration | Yjs for concurrent edits, cursor presence and selections |
| Backend | Node.js, Express and Socket.IO with temporary in-memory rooms |

## Check the project

With Git, Node.js 24 and npm installed, run the following in a terminal.

```sh
git clone https://github.com/manmith-git/vs-meet-extension.git
cd vs-meet-extension
npm ci
npm run check
```

These checks verify the repository and shared defaults. They do not start a meeting, use a camera or access a workspace.

## Get involved

The [next milestone](ROADMAP.md) is room management. See the [development guide](docs/development.md) for the project layout and acceptance checks.

Read the [community guidelines](CODE_OF_CONDUCT.md) before contributing. Use the [security policy](SECURITY.md) to report a vulnerability privately.

[MIT License](LICENSE) · [Changelog](CHANGELOG.md)
