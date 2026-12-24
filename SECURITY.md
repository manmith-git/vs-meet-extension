# Security policy

VS Meet is a development project. Use disposable test data and consenting participants. Keep development servers off the public internet. There is no supported production release yet.

## Report privately

1. On the repository's **Security** tab, choose **Report a vulnerability** if available.
2. If that option is missing, open an issue titled **Private security contact requested** with no technical details. Ask the maintainer to enable private vulnerability reporting or provide a private channel.
3. In the private report, include the affected commit, environment, impact and minimal reproduction using dummy data. Describe any mitigation you tested.

Do not post credentials, live room codes, file contents, device names, SDP, ICE candidates or unredacted logs publicly. Never test against other people's rooms or workspaces.

## Changes that need special review

- Room admission, participant removal and cross-room isolation.
- Camera and microphone consent, device release and recording.
- Workspace boundaries, ignored paths, symlinks, write permissions and terminal access.
- Logging, temporary data retention, relay visibility and third-party services.

The [architecture](docs/architecture.md) describes planned controls. Check the [current status](README.md) before testing.
