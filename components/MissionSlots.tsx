/**
 * The three active missions, drawn for the pause menu (a list with live progress), the
 * game-over summary (readable pills: what this run completed and what replaced it, plus a small
 * Skip on unfinished ones) and the cramped name-entry form (one line, only when something was
 * completed). One component, so the places stay in step.
 */
import type { CSSProperties } from "react";
import type { MissionRow } from "@/hooks/missionRun";
import { GlassButton } from "./ui/GlassButton";
import { color, font, radius, text } from "./ui/tokens";

interface MissionSlotsProps {
  rows: readonly MissionRow[];
  /** `list` for the pause menu, `compact` for the game-over summary, `oneLine` for the name-entry form. */
  variant: "list" | "compact" | "oneLine";
  /** Offers a Skip on each unfinished mission (compact variant only); omit when no skip is on offer. */
  onSkip?: (slot: number) => void;
  /** Dims and disables the Skip buttons (the screen's input lockout). */
  skipDisabled?: boolean;
}

const progressText = (row: MissionRow): string => `${row.progress} / ${row.target}`;

/** "Land a backflip, 1 of 2" or "..., completed": the readable name of a row, for assistive tech. */
const rowLabel = (row: MissionRow): string =>
  row.done ? `${row.title}, completed` : `${row.title}, ${row.progress} of ${row.target}`;

const mono: CSSProperties = { fontFamily: font.mono, fontSize: "0.72rem", fontWeight: 700, whiteSpace: "nowrap", flexShrink: 0 };

/** Thin fill bar; the value is also announced through `role="progressbar"`. */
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

/** Titles wrap onto a second line instead of being cut, so they stay readable on a small phone. */
function ListRow({ row }: { row: MissionRow }) {
  return (
    <li style={{ display: "flex", flexDirection: "column", gap: 3, listStyle: "none" }} aria-label={rowLabel(row)}>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "baseline" }}>
        <span style={{ ...text.body, fontSize: "0.85rem", lineHeight: 1.2, color: row.done ? color.success : color.ink }}>
          {row.done && <span aria-hidden="true">✓ </span>}
          {row.title}
        </span>
        <span style={{ ...mono, color: row.done ? color.success : color.muted }}>{progressText(row)}</span>
      </div>
      <ProgressBar row={row} />
    </li>
  );
}

interface PillProps {
  row: MissionRow;
  onSkip?: (slot: number) => void;
  skipDisabled?: boolean;
}

/** One mission as a pill. Completed: the title and what comes next. Unfinished: title, progress, and Skip when on offer. */
function Pill({ row, onSkip, skipDisabled }: PillProps) {
  return (
    <li
      aria-label={rowLabel(row)}
      style={{
        listStyle: "none",
        display: "flex",
        alignItems: "center",
        gap: 6,
        maxWidth: "100%",
        boxSizing: "border-box",
        padding: "3px 8px",
        borderRadius: radius.sm,
        background: row.done ? color.successBg : "rgba(255,255,255,0.7)",
        border: `1px solid ${row.done ? "rgba(21,128,61,0.35)" : "rgba(30,41,59,0.12)"}`,
        fontFamily: font.ui,
        fontSize: "0.75rem",
        fontWeight: 700,
        lineHeight: 1.25,
        color: row.done ? color.success : color.body,
      }}
    >
      <span>
        {row.done && <span aria-hidden="true">✓ </span>}
        {row.title}
        {row.done && row.replacedBy && (
          <span style={{ display: "block", color: color.muted, fontWeight: 600 }}>Next: {row.replacedBy}</span>
        )}
      </span>
      {!row.done && <span style={{ ...mono, color: color.muted }}>{progressText(row)}</span>}
      {!row.done && onSkip && (
        <GlassButton
          variant="quiet"
          disabled={skipDisabled}
          // The game-over screen restarts on any tap; Skip must not
          onClick={(e) => {
            e.stopPropagation();
            onSkip(row.slot);
          }}
          aria-label={`Skip mission: ${row.title}`}
          style={{ height: 28, padding: "0 6px", fontSize: "0.7rem", flexShrink: 0 }}
        >
          Skip
        </GlassButton>
      )}
    </li>
  );
}

/**
 * Renders nothing when there are no rows (before the saved missions load, or an unranked run),
 * and for `oneLine` when no mission was completed.
 * @param props - Rows to draw, the variant, and the optional skip handler.
 * @example
 * <MissionSlots rows={missions.rows} variant="list" />
 * <MissionSlots rows={result.rows} variant="compact" onSkip={missions.skip} />
 */
export function MissionSlots({ rows, variant, onSkip, skipDisabled }: MissionSlotsProps) {
  if (rows.length === 0) return null;
  if (variant === "oneLine") {
    const completed = rows.filter((row) => row.done).length;
    if (completed === 0) return null;
    return (
      <p style={{ ...text.label, textTransform: "none", letterSpacing: "0.02em", color: color.success }}>
        <span aria-hidden="true">✓ </span>
        {completed} {completed === 1 ? "mission" : "missions"} completed
      </p>
    );
  }
  if (variant === "compact") {
    return (
      <ul
        aria-label="Missions"
        style={{
          display: "flex",
          flexWrap: "wrap",
          justifyContent: "center",
          gap: 6,
          margin: 0,
          padding: 0,
          maxWidth: "min(540px, calc(100vw - 96px))",
        }}
      >
        {rows.map((row) => (
          <Pill key={row.id} row={row} onSkip={onSkip} skipDisabled={skipDisabled} />
        ))}
      </ul>
    );
  }
  // Shrinks with the screen (the pause menu keeps menu and missions side by side)
  return (
    <section aria-label="Missions" style={{ flex: "1 1 150px", maxWidth: 250, minWidth: 0, display: "flex", flexDirection: "column", gap: 6 }}>
      <p style={text.label}>Missions</p>
      <ul style={{ display: "flex", flexDirection: "column", gap: 6, margin: 0, padding: 0 }}>
        {rows.map((row) => (
          <ListRow key={row.id} row={row} />
        ))}
      </ul>
    </section>
  );
}
