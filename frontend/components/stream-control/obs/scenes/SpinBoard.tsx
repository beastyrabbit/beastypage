"use client";

import { Loader2 } from "lucide-react";
import type { RefObject } from "react";
import { cn } from "@/lib/utils";
import {
  OBSClassicWheel,
  type OBSClassicWheelHandle,
} from "../../OBSClassicWheel";
import { QrBadge } from "../QrBadge";
import {
  LAYER_GROUPS,
  type LayerGroup,
  type LayerRowState,
  type ParamId,
  type ParamRow,
  type WheelRewardState,
} from "../spinSupport";
import { SPREAD_CANVAS, SPREAD_REGIONS } from "../spreadLayout";
import { CatCanvas } from "../themes/CatCanvas";
import { OBS_PANEL_STYLE, obsAccentAlpha } from "../themes/panelStyle";
import { type BoardSlot, SceneFade, useBoardRows } from "../themes/sceneShared";

interface SpinBoardProps {
  spinVisible: boolean;
  initializing: boolean;
  canvasRef: RefObject<HTMLCanvasElement | null>;
  wheelRef: RefObject<OBSClassicWheelHandle | null>;
  wheelReward: WheelRewardState;
  wheelBannerVisible: boolean;
  paramRows: ParamRow[];
  activeParamId: ParamId | null;
  layerRows: Record<LayerGroup, LayerRowState[]>;
  flashParamId: ParamId | null;
  flashLayerKey: string | null;
  rollerLabel: string | null;
  rollerActiveValue: string | null;
  spinDone: boolean;
  /** Share URL of the saved result — shows a scannable QR when set. */
  viewUrl: string | null;
  /**
   * Spread layout: pushes each element apart on the full 1920×1080 canvas
   * so streamers can crop individual pieces in OBS for a custom interface.
   */
  spread?: boolean;
}

/** One flip per character, independent of its position in the alphabet. */
function FlapValue({ slot }: Readonly<{ slot: BoardSlot }>) {
  const value =
    slot.status === "revealed" ? (slot.row?.value.toUpperCase() ?? "") : "???";
  // A prefix gives repeated letters (and the three question marks) unique keys.
  const tiles = [];
  let prefix = "";
  for (const letter of value) {
    prefix += letter;
    const delay = Math.min(tiles.length, 12) * 24;
    tiles.push(
      <span key={prefix} style={{ animationDelay: `${delay}ms` }}>
        {letter}
      </span>,
    );
  }
  // Fit long trait names in the same 325px board column without moving other rows.
  const fontSize = Math.max(
    12,
    Math.min(30, Math.floor(320 / tiles.length) - 2),
  );

  return (
    <div
      className="obs-flap"
      data-state={slot.status}
      data-landing={slot.landing}
      style={{ fontSize }}
    >
      {tiles}
    </div>
  );
}

const LAYER_ROW_BORDER_COLOR: Record<LayerRowState["status"], string> = {
  active: "var(--obs-accent)",
  revealed: "#3f3f46",
  idle: "rgba(113,113,122,0.3)",
};

const LAYER_ROW_LABEL_CLASS: Record<LayerRowState["status"], string> = {
  active: "font-semibold text-amber-400",
  revealed: "text-zinc-300",
  idle: "text-zinc-600",
};

const LAYER_ROW_VALUE_CLASS: Record<LayerRowState["status"], string> = {
  active: "text-white",
  revealed: "text-white",
  idle: "text-zinc-600",
};

function boardRowBorderLeft(isActive: boolean, isPending: boolean): string {
  if (isActive) return "3px solid var(--obs-accent)";
  if (isPending) return "3px solid rgba(113,113,122,0.3)";
  return "3px solid transparent";
}

function boardRowLabelClass(isActive: boolean, isPending: boolean): string {
  if (isActive) return "text-amber-400";
  if (isPending) return "text-zinc-600";
  return "text-zinc-400";
}

function getWheelDisplay(wheelReward: WheelRewardState, spread: boolean) {
  return {
    showWheelOverlay: wheelReward.status !== "hidden",
    wheelOverlayOpacity: wheelReward.status === "spinning" ? 1 : 0,
    // In spread mode the wheel has its own region, so the cat never dims.
    catCanvasOpacity: !spread && wheelReward.status === "spinning" ? 0.14 : 1,
    wheelPrizeName:
      wheelReward.status === "spinning"
        ? "???"
        : (wheelReward.prize?.prizeName ?? ""),
    wheelPrizeColor: wheelReward.prize?.color ?? "var(--obs-accent)",
  };
}

