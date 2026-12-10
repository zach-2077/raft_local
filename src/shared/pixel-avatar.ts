export interface PixelPalette {
  bg: string;
  ink: string;
  screen: string;
  accent: string;
  secondary: string;
  eye: string;
  glint: string;
}

const PALETTES: readonly PixelPalette[] = [
  // Raft Classic Mint & Amber (matches Raft reviewer bot!)
  {
    bg: "#EAF6EE",
    ink: "#141111",
    screen: "#FFFAEF",
    accent: "#38C96A",
    secondary: "#F59E0B",
    eye: "#141111",
    glint: "#FFFFFF",
  },
  // Raft Golden Sun & Cobalt
  {
    bg: "#FFF3C4",
    ink: "#141111",
    screen: "#FFFAEF",
    accent: "#3B82F6",
    secondary: "#FFD440",
    eye: "#141111",
    glint: "#FFFFFF",
  },
  // Coral Arcade & Teal
  {
    bg: "#FFE8E2",
    ink: "#141111",
    screen: "#FFFAEF",
    accent: "#FF6B4A",
    secondary: "#14B8A6",
    eye: "#141111",
    glint: "#FFFFFF",
  },
  // Lavender Synth & Gold
  {
    bg: "#EFE9FF",
    ink: "#141111",
    screen: "#FFFAEF",
    accent: "#8B5CF6",
    secondary: "#FBBF24",
    eye: "#141111",
    glint: "#FFFFFF",
  },
  // Sky Cyber & Tangerine
  {
    bg: "#E3F4FF",
    ink: "#141111",
    screen: "#FFFAEF",
    accent: "#0EA5E9",
    secondary: "#FB923C",
    eye: "#141111",
    glint: "#FFFFFF",
  },
  // Dark Phosphor CRT & Neon Mint
  {
    bg: "#DDF5EC",
    ink: "#141111",
    screen: "#1A2524",
    accent: "#10B981",
    secondary: "#FCD34D",
    eye: "#4ADE80",
    glint: "#ECFDF5",
  },
  // Warm Otter Caramel & Cream
  {
    bg: "#FDF2E3",
    ink: "#141111",
    screen: "#FFF8EC",
    accent: "#D98A4E",
    secondary: "#F472B6",
    eye: "#141111",
    glint: "#FFFFFF",
  },
  // Rose Quartz & Indigo
  {
    bg: "#FCE7F3",
    ink: "#141111",
    screen: "#FFFAEF",
    accent: "#EC4899",
    secondary: "#6366F1",
    eye: "#141111",
    glint: "#FFFFFF",
  },
  // Deep Matrix Terminal & Amber Glow
  {
    bg: "#FEF3C7",
    ink: "#141111",
    screen: "#1F1B18",
    accent: "#F59E0B",
    secondary: "#EF4444",
    eye: "#FCD34D",
    glint: "#FFFBEB",
  },
  // Sage Mech & Crimson
  {
    bg: "#ECFCCB",
    ink: "#141111",
    screen: "#FFFAEF",
    accent: "#65A30D",
    secondary: "#F43F5E",
    eye: "#141111",
    glint: "#FFFFFF",
  },
];

interface ArchetypeSpec {
  grid: readonly string[];
  eyeRow: number;
  leftEyeCol: number;
  rightEyeCol: number;
  mouthRow: number | null;
}

