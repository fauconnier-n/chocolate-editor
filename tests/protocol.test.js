import test from 'node:test';
import assert from 'node:assert/strict';
import * as P from '../js/protocol.js';
import { PROFILES } from '../js/data.js';

test('7-bit packing round-trips and stays 7-bit', () => {
  const data = Uint8Array.from({ length: 300 }, (_, i) => (i * 37 + 200) & 0xff);
  const msg = P.encode7(data);
  assert.equal(msg[0], 0xf0);
  assert.equal(msg.at(-1), 0xf7);
  assert.ok(msg.slice(1, -1).every((b) => b < 0x80));
  assert.deepEqual(P.decode7(msg).slice(0, data.length), data);
});

test('name query matches the bytes captured from a real device', () => {
  assert.equal(P.hex(P.namePacket()), '00 59 11 00 00 00 FF');
  // reply captured from firmware 030
  const reply = Uint8Array.from([0, 0x59, 0x11, 0x1b, 0, 0, ...Buffer.from('FootCtrl_030'), ...new Array(15).fill(0), 0xe0]);
  const p = P.parsePacket(reply);
  assert.equal(p.cmd, P.CMD.NAME);
  assert.deepEqual(P.parseName(p.payload), { name: 'FootCtrl', version: '030' });
});

test('read and write packets', () => {
  assert.equal(P.hex(P.readPacket(0, 13)), '00 59 23 08 00 00 04 00 00 00 00 0D 00 00 EE');
  const w = P.parsePacket(P.writePacket(12, [1]));
  assert.equal(w.cmd, P.CMD.WRITE);
  assert.deepEqual([...w.payload], [4, 12, 0, 0, 0, 1, 0, 0, 1]);
  assert.deepEqual([...P.readData(Uint8Array.from([4, 0, 0, 0, 0, 2, 0, 0, 9, 8]))], [9, 8]);
});

test('bad checksum is rejected', () => {
  const p = P.namePacket();
  p[p.length - 1] ^= 1;
  assert.equal(P.parsePacket(p), null);
});

test('config round-trips through memory and keeps unknown bytes', () => {
  const cfg = P.defaultConfig();
  cfg.mode = 9;
  cfg.switches[2].a = [{ ch: 3, type: P.TYPE.SYSEX, d1: 0, d2: 0 }];
  cfg.switches[2].sysexA = [0xf0, 0x7e, 0x7f, 0xf7];
  cfg.keys = [26, 27, 32, 33];
  const base = new Uint8Array(P.SIZE);
  base[P.OFF.keys + 1] = 0xaa; // not modelled: must survive
  const mem = P.serializeConfig(cfg, base);
  assert.equal(mem.length, P.SIZE);
  assert.equal(mem[P.OFF.keys + 1], 0xaa);
  assert.equal(mem[P.OFF.sysexA + 2 * 128], 4);
  assert.deepEqual(P.parseConfig(mem), cfg);
});

test('memory layout matches the real device dump', () => {
  // first bytes of a real dump: mode 9, channel 1, CC20-24, switch A trigger 4, Note On 80
  const mem = new Uint8Array(P.SIZE);
  mem.set([9, 0, 0x14, 0, 0x15, 0, 0x16, 0, 0x17, 0, 0x18, 0, 0, 4, 1, 0, 2, 0x50, 0x7f]);
  mem.set([1, 0, 2, 0x14, 0x7f], 13 + 81);
  const c = P.parseConfig(mem);
  assert.equal(c.mode, 9);
  assert.deepEqual(c.simple.map((s) => s.fn), [20, 21, 22, 23, 24]);
  assert.equal(c.switches[0].trigger, 4);
  assert.deepEqual(c.switches[0].a, [{ ch: 0, type: 2, d1: 80, d2: 127 }]);
  assert.deepEqual(c.switches[0].b, [{ ch: 0, type: 2, d1: 20, d2: 127 }]);
});

test('diffRanges merges close changes and splits long ones', () => {
  const a = new Uint8Array(1000), b = new Uint8Array(1000);
  b[10] = 1; b[14] = 1; b[500] = 1;
  b.fill(7, 600, 900);
  const r = P.diffRanges(a, b);
  assert.deepEqual(r.map((x) => [x.addr, x.data.length]), [[10, 5], [500, 1], [600, 128], [728, 128], [856, 44]]);
  assert.deepEqual(P.diffRanges(a, a), []);
});

test('parseHex is lenient', () => {
  assert.deepEqual(P.parseHex('F0 7e,0x7F\nf7 1'), [0xf0, 0x7e, 0x7f, 0xf7]);
});

test('transfers that can wipe the device are refused', () => {
  assert.throws(() => P.readPacket(0, P.SIZE), RangeError);
  assert.throws(() => P.readPacket(0, 1000), RangeError);
  assert.throws(() => P.writePacket(0, new Uint8Array(200)), RangeError);
  assert.throws(() => P.writePacket(P.SIZE - 2, [1, 2, 3]), RangeError);
  assert.ok(P.diffRanges(new Uint8Array(P.SIZE), new Uint8Array(P.SIZE).fill(1)).every((w) => w.data.length <= P.MAX_WRITE));
});

test('takePacket reassembles packets arriving in pieces (Bluetooth)', () => {
  const a = P.readPacket(0, 13), b = P.namePacket();
  const stream = Uint8Array.from([0x42, ...a, ...b]); // one stray byte, then two packets back to back
  assert.equal(P.takePacket(stream.slice(0, 5)), null);
  assert.equal(P.takePacket(stream.slice(0, a.length)), null); // last byte of the first packet still missing
  const first = P.takePacket(stream);
  assert.deepEqual(first.packet, a);
  const second = P.takePacket(first.rest);
  assert.deepEqual(second.packet, b);
  assert.equal(second.rest.length, 0);
});

test('gear profiles produce settings the device can store, and leave switch D alone', () => {
  for (const p of PROFILES) {
    const cfg = P.defaultConfig();
    cfg.channel = 5;
    const d = structuredClone(cfg.switches[3]);
    p.apply(cfg);
    assert.equal(cfg.mode, 9);
    assert.equal(cfg.trs, 1);
    assert.deepEqual(cfg.switches[3], d);
    assert.ok(cfg.switches.slice(0, 3).every((s) => s.trigger === 0 && s.a.length && s.a.every((m) => m.ch === 5)));
    assert.deepEqual(P.parseConfig(P.serializeConfig(cfg, new Uint8Array(P.SIZE))), cfg, p.name);
  }
  // Carvin V3M: a closed relay (127) switches the function off. A = both closed, B = CH1-2 open, C = CH3 open.
  const cfg = P.defaultConfig();
  PROFILES[0].apply(cfg);
  assert.deepEqual(cfg.switches.slice(0, 3).map((s) => s.a.map((m) => [m.d1, m.d2])), [[[80, 127], [81, 127]], [[80, 127], [81, 0]], [[80, 0]]]);
});
