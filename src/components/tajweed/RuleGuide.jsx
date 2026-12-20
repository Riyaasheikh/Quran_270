import React from "react";
import { RiCloseLine } from "@remixicon/react";
import { GUIDE, LEGEND_GROUPS } from "./tajweedRules";
import "./tajweed.css";

/**
 * Explains one tajweed rule group: what it is, how to pronounce it, how long,
 * with a short example. Opens when the user clicks a rule button.
 */
const RuleGuide = ({ groupId, wordCount = 0, highlighted = false, onToggleHighlight, onClose }) => {
  const guide = GUIDE[groupId];
  const group = LEGEND_GROUPS.find((g) => g.id === groupId);
  if (!guide || !group) return null;

  const canHighlight = group.classes.length > 0;

  return (
    <section
      className="theme-card theme-card-static mt-6 p-5 sm:p-6 text-sm theme-text"
      aria-label={`${guide.title} guide`}
    >
      <div className="flex items-start justify-between gap-3 mb-3">
        <div>
          <h2 className="text-lg font-extrabold flex items-center gap-2">
            <span className={`tj-dot ${group.dot}`} />
            {guide.title}
          </h2>
          <p dir="rtl" lang="ar" className="font-quran text-xl theme-gold mt-1 text-right">
            {guide.arabic}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="theme-button-ghost !min-h-[2rem] !px-2.5 text-xs cursor-pointer shrink-0"
          aria-label="Close guide"
        >
          <RiCloseLine size={16} />
          <span>Close</span>
        </button>
      </div>

      <p className="theme-muted mb-4">{guide.intro}</p>

      {canHighlight && (
        <button
          type="button"
          onClick={onToggleHighlight}
          disabled={wordCount === 0}
          className="theme-button-outline !min-h-[2.25rem] !px-4 !rounded-full text-xs cursor-pointer mb-5 disabled:opacity-50"
        >
          {wordCount === 0
            ? "No words with this rule in this verse"
            : highlighted
            ? "Remove highlight"
            : `Highlight ${wordCount} word${wordCount > 1 ? "s" : ""} in this verse`}
        </button>
      )}

      <div className="space-y-4">
        {guide.types.map((t) => (
          <article key={t.name} className="rounded-xl border border-theme bg-theme-soft p-4">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
              <h3 className="font-bold">{t.name}</h3>
              {t.counts && <span className="theme-badge">{t.counts}</span>}
            </div>

            {t.when && (
              <p className="theme-muted mb-2">
                <strong className="theme-text">When: </strong>
                {t.when}
              </p>
            )}

            <p className="font-semibold mb-1">How to pronounce it</p>
            <ol className="list-decimal ps-5 space-y-1 theme-muted">
              {t.how.map((step, i) => (
                <li key={i}>{step}</li>
              ))}
            </ol>

            {t.example && (
              <div className="mt-3 rounded-lg border border-theme p-3 text-center">
                <p dir="rtl" lang="ar" className="font-quran text-3xl leading-[1.8]">
                  {t.example.ar}
                </p>
                <p className="text-xs theme-muted mt-1">{t.example.note}</p>
              </div>
            )}
          </article>
        ))}
      </div>

      {guide.tips?.length > 0 && (
        <div className="mt-5">
          <p className="font-semibold mb-1">Tips</p>
          <ul className="list-disc ps-5 space-y-1 theme-muted">
            {guide.tips.map((tip, i) => (
              <li key={i}>{tip}</li>
            ))}
          </ul>
        </div>
      )}

      {guide.mistakes?.length > 0 && (
        <div className="mt-4">
          <p className="font-semibold mb-1">Common mistakes</p>
          <ul className="list-disc ps-5 space-y-1 text-amber-600">
            {guide.mistakes.map((m, i) => (
              <li key={i}>{m}</li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
};

export default RuleGuide;