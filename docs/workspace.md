# Read-only workspaces

This guide covers the **Share folder…** option. For editable files, follow [Live editing](editing.md).

A host can share selected files from one local folder with the other three seats. Joining a room or joining a call never shares files. The host can stop sharing without ending the call.

## Use the current workspace

Open a local folder before joining. If the setup view offers **Save workspace as…**, use it once and choose a private location for the workspace file. A VS Code workspace with an existing first folder can accept the temporary folder without restarting the extension host. Starting in an empty window? Choose **Add a local folder…** first. Finish any workspace prompts before entering a room.

Choose **Add to current workspace** after sharing starts. VS Meet appends a virtual root to Explorer. The workspace file can temporarily contain its display name and a random URI. Keep this file out of source control. Normal workspace tools may read files in this root. Mount only shares from trusted teammates. After a crash, remove any unavailable VS Meet folder with **Remove Folder from Workspace**. Old URIs cannot open files in a new session.

If already connected in an empty or single-folder window, use **Open a shared file…**. It opens the same remote document directly in this window. Converting the window during a room can restart extensions and disconnect everyone if you are the host.

## Try it locally

1. Use the current checkout for both clients and the room server. Start **VS Meet + local server** in Run and Debug. Open the [second development window](development.md#phase-3-acceptance-checklist) and select **Local server** on both clients.
2. Create a room and admit the guest. Verify the person before approving. Display names are self-reported.
3. In the host sidebar, choose **Share folder…**. For a first test, pick [the sandbox](../tests/fixture). Review the eligible paths, check the files you want to share, then confirm **Share snapshot**. Nothing is selected by default.
4. As the guest, choose **Add to current workspace**. Expand **VS Meet · Read only**, then open a file. It opens as a read-only document in an editor. The guest's own project stays open. No local project folder is created.
5. Edit and save on the host. The guest still sees the reviewed snapshot. Select **Stop sharing** and share again to publish a new version.
6. Stop sharing or leave the room. The Explorer tree disappears and further requests fail. Existing copies, editor buffers and history may remain on guest machines.

For separate computers, choose **VS Meet · Singapore** on every client. The service can read shared files. A **calls only** notice means the connected server lacks workspace support.

## Privacy and limits

Only choose a trusted, stable local project folder. Check file contents for secrets before sharing. Filename filters cannot detect credentials embedded in source, configuration or documentation. Neither the relay nor participants should be treated as confidential storage. The server can read requested paths and file contents. All admitted guests, including later arrivals, can request and copy the approved files. For a different audience, stop sharing first.

The host reads eligible files into memory for preview, then retains only selected bytes for the share. Guests fetch the list on opening Explorer and file contents on demand. No incoming request supplies a disk path. A snapshot grants no disk writes or command execution. [Terminal output](terminal.md) is a separate opt-in.

- Only UTF-8 text without NUL bytes is eligible, up to 128 KiB per file.
- A preview allows up to 120 eligible files, 2 MiB in total, and 2,000 directory entries scanned. If it exceeds a limit, choose a smaller folder or add exclusion rules.
- Relative paths must be portable, at most 144 UTF-8 bytes and 16 components deep. Hidden names starting with a dot, symbolic links, junctions, hard-linked files, common dependency and output directories, and common key or credential names are excluded. See the [filters](../extension/src/snapshot.js).
- Empty folders are omitted. Unsaved editor changes are never included.

## Exclude more files

Create a UTF-8 `.vsmeetignore` in the selected root. It applies only to the next preview. The file is never shared. This is a small set of exclusion rules independent of `.gitignore`.

```text
# A name at any depth
private/
*.local
# Only at the root
/notes.txt
# One character or any number of nested directories
src/test?.js
src/**/fixtures/
```

Rules are case-insensitive. A slash within a rule anchors it to the selected root. A trailing slash is optional. Use forward slashes, one pattern per line. A single star matches within one component and a double star must occupy an entire component. Negation, character classes, braces and escapes are unsupported and stop the preview. Limit the file to 16 KiB and 128 patterns of at most 256 characters.
