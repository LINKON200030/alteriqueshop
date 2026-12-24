// Reads raw printer bytes the way the Bixolon SRP-275III would, and checks them.
//
//  - Every command must be one the SRP-275III command manual (Rev 1.01, p.4)
//    lists, with arguments in the ranges the manual gives. Anything else
//    (GS !, barcodes GS k, QR GS ( k, ...) is reported as an error.
//  - No printed line may be wider than 40 characters (font B on 76mm paper);
//    a double-width character counts as two.
//
// parse(bytes) -> { slips: [{ lines: [{ text, cols, bold, tall, wide }] }], commands, errors }

export const COLS = 40;

// Code page 437, upper half (what the printer prints for bytes 0x80-0xFF).
const CP437_HIGH = "ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜ¢£¥₧ƒáíóúñÑªº¿⌐¬½¼¡«»░▒▓│┤╡╢╖╕╣║╗╝╜╛┐└┴┬├─┼╞╟╚╔╩╦╠═╬╧╨╤╥╙╘╒╓╫╪┘┌█▄▌▐▀αßΓπΣσµτΦΘΩδ∞φε∩≡±≥≤⌠⌡÷≈°∙·√ⁿ²■\u00a0";
const CP437_BACK = Object.fromEntries([...CP437_HIGH].map((ch, i) => [0x80 + i, ch]));

const inRange = (n, ...ranges) => ranges.some((r) => (Array.isArray(r) ? n >= r[0] && n <= r[1] : n === r));
const CODE_PAGES = [[0, 5], [16, 19], [21, 31], [33, 41], 255];

// Commands from the manual: [prefix bytes, name, argument count or fn(bytes, i) -> length, validate(args)]
const ESC_CMDS = {
  0x40: ["ESC @", 0],
  0x74: ["ESC t", 1, ([n]) => inRange(n, ...CODE_PAGES)],
  0x21: ["ESC !", 1, ([n]) => (n & 0x46) === 0], // bits 1, 2 and 6 are reserved
  0x61: ["ESC a", 1, ([n]) => inRange(n, [0, 2], [48, 50])],
  0x64: ["ESC d", 1],
  0x45: ["ESC E", 1],
  0x47: ["ESC G", 1],
  0x2d: ["ESC -", 1, ([n]) => inRange(n, [0, 2], [48, 50])],
  0x4d: ["ESC M", 1, ([n]) => inRange(n, 0, 1, 48, 49)],
  0x4a: ["ESC J", 1],
  0x32: ["ESC 2", 0],
  0x33: ["ESC 3", 1],
  0x20: ["ESC SP", 1],
  0x70: ["ESC p", 3, ([m]) => inRange(m, 0, 1, 48, 49)],
  0x69: ["ESC i", 0],
  0x6d: ["ESC m", 0],
  0x55: ["ESC U", 1],
  0x7b: ["ESC {", 1],
  0x52: ["ESC R", 1],
  0x3d: ["ESC =", 1],
};

function decodeChar(b) {
  if (b >= 0x20 && b < 0x7f) return String.fromCharCode(b);
  return CP437_BACK[b] ?? "\u00bf";
}

