// @ts-check
// Names and plain-language descriptions for the values stored in the device.
import { TYPE } from './protocol.js';

/**
 * Global modes. `vendor` is the name used by the CubeSuite apps. `editor` names the settings a mode uses,
 * `fixed` lists what A-D do when nothing can be changed.
 */
export const MODES = [
  { id: 9, name: 'Custom MIDI', vendor: 'Advanced custom', editor: 'advanced', text: 'You decide what every switch sends: several messages, on press, release, tap or hold.' },
  { id: 7, name: 'Simple controllers', vendor: 'Custom control', editor: 'simple', text: 'One controller per switch, nothing else to set.' },
  { id: 0, name: 'Presets, 32', vendor: 'Program change A', editor: 'program', text: 'A–D pick a preset (Program Change). Two switches together move through 8 banks of 4, shown as letter + number.' },
  { id: 1, name: 'Presets, 128', vendor: 'Program change B', editor: 'program', text: 'A–D pick a preset (Program Change). Two switches together move through the banks, covering all 128, shown as numbers.' },
  { id: 11, name: 'Controllers, 128', vendor: 'Program change C', editor: 'program', text: 'Like “Presets, 128” but sends Control Change numbers instead of Program Change.' },
  { id: 10, name: 'Keys you choose', vendor: 'Custom keyboard', editor: 'keys', text: 'The footswitch types on the computer or tablet: one key per switch.' },
  { id: 3, name: 'Arrow keys', vendor: 'Keyboard A', fixed: ['↑ Up', '↓ Down', '← Left', '→ Right'], text: 'Types the arrow keys.' },
  { id: 4, name: 'Page keys', vendor: 'Keyboard B', fixed: ['Page Up', 'Page Down', 'Space', 'Enter'], text: 'Types page up / down, space and enter: page turning, slides.' },
  { id: 5, name: 'Media keys', vendor: 'Multimedia keys', fixed: ['Previous track', 'Next track', 'Volume −', 'Volume +'], text: 'Music player control.' },
  { id: 2, name: 'Touch swipes', vendor: 'Touch screen (Android)', fixed: ['Swipe up', 'Swipe down', 'Swipe left', 'Swipe right'], text: 'Swipes on an Android screen: sheet music apps.' },
  { id: 8, name: 'Video', vendor: 'Video Model', fixed: ['Rewind', 'Fast forward', 'Play / pause', 'Loop'], text: 'Video control. The vendor says it needs their Chrome extension (YouTube, Bilibili).' },
  { id: 6, name: 'M-vave gear remote', vendor: 'Manufacturer equipment', editor: 'program', text: 'Remote control for M-vave / Cuvave devices (Tank, Blackbox, Lost Tempo …). See that device’s manual.' },
];
export const MODE_GROUPS = [
  { title: 'MIDI you design', ids: [9, 7] },
  { title: 'Preset switching', ids: [0, 1, 11] },
  { title: 'Computer keyboard', ids: [10, 3, 4, 5, 2, 8] },
  { title: 'Other', ids: [6] },
];

/**
 * How a switch fires in Custom MIDI mode. `slots` are the moments it can send something:
 * key 'a' / 'b' is the bank holding that moment's messages. Timings measured on firmware 030.
 */
export const TRIGGERS = [
  { id: 0, name: 'Tap', text: 'Every press sends the same thing.', slots: [{ key: 'a', when: 'When pressed', short: '' }] },
  { id: 1, name: 'On / off', text: 'One press sends the first set, the next press the second set, and so on. An on/off switch.', slots: [{ key: 'a', when: 'One press', short: 'On' }, { key: 'b', when: 'The next press', short: 'Off' }] },
  { id: 2, name: 'Hold', text: 'Sends one thing when you press, another when you let go. Like a sustain pedal.', slots: [{ key: 'a', when: 'When pressed', short: 'Down' }, { key: 'b', when: 'When released', short: 'Up' }] },
  { id: 4, name: 'Tap or hold', text: 'Two functions on one switch: a quick tap does one thing, keeping it down does another.', slots: [{ key: 'a', when: 'Quick tap', short: 'Tap' }, { key: 'b', when: 'Long hold', short: 'Hold' }] },
  { id: 3, name: 'Auto-repeat', text: 'Sends the first message when pressed. Keep it down and after about a second it sends the next message of the list, about five a second, round and round, until you let go.', slots: [{ key: 'a', when: 'Steps, one at a time', short: 'Repeat' }] },
];

export const MSG_TYPES = [
  { id: TYPE.CC, name: 'Controller (CC)' },
  { id: TYPE.PC, name: 'Preset (Program Change)' },
  { id: TYPE.NOTE_ON, name: 'Note on' },
  { id: TYPE.NOTE_OFF, name: 'Note off' },
];

