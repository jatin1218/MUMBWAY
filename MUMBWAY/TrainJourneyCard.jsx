import React, { useState } from "react";
import {
  TrainFront,
  Route as RouteIcon,
  Radio,
  ChevronDown,
  ChevronUp,
} from "lucide-react";
import { formatDuration } from "./tracking";

export default function TrainJourneyCard({
  journey,
  active = false,
  onLiveTrack,
  departureLabel = "",
  arrivalLabel = "",
}) {
  const [expanded, setExpanded] = useState(false);
  const [showFull, setShowFull] = useState(false);

  if (!journey) return null;

  const isSegment =
    journey.fullStops?.length > journey.stops?.length &&
    journey.segmentStartIdx >= 0;
  const displayStops =
    isSegment && !showFull ? journey.stops : journey.fullStops || journey.stops || [];
  const baseIdx = isSegment && !showFull ? journey.segmentStartIdx : 0;

  const haltsText = `${journey.halts} halt${journey.halts === 1 ? "" : "s"}`;
  const distText =
    journey.distance !== null && Number.isFinite(journey.distance)
      ? `${journey.distance.toFixed(1)} km`
      : "";
  const belowLine = [haltsText, distText].filter(Boolean).join(" · ");
  const clsKey = journey.classification?.key || "slow";
  const clsLabel = journey.classification?.label || "Slow";

  return (
    <article
      className={"tjc" + (active ? " is-active" : "")}
      data-train={journey.number}
      aria-label={`Train ${journey.number} ${journey.serviceName}`}
    >
      <div className="tjc-head">
        <div className="tjc-id">
          <span className="tjc-icon" aria-hidden="true">
            <TrainFront />
          </span>
          <div className="tjc-title">
            <strong>{journey.number}</strong>
            <span className="tjc-service">{journey.serviceName}</span>
          </div>
        </div>
        <div className="tjc-badges">
          <span className="tjc-badge line">{journey.line}</span>
          <span className={"tjc-badge speed is-" + clsKey}>{clsLabel}</span>
        </div>
      </div>

      <div className="tjc-body">
        <div className="tjc-end is-from">
          <strong className="tjc-time">{journey.departureTime || "—"}</strong>
          <span className="tjc-station">{journey.fromName}</span>
          <small className="tjc-sub">
            {journey.fromCode}
            {departureLabel ? ` · ${departureLabel}` : ""}
          </small>
        </div>

        <div className="tjc-mid" aria-label={`Duration ${formatDuration(journey.duration)}, ${belowLine}`}>
          <span className="tjc-duration">{formatDuration(journey.duration)}</span>
          <div className="tjc-rail" aria-hidden="true">
            <i className="tjc-dot start" />
            <span className="tjc-line" />
            <i className="tjc-dot end" />
          </div>
          <span className="tjc-meta">{belowLine}</span>
        </div>

        <div className="tjc-end is-to">
          <strong className="tjc-time">
            {journey.arrivalTime || "—"}
            {journey.dayCrossed && <em className="tjc-day">+1d</em>}
          </strong>
          <span className="tjc-station">{journey.toName}</span>
          <small className="tjc-sub">
            {journey.toCode}
            {arrivalLabel ? ` · ${arrivalLabel}` : ""}
          </small>
        </div>
      </div>

      <div className="tjc-actions">
        <button
          type="button"
          className={"tjc-btn route" + (expanded ? " open" : "")}
          aria-expanded={expanded}
          onClick={() => setExpanded((v) => !v)}
        >
          <RouteIcon aria-hidden="true" />
          <span>View Route</span>
          {expanded ? <ChevronUp aria-hidden="true" /> : <ChevronDown aria-hidden="true" />}
        </button>
        <button
          type="button"
          className="tjc-btn track"
          onClick={() => onLiveTrack?.(journey)}
        >
          <Radio aria-hidden="true" />
          <span>Live Tracking</span>
        </button>
      </div>

      {expanded && (
        <div className="tjc-pattern">
          <div className="tjc-pattern-head">
            <div className="tjc-pattern-stats">
              <span>
                <strong>{journey.halts}</strong> halts
              </span>
              <span>·</span>
              <span>
                <strong>{journey.skipped}</strong> skipped
              </span>
              {journey.skipped > 0 && (
                <>
                  <span>·</span>
                  <span>Includes pass-through stations</span>
                </>
              )}
            </div>
            {isSegment && (
              <div className="tjc-pattern-toggle" role="group" aria-label="Stopping pattern scope">
                <button
                  type="button"
                  className={!showFull ? "active" : ""}
                  onClick={() => setShowFull(false)}
                >
                  Segment ({journey.stops.length})
                </button>
                <button
                  type="button"
                  className={showFull ? "active" : ""}
                  onClick={() => setShowFull(true)}
                >
                  Full ({journey.fullStops.length})
                </button>
              </div>
            )}
          </div>

          <div className="tjc-stops">
            {displayStops.map((s, i) => {
              const absIdx = baseIdx + i;
              const isBoard = isSegment && absIdx === journey.segmentStartIdx;
              const isAlight = isSegment && absIdx === journey.segmentEndIdx;
              const inSegment =
                !isSegment ||
                (absIdx >= journey.segmentStartIdx && absIdx <= journey.segmentEndIdx);
              const tLabel = s.halt
                ? s.arrival && s.departure && s.arrival !== s.departure
                  ? `${s.arrival} / ${s.departure}`
                  : s.departure || s.arrival || ""
                : "";
              return (
                <div
                  key={`${s.code}-${absIdx}`}
                  className={
                    "tjc-stop" +
                    (!s.halt ? " is-skip" : "") +
                    (isBoard || isAlight ? " is-endpoint" : "") +
                    (!inSegment ? " is-outside" : "")
                  }
                >
                  <div className="tjc-stop-main">
                    <strong>{s.name}</strong>
                    <em className="tjc-code">{s.code}</em>
                    {!s.halt && <span className="tjc-pill skip">Skip</span>}
                    {isBoard && <span className="tjc-pill end">Board</span>}
                    {isAlight && <span className="tjc-pill end">Alight</span>}
                  </div>
                  <div className="tjc-stop-side">
                    {tLabel && <b>{tLabel}</b>}
                    {Number.isFinite(s.distance) && (
                      <small>{s.distance.toFixed(1)} km</small>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
          <small className="tjc-note">
            Stopping pattern derived from{" "}
            {journey.isSample ? "RailRadar sample timetable" : "archived Mumbai Data Atlas timetable"}{" "}
            and dataset line segments.
          </small>
        </div>
      )}
    </article>
  );
}
