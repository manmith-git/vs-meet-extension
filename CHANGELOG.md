# Changelog

## 0.11.0 candidate · 28 December 2026

- Add read-only and editable virtual folders to the current workspace. Keep single-file access available mid-call.
- Stream future output from one host-selected terminal to read-only viewers. Changing participants stops sharing.
- Use server names throughout the connection, retry and confirmation screens.
- Refresh the live revision after an Explorer prefetch so an edit made before opening does not replay.

## 0.10.0 preview · 26 December 2026

Phase 10 packages the desktop extension and a portable room server with runtime dependencies, MIT licensing, checksums and [installation checks](docs/distribution.md).

### Fixed

- The Singapore room connection uses VS Code's desktop network when available so a stalled Node HTTP request no longer blocks room setup.

- Room connections now work over HTTPS polling when a network blocks WebSocket upgrades. The sidebar identifies the server and reports connection errors during retries.

### Added

- Phase 9 host-controlled guest removal, fresh admission after a connection drop, shutdown notices and [local recovery of unsaved host drafts](docs/reliability.md).

- Phase 8 room chat with unread counts and temporary history, plus color-coded cursors and selections in live files. See the [walkthrough](docs/presence.md).

- Phase 7 optional live text editing, shared Explorer documents, concurrent edit handling, fresh synchronization on readmission and host-confirmed disk saves.

- Phase 6 read-only snapshots with explicit file selection, an Explorer tree, on-demand transfers, `.vsmeetignore` exclusions and revocation.

- Phase 5 hosted and local server picker, four-person video calls, camera controls in the call and sidebar, device cleanup, server connection limits and a combined WebRTC audio and video test.

- Phase 4 voice preview with listen-only entry, mute, browser fallback and a four-peer WebRTC audio check.
- Render Free blueprint and initial connection retries for sleeping HTTPS servers.

- Phase 3 room server and live sidebar with host approvals, four seats, participant updates, code copying and cleanup.
- Combined local debug launch and real Socket.IO integration tests.
- Phase 2 sidebar, room form validation, device preferences and an F5 launch configuration.

- MIT license, contributor guide, community guidelines and security reporting instructions.
- Development guide, session flowchart and ten-phase roadmap.
- Shared room settings, dependency-free checks and GitHub Actions configuration.
- Bug report, feature request and pull request templates.
