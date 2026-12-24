# Contributing to VS Meet

Start with the [roadmap](ROADMAP.md) and [development guide](docs/development.md). Good first contributions include improving the setup instructions on your operating system or adding a test for a shared setting.

## Prepare a pull request

1. Search existing issues and pull requests. For a large change, describe the user problem in an issue before implementing it.
2. Fork the project, clone your fork and branch from the latest `main`. For example, run `git switch -c docs/windows-setup`.
3. Use JavaScript and npm. Keep the meeting interface in HTML, CSS and vanilla JavaScript. Explain the tradeoff before introducing a dependency.
4. Add tests in `tests/`, update relevant docs and run `npm ci`, `npm run check` and `git diff --check`.
5. Review `git status --short` for generated files or private data. Commit the focused change and push your branch to your fork.
6. Open a pull request against `main`. Describe how another contributor can verify it and note any tests you could not run.

For changes to admission, test both the host and guest and include a fifth join attempt. For media changes, include denied permissions and cleanup after leaving. For workspace changes, verify that a read-only guest cannot write.

Follow the [community guidelines](CODE_OF_CONDUCT.md). Use the [security policy](SECURITY.md) for private reports. Contributions are distributed under the [MIT License](LICENSE).
