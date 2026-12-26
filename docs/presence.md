# Room chat and live cursors

This walkthrough uses a local server. To try the same steps across computers, choose **VS Meet · Singapore** in every window. An older server without chat support will leave the chat panel hidden.

## Try it in two windows

1. In desktop VS Code, choose **VS Meet + local server** under **Run and Debug** and press F5. Launch a [second development window](development.md#phase-3-acceptance-checklist) for the guest.
2. Run **VS Meet: Open Room Setup** in both windows. Choose **Local server** in each and enter different names. Create a room, join with its code and select **Admit** in the host window.
3. Open **Room chat** and send a message. Use **Enter** to send and **Shift+Enter** for a new line. Collapse the guest's chat and send another message from the host. The unread count clears when the guest expands chat.
4. As host, choose **Share for live editing…** and approve a small test file. In both windows, open the same shared copy under **VS Meet · Shared files** in Explorer. The [editing guide](editing.md) explains the file limits and how to save a reviewed revision.
5. Select a word in the guest editor. The host should see the highlight, a colored cursor and the guest's name at the end of the line. Insert text before the word as host. Check that the highlight follows the word. Try selecting backwards, too.
6. Switch the guest to a private file. The guest's cursor should disappear. Return to the shared editor, then select **Stop sharing** as host. Both windows should lose the shared cursors and still be able to send messages.

## What teammates can see

- **Chat** works without a call or shared workspace. Everyone currently admitted receives plain text. The server accepts up to eight messages per ten seconds per participant. Each message can contain up to 1,000 UTF-16 units. Some emoji count as two.
- **History** stays in each extension's memory for the current connection, up to 100 messages. A new or returning guest receives no earlier messages. Leaving clears the local history. The room server keeps no chat transcript.
- **Cursors** use the participant colors in the sidebar. Only the primary selection in the active live editor is shared. Read-only snapshots, private tabs and additional cursors stay private. Leaving the room clears the participant's cursor.
- **Privacy** depends on the room server and your teammates. The server can read messages and selection positions. Participants can keep copies of anything they receive. Keep credentials and private information out of chat.

[Development checks](development.md#phase-8-presence-and-chat-checks) · [Back to VS Meet](../README.md)
