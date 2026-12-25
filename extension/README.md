# VS Code extension

The [manifest](../package.json) registers the VS Meet Activity Bar view and **VS Meet: Open Room Setup**. The [entry point](src/extension.js) loads the HTML, CSS and JavaScript in `media/`. The [connection](src/connection.js) lives in the extension host, so hiding the sidebar keeps the room open. Only the call tab can request device access.

The extension validates the form with [shared setup rules](../shared/setup.js). It sends the name, mode and optional code to the configured server. The server controls membership. Display names are self-reported, so verify your teammates before admitting them.

The [call bridge](src/voice.js) serves a temporary local page and forwards signaling over the existing room connection. The extension runs on the UI side to keep the listener on the computer with the microphone. Use **Join call** or select **Join call when admitted** before admission. See the [call guide](../meeting/README.md) and [development checks](../docs/development.md). Native file and editor integration follow in Phases 6 and 7.
