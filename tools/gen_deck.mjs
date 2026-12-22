// Generates Pixelbolt card-face recipes (one per suit) into tools/recipes/.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = path.dirname(fileURLToPath(import.meta.url));
const outDir = path.join(dir, 'recipes');
fs.mkdirSync(outDir, { recursive: true });

const palette = {
  k: '#161225', w: '#f7efdc', s: '#d8c8a6', g: '#e8b64c', r: '#d92b4b', b: '#22223b'
};

const icons = {
  H: ['..rr...rr..', '.rrrr.rrrr.', 'rrrrrrrrrrr', 'rrrrrrrrrrr', 'rrrrrrrrrrr', '.rrrrrrrrr.', '..rrrrrrr..', '...rrrrr...', '....rrr....', '.....r.....'],
  D: ['.....r.....', '....rrr....', '...rrrrr...', '..rrrrrrr..', '.rrrrrrrrr.', 'rrrrrrrrrrr', '.rrrrrrrrr.', '..rrrrrrr..', '...rrrrr...', '....rrr....', '.....r.....'],
  S: ['.....b.....', '....bbb....', '...bbbbb...', '..bbbbbbb..', '.bbbbbbbbb.', 'bbbbbbbbbbb', 'bbbbbbbbbbb', '.bbbbbbbbb.', '....bbb....', '...bbbbb...', '....bbb....'],
  C: ['....bbb....', '...bbbbb...', '...bbbbb...', '....bbb....', '.bb.bbb.bb.', 'bbbbbbbbbbb', 'bbbbbbbbbbb', '.bbbbbbbbb.', '...bbbbb...', '..bbbbbbb..', '...bbbbb...']
};

const ranks = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
const suits = [
  { code: 'h', suffix: 'H', color: 'r' },
  { code: 'd', suffix: 'D', color: 'r' },
  { code: 's', suffix: 'S', color: 'b' },
  { code: 'c', suffix: 'C', color: 'b' }
];

for (const suit of suits) {
  const frames = ranks.map((rank) => ({
    name: suit.code + rank,
    duration: 200,
    layers: [{
      name: 'card',
      ops: [
        { op: 'rect', x: 0, y: 0, w: 32, h: 48, color: 'k' },
        { op: 'rect', x: 1, y: 1, w: 30, h: 46, color: 'w' },
        { op: 'rect', x: 1, y: 45, w: 30, h: 2, color: 's' },
        { op: 'rect', x: 1, y: 1, w: 30, h: 1, color: 'g' },
        { op: 'text', x: rank.length === 2 ? 4 : 5, y: 4, text: rank, color: suit.color, scale: 1 },
        { op: 'stamp', symbol: suit.suffix, x: 6, y: 15, scale: 2 }
      ]
    }]
  }));

  const recipe = {
    version: 1,
    name: 'deck-' + suit.code,
    width: 32,
    height: 48,
    palette,
    symbols: { [suit.suffix]: icons[suit.suffix] },
    frames,
    animations: {},
    sheet: { columns: 7, padding: 2, scale: 1 }
  };

  fs.writeFileSync(path.join(outDir, `deck-${suit.code}.json`), JSON.stringify(recipe));
  console.log(`deck-${suit.code}.json`, JSON.stringify(recipe).length, 'bytes');
}
