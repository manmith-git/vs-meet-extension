# Meeting client

## Join a call

1. Create a room or wait for approval. Select **Join call**. Choose **Join call when admitted** during setup to open the tab automatically after admission.
2. The call tab lists people in the call. The sidebar lists everyone in the room. Microphone access is optional. If autoplay is blocked, select **Enable sound**.
3. Select **Unmute** to request microphone access. **Mute** releases the input track. You can also mute from the sidebar. Only the call tab can start capture.
4. Select **Start video** to share your camera with the call. Only your local preview is mirrored. Select **Stop video** in the tab or sidebar to release the camera while audio continues. Permission denial leaves other media active.
5. If the integrated browser cannot use your devices, choose **Move call to browser**. This closes the previous connection and joins muted. Older versions without the integrated browser command use the default browser.
6. Close the tab or choose **Leave call** to stay in the room. To return, use the sidebar again. Reloading the tab cannot reuse its one-time link.

## Privacy and connectivity

The extension serves its packaged page at a temporary loopback address. The one-time link expires after 60 seconds or on first use. The browser removes the fragment from the address bar. Invite teammates with the room code. Never share the call link.

The signaling server sees display names, device states and connection setup messages. Direct calls can expose IP addresses to other peers. The default [STUN service](https://developers.cloudflare.com/realtime/turn/) is `stun:stun.cloudflare.com:3478`. No relay account is enabled. Participants behind restrictive networks may be unable to connect. Only admit people you trust.

The client retries failed ICE connections while the room socket is alive. If the room connection drops, guests must request entry again. Losing the host ends the room.

## Optional relay test

Set `VS_MEET_ICE_SERVERS` in the desktop extension host environment to a JSON array of RTCIceServer objects. Set `VS_MEET_RELAY_ONLY=1` to force relay traffic. Restart the extension host after changing the environment. Replace the placeholders with temporary credentials from your own relay.

```json
[
  { "urls": "stun:stun.cloudflare.com:3478" },
  { "urls": "turns:relay.example.org:5349", "username": "temporary-user", "credential": "temporary-password" }
]
```

Never put a provider API key in the client, a tracked file or a shared launch configuration. Remove both variables to restore the default. See the [acceptance checks](../docs/development.md).
