# Live editing in VS Meet

Phase 7 lets one host and up to three approved guests edit the same text in VS Code. Start with a disposable project and trusted participants. The server can read shared names, text and edits. Guests can keep copies.

## Start a session

1. For multiple computers, select **VS Meet · Singapore** on all clients or use the same trusted HTTPS server. For local development, run **VS Meet + local server** from the current checkout and start a [second extension window](development.md#phase-3-acceptance-checklist). Select **Local server** in both windows.
2. Create a room, verify the guest and approve their request. The host chooses **Share for live editing…**, selects a local folder, checks the files to share and confirms **Allow live editing**. To offer read-only access instead, choose [Share folder…](workspace.md).
3. Both host and guest choose **Add to current workspace** in a [prepared window](workspace.md#use-the-current-workspace) and open the same file under **VS Meet · Live**. Type in this shared editor. Changes in a regular local project tab stay separate.
4. Edit different lines, then type at the same position. All participants should see the same final text. Joining a call is optional.
5. To test a reconnect, let the guest leave, edit as the host, then have that guest rejoin with the code. Approve the guest again and reopen the shared file in Explorer. It starts at the current host revision. Old tabs do not reconnect.
6. Review the combined text on the host. With that shared tab active, run **VS Meet: Save Shared File to Disk** or choose the save action in the editor title. Confirm the destination. The command saves only this file. Repeating the command without changes skips the write.
7. Save any work you need before choosing **Stop sharing** or ending the room.

## What gets saved

Typing sends changes immediately. **Ctrl+S and auto-save only mark the virtual buffer saved.** Neither writes to the original project. The host's separate save action checks the reviewed revision, unsaved local editor changes, the original file identity and its disk contents. It refuses to overwrite unexpected changes. If it stops, copy out the shared text, reconcile the local version and start a fresh share.

The share is temporary. Host disconnects, server restarts and stopping the share end the live session. A guest who disconnects must request admission again. Unconfirmed edits do not replay automatically. If editing pauses, copy the affected text before leaving and compare it with the new shared tab when you return.

If the host loses the connection while VS Code stays open, choose **Review unsaved drafts**. See [recovery and its limits](reliability.md#recover-unsaved-host-edits).

## Limits and permissions

- The [folder filters](workspace.md#privacy-and-limits) still apply. Live editing supports UTF-8 text up to 16 KiB per file. Read-only snapshots allow up to 128 KiB per file.
- Edits apply to all admitted participants, including later arrivals. There are no individual viewer roles inside an editable share. Do not admit anyone you would not trust to propose code.
- There is no guest disk access, rename, delete, create or execution command. Review all changes before saving or running code.
- The host normalizes live text to LF and preserves a UTF-8 byte order mark and the original CRLF convention when writing. Mixed line endings can be normalized.
- The host retains 96 recent operations per file for rebasing. Very delayed clients, oversized operations, or excessive bursts can pause editing. Rejoin to obtain a fresh copy.
