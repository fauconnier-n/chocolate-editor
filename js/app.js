// @ts-check
import * as P from './protocol.js';
import { connectMidi, connectBle, connectDemo } from './transport.js';
import {
  MODES, MODE_GROUPS, TRIGGERS, MSG_TYPES, RECIPES, PROFILES, RAW_SNIPPETS, SIMPLE_SWITCH, SIMPLE_PEDAL, KEYS, CC_OPTIONS,
  ccName, noteName, describeMidi, describeBytes,
} from './data.js';

const SW = ['A', 'B', 'C', 'D'];
const PEDAL = 4;
const SNAPSHOT = 'lastSettings';
const SETUPS = 'setups';
const $ = (id) => /** @type {HTMLElement} */ (document.getElementById(id));

/**
 * `blank`: the footswitch answered with empty settings, which on this firmware nearly always means its working
 * memory was scrambled when the browser took MIDI access. Nothing may be written until a restart brings them back.
 * @type {{dev: import('./transport.js').Device|null, base: Uint8Array|null, cfg: any, sw: number, busy: boolean, blank: boolean, trustBlank: boolean, wanted: boolean, via: 'usb'|'ble'|'demo'}}
 */
const S = { dev: null, base: null, cfg: null, sw: 0, busy: false, blank: false, trustBlank: false, wanted: false, via: 'usb' };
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
  e.append(...kids.flat(3).filter((k) => k != null && k !== false));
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
const channelSelect = (value, onchange) => select(Array.from({ length: 16 }, (_, i) => [i, String(i + 1)]), value, onchange, { class: 'narrow', 'aria-label': 'MIDI channel' });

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
/** A scrambled footswitch reads as zeros, give or take a stray byte. Real settings hold dozens of values. */
const isBlank = (mem) => mem.reduce((n, b) => n + (b ? 1 : 0), 0) <= 4;
let applyTimer = 0;

/** Call after any edit. `structural` re-renders the editors (rows added, mode changed …). */
function changed(structural = false) {
  if (structural) render();
  else { refreshBar(); refreshSummaries(); }
  if (autoApply()) { clearTimeout(applyTimer); applyTimer = setTimeout(apply, 350); }
}

function refreshBar() {
  const n = pendingWrites().reduce((s, r) => s + r.data.length, 0);
  $('apply').toggleAttribute('disabled', !n || S.busy);
  $('revert').toggleAttribute('disabled', !n || S.busy);
  $('apply').textContent = n ? 'Save to footswitch' : 'Saved';
  document.body.classList.toggle('dirty', n > 0);
  const raw = /** @type {HTMLDetailsElement|null} */ (document.getElementById('raw'));
  if (raw?.open) /** @type {HTMLElement} */ (raw.querySelector('pre')).textContent = rawText();
}

/** Keep a copy of the last good settings in this browser, to offer them back if the device loses them. */
function snapshot() {
  if (S.base && !isBlank(S.base) && !S.dev?.io.demo) localStorage.setItem(SNAPSHOT, JSON.stringify({ at: Date.now(), raw: P.hex(S.base) }));
}

async function apply() {
  if (!S.dev || !S.base || S.busy || S.blank) return;
  const target = P.serializeConfig(S.cfg, S.base);
  const writes = P.diffRanges(S.base, target);
  if (!writes.length) return;
  S.busy = true;
  refreshBar();
  try {
    for (const w of writes) await S.dev.write(w.addr, w.data);
    const now = await S.dev.readAll();
    S.base = now;
    if (P.diffRanges(now, target).length) throw new Error('The footswitch kept different values than the ones sent.');
    snapshot();
    if (!autoApply()) toast('Saved to the footswitch', 'ok');
  } catch (e) {
    toast(String(e.message || e), 'err');
  } finally {
    S.busy = false;
    refreshBar();
    if (pendingWrites().length && autoApply()) changed();
  }
}

/** `quiet`: a reconnection attempt made by the page itself: no error message, no Bluetooth picker. */
async function connect(via, quiet = false) {
  const demo = via === 'demo';
  try {
    S.dev?.close();
    S.via = via;
    S.wanted = !demo;
    S.dev = demo ? await connectDemo() : via === 'ble' ? await connectBle(disconnected, quiet) : await connectMidi(logMidi, disconnected, plugged);
    if (!/^FootCtrl$/i.test(S.dev.name)) {
      const name = S.dev.name;
      S.dev.close(); S.dev = null;
      throw new Error(`Found “${name}”, which this app does not know. Only the Chocolate (FootCtrl) is supported.`);
    }
    S.base = await S.dev.readAll();
    S.blank = isBlank(S.base) && !demo && !S.trustBlank;
    S.cfg = S.blank ? null : P.parseConfig(S.base);
    snapshot();
    render();
  } catch (e) {
    S.dev = null;
    // NotFoundError: the Bluetooth picker was closed without choosing
    if (!quiet && e.name !== 'NotFoundError') toast(String(e.message || e), 'err');
    render();
  }
}
function disconnected() {
  const waiting = S.blank;
  S.dev = null; S.base = null; S.cfg = null;
  render();
  if (!waiting) toast(S.via === 'ble' ? 'Bluetooth link lost. This page tries to reconnect.' : 'Footswitch disconnected. Plug it back in and this page reconnects.', 'err');
  if (S.via === 'ble') plugged(); // nothing announces a Bluetooth device coming back: try by ourselves
}
/** A MIDI device appeared: give the footswitch a moment to start, then connect by ourselves. */
let plugTimer = 0;
function plugged() {
  clearTimeout(plugTimer);
  let tries = 0;
  const attempt = async () => {
    if (S.dev || !S.wanted) return;
    await connect(S.via, true);
    if (!S.dev && ++tries < 6) plugTimer = setTimeout(attempt, 1500);
  };
  plugTimer = setTimeout(attempt, 1500);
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
    toast('Backup loaded', 'ok');
  } catch (e) {
    toast('Could not load the file: ' + (e.message || e), 'err');
  }
}

// ---------- describing what a switch does ----------
const rawOf = (sw, key) => sw[key === 'a' ? 'sysexA' : 'sysexB'] ?? [];
const isRaw = (msgs) => msgs[0]?.type === P.TYPE.SYSEX;
function describeMsg(m) {
  switch (m.type) {
    case P.TYPE.PC: return `Preset ${m.d1}`;
    case P.TYPE.CC: return `CC ${m.d1} = ${m.d2}`;
    case P.TYPE.NOTE_ON: return `Note ${noteName(m.d1)} on`;
    case P.TYPE.NOTE_OFF: return `Note ${noteName(m.d1)} off`;
    default: return '?';
  }
}
function describeSlot(sw, key) {
  const msgs = sw[key];
  if (!msgs.length) return 'nothing';
  if (isRaw(msgs)) { const d = describeBytes(rawOf(sw, key)); return d.length ? d.map((t) => t.split(',')[0]).join(' + ') : 'nothing'; }
  return msgs.length > 2 ? `${describeMsg(msgs[0])} + ${msgs.length - 1} more` : msgs.map(describeMsg).join(' + ');
}
function switchSummary(sw) {
  const t = TRIGGERS.find((x) => x.id === sw.trigger);
  if (!t) return 'Unknown behaviour';
  return t.slots.map((s) => (s.short ? s.short + ': ' : '') + describeSlot(sw, s.key)).join('  ·  ');
}
const pedalSummary = (p) => (p.a.length ? p.a.map((m) => `CC ${m.type}`).join(', ') : 'nothing');
function refreshSummaries() {
  document.querySelectorAll('[data-sum]').forEach((e) => {
    const i = Number(/** @type {HTMLElement} */ (e).dataset.sum);
    e.textContent = i === PEDAL ? pedalSummary(S.cfg.pedal) : switchSummary(S.cfg.switches[i]);
  });
}

