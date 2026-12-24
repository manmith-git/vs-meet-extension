# How a VS Meet session will work

This is the target design. The [roadmap](../ROADMAP.md) lists the checks for each phase.

## Joining a room

```mermaid
flowchart TD
    A["Open VS Meet"] --> B{"Create or join?"}
    B -->|Create| C["Choose a folder and access level"]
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
    L --> M["Open permitted workspace"]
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

Four participants create six peer connections across the room, three per participant. The meeting client uses HTML, CSS and JavaScript. Start muted with the camera off. Denying device permission should leave workspace access available. Test permission prompts, background audio, device release and the external browser fallback before committing to a specific VS Code media surface.

### Files and live edits

The host selects one folder and previews what will be shared. The guest extension exposes a virtual folder through VS Code's [FileSystemProvider](https://code.visualstudio.com/api/extension-guides/virtual-workspaces). Guests request files as they open them. Some language tools require local files, so test them separately.

The host must check each request against the selected root, exclusions and permissions, including resolved symlink targets. Start with read-only access. Exclude secrets, Git internals, dependency folders and paths listed in `.vsmeetignore`. Do not grant terminal access.

Use one [Yjs](https://docs.yjs.dev/) document per shared text file. Tag local and remote changes to avoid echoing an update back to its sender. Keep cursor presence separate from saved text. When the host saves, report success only after the write completes.

### Privacy boundary

A relay handling file contents and edits can read them in this design. Document that boundary before enabling file sharing. Ending a room can stop future access but cannot recall copies already received by a guest. See the [security policy](../SECURITY.md).
