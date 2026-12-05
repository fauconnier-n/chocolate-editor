# Chocolate Editor

A browser editor for the **M-vave Chocolate** wireless MIDI footswitch. It replaces the vendor's CubeSuite
apps: open the page, plug the footswitch in over USB (or connect over Bluetooth), edit.

**<https://fauconnier-n.github.io/chocolate-editor/>**

Unofficial and not affiliated with M-vave / Cuvave. Tested on one unit (firmware 030). Use at your own
risk and make a backup first (one click).

## What it does

- Choose what the footswitch is: custom MIDI, simple controllers, preset switching, or a computer keyboard
  (12 modes, named in plain words).
- **Custom MIDI**: for each switch, pick how it reacts (tap, on/off, hold, tap or hold, auto-repeat) and
  what it sends at each moment: up to 16 controllers, presets and notes, or any MIDI bytes (pitch bend,
  start / stop, SysEx), which the vendor's apps present only as "SysEx".
- Recipes for common setups, copy and paste between switches.
- **Setups**: keep several complete settings under a name in the browser and switch between them. Ready-made
  ones for some gear, first of all 3-channel switching of a Carvin V3M amp through a MIDI relay switcher.
- **Bluetooth** (new, experimental): edit without a cable. “Try it” needs USB.
- **Try it**: press a switch and read what the footswitch really sent.
- Expression pedal: up to 16 controllers at once, each with its own range.
- Backup and restore the whole footswitch as a file. The browser also remembers the last settings it saw
  and offers them back if the footswitch comes up blank.
- A page listing what can and cannot be changed (no setting exists for LEDs, display, sleep or Bluetooth).
- A demo device to try the app without hardware.

## Requirements

A browser with Web MIDI: Chrome, Edge or Opera, on a computer or on Android (USB OTG). The footswitch must
be connected with a USB **data** cable, and no other program (CubeSuite, a DAW) should hold its MIDI port.
Bluetooth needs Web Bluetooth (Chrome or Edge) and has not been tested on as many machines as USB.

**On Windows, expect to restart the footswitch once per browser session.** When Chrome first takes MIDI
access, this firmware loses track of its settings until it is switched off and on (they are safe inside).
The page notices, refuses to save anything in that state, asks for the restart and reconnects by itself.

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
