# Share terminal output

Use the 0.11.0 extension and server together. The controls stay hidden on older servers. The host needs a trusted workspace and a terminal with [VS Code shell integration](https://code.visualstudio.com/docs/terminal/shell-integration). A guest needs only the VS Meet extension.

## Follow a build together

1. Admit the intended viewers. Open a fresh integrated terminal and wait for the prompt. On Windows, try Git Bash if the default profile lacks shell integration.
2. As host, select **Share terminal output…**, choose the terminal, review the audience and confirm **Share output**. The status bar now offers a stop button even when you switch to Explorer.
3. As guest, select **View read-only terminal**. Watch for the waiting message. Ask the host to run `echo hello` in the selected terminal. Try the same command in a private terminal and confirm that it stays private.
4. Choose **Stop sharing output** or close the selected terminal. Admitting, removing or losing a participant also ends the stream. The host must confirm a new audience before resuming.

## What travels

Only new command output from that shell is forwarded. The viewer has no input channel, no shell process and no replay. Guests can still copy text. Closing the viewer does not stop the host stream. To share privately again, the host must stop output first.

Use synthetic data. **The room server and all admitted guests can read the stream**, even if they never open the viewer. There is no secret detection. Output can include tokens, paths, application logs, echoed commands or prompts. Never run credential, payment or deployment commands in a shared terminal. Stop sharing before entering sensitive information.

This is plain text. Colors, cursor movement and full-screen applications are unsupported. Carriage returns become newlines. The client queues up to 65,536 UTF-16 units and sends frames up to 4,096 units. Sharing stops on overflow or an unconfirmed delivery. Rerun a smaller command after checking the connection.

## Design references

The [Live Share feedback repository](https://github.com/microsoft/live-share) and [documented terminal experience](https://learn.microsoft.com/en-us/visualstudio/liveshare/use/share-server-visual-studio-code) informed the design. VS Meet implements its own JavaScript protocol using [VS Code shell execution events](https://code.visualstudio.com/api/references/vscode-api#TerminalShellExecution) and a read-only pseudoterminal.

[Workspace guide](workspace.md) · [Installation](distribution.md)
