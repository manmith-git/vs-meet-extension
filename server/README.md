# Room server

Run `npm ci` and `npm start` from the repository root with Node.js 24. The default address is `http://127.0.0.1:3737`. Check [the local health endpoint](http://127.0.0.1:3737/health) for a JSON response. Press Ctrl+C to stop the process. VS Code's combined debug configuration starts this service for you.

## Connect multiple computers

Use one trusted server for the whole team. A room code identifies a room only on the server that created it.

1. On a Node host with WebSocket support, install from the root with `npm ci --ignore-scripts`. Start one process with `npm start`. Use the hosting platform's `PORT`. If its proxy requires a network listener, set `HOST=0.0.0.0` on the service and restrict direct access to the backend port.
2. Configure a TLS endpoint with a valid certificate. Route `/socket.io/` to the server with WebSocket upgrades enabled and an idle timeout of at least 60 seconds. Use `/health` as the health check. Restrict access to the intended team and rate-limit new connections at the proxy before exposing the service.
3. In every VS Code instance select **Room server settings** and set `vsMeet.serverUrl` to the same HTTPS origin, for example `https://meet.example.org`. Use the origin alone, without a path, tokens or credentials. Plain HTTP is accepted only for loopback. Changes apply on the next connection.
4. Launch **Run VS Meet** on each computer and try the [acceptance checks](../docs/development.md). If connections fail, confirm the origin, TLS certificate and WebSocket route. If the room is missing, confirm that the host is online and both clients use the same server.

## Protocol and lifecycle

| Event | Direction | Purpose |
| --- | --- | --- |
| `room:enter` | Client to server | One Create or Join attempt per connection. Send mode, display name and optional code. |
| `room:state` | Server to client | Pending guests receive only the waiting state and code. Members receive the roster. Only the host receives pending requests. |
| `room:moderate` | Host to server | Approve or deny a pending request by its server-issued ID. |
| `room:closed` | Server to client | Give a reason for denial, timeout, a full room or host departure. |
| Disconnect | Either direction | Remove the guest or cancel the request. A host disconnect closes the room for everyone. |

The server accepts up to eight pending requests per room. A request expires after 60 seconds. Pending guests occupy no seats. Approval rechecks the [capacity](../shared/constants.js) before updating membership. At four participants, any remaining requests are rejected.

This development service holds room state in memory. Restarting it clears all rooms. There is no account verification, automatic reconnection or persistent session storage. The server sees display names and room codes. It does not receive source files, audio or video.
