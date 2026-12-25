# How a VS Meet session will work

This is the target design. The [roadmap](../ROADMAP.md) lists the checks for each phase.

## Joining a room

```mermaid
flowchart TD
    A["Open VS Meet"] --> B{"Create or join?"}
    B -->|Create| C["Create a room"]
    C --> D["Server issues a room code"]
    D --> E["Host shares the code"]
    B -->|Join| F["Enter name and room code"]
    E --> F
    F --> G{"Active room?"}
    G -->|No| F
    G -->|Yes| H{"Host approves?"}
    H -->|No| I["Deny access"]
    H -->|Yes| J{"Seat available?"}
    J -->|No| K["Room is full · 4/4"]
    J -->|Yes| L["Admit participant"]
    L --> M{"Host shared files?"}
    M -->|Yes| P["Browse read-only files"]
    L --> N["Offer microphone and camera controls"]
```

A host counts as the first participant. The server checks capacity and adds the guest in one operation after approval. If two applicants compete for the last seat, only one succeeds. A second connection to the same participant's meeting UI must not take another seat.

A display name is a label. The server binds access to an approved session. Leaving or removal revokes that session. Ending the room invalidates the code, closes peer connections, stops capture and removes temporary state.

## Who handles which data?

| Data | Route | Lifetime |
| --- | --- | --- |
| Join requests, roles and presence | Extension ↔ Node.js server over Socket.IO | Active room |
| WebRTC offers, answers and ICE candidates | Meeting clients via the signaling server | Connection setup and renegotiation |
| Voice and video | WebRTC between peers, with TURN relay when necessary | Live call |
| File requests | Guest extension ↔ server ↔ host extension | On demand |
| Text edits | Yjs updates relayed to authorized editors | Session, with saved files on the host |

### Calls

Four participants create six peer connections across the room, three per participant. The [call page](../meeting/README.md) uses HTML, CSS and JavaScript in VS Code's integrated browser or an external browser. The extension forwards signaling over its approved session. The lower voice ID initiates each pair's connection. Each pair reserves separate audio and video transceivers. Replacing one track keeps the other active. Camera state travels with the roster so remote tiles can immediately return to an avatar when someone stops sharing.

```mermaid
flowchart TD
    A[Approved member] --> B[Open local call tab]
    B --> C{Valid one-time link?}
    C -->|No| D[Reopen from sidebar]
    D --> B
    C -->|Yes| E[Join with devices off]
    E --> F[Receive media]
    F -->|Unmute| G{Microphone allowed?}
    G -->|Yes| H[Send microphone track]
    G -->|No| F
    H -->|Mute| F
    F -->|Start video| V{Camera allowed?}
    V -->|Yes| W[Send camera track]
    V -->|No| F
    W -->|Stop video| F
    W --> J
    F --> J[Leave call]
    H --> J
    J --> K[Keep room seat]
```

### Files and live edits

The host selects one folder and confirms a subset of the preview. The guest extension uses an Explorer tree and a read-only [FileSystemProvider](https://code.visualstudio.com/api/extension-guides/virtual-workspaces). The guest requests the catalog when opening Explorer and fetches 12 KiB chunks as files open. The host answers from the approved snapshot in memory. The relay checks the guest and snapshot both before forwarding and before replying. See [workspace sharing](workspace.md).

The host must check each request against the selected root, exclusions and permissions, including resolved symlink targets. Start with read-only access. Exclude secrets, Git internals, dependency folders and paths listed in `.vsmeetignore`. Do not grant terminal access.

Use one [Yjs](https://docs.yjs.dev/) document per shared text file. Tag local and remote changes to avoid echoing an update back to its sender. Keep cursor presence separate from saved text. When the host saves, report success only after the write completes.

### Privacy boundary

A relay handling file contents and edits can read them in this design. Document that boundary before enabling file sharing. Ending a room can stop future access but cannot recall copies already received by a guest. See the [security policy](../SECURITY.md).
