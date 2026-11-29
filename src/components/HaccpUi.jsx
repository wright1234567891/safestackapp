import React, { useId } from "react";
import { FaArrowLeft, FaShieldAlt } from "react-icons/fa";
import "./HaccpWorkspace.css";

export function Field({ label, children, hint, wide = false }) {
  const id = useId(),
    isControl =
      React.isValidElement(children) &&
      ["input", "select", "textarea"].includes(children.type);
  return (
    <div className={`hc-field${wide ? " hc-wide" : ""}`}>
      {isControl ? <label htmlFor={id}>{label}</label> : <span>{label}</span>}
      {isControl
        ? React.cloneElement(children, {
            id,
            "aria-describedby": hint ? `${id}-hint` : undefined,
          })
        : children}
      {hint && <small id={`${id}-hint`}>{hint}</small>}
    </div>
  );
}
export function Badge({ tone = "neutral", children }) {
  return <span className={`hc-badge hc-${tone}`}>{children}</span>;
}
export function Notice({ tone = "info", children }) {
  return children ? (
    <div
      className={`hc-notice hc-${tone}`}
      role={tone === "bad" ? "alert" : "status"}
    >
      {children}
    </div>
  ) : null;
}
export function Header({ eyebrow, title, description, goBack, children }) {
  return (
    <header className="hc-header">
      <div>
        {goBack && (
          <button className="hc-back" onClick={goBack}>
            <FaArrowLeft /> Overview
          </button>
        )}
        <p className="hc-eyebrow">
          <FaShieldAlt aria-hidden="true" /> {eyebrow}
        </p>
        <h1>{title}</h1>
        <p className="hc-muted">{description}</p>
      </div>
      <div className="hc-actions">{children}</div>
    </header>
  );
}
