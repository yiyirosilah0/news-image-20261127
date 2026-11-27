// The World in One Day - 27 November 2026
// A program that draws a one-page newspaper front page summing up the
// world news of Friday, 27 November 2026, and writes it to
// /output/entry.png. The image is drawn entirely in code: a hand-built
// framebuffer, a 5x7 bitmap font, small geometric icons and a tiny PNG
// encoder, using only the Node standard library. No network, no clock,
// no randomness: every run writes the same bytes.
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const W = 1024;
const H = 1024;

// ---- palette: ink on newsprint ----
const PAPER = [250, 246, 236];
const INK = [24, 24, 24];
const RED = [178, 34, 28];
const NAVY = [28, 52, 96];
const GOLD = [186, 140, 40];
const GREY = [110, 110, 108];
const LIGHT = [232, 226, 212];
const TEAL = [18, 110, 104];

// ---- framebuffer ----
const fb = new Uint8Array(W * H * 3);
for (let i = 0; i < W * H; i++) {
  fb[i * 3] = PAPER[0];
  fb[i * 3 + 1] = PAPER[1];
  fb[i * 3 + 2] = PAPER[2];
}

function px(x, y, c) {
  x = Math.round(x);
  y = Math.round(y);
  if (x < 0 || y < 0 || x >= W || y >= H) return;
  const o = (y * W + x) * 3;
  fb[o] = c[0];
  fb[o + 1] = c[1];
  fb[o + 2] = c[2];
}

function fillRect(x, y, w, h, c) {
  const x0 = Math.max(0, x);
  const y0 = Math.max(0, y);
  const x1 = Math.min(W, x + w);
  const y1 = Math.min(H, y + h);
  for (let yy = y0; yy < y1; yy++) {
    for (let xx = x0; xx < x1; xx++) px(xx, yy, c);
  }
}

function frame(x, y, w, h, c, t) {
  fillRect(x, y, w, t, c);
  fillRect(x, y + h - t, w, t, c);
  fillRect(x, y, t, h, c);
  fillRect(x + w - t, y, t, h, c);
}

function hline(x, y, w, c, t) {
  fillRect(x, y, w, t, c);
}

function vline(x, y, h, c, t) {
  fillRect(x, y, t, h, c);
}

// Filled circle by scanline.
function disc(cx, cy, r, c) {
  for (let dy = -r; dy <= r; dy++) {
    const dx = Math.floor(Math.sqrt(r * r - dy * dy));
    for (let xx = cx - dx; xx <= cx + dx; xx++) px(xx, cy + dy, c);
  }
}

// Ring (circle outline) by scanline.
function ring(cx, cy, r, t, c) {
  for (let dy = -r; dy <= r; dy++) {
    const dx = Math.floor(Math.sqrt(r * r - dy * dy));
    const inner = Math.floor(Math.sqrt(Math.max(0, (r - t) * (r - t) - dy * dy)));
    for (let xx = cx - dx; xx <= cx - inner; xx++) px(xx, cy + dy, c);
    for (let xx = cx + inner; xx <= cx + dx; xx++) px(xx, cy + dy, c);
  }
}

// Filled triangle.
function tri(x0, y0, x1, y1, x2, y2, c) {
  const minY = Math.max(0, Math.min(y0, y1, y2));
  const maxY = Math.min(H - 1, Math.max(y0, y1, y2));
  for (let y = minY; y <= maxY; y++) {
    const xs = [];
    const edges = [[x0, y0, x1, y1], [x1, y1, x2, y2], [x2, y2, x0, y0]];
    for (const [ax, ay, bx, by] of edges) {
      if ((ay <= y && by > y) || (by <= y && ay > y)) {
        xs.push(ax + ((y - ay) * (bx - ax)) / (by - ay));
      }
    }
    if (xs.length < 2) continue;
    const lo = Math.max(0, Math.floor(Math.min(...xs)));
    const hi = Math.min(W - 1, Math.ceil(Math.max(...xs)));
    for (let x = lo; x <= hi; x++) px(x, y, c);
  }
}

// ---- PNG encoder (CRC32 + zlib, stdlib only) ----
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crc]);
}

