// @ts-check
import * as P from './protocol.js';
import { connectMidi, connectDemo } from './transport.js';
import { MODES, TRIGGERS, MSG_TYPES, SIMPLE_SWITCH, SIMPLE_PEDAL, KEYS, ccName, noteName, describeMidi } from './data.js';

const SW = ['A', 'B', 'C', 'D'];
const $ = (id) => /** @type {HTMLElement} */ (document.getElementById(id));

/** @type {{dev: import('./transport.js').Device|null, base: Uint8Array|null, cfg: any, sw: number, busy: boolean}} */
const S = { dev: null, base: null, cfg: null, sw: 0, busy: false };
let clipboard = null;

// ---------- tiny DOM helpers ----------
function h(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'class') e.className = v;
    else if (v === true) e.setAttribute(k, '');
    else if (v !== false && v != null) e.setAttribute(k, v);
  }
  e.append(...kids.flat().filter((k) => k != null && k !== false));
  return e;
}
const select = (options, value, onchange, props = {}) => {
  const s = h('select', { ...props, onchange: () => onchange(Number(s.value)) },
    options.map(([v, label]) => h('option', { value: v, selected: v === value }, label)));
  if (!options.some(([v]) => v === value)) s.prepend(h('option', { value, selected: true }, `Unknown (${value})`));
  return s;
};
const number = (value, min, max, onchange, props = {}) => {
  const i = h('input', {
    type: 'number', min, max, value, ...props,
    onchange: () => { const v = Math.min(max, Math.max(min, Math.round(Number(i.value)) || 0)); i.value = String(v); onchange(v); },
  });
  return /** @type {HTMLInputElement} */ (i);
};
const field = (label, control, hint) => h('label', { class: 'field' }, h('span', { class: 'lbl' }, label), control, hint && h('small', {}, hint));
const channelSelect = (value, onchange) => select(Array.from({ length: 16 }, (_, i) => [i, String(i + 1)]), value, onchange, { class: 'narrow' });

function toast(msg, kind = '') {
  const t = $('toast');
  t.textContent = msg;
  t.className = 'show ' + kind;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => { t.className = ''; }, kind === 'err' ? 7000 : 2500);
}
toast.timer = 0;

// ---------- state ----------
const pendingWrites = () => (S.base && S.cfg ? P.diffRanges(S.base, P.serializeConfig(S.cfg, S.base)) : []);
const autoApply = () => /** @type {HTMLInputElement} */ ($('auto')).checked;
let applyTimer = 0;

/** Call after any edit. `structural` re-renders the editors (rows added, mode changed …). */
function changed(structural = false) {
  if (structural) render();
  else refreshBar();
  if (autoApply()) { clearTimeout(applyTimer); applyTimer = setTimeout(apply, 350); }
}

function refreshBar() {
  const n = pendingWrites().reduce((s, r) => s + r.data.length, 0);
  $('apply').toggleAttribute('disabled', !n || S.busy);
  $('revert').toggleAttribute('disabled', !n || S.busy);
  $('apply').textContent = n ? `Write to device (${n} byte${n > 1 ? 's' : ''})` : 'Device is up to date';
  document.body.classList.toggle('dirty', n > 0);
  const raw = /** @type {HTMLDetailsElement|null} */ (document.getElementById('raw'));
  if (raw?.open) /** @type {HTMLElement} */ (raw.querySelector('pre')).textContent = rawText();
}

async function apply() {
  if (!S.dev || !S.base || S.busy) return;
  const target = P.serializeConfig(S.cfg, S.base);
  const writes = P.diffRanges(S.base, target);
  if (!writes.length) return;
  S.busy = true;
  refreshBar();
  try {
    for (const w of writes) await S.dev.write(w.addr, w.data);
    const now = await S.dev.readAll();
    S.base = now;
    if (P.diffRanges(now, target).length) throw new Error('The device kept different values than the ones written.');
    toast('Saved to the footswitch', 'ok');
  } catch (e) {
    toast(String(e.message || e), 'err');
  } finally {
    S.busy = false;
    refreshBar();
  }
}