const cc = (d1, d2, ch) => ({ ch, type: TYPE.CC, d1, d2 });
const raw = { ch: 0, type: TYPE.SYSEX, d1: 0, d2: 0 };
const blank = { trigger: 0, a: [], b: [], sysexA: [], sysexB: [] };
/** Ready-made switch setups. `make(ch)` returns a whole switch; the numbers are meant to be edited. */
export const RECIPES = [
  { name: 'On/off switch for an effect (controller 127, then 0)', make: (ch) => ({ ...blank, trigger: 1, a: [cc(80, 127, ch)], b: [cc(80, 0, ch)] }) },
  { name: 'Hold-down pedal, like sustain (127 while down)', make: (ch) => ({ ...blank, trigger: 2, a: [cc(64, 127, ch)], b: [cc(64, 0, ch)] }) },
  { name: 'Select a preset', make: (ch) => ({ ...blank, trigger: 0, a: [{ ch, type: TYPE.PC, d1: 0, d2: 0 }] }) },
  { name: 'Tap for one preset, hold for another', make: (ch) => ({ ...blank, trigger: 4, a: [{ ch, type: TYPE.PC, d1: 0, d2: 0 }], b: [{ ch, type: TYPE.PC, d1: 1, d2: 0 }] }) },
  { name: 'Play a note while held', make: (ch) => ({ ...blank, trigger: 2, a: [{ ch, type: TYPE.NOTE_ON, d1: 60, d2: 100 }], b: [{ ch, type: TYPE.NOTE_OFF, d1: 60, d2: 0 }] }) },
  { name: 'Start / stop a sequencer, looper or drum machine', make: () => ({ ...blank, trigger: 1, a: [raw], b: [raw], sysexA: [0xfa], sysexB: [0xfc] }) },
  { name: 'Hold to keep nudging a value up (Data Increment)', make: (ch) => ({ ...blank, trigger: 3, a: [cc(96, 127, ch)] }) },
  { name: 'Nothing (switch off)', make: () => ({ ...blank }) },
];

/** An amp driven through a MIDI relay switcher: switches A, B, C pick a channel, D is left alone. */
const ampChannels = (name, text, channels) => ({
  name, text,
  warn: `Use “${name}”?\n\nThis replaces switches A, B and C, selects Custom MIDI and turns the side jack into a MIDI output (no expression pedal). Switch D is kept.`,
  apply(cfg) {
    cfg.mode = 9;
    cfg.trs = 1;
    channels(cfg.channel).forEach((a, i) => { cfg.switches[i] = { ...blank, a }; });
  },
});
const V3M = 'A, B, C select channel 1, 2, 3 directly. The amp has no MIDI: put a MIDI relay switcher between this footswitch’s side jack (TRS MIDI cable) and the amp’s FS22 jack (stereo jack, one relay for CH3, one for CH1-2), and set both Channel Select switches on the amp UP. ';
// On the V3M a closed contact turns the function OFF (Carvin's footswitch has an LED across each switch):
// channel 1 = both closed, channel 2 = CH3 closed and CH1-2 open, channel 3 = CH3 open.
/** Whole-footswitch setups for a given piece of gear. `apply(cfg)` changes the settings in place. */
export const PROFILES = [
  ampChannels('Carvin V3M, 3 channels (relay switcher with controllers)',
    V3M + 'Controller 80 drives the CH3 relay and 81 the CH1-2 relay (127 closed, 0 open): change the numbers to the ones your switcher uses. On this amp a closed contact switches the function off, so channel 1 closes both relays. If you get channel 3 on A, your switcher works the other way round: swap 0 and 127 everywhere.',
    (ch) => [[cc(80, 127, ch), cc(81, 127, ch)], [cc(80, 127, ch), cc(81, 0, ch)], [cc(80, 0, ch)]]),
  ampChannels('Carvin V3M, 3 channels (relay switcher with presets)',
    V3M + 'For switchers that store a relay combination per preset: A, B, C send presets 0, 1, 2 (shown as 1, 2, 3 on most gear). Store on the switcher: preset 1 both relays closed, preset 2 the CH3 relay closed and the CH1-2 relay open, preset 3 the CH3 relay open (on this amp a closed contact switches the function off).',
    (ch) => [0, 1, 2].map((n) => [{ ch, type: TYPE.PC, d1: n, d2: 0 }])),
];

