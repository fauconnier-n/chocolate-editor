# Working on this repo

Browser editor for the M-vave Chocolate footswitch. Plain HTML/CSS/ES modules, no build step, no dependencies.

## Device safety (read first)
- Never send the device a read longer than `MAX_READ` or a write longer than `MAX_WRITE` (`js/protocol.js`). Reading all 1858 bytes in one request blanks every setting on firmware 030. `readPacket` / `writePacket` refuse such sizes: do not loosen them.
- Chrome on Windows blanks the footswitch's working memory the moment it takes MIDI access; flash is intact and a restart of the footswitch brings the settings back, unless something was written meanwhile. The app must keep treating a blank read as "restart needed" and must never write in that state (`S.blank` in `js/app.js`, details in `docs/PROTOCOL.md`).
- Before any experiment on a real device, dump its settings to a file first, and restore it afterwards.
- Only the plain Chocolate (`FootCtrl`) is supported. The Chocolate Plus (`FootCtrlPlus`) has another memory layout: the app must keep refusing it.
- The protocol is documented in `docs/PROTOCOL.md`. Keep it in step with `js/protocol.js`.

## Git workflow
- GitHub Pages serves the `main` branch as is (<https://fauconnier-n.github.io/chocolate-editor/>): a push to `main` is live a minute later, and there is no CI, so run `npm test` before merging. (A test-and-deploy workflow is drafted in `.workspace/docs/notes/pages.yml.unused`; pushing it needs a GitHub token with the `workflow` scope.)
- Work on a branch (`git switch -c <type>/<short-name>`), open a pull request to `main`, merge when `npm test` passes.
- GitHub CLI: `C:\Program Files\GitHub CLI\gh.exe` (not on PATH in Git Bash).
- `old apps/` holds the vendor's binaries, kept locally for reference. It is git-ignored: never commit or publish them, or decompiled code from them.

## Checks
- `npm test` must pass (Node is at `C:\Program Files\nodejs`).
- `npm start` serves the app on http://localhost:8140; `?demo` opens the demo device, which exercises the same code path as a real one. Web MIDI needs Chrome or Edge with the MIDI permission granted.
