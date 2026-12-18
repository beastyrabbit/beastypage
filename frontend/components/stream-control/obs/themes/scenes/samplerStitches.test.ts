import { expect, it, vi } from "vitest";
import { DISPLAY_SIZE } from "../../spinSupport";
import { SPRITE_SIZE } from "../spriteAnchors";
import { drawSamplerCat } from "./samplerStitches";

it("reuses a seamless tile of raised crosses without reading back the sprite", () => {
  const tiles: ImageData[] = [];
  const brush = {
    createImageData: (width: number, height: number) => ({
      width,
      height,
      data: new Uint8ClampedArray(width * height * 4),
    }),
    putImageData: (image: ImageData) => tiles.push(image),
  };
  const ctx = {
    drawImage: vi.fn(),
    createPattern: vi.fn(() => ({})),
    save: vi.fn(),
    fillRect: vi.fn(),
    restore: vi.fn(),
  } as unknown as CanvasRenderingContext2D;
  const source = document.createElement("canvas");
  const getContext = vi
    .spyOn(HTMLCanvasElement.prototype, "getContext")
    .mockReturnValue(brush as unknown as CanvasRenderingContext2D);
  try {
    drawSamplerCat(ctx, source);
    drawSamplerCat(ctx, source);
    expect(ctx.drawImage).toHaveBeenCalledWith(
      source,
      0,
      0,
      DISPLAY_SIZE,
      DISPLAY_SIZE,
    );
    expect(tiles).toHaveLength(2);
    const [shade, mask] = tiles;
    const cell = DISPLAY_SIZE / SPRITE_SIZE;
    expect(mask.width % 1).toBe(0);
    expect(Number.isInteger(mask.width / cell)).toBe(true);
    expect(DISPLAY_SIZE % mask.width).toBe(0);
    const alpha = (x: number, y: number) =>
      mask.data[(y * mask.width + x) * 4 + 3];
    for (let i = 0; i < mask.width / cell; i++) {
      const left = Math.round(i * cell);
      expect(alpha(left + 2, 2)).toBe(255);
      expect(alpha(left + 11, 2)).toBe(255);
      expect(alpha(left + 7, 0)).toBe(0);
    }
    expect(shade.data).toContain(255);
    expect(shade.data).toContain(0);
    expect(ctx.restore).toHaveBeenCalledTimes(2);
  } finally {
    getContext.mockRestore();
  }
});