async function connect(demo) {
  try {
    S.dev?.close();
    S.dev = demo ? await connectDemo() : await connectMidi(logMidi, disconnected);
    if (!/^FootCtrl$/i.test(S.dev.name)) {
      const name = S.dev.name;
      S.dev.close(); S.dev = null;
      throw new Error(`Found “${name}”, which this app does not know. Only the Chocolate (FootCtrl) is supported.`);
    }
    S.base = await S.dev.readAll();
    S.cfg = P.parseConfig(S.base);
    render();
  } catch (e) {
    toast(String(e.message || e), 'err');
  }
}
function disconnected() {
  S.dev = null; S.base = null; S.cfg = null;
  render();
  toast('Footswitch disconnected', 'err');
}

// ---------- backup ----------
function backup() {
  const data = { format: 'chocolate-editor', version: 1, device: { name: S.dev?.name, firmware: S.dev?.version }, config: S.cfg, raw: P.hex(P.serializeConfig(S.cfg, S.base)) };
  const a = h('a', { href: URL.createObjectURL(new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' })), download: `chocolate-${new Date().toISOString().slice(0, 10)}.json` });
  a.click();
  URL.revokeObjectURL(a.href);
}
async function restore(file) {
  try {
    const data = JSON.parse(await file.text());
    if (data.format !== 'chocolate-editor' || !data.config) throw new Error('Not a Chocolate Editor backup file.');
    // through memory and back: clamps every value and drops anything unexpected
    S.cfg = P.parseConfig(P.serializeConfig(data.config, S.base));
    changed(true);
    toast(autoApply() ? 'Backup loaded' : 'Backup loaded. Review it, then write it to the device.', 'ok');
  } catch (e) {
    toast('Could not load the file: ' + (e.message || e), 'err');
  }
}

// ---------- MIDI monitor ----------
function logMidi(d) {
  const log = $('log');
  log.prepend(h('li', {}, h('code', {}, P.hex(d)), ' ', describeMidi(d)));
  while (log.children.length > 60) log.lastChild?.remove();
  $('logEmpty').hidden = true;
}

// ---------- editors ----------
function globalCard() {
  const c = S.cfg;
  const mode = MODES.find((m) => m.id === c.mode);
  return h('section', { class: 'card' },
    h('h2', {}, 'Footswitch'),
    h('div', { class: 'row' },
      field('Mode', select(MODES.map((m) => [m.id, m.name]), c.mode, (v) => { c.mode = v; changed(true); })),
      field('MIDI channel', channelSelect(c.channel, (v) => { c.channel = v; changed(); }), 'Used by the program change and custom control modes.'),
      field('TRS jack', select([[0, 'Expression pedal input'], [1, 'TRS MIDI output']], c.trs, (v) => { c.trs = v; changed(true); }))),
    h('p', { class: 'explain' }, mode ? mode.text : 'This mode is not known to the app.'),
    mode?.fixed && h('div', { class: 'pedal' }, mode.fixed.map((t, i) => h('div', { class: 'sw fixed' }, h('b', {}, SW[i]), h('span', {}, t)))));
}

function section(id, title, inUse, note, body) {
  return h('details', { class: 'card', id, open: inUse },
    h('summary', {}, h('h2', {}, title), inUse ? h('span', { class: 'tag on' }, 'in use') : h('span', { class: 'tag' }, note)),
    body);
}

function simpleCard() {
  const c = S.cfg;
  const opts = (list) => list.map((n, i) => [i, n]);
  return section('simple', 'Custom control', c.mode === 7, 'used in Custom control mode', [
    h('div', { class: 'pedal' }, SW.map((n, i) => h('div', { class: 'sw' },
      h('b', {}, n),
      select(opts(SIMPLE_SWITCH), c.simple[i].fn, (v) => { c.simple[i].fn = v; changed(); }),
      h('label', { class: 'check' },
        h('input', { type: 'checkbox', checked: c.simple[i].toggle === 1, onchange: (e) => { c.simple[i].toggle = e.target.checked ? 1 : 0; changed(); } }),
        'Latch (press on, press off)')))),
    h('div', { class: 'row' }, field('Expression pedal sends', select(opts(SIMPLE_PEDAL), c.simple[4].fn, (v) => { c.simple[4].fn = v; changed(); }))),
  ]);
}

function summary(msgs, sysex) {
  if (!msgs.length) return '—';
  if (msgs[0].type === P.TYPE.SYSEX) return `raw ${sysex.length} bytes`;
  const one = (m) => ['PC ' + m.d1, `CC ${m.d1}=${m.d2}`, noteName(m.d1), noteName(m.d1) + ' off'][m.type] ?? '?';
  return msgs.length > 2 ? `${one(msgs[0])} +${msgs.length - 1}` : msgs.map(one).join(', ');
}

function messageRow(msgs, i) {
  const m = msgs[i];
  const t = MSG_TYPES.find((x) => x.id === m.type);
  const d1 = number(m.d1, 0, 127, (v) => { m.d1 = v; hint.textContent = d1Hint(); changed(); });
  const d1Hint = () => (m.type === 1 ? ccName(m.d1).split(' · ')[1] || '' : m.type >= 2 ? noteName(m.d1) : '');
  const hint = h('small', {}, d1Hint());
  const move = (by) => { const j = i + by; if (j < 0 || j >= msgs.length) return; [msgs[i], msgs[j]] = [msgs[j], msgs[i]]; changed(true); };
  return h('li', { class: 'msg' },
    h('span', { class: 'idx' }, String(i + 1)),
    select(MSG_TYPES.map((x) => [x.id, x.name]), m.type, (v) => { m.type = v; changed(true); }, { 'aria-label': 'Type' }),
    h('label', {}, 'Ch', channelSelect(m.ch, (v) => { m.ch = v; changed(); })),
    h('label', {}, t?.d1 ?? 'Data 1', d1, hint),
    t?.d2 !== null && h('label', {}, t?.d2 ?? 'Data 2', number(m.d2, 0, 127, (v) => { m.d2 = v; changed(); })),
    h('span', { class: 'tools' },
      h('button', { class: 'icon', title: 'Move up', disabled: i === 0, onclick: () => move(-1) }, '↑'),
      h('button', { class: 'icon', title: 'Move down', disabled: i === msgs.length - 1, onclick: () => move(1) }, '↓'),
      h('button', { class: 'icon', title: 'Duplicate', disabled: msgs.length >= P.MSG_SLOTS, onclick: () => { msgs.splice(i + 1, 0, { ...m }); changed(true); } }, '⧉'),
      h('button', { class: 'icon del', title: 'Remove', onclick: () => { msgs.splice(i, 1); changed(true); } }, '✕')));
}

function bankEditor(sw, key, label) {
  const msgs = sw[key];
  const sxKey = key === 'a' ? 'sysexA' : 'sysexB';
  const raw = msgs[0]?.type === P.TYPE.SYSEX;
  const setRaw = (on) => {
    sw[key] = on ? [{ ch: 0, type: P.TYPE.SYSEX, d1: 0, d2: 0 }] : [];
    if (!on) sw[sxKey] = [];
    changed(true);
  };
  let body;
  if (raw) {
    const count = h('small', {}, `${sw[sxKey].length} / ${P.SYSEX_MAX} bytes`);
    const ta = h('textarea', {
      rows: 3, spellcheck: 'false', placeholder: 'F0 7E 7F 06 01 F7',
      oninput: () => { sw[sxKey] = P.parseHex(ta.value).slice(0, P.SYSEX_MAX); count.textContent = `${sw[sxKey].length} / ${P.SYSEX_MAX} bytes`; changed(); },
      onblur: () => { ta.value = P.hex(sw[sxKey]); },
    }, P.hex(sw[sxKey]));
    body = h('div', { class: 'raw' }, ta, count, h('small', {}, 'Hex bytes, sent exactly as typed. A bank holds either one raw message or a list of ordinary ones.'));
  } else {
    body = [
      h('ol', { class: 'msgs' }, msgs.map((_, i) => messageRow(msgs, i)), !msgs.length && h('li', { class: 'none' }, 'Sends nothing.')),
      h('button', { disabled: msgs.length >= P.MSG_SLOTS, onclick: () => { msgs.push({ ...(msgs.at(-1) ?? { ch: S.cfg.channel, type: 1, d1: 0, d2: 127 }) }); changed(true); } }, `+ Add message (${msgs.length}/${P.MSG_SLOTS})`),
    ];
  }
  return h('div', { class: 'bank' },
    h('div', { class: 'bankhead' }, h('h3', {}, `Bank ${key.toUpperCase()}`), h('span', { class: 'when' }, label),
      h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: raw, onchange: (e) => setRaw(e.target.checked) }), 'Raw bytes / SysEx')),
    body);
}