function RollerStatus({
  rollerLabel,
  rollerActiveValue,
  spinDone,
}: Readonly<{
  rollerLabel: string | null;
  rollerActiveValue: string | null;
  spinDone: boolean;
}>) {
  if (rollerLabel) {
    return (
      <>
        <div className="flex items-center gap-2.5">
          <div
            className="size-2 rounded-full"
            style={{
              background: "var(--obs-accent)",
              animation: "obs-dot-pulse 1s ease-in-out infinite",
            }}
          />
          <span className="text-xs font-bold uppercase tracking-[0.3em] text-amber-500/60">
            {rollerLabel}
          </span>
        </div>
        {rollerActiveValue && (
          <div className="mt-2 truncate font-mono text-3xl font-bold text-white">
            {rollerActiveValue}
          </div>
        )}
      </>
    );
  }
  if (spinDone) {
    return (
      <div className="flex items-center gap-2.5">
        <span
          className="text-lg font-black uppercase tracking-[0.3em]"
          style={{
            color: "var(--obs-accent)",
            textShadow: `0 0 12px ${obsAccentAlpha(0.5)}, 0 0 24px ${obsAccentAlpha(0.25)}`,
            animation: "obs-done-pulse 1.2s ease-in-out 2",
          }}
        >
          Done
        </span>
      </div>
    );
  }
  return (
    <span className="text-xs uppercase tracking-[0.3em] text-zinc-700">
      Ready
    </span>
  );
}

/**
 * The spin result board — fixed-position overlay where nothing moves:
 * cat canvas top-left, roller + param board right column, layer details
 * bottom bar, plus the wheel reward overlay.
 */