const ARCHETYPES: readonly ArchetypeSpec[] = [
  // 0: Raft Monitor Bot (inspired directly by Raft's iconic square bot!)
  {
    grid: [
      "..............",
      "..##########..",
      ".#BB######BB#.",
      ".############.",
      ".##SSSSSSSS##.",
      ".#ASSSSSSSSA#.",
      ".#ASSSSSSSSA#.",
      ".#ASSSSSSSSA#.",
      ".##SSSSSSSS##.",
      ".##SSSSSSSS##.",
      ".############.",
      "..###AAAA###..",
      "..##########..",
      "..............",
    ],
    eyeRow: 5,
    leftEyeCol: 4,
    rightEyeCol: 8,
    mouthRow: 8,
  },
  // 1: Dual-Antenna Mech
  {
    grid: [
      "...#......#...",
      "...B......B...",
      "..##########..",
      ".##AAAAAAAA##.",
      "###SSSSSSSS###",
      "#B#SSSSSSSS#B#",
      "#B#SSSSSSSS#B#",
      "###SSSSSSSS###",
      ".##SSSSSSSS##.",
      ".##SSSSSSSS##.",
      ".############.",
      "..##ABBBBA##..",
      "..##########..",
      "..............",
    ],
    eyeRow: 5,
    leftEyeCol: 4,
    rightEyeCol: 8,
    mouthRow: 8,
  },
  // 2: Cyber Cat-Bot
  {
    grid: [
      ".##........##.",
      ".#B#......#B#.",
      ".###.####.###.",
      ".############.",
      ".##SSSSSSSS##.",
      ".##SSSSSSSS##.",
      ".##SSSSSSSS##.",
      ".##SSSSSSSS##.",
      ".##BSSSSSSB##.",
      ".###SSSSSS###.",
      "..##########..",
      "...#AAAAAA#...",
      "...########...",
      "..............",
    ],
    eyeRow: 5,
    leftEyeCol: 4,
    rightEyeCol: 8,
    mouthRow: 8,
  },
  // 3: Astro Dome Droid
  {
    grid: [
      "....######....",
      "..##AAAAAA##..",
      ".##AAABBBAA##.",
      ".############.",
      ".##SSSSSSSS##.",
      "###SSSSSSSS###",
      "#A#SSSSSSSS#A#",
      "###SSSSSSSS###",
      ".##SSSSSSSS##.",
      ".############.",
      "..##AAAAAA##..",
      ".###A#BB#A###.",
      ".############.",
      "..............",
    ],
    eyeRow: 5,
    leftEyeCol: 4,
    rightEyeCol: 8,
    mouthRow: 8,
  },
  // 4: Knight Crest Unit
  {
    grid: [
      ".....####.....",
      ".....#BB#.....",
      "..##########..",
      ".##AAAAAAAA##.",
      ".###SSSSSS###.",
      ".##SSSSSSSS##.",
      ".##SSSSSSSS##.",
      ".##SSSSSSSS##.",
      ".###SSSSSS###.",
      ".####SSSS####.",
      ".############.",
      ".#AA######AA#.",
      ".############.",
      "..............",
    ],
    eyeRow: 5,
    leftEyeCol: 4,
    rightEyeCol: 8,
    mouthRow: 8,
  },
  // 5: Single-Antenna Sprout Bot
  {
    grid: [
      ".....####.....",
      ".....#BB#.....",
      "......##......",
      "..##########..",
      ".##SSSSSSSS##.",
      "##SSSSSSSSSS##",
      "#ASSSSSSSSSSA#",
      "#ASSSSSSSSSSA#",
      "##SSSSSSSSSS##",
      ".##SSSSSSSS##.",
      "..##########..",
      "...##ABBA##...",
      "...########...",
      "..............",
    ],
    eyeRow: 5,
    leftEyeCol: 4,
    rightEyeCol: 8,
    mouthRow: 8,
  },
  // 6: Retro Handheld Bot
  {
    grid: [
      "..##########..",
      ".#AAAAAAAAAA#.",
      ".#A########A#.",
      ".#A#SSSSSS#A#.",
      ".#A#SSSSSS#A#.",
      ".#A#SSSSSS#A#.",
      ".#A#SSSSSS#A#.",
      ".#A#SSSSSS#A#.",
      ".#A########A#.",
      ".#AAAAAAAAAA#.",
      ".#AA##AA#BAA#.",
      ".#AAAAAAAA#A#.",
      "..##########..",
      "..............",
    ],
    eyeRow: 4,
    leftEyeCol: 4,
    rightEyeCol: 8,
    mouthRow: 7,
  },
  // 7: Pixel Otter / Critter Companion
  {
    grid: [
      "..............",
      ".###......###.",
      ".#A########A#.",
      ".##AAAAAAAA##.",
      ".#ASSSSSSSSA#.",
      ".#ASSSSSSSSA#.",
      ".#ASSSSSSSSA#.",
      ".#ASSS##SSSA#.",
      ".#ABSSSSSSBA#.",
      "..#SSSSSSSS#..",
      "..##########..",
      "..##BBBBBB##..",
      "..##########..",
      "..............",
    ],
    eyeRow: 5,
    leftEyeCol: 4,
    rightEyeCol: 9,
    mouthRow: null,
  },
];