// ---------- MIDI monitor ----------
function logMidi(d) {
  const log = $('log');
  log.prepend(h('li', {}, h('span', {}, describeMidi(d)), h('code', {}, P.hex(d))));
  while (log.children.length > 40) log.lastChild?.remove();
  $('logEmpty').hidden = true;
  log.firstElementChild?.animate([{ background: '#f2b84b55' }, { background: 'transparent' }], 600);
}

// ---------- step 1: what the footswitch is ----------
function modeCard() {
  const c = S.cfg;
  const known = MODES.some((m) => m.id === c.mode);
  const cur = /** @type {any} */ (MODES.find((m) => m.id === c.mode));
  return h('details', { class: 'card', id: 'modes', open: !known },
    h('summary', {}, h('h2', {}, h('span', { class: 'step' }, '1'), 'The footswitch is:'), h('b', { class: 'cur' }, cur?.name ?? `mode ${c.mode}`), h('span', { class: 'tag change' }, 'Change')),
    MODE_GROUPS.map((g) => h('div', { class: 'group' }, h('span', { class: 'lbl' }, g.title),
      h('div', { class: 'modes' }, g.ids.map((id) => {
        const m = /** @type {any} */ (MODES.find((x) => x.id === id));
        return h('button', { class: 'mode' + (c.mode === id ? ' sel' : ''), 'aria-pressed': String(c.mode === id), title: `CubeSuite calls it “${m.vendor}”`, onclick: () => { c.mode = id; changed(true); } },
          h('b', {}, m.name), h('small', {}, m.text));
      })))),
    !known && h('p', { class: 'warn' }, `The footswitch is in mode ${c.mode}, which this app does not know. Pick one to change it.`));
}

// ---------- step 2: the editor of the chosen mode ----------
const tiles = (make) => h('div', { class: 'pedal' }, SW.map((n, i) => h('div', { class: 'sw' }, h('b', {}, n), make(i))));
const channelField = (hint) => field('MIDI channel', channelSelect(S.cfg.channel, (v) => { S.cfg.channel = v; changed(); }), hint);

function fixedEditor(mode) {
  return [tiles((i) => h('span', {}, mode.fixed[i])), h('p', { class: 'explain' }, 'Nothing to set in this mode. For other keys choose “Keys you choose”.')];
}
function programEditor(mode) {
  return [h('p', { class: 'explain' }, mode.text), mode.id !== 6 && h('div', { class: 'row' }, channelField('The channel these messages are sent on.'))];
}
function simpleEditor() {
  const c = S.cfg;
  const opts = (list) => list.map((n, i) => [i, n]);
  return [
    tiles((i) => [
      select(opts(SIMPLE_SWITCH), c.simple[i].fn, (v) => { c.simple[i].fn = v; changed(); }, { 'aria-label': `Switch ${SW[i]} sends` }),
      h('label', { class: 'check' },
        h('input', { type: 'checkbox', checked: c.simple[i].toggle === 1, onchange: (e) => { c.simple[i].toggle = e.target.checked ? 1 : 0; changed(); } }),
        'Stays on until pressed again'),
    ]),
    h('div', { class: 'row' },
      channelField('All four switches send on this channel.'),
      c.trs === 0 && field('Expression pedal sends', select(opts(SIMPLE_PEDAL), c.simple[4].fn, (v) => { c.simple[4].fn = v; changed(); }))),
    h('p', { class: 'explain' }, 'Need a different value, several messages, or something on release? Use “Custom MIDI” instead.'),
  ];
}
function keysEditor() {
  const c = S.cfg;
  return [tiles((i) => select(KEYS.map((k, v) => [v, k]), c.keys[i], (v) => { c.keys[i] = v; changed(); }, { 'aria-label': `Switch ${SW[i]} types` })),
    h('p', { class: 'explain' }, 'The footswitch only knows these 34 keys: letters, arrows, page up / down, space, enter. No modifiers or shortcuts.')];
}

