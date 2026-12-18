import type { ReactNode } from "react";

type PageIntroProps = {
  description?: ReactNode;
  actions?: ReactNode;
  className?: string;
  as?: "div" | "header";
};

export function PageIntro({ description, actions, className, as: Container = "div" }: PageIntroProps) {
  const classNames = ["page-intro", className].filter(Boolean).join(" ");
  return <Container className={classNames}>
    {description !== undefined && <div className="page-intro-description">{description}</div>}
    {actions !== undefined && <div className="page-intro-actions">{actions}</div>}
  </Container>;
}