function encodePNG() {
  const raw = Buffer.alloc(H * (1 + W * 3));
  for (let y = 0; y < H; y++) {
    raw[y * (1 + W * 3)] = 0;
    raw.set(fb.subarray(y * W * 3, (y + 1) * W * 3), y * (1 + W * 3) + 1);
  }
  const idat = zlib.deflateSync(raw, { level: 9 });
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(W, 0);
  ihdr.writeUInt32BE(H, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // truecolour
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  return Buffer.concat([sig, chunk('IHDR', ihdr), chunk('IDAT', idat), chunk('IEND', Buffer.alloc(0))]);
}

// ---- 5x7 bitmap font (uppercase, digits, punctuation) ----
// Each glyph is 7 rows of 5 cells; '#' is ink, '.' is blank.
const FONT = {
  A: ['.###.', '#...#', '#...#', '#####', '#...#', '#...#', '#...#'],
  B: ['####.', '#...#', '#...#', '####.', '#...#', '#...#', '####.'],
  C: ['.####', '#....', '#....', '#....', '#....', '#....', '.####'],
  D: ['####.', '#...#', '#...#', '#...#', '#...#', '#...#', '####.'],
  E: ['#####', '#....', '#....', '####.', '#....', '#....', '#####'],
  F: ['#####', '#....', '#....', '####.', '#....', '#....', '#....'],
  G: ['.####', '#....', '#....', '#.###', '#...#', '#...#', '.###.'],
  H: ['#...#', '#...#', '#...#', '#####', '#...#', '#...#', '#...#'],
  I: ['#####', '..#..', '..#..', '..#..', '..#..', '..#..', '#####'],
  J: ['..###', '...#.', '...#.', '...#.', '...#.', '#..#.', '.##..'],
  K: ['#...#', '#..#.', '#.#..', '##...', '#.#..', '#..#.', '#...#'],
  L: ['#....', '#....', '#....', '#....', '#....', '#....', '#####'],
  M: ['#...#', '##.##', '#.#.#', '#.#.#', '#...#', '#...#', '#...#'],
  N: ['#...#', '##..#', '#.#.#', '#..##', '#...#', '#...#', '#...#'],
  O: ['.###.', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.'],
  P: ['####.', '#...#', '#...#', '####.', '#....', '#....', '#....'],
  Q: ['.###.', '#...#', '#...#', '#...#', '#.#.#', '#..#.', '.##.#'],
  R: ['####.', '#...#', '#...#', '####.', '#.#..', '#..#.', '#...#'],
  S: ['.####', '#....', '#....', '.###.', '....#', '....#', '####.'],
  T: ['#####', '..#..', '..#..', '..#..', '..#..', '..#..', '..#..'],
  U: ['#...#', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.'],
  V: ['#...#', '#...#', '#...#', '#...#', '#...#', '.#.#.', '..#..'],
  W: ['#...#', '#...#', '#...#', '#.#.#', '#.#.#', '##.##', '#...#'],
  X: ['#...#', '#...#', '.#.#.', '..#..', '.#.#.', '#...#', '#...#'],
  Y: ['#...#', '#...#', '.#.#.', '..#..', '..#..', '..#..', '..#..'],
  Z: ['#####', '....#', '...#.', '..#..', '.#...', '#....', '#####'],
  '0': ['.###.', '#..##', '#.#.#', '##..#', '#...#', '#...#', '.###.'],
  '1': ['..#..', '.##..', '..#..', '..#..', '..#..', '..#..', '.###.'],
  '2': ['.###.', '#...#', '....#', '...#.', '..#..', '.#...', '#####'],
  '3': ['####.', '....#', '....#', '.###.', '....#', '....#', '####.'],
  '4': ['...#.', '..##.', '.#.#.', '#..#.', '#####', '...#.', '...#.'],
  '5': ['#####', '#....', '####.', '....#', '....#', '#...#', '.###.'],
  '6': ['.###.', '#....', '#....', '####.', '#...#', '#...#', '.###.'],
  '7': ['#####', '....#', '...#.', '..#..', '..#..', '..#..', '..#..'],
  '8': ['.###.', '#...#', '#...#', '.###.', '#...#', '#...#', '.###.'],
  '9': ['.###.', '#...#', '#...#', '.####', '....#', '....#', '.###.'],
  '.': ['.....', '.....', '.....', '.....', '.....', '.##..', '.##..'],
  ',': ['.....', '.....', '.....', '.....', '.##..', '.##..', '.#...'],
  ':': ['.....', '.##..', '.##..', '.....', '.##..', '.##..', '.....'],
  ';': ['.....', '.##..', '.##..', '.....', '.##..', '.##..', '.#...'],
  '-': ['.....', '.....', '.....', '#####', '.....', '.....', '.....'],
  '!': ['..#..', '..#..', '..#..', '..#..', '..#..', '.....', '..#..'],
  '?': ['.###.', '#...#', '....#', '...#.', '..#..', '.....', '..#..'],
  '%': ['##..#', '##.#.', '..#..', '.#...', '#..##', '#..##', '.....'],
  '(': ['...#.', '..#..', '.#...', '.#...', '.#...', '..#..', '...#.'],
  ')': ['.#...', '..#..', '...#.', '...#.', '...#.', '..#..', '.#...'],
  '/': ['....#', '....#', '...#.', '..#..', '.#...', '#....', '#....'],
  '&': ['.##..', '#..#.', '#..#.', '.#...', '#.#.#', '#..#.', '.##.#'],
  "'": ['..#..', '..#..', '.#...', '.....', '.....', '.....', '.....'],
  '*': ['.....', '.#.#.', '.###.', '#####', '.###.', '.#.#.', '.....'],
  '+': ['.....', '..#..', '..#..', '#####', '..#..', '..#..', '.....'],
  '=': ['.....', '.....', '#####', '.....', '#####', '.....', '.....'],
  ' ': ['.....', '.....', '.....', '.....', '.....', '.....', '.....'],
};

// Width of one character cell (5px glyph + 1px gap) at a given scale.
function charW(s) {
  return 6 * s;
}

function textW(str, s) {
  return str.length * charW(s) - s;
}

function drawChar(ch, x, y, s, c) {
  const g = FONT[ch] || FONT[' '];
  for (let r = 0; r < 7; r++) {
    const row = g[r];
    for (let col = 0; col < 5; col++) {
      if (row[col] === '#') fillRect(x + col * s, y + r * s, s, s, c);
    }
  }
}

function drawText(str, x, y, s, c) {
  str = str.toUpperCase();
  let cx = x;
  for (const ch of str) {
    drawChar(ch, cx, y, s, c);
    cx += charW(s);
  }
  return cx;
}

function drawTextCentered(str, cx, y, s, c) {
  drawText(str, cx - Math.floor(textW(str, s) / 2), y, s, c);
}

// Word-wrap a string into lines of at most maxChars characters.
function wrap(str, maxChars) {
  const words = str.split(' ');
  const lines = [];
  let cur = '';
  for (const w of words) {
    if (!cur) {
      cur = w;
    } else if (cur.length + 1 + w.length <= maxChars) {
      cur += ' ' + w;
    } else {
      lines.push(cur);
      cur = w;
    }
  }
  if (cur) lines.push(cur);
  return lines;
}

// Draw wrapped text; returns the y just below the last line.
function drawPara(str, x, y, maxChars, s, c, lh) {
  const lines = wrap(str, maxChars);
  for (const ln of lines) drawText(ln, x, y, s, c), (y += lh);
  return y;
}

// ---- small geometric icons (drawn inside a square box) ----

// Quadcopter drone: body, four rotor discs, landing legs.
function iconDrone(x, y, s, c) {
  const u = s / 16;
  fillRect(x + 6 * u, y + 7 * u, 4 * u, 3 * u, c);
  fillRect(x + 7 * u, y + 5 * u, 2 * u, 2 * u, c);
  disc(x + 2 * u, y + 3 * u, 2 * u, c);
  disc(x + 14 * u, y + 3 * u, 2 * u, c);
  disc(x + 2 * u, y + 13 * u, 2 * u, c);
  disc(x + 14 * u, y + 13 * u, 2 * u, c);
  fillRect(x + 2 * u, y + 3 * u, 12 * u, 1 * u, c);
  fillRect(x + 2 * u, y + 12 * u, 12 * u, 1 * u, c);
  fillRect(x + 6 * u, y + 10 * u, 1 * u, 3 * u, c);
  fillRect(x + 9 * u, y + 10 * u, 1 * u, 3 * u, c);
}

// Flame: layered triangles rising from a base.
function iconFlame(x, y, s, c) {
  const u = s / 16;
  tri(x + 8 * u, y + 1 * u, x + 3 * u, y + 10 * u, x + 13 * u, y + 10 * u, c);
  tri(x + 8 * u, y + 5 * u, x + 5 * u, y + 13 * u, x + 11 * u, y + 13 * u, c);
  fillRect(x + 3 * u, y + 13 * u, 10 * u, 2 * u, c);
}

// Bar chart: three rising bars.
function iconBars(x, y, s, c) {
  const u = s / 16;
  fillRect(x + 2 * u, y + 10 * u, 3 * u, 4 * u, c);
  fillRect(x + 7 * u, y + 7 * u, 3 * u, 7 * u, c);
  fillRect(x + 12 * u, y + 4 * u, 3 * u, 10 * u, c);
  fillRect(x + 1 * u, y + 14 * u, 14 * u, 1 * u, c);
}

// EU circle of stars: twelve dots on a ring.
function iconStars(x, y, s, c) {
  const cx = x + s / 2;
  const cy = y + s / 2;
  const r = s * 0.36;
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2 - Math.PI / 2;
    disc(Math.round(cx + r * Math.cos(a)), Math.round(cy + r * Math.sin(a)), Math.max(2, Math.round(s / 32)), c);
  }
  disc(cx, cy, Math.max(2, Math.round(s / 24)), c);
}

// Flag on a pole.
function iconFlag(x, y, s, c) {
  const u = s / 16;
  fillRect(x + 3 * u, y + 1 * u, 1 * u, 14 * u, c);
  tri(x + 4 * u, y + 2 * u, x + 13 * u, y + 5 * u, x + 4 * u, y + 8 * u, c);
  fillRect(x + 2 * u, y + 15 * u, 3 * u, 1 * u, c);
}

// Virus: spiked circle.
function iconVirus(x, y, s, c) {
  const cx = x + s / 2;
  const cy = y + s / 2;
  const r = s * 0.26;
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const x1 = Math.round(cx + r * Math.cos(a));
    const y1 = Math.round(cy + r * Math.sin(a));
    const x2 = Math.round(cx + (r + s * 0.16) * Math.cos(a));
    const y2 = Math.round(cy + (r + s * 0.16) * Math.sin(a));
    const dx = x2 - x1;
    const dy = y2 - y1;
    const steps = Math.max(Math.abs(dx), Math.abs(dy));
    for (let k = 0; k <= steps; k++) px(Math.round(x1 + (dx * k) / steps), Math.round(y1 + (dy * k) / steps), c);
    disc(x2, y2, Math.max(1, Math.round(s / 48)), c);
  }
  disc(cx, cy, r, c);
}

// Ballot box with a tick.
function iconBallot(x, y, s, c) {
  const u = s / 16;
  fillRect(x + 2 * u, y + 8 * u, 12 * u, 6 * u, c);
  fillRect(x + 5 * u, y + 6 * u, 6 * u, 2 * u, c);
  // tick, in paper colour, cut out of the box
  const t = PAPER;
  fillRect(x + 4 * u, y + 10 * u, 1 * u, 3 * u, t);
  fillRect(x + 5 * u, y + 11 * u, 2 * u, 1 * u, t);
  fillRect(x + 7 * u, y + 9 * u, 1 * u, 3 * u, t);
  fillRect(x + 8 * u, y + 8 * u, 1 * u, 2 * u, t);
  fillRect(x + 9 * u, y + 7 * u, 1 * u, 2 * u, t);
  fillRect(x + 10 * u, y + 6 * u, 1 * u, 2 * u, t);
}

// Starburst: rays from a centre point.
function burst(cx, cy, r1, r2, n, c) {
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const x2 = Math.round(cx + r2 * Math.cos(a));
    const y2 = Math.round(cy + r2 * Math.sin(a));
    const dx = x2 - cx;
    const dy = y2 - cy;
    const steps = Math.max(Math.abs(dx), Math.abs(dy));
    for (let k = 0; k <= steps; k++) {
      const px2 = Math.round(cx + (dx * k) / steps);
      const py2 = Math.round(cy + (dy * k) / steps);
      fillRect(px2 - 1, py2 - 1, 3, 3, c);
    }
  }
  disc(cx, cy, r1, c);
}