function messageRow(msgs, i) {
  const m = msgs[i];
  const note = () => h('small', {}, noteName(m.d1));
  const hint = m.type >= P.TYPE.NOTE_ON ? note() : null;
  const d1 = m.type === P.TYPE.CC
    ? select(CC_OPTIONS, m.d1, (v) => { m.d1 = v; changed(); }, { class: 'cc', 'aria-label': 'Controller' })
    : number(m.d1, 0, 127, (v) => { m.d1 = v; if (hint) hint.textContent = noteName(v); changed(); });
  const move = (by) => { const j = i + by; if (j < 0 || j >= msgs.length) return; [msgs[i], msgs[j]] = [msgs[j], msgs[i]]; changed(true); };
  return h('li', { class: 'msg' },
    h('span', { class: 'idx' }, msgs.length > 1 ? String(i + 1) : 'Send'),
    select(MSG_TYPES.map((x) => [x.id, x.name]), m.type, (v) => { m.type = v; changed(true); }, { 'aria-label': 'Kind of message' }),
    m.type === P.TYPE.PC && h('label', {}, 'number', d1),
    m.type === P.TYPE.CC && [d1, h('label', {}, 'value', number(m.d2, 0, 127, (v) => { m.d2 = v; changed(); }))],
    m.type >= P.TYPE.NOTE_ON && [h('label', {}, 'note', d1, hint), h('label', {}, 'velocity', number(m.d2, 0, 127, (v) => { m.d2 = v; changed(); }))],
    h('label', {}, 'channel', channelSelect(m.ch, (v) => { m.ch = v; changed(); })),
    h('span', { class: 'tools' },
      msgs.length > 1 && [
        h('button', { class: 'icon', title: 'Move up', disabled: i === 0, onclick: () => move(-1) }, '↑'),
        h('button', { class: 'icon', title: 'Move down', disabled: i === msgs.length - 1, onclick: () => move(1) }, '↓')],
      h('button', { class: 'icon del', title: 'Remove', onclick: () => { msgs.splice(i, 1); changed(true); } }, '✕')));
}

function rawEditor(sw, key) {
  const sxKey = key === 'a' ? 'sysexA' : 'sysexB';
  const info = h('div', { class: 'decoded' });
  const show = () => {
    const d = describeBytes(sw[sxKey]);
    info.replaceChildren(h('b', {}, d.length ? 'Sends: ' : 'Sends nothing yet.'), d.join('  →  '), h('small', {}, `  ${sw[sxKey].length} / ${P.SYSEX_MAX} bytes`));
  };
  const set = (bytes) => { sw[sxKey] = bytes.slice(0, P.SYSEX_MAX); ta.value = P.hex(sw[sxKey]); show(); changed(); };
  const ta = /** @type {HTMLTextAreaElement} */ (h('textarea', {
    rows: 2, spellcheck: 'false', placeholder: 'For example  FA  or  E0 00 40', 'aria-label': 'Bytes in hexadecimal',
    oninput: () => { sw[sxKey] = P.parseHex(ta.value).slice(0, P.SYSEX_MAX); show(); changed(); },
    onblur: () => { ta.value = P.hex(sw[sxKey]); },
  }, P.hex(sw[sxKey])));
  show();
  return h('div', { class: 'raw' },
    h('p', { class: 'explain' }, 'For everything the list cannot do: the footswitch sends these bytes exactly as written. Pick a ready-made one or type hexadecimal.'),
    h('div', { class: 'chips' }, RAW_SNIPPETS.map((s) => h('button', { class: 'chip', onclick: () => set([...sw[sxKey], ...(s.ch ? [s.bytes[0] | S.cfg.channel, ...s.bytes.slice(1)] : s.bytes)]) }, '+ ' + s.name)),
      h('button', { class: 'chip', onclick: () => set([]) }, 'Clear')),
    ta, info);
}

