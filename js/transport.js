// @ts-check
// Talking to the device: Web MIDI (USB), Web Bluetooth, or an in-memory demo device.
import * as P from './protocol.js';

const TIMEOUT_MS = 2000;

/** One request at a time: send a packet, wait for the reply packet. */
export class Device {
  /**
   * `raw`: packets travel as they are (Bluetooth) instead of packed into a SysEx message (MIDI).
   * @param {{send:(msg:Uint8Array)=>void|Promise<void>, close?:()=>void, label:string, demo?:boolean, raw?:boolean, ble?:boolean}} io
   */
  constructor(io) {
    this.io = io;
    this.name = '';
    this.version = '';
    /** @type {((p:{cmd:number,payload:Uint8Array}|null)=>void)|null} */
    this.pending = null;
    this.queue = Promise.resolve();
  }
  /** Feed a complete message received from the device: a SysEx, or a bare packet when `io.raw`. */
  receive(msg) {
    const p = P.parsePacket(this.io.raw ? msg : P.decode7(msg));
    if (p && this.pending) { const done = this.pending; this.pending = null; done(p); }
  }
  request(pkt, timeout = TIMEOUT_MS) {
    const run = () => new Promise((resolve, reject) => {
      const fail = (e) => { clearTimeout(timer); this.pending = null; reject(e); };
      const timer = setTimeout(() => fail(new Error('The device did not answer.')), timeout);
      this.pending = (p) => { clearTimeout(timer); resolve(p); };
      try { Promise.resolve(this.io.send(this.io.raw ? pkt : P.encode7(pkt))).catch(fail); } catch (e) { fail(e); }
    });
    const result = this.queue.then(run, run);
    this.queue = result.catch(() => {});
    return result;
  }
  async identify(timeout) {
    const p = await this.request(P.namePacket(), timeout);
    if (p.cmd !== P.CMD.NAME) throw new Error('Unexpected reply.');
    Object.assign(this, P.parseName(p.payload));
    return this;
  }
  /** Read the whole settings memory, in small requests (one big request wipes the device). */
  async readAll() {
    const mem = new Uint8Array(P.SIZE);
    for (let addr = 0; addr < P.SIZE; addr += P.MAX_READ) {
      const len = Math.min(P.MAX_READ, P.SIZE - addr);
      const p = await this.request(P.readPacket(addr, len));
      const data = p.cmd === P.CMD.READ ? P.readData(p.payload) : null;
      if (!data || data.length !== len) throw new Error('Could not read the settings.');
      mem.set(data, addr);
    }
    return mem;
  }
  async write(addr, data) {
    const p = await this.request(P.writePacket(addr, data));
    if (p.cmd !== P.CMD.ACK || p.payload[0] !== 0) throw new Error(`The device refused a write at ${addr}.`);
  }
  close() { this.io.close?.(); }
}

/** @type {any} */
let access = null;

/**
 * Find the footswitch among the MIDI ports and return a connected Device.
 * @param {(data:Uint8Array)=>void} onMidi called for every ordinary (non-SysEx) message it sends
 * @param {()=>void} onLost called when the device is unplugged or switched off
 * @param {()=>void} onPlugged called when a MIDI device appears while none is connected
 */
export async function connectMidi(onMidi, onLost, onPlugged) {
  if (!navigator.requestMIDIAccess) throw new Error('This browser has no Web MIDI. Use Chrome, Edge or Opera on a computer or Android.');
  access ??= await navigator.requestMIDIAccess({ sysex: true });
  /** @type {Device|null} */
  let target = null;
  let found = '';
  let release = () => {};
  access.onstatechange = (e) => {
    const port = e.port;
    if (found && port.id === found && port.state === 'disconnected') { found = ''; release(); onLost(); }
    else if (!found && port.type === 'output' && port.state === 'connected') onPlugged();
  };
  const inputs = [...access.inputs.values()];
  const outputs = [...access.outputs.values()];
  if (!outputs.length || !inputs.length) throw new Error('No MIDI device found. Plug the footswitch in with a USB data cable and switch it on: this page will pick it up.');
  let buf = [];
  const onMessage = (e) => {
    const d = e.data;
    if (d[0] === 0xf0) buf = [];
    if (d[0] === 0xf0 || buf.length) {
      buf.push(...d);
      if (d[d.length - 1] === 0xf7) { const msg = Uint8Array.from(buf); buf = []; target?.receive(msg); }
    } else if (d[0] < 0xf8) onMidi(d);
  };
  // the property (not addEventListener) is what reliably opens an input port in every browser
  for (const i of inputs) { i.onmidimessage = onMessage; await i.open().catch(() => {}); }
  release = () => { for (const i of inputs) i.onmidimessage = null; };
  for (const out of outputs) {
    const dev = new Device({ send: (m) => out.send(m), close: () => { found = ''; release(); }, label: out.name || 'MIDI' });
    target = dev;
    try {
      await dev.identify(600);
      found = out.id;
      return dev;
    } catch { /* not this port */ }
  }
  release();
  throw new Error('No Chocolate footswitch answered. Found: ' + outputs.map((o) => o.name).join(', ') + '. Close other apps using it (CubeSuite, a DAW) and try again.');
}

