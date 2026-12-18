"use client";

import { QRCodeSVG } from "qrcode.react";
import {
  type CSSProperties,
  type ReactNode,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { LAYER_GROUPS } from "../../spinSupport";
import { CatCanvas } from "../CatCanvas";
import { truncateValue } from "../format";
import type { SpinSceneProps } from "../SpinSceneProps";
import {
  type BoardSlot,
  type LayerSummaryGroup,
  LoadingBadge,
  revealedCount,
  SceneFade,
  useBoardRows,
  useLayerSummary,
  WheelLayer,
} from "../sceneShared";
import {
  SPRITE_SIZE,
  type SpriteBounds,
  type SpritePoint,
} from "../spriteAnchors";
import { dmcCode, swatchForParam } from "../swatches";
import { anchorForParam } from "../traitAnchorMap";
import { samplerGlyphInk } from "./samplerInk";

// ── Palette (mockup F) ───────────────────────────────────────────────────
const AIDA = "#f3e8cd";
const WOOD = "#b07a3f";
const WOOD_DARK = "#603114";
const BRASS =
  "linear-gradient(#64411e, #f8d58a 18%, #bc873d 38%, #926027 70%, #eabe68 91%, #523118)";
const PAPER = "#f8f4ea";
const PENCIL = "#6e6a63";
const RED = "#c43b3b";
const INK = "#2a2622";
const OLIVE = "#7c8a4e";

// ── Geometry (stage px; camera zone x ≥ 1280 stays empty) ───────────────
/** Drawn cat size; a little under the hoop so long poses stay on the cloth. */
const CAT = 660;
/** One aida cell per sprite pixel: CAT / 50. */
const STITCH = CAT / SPRITE_SIZE;
const HOOP_LEFT = 30;
const HOOP_TOP = 48;
const HOOP_D = 828;
const RIM = 25;
/** Cat (and grid origin) inside the hoop's padding box. */
const CAT_INSET = (HOOP_D - 2 * RIM - CAT) / 2;
const HOOP_CX = HOOP_LEFT + HOOP_D / 2;

const SHEET_LEFT = 872;
const SHEET_TOP = 48;
const SHEET_W = 392;
const SHEET_H = 979;
const SHEET_PAD_X = 22;
const ROW_H = 41;
const SWATCH = 25;
const QR_SIZE = 150;
const TAB_W = 252;
const TAB_H = 74;

// The tip rests in the empty cloth to the right of the motif.
const PARK = { x: HOOP_CX + 308, y: HOOP_TOP + 248 };
const NEEDLE_ANGLE = -36;
const EYE_OFFSET = 124;
const ANGLE = (NEEDLE_ANGLE * Math.PI) / 180;

const TITLE_MAX = 40;
const VALUE_MAX = 16;

const KEYFRAMES = `

@keyframes obs-sampler-blink { 0%, 49% { opacity: 1; } 50%, 100% { opacity: 0.15; } }
@keyframes obs-sampler-run { to { stroke-dashoffset: 42; } }
@keyframes obs-sampler-pull {
  0%, 100% { transform: none; }
  36% { transform: scaleX(1.14) rotate(-3deg); }
  75% { transform: scaleX(.94) rotate(3deg); }
}
@keyframes obs-sampler-bloom {
  from { transform: scale(.2) rotate(-36deg); opacity: 0; }
  to { transform: scale(1) rotate(0deg); opacity: 1; }
}
@keyframes obs-sampler-tuck {
  0%, 54% { opacity: 1; transform: scale(1); }
  82% { opacity: 1; transform: scale(.38); }
  100% { opacity: 0; transform: scale(.32); }
}
@keyframes obs-sampler-stitch { from { stroke-dashoffset: 1; } to { stroke-dashoffset: 0; } }
@keyframes obs-sampler-fill { from { clip-path: inset(0 100% 0 0); } to { clip-path: inset(0); } }
@keyframes obs-sampler-fade-in { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: none; } }
`;

type SwatchState = "filled" | "none" | "rolling" | "pending";

const LAYER_TONE: Record<string, string> = {
  accessories: OLIVE,
  scars: RED,
  tortie: WOOD,
};

// Both poses have the same curve segments so the loose loop can pull
// straight as the needle lifts. Its first point must travel with the eye.
function threadPath(tip: SpritePoint, end: SpritePoint, loose: boolean) {
  const x = tip.x + EYE_OFFSET * Math.cos(ANGLE);
  const y = tip.y + EYE_OFFSET * Math.sin(ANGLE);
  // A mirrored head or raised tail can leave too little room for a loop.
  const span = end.x - x;
  if (!loose || span < 215 || span < Math.abs(end.y - y)) {
    const join = `${end.x} ${end.y}`;
    const lift = loose ? 58 : 12;
    return [
      `M${x} ${y}`,
      `C${x + Math.min(span / 2, lift)} ${y - lift} ${end.x - 16} ${end.y} ${join}`,
      `C${join} ${join} ${join}`,
      `C${join} ${join} ${join}`,
    ].join(" ");
  }
  const midX = end.x - Math.min(137, span * 0.35);
  const midY = (y + end.y) / 2;
  const mid = `${midX} ${midY}`;
  return [
    `M${x} ${y}`,
    `C${x + 72} ${y - 65} ${midX - 94} ${midY + 104} ${mid}`,
    `C${midX + 95} ${midY - 105} ${midX - 100} ${midY - 108} ${mid}`,
    `C${midX + 50} ${midY + 51} ${end.x - 40} ${end.y - 34} ${end.x} ${end.y}`,
  ].join(" ");
}

/** "Silver tabby" from the revealed colour + pelt rows. */
function patternName(slots: BoardSlot[]): string | null {
  const pick = (id: string) => {
    const slot = slots.find((s) => s.def.id === id);
    return slot?.status === "revealed" && !slot.isNone
      ? (slot.row?.value ?? null)
      : null;
  };
  const colour = pick("colour");
  const pelt = pick("pelt");
  if (!colour && !pelt) return null;
  if (!colour) return pelt;
  return pelt ? `${colour} ${pelt.toLowerCase()}` : colour;
}

/** Fill for one tick of the progress strip under the legend. */
function progressTickStyle(status: BoardSlot["status"]): CSSProperties {
  if (status === "revealed") return { background: INK, opacity: 0.9 };
  if (status === "active") {
    return {
      background: RED,
      animation: "obs-sampler-blink 1s steps(1) infinite",
    };
  }
  return {
    background: "transparent",
    border: `1.2px solid ${PENCIL}`,
    opacity: 0.5,
  };
}

/** Centre the silhouette and leave room for the stitched border on long poses. */
function fitInHoop(bounds?: SpriteBounds) {
  if (!bounds) return { catX: CAT_INSET, catY: CAT_INSET, stitch: STITCH };
  const innerCentre = (HOOP_D - 2 * RIM) / 2;
  const diagonal = Math.hypot(
    bounds.maxX - bounds.minX + 1,
    bounds.maxY - bounds.minY + 1,
  );
  const stitch = Math.min(STITCH, ((innerCentre - 20) * 2) / diagonal);
  return {
    catX: innerCentre - ((bounds.minX + bounds.maxX + 1) / 2) * stitch,
    catY: innerCentre - ((bounds.minY + bounds.maxY + 1) / 2) * stitch,
    stitch,
  };
}

function needlePoint(
  id: SpinSceneProps["activeParamId"],
  anchors: SpinSceneProps["anchors"],
) {
  if (!id || id === "sprite" || !anchors) return null;
  const feature = anchors.points[anchorForParam(id)];
  if (id === "eyeColour" || id === "eyeColour2") {
    return anchors.irises?.[id] ?? feature;
  }
  return feature;
}

export function SamplerSpinScene(props: Readonly<SpinSceneProps>) {
  const {
    activeParamId,
    anchors,
    canvasRef,
    initializing,
    layerRows,
    mapper,
    paramRows,
    poseName,
    reverse,
    spinDone,
    spinSeq,
    spinVisible,
    viewUrl,
    wheelBannerVisible,
    wheelRef,
    wheelReward,
  } = props;

  const slots = useBoardRows(paramRows, activeParamId);
  const landed = slots.find((slot) => slot.landing);
  const stitchColour =
    landed && !landed.isNone
      ? (swatchForParam(landed.def.id, landed.row?.raw, mapper) ?? RED)
      : null;

  // Use the geometric centre while poses flip or anchors load.
  const currentAnchors =
    anchors?.pose === poseName && anchors.reverse === reverse ? anchors : null;
  const bounds =
    activeParamId !== "sprite" || landed ? currentAnchors?.bounds : undefined;
  const { catX, catY, stitch } = fitInHoop(bounds);
  const layers = useLayerSummary(layerRows);
  const revealed = revealedCount(slots);
  const activeLayerKey =
    LAYER_GROUPS.find((def) => def.id === activeParamId)?.layerKey ?? null;
  const targetKey = activeLayerKey ? `layer:${activeLayerKey}` : activeParamId;

  // Measure the chart instead of assuming a fixed line height for its heading.
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const [threadEnd, setThreadEnd] = useState<SpritePoint | null>(null);
  useLayoutEffect(() => {
    if (!targetKey) return;
    const row = sheetRef.current?.querySelector<HTMLElement>(
      `[data-sampler-row="${CSS.escape(targetKey)}"]`,
    );
    if (!row) return;
    setThreadEnd({
      x: SHEET_LEFT + row.offsetLeft,
      y: SHEET_TOP + row.offsetTop + row.offsetHeight / 2,
    });
  }, [targetKey]);
  // Aim for a cloth hole.
  const point = needlePoint(activeParamId, currentAnchors);
  const target = point && {
    x: HOOP_LEFT + RIM + catX + Math.round(point.x + 0.5) * stitch,
    y: HOOP_TOP + RIM + catY + Math.round(point.y + 0.5) * stitch,
  };

  const name = patternName(slots);
  const nameSuffix = name ? ` · ${name}` : "";
  const title = `Pattern ${spinSeq ?? "—"}${nameSuffix}`;

  return (
    <SceneFade spinVisible={spinVisible} theme="sampler">
      <style>{KEYFRAMES}</style>

      {/* Hoop with aida cloth; the grid origin is the cat's top-left pixel. */}
      <div
        className="absolute"
        style={{
          left: HOOP_LEFT,
          top: HOOP_TOP,
          width: HOOP_D,
          height: HOOP_D,
          boxSizing: "border-box",
          borderRadius: "50%",
          border: `${RIM}px solid transparent`,
          background: `linear-gradient(${AIDA}, ${AIDA}) padding-box,
            repeating-radial-gradient(circle, transparent 0 2px, #5c26142e 3px, #ffdb981c 4px) border-box,
            conic-gradient(from 25deg, #965225, #e1a465, #8b461e, #693415, #ab6230, #edb673, #965225) border-box`,
          boxShadow: `0 0 0 2px ${WOOD_DARK}, 0 6px 0 2px #51290e, 0 16px 38px #0008,
            inset 0 0 0 3px #f4c985, inset 0 0 0 7px ${WOOD_DARK}, inset 0 7px 24px #59300f78`,
          overflow: "hidden",
          zIndex: 1,
        }}
      >
        <FloralBorder slots={slots} />
        <div
          className="absolute"
          style={{
            left: catX,
            top: catY,
            transform: `scale(${stitch / STITCH})`,
            transformOrigin: "top left",
            transition: "left 600ms ease, top 600ms ease, transform 600ms ease",
          }}
        >
          <Cloth />
          <CatCanvas
            canvasRef={canvasRef}
            cssSize={CAT}
            style={{
              position: "relative",
              imageRendering: "auto",
              filter: "drop-shadow(0 1.6px 1.2px #47270b99)",
            }}
          />
        </div>
      </div>

      {/* The spare aida hanging under the rim carries the stitched caption;
          inside the circle any pose can reach the text. */}
      <div
        className="absolute flex items-center justify-center"
        style={{
          left: HOOP_CX - TAB_W / 2,
          top: HOOP_TOP + HOOP_D - 14,
          width: TAB_W,
          height: TAB_H,
          backgroundColor: AIDA,
          backgroundImage:
            "linear-gradient(rgba(0,0,0,0.09) 1.3px, transparent 1.3px), linear-gradient(90deg, rgba(0,0,0,0.09) 1.3px, transparent 1.3px)",
          backgroundSize: `${STITCH}px ${STITCH}px`,
          clipPath:
            "polygon(0 0, 100% 0, 100% 86%, 92% 100%, 81% 88%, 68% 100%, 50% 90%, 34% 100%, 20% 88%, 9% 100%, 0 88%)",
          filter: "drop-shadow(0 8px 14px rgba(0,0,0,0.45))",
          paddingTop: 10,
          fontFamily: "var(--obs-font-mono)",
          fontWeight: 700,
          fontSize: 24,
          letterSpacing: "0.35em",
          color: RED,
          zIndex: 0,
        }}
      >
        <span
          style={{
            display: "inline-block",
            borderBottom: `3.5px dashed ${RED}`,
            paddingBottom: 5,
            paddingLeft: "0.35em",
          }}
        >
          SPIN {spinSeq ?? "—"}
        </span>
      </div>

      <TensionScrew />

      <Needlework
        target={target}
        stitch={stitch}
        end={activeParamId && !spinDone && !landed?.isNone ? threadEnd : null}
        stitchColour={target ? stitchColour : null}
      />

      {/* Pattern sheet */}
      <div
        ref={sheetRef}
        className="absolute"
        style={{
          left: SHEET_LEFT,
          top: SHEET_TOP,
          width: SHEET_W,
          height: SHEET_H,
          boxSizing: "border-box",
          padding: `21px ${SHEET_PAD_X}px`,
          background: PAPER,
          backgroundImage:
            "linear-gradient(rgba(0,0,0,0.05) 1.2px, transparent 1.2px), linear-gradient(90deg, rgba(0,0,0,0.05) 1.2px, transparent 1.2px)",
          backgroundSize: "19.2px 19.2px",
          boxShadow: "0 15px 38px rgba(0,0,0,0.5)",
          color: INK,
          zIndex: 3,
        }}
      >
        <div
          style={{
            fontFamily: "var(--obs-font-serif)",
            fontStyle: "italic",
            fontSize: 26,
            lineHeight: 1.15,
            whiteSpace: "nowrap",
            overflow: "hidden",
            textOverflow: "ellipsis",
          }}
        >
          {truncateValue(title, TITLE_MAX)}
        </div>
        <div
          style={{
            fontFamily: "var(--obs-font-mono)",
            fontSize: 14,
            letterSpacing: "0.14em",
            textTransform: "uppercase",
            color: PENCIL,
            margin: "6px 0 15px",
            paddingBottom: 10,
            borderBottom: `1.5px solid ${INK}`,
          }}
        >
          50 × 50 st · 14 ct · {slots.length} colours
        </div>

        {slots.map((slot) => (
          <BoardLegendRow key={slot.def.id} slot={slot} mapper={mapper} />
        ))}

        <div style={{ display: "flex", gap: 3.5, marginTop: 17 }}>
          {slots.map((slot) => (
            <i
              key={slot.def.id}
              style={{
                flex: 1,
                height: 12,
                boxSizing: "border-box",
                ...progressTickStyle(slot.status),
                ...(slot.landing &&
                  !slot.isNone && {
                    animation: "obs-sampler-fill 280ms steps(5) both",
                  }),
              }}
            />
          ))}
        </div>
        <div
          className="flex justify-between"
          style={{
            fontFamily: "var(--obs-font-mono)",
            fontSize: 13,
            letterSpacing: "0.14em",
            textTransform: "uppercase",
            color: PENCIL,
            marginTop: 6,
          }}
        >
          <span>
            {revealed} of {slots.length} colours
          </span>
          <span>{spinDone ? "finished" : "stitching"}</span>
        </div>

        <div
          style={{
            fontFamily: "var(--obs-font-mono)",
            fontSize: 14,
            letterSpacing: "0.2em",
            textTransform: "uppercase",
            color: PENCIL,
            margin: "17px 0 6px",
          }}
        >
          Backstitch
        </div>
        {layers.map((group) => (
          <BackstitchRow
            key={group.key}
            group={group}
            rolling={group.active || activeLayerKey === group.key}
            spinDone={spinDone}
          />
        ))}

        {spinDone && viewUrl && (
          <div
            className="absolute"
            style={{
              right: SHEET_PAD_X,
              bottom: 21,
              width: QR_SIZE,
              animation: "obs-sampler-fade-in 400ms ease",
            }}
          >
            <div
              style={{
                border: `1.2px solid ${INK}`,
                background: PAPER,
                padding: 6,
                lineHeight: 0,
              }}
            >
              <QRCodeSVG
                value={viewUrl}
                size={QR_SIZE - 14}
                bgColor={PAPER}
                fgColor={INK}
                level="M"
              />
            </div>
            <small
              style={{
                display: "block",
                fontFamily: "var(--obs-font-mono)",
                fontSize: 11,
                letterSpacing: "0.18em",
                textTransform: "uppercase",
                color: PENCIL,
                textAlign: "center",
                marginTop: 5,
              }}
            >
              Full chart
            </small>
          </div>
        )}
      </div>

      <WheelLayer
        theme={props.theme}
        wheelRef={wheelRef}
        wheelReward={wheelReward}
        wheelBannerVisible={wheelBannerVisible}
        wheel={{
          left: HOOP_LEFT,
          top: HOOP_TOP,
          width: HOOP_D,
          height: HOOP_D,
        }}
        banner={{
          left: HOOP_LEFT,
          top: HOOP_TOP + HOOP_D + TAB_H - 4,
          width: HOOP_D,
        }}
      />
      <LoadingBadge show={initializing} />
    </SceneFade>
  );
}

function Cloth() {
  const pattern = useId();
  return (
    <svg
      aria-hidden="true"
      className="absolute"
      width={3 * CAT}
      height={3 * CAT}
      style={{ left: -CAT, top: -CAT }}
    >
      <defs>
        <pattern
          id={pattern}
          patternUnits="userSpaceOnUse"
          width={STITCH}
          height={STITCH}
          viewBox="0 0 12 12"
        >
          <path d="M0 1H12 M1 0V12" stroke="#8b6737" strokeOpacity=".22" />
          <path
            d="M0 3H12 M3 0V12 M0 8H12 M8 0V12"
            stroke="#fffdf3"
            strokeOpacity=".5"
          />
          <path d="M0 6H12 M6 0V12" stroke="#aa8657" strokeOpacity=".14" />
          <circle cx="1" cy="1" r="1" fill="#79502b" opacity=".55" />
        </pattern>
      </defs>
      <rect width="100%" height="100%" fill={`url(#${pattern})`} />
    </svg>
  );
}

/** One little embroidered flower for each trait. A skipped trait leaves a bud. */
function FloralBorder({ slots }: Readonly<{ slots: BoardSlot[] }>) {
  const blossom = useId();
  const centre = HOOP_D / 2 - RIM;
  return (
    <svg
      aria-hidden="true"
      className="absolute"
      width={HOOP_D - 2 * RIM}
      height={HOOP_D - 2 * RIM}
      viewBox={`-${centre} -${centre} ${centre * 2} ${centre * 2}`}
      fill="none"
      strokeLinecap="round"
      strokeWidth="4"
    >
      <defs>
        <g id={blossom}>
          {[0, 72, 144, 216, 288].map((angle) => (
            <g key={angle} transform={`rotate(${angle})`}>
              <path
                d="M0 -4 Q-9 -16 0 -16 Q9 -16 0 -4"
                stroke="currentColor"
                fill="currentColor"
              />
              <path
                d="M-1 -8L1 -14"
                stroke="#ffd296"
                strokeOpacity=".53"
                strokeWidth="2.4"
              />
            </g>
          ))}
          <path d="M-3 -3L3 3 M3 -3L-3 3" stroke="#dea13b" strokeWidth="5" />
        </g>
      </defs>
      {slots.map(({ def, status, landing, isNone }, i) => {
        const angle = 57 - (114 * i) / (slots.length - 1);
        const bloomed = status === "revealed" && !isNone;
        return (
          <g key={def.id} transform={`rotate(${angle}) translate(0 357)`}>
            <g opacity={status === "pending" ? 0.42 : 1}>
              <path
                d="M-30 3L-20 1 M-17 0L-10 0 M10 0L17 0 M20 1L30 3"
                stroke="#667140"
                strokeWidth="2.5"
              />
              <path
                d="M-19 0Q-21 -10 -30 -9Q-26 -1 -19 0 M19 0Q21 10 30 9Q26 1 19 0"
                fill={OLIVE}
              />
              <path d="M-4 -4L4 4 M4 -4L-4 4" stroke="#997345" />
            </g>
            {bloomed && (
              <use
                href={`#${blossom}`}
                color={i % 2 ? "#c05436" : "#a12b37"}
                style={{
                  animation: landing
                    ? "obs-sampler-bloom 340ms ease-out 190ms both"
                    : undefined,
                }}
              />
            )}
          </g>
        );
      })}
    </svg>
  );
}

function TensionScrew() {
  return (
    <div
      className="absolute"
      aria-hidden="true"
      style={{
        left: HOOP_CX - 56,
        top: HOOP_TOP - 21,
        width: 112,
        height: 15,
        borderRadius: 4,
        background: `repeating-linear-gradient(105deg, transparent 0 3px, #62371188 3px 4px), ${BRASS}`,
        filter: "drop-shadow(0 3px 2px #27110580)",
        zIndex: 2,
      }}
    >
      {[9, 80].map((left) => (
        <i
          key={left}
          className="absolute"
          style={{
            left,
            top: -6,
            width: 23,
            height: 42,
            borderRadius: 6,
            background: BRASS,
            border: `2px solid ${WOOD_DARK}`,
          }}
        />
      ))}
      <i
        className="absolute"
        style={{
          left: 103,
          top: -6,
          width: 28,
          height: 27,
          borderRadius: 5,
          background: `repeating-linear-gradient(90deg, transparent 0 2px, #49290555 2px 3px), ${BRASS}`,
          border: `1px solid ${WOOD_DARK}`,
        }}
      />
    </div>
  );
}

function Needlework({
  target,
  stitch,
  end,
  stitchColour,
}: Readonly<{
  target: SpritePoint | null;
  stitch: number;
  end: SpritePoint | null;
  stitchColour: string | null;
}>) {
  const stitching = stitchColour !== null;
  const steel = useId();
  const thread = useId();
  const sewing = target !== null && end !== null && !stitching;
  const tip = sewing ? { x: target.x + stitch, y: target.y - stitch } : PARK;
  const path = threadPath(tip, end ?? { x: SHEET_LEFT, y: PARK.y }, sewing);
  const move = stitching
    ? "410ms cubic-bezier(.27,.05,.18,1) 290ms"
    : "340ms cubic-bezier(.24,.74,.28,1)";

  return (
    <svg
      aria-hidden="true"
      className="pointer-events-none absolute"
      width={SHEET_LEFT + SHEET_PAD_X + 8}
      height={1080}
      fill="none"
      strokeLinecap="round"
      style={{ left: 0, top: 0, zIndex: 4 }}
    >
      <defs>
        <linearGradient id={steel} x1="0" y1="0" x2="0" y2="1">
          <stop stopColor="#74726d" />
          <stop offset=".28" stopColor="#ffffff" />
          <stop offset=".56" stopColor="#c6ced1" />
          <stop offset="1" stopColor="#484444" />
        </linearGradient>
        <path
          id={thread}
          d={path}
          style={
            {
              d: `path("${path}")`,
              transition: `d ${move}`,
            } as CSSProperties
          }
        />
      </defs>

      {stitching && target && (
        <g transform={`translate(${target.x} ${target.y})`} data-obs-effect="">
          <g
            style={{
              animation: "obs-sampler-tuck 640ms ease-in-out both",
              filter: "drop-shadow(0 1px 2px #3e1706aa)",
            }}
          >
            <CrossStitch colour={stitchColour} animate delay={70} />
          </g>
        </g>
      )}

      <g
        style={{
          transform: `translate(${tip.x}px, ${tip.y}px)`,
          transition: `transform ${move}`,
        }}
      >
        <g transform={`rotate(${NEEDLE_ANGLE})`}>
          <g
            style={{
              transformOrigin: `${EYE_OFFSET}px 0`,
              animation: stitching
                ? "obs-sampler-pull 290ms ease-in-out"
                : undefined,
              filter: "drop-shadow(-2px 3px 2px #38281685)",
            }}
          >
            <path
              d="M0 0 L32 -2.7 L108 -3.4 Q137 -10 137 0 Q137 10 108 3.4 L32 2.7 Z"
              stroke="#565655"
              strokeWidth="1.1"
              fill={`url(#${steel})`}
            />
            <path d="M118 0H130" stroke="#484440" strokeWidth="4" />
          </g>
        </g>
      </g>
      <g style={{ opacity: end ? 1 : 0, transition: "opacity 180ms ease" }}>
        <use
          href={`#${thread}`}
          stroke="#47200f"
          strokeOpacity=".3"
          strokeWidth="7"
          y="2.5"
        />
        <use href={`#${thread}`} stroke="#921f23" strokeWidth="6" />
        <use href={`#${thread}`} stroke="#e7443b" strokeWidth="3.5" y="-1" />
        <use
          href={`#${thread}`}
          stroke="#ffaf84"
          strokeWidth="1.5"
          y="-1.5"
          strokeDasharray="3 4"
          style={{
            animation: sewing
              ? "obs-sampler-run 650ms linear infinite"
              : undefined,
          }}
        />
      </g>
    </svg>
  );
}

// The same two passes finish the stitch on the cloth and its chart symbol.
function CrossStitch({
  colour,
  animate,
  delay = 0,
}: Readonly<{
  colour: string;
  animate?: boolean;
  delay?: number;
}>) {
  return (
    <g strokeLinecap="round" fill="none">
      {["M13 -13Q-1 -1 -13 13", "M-13 -13Q2 -2 13 13"].map((d, i) => {
        const style = {
          animation: animate
            ? `obs-sampler-stitch 140ms ease-out ${delay + i * 140}ms both`
            : undefined,
        };
        return (
          <g key={d} strokeDasharray="1">
            <path
              d={d}
              stroke="#40220d"
              strokeOpacity=".6"
              strokeWidth="10"
              pathLength={1}
              style={style}
            />
            <path
              d={d}
              stroke={colour}
              strokeWidth="8"
              pathLength={1}
              style={style}
            />
            <path
              d={d}
              transform="translate(0 -1.6)"
              stroke="white"
              strokeOpacity=".34"
              strokeWidth="2"
              pathLength={1}
              style={style}
            />
          </g>
        );
      })}
    </g>
  );
}

function Swatch({
  state,
  colour,
  glyph,
  stitch,
}: Readonly<{
  state: SwatchState;
  colour: string | null;
  glyph: string;
  stitch?: boolean;
}>) {
  const base: CSSProperties = {
    width: SWATCH,
    height: SWATCH,
    boxSizing: "border-box",
    display: "grid",
    placeItems: "center",
    fontStyle: "normal",
    fontFamily: "var(--obs-font-mono)",
    fontSize: 17,
    fontWeight: 700,
    lineHeight: 1,
  };
  if (state === "rolling") {
    return (
      <i style={{ ...base, border: `2px dashed ${RED}`, color: RED }}>
        {glyph}
      </i>
    );
  }
  const mark =
    glyph === "×" && state === "filled" ? (
      <svg aria-hidden="true" width="21" height="21" viewBox="-20 -20 40 40">
        <CrossStitch colour="currentColor" animate={stitch} />
      </svg>
    ) : (
      glyph
    );
  if (state === "filled" && colour) {
    return (
      <i
        style={{
          ...base,
          border: `1.5px solid ${INK}`,
          background: `repeating-linear-gradient(45deg, transparent 0 2px, #0001 3px, #fff2 4px), ${colour}`,
          color: samplerGlyphInk(colour),
        }}
      >
        {mark}
      </i>
    );
  }
  // No colour known (yet): an empty dashed square, ink glyph if revealed.
  return (
    <i
      style={{
        ...base,
        border: `1.5px dashed ${INK}`,
        opacity: state === "pending" ? 0.4 : 0.7,
        color: INK,
      }}
    >
      {state === "filled" ? mark : ""}
    </i>
  );
}

function LegendRow({
  rowKey,
  swatch,
  code,
  label,
  value,
  tone,
  dim,
}: Readonly<{
  rowKey: string;
  swatch: ReactNode;
  code: string;
  label: string;
  value: ReactNode;
  tone?: string;
  dim?: boolean;
}>) {
  const fade = dim ? 0.62 : 1;
  return (
    <div
      data-sampler-row={rowKey}
      style={{
        display: "grid",
        gridTemplateColumns: `${SWATCH}px 46px minmax(0, 1fr) auto`,
        alignItems: "center",
        columnGap: 8,
        height: ROW_H,
        borderBottom: "1.2px dotted rgba(42,38,34,0.4)",
        background: tone === RED ? "#c43b3b0d" : undefined,
        fontSize: 19,
      }}
    >
      {swatch}
      <code
        style={{
          fontFamily: "var(--obs-font-mono)",
          fontSize: 15,
          color: tone ?? PENCIL,
          opacity: fade,
        }}
      >
        {code}
      </code>
      <span
        style={{
          fontFamily: "var(--obs-font-serif)",
          fontStyle: "italic",
          color: tone ?? "#5a554d",
          opacity: fade,
          whiteSpace: "nowrap",
          overflow: "hidden",
          textOverflow: "ellipsis",
        }}
      >
        {label}
      </span>
      <b
        style={{
          fontWeight: 600,
          color: tone ?? INK,
          opacity: fade,
          whiteSpace: "nowrap",
          maxWidth: 170,
          overflow: "hidden",
          textOverflow: "ellipsis",
          textAlign: "right",
        }}
      >
        {value}
      </b>
    </div>
  );
}

function BoardLegendRow({
  slot,
  mapper,
}: Readonly<{ slot: BoardSlot; mapper: SpinSceneProps["mapper"] }>) {
  const { def, row, status, isNone } = slot;
  if (status === "active") {
    return (
      <LegendRow
        rowKey={def.id}
        swatch={<Swatch state="rolling" colour={null} glyph="×" />}
        code="…"
        label={def.label}
        value="on the needle"
        tone={RED}
      />
    );
  }
  if (status !== "revealed") {
    return (
      <LegendRow
        rowKey={def.id}
        swatch={<Swatch state="pending" colour={null} glyph="" />}
        code="—"
        label={def.label}
        value="—"
        dim
      />
    );
  }
  if (isNone) {
    return (
      <LegendRow
        rowKey={def.id}
        swatch={<Swatch state="none" colour={null} glyph="" />}
        code="—"
        label={def.label}
        value={<span style={{ opacity: 0.5, fontWeight: 400 }}>None</span>}
      />
    );
  }
  const colour = swatchForParam(def.id, row?.raw, mapper);
  return (
    <LegendRow
      rowKey={def.id}
      swatch={
        <Swatch
          state="filled"
          colour={colour}
          glyph="×"
          stitch={slot.landing}
        />
      }
      code={dmcCode(def.id, row?.raw)}
      label={def.label}
      value={
        <span
          style={{
            display: "block",
            animation: slot.landing
              ? "obs-sampler-fill 320ms steps(8) both"
              : undefined,
          }}
        >
          {truncateValue(row?.value ?? "", VALUE_MAX)}
        </span>
      }
    />
  );
}

function BackstitchRow({
  group,
  rolling,
  spinDone,
}: Readonly<{
  group: LayerSummaryGroup;
  rolling: boolean;
  spinDone: boolean;
}>) {
  const rowKey = `layer:${group.key}`;
  if (rolling) {
    return (
      <LegendRow
        rowKey={rowKey}
        swatch={<Swatch state="rolling" colour={null} glyph="/" />}
        code="…"
        label={group.label}
        value="on the needle"
        tone={RED}
      />
    );
  }
  const anyRevealed = group.rows.some((r) => r.status === "revealed");
  if (!anyRevealed && !spinDone) {
    return (
      <LegendRow
        rowKey={rowKey}
        swatch={<Swatch state="pending" colour={null} glyph="" />}
        code="—"
        label={group.label}
        value="—"
        dim
      />
    );
  }
  if (group.values.length === 0) {
    return (
      <LegendRow
        rowKey={rowKey}
        swatch={<Swatch state="none" colour={null} glyph="" />}
        code="—"
        label={group.label}
        value={<span style={{ opacity: 0.45, fontWeight: 400 }}>none</span>}
      />
    );
  }
  const tone = LAYER_TONE[group.key] ?? INK;
  return (
    <LegendRow
      rowKey={rowKey}
      swatch={<Swatch state="filled" colour={tone} glyph="/" />}
      code={dmcCode(group.key, group.values.join(","))}
      label={group.label}
      value={truncateValue(group.values.join(", "), VALUE_MAX + 2)}
    />
  );
}