function slotEditor(sw, slot) {
  const key = slot.key;
  const msgs = sw[key];
  const raw = isRaw(msgs);
  const setRaw = (on) => {
    sw[key] = on ? [{ ch: 0, type: P.TYPE.SYSEX, d1: 0, d2: 0 }] : [];
    sw[key === 'a' ? 'sysexA' : 'sysexB'] = [];
    changed(true);
  };
  const add = () => { msgs.push({ ...(msgs.at(-1) ?? { ch: S.cfg.channel, type: P.TYPE.CC, d1: 20, d2: 127 }) }); changed(true); };
  return h('div', { class: 'slot' },
    h('div', { class: 'slothead' }, h('h3', {}, slot.when),
      h('div', { class: 'seg' },
        h('button', { class: raw ? '' : 'sel', onclick: () => raw && setRaw(false) }, 'Messages'),
        h('button', { class: raw ? 'sel' : '', title: 'Pitch bend, start / stop, SysEx …', onclick: () => !raw && setRaw(true) }, 'Custom bytes'))),
    raw ? rawEditor(sw, key) : [
      h('ol', { class: 'msgs' }, msgs.map((_, i) => messageRow(msgs, i)), !msgs.length && h('li', { class: 'none' }, 'Sends nothing.')),
      h('button', { disabled: msgs.length >= P.MSG_SLOTS, onclick: add }, msgs.length ? `+ Then also send… (${msgs.length} of ${P.MSG_SLOTS})` : '+ Send a message'),
    ]);
}

function switchEditor(i) {
  const c = S.cfg;
  const sw = c.switches[i];
  const trig = TRIGGERS.find((t) => t.id === sw.trigger);
  const unused = trig && !trig.slots.some((s) => s.key === 'b') && sw.b.length > 0;
  return [
    h('div', { class: 'row spread' },
      h('h3', { class: 'big' }, `Switch ${SW[i]}`),
      h('div', { class: 'row tight' },
        select([[-1, 'Start from a recipe…'], ...RECIPES.map((r, n) => [n, r.name])], -1, (n) => { if (n >= 0) { c.switches[i] = RECIPES[n].make(c.channel); changed(true); } }, { 'aria-label': 'Recipes' }),
        h('button', { onclick: () => { clipboard = structuredClone(sw); render(); toast(`Switch ${SW[i]} copied`, 'ok'); } }, 'Copy'),
        h('button', { disabled: !clipboard, onclick: () => { c.switches[i] = structuredClone(clipboard); changed(true); } }, 'Paste'))),
    h('div', { class: 'behaviours', role: 'radiogroup', 'aria-label': 'How the switch reacts' },
      TRIGGERS.map((t) => h('button', { class: 'behaviour' + (t.id === sw.trigger ? ' sel' : ''), role: 'radio', 'aria-checked': String(t.id === sw.trigger), onclick: () => { sw.trigger = t.id; changed(true); } },
        h('b', {}, t.name), h('small', {}, t.text))),
      !trig && h('p', { class: 'warn' }, `Unknown behaviour ${sw.trigger}: pick one.`)),
    trig?.slots.map((s) => slotEditor(sw, s)),
    unused && h('p', { class: 'explain' }, `A second set of ${sw.b.length} message(s) is stored but this behaviour never sends it. `,
      h('button', { class: 'chip', onclick: () => { sw.b = []; sw.sysexB = []; changed(true); } }, 'Delete it')),
  ];
}

