import test from 'node:test';
import assert from 'node:assert/strict';
import * as P from '../js/protocol.js';
import { connectBle } from '../js/transport.js';

/** A pretend footswitch behind the Web Bluetooth API: takes writes in pieces, answers in 20-byte notifications. */
function fakeBluetooth(mem, writes) {
  let inbox = new Uint8Array(0), notify = (_e) => {};
  const answer = (cmd, payload) => {
    const out = P.packet(cmd, payload);
    for (let i = 0; i < out.length; i += 20) setTimeout(() => notify({ target: { value: new DataView(out.slice(i, i + 20).buffer) } }), 1);
  };
  const write = async (part) => {
    writes.push(part.length);
    inbox = Uint8Array.from([...inbox, ...part]);
    const t = P.takePacket(inbox);
    if (!t) return;
    inbox = t.rest;
    const { cmd, payload: b } = P.parsePacket(t.packet);
    const addr = b[1] | (b[2] << 8), len = b[5] | (b[6] << 8);
    if (cmd === P.CMD.NAME) answer(P.CMD.NAME, [...Buffer.from('FootCtrl_051'), 0]);
    else if (cmd === P.CMD.READ) answer(P.CMD.READ, [...b.slice(0, 8), ...mem.slice(addr, addr + len)]);
    else if (cmd === P.CMD.WRITE) { mem.set(b.slice(8, 8 + len), addr); answer(P.CMD.ACK, [0]); }
  };
  const tx = { properties: { write: true }, writeValueWithResponse: write };
  const rx = { addEventListener: (_n, fn) => { notify = fn; }, startNotifications: async () => {} };
  const gatt = { connect: async () => gatt, disconnect() {}, getPrimaryService: async () => ({ getCharacteristic: async (id) => (id === 0xae41 ? tx : rx) }) };
  return { requestDevice: async () => ({ name: 'FootCtrl', gatt, addEventListener() {}, removeEventListener() {} }) };
}

test('Bluetooth: identify, read everything and write, in pieces of at most 20 bytes', async () => {
  const mem = P.serializeConfig(P.defaultConfig());
  const writes = [];
  Object.defineProperty(globalThis.navigator, 'bluetooth', { value: fakeBluetooth(mem, writes), configurable: true });
  const dev = await connectBle(() => {});
  assert.equal(dev.name, 'FootCtrl');
  assert.equal(dev.version, '051');
  assert.deepEqual(await dev.readAll(), mem);
  await dev.write(100, new Uint8Array(P.MAX_WRITE).fill(7));
  assert.ok(mem.slice(100, 100 + P.MAX_WRITE).every((b) => b === 7));
  assert.ok(Math.max(...writes) <= 20);
  dev.close();
});
