# M-vave Chocolate configuration protocol

Worked out from the vendor's CubeSuite apps and checked against a real unit (it reports itself as
`FootCtrl`, firmware `030`). The Chocolate Plus (`FootCtrlPlus`) uses another layout and is not covered.

## Transport

**USB**: the footswitch is a class-compliant USB MIDI device (VID `4353`, PID `4B4D`, port name `USB-Midi`).
Packets travel as System Exclusive messages with no manufacturer ID: `F0`, the packet packed into 7-bit
bytes, `F7`.

Packing: treat the packet as a stream of bits, least significant bit first, and cut it into groups of 7.
In code: shift each byte into an accumulator at the current bit count, and emit the low 7 bits while 7 or
more are available; emit what is left at the end. Unpacking is the reverse (shift in 7, take out 8).

**Bluetooth LE** (from the Android app; implemented in `js/transport.js`, not yet checked against a real
unit): the same packets, raw and unpacked, written to characteristic `ae41` and notified on `ae42` of
service `ae40` (16-bit UUIDs). The app writes a packet in pieces of 20 bytes; a reply arrives as a stream of
notifications to be cut back into packets using the length field. Service `ae00` (`ae01` / `ae02`) is the
chip vendor's firmware-update channel, not this protocol. The footswitch advertises as `FootCtrl`.

## Packets

```
00 59 | cmd | length (3 bytes, little endian) | payload | checksum
```

The checksum is the bitwise NOT of the sum of the payload bytes (`FF` for an empty payload). A packet with
a bad checksum gets no answer.

| cmd  | Meaning | Payload | Answer |
|------|---------|---------|--------|
| `11` | Name and version | none | `11`, ASCII `FootCtrl_030` padded with zeros |
| `23` | Read  | region, address (4, LE), length (3, LE) | `23`, same header followed by the data |
| `22` | Write | region, address (4, LE), length (3, LE), data | `00` with one byte: `00` done, `01` refused |

The region is always `04` (device settings); other regions are refused. A write takes effect at once.

> **Do not read more than 1000 bytes in one request.** Asking firmware 030 for the whole 1858 bytes at once
> answers correctly and then blanks every setting. The vendor app reads 1000. This editor reads 256 at a
> time and writes at most 128.

## The settings can read as blank

The settings live in flash and in a working copy in RAM; reads and writes go to the working copy, and a
write also stores the whole working copy in flash. Two things zero the working copy (a stray byte or two
aside) while leaving flash alone:

- reading too much at once (above), and
- **Chrome on Windows taking MIDI access** (`navigator.requestMIDIAccess`), before the page sends anything.
  Opening the same ports through WinMM or WinRT from a script does not do it, and neither does a re-plug
  while Chrome already holds MIDI access. Seen on Windows 11 build 26300 with Chrome and firmware 030.

Until the footswitch is switched off and on, it then behaves as if empty, and **any write makes the empty
state permanent**. So: treat an all-zero read as "restart needed", never write in that state, and read
again after the restart. This editor does exactly that.

## Settings memory (1858 bytes)

| Offset | Size | Field |
|-------:|-----:|-------|
| 0 | 1 | Mode (see below) |
| 1 | 1 | MIDI channel, 0–15 |
| 2 | 5 × 2 | Custom control: for A, B, C, D and the expression pedal, function then latch (0/1) |
| 12 | 1 | TRS jack: 0 expression pedal input, 1 TRS MIDI output |
| 13 | 5 × 161 | Advanced custom: A, B, C, D, expression pedal |
| 818 | 4 × 128 | Raw message of bank A, per switch: length, then the bytes |
| 1330 | 4 × 128 | Raw message of bank B, per switch |
| 1842 | 4 × 4 | Custom keyboard: first byte of each group is the key, the rest is unused by the apps |

Two more bytes follow (`A3 3A` on the unit tested) and then what looks like a second copy; neither is
written by the apps.

**Modes**: 0 program change A, 1 program change B, 2 touch screen, 3 keyboard A (arrows), 4 keyboard B
(page up/down, space, enter), 5 multimedia keys, 6 manufacturer equipment, 7 custom control, 8 video,
9 advanced custom, 10 custom keyboard, 11 program change C (sends CC).

**Custom control functions**: 0–127 are controller numbers. For a switch, 128 channel pressure, 129 start,
130 stop, 131 continue, 132 active sensing, 133 system reset. For the pedal, 128 program change,
129 channel pressure.

**Advanced custom block** (161 bytes): one trigger byte, then bank A and bank B, each 16 messages of 5 bytes:
enabled (0/1), channel (0–15), type, data 1, data 2.

- Trigger (behaviour measured on firmware 030):
  - 0: bank A on every press.
  - 1: presses alternate between bank A and bank B.
  - 2: bank A on press, bank B on release.
  - 3: the first message of bank A on press; if the switch stays down, after about 1.2 s the next
    message of the bank is sent every 0.2 s or so, cycling through the bank, until release.
  - 4: bank A for a short press, bank B once the switch has been held.
- Type: 0 program change (data 1), 1 control change, 2 note on, 3 note off, 4 raw message. Other values
  send garbage (a status byte below 0x80), so there are no hidden message kinds.
- A raw message must be in slot 0 of its bank and replaces the list; its bytes live in the raw message
  area of that switch and bank and are transmitted verbatim, without any framing added. `E0 00 50` comes
  out as a pitch bend, `FA` as Start. Type 4 in another slot sends garbage.
- For the expression pedal block, the type byte is the controller number and data 1 / data 2 are the two
  ends of the range.

**Custom keyboard keys**: 0–25 are A–Z, then up, down, left, right, page up, page down, space, enter.

## Not in the settings

There is no field for the LEDs, the display, brightness, sleep or Bluetooth: the apps cannot change them
and nothing in this memory controls them.
