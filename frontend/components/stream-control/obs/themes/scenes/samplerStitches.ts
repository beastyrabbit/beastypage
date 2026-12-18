import { DISPLAY_SIZE } from "../../spinSupport";
import { SPRITE_SIZE } from "../spriteAnchors";

// A stitch is 14.4 backing pixels wide. Repeat a whole number of pixels so
// the embroidery stays registered with the sprite even at the far edge.
const CELL = DISPLAY_SIZE / SPRITE_SIZE;
const TILE = CELL * 5;

function sampleThread(x: number, y: number) {
  // Two round strands pass through the same four holes. The / always
  // crosses over the \, with a highlight on one side and shade underneath.
  const u = (((x + 0.5) / CELL) % 1) - 0.5;
  const v = (((y + 0.5) / CELL) % 1) - 0.5;
  const over = (u + v) * Math.SQRT1_2;
  const under = (v - u) * Math.SQRT1_2;
  const top = Math.abs(over) < 0.22;
  const across = top ? over : under;
  const along = top ? under : over;
  const radius = 0.254 - 0.26 * along ** 4;
  const distance = across / radius;
  const twist = 0.055 * Math.cos(9 * distance + 2.5 * along);
  const light =
    (top ? 0.18 : 0.03) -
    0.19 * distance -
    0.43 * distance ** 2 -
    0.55 * along ** 2 +
    twist;
  return { light, coverage: 0.5 + CELL * (radius - Math.abs(across)) };
}

function makeThread(ctx: CanvasRenderingContext2D) {
  const tile = document.createElement("canvas");
  tile.width = tile.height = TILE;
  const brush = tile.getContext("2d");
  if (!brush) return null;
  const relief = brush.createImageData(TILE, TILE);
  const mask = brush.createImageData(TILE, TILE);

  for (let y = 0; y < TILE; y++) {
    for (let x = 0; x < TILE; x++) {
      const { light, coverage } = sampleThread(x, y);
      const i = 4 * (y * TILE + x);
      relief.data.fill(light > 0 ? 255 : 0, i, i + 3);
      relief.data[i + 3] = 255 * Math.abs(light);
      mask.data[i + 3] = 255 * coverage;
    }
  }

  brush.putImageData(relief, 0, 0);
  const shade = ctx.createPattern(tile, "repeat");
  brush.putImageData(mask, 0, 0);
  const shape = ctx.createPattern(tile, "repeat");
  return shade && shape ? { shade, shape } : null;
}

let thread: ReturnType<typeof makeThread> = null;

/** Embroider only the display copy. Leave the generator's shared frame intact. */
export function drawSamplerCat(
  ctx: CanvasRenderingContext2D,
  source: CanvasImageSource,
) {
  ctx.drawImage(source, 0, 0, DISPLAY_SIZE, DISPLAY_SIZE);
  thread ??= makeThread(ctx);
  if (!thread) return;
  ctx.save();
  ctx.globalCompositeOperation = "source-atop";
  ctx.fillStyle = thread.shade;
  ctx.fillRect(0, 0, DISPLAY_SIZE, DISPLAY_SIZE);
  ctx.globalCompositeOperation = "destination-in";
  ctx.fillStyle = thread.shape;
  ctx.fillRect(0, 0, DISPLAY_SIZE, DISPLAY_SIZE);
  ctx.restore();
}