// Splits a byte stream into commands and text. Stops (returns `rest`) if a
// command is cut off at the end of the buffer, so it can be used on a stream.
export function tokenize(buf, { partial = false } = {}) {
  const tokens = [];
  const errors = [];
  let i = 0;
  const need = (n) => i + n <= buf.length;
  while (i < buf.length) {
    const b = buf[i];
    const start = i;
    const cut = () => ({ tokens, errors, rest: buf.subarray(start) });
    if (b === 0x1b) {
      if (!need(2)) { if (partial) return cut(); errors.push(`ESC at end of data`); break; }
      const def = ESC_CMDS[buf[i + 1]];
      if (!def) { errors.push(`Command not in the SRP-275III manual: ESC 0x${buf[i + 1].toString(16)}`); i += 2; continue; }
      const [name, argc, check] = def;
      if (!need(2 + argc)) { if (partial) return cut(); errors.push(`${name} cut short`); break; }
      const args = [...buf.subarray(i + 2, i + 2 + argc)];
      if (check && !check(args)) errors.push(`${name} with an argument outside the manual's range: ${args.join(",")}`);
      tokens.push({ cmd: name, args });
      i += 2 + argc;
    } else if (b === 0x1d) {
      if (!need(2)) { if (partial) return cut(); errors.push(`GS at end of data`); break; }
      const c = buf[i + 1];
      if (c === 0x56) {
        if (!need(3)) { if (partial) return cut(); break; }
        const m = buf[i + 2];
        if (inRange(m, 0, 1, 48, 49)) { tokens.push({ cmd: "GS V", args: [m] }); i += 3; }
        else if (inRange(m, 65, 66)) {
          if (!need(4)) { if (partial) return cut(); break; }
          tokens.push({ cmd: "GS V", args: [m, buf[i + 3]] }); i += 4;
        } else { errors.push(`GS V with a mode not in the manual: ${m}`); i += 3; }
      } else if (c === 0x72) {
        if (!need(3)) { if (partial) return cut(); break; }
        if (!inRange(buf[i + 2], 1, 2, 49, 50)) errors.push(`GS r with n=${buf[i + 2]}`);
        tokens.push({ cmd: "GS r", args: [buf[i + 2]] }); i += 3;
      } else if (c === 0x61 || c === 0x49) {
        if (!need(3)) { if (partial) return cut(); break; }
        tokens.push({ cmd: c === 0x61 ? "GS a" : "GS I", args: [buf[i + 2]] }); i += 3;
      } else {
        // GS ! (size), GS k (barcode), GS ( k (QR), GS B, ... are not on this printer.
        errors.push(`Command not in the SRP-275III manual: GS 0x${c.toString(16)} ('${String.fromCharCode(c)}')`);
        i += 2;
      }
    } else if (b === 0x10) {
      if (!need(3)) { if (partial) return cut(); errors.push(`DLE at end of data`); break; }
      if (buf[i + 1] === 0x04 && inRange(buf[i + 2], [1, 4])) { tokens.push({ cmd: "DLE EOT", args: [buf[i + 2]], realtime: true }); i += 3; }
      else { errors.push(`DLE command not supported here: 0x${buf[i + 1].toString(16)}`); i += 2; }
    } else if (b === 0x0a) { tokens.push({ cmd: "LF" }); i++; }
    else if (b === 0x0d) { tokens.push({ cmd: "CR" }); i++; }
    else if (b === 0x09) { tokens.push({ cmd: "HT" }); i++; }
    else if (b < 0x20) { errors.push(`Unknown control byte 0x${b.toString(16)}`); i++; }
    else { tokens.push({ text: b }); i++; }
  }
  return { tokens, errors, rest: Buffer.alloc(0) };
}

// A model of the printer's print mode, fed one token at a time.
export class PrintModel {
  constructor() { this.reset(); this.slips = []; this.current = []; this.errors = []; this.commands = new Set(); }
  reset() { this.mode = { fontB: false, bold: false, tall: false, wide: false, underline: false }; this.lineText = ""; this.lineCols = 0; this.lineMode = null; }
  feed(t) {
    if (t.text !== undefined) {
      if (!this.lineMode) this.lineMode = { ...this.mode };
      this.lineText += decodeChar(t.text);
      this.lineCols += this.mode.wide ? 2 : 1;
      return;
    }
    this.commands.add(t.cmd);
    switch (t.cmd) {
      case "ESC @": this.reset(); break;
      case "ESC !": {
        const n = t.args[0];
        this.mode = { fontB: Boolean(n & 1), bold: Boolean(n & 8), tall: Boolean(n & 16), wide: Boolean(n & 32), underline: Boolean(n & 128) };
        break;
      }
      case "ESC E": this.mode.bold = Boolean(t.args[0] & 1); break;
      case "ESC M": this.mode.fontB = t.args[0] === 1 || t.args[0] === 49; break;
      case "LF": this.endLine(); break;
      case "GS V": this.endLine(true); this.slips.push({ lines: this.current }); this.current = []; break;
      default: break;
    }
  }
  endLine(onlyIfText = false) {
    if (onlyIfText && !this.lineText) return;
    const line = { text: this.lineText, cols: this.lineCols, ...(this.lineMode || this.mode) };
    if (line.cols > COLS) this.errors.push(`Line wider than ${COLS} (${line.cols}): "${line.text}"`);
    if (line.text && !line.fontB) this.errors.push(`Printed in font A, not font B (7x9): "${line.text}"`);
    this.current.push(line);
    this.lineText = ""; this.lineCols = 0; this.lineMode = null;
  }
}

export function parse(bytes) {
  const buf = Buffer.from(bytes);
  const { tokens, errors } = tokenize(buf);
  const model = new PrintModel();
  // Every job must begin by choosing font B: ESC @, ESC t 0, ESC ! with bit 0 set.
  const jobStarts = [];
  tokens.forEach((t, i) => { if (t.cmd === "ESC @") jobStarts.push(i); });
  for (const s of jobStarts) {
    const next = tokens.slice(s + 1, s + 3);
    if (!(next[0]?.cmd === "ESC t" && next[1]?.cmd === "ESC !" && next[1].args[0] & 1)) errors.push("A job does not select code page 437 and font B straight after ESC @");
  }
  for (const t of tokens) model.feed(t);
  if (model.current.length) model.slips.push({ lines: model.current, uncut: true });
  return { slips: model.slips, commands: [...model.commands], errors: [...errors, ...model.errors] };
}

export const slipText = (slip) => slip.lines.map((l) => l.text).join("\n");
