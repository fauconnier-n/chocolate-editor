// @ts-check
// Wire protocol and settings memory layout of the M-vave Chocolate ("FootCtrl").
// Pure functions only: no MIDI, no DOM. See docs/PROTOCOL.md.

export const CMD = { ACK: 0x00, NAME: 0x11, WRITE: 0x22, READ: 0x23 };
/** Memory region holding the device settings. */
export const REGION_DEV = 4;
export const SIZE = 0x742;
export const MSG_SLOTS = 16;
export const SYSEX_MAX = 127;
const BANK_BYTES = MSG_SLOTS * 5;
export const OFF = {
  mode: 0,
  channel: 1,
  simple: 2, // 5 x (function, toggle)
  trs: 12,
  custom: 13, // 5 x 161 bytes: A, B, C, D, expression pedal
  customSize: 1 + 2 * BANK_BYTES,
  sysexA: 818, // 4 x 128 bytes: length, then data
  sysexB: 1330,
  keys: 0x732, // 4 x 4 bytes, first byte is the key
};
export const TYPE = { PC: 0, CC: 1, NOTE_ON: 2, NOTE_OFF: 3, SYSEX: 4 };

/** Pack 8-bit bytes into a SysEx message of 7-bit bytes (least significant bits first). */
export function encode7(bytes) {
  const out = [0xf0];
  let acc = 0, n = 0;
  for (const b of bytes) {
    acc |= b << n;
    n += 8;
    while (n >= 7) { out.push(acc & 0x7f); acc >>= 7; n -= 7; }
  }
  if (n) out.push(acc & 0x7f);
  out.push(0xf7);
  return Uint8Array.from(out);
}

/** Reverse of encode7. Accepts the message with or without its F0 / F7 framing. */
export function decode7(msg) {
  const out = [];
  let acc = 0, n = 0;
  for (const b of msg) {
    if (b & 0x80) continue;
    acc |= b << n;
    n += 7;
    if (n >= 8) { out.push(acc & 0xff); acc >>= 8; n -= 8; }
  }
  return Uint8Array.from(out);
}

const le = (v, n) => Array.from({ length: n }, (_, i) => (v >>> (8 * i)) & 0xff);
const fromLe = (b, o, n) => { let v = 0; for (let i = 0; i < n; i++) v |= b[o + i] << (8 * i); return v >>> 0; };

/** Frame a command: 00 59, command, 3-byte length, payload, inverted sum of the payload. */
export function packet(cmd, payload = []) {
  let sum = 0;
  for (const b of payload) sum += b;
  return Uint8Array.from([0x00, 0x59, cmd, ...le(payload.length, 3), ...payload, ~sum & 0xff]);
}
export const namePacket = () => packet(CMD.NAME);
/**
 * Largest transfers this app allows. Firmware 030 blanks all its settings when asked to read the
 * whole 1858 bytes at once (1000, what the vendor app reads, is fine), so stay far below.
 */
export const MAX_READ = 256;
export const MAX_WRITE = 128;
export function readPacket(addr, len) {
  if (len > MAX_READ) throw new RangeError(`Refusing to read ${len} bytes at once: it can wipe the device.`);
  return packet(CMD.READ, [REGION_DEV, ...le(addr, 4), ...le(len, 3)]);
}
export function writePacket(addr, data) {
  if (data.length > MAX_WRITE || addr + data.length > SIZE) throw new RangeError('Write is too long or outside the settings.');
  return packet(CMD.WRITE, [REGION_DEV, ...le(addr, 4), ...le(data.length, 3), ...data]);
}

/** Validate a decoded packet. Returns null when it is not a well-formed packet. */
export function parsePacket(b) {
  if (b.length < 7 || b[0] !== 0x00 || b[1] !== 0x59) return null;
  const len = fromLe(b, 3, 3);
  if (b.length < 7 + len) return null;
  const payload = b.slice(6, 6 + len);
  let sum = 0;
  for (const x of payload) sum += x;
  if ((~sum & 0xff) !== b[6 + len]) return null;
  return { cmd: b[2], payload };
}

/**
 * Cut the first whole packet out of a byte stream: Bluetooth delivers a packet in pieces.
 * Returns null while the packet is incomplete. Bytes before the `00 59` header are dropped.
 */
export function takePacket(bytes) {
  let i = 0;
  while (i + 1 < bytes.length && !(bytes[i] === 0x00 && bytes[i + 1] === 0x59)) i++;
  if (bytes.length - i < 7) return null;
  const end = i + 7 + fromLe(bytes, i + 3, 3);
  return bytes.length < end ? null : { packet: bytes.slice(i, end), rest: bytes.slice(end) };
}

/** "FootCtrl_030" ->{ name: "FootCtrl", version: "030" } */
export function parseName(payload) {
  const end = payload.indexOf(0);
  const s = String.fromCharCode(...payload.slice(0, end < 0 ? payload.length : end));
  const [name, version = ''] = s.split('_');
  return { name, version };
}