function hashSeed(seed: string): number {
  let h = 2166136261;
  const s = seed.trim() || "raft-agent";
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function applyExpression(
  pixels: string[][],
  spec: ArchetypeSpec,
  eyeVariant: number,
  mouthVariant: number,
): void {
  const r = spec.eyeRow;
  const lc = spec.leftEyeCol;
  const rc = spec.rightEyeCol;

  const setPx = (row: number, col: number, token: string) => {
    if (pixels[row] && pixels[row][col] === "S") {
      pixels[row][col] = token;
    }
  };

  if (spec.mouthRow === null) {
    // Critter eyes: cute 1x2 dark eyes with top glint
    setPx(r, lc, "G");
    setPx(r + 1, lc, "E");
    setPx(r, rc, "G");
    setPx(r + 1, rc, "E");
    return;
  }

  switch (eyeVariant % 6) {
    case 0:
      // Classic 2x2 block eyes with top-left glint
      setPx(r, lc, "G");
      setPx(r, lc + 1, "E");
      setPx(r + 1, lc, "E");
      setPx(r + 1, lc + 1, "E");
      setPx(r, rc, "G");
      setPx(r, rc + 1, "E");
      setPx(r + 1, rc, "E");
      setPx(r + 1, rc + 1, "E");
      break;
    case 1:
      // Tall 1x2 arcade eyes
      setPx(r, lc + 1, "E");
      setPx(r + 1, lc + 1, "E");
      setPx(r, rc, "E");
      setPx(r + 1, rc, "E");
      break;
    case 2:
      // Cyber visor shades across face
      for (let c = lc; c <= rc + 1; c++) {
        setPx(r, c, "E");
        if (c !== lc + 2 && c !== rc - 1) {
          setPx(r + 1, c, "B");
        }
      }
      setPx(r, lc, "G");
      break;
    case 3:
      // Happy pixel arc (^ ^)
      setPx(r, lc, "E");
      setPx(r, lc + 1, "E");
      setPx(r, rc, "E");
      setPx(r, rc + 1, "E");
      break;
    case 4:
      // Focused brow + glowing core eyes
      setPx(r, lc, "A");
      setPx(r, lc + 1, "A");
      setPx(r + 1, lc + 1, "E");
      setPx(r, rc, "A");
      setPx(r, rc + 1, "A");
      setPx(r + 1, rc, "E");
      break;
    case 5:
      // Winking bot (> o)
      setPx(r, lc, "E");
      setPx(r + 1, lc + 1, "E");
      setPx(r, rc, "G");
      setPx(r, rc + 1, "E");
      setPx(r + 1, rc, "E");
      setPx(r + 1, rc + 1, "E");
      break;
  }

  const mr = spec.mouthRow;
  if (mr !== null) {
    switch (mouthVariant % 4) {
      case 0:
        // Friendly subtle pixel smile
        setPx(mr, 6, "E");
        setPx(mr, 7, "E");
        break;
      case 1:
        // Speaker grille
        setPx(mr, 5, "A");
        setPx(mr, 7, "A");
        setPx(mr, 8, "A");
        break;
      case 2:
        // Status LED bar
        setPx(mr, 6, "B");
        setPx(mr, 7, "A");
        break;
      case 3:
        // Clean minimal screen (no mouth)
        break;
    }
  }
}

const DATA_URI_CACHE = new Map<string, string>();

export function generatePixelAvatarSvg(seed: string): string {
  const h1 = hashSeed(seed);
  const h2 = hashSeed(`${seed}:palette`);
  const h3 = hashSeed(`${seed}:expr`);

  const archetype = ARCHETYPES[h1 % ARCHETYPES.length]!;
  const palette = PALETTES[h2 % PALETTES.length]!;
  const eyeVariant = h3 & 0xff;
  const mouthVariant = (h3 >>> 8) & 0xff;

  const pixels = archetype.grid.map((row) => row.split(""));
  applyExpression(pixels, archetype, eyeVariant, mouthVariant);

  const colorOf = (tok: string): string | null => {
    switch (tok) {
      case "#":
        return palette.ink;
      case "S":
        return palette.screen;
      case "A":
        return palette.accent;
      case "B":
        return palette.secondary;
      case "E":
        return palette.eye;
      case "G":
        return palette.glint;
      default:
        return null;
    }
  };

  // Coalesce horizontal runs per row for compact, ultra-fast SVG rendering
  const rects: string[] = [
    `<rect width="14" height="14" fill="${palette.bg}"/>`,
  ];

  for (let y = 0; y < 14; y++) {
    const row = pixels[y]!;
    let x = 0;
    while (x < 14) {
      const fill = colorOf(row[x]!);
      if (!fill) {
        x++;
        continue;
      }
      let end = x + 1;
      while (end < 14 && colorOf(row[end]!) === fill) {
        end++;
      }
      rects.push(
        `<rect x="${String(x)}" y="${String(y)}" width="${String(end - x)}" height="1" fill="${fill}"/>`,
      );
      x = end;
    }
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 14 14" shape-rendering="crispEdges">${rects.join("")}</svg>`;
}

export function getPixelAvatarDataUri(seed: string): string {
  const key = seed.trim() || "raft-agent";
  const cached = DATA_URI_CACHE.get(key);
  if (cached) return cached;

  const svg = generatePixelAvatarSvg(key);
  const uri = `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
  if (DATA_URI_CACHE.size > 512) {
    DATA_URI_CACHE.clear();
  }
  DATA_URI_CACHE.set(key, uri);
  return uri;
}

export function createPixelAvatarCandidates(base: string, count = 6): string[] {
  const clean = base.trim() || "bot";
  const nonce = Math.random().toString(36).slice(2, 7);
  const out: string[] = [];
  for (let i = 0; i < count; i++) {
    out.push(`${clean}-px-${nonce}-${String(i + 1)}`);
  }
  return out;
}