function advancedCard() {
  const c = S.cfg;
  const sw = c.switches[S.sw];
  const trig = TRIGGERS.find((t) => t.id === sw.trigger);
  return section('advanced', 'Advanced custom', c.mode === 9, 'used in Advanced custom mode', [
    h('div', { class: 'pedal' }, c.switches.map((s, i) => h('button', { class: 'sw pick' + (i === S.sw ? ' sel' : ''), onclick: () => { S.sw = i; render(); } },
      h('b', {}, SW[i]), h('span', {}, TRIGGERS.find((t) => t.id === s.trigger)?.name ?? '?'),
      h('small', {}, summary(s.a, s.sysexA) + (TRIGGERS.find((t) => t.id === s.trigger)?.b ? '  /  ' + summary(s.b, s.sysexB) : ''))))),
    h('div', { class: 'row' },
      field(`Switch ${SW[S.sw]} trigger`, select(TRIGGERS.map((t) => [t.id, t.name]), sw.trigger, (v) => { sw.trigger = v; changed(true); }), trig?.text),
      h('div', { class: 'field copy' }, h('span', { class: 'lbl' }, 'Whole switch'),
        h('div', {},
          h('button', { onclick: () => { clipboard = structuredClone(sw); render(); toast(`Switch ${SW[S.sw]} copied`, 'ok'); } }, 'Copy'),
          h('button', { disabled: !clipboard, onclick: () => { c.switches[S.sw] = structuredClone(clipboard); changed(true); } }, 'Paste')))),
    bankEditor(sw, 'a', trig?.a ?? ''),
    trig?.b ? bankEditor(sw, 'b', trig.b) : (sw.b.length > 0 && h('p', { class: 'explain' }, `Bank B holds ${sw.b.length} message(s) that this trigger never sends. They are kept.`)),
  ]);
}

