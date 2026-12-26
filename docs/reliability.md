# Connection recovery and guest removal

Guest removal and recovery work with **VS Meet · Singapore**. Use a local server for deliberate restart tests. In **Run and Debug**, choose **VS Meet + local server** and press F5. For two participants on one machine, launch a [second development window](development.md#phase-3-acceptance-checklist) and select **Local server** in both.

## If a connection drops

| What happened | What to do |
| --- | --- |
| A guest lost the connection | Choose **Request to rejoin**. The host must approve the new request. Reopen the file from Explorer to get the current text. |
| The host lost the connection | Review any unsaved drafts, then choose **Create a new room**. Send the new code and explicitly choose files to share again. |
| The server restarted | All rooms and codes expired. Start a new room when the server is back. If shutdown happened abruptly, the sidebar might only report a lost connection. |
| A request was denied or a guest was removed | Ask the host before requesting access again. The old session cannot be reused. |

The recovery button uses the previous server and display name. Check the server shown above the button. To change either, use normal room setup. Calls stay off on retry. A guest must choose **Join call** after admission. Messages, old editor tabs and unconfirmed changes never replay into a new session.

## Recover unsaved host edits

If the host's extension is still running when the connection drops, it keeps the latest accepted text of changed live files in memory. The host can recover guest edits that reached the host, including changes in files the host never opened.

1. Choose **Review unsaved drafts** in the VS Meet sidebar. Select the files to recover.
2. Inspect each untitled plain-text copy. Use **Save As** to keep a separate copy. Review the code and compare it with the local project before merging.
3. Choose **Create a new room** or use the setup form. Select **Clear and continue** when you have finished with the recovery copies. Cancel to keep reviewing. Untitled documents you opened remain open.

**Save before closing or reloading VS Code.** The extension keeps no disk backup. Recovery cannot restore an extension crash, a deliberate **Stop sharing** or **End room**, or edits still queued on a guest's computer. Guests should copy any unconfirmed text from their editor before closing it.

## Remove a guest

As host, choose **Remove** beside the guest in **Participants** and confirm. The server closes that participant's session, removes their cursor, frees the seat and revokes future call, chat and file access. Other members stay connected. Previously received copies and already accepted edits remain with their recipients.

Removal applies to a connection. Anyone who knows the code can request admission again. Display names are unverified. Check who is joining before approving a request. End the room and create a new one if the code has circulated too widely.

## Repeat the restart check

Use disposable files. Start the server separately with `npm start` and choose **Run VS Meet** for the extension so stopping the server leaves the extension running. Admit a guest, share a small live file, and have the guest edit it. Wait until the change appears on the host. Stop only the test server with Ctrl+C.

Verify that the host can open a recovered draft, the guest loses access and the original file stays unchanged. Restart the server with `npm start`. Confirm the old code fails, the new room starts empty apart from its host, and no call or file share starts automatically.

[Automated checks](development.md#phase-9-reliability-checks) · [Live editing](editing.md) · [Project overview](../README.md)
