# VS Code extension

The [manifest](../package.json) registers the VS Meet Activity Bar view and **VS Meet: Open Room Setup**. The [entry point](src/extension.js) loads the HTML, CSS and JavaScript in `media/`. It validates form messages before returning a local preview. Neither device switch starts capture.

The [development guide](../docs/development.md) lists the first acceptance checks. Native file and editor integration follow in Phases 6 and 7.
