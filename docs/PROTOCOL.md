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

**Bluetooth LE** (not implemented here, from the Android app): the same packets, raw and unpacked, written
to characteristic `ae01` and notified on `ae02` of service `ae00`.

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

- Trigger: 0 each press (bank A), 1 presses alternate between A and B, 2 A on press and B on release,
  3 A repeated while held, 4 A on a short press and B on a long one.
- Type: 0 program change (data 1), 1 control change, 2 note on, 3 note off, 4 raw message. A raw message
  occupies slot 0 alone and its bytes live in the raw message area of that switch and bank.
- For the expression pedal block, the type byte is the controller number and data 1 / data 2 are the two
  ends of the range.

**Custom keyboard keys**: 0–25 are A–Z, then up, down, left, right, page up, page down, space, enter.

## Not in the settings

There is no field for the LEDs, the display, brightness, sleep or Bluetooth: the apps cannot change them
and nothing in this memory controls them.
