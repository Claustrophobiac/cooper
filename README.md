# Cooper

**A browser where every click shapes your path.**

Links open under the page you found them on, so the sidebar shows how you got somewhere and how to get back. Cooper is free, open source and runs on macOS, Windows and Linux.

[**Download Cooper**](https://github.com/Claustrophobiac/cooper/releases/latest) · [cooperbrowser.com](https://cooperbrowser.com)

![A Cooper window. The sidebar nests each page under the one it was opened from.](docs/images/cooper.webp)

## What you get

- **Paths instead of tabs.** Follow a link and it becomes a child of the page you were on. Go back to any parent and follow something else to start a branch.
- **Peek.** Shift-click a link to look at it in a card over the page, then close it or add it to your path.
- **Search everything.** Press ⌘K (Ctrl+K on Windows and Linux) to search your paths, history and the web, or run a command.
- **Profiles.** Keep work and personal browsing apart, each with its own paths and pins. A profile can have its own sign-ins too.
- **Ad and tracker blocking.** Built in and on from the start.
- **Extensions.** Install them from the Chrome Web Store. Most popular ones work. 1Password doesn't yet, because it needs its desktop app connection.
- **Passwords.** Saved on your computer, with import, export and encrypted backup.
- **Reader Mode and floating video.** Read without clutter, or keep watching while you browse.
- **Agent access.** Let Claude Code, Codex, OpenCode or Antigravity tidy your paths and test sites in separate tabs. It's off until you turn it on. [How it works](docs/agent-access.md)

You can bring your tabs, bookmarks, history and passwords from Chrome, Arc, Safari, Firefox, Brave, Edge and more.

## Install

Open the [latest release](https://github.com/Claustrophobiac/cooper/releases/latest), expand **Assets** and download one file for your computer.

| Computer | File to choose | How to install |
|---|---|---|
| Mac with Apple silicon (M-series) | Ends in `-arm64.dmg` | Open the DMG, drag Cooper to Applications, then open Cooper from there. |
| Mac with Intel processor | Ends in `-x64.dmg` | Open the DMG, drag Cooper to Applications, then open Cooper from there. |
| Windows (x64) | Starts with `Cooper-Setup-` and ends in `.exe` | Run the installer, then open Cooper from the Start menu. |
| Linux (Debian / Ubuntu, x64 or arm64) | Ends in `-amd64.deb` or `-arm64.deb` | Install with `sudo apt install ./Cooper-*.deb` (or open in Software), then launch Cooper from your apps menu. |
| Linux (Fedora / RHEL / openSUSE, x64 or arm64) | Ends in `-x86_64.rpm` or `-aarch64.rpm` | Install with `sudo dnf install ./Cooper-*.rpm`, then launch Cooper from your apps menu. |
| Linux (Universal AppImage, x64 or arm64) | Ends in `-x86_64.AppImage` or `-arm64.AppImage` | Make executable (`chmod +x Cooper-*.AppImage`) and run it directly. |

On a Mac, check **Apple menu → About This Mac** for the chip or processor. You can skip the ZIP, `.blockmap` and `.yml` files.

### If your computer blocks Cooper

Cooper isn't signed by Apple or Microsoft yet, so you may see a warning the first time you open it. Only continue if you downloaded it from this repository.

- **Mac:** Try to open Cooper, then go to **System Settings → Privacy & Security** and choose **Open Anyway**.
- **Windows:** Choose **More info**, then **Run anyway**.

Cooper checks for updates and shows an **Update** button in the sidebar when one is ready.

## Learn more

- [Using Cooper](docs/using-cooper.md): shortcuts, how links open, and memory settings
- [Agent access](docs/agent-access.md): connect an agent and see what it can do
- [Privacy](PRIVACY.md): what stays on your computer and what Cooper connects to
- [Developing Cooper](docs/development.md): run it from source, build installers, and how the code is organized

## Help and feedback

- Found a bug or have an idea? [Open an issue](https://github.com/Claustrophobiac/cooper/issues).
- Found a security problem? [Report it privately](SECURITY.md).

Split view and sync are planned.

## License

[MIT](LICENSE)
