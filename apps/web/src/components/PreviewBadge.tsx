import type { DecisionPreview, ImpactArrow } from '@emperor-sim/sim-core';

const ARROW_SYMBOL: Record<ImpactArrow, string> = {
  up2: '↑↑',
  up: '↑',
  flat: '—',
  down: '↓',
  down2: '↓↓',
};

const CONFIDENCE_LABEL = {
  high: '高',
  medium: '中',
  low: '低',
} as const;

export function PreviewBadge({ preview }: { preview: DecisionPreview }) {
  return (
    <div className="preview-badge">
      <span>
        <strong>皇权耗：</strong>
        {preview.imperialPowerCost}
      </span>
      {preview.indicators.map((ind) => {
        const cls =
          ind.arrow === 'up2' || ind.arrow === 'up'
            ? 'preview-up'
            : ind.arrow === 'down2' || ind.arrow === 'down'
              ? 'preview-down'
              : 'preview-flat';
        return (
          <span key={ind.key} className={cls}>
            {ind.label} {ARROW_SYMBOL[ind.arrow]}
          </span>
        );
      })}
      <span className="pill">可信度：{CONFIDENCE_LABEL[preview.confidence]}</span>
      {preview.notes.length > 0 && (
        <span style={{ color: 'var(--ink-muted)', fontSize: 11 }}>{preview.notes[0]}</span>
      )}
    </div>
  );
}
