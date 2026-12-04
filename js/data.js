// @ts-check
// Names and descriptions for the values stored in the device.

/** Global modes, in the order the footswitch cycles through them. `editor` names the settings a mode uses. */
export const MODES = [
  { id: 0, name: 'Program change A', text: 'A–D send Program Change. Two switches together step through 8 groups of 4 (32 programs), shown as letter + number.' },
  { id: 1, name: 'Program change B', text: 'A–D send Program Change. Two switches together step through the groups, covering all 128 programs, shown as numbers.' },
  { id: 11, name: 'Program change C', text: 'A–D send Control Change. Two switches together step through the groups, covering all 128 controller numbers.' },
  { id: 2, name: 'Touch screen (Android)', fixed: ['Swipe up', 'Swipe down', 'Swipe left', 'Swipe right'], text: 'Acts as a touch screen: page turning on Android.' },
  { id: 3, name: 'Keyboard A', fixed: ['↑ Up', '↓ Down', '← Left', '→ Right'], text: 'Acts as a keyboard: arrow keys.' },
  { id: 4, name: 'Keyboard B', fixed: ['Page Up', 'Page Down', 'Space', 'Enter'], text: 'Acts as a keyboard: paging keys.' },
  { id: 5, name: 'Multimedia keys', fixed: ['Previous track', 'Next track', 'Volume −', 'Volume +'], text: 'Acts as media keys.' },
  { id: 6, name: 'Manufacturer equipment', text: 'Controls M-vave / Cuvave gear (Tank, Blackbox, Lost Tempo …). See that device’s manual.' },
  { id: 7, name: 'Custom control', editor: 'simple', text: 'One controller or transport command per switch, optionally latching.' },
  { id: 8, name: 'Video', fixed: ['Rewind', 'Fast forward', 'Play / pause', 'Loop'], text: 'Video control. The vendor says it needs their Chrome extension (YouTube, Bilibili).' },
  { id: 9, name: 'Advanced custom', editor: 'advanced', text: 'Up to 16 MIDI messages per switch, in two banks, with five ways to trigger them.' },
  { id: 10, name: 'Custom keyboard', editor: 'keys', text: 'Acts as a keyboard: one key of your choice per switch.' },
];

/** How a switch fires its banks in Advanced custom mode. `b` is null when bank B is unused. */
export const TRIGGERS = [
  { id: 0, name: 'Each press', a: 'On every press', b: null, text: 'Sends the same messages every time the switch is pressed.' },
  { id: 1, name: 'Alternate (toggle)', a: '1st, 3rd, 5th … press', b: '2nd, 4th, 6th … press', text: 'Presses alternate between bank A and bank B: an on/off switch.' },
  { id: 2, name: 'Press / release (momentary)', a: 'On press', b: 'On release', text: 'Bank A when the switch goes down, bank B when it comes back up.' },
  { id: 3, name: 'Repeat while held', a: 'On press, then repeated while held', b: null, text: 'Keeps sending the messages at regular intervals while the switch is held. A quick press sends the first message once.' },
  { id: 4, name: 'Short / long press', a: 'Short press', b: 'Long press', text: 'A quick press sends bank A, holding the switch sends bank B.' },
];

export const MSG_TYPES = [
  { id: 0, name: 'Program Change', d1: 'Program', d2: null },
  { id: 1, name: 'Control Change', d1: 'Controller', d2: 'Value' },
  { id: 2, name: 'Note On', d1: 'Note', d2: 'Velocity' },
  { id: 3, name: 'Note Off', d1: 'Note', d2: 'Velocity' },
];

const CC = {
  0: 'Bank Select', 1: 'Modulation', 2: 'Breath', 4: 'Foot Controller', 5: 'Portamento Time', 6: 'Data Entry', 7: 'Volume',
  8: 'Balance', 10: 'Pan', 11: 'Expression', 12: 'Effect Control 1', 13: 'Effect Control 2', 32: 'Bank Select LSB',
  64: 'Sustain', 65: 'Portamento', 66: 'Sostenuto', 67: 'Soft Pedal', 68: 'Legato', 69: 'Hold 2', 71: 'Resonance',
  72: 'Release', 73: 'Attack', 74: 'Cutoff', 91: 'Reverb', 93: 'Chorus', 96: 'Data Increment', 97: 'Data Decrement',
  120: 'All Sound Off', 121: 'Reset Controllers', 123: 'All Notes Off',
};
export const ccName = (n) => `CC ${n}${CC[n] ? ' · ' + CC[n] : ''}`;
const ccList = Array.from({ length: 128 }, (_, n) => ccName(n));

/** Functions of a switch in Custom control mode (stored value = index). */
export const SIMPLE_SWITCH = [...ccList, 'Channel Pressure', 'Start', 'Stop', 'Continue', 'Active Sensing', 'System Reset'];
/** Functions of the expression pedal in Custom control mode. */
export const SIMPLE_PEDAL = [...ccList, 'Program Change', 'Channel Pressure'];

/** Keys of Custom keyboard mode (stored value = index). */
export const KEYS = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ', '↑ Up', '↓ Down', '← Left', '→ Right', 'Page Up', 'Page Down', 'Space', 'Enter'];

const NOTES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
export const noteName = (n) => NOTES[n % 12] + (Math.floor(n / 12) - 1);

/** Human description of an incoming MIDI message, for the monitor. */
export function describeMidi(d) {
  const ch = `ch ${(d[0] & 15) + 1}`;
  switch (d[0] & 0xf0) {
    case 0x80: return `Note Off  ${noteName(d[1])} (${d[1]})  vel ${d[2]}  ${ch}`;
    case 0x90: return `Note On   ${noteName(d[1])} (${d[1]})  vel ${d[2]}  ${ch}`;
    case 0xb0: return `${ccName(d[1])}  = ${d[2]}  ${ch}`;
    case 0xc0: return `Program Change ${d[1]}  ${ch}`;
    case 0xd0: return `Channel Pressure ${d[1]}  ${ch}`;
    case 0xe0: return `Pitch Bend ${((d[2] << 7) | d[1]) - 8192}  ${ch}`;
    case 0xf0: return { 0xfa: 'Start', 0xfb: 'Continue', 0xfc: 'Stop', 0xff: 'System Reset' }[d[0]] || 'System message';
    default: return 'MIDI message';
  }
}