// ---- the seven stories of Friday 27 November 2026 ----
const LEAD = {
  kicker: 'GULF IN FLAMES',
  headline: 'DRONES KILL TWO ITALIANS IN KUWAIT',
  body: "Kuwait and Italy blame Iran for the drone strike on a Rheinmetall air-defence station. Tehran denies any role and calls it a false flag.",
  stat: '2 KILLED - 2 WOUNDED - SKYGUARD STATION HIT',
};

const GRID = [
  {
    kicker: 'SAUDI ARABIA',
    headline: 'JAZAN REFINERY HIT',
    body: "A projectile struck Aramco's Jazan refinery, killing a Nepali worker and halting some operations. The coalition blames the Houthis.",
    icon: iconFlame,
    tint: RED,
  },
  {
    kicker: 'TRADE',
    headline: 'TARIFF FIGHT GROWS',
    body: 'US partners reject the new tariff justification and China warns it could retaliate if the duties go ahead.',
    icon: iconBars,
    tint: NAVY,
  },
  {
    kicker: 'EUROPE',
    headline: 'EU SUMMIT, NO DEAL',
    body: 'Leaders leave Brussels with no budget deal and no 45bn Ukraine loan. De Cos is picked as the next ECB chief.',
    icon: iconStars,
    tint: NAVY,
  },
  {
    kicker: 'DIPLOMACY',
    headline: 'TRUMP TO PUTIN: STOP',
    body: 'Trump urges Putin to end aggression in Europe as Zelenskyy warns Russia is readying a new mass strike.',
    icon: iconFlag,
    tint: TEAL,
  },
  {
    kicker: 'HEALTH',
    headline: 'EBOLA PASSES 12,000',
    body: "Congo's outbreak reaches 12,021 cases and 5,904 deaths as fighting disrupts the aid effort.",
    icon: iconVirus,
    tint: RED,
  },
  {
    kicker: 'ELECTION',
    headline: 'NZ: LUXON ONE SHORT',
    body: "Luxon's coalition wins 65 of 130 seats in New Zealand, one short of a majority.",
    icon: iconBallot,
    tint: GOLD,
  },
];

