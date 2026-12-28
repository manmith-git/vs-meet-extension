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
    M -->|Yes| P["Open snapshot or live editor"]
    L --> N["Offer microphone and camera controls"]
    L --> O["Enable room chat"]
    P --> Q{"Live editing?"}
    Q -->|Yes| R["Show cursors and selections"]
```

A host counts as the first participant. The server checks capacity and adds the guest in one operation after approval. If two applicants compete for the last seat, only one succeeds. A second connection to the same participant's meeting UI must not take another seat.

A display name is a label. The server binds access to an approved session. Leaving or removal revokes that session. Ending the room invalidates the code, closes peer connections, stops capture and removes temporary state.

## Who handles which data?

| Data | Route | Lifetime |
| --- | --- | --- |
| Join requests and roles | Extension ↔ Node.js server over Socket.IO | Active room |
| Room chat | Server forwards plain text to admitted members | Latest 100 messages per connected client |
| Cursor and selection | Server routes live file offsets to the host and subscribed guests | Current live editor |
| WebRTC offers, answers and ICE candidates | Meeting clients via the signaling server | Connection setup and renegotiation |
| Voice and video | WebRTC between peers, with TURN relay when necessary | Live call |
| File requests | Guest extension ↔ server ↔ host extension | On demand |
| Text edits | Approved guests send text operations to the host via Socket.IO | Session, with reviewed revisions saved on the host |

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

The host selects one folder and confirms a subset of the preview. The guest extension uses a native workspace folder and a read-only [FileSystemProvider](https://code.visualstudio.com/api/extension-guides/virtual-workspaces). The guest requests the catalog when opening Explorer and fetches 12 KiB chunks as files open. The host answers from the approved snapshot in memory. The relay checks the guest and snapshot both before forwarding and before replying. See [workspace sharing](workspace.md).

The host must check each request against the selected root, exclusions and permissions, including resolved symlink targets. Start with read-only access. Exclude secrets, Git internals, dependency folders and paths listed in `.vsmeetignore`. File sharing never grants command execution.

For [live editing](editing.md), the host maintains text and a revision number per selected file. A guest opens a fresh copy from the host, then sends one pending operation at a time. Each operation retains, inserts or deletes UTF-16 units. The host transforms older operations over its latest 96 accepted changes, validates the result and orders concurrent insertions by acceptance. An expired base revision is rejected. Peers rebase queued changes against incoming revisions. The sender treats its own accepted change as an acknowledgement.

The editable virtual provider uses a separate URI scheme. The original path and disk identity stay in the host's preview. A save command requires local confirmation, checks the selected revision and original file contents, and reports success after the write completes. Closing the room discards live documents. A returning guest needs fresh admission and receives the current text.

### Terminal output

The host selects a specific terminal and confirms the current participants. VS Code shell integration exposes new command output. The client removes control characters and sends acknowledged frames. The relay validates the sender, audience at start, stream ID, text and rate. It forwards frames only to admitted guests without storing history. A membership change clears the stream. The viewer is a transient pseudoterminal without an input handler. See [terminal sharing](terminal.md).

### Presence and chat

The server assigns each admitted participant one of four colors. The sidebar and editor use the same color for that participant. Chat works independently of file sharing and calls.

Each editor sends its primary selection against a confirmed revision. Peers translate the two offsets across accepted changes and any queued local edits. Opening a file prompts other participants to resend their current positions. Switching to a private file clears the previous position without sending the new file name. See [room chat and live cursors](presence.md).

### Recovery and revocation

The host can revoke one guest's session. The server checks the host's connection and the target's current membership. The guest drops chat, file bindings and the call bridge. A dropped guest can request a new seat and receives a fresh copy only after host approval.

A host disconnect or server restart ends the room. If the host extension survives, it retains only changed, unsaved file drafts in memory for [local recovery](reliability.md). The sidebar receives the count. The host selects files through VS Code and opens them in untitled editors. Creating a new room starts with an empty share.

### Privacy boundary

The relay can read shared files, edits, cursor positions, chat messages and shared terminal output. Ending a room stops future access but cannot recall copies already received by a guest. See the [security policy](../SECURITY.md).
