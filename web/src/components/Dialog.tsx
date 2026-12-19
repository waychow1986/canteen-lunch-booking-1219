import { useEffect, useId, useRef, type ReactNode } from 'react';

/** 模态对话框：role=dialog，可访问名称默认取标题；Esc 关闭；打开时聚焦到对话框。 */
export function Dialog({ title, label, onClose, children }: { title: ReactNode; label?: string; onClose: () => void; children: ReactNode }) {
  const id = useId();
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    const first = ref.current?.querySelector<HTMLElement>('input:not([disabled]), select:not([disabled]), button');
    (first ?? ref.current)?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      prev?.focus?.();
    };
  }, [onClose]);
  return (
    <div className="mask" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="dialog" role="dialog" aria-modal="true" {...(label ? { 'aria-label': label } : { 'aria-labelledby': id })} ref={ref} tabIndex={-1}>
        <h2 id={id}>{title}</h2>
        {children}
      </div>
    </div>
  );
}

export function Spicy({ short = false }: { short?: boolean }) {
  return <span className="tag spicy">{short ? '辣' : '🌶 辣'}</span>;
}