// ---- page layout ----
const M = 32; // margin
const CW = W - 2 * M; // content width, 960

function drawMasthead() {
  drawTextCentered('THE WORLD IN ONE DAY', W / 2, 30, 6, INK);
  fillRect(M, 84, CW, 4, RED);
  drawTextCentered('FRIDAY, 27 NOVEMBER 2026', W / 2, 96, 2, INK);
  hline(M, 120, CW, INK, 2);
}

function drawLead() {
  const y = 140;
  const leftW = 600;
  // kicker + headline + body on the left
  drawText(LEAD.kicker, M, y + 6, 2, RED);
  const hl = wrap(LEAD.headline, 33);
  let yy = y + 26;
  for (const ln of hl) {
    drawText(ln, M, yy, 3, INK);
    yy += 24;
  }
  yy += 8;
  yy = drawPara(LEAD.body, M, yy, 50, 2, INK, 18);
  yy += 10;
  drawText(LEAD.stat, M, yy, 2, RED);
  // illustration panel on the right
  const px0 = M + leftW + 24;
  const pw = W - M - px0;
  fillRect(px0, y, pw, 280, NAVY);
  frame(px0, y, pw, 280, GOLD, 3);
  iconDrone(px0 + 78, y + 26, 180, GOLD);
  burst(px0 + pw - 62, y + 52, 6, 26, 8, RED);
  drawTextCentered('DRONE ATTACK ON A', px0 + pw / 2, y + 216, 2, PAPER);
  drawTextCentered('KUWAIT AIR-DEFENCE SITE', px0 + pw / 2, y + 234, 2, PAPER);
  drawTextCentered('ITALY AND KUWAIT BLAME IRAN', px0 + pw / 2, y + 256, 1, GOLD);
}

