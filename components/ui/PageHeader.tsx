"use client";

type Props = {
  title: string;
  subtitle?: string;
  /** Short mono uppercase tag above the title, e.g. "Incident register". */
  eyebrow?: string;
  actions?: React.ReactNode;
  meta?: React.ReactNode;
};

export default function PageHeader({ title, subtitle, eyebrow, actions, meta }: Props) {
  return (
    <header className="page-heading">
      <div className="page-heading-copy">
        {eyebrow && <p className="mono-tag page-eyebrow">{eyebrow}</p>}
        <h1>{title}</h1>
        {subtitle && <p>{subtitle}</p>}
        {meta && <div className="page-heading-meta">{meta}</div>}
      </div>
      {actions && <div className="page-heading-actions">{actions}</div>}
    </header>
  );
}
