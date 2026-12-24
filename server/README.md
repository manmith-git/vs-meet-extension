# Room server

The planned Node.js service will use Express and Socket.IO. The server owns membership and role decisions. It must enforce the [shared room limit](../shared/constants.js) at admission, including when approvals arrive together.

The first room test should admit the host and three guests, reject a fifth participant, then admit a replacement when one guest leaves. See the [session flow](../docs/architecture.md).
