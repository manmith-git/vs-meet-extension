# Room server

For the portable build, extract the matching server ZIP and follow the [portable server instructions](../docs/portable-server.md). The ZIP already contains the production dependencies.

Run `npm ci` and `npm start` from the repository root with Node.js 24. The default address is `http://127.0.0.1:3737`. Check [the local health endpoint](http://127.0.0.1:3737/health) for a JSON response. Press Ctrl+C to stop the process. VS Code's combined debug configuration starts this service for you.

## Connect multiple computers

For the Singapore preview, run **Run VS Meet** and choose **VS Meet · Singapore** in each sidebar. No local room server is required. The extension uses VS Code's desktop network for hosted HTTPS polling when available. Local and custom servers continue to use the Node.js client.

Use one trusted server for the whole team. A room code identifies a room only on the server that created it. The extension starts with HTTP long polling and upgrades to WebSocket when possible. Allow GET and POST on `/socket.io/` and disable proxy caching on that path. WebRTC media travels separately.

1. On a Node host with WebSocket support, install from the root with `npm ci --ignore-scripts`. Start one process with `npm start`. Use the hosting platform's `PORT`. If its proxy requires a network listener, set `HOST=0.0.0.0` on the service and restrict direct access to the backend port.
2. Configure a TLS endpoint with a valid certificate. Route `/socket.io/` to the server with WebSocket upgrades enabled and an idle timeout of at least 60 seconds. Use `/health` as the health check. Restrict access to the intended team and rate-limit new connections at the proxy before exposing the service.
3. In every VS Code instance select **Room server settings** and set `vsMeet.serverUrl` to the same HTTPS origin, for example `https://meet.example.org`. Use the origin alone, without a path, tokens or credentials. Plain HTTP is accepted only for loopback. Changes apply on the next connection.
4. Launch **Run VS Meet** on each computer and try the [acceptance checks](../docs/development.md). If connections fail, confirm the origin, TLS certificate and WebSocket route. If the room is missing, confirm that the host is online and both clients use the same server.

## Protocol and lifecycle

On a Phase 7 server the host can specify an editable file count when publishing a workspace. Each `edit:packet` identifies a current share and numeric file index. Only admitted guests can open a stream or submit changes to one they opened. Only the host can send initial text, accept revisions or reject changes. The server routes updates to subscribed guests and clears subscriptions when sharing stops. See [live editing](../docs/editing.md).

| Event | Direction | Purpose |
| --- | --- | --- |
| `room:enter` | Client to server | One Create or Join attempt per connection. Send mode, display name and optional code. |
| `room:state` | Server to client | Pending guests receive only the waiting state and code. Members receive the roster. Only the host receives pending requests. |
| `room:moderate` | Host to server | Approve or deny a pending request. With `canRemove`, the host can also send `remove` with an active guest's current ID. |
| `room:closed` | Server to client | Give a reason for denial, timeout, a full room or host departure. |
| `voice:join`, `voice:leave` | Member to server | Assign or revoke a voice ID without changing room membership. |
| `voice:mute`, `voice:camera` | Member to server | Publish the member's reported device states in the roster. |
| `voice:signal` | Member via server to peer | Forward an offer, answer, candidate or restart request between current voice IDs in one room. |
| Disconnect | Either direction | Remove the guest or cancel the request. A host disconnect closes the room for everyone. |
| `workspace:share` | Host to server | Announce a new snapshot ID or revoke it with null. |
| `workspace:read` | Guest to server | Request the current catalog or a file chunk by index. |
| `workspace:fetch` | Server to host | Forward an authorized request with the guest ID. Return data to the requester only after rechecking membership. |

The server accepts up to eight pending requests per room. A request expires after 60 seconds. Pending guests occupy no seats. Approval rechecks the [capacity](../shared/constants.js) before updating membership. At four participants, any remaining requests are rejected.

This development service holds room state in memory. Restarting it clears all rooms. There is no account verification, automatic reconnection or persistent session storage. The server sees display names, room codes, requested file lists and file data. It does not persist files or receive audio and video. See the [workspace limits and privacy model](../docs/workspace.md).

### Shutdown and removal

On shutdown the server invalidates room codes, clears pending requests and attempts to notify connected clients before closing. A restarted process has no previous sessions. A host can remove one guest without stopping the room. The server checks membership again when a delayed file response arrives. Guests need a new approval to return. See [recovery and revocation](../docs/reliability.md).

### Phase 8 presence and chat

Current room state advertises `social: true`. A client sends plain text with `chat:send` and requests an acknowledgement. The server checks membership, validates the text and assigns the sender, color, message ID and timestamp. It emits `chat:message` to current members, including the sender. There is no server transcript. The limit is eight messages per participant in a ten-second window.

`presence:set` carries a current share ID, file index and versioned anchor and active offsets. The server accepts at most 40 position updates per second per participant. Guests must first open that live file. The server forwards `presence:update` to the host and subscribed guests, excluding the sender. A null selection clears the previous position. After synchronization, `presence:refresh` asks existing editors to announce stationary cursors. See the [Phase 8 walkthrough](../docs/presence.md).

## Render Free configuration

The [Blueprint](../render.yaml) defines one Node web service in Singapore. It binds to all interfaces on the platform port and checks `/health`. The local F5 configuration still uses loopback. Choose **VS Meet · Singapore** in the sidebar to use the [hosted instance](https://vs-meet-rooms.onrender.com/health). Local remains the default. Render tracks `feat/phase-5-video` for automatic deployments. Despite its historical name, that branch now includes the 0.11.0 room protocol with read-only terminal output. Updating `main` alone does not deploy a server change.

For a controlled deployment, use the branch containing the Blueprint and review the free plan and workspace limits before applying it. Use the resulting HTTPS origin in **Room server settings** on every machine. Allow up to 90 seconds for the initial connection to a sleeping HTTPS instance. Cancel stops the attempt. A deployment or restart clears rooms, so create a new code afterward.

This preview limits signaling per socket and allows at most 200 simultaneous connections and 240 new connection attempts per minute across the instance. Room creation is unauthenticated. Use disposable test rooms with trusted peers and add authentication before production use. The server can see SDP and ICE candidates, which can contain network addresses. Keep those details out of logs.
