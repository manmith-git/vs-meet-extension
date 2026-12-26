# VS Meet portable room server

Extract the entire server ZIP to its own directory. Install Node.js 24. Open a terminal in the extracted directory, alongside this README. Dependencies are included.

```sh
node server/index.js
```

Open [the local health check](http://127.0.0.1:3737/health). It should return `{"status":"ok"}`. Keep the terminal open. Choose **Local server** on every VS Meet client on this machine. Press Ctrl+C to stop the process. Stopping it ends the rooms and expires the codes.

## Across computers

Run a single instance. Use the environment variables `HOST` and `PORT` to bind the server to the desired interface and port. The defaults are `127.0.0.1` and `3737`. Use `HOST=0.0.0.0` only behind a controlled network boundary.

Use a trusted HTTPS reverse proxy that forwards polling and WebSocket upgrades on `/socket.io/`. Disable proxy caching, set idle timeouts to at least 60 seconds and restrict access to the team. Set **VS Meet: Server URL** on each desktop to that HTTPS origin without a path, then select **Custom server**. Localhost always refers to the machine running the extension.

The server stores rooms in memory. The operator can see chat, signaling, shared text and edits. Room codes and display names do not verify a person's identity. Use trusted collaborators and disposable projects. This preview does not include authentication, TURN hosting or persistent storage.

[VS Meet source and guides](https://github.com/manmith-git/vs-meet-extension) · MIT license included in `LICENSE`.
