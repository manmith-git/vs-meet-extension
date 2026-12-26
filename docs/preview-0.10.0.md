## Pair program in VS Code with up to four people

Share selected files, edit together with live cursors, chat and join a WebRTC voice or video call. The host approves each guest and controls which changes reach disk.

### Join the hosted preview

1. Download **vs-meet-extension-0.10.0.vsix** below. In desktop VS Code, run **Extensions: Install from VSIX…** and select the file.
2. Run **VS Meet: Open Room Setup**. Everyone chooses **VS Meet · Singapore**. The free server may take about a minute to wake up.
3. Create a room, share the code privately and admit your teammates. Select **Join call** for voice or video. Both devices start off.

The server ZIP is optional. To self-host, extract **vs-meet-server-0.10.0.zip** and run `node server/index.js` with Node.js 24. **SHA256SUMS.txt** lists both download hashes.

### Preview limits

Use trusted teammates and disposable projects. The server can read chat, shared files and edits. Direct calls can expose network addresses and some networks require TURN. Ending the room or restarting the server expires the code. The host must use **VS Meet: Save Shared File to Disk** to persist reviewed changes.

[Installation and checksums](https://github.com/manmith-git/vs-meet-extension/blob/v0.10.0/docs/distribution.md) · [Live editing](https://github.com/manmith-git/vs-meet-extension/blob/v0.10.0/docs/editing.md) · [Report an issue](https://github.com/manmith-git/vs-meet-extension/issues)
