/**
 * Per-row buttons used on every editable table in the Budget module:
 * + adds a blank line right below this one, the copy icon duplicates the row, × removes it.
 * Plain buttons (no hooks), so it works in client and server components.
 */
type Props = {
  /** What the row is, for screen readers and tooltips: "line", "tower", "split". */
  noun?: string;
  /** Row name, e.g. the category, added to the remove label. */
  name?: string;
  onAdd?: () => void;
  onDuplicate?: () => void;
  onRemove?: () => void;
  /** Shown as the remove button's tooltip when removing is not allowed here. */
  removeBlockedReason?: string;
  disabled?: boolean;
};

export function RowActions({ noun = "line", name, onAdd, onDuplicate, onRemove, removeBlockedReason, disabled }: Props) {
  return (
    <div className="row-acts">
      {onAdd && (
        <button type="button" className="row-act" disabled={disabled} onClick={onAdd} aria-label={`Add ${noun} below`} title={`Add ${noun} below`}>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
        </button>
      )}
      {onDuplicate && (
        <button type="button" className="row-act" disabled={disabled} onClick={onDuplicate} aria-label={`Duplicate ${noun}`} title={`Duplicate ${noun}`}>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden="true"><rect x="8" y="8" width="12" height="12" rx="2" /><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" /></svg>
        </button>
      )}
      {(onRemove || removeBlockedReason) && (
        <button type="button" className="row-act del" disabled={disabled || !onRemove} onClick={onRemove}
          aria-label={`Remove ${noun}${name ? ` ${name}` : ""}`} title={onRemove ? `Remove ${noun}` : removeBlockedReason}>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
        </button>
      )}
    </div>
  );
}

/** Insert `item` into a copy of `list` right after index `i`. */
export function insertAfter<T>(list: T[], i: number, item: T): T[] {
  const next = list.slice();
  next.splice(i + 1, 0, item);
  return next;
}
