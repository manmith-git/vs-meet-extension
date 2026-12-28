# VS Meet roadmap

The first release targets desktop VS Code, one host and up to three guests. Each phase ends with a check that another contributor can repeat. The order can change as we test the design.

| Phase | Deliverable | How to verify |
| --- | --- | --- |
| 1 | Repository and community docs | A clean checkout has an MIT license, working documentation links and repeatable checks. |
| 2 | Extension sidebar | In an Extension Development Host, open VS Meet, enter a name and navigate between Create and Join with the keyboard. Verify media permission prompts on desktop. |
| 3 | Room management | Create a nine-character code, approve three guests, reject a fifth person and admit a replacement after a guest leaves. |
| 4 | Voice | Four people hear each other, mute independently and reconnect across two networks. Repeat with TURN relay. |
| 5 | Video | Show four tiles in a 2×2 grid. Turning off a camera releases it without interrupting audio. |
| 6 | Shared workspace | Guests browse permitted files in Explorer. Read-only guests cannot save. Excluded paths stay inaccessible. |
| 7 | Concurrent editing | Two people edit the same document. After reconnect, both see identical text and the host saves it once. |
| 8 | Presence and chat | Cursors and selections track edits. Leaving clears presence. Chat stays in its room. |
| 9 | Reliability and security | Test simultaneous joins, dropped connections, revoked access, host exit and server restarts. |
| 10 | [Distribution](docs/distribution.md) | Verify a clean VSIX install and a self-hosted deployment from the release instructions. |
| 11 | Current workspace and [read-only terminal sharing](docs/terminal.md) | Mount and revoke both kinds of share, stream a build, change membership and check the clean VSIX install. |

## Scope

Use JavaScript throughout and plain HTML and CSS for the meeting interface. Keep rooms temporary. Guest command input, remote execution, port forwarding, recordings and persistent accounts are outside the first release.

[Read the architecture](docs/architecture.md) · [Contribute](CONTRIBUTING.md)