const BLE_SERVICE = 0xae40, BLE_WRITE = 0xae41, BLE_NOTIFY = 0xae42;
/** Bytes per Bluetooth write: fits the smallest connection every BLE device accepts. */
const BLE_CHUNK = 20;
/** @type {any} */
let bleDevice = null;

/**
 * Connect over Bluetooth LE: the same packets as USB, unpacked, on the vendor's configuration service.
 * @param {()=>void} onLost called when the link drops (footswitch switched off or out of range)
 * @param {boolean} again reconnect to the footswitch chosen last time instead of showing the browser's picker
 */
export async function connectBle(onLost, again = false) {
  const bt = /** @type {any} */ (navigator).bluetooth;
  if (!bt) throw new Error('This browser has no Web Bluetooth. Use Chrome or Edge.');
  if (!again || !bleDevice) bleDevice = await bt.requestDevice({ filters: [{ namePrefix: 'FootCtrl' }, { services: [BLE_SERVICE] }], optionalServices: [BLE_SERVICE] });
  const device = bleDevice;
  const lost = () => { device.removeEventListener('gattserverdisconnected', lost); onLost(); };
  const close = () => { device.removeEventListener('gattserverdisconnected', lost); device.gatt.disconnect(); };
  try {
    const gatt = await device.gatt.connect();
    const service = await gatt.getPrimaryService(BLE_SERVICE);
    const tx = await service.getCharacteristic(BLE_WRITE);
    const rx = await service.getCharacteristic(BLE_NOTIFY);
    let buf = new Uint8Array(0);
    const dev = new Device({
      label: device.name || 'Bluetooth', raw: true, ble: true, close,
      async send(pkt) {
        buf = new Uint8Array(0);
        for (let i = 0; i < pkt.length; i += BLE_CHUNK) {
          const part = pkt.slice(i, i + BLE_CHUNK);
          await (tx.properties.write ? tx.writeValueWithResponse(part) : tx.writeValueWithoutResponse(part));
        }
      },
    });
    rx.addEventListener('characteristicvaluechanged', (e) => {
      const v = e.target.value;
      buf = Uint8Array.from([...buf, ...new Uint8Array(v.buffer, v.byteOffset, v.byteLength)]);
      for (let t; (t = P.takePacket(buf));) { buf = t.rest; dev.receive(t.packet); }
    });
    await rx.startNotifications();
    device.addEventListener('gattserverdisconnected', lost);
    return await dev.identify();
  } catch (e) {
    close();
    throw e;
  }
}

/** A pretend device that keeps its settings in memory, to try the app without hardware. */
export function connectDemo() {
  const mem = P.serializeConfig(P.defaultConfig());
  /** @type {Device} */
  let dev;
  const reply = (cmd, payload) => setTimeout(() => dev.receive(P.encode7(P.packet(cmd, payload))), 5);
  dev = new Device({
    label: 'Demo', demo: true,
    send(sysex) {
      const p = P.parsePacket(P.decode7(sysex));
      if (!p) return;
      const b = p.payload;
      const addr = b[1] | (b[2] << 8), len = b[5] | (b[6] << 8);
      if (p.cmd === P.CMD.NAME) reply(P.CMD.NAME, [...new TextEncoder().encode('FootCtrl_demo'), 0]);
      else if (p.cmd === P.CMD.READ) reply(P.CMD.READ, [...b.slice(0, 8), ...mem.slice(addr, addr + len)]);
      else if (p.cmd === P.CMD.WRITE) { mem.set(b.slice(8, 8 + len), addr); reply(P.CMD.ACK, [0]); }
    },
  });
  return dev.identify();
}