function pedalEditor() {
  const c = S.cfg;
  if (c.trs !== 0) {
    return [h('p', { class: 'explain' }, 'The jack on the side is set to MIDI output, so no pedal can be read. '),
      h('button', { onclick: () => { c.trs = 0; changed(true); } }, 'Use the jack for an expression pedal')];
  }
  const msgs = c.pedal.a;
  const row = (m, i) => h('li', { class: 'msg' },
    h('span', { class: 'idx' }, 'Move'),
    select(CC_OPTIONS, m.type, (v) => { m.type = v; changed(); }, { class: 'cc', 'aria-label': 'Controller' }),
    h('label', {}, 'from', number(m.d1, 0, 127, (v) => { m.d1 = v; changed(); })),
    h('label', {}, 'to', number(m.d2, 0, 127, (v) => { m.d2 = v; changed(); })),
    h('label', {}, 'channel', channelSelect(m.ch, (v) => { m.ch = v; changed(); })),
    h('span', { class: 'tools' }, h('button', { class: 'icon del', title: 'Remove', onclick: () => { msgs.splice(i, 1); changed(true); } }, '✕')));
  return [
    h('h3', { class: 'big' }, 'Expression pedal'),
    h('p', { class: 'explain' }, 'A pedal plugged into the jack can move up to 16 controllers at once, each across its own range. Swap “from” and “to” to make one go backwards.'),
    h('ol', { class: 'msgs' }, msgs.map(row), !msgs.length && h('li', { class: 'none' }, 'The pedal sends nothing.')),
    h('button', { disabled: msgs.length >= P.MSG_SLOTS, onclick: () => { msgs.push({ ch: c.channel, type: 11, d1: 0, d2: 127 }); changed(true); } }, `+ Add a controller (${msgs.length} of ${P.MSG_SLOTS})`),
  ];
}

function advancedEditor() {
  const c = S.cfg;
  const tab = (i, label, sum) => h('button', { class: 'sw pick' + (i === S.sw ? ' sel' : ''), 'aria-pressed': String(i === S.sw), onclick: () => { S.sw = i; render(); } },
    h('b', {}, label), h('small', { 'data-sum': i }, sum));
  return [
    h('p', { class: 'explain' }, 'Pick a switch, choose how it reacts, then say what it sends.'),
    h('div', { class: 'pedal five' }, c.switches.map((s, i) => tab(i, SW[i], switchSummary(s))), tab(PEDAL, 'Pedal', c.trs === 0 ? pedalSummary(c.pedal) : 'jack is MIDI out')),
    h('div', { class: 'editor' }, S.sw === PEDAL ? pedalEditor() : switchEditor(S.sw)),
  ];
}

function editorCard() {
  const mode = /** @type {any} */ (MODES.find((m) => m.id === S.cfg.mode));
  if (!mode) return null;
  const body = mode.fixed ? fixedEditor(mode) : { advanced: advancedEditor, simple: simpleEditor, keys: keysEditor, program: () => programEditor(mode) }[mode.editor]();
  return h('section', { class: 'card' }, h('h2', {}, h('span', { class: 'step' }, '2'), mode.editor === 'advanced' ? 'What each switch sends' : mode.name), body);
}

function settingsCard() {
  const c = S.cfg;
  return h('section', { class: 'card' },
    h('h2', {}, 'Footswitch settings'),
    h('div', { class: 'row' },
      field('Jack on the side', select([[0, 'Expression pedal input'], [1, 'MIDI output (TRS cable)']], c.trs, (v) => { c.trs = v; changed(true); })),
      field('Default MIDI channel', channelSelect(c.channel, (v) => { c.channel = v; changed(true); }), 'Used by the preset and simple modes. In Custom MIDI every message has its own.')));
}

