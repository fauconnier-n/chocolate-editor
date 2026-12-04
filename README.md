# Chocolate Editor

A browser editor for the **M-vave Chocolate** wireless MIDI footswitch. It replaces the vendor's CubeSuite
apps: open the page, plug the footswitch in over USB, edit.

**<https://fauconnier-n.github.io/chocolate-editor/>**

Unofficial and not affiliated with M-vave / Cuvave. Tested on one unit (firmware 030). Use at your own
risk and make a backup first (one click).

## What it does

- All 12 modes, the MIDI channel and the TRS jack role (expression pedal or TRS MIDI).
- **Custom control**: a controller or transport command per switch, with latch, and the pedal's controller.
- **Advanced custom**: up to 16 messages per bank and two banks per switch (program change, control change,
  note on/off, or raw bytes such as SysEx), with the five trigger types.
- **Expression pedal**: up to 16 controllers at once, each with its own range.
- **Custom keyboard**: a key per switch.

Beyond the vendor's apps:

- Everything on one page; edits are staged and written together (or as you type, if you prefer).
- Backup and restore the whole footswitch as a JSON file.
- Copy a whole switch to another, duplicate and reorder messages.
- A MIDI monitor showing what the footswitch actually sends.
- A demo device to try the app without hardware.

## Requirements

A browser with Web MIDI: Chrome, Edge or Opera, on a computer or on Android (USB OTG). The footswitch must
be connected with a USB **data** cable, and no other program (CubeSuite, a DAW) should hold its MIDI port.
Bluetooth is not supported yet.

## Development

No build step: the app is plain HTML, CSS and ES modules.

```
npm start   # http://localhost:8140  (add ?demo to open the demo device)
npm test
```

- `js/protocol.js`: packets and the settings memory layout, pure and unit-tested.
- `js/transport.js`: Web MIDI and the demo device.
- `js/data.js`: names of modes, triggers, controllers, keys.
- `js/app.js`: the page.
- [docs/PROTOCOL.md](docs/PROTOCOL.md): the protocol, including one way to wipe the device that this app avoids.

GitHub Pages serves the `main` branch as is: what is pushed there is live a minute later.
