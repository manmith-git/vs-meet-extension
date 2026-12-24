# VS Code extension

The [manifest](../package.json) registers the VS Meet Activity Bar view and **VS Meet: Open Room Setup**. The [entry point](src/extension.js) loads the HTML, CSS and JavaScript in `media/`. The [connection](src/connection.js) lives in the extension host, so hiding the sidebar keeps the room open. Neither device switch starts capture.

The extension validates the form with [shared setup rules](../shared/setup.js). It sends the name, mode and optional code to the configured server. The server controls membership. Display names are self-reported, so verify your teammates before admitting them.

The [development guide](../docs/development.md) lists the first acceptance checks. Native file and editor integration follow in Phases 6 and 7.