/** Data bytes of a read reply (payload: region, address, length, data). */
export const readData = (payload) => payload.slice(8, 8 + fromLe(payload, 5, 3));

function parseBank(mem, o) {
  const out = [];
  for (let i = 0; i < MSG_SLOTS; i++) {
    const p = o + i * 5;
    if (mem[p]) out.push({ ch: mem[p + 1], type: mem[p + 2], d1: mem[p + 3], d2: mem[p + 4] });
  }
  return out;
}
function writeBank(mem, o, msgs) {
  mem.fill(0, o, o + BANK_BYTES);
  msgs.slice(0, MSG_SLOTS).forEach((m, i) => mem.set([1, m.ch & 15, m.type & 127, m.d1 & 127, m.d2 & 127], o + i * 5));
}
const parseSysex = (mem, o) => Array.from(mem.slice(o + 1, o + 1 + Math.min(mem[o], SYSEX_MAX)));
function writeSysex(mem, o, bytes) {
  const b = bytes.slice(0, SYSEX_MAX);
  mem.fill(0, o, o + 128);
  mem[o] = b.length;
  mem.set(b, o + 1);
}

/** Settings memory -> plain object (JSON-friendly). */
export function parseConfig(mem) {
  const sw = (i) => {
    const o = OFF.custom + i * OFF.customSize;
    return { trigger: mem[o], a: parseBank(mem, o + 1), b: parseBank(mem, o + 1 + BANK_BYTES) };
  };
  return {
    mode: mem[OFF.mode],
    channel: mem[OFF.channel],
    trs: mem[OFF.trs],
    simple: [0, 1, 2, 3, 4].map((i) => ({ fn: mem[OFF.simple + 2 * i], toggle: mem[OFF.simple + 2 * i + 1] })),
    switches: [0, 1, 2, 3].map((i) => ({
      ...sw(i),
      sysexA: parseSysex(mem, OFF.sysexA + 128 * i),
      sysexB: parseSysex(mem, OFF.sysexB + 128 * i),
    })),
    pedal: sw(4),
    keys: [0, 1, 2, 3].map((i) => mem[OFF.keys + 4 * i]),
  };
}

/** Object -> settings memory. Starts from `base` so bytes this app does not model are kept. */
export function serializeConfig(cfg, base) {
  const mem = new Uint8Array(SIZE);
  if (base) mem.set(base.slice(0, SIZE));
  mem[OFF.mode] = cfg.mode;
  mem[OFF.channel] = cfg.channel & 15;
  mem[OFF.trs] = cfg.trs;
  cfg.simple.forEach((s, i) => mem.set([s.fn, s.toggle], OFF.simple + 2 * i));
  [...cfg.switches, cfg.pedal].forEach((s, i) => {
    const o = OFF.custom + i * OFF.customSize;
    mem[o] = s.trigger;
    writeBank(mem, o + 1, s.a);
    writeBank(mem, o + 1 + BANK_BYTES, s.b);
  });
  cfg.switches.forEach((s, i) => {
    writeSysex(mem, OFF.sysexA + 128 * i, s.sysexA);
    writeSysex(mem, OFF.sysexB + 128 * i, s.sysexB);
  });
  cfg.keys.forEach((k, i) => { mem[OFF.keys + 4 * i] = k; });
  return mem;
}

/** Changed byte ranges between two memories, as few and as small writes as reasonable. */
export function diffRanges(before, after, maxGap = 8, maxLen = MAX_WRITE) {
  const out = [];
  let start = -1, last = -1;
  const flush = () => {
    for (let a = start; a <= last; a += maxLen) out.push({ addr: a, data: after.slice(a, Math.min(last + 1, a + maxLen)) });
  };
  for (let i = 0; i < after.length; i++) {
    if (before[i] === after[i]) continue;
    if (start >= 0 && i - last > maxGap) { flush(); start = -1; }
    if (start < 0) start = i;
    last = i;
  }
  if (start >= 0) flush();
  return out;
}

/** Factory-like settings, used by the demo device. */
export function defaultConfig() {
  const note = (n) => [{ ch: 0, type: TYPE.NOTE_ON, d1: n, d2: 127 }];
  return {
    mode: 0, channel: 0, trs: 0,
    simple: [20, 21, 22, 23, 24].map((fn) => ({ fn, toggle: 0 })),
    switches: [0, 1, 2, 3].map((i) => ({ trigger: 4, a: note(80 + i), b: note(20 + i), sysexA: [], sysexB: [] })),
    pedal: { trigger: 0, a: [{ ch: 0, type: 11, d1: 0, d2: 127 }], b: [] },
    keys: [0, 1, 2, 3],
  };
}

export const hex = (bytes) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join(' ').toUpperCase();
/** Lenient hex parser: ignores spaces, commas, "0x" and anything that is not a hex digit pair. */
export function parseHex(text) {
  const digits = text.replace(/0x/gi, '').replace(/[^0-9a-f]/gi, '');
  const out = [];
  for (let i = 0; i + 1 < digits.length; i += 2) out.push(parseInt(digits.slice(i, i + 2), 16));
  return out;
}