function pedalCard() {
  const c = S.cfg;
  const msgs = c.pedal.a;
  const row = (m, i) => h('li', { class: 'msg' },
    h('span', { class: 'idx' }, String(i + 1)),
    h('label', {}, 'Ch', channelSelect(m.ch, (v) => { m.ch = v; changed(); })),
    h('label', {}, 'Controller', select(Array.from({ length: 128 }, (_, n) => [n, ccName(n)]), m.type, (v) => { m.type = v; changed(); })),
    h('label', {}, 'From', number(m.d1, 0, 127, (v) => { m.d1 = v; changed(); })),
    h('label', {}, 'To', number(m.d2, 0, 127, (v) => { m.d2 = v; changed(); })),
    h('span', { class: 'tools' }, h('button', { class: 'icon del', title: 'Remove', onclick: () => { msgs.splice(i, 1); changed(true); } }, '✕')));
  return section('pedal', 'Expression pedal', c.mode === 9 && c.trs === 0, c.trs === 0 ? 'used in Advanced custom mode' : 'TRS jack is set to MIDI output', [
    h('p', { class: 'explain' }, 'A pedal plugged into the TRS jack can drive up to 16 controllers at once, each over its own range. Swap From and To to reverse one.'),
    h('ol', { class: 'msgs' }, msgs.map(row), !msgs.length && h('li', { class: 'none' }, 'Sends nothing.')),
    h('button', { disabled: msgs.length >= P.MSG_SLOTS, onclick: () => { msgs.push({ ch: c.channel, type: 11, d1: 0, d2: 127 }); changed(true); } }, `+ Add controller (${msgs.length}/${P.MSG_SLOTS})`),
  ]);
}