function limitsCard() {
  const li = (t) => h('li', {}, t);
  return h('details', { class: 'card', id: 'limits' },
    h('summary', {}, h('h2', {}, 'What can and cannot be changed')),
    h('div', { class: 'cols' },
      h('div', {}, h('h3', {}, 'You can change'), h('ul', {},
        li('What the footswitch is: one of 12 modes.'),
        li('In Custom MIDI: how each switch reacts (5 ways) and up to 16 messages for each moment: controllers, presets, notes.'),
        li('Anything else as custom bytes, up to 127 per moment: pitch bend, start / stop, SysEx. They are sent exactly as written.'),
        li('Up to 16 controllers for an expression pedal, each with its own range.'),
        li('One key per switch in keyboard mode, from 34 keys.'),
        li('The jack: pedal input or MIDI output. The default channel.'))),
      h('div', {}, h('h3', {}, 'Fixed by the footswitch'), h('ul', {},
        li('The LEDs, the display and its brightness, sleep and Bluetooth: there is no setting for them anywhere in its memory.'),
        li('Timing: a hold counts after about a second, auto-repeat runs at about five a second.'),
        li('Message kinds in the list: only controller, preset, note on, note off. Others need custom bytes.'),
        li('Custom bytes replace the list for that moment: they cannot be mixed with it.'),
        li('Keyboard mode has no modifiers (Ctrl, Shift) and no key combinations.'),
        li('Pressing two switches together belongs to the footswitch itself (bank changes in the preset modes).')))));
}

// ---------- setups: ready-made for some gear, and the user's own, kept in this browser ----------
function setupsCard() {
  /** @type {{name:string, at:number, raw:string}[]} */
  let list = [];
  try { list = JSON.parse(localStorage.getItem(SETUPS) || '[]'); } catch { /* ignore */ }
  const store = (l) => { localStorage.setItem(SETUPS, JSON.stringify(l)); render(); };
  const name = /** @type {HTMLInputElement} */ (h('input', { type: 'text', maxlength: 40, placeholder: 'Name, for example “Covers band”', 'aria-label': 'Name of the setup' }));
  const save = () => {
    const n = name.value.trim();
    if (!n) return name.focus();
    store([...list.filter((s) => s.name !== n), { name: n, at: Date.now(), raw: P.hex(P.serializeConfig(S.cfg, S.base)) }]);
    toast(`“${n}” saved in this browser`, 'ok');
  };
  const load = (s) => {
    const mem = Uint8Array.from(P.parseHex(s.raw));
    if (mem.length !== P.SIZE) return toast('This setup is damaged.', 'err');
    S.cfg = P.parseConfig(mem);
    changed(true);
    toast(`“${s.name}” loaded`, 'ok');
  };
  const line = (title, text, ...buttons) => h('li', { class: 'row spread' }, h('div', { class: 'grow' }, h('b', {}, title), h('p', { class: 'explain' }, text)), h('div', { class: 'row tight' }, buttons));
  return h('details', { class: 'card', id: 'setups' },
    h('summary', {}, h('h2', {}, 'Setups'), h('span', { class: 'tag' }, list.length ? `${list.length} saved` : 'save and recall')),
    h('h3', {}, 'Your setups'),
    h('p', { class: 'explain' }, 'Keep several complete settings, one per band or rig, and switch between them. They stay in this browser; use Backup for a file.'),
    h('ul', { class: 'setups' }, list.map((s) => line(s.name, `Saved ${new Date(s.at).toLocaleString()}`,
      h('button', { onclick: () => load(s) }, 'Load'),
      h('button', { class: 'del', onclick: () => { if (confirm(`Delete the setup “${s.name}”?`)) store(list.filter((x) => x !== s)); } }, 'Delete')))),
    h('div', { class: 'row tight' }, name, h('button', { onclick: save }, 'Save the current settings')),
    h('h3', {}, 'Ready-made for your gear'),
    h('ul', { class: 'setups' }, PROFILES.map((p) => line(p.name, p.text,
      h('button', { onclick: () => { if (!confirm(p.warn)) return; p.apply(S.cfg); S.sw = 0; changed(true); toast('Done. Check switches A, B and C above.', 'ok'); } }, 'Use')))));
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
    h('p', { class: 'explain' }, 'The settings exactly as they are stored, for the curious.'),
    h('pre', {}));
}