export function SpinBoard({
  spinVisible,
  initializing,
  canvasRef,
  wheelRef,
  wheelReward,
  wheelBannerVisible,
  paramRows,
  activeParamId,
  layerRows,
  flashParamId,
  flashLayerKey,
  rollerLabel,
  rollerActiveValue,
  spinDone,
  viewUrl,
  spread = false,
}: Readonly<SpinBoardProps>) {
  const slots = useBoardRows(paramRows, activeParamId);

  const {
    showWheelOverlay,
    wheelOverlayOpacity,
    catCanvasOpacity,
    wheelPrizeName,
    wheelPrizeColor,
  } = getWheelDisplay(wheelReward, spread);

  // Spread mode gives every element its own separated region (50px gutters,
  // canvas larger than full HD) so each one can be cropped in OBS — see
  // spreadLayout.ts for the geometry shown on the test card.
  const regions = SPREAD_REGIONS;
  const catPosition = spread
    ? { left: `${regions.catCanvas.left}px`, top: `${regions.catCanvas.top}px` }
    : { left: "0px", top: "0px" };
  const wheelPosition = spread
    ? {
        left: `${regions.wheel.left}px`,
        top: `${regions.wheel.top}px`,
        width: `${regions.wheel.width}px`,
        height: `${regions.wheel.height}px`,
      }
    : { left: "0px", top: "0px", width: "750px", height: "780px" };
  const bannerPosition = spread
    ? {
        left: `${regions.wheelBanner.left}px`,
        top: `${regions.wheelBanner.top}px`,
        width: `${regions.wheelBanner.width}px`,
      }
    : { left: "0px", top: "560px", width: "750px" };
  const boardPosition = spread
    ? {
        left: `${regions.paramBoard.left}px`,
        top: `${regions.paramBoard.top}px`,
        width: `${regions.paramBoard.width}px`,
        height: `${regions.paramBoard.height}px`,
      }
    : { left: "750px", top: "20px", width: "510px", bottom: "220px" };
  const layerBarPosition = spread
    ? {
        left: `${regions.layerBar.left}px`,
        top: `${regions.layerBar.top}px`,
        width: `${regions.layerBar.width}px`,
        height: `${regions.layerBar.height}px`,
      }
    : { left: "20px", bottom: "20px", right: "20px", height: "180px" };
  const qrPosition = spread
    ? { left: `${regions.qr.left}px`, top: `${regions.qr.top}px` }
    : { left: "20px", top: "620px" };

  return (
    <SceneFade
      theme="classic"
      spinVisible={spinVisible}
      width={spread ? SPREAD_CANVAS.width : 1280}
      height={spread ? SPREAD_CANVAS.height : 1080}
    >
      {/* Keyframe colours stay literal amber: SpinBoard only renders under
          the classic theme, and var() inside keyframe text-shadows is not
          resolved consistently across browser-source engines. */}
      <style>{`
        @keyframes obs-dot-pulse {
          0%, 100% { opacity: 0.4; transform: scale(0.8); }
          50% { opacity: 1; transform: scale(1); }
        }
        @keyframes obs-done-pulse {
          0%, 100% { opacity: 0.8; text-shadow: 0 0 12px rgba(245,158,11,0.5), 0 0 24px rgba(245,158,11,0.25); }
          50% { opacity: 1; text-shadow: 0 0 20px rgba(245,158,11,0.7), 0 0 40px rgba(245,158,11,0.4); }
        }
        .obs-flap {
          display: flex; align-items: center; gap: 2px; height: 36px;
          font-family: var(--obs-font-mono); font-weight: 700;
          white-space: pre; color: #d4d4d8;
        }
        .obs-flap span {
          width: 0.94em; line-height: 1.12; text-align: center;
          background: linear-gradient(#222225 49%, #09090b 49% 53%, #161619 53%);
          border: 1px solid #2b2b30; border-radius: 4px;
          box-shadow: 0 2px 3px #0006;
        }
        .obs-flap[data-state="pending"] { opacity: 0.32; color: #71717a; }
        .obs-flap[data-state="active"] span {
          color: #fbbf24; border-color: #785716;
          animation: obs-flap-turn 640ms ease-in-out infinite;
        }
        .obs-flap[data-landing="true"] span {
          animation: obs-flap-stop 300ms cubic-bezier(.2,.72,.26,1) both;
        }
        @keyframes obs-flap-turn {
          0%, 62%, 100% { transform: perspective(90px) rotateX(0); }
          30% { transform: perspective(90px) rotateX(-90deg); }
          31% { transform: perspective(90px) rotateX(90deg); }
        }
        @keyframes obs-flap-stop {
          from { transform: perspective(90px) rotateX(90deg); color: #fbbf24; }
          64% { transform: perspective(90px) rotateX(-12deg); color: #fbbf24; }
          to { transform: perspective(90px) rotateX(0); }
        }
        @keyframes obs-row-close {
          from { height: 52px; opacity: 1; }
          40% { opacity: 0; }
          to { height: 0; opacity: 0; }
        }
        .obs-row-close { overflow: hidden; height: 0; animation: obs-row-close 280ms ease-in-out both; }
        @keyframes obs-row-flash {
          0% { background: transparent; }
          25% { background: rgba(245, 158, 11, 0.15); box-shadow: inset 0 0 20px rgba(245, 158, 11, 0.08); }
          100% { background: transparent; }
        }
        .obs-row-flash { animation: obs-row-flash 350ms ease-out; }
      `}</style>

      {showWheelOverlay && (
        <div
          className="absolute z-20 flex items-center justify-center"
          style={{
            ...wheelPosition,
            opacity: spread ? 1 : wheelOverlayOpacity,
            transition: "opacity 360ms ease",
            pointerEvents: "none",
          }}
        >
          <OBSClassicWheel ref={wheelRef} size={640} className="opacity-95" />
        </div>
      )}

      {/* ═══ Cat canvas — absolute, never moves ═══ */}
      <div
        className="absolute z-10 flex items-center justify-center"
        style={{
          ...catPosition,
          width: "750px",
          height: "780px",
          opacity: catCanvasOpacity,
          transition: "opacity 360ms ease",
        }}
      >
        <CatCanvas canvasRef={canvasRef} cssSize={720} />
      </div>

      {/* Share QR — bottom-left of the cat zone once the result is saved */}
      {spinDone && viewUrl && (
        <div className="absolute z-10" style={qrPosition}>
          <QrBadge url={viewUrl} size={180} />
        </div>
      )}

      {wheelReward.prize && (
        <div
          className="absolute z-20 flex items-center justify-center"
          style={{
            ...bannerPosition,
            opacity: wheelBannerVisible ? 1 : 0,
            transform: wheelBannerVisible
              ? "translateY(0)"
              : "translateY(10px)",
            transition: "opacity 280ms ease, transform 280ms ease",
            pointerEvents: "none",
          }}
        >
          <div
            className="flex min-w-[320px] items-center justify-center gap-3 rounded-2xl border px-5 py-3"
            style={{
              background: "rgba(12, 10, 6, 0.92)",
              borderColor: obsAccentAlpha(0.28),
              boxShadow: `0 14px 40px rgba(0,0,0,0.45), 0 0 30px ${obsAccentAlpha(0.08)}`,
            }}
          >
            <span className="text-[11px] font-bold uppercase tracking-[0.25em] text-zinc-400">
              Wheel Reward
            </span>
            <span
              className="text-2xl font-black tracking-[0.08em]"
              style={{
                color: wheelPrizeColor,
                textShadow: "0 0 18px rgba(0,0,0,0.55)",
              }}
            >
              {wheelPrizeName}
            </span>
          </div>
        </div>
      )}

      {/* ═══ LAYER DETAILS — full width bottom bar, always visible at fixed size ═══ */}
      <div
        className="absolute z-10 overflow-hidden"
        style={{
          ...layerBarPosition,
          ...OBS_PANEL_STYLE,
          // The bar is wide, so classic shades it horizontally.
          background:
            "linear-gradient(90deg, rgba(10,10,10,0.92) 0%, rgba(15,12,5,0.90) 50%, rgba(10,10,10,0.92) 100%)",
          borderRadius: "16px",
          padding: "14px 0",
        }}
      >
        <div className="flex h-full">
          {LAYER_GROUPS.map((definition) => {
            const group = definition.layerKey;
            const label = definition.groupLabel;
            const rows = layerRows[group];
            const flexWeight =
              definition.compoundMode === "tortieParts" ? 2 : 1;
            return (
              <div
                key={group}
                className="flex flex-col overflow-hidden px-5"
                style={{ flex: `${flexWeight} 1 0`, minWidth: 0 }}
              >
                <div className="mb-2 text-[11px] font-bold uppercase tracking-[0.2em] text-zinc-400">
                  {label}
                </div>
                <div className="flex-1 overflow-hidden">
                  {rows.map((row, i) => {
                    const layerKey = `${group}-${i}`;
                    const isFlashing = flashLayerKey === layerKey;
                    return (
                      <div
                        key={layerKey}
                        className={cn(
                          "flex items-center border-l-2 py-1 pl-3",
                          isFlashing && "obs-row-flash",
                        )}
                        style={{
                          borderColor: LAYER_ROW_BORDER_COLOR[row.status],
                        }}
                      >
                        <span
                          className={cn(
                            "w-[80px] shrink-0 text-sm",
                            LAYER_ROW_LABEL_CLASS[row.status],
                          )}
                        >
                          {row.label}
                        </span>
                        <span
                          className={cn(
                            "truncate font-mono text-sm font-bold",
                            LAYER_ROW_VALUE_CLASS[row.status],
                          )}
                        >
                          {row.value}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* ═══ RIGHT COLUMN: Roller + Param board — always leaves room for bottom bar ═══ */}
      <div
        className="absolute flex flex-col overflow-hidden"
        style={{
          ...boardPosition,
          ...OBS_PANEL_STYLE,
        }}
      >
        {/* Roller — current spinning param */}
        <div
          style={{
            height: "100px",
            borderBottom: `1px solid ${obsAccentAlpha(0.1)}`,
            padding: "20px 28px",
          }}
        >
          <RollerStatus
            rollerLabel={rollerLabel}
            rollerActiveValue={rollerActiveValue}
            spinDone={spinDone}
          />
        </div>

        {/* Param board — all slots, always visible */}
        <div className="flex-1 overflow-hidden" style={{ padding: "12px 0" }}>
          {slots.map((slot) => {
            const { def, row, status, isNone, landing } = slot;
            if (!row || (isNone && !landing)) return null;
            const isActive = status === "active";
            const isPending = status === "pending";
            const isFlashing = flashParamId === def.id;

            return (
              <div
                key={def.id}
                className={cn(
                  "flex items-center transition-colors duration-150",
                  isNone && "obs-row-close",
                  isFlashing && "obs-row-flash",
                )}
                style={{
                  height: isNone ? undefined : 52,
                  paddingInline: 24,
                  borderLeft: boardRowBorderLeft(isActive, isPending),
                  background: isActive ? obsAccentAlpha(0.05) : "transparent",
                }}
              >
                <span
                  className={cn(
                    "w-[130px] shrink-0 text-sm font-bold uppercase tracking-wide",
                    boardRowLabelClass(isActive, isPending),
                  )}
                >
                  {def.label}
                </span>

                <div className="flex-1 overflow-hidden">
                  <FlapValue slot={slot} />
                </div>
              </div>
            );
          })}
          {showWheelOverlay && (
            <div
              className="mt-2 flex items-center border-t pt-3 transition-all duration-200"
              style={{
                marginInline: "24px",
                paddingInline: "0px",
                borderColor: obsAccentAlpha(0.12),
              }}
            >
              <span
                className={cn(
                  "w-[130px] shrink-0 text-sm font-bold uppercase tracking-wide",
                  wheelReward.status === "spinning"
                    ? "text-amber-400"
                    : "text-zinc-400",
                )}
              >
                Wheel Reward
              </span>
              <div className="flex-1 overflow-hidden">
                <span
                  className={cn(
                    "block truncate font-mono text-xl font-bold text-white",
                  )}
                  style={{
                    color:
                      wheelReward.status === "settled"
                        ? wheelPrizeColor
                        : undefined,
                  }}
                >
                  {wheelPrizeName}
                </span>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Loading */}
      {initializing && (
        <div className="absolute inset-0 flex items-center justify-center">
          <div className="flex items-center gap-3 bg-black/90 px-6 py-4 rounded-lg">
            <Loader2 className="size-5 animate-spin text-amber-500" />
            <span className="text-sm text-zinc-400">Loading…</span>
          </div>
        </div>
      )}
    </SceneFade>
  );
}