/** Shortcuts offered in the custom bytes editor. `ch` true = the channel is added to the first byte. */
export const RAW_SNIPPETS = [
  { name: 'Start', bytes: [0xfa] },
  { name: 'Stop', bytes: [0xfc] },
  { name: 'Continue', bytes: [0xfb] },
  { name: 'Pitch bend centre', bytes: [0xe0, 0x00, 0x40], ch: true },
  { name: 'Pitch bend max', bytes: [0xe0, 0x7f, 0x7f], ch: true },
  { name: 'Channel pressure 127', bytes: [0xd0, 0x7f], ch: true },
  { name: 'Identity request (SysEx)', bytes: [0xf0, 0x7e, 0x7f, 0x06, 0x01, 0xf7] },
];

const CC = {
  0: 'Bank Select', 1: 'Modulation', 2: 'Breath', 4: 'Foot Controller', 5: 'Portamento Time', 6: 'Data Entry', 7: 'Volume',
  8: 'Balance', 10: 'Pan', 11: 'Expression', 12: 'Effect Control 1', 13: 'Effect Control 2', 32: 'Bank Select LSB',
  64: 'Sustain', 65: 'Portamento', 66: 'Sostenuto', 67: 'Soft Pedal', 68: 'Legato', 69: 'Hold 2', 71: 'Resonance',
  72: 'Release', 73: 'Attack', 74: 'Cutoff', 91: 'Reverb', 93: 'Chorus', 96: 'Data Increment', 97: 'Data Decrement',
  120: 'All Sound Off', 121: 'Reset Controllers', 123: 'All Notes Off',
};
export const ccName = (n) => `CC ${n}${CC[n] ? ' · ' + CC[n] : ''}`;
export const CC_OPTIONS = Array.from({ length: 128 }, (_, n) => [n, ccName(n)]);

/** Functions of a switch in Simple controllers mode (stored value = index). */
export const SIMPLE_SWITCH = [...CC_OPTIONS.map((o) => o[1]), 'Channel Pressure', 'Start', 'Stop', 'Continue', 'Active Sensing', 'System Reset'];
/** Functions of the expression pedal in Simple controllers mode. */
export const SIMPLE_PEDAL = [...CC_OPTIONS.map((o) => o[1]), 'Program Change', 'Channel Pressure'];

/** Keys of the custom keyboard mode (stored value = index). */
export const KEYS = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ', '↑ Up', '↓ Down', '← Left', '→ Right', 'Page Up', 'Page Down', 'Space', 'Enter'];

const NOTES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
export const noteName = (n) => NOTES[n % 12] + (Math.floor(n / 12) - 1);

/** Plain description of one MIDI message. */
export function describeMidi(d) {
  const ch = `ch ${(d[0] & 15) + 1}`;
  switch (d[0] & 0xf0) {
    case 0x80: return `Note ${noteName(d[1])} off, ${ch}`;
    case 0x90: return `Note ${noteName(d[1])} on, velocity ${d[2]}, ${ch}`;
    case 0xa0: return `Key pressure ${noteName(d[1])} = ${d[2]}, ${ch}`;
    case 0xb0: return `${ccName(d[1])} = ${d[2]}, ${ch}`;
    case 0xc0: return `Preset ${d[1]} (Program Change), ${ch}`;
    case 0xd0: return `Channel pressure ${d[1]}, ${ch}`;
    case 0xe0: return `Pitch bend ${((d[2] << 7) | d[1]) - 8192}, ${ch}`;
    default:
      if (d[0] === 0xf0) return `SysEx, ${d.length} bytes`;
      return { 0xf8: 'Clock', 0xfa: 'Start', 0xfb: 'Continue', 0xfc: 'Stop', 0xfe: 'Active Sensing', 0xff: 'System Reset' }[d[0]] || 'System message';
  }
}

/** Split custom bytes into the messages they contain and describe each. Flags what is not valid MIDI. */
export function describeBytes(bytes) {
  const out = [];
  for (let i = 0; i < bytes.length;) {
    const s = bytes[i];
    let len = 1;
    if (s < 0x80) { out.push(`⚠ ${s.toString(16).toUpperCase().padStart(2, '0')} is not the start of a message`); i++; continue; }
    if (s === 0xf0) { const end = bytes.indexOf(0xf7, i); len = end < 0 ? bytes.length - i : end - i + 1; if (end < 0) { out.push('⚠ SysEx without its closing F7'); break; } }
    else if (s < 0xf0) len = (s & 0xe0) === 0xc0 ? 2 : 3;
    else if (s === 0xf2) len = 3;
    else if (s === 0xf1 || s === 0xf3) len = 2;
    const msg = bytes.slice(i, i + len);
    out.push(msg.length < len || msg.slice(1).some((b) => b > 0x7f && s !== 0xf0) ? '⚠ incomplete message' : describeMidi(msg));
    i += len;
  }
  return out;
}