/**
 * Shown instead of the editor while the footswitch reads blank. Chrome on Windows blanks the working memory
 * of firmware 030 when it first takes MIDI access; the real settings are intact inside and return on restart.
 */
function blankCard() {
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(SNAPSHOT) || 'null'); } catch { /* ignore */ }
  const forceStart = (mem) => { S.trustBlank = true; S.blank = false; S.cfg = P.parseConfig(mem); changed(true); };
  return h('section', { class: 'card alert' },
    h('h2', {}, S.dev ? 'Switch the footswitch off and on' : 'Waiting for the footswitch to come back…'),
    h('p', {}, 'Your settings are safe. When the browser first takes hold of the footswitch, this firmware loses track of them until it restarts, so right now it shows up empty. Nothing can be saved in this state, on purpose: saving now is what would really erase them.'),
    h('ol', { class: 'points' },
      h('li', {}, 'Leave this page open (and the USB cable in, if you use one).'),
      h('li', {}, 'Switch the footswitch off, then on again.'),
      h('li', {}, 'This page reconnects by itself a few seconds later.')),
    h('details', {}, h('summary', {}, 'Still empty after a restart?'),
      h('p', { class: 'explain' }, 'Then the footswitch really holds nothing (for example after something saved to it while it was in this state).'),
      h('p', { class: 'actions' },
        saved && S.dev && h('button', { onclick: () => forceStart(Uint8Array.from(P.parseHex(saved.raw))) }, `Load the settings this browser saw on ${new Date(saved.at).toLocaleString()}`),
        S.dev && h('button', { onclick: () => forceStart(/** @type {Uint8Array} */ (S.base)) }, 'Start from empty'))));
}

function render() {
  const on = !!S.cfg;
  document.body.classList.toggle('connected', on);
  $('status').textContent = on && S.dev ? `${S.dev.io.demo ? 'Demo device' : S.dev.io.ble ? 'Connected over Bluetooth' : 'Connected'} · firmware ${S.dev.version}` : 'Not connected';
  const open = Object.fromEntries([...document.querySelectorAll('#more details')].map((d) => [d.id, /** @type {HTMLDetailsElement} */ (d).open]));
  const scroll = scrollY;
  const waiting = !on && S.blank;
  document.body.classList.toggle('waiting', waiting);
  $('editors').replaceChildren(...(on ? [modeCard(), editorCard()] : waiting ? [blankCard()] : []).filter(Boolean));
  $('more').replaceChildren(...(on ? [settingsCard(), setupsCard(), limitsCard(), rawCard()] : []));
  for (const d of document.querySelectorAll('#more details')) if (open[d.id]) /** @type {HTMLDetailsElement} */ (d).open = true;
  $('logBle').hidden = !S.dev?.io.ble;
  scrollTo(0, scroll);
  refreshBar();
}

// ---------- wiring ----------
$('connect').onclick = () => connect('usb');
$('ble').onclick = () => connect('ble');
$('ble').hidden = !('bluetooth' in navigator);
$('demo').onclick = () => connect('demo');
$('apply').onclick = apply;
$('revert').onclick = () => { S.cfg = P.parseConfig(/** @type {Uint8Array} */ (S.base)); render(); };
$('backup').onclick = backup;
$('restore').onclick = () => $('file').click();
$('file').onchange = (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) restore(f); };
$('clear').onclick = () => { $('log').replaceChildren(); $('logEmpty').hidden = false; };
const auto = /** @type {HTMLInputElement} */ ($('auto'));
auto.checked = localStorage.getItem('auto') !== '0';
auto.onchange = () => { localStorage.setItem('auto', auto.checked ? '1' : '0'); if (auto.checked) apply(); };
addEventListener('beforeunload', (e) => { if (pendingWrites().length) e.preventDefault(); });
if (!navigator.requestMIDIAccess) $('nomidi').hidden = false;
$('midiok').hidden = !navigator.requestMIDIAccess;
render();
if (new URLSearchParams(location.search).has('demo')) connect('demo');
