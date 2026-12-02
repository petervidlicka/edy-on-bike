/**
 * The three active missions, drawn the same way on the pause menu (a list with live progress
 * and a quiet Skip) and the game-over screen (one compact row of chips showing what this run
 * completed and what replaced it). One component, so both places stay in step.
 */
import type { CSSProperties } from "react";
import type { MissionRow } from "@/hooks/missionRun";
import { GlassButton } from "./ui/GlassButton";
import { color, font, radius, text } from "./ui/tokens";

interface MissionSlotsProps {
  rows: readonly MissionRow[];
  /** `list` for the pause menu, `compact` for the cramped game-over screen. */
  variant: "list" | "compact";
  /** Offers a Skip next to each unfinished mission (list variant only). */
  onSkip?: (slot: number) => void;
}

const progressText = (row: MissionRow): string => `${row.progress} / ${row.target}`;

/** "Land a backflip, 1 of 2" or "..., completed": the readable name of a row, for assistive tech. */
const rowLabel = (row: MissionRow): string =>
  row.done ? `${row.title}, completed` : `${row.title}, ${row.progress} of ${row.target}`;

const mono: CSSProperties = { fontFamily: font.mono, fontSize: "0.72rem", fontWeight: 700, whiteSpace: "nowrap" };
const ellipsis: CSSProperties = { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", minWidth: 0 };

/** Thin fill bar; the percentage is also announced through `role="progressbar"`. */
function ProgressBar({ row }: { row: MissionRow }) {
  const pct = row.target > 0 ? (row.progress / row.target) * 100 : 0;
  return (
    <div
      role="progressbar"
      aria-label={row.title}
      aria-valuemin={0}
      aria-valuemax={row.target}
      aria-valuenow={row.progress}
      style={{ height: 4, borderRadius: 2, background: "rgba(30,41,59,0.15)", overflow: "hidden" }}
    >
      <div style={{ height: "100%", width: `${pct}%`, borderRadius: 2, background: row.done ? color.success : color.navy }} />
    </div>
  );
}

function ListRow({ row, onSkip }: { row: MissionRow; onSkip?: (slot: number) => void }) {
  return (
    <li style={{ display: "flex", alignItems: "center", gap: 8, listStyle: "none" }} aria-label={rowLabel(row)}>
      <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 3 }}>
        <div style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "baseline" }}>
          <span style={{ ...text.body, fontSize: "0.9rem", ...ellipsis, color: row.done ? color.success : color.ink }}>
            {row.done && <span aria-hidden="true">✓ </span>}
            {row.title}
          </span>
          <span style={{ ...mono, color: row.done ? color.success : color.muted }}>{progressText(row)}</span>
        </div>
        <ProgressBar row={row} />
      </div>
      {onSkip && !row.done && (
        <GlassButton variant="quiet" onClick={() => onSkip(row.slot)} aria-label={`Skip mission: ${row.title}`}>
          Skip
        </GlassButton>
      )}
    </li>
  );
}

function Chip({ row }: { row: MissionRow }) {
  return (
    <li
      aria-label={rowLabel(row)}
      style={{
        listStyle: "none",
        flex: "1 1 150px",
        minWidth: 0,
        boxSizing: "border-box",
        padding: "3px 8px",
        borderRadius: radius.sm,
        background: row.done ? color.successBg : "rgba(255,255,255,0.7)",
        border: `1px solid ${row.done ? "rgba(21,128,61,0.35)" : "rgba(30,41,59,0.12)"}`,
        fontFamily: font.ui,
        fontSize: "0.72rem",
        fontWeight: 700,
        lineHeight: 1.25,
        color: row.done ? color.success : color.body,
      }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", gap: 6 }}>
        <span style={ellipsis}>{row.title}</span>
        <span style={mono}>{row.done ? "✓" : progressText(row)}</span>
      </div>
      {row.done && row.replacedBy && <div style={{ ...ellipsis, color: color.muted, fontWeight: 600 }}>Next: {row.replacedBy}</div>}
    </li>
  );
}

/**
 * Renders nothing when there are no rows (before the saved missions load, or an unranked run).
 * @param props - Rows to draw, the variant, and an optional skip handler.
 * @example
 * <MissionSlots rows={missions.rows} variant="list" onSkip={missions.skip} />
 */
export function MissionSlots({ rows, variant, onSkip }: MissionSlotsProps) {
  if (rows.length === 0) return null;
  if (variant === "compact") {
    return (
      <ul
        aria-label="Missions"
        style={{ display: "flex", flexWrap: "wrap", gap: 6, margin: 0, padding: 0, width: "min(540px, calc(100vw - 96px))" }}
      >
        {rows.map((row) => <Chip key={row.id} row={row} />)}
      </ul>
    );
  }
  return (
    <section aria-label="Missions" style={{ display: "flex", flexDirection: "column", gap: 4, width: "min(250px, 90vw)" }}>
      <p style={text.label}>Missions</p>
      <ul style={{ display: "flex", flexDirection: "column", gap: 2, margin: 0, padding: 0 }}>
        {rows.map((row) => <ListRow key={row.id} row={row} onSkip={onSkip} />)}
      </ul>
    </section>
  );
}
