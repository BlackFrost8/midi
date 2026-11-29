/**
 * Transitions that take the thumbnail apart into pieces, in the spirit of
 * PowerPoint's: the picture (or one element of it) is cut into tiles, and
 * each tile moves on its own. Tiles are cut once per layer and size and
 * cached; fully transparent tiles are skipped.
 *
 * Every effect gets the tile's centre as a fraction of the frame (u, v), the
 * transition's progress P (0–1, linear), and four stable random numbers per
 * tile, and says where that tile is: offset, turn, squash and stretch,
 * opacity, and a white flash. A tile that is gone returns null.
 */

export interface Tile {
  sx: number;
  sy: number;
  sw: number;
  sh: number;
  /** Grid position. */
  gx: number;
  gy: number;
  r1: number;
  r2: number;
  r3: number;
  r4: number;
}

export interface TileState {
  dx: number;
  dy: number;
  rot: number;
  sx: number;
  sy: number;
  alpha: number;
  /** 0–1: how much the tile flashes white. */
  flash?: number;
}

/** Source pixels → frame pixels: X = x0 + x · scale. */
export interface Placement {
  x0: number;
  y0: number;
  scale: number;
}

type Effect = (u: number, v: number, tile: Tile, P: number, W: number, H: number) => TileState | null;

const tileCache = new WeakMap<CanvasImageSource, Map<string, Tile[]>>();
const alphaCache = new WeakMap<CanvasImageSource, Uint8ClampedArray | null>();

