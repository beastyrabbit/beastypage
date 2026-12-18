import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import type { ParamRow } from "../spinSupport";
import { OVERLAY_THEMES } from "./registry";
import type { SpinSceneProps } from "./SpinSceneProps";
import { BOARD_SLOTS } from "./sceneShared";
import { computeAnchorsFromMasks } from "./spriteAnchors";
import { OVERLAY_THEME_IDS, type OverlayThemeId } from "./themeMeta";

function fixture(theme: OverlayThemeId): SpinSceneProps {
  const poseName = "adult_short2";
  return {
    theme,
    canvasRef: { current: null },
    wheelRef: { current: null },
    spinVisible: true,
    initializing: false,
    wheelReward: { status: "hidden", prize: null },
    wheelBannerVisible: false,
    paramRows: BOARD_SLOTS.map(({ id, label }) => ({
      id,
      label,
      status: "pending",
      value: "???",
    })),
    layerRows: { tortie: [], accessories: [], scars: [] },
    flashParamId: null,
    flashLayerKey: null,
    rollerLabel: null,
    rollerActiveValue: null,
    spinDone: false,
    viewUrl: null,
    spread: false,
    spinSeq: 1,
    activeParamId: null,
    activeParamStartedAt: null,
    paramDurations: {},
    totalDurationMs: 0,
    poseName,
    reverse: false,
    anchors: computeAnchorsFromMasks(new Uint8Array(2500).fill(1), null, {
      pose: poseName,
      reverse: false,
    }),
    mapper: null,
    afterlife: "off",
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

it.each(OVERLAY_THEME_IDS)(
  "%s reveals the result during the hold and keeps the canvas across spins",
  async (theme) => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    // jsdom lacks CSS.escape. The fixture uses only plain trait ids.
    vi.stubGlobal("CSS", { escape: String });
    const container = document.createElement("div");
    const root = createRoot(container);
    const Scene = OVERLAY_THEMES[theme].SpinScene;
    const props = fixture(theme);
    const show = async (status: ParamRow["status"], selected: boolean) => {
      const row = {
        ...props.paramRows[0],
        status,
        value: status === "revealed" ? "Silver" : "???",
      };
      await act(async () =>
        root.render(
          <Scene
            {...props}
            activeParamId={selected ? row.id : null}
            paramRows={[row, ...props.paramRows.slice(1)]}
            rollerLabel={selected ? row.label : null}
          />,
        ),
      );
    };
    try {
      await show("pending", true);
      const canvas = props.canvasRef.current;
      expect(canvas).toBeInstanceOf(HTMLCanvasElement);
      for (let spin = 0; spin < 2; spin++) {
        await show("active", true);
        expect(container.textContent).not.toMatch(/silver/i);
        await show("revealed", true);
        expect(container.textContent).toMatch(/silver/i);
        expect(container.querySelector(landingSelector[theme])).not.toBeNull();
        await show("revealed", false);
        expect(container.querySelector(landingSelector[theme])).toBeNull();
        expect(container.querySelectorAll("canvas")).toHaveLength(1);
        expect(props.canvasRef.current).toBe(canvas);
      }
    } finally {
      await act(async () => root.unmount());
    }
  },
);

const landingSelector: Record<OverlayThemeId, string> = {
  plate: '[style*="obs-plate-dot"]',
  sampler: '[style*="obs-sampler-stitch"]',
  starchart: '[style*="obs-starchart-meteor"]',
  transit: '[style*="obs-transit-arrive"]',
  mixtape: '[style*="obs-mixtape-type"]',
  classic: '[data-landing="true"]',
};

it("waits for the new pose before launching the sprite meteor", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const container = document.createElement("div");
  const root = createRoot(container);
  const Scene = OVERLAY_THEMES.starchart.SpinScene;
  const props = fixture("starchart");
  const show = async (poseName: string, anchors: SpinSceneProps["anchors"]) => {
    await act(async () =>
      root.render(
        <Scene
          {...props}
          activeParamId="sprite"
          poseName={poseName}
          anchors={anchors}
          paramRows={props.paramRows.map((row) =>
            row.id === "sprite" && poseName !== props.poseName
              ? { ...row, status: "revealed", value: poseName }
              : row,
          )}
        />,
      ),
    );
  };
  try {
    await show(props.poseName, props.anchors);
    await show("kitten1", props.anchors);
    expect(container.querySelector(landingSelector.starchart)).toBeNull();
    await show(
      "kitten1",
      props.anchors && { ...props.anchors, pose: "kitten1" },
    );
    expect(container.querySelectorAll(landingSelector.starchart)).toHaveLength(
      1,
    );
  } finally {
    await act(async () => root.unmount());
  }
});

it("the sampler sews a selected colour once, skipping absent traits and restored results", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("CSS", { escape: String });
  const container = document.createElement("div");
  const root = createRoot(container);
  const Scene = OVERLAY_THEMES.sampler.SpinScene;
  const props = fixture("sampler");
  const show = async (value: string, selected: boolean) => {
    await act(async () =>
      root.render(
        <Scene
          {...props}
          activeParamId={selected ? "eyeColour" : null}
          paramRows={props.paramRows.map((row) =>
            row.id === "eyeColour"
              ? { ...row, status: "revealed", value, raw: value.toUpperCase() }
              : row,
          )}
        />,
      ),
    );
  };
  try {
    await show("Green", true);
    expect(
      container.querySelector('[data-obs-effect] path[stroke="#5c9e4a"]'),
    ).not.toBeNull();
    expect(
      container.querySelectorAll('[style*="obs-sampler-bloom"]'),
    ).toHaveLength(1);
    await show("Green", false);
    expect(container.querySelector("[data-obs-effect]")).toBeNull();
    expect(container.querySelector('[style*="obs-sampler-bloom"]')).toBeNull();
    await show("None", true);
    expect(container.querySelector("[data-obs-effect]")).toBeNull();
    expect(container.querySelector('[style*="obs-sampler-bloom"]')).toBeNull();
  } finally {
    await act(async () => root.unmount());
  }
});
