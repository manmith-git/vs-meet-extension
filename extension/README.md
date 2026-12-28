# VS Code extension

Phase 7 adds an opt-in [editing session](src/editing.js) and [native editor binding](src/liveEditor.js). Open the shared copy from Explorer. The [editing guide](../docs/editing.md) explains host saves, disconnects and limitations.

Phase 8 adds [room chat and live cursors](../docs/presence.md). The extension keeps recent messages in memory. The [presence module](src/presence.js) tracks positions through edits and the [editor decorations](src/cursors.js) show teammates in visible shared files.

The [manifest](../package.json) registers the VS Meet Activity Bar view and **VS Meet: Open Room Setup**. The [entry point](src/extension.js) loads the HTML, CSS and JavaScript in `media/`. The [connection](src/connection.js) lives in the extension host, so hiding the sidebar keeps the room open. Only the call tab can request device access.

The extension validates the form with [shared setup rules](../shared/setup.js). It sends the name, mode and optional code to the configured server. The server controls membership. Display names are self-reported, so verify your teammates before admitting them.

The [call bridge](src/voice.js) serves a temporary local page and forwards signaling over the existing room connection. The extension runs on the UI side to keep the listener on the computer with the microphone. Use **Join call** or select **Join call when admitted** before admission. See the [call guide](../meeting/README.md) and [development checks](../docs/development.md).

The [folder preview](src/snapshot.js) filters local files before confirmation. The [workspace session](src/workspace.js) serves selected bytes on demand. The [Explorer integration](src/explorer.js) registers virtual file providers. The [workspace adapter](src/folders.js) appends the shared folder alongside the guest's own project. The [terminal adapter](src/terminal.js) shares future command output with guests on request. See the [workspace guide](../docs/workspace.md).