function hash(i: number, salt: number): number {
  let h = Math.imul(i + 1, 374761393) ^ Math.imul(salt + 7, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

const clamp01 = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : x);
const smooth = (x: number) => {
  const t = clamp01(x);
  return t * t * (3 - 2 * t);
};
/** Local progress of a tile that starts at `start` and takes `span` of the transition. */
const local = (P: number, start: number, span: number) => clamp01((P - start) / span);

function alphaOf(canvas: HTMLCanvasElement): Uint8ClampedArray | null {
  if (alphaCache.has(canvas)) return alphaCache.get(canvas)!;
  let alpha: Uint8ClampedArray | null = null;
  try {
    const data = canvas.getContext('2d', { willReadFrequently: true })?.getImageData(0, 0, canvas.width, canvas.height).data;
    if (data) {
      alpha = new Uint8ClampedArray(canvas.width * canvas.height);
      for (let i = 0; i < alpha.length; i++) alpha[i] = data[i * 4 + 3];
    }
  } catch {
    alpha = null;
  }
  alphaCache.set(canvas, alpha);
  return alpha;
}

/** The tiles of a layer, `tw` × `th` source pixels each; see-through tiles are left out when `sparse`. */
export function tilesOf(canvas: HTMLCanvasElement, tw: number, th: number, sparse: boolean): Tile[] {
  tw = Math.max(1, Math.round(tw));
  th = Math.max(1, Math.round(th));
  const key = `${tw}x${th}:${sparse ? 1 : 0}`;
  let byKey = tileCache.get(canvas);
  if (!byKey) {
    byKey = new Map();
    tileCache.set(canvas, byKey);
  }
  const cached = byKey.get(key);
  if (cached) return cached;
  const W = canvas.width;
  const H = canvas.height;
  const alpha = sparse ? alphaOf(canvas) : null;
  const tiles: Tile[] = [];
  let i = 0;
  for (let gy = 0, sy = 0; sy < H; gy++, sy += th) {
    for (let gx = 0, sx = 0; sx < W; gx++, sx += tw) {
      const sw = Math.min(tw, W - sx);
      const sh = Math.min(th, H - sy);
      if (alpha) {
        // Keep it if any sampled pixel shows.
        let shows = false;
        const step = Math.max(1, Math.floor(Math.min(sw, sh) / 4));
        for (let y = sy; y < sy + sh && !shows; y += step) {
          for (let x = sx; x < sx + sw; x += step) {
            if (alpha[y * W + x] > 10) {
              shows = true;
              break;
            }
          }
        }
        if (!shows) continue;
      }
      tiles.push({ sx, sy, sw, sh, gx, gy, r1: hash(i, 1), r2: hash(i, 2), r3: hash(i, 3), r4: hash(i, 4) });
      i++;
    }
  }
  byKey.set(key, tiles);
  return tiles;
}

/** Draws tiles where the effect puts them. Composes transforms by hand: thousands of tiles a frame. */
export function drawTiles(
  ctx: CanvasRenderingContext2D,
  source: HTMLCanvasElement,
  tiles: Tile[],
  place: Placement,
  W: number,
  H: number,
  state: (u: number, v: number, tile: Tile, fx: number, fy: number) => TileState | null,
): void {
  const root = ctx.getTransform();
  const R = [root.a, root.b, root.c, root.d, root.e, root.f];
  ctx.save();
  // A hair of overlap, so neighbouring tiles at rest show no seams.
  const bleed = 0.6 / Math.max(place.scale, 1e-6);
  for (const tile of tiles) {
    const fx = place.x0 + (tile.sx + tile.sw / 2) * place.scale;
    const fy = place.y0 + (tile.sy + tile.sh / 2) * place.scale;
    const st = state(fx / W, fy / H, tile, fx, fy);
    if (!st || st.alpha <= 0.003 || (Math.abs(st.sx) < 0.002 && Math.abs(st.sy) < 0.002)) continue;
    const c = Math.cos(st.rot);
    const s = Math.sin(st.rot);
    const kx = place.scale * st.sx;
    const ky = place.scale * st.sy;
    // translate(fx+dx, fy+dy) · rotate(rot) · scale(kx, ky)
    const a = c * kx;
    const b = s * kx;
    const cc = -s * ky;
    const d = c * ky;
    const e = fx + st.dx;
    const f = fy + st.dy;
    ctx.setTransform(
      R[0] * a + R[2] * b,
      R[1] * a + R[3] * b,
      R[0] * cc + R[2] * d,
      R[1] * cc + R[3] * d,
      R[0] * e + R[2] * f + R[4],
      R[1] * e + R[3] * f + R[5],
    );
    ctx.globalAlpha = st.alpha;
    ctx.drawImage(source, tile.sx, tile.sy, tile.sw, tile.sh, -tile.sw / 2 - bleed, -tile.sh / 2 - bleed, tile.sw + 2 * bleed, tile.sh + 2 * bleed);
    if (st.flash && st.flash > 0.01) {
      ctx.globalAlpha = st.alpha * st.flash;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(-tile.sw / 2, -tile.sh / 2, tile.sw, tile.sh);
    }
  }
  ctx.restore();
}

// ---------------------------------------------------------------------------
// Whole-picture transitions
// ---------------------------------------------------------------------------

/** Tile size for each effect, as a share of the frame height (columns and rows). */
const SIZES: Record<string, { w: number; h: number }> = {
  speckle: { w: 1 / 54, h: 1 / 54 },
  vortex: { w: 1 / 60, h: 1 / 60 },
  glitter: { w: 1 / 20, h: 1 / 20 },
  checker: { w: 1 / 7, h: 1 / 7 },
  blinds: { w: 0, h: 1 / 11 },
  ripple: { w: 1 / 26, h: 1 / 26 },
  wind: { w: 1 / 34, h: 1 / 34 },
  shred: { w: 1 / 28, h: 0 },
};

const EFFECTS: Record<string, Effect> = {
  // PowerPoint's Dissolve: the picture breaks into tiny squares that vanish at random.
  speckle: (_u, _v, t, P) => {
    const q = local(P, t.r1 * 0.85, 0.12);
    if (q >= 1) return null;
    return { dx: 0, dy: 0, rot: 0, sx: 1, sy: 1, alpha: 1 - q };
  },
  // PowerPoint's Vortex: tiny tiles tear away from left to right and swirl off in a whirlwind,
  // tumbling in 3D and growing as they come toward you.
  vortex: (u, v, t, P, W, H) => {
    const q = local(P, u * 0.5 + t.r1 * 0.22, 0.5);
    if (q <= 0) return { dx: 0, dy: 0, rot: 0, sx: 1, sy: 1, alpha: 1 };
    if (q >= 1) return null;
    const e = q * q;
    const angle = t.r2 * Math.PI * 2 + e * (6 + 4 * t.r3);
    const radius = H * (0.06 + 0.4 * t.r4) * e;
    const grow = 1 + e * (0.4 + 3 * t.r2 * t.r2);
    return {
      dx: -e * W * (0.45 + 0.7 * t.r3) + Math.cos(angle) * radius,
      dy: Math.sin(angle) * radius * 0.8 + (v - 0.5) * H * 0.35 * e,
      rot: (t.r1 - 0.5) * 7 * e,
      sx: grow * Math.cos(e * Math.PI * (0.6 + t.r4)),
      sy: grow * (1 - 0.35 * e * t.r3),
      alpha: 1 - smooth((q - 0.6) / 0.4),
    };
  },
  // PowerPoint's Glitter: a sweep of tiles turn into diamonds, flash and wink out.
  glitter: (u, _v, t, P) => {
    const q = local(P, u * 0.55 + t.r1 * 0.25, 0.32);
    if (q >= 1) return null;
    const turn = smooth(q * 2);
    return { dx: 0, dy: 0, rot: (Math.PI / 4) * turn, sx: 1 - q, sy: 1 - q, alpha: 1, flash: Math.sin(Math.min(1, q * 1.4) * Math.PI) * 0.85 };
  },
  // PowerPoint's Checkerboard: squares flip away in a checkerboard pattern, sweeping across.
  checker: (u, _v, t, P) => {
    const odd = (t.gx + t.gy) % 2;
    const q = local(P, u * 0.45 + odd * 0.25, 0.3);
    if (q >= 1) return null;
    return { dx: 0, dy: 0, rot: 0, sx: Math.cos((q * Math.PI) / 2), sy: 1, alpha: 1, flash: Math.sin(q * Math.PI) * 0.25 };
  },
  // PowerPoint's Blinds: horizontal slats turn edge-on like venetian blinds.
  blinds: (_u, _v, t, P) => {
    const q = smooth(local(P, (t.gy % 2) * 0.06, 0.8));
    if (q >= 1) return null;
    return { dx: 0, dy: 0, rot: 0, sx: 1, sy: Math.cos((q * Math.PI) / 2), alpha: 1, flash: Math.sin(q * Math.PI) * 0.15 };
  },
  // PowerPoint's Ripple: a wave rolls out from the centre, lifting each tile and carrying it away.
  ripple: (u, v, t, P, W, H) => {
    const dist = Math.hypot((u - 0.5) * (W / H), v - 0.5) / Math.hypot(0.5 * (W / H), 0.5);
    const q = local(P, dist * 0.55 + t.r1 * 0.04, 0.42);
    if (q >= 1) return null;
    const wave = Math.sin(q * Math.PI);
    const k = 1 + 0.45 * wave - 0.6 * smooth((q - 0.5) / 0.5);
    return {
      dx: (u - 0.5) * W * 0.12 * q,
      dy: (v - 0.5) * H * 0.12 * q - wave * H * 0.03,
      rot: (t.r1 - 0.5) * 0.5 * q,
      sx: k,
      sy: k,
      alpha: 1 - smooth((q - 0.45) / 0.55),
    };
  },
  // PowerPoint's Wind: from the right edge in, the picture blows away like leaves, fluttering.
  wind: (u, _v, t, P, W, H) => {
    const q = local(P, (1 - u) * 0.45 + t.r1 * 0.2, 0.55);
    if (q <= 0) return { dx: 0, dy: 0, rot: 0, sx: 1, sy: 1, alpha: 1 };
    if (q >= 1) return null;
    const e = q * q;
    return {
      dx: e * W * (0.6 + 0.5 * t.r2),
      dy: -e * H * (0.12 + 0.35 * t.r3) + Math.sin(q * 8 + t.r4 * 6) * H * 0.02 * q,
      rot: (t.r1 - 0.3) * 4 * e,
      sx: Math.cos(q * Math.PI * (1 + 2 * t.r2)),
      sy: 1,
      alpha: 1 - smooth((q - 0.6) / 0.4),
    };
  },
  // PowerPoint's Shred: the picture is cut into vertical strips that pull apart, up and down.
  shred: (u, _v, t, P, _W, H) => {
    const q = local(P, u * 0.2 + t.r1 * 0.15, 0.65);
    if (q >= 1) return null;
    const e = q * q;
    const dir = t.gx % 2 ? 1 : -1;
    return { dx: 0, dy: dir * e * H * 1.15, rot: dir * (t.r2 - 0.5) * 0.12 * e, sx: 1, sy: 1, alpha: 1 };
  },
};

export const TILE_EFFECTS = new Set([...Object.keys(EFFECTS), 'clock', 'doors']);

/**
 * Draws a layer (the picture, or the title) part-way through a whole-picture
 * transition. `P` is the transition's progress, 0–1. The effect is laid out
 * in frame coordinates, so the picture and the title break up together.
 */
export function drawWholeTransition(
  ctx: CanvasRenderingContext2D,
  effect: string,
  source: HTMLCanvasElement,
  place: Placement,
  W: number,
  H: number,
  P: number,
  sparse: boolean,
): void {
  if (P <= 0) {
    ctx.save();
    ctx.translate(place.x0, place.y0);
    ctx.scale(place.scale, place.scale);
    ctx.drawImage(source, 0, 0);
    ctx.restore();
    return;
  }
  if (P >= 1) return;
  if (effect === 'clock') return drawClock(ctx, source, place, W, H, P);
  if (effect === 'doors') return drawDoors(ctx, source, place, W, H, P);
  const fn = EFFECTS[effect];
  const size = SIZES[effect];
  if (!fn || !size) return;
  // Tile size in the layer's own pixels, from a share of the frame height.
  const tw = size.w ? (H * size.w) / place.scale : source.width;
  const th = size.h ? (H * size.h) / place.scale : source.height;
  const tiles = tilesOf(source, tw, th, sparse);
  drawTiles(ctx, source, tiles, place, W, H, (u, v, tile) => fn(u, v, tile, P, W, H));
}

/** PowerPoint's Clock: a hand sweeps round from twelve o'clock, wiping the picture away behind it. */
function drawClock(ctx: CanvasRenderingContext2D, source: HTMLCanvasElement, place: Placement, W: number, H: number, P: number): void {
  const e = smooth(P);
  const cx = W / 2;
  const cy = H / 2;
  const r = Math.hypot(W, H);
  const a0 = -Math.PI / 2 + e * Math.PI * 2;
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  ctx.arc(cx, cy, r, a0, Math.PI * 1.5);
  ctx.closePath();
  ctx.clip();
  ctx.translate(place.x0, place.y0);
  ctx.scale(place.scale, place.scale);
  ctx.drawImage(source, 0, 0);
  ctx.restore();
}

/** PowerPoint's Doors: the picture splits down the middle and both halves swing open toward you. */
function drawDoors(ctx: CanvasRenderingContext2D, source: HTMLCanvasElement, place: Placement, _W: number, H: number, P: number): void {
  const e = smooth(P);
  const open = Math.cos((e * Math.PI) / 2);
  const grow = 1 + 0.15 * e;
  const mid = source.width / 2;
  const left = place.x0;
  const right = place.x0 + source.width * place.scale;
  ctx.save();
  ctx.globalAlpha = 1 - smooth((P - 0.8) / 0.2);
  for (const [hinge, sx] of [
    [left, 0],
    [right, mid],
  ] as const) {
    ctx.save();
    // Hinged at the outer edge: the door narrows as it swings and grows a little as it comes nearer.
    ctx.translate(hinge, H / 2);
    ctx.scale(open, grow);
    ctx.translate(-hinge, -H / 2);
    ctx.translate(place.x0, place.y0);
    ctx.scale(place.scale, place.scale);
    ctx.drawImage(source, sx, 0, mid, source.height, sx, 0, mid, source.height);
    // Darker as it turns away from the light.
    ctx.globalAlpha = 0.55 * e;
    ctx.fillStyle = '#000';
    ctx.fillRect(sx, 0, mid, source.height);
    ctx.restore();
  }
  ctx.restore();
}

// ---------------------------------------------------------------------------
// Explode: one element at a time, into tiny pieces
// ---------------------------------------------------------------------------

/**
 * An element shattering into tiny fragments that burst out from its own
 * centre, tumbling, slowing, falling a little under gravity and shrinking
 * away. `q` is this element's progress (0–1); (cx, cy) its centre in the frame.
 */
export function drawExplode(
  ctx: CanvasRenderingContext2D,
  source: HTMLCanvasElement,
  place: Placement,
  W: number,
  H: number,
  q: number,
  cx: number,
  cy: number,
): void {
  const ts = (H / 90) / place.scale;
  const tiles = tilesOf(source, ts, ts, true);
  const reach = Math.hypot(W, H) * 0.55;
  const burst = 1 - Math.pow(1 - q, 2.6);
  drawTiles(ctx, source, tiles, place, W, H, (_u, _v, t, fx, fy) => {
    let ux = fx - cx;
    let uy = fy - cy;
    const len = Math.hypot(ux, uy) || 1;
    ux /= len;
    uy /= len;
    // A little randomness in direction, a lot in speed.
    const a = (t.r3 - 0.5) * 0.9;
    const dx = ux * Math.cos(a) - uy * Math.sin(a);
    const dy = ux * Math.sin(a) + uy * Math.cos(a);
    const speed = reach * (0.25 + 0.75 * t.r2) * (0.6 + 0.4 * Math.min(1, len / (H * 0.2)));
    const shrink = 1 - 0.75 * q;
    return {
      dx: dx * speed * burst,
      dy: dy * speed * burst + q * q * H * 0.3,
      rot: (t.r1 - 0.5) * 12 * q,
      sx: shrink,
      sy: shrink,
      alpha: 1 - smooth((q - 0.55) / 0.45),
    };
  });
}