function drawGridCell(s, x, y, w) {
  // icon box
  fillRect(x, y, 56, 56, LIGHT);
  frame(x, y, 56, 56, s.tint, 2);
  s.icon(x, y, 56, s.tint);
  // kicker + headline beside the icon
  drawText(s.kicker, x + 68, y + 2, 1, RED);
  const hl = wrap(s.headline, 33);
  let yy = y + 14;
  for (const ln of hl.slice(0, 2)) {
    drawText(ln, x + 68, yy, 2, INK);
    yy += 17;
  }
  // body across the full cell width
  drawPara(s.body, x, y + 62, 39, 2, INK, 16);
}

function drawGrid() {
  const y0 = 470;
  drawText('THE DAY IN BRIEF', M, 436, 2, RED);
  hline(M, 458, CW, INK, 2);
  const colW = 470;
  const xs = [M, M + colW + 20];
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 2; c++) {
      drawGridCell(GRID[r * 2 + c], xs[c], y0 + r * 140, colW);
    }
    if (r < 2) hline(M, y0 + r * 140 + 130, CW, LIGHT, 2);
  }
}

function drawFooter() {
  hline(M, 908, CW, INK, 2);
  drawTextCentered('SOURCES: REUTERS - CNN - WSJ - AL JAZEERA - BBC', W / 2, 924, 1, GREY);
  drawTextCentered('THE WORLD IN ONE DAY - MAKE.FUN', W / 2, 942, 1, GREY);
}

// ---- main ----
function main() {
  drawMasthead();
  drawLead();
  drawGrid();
  drawFooter();
  const outDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, 'entry.png'), encodePNG());
}

main();