function keysCard() {
  const c = S.cfg;
  return section('keys', 'Custom keyboard', c.mode === 10, 'used in Custom keyboard mode', [
    h('div', { class: 'pedal' }, SW.map((n, i) => h('div', { class: 'sw' }, h('b', {}, n),
      select(KEYS.map((k, v) => [v, k]), c.keys[i], (v) => { c.keys[i] = v; changed(); })))),
  ]);
}

function rawText() {
  const mem = P.serializeConfig(S.cfg, S.base);
  const lines = [];
  for (let o = 0; o < mem.length; o += 16) lines.push(o.toString(16).padStart(4, '0').toUpperCase() + '  ' + P.hex(mem.slice(o, o + 16)));
  return lines.join('\n');
}
function rawCard() {
  return h('details', { class: 'card', id: 'raw', ontoggle: refreshBar },
    h('summary', {}, h('h2', {}, 'Raw memory'), h('span', { class: 'tag' }, `${P.SIZE} bytes`)),
    h('p', { class: 'explain' }, 'The settings exactly as they will be stored, for the curious.'),
    h('pre', {}));
}

function render() {
  const on = !!S.cfg;
  document.body.classList.toggle('connected', on);
  $('status').textContent = on && S.dev ? `${S.dev.io.demo ? 'Demo device' : S.dev.io.label} · ${S.dev.name} · firmware ${S.dev.version}` : 'Not connected';
  const open = Object.fromEntries([...document.querySelectorAll('#editors details')].map((d) => [d.id, /** @type {HTMLDetailsElement} */ (d).open]));
  const scroll = scrollY;
  $('editors').replaceChildren(...(on ? [globalCard(), simpleCard(), advancedCard(), pedalCard(), keysCard(), rawCard()] : []));
  // keep sections the user opened or closed as they were, unless the mode just put them in use
  for (const d of document.querySelectorAll('#editors details')) {
    if (d.id in open && !d.querySelector('.tag.on')) /** @type {HTMLDetailsElement} */ (d).open = open[d.id];
  }
  scrollTo(0, scroll);
  refreshBar();
}

// ---------- wiring ----------
$('connect').onclick = () => connect(false);
$('demo').onclick = () => connect(true);
$('apply').onclick = apply;
$('revert').onclick = () => { S.cfg = P.parseConfig(/** @type {Uint8Array} */ (S.base)); render(); };
$('backup').onclick = backup;
$('restore').onclick = () => $('file').click();
$('file').onchange = (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) restore(f); };
$('clear').onclick = () => { $('log').replaceChildren(); $('logEmpty').hidden = false; };
const auto = /** @type {HTMLInputElement} */ ($('auto'));
auto.checked = localStorage.getItem('auto') === '1';
auto.onchange = () => { localStorage.setItem('auto', auto.checked ? '1' : '0'); if (auto.checked) apply(); };
addEventListener('beforeunload', (e) => { if (pendingWrites().length) e.preventDefault(); });
if (!navigator.requestMIDIAccess) $('nomidi').hidden = false;
render();
if (new URLSearchParams(location.search).has('demo')) connect(true);
