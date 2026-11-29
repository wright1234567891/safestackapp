import { useEffect, useRef, useState } from "react";
import {
  FiArrowRight,
  FiChevronRight,
  FiGrid,
  FiLogOut,
  FiMapPin,
  FiMenu,
  FiSearch,
  FiX,
} from "react-icons/fi";
import Brand from "./Brand";

const groups = [
  {
    label: "Daily operations",
    keys: ["checklists", "temp", "fridgeLog", "cleaning", "cooking"],
  },
  {
    label: "Kitchen & stock",
    keys: ["production", "goodsIn", "stock", "preOrders", "wasteLog", "dishes"],
  },
  {
    label: "People & guidance",
    keys: ["myRota", "training", "howto", "staff"],
  },
  {
    label: "Management",
    keys: ["reports", "haccpDashboard", "ccp", "equipment", "admin"],
  },
];

export default function AppShell({
  user,
  siteLabel,
  activeSection,
  sections,
  onNavigate,
  onChangeSite,
  onLogout,
  openingLocked,
  allowedBeforeOpening,
  children,
}) {
  const [search, setSearch] = useState("");
  const [menuOpen, setMenuOpen] = useState(false);
  const dialog = useRef(null);
  const menuButton = useRef(null);
  const current =
    sections.find((s) => s.key === activeSection)?.label || "Overview";
  const initials = (user?.name || "Staff")
    .split(" ")
    .map((part) => part[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();
  const date = new Intl.DateTimeFormat("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    timeZone: "Europe/London",
  }).format(new Date());

  useEffect(() => {
    if (menuOpen) dialog.current?.showModal();
    else if (dialog.current?.open) dialog.current.close();
  }, [menuOpen]);
  useEffect(() => {
    document.title = current + " · SafeStack";
  }, [current]);
  const navigate = (key) => {
    onNavigate(key);
    setMenuOpen(false);
  };
  const filtered = sections.filter(
    (s) =>
      (!openingLocked || allowedBeforeOpening.includes(s.key)) &&
      s.label.toLowerCase().includes(search.toLowerCase()),
  );
  const renderNav = (mobile = false) => (
    <>
      <label className="ss-nav-search">
        <FiSearch aria-hidden="true" />
        <input
          type="search"
          aria-label={mobile ? "Find a tool in menu" : "Find a tool"}
          placeholder="Find a tool…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </label>
      <nav aria-label={mobile ? "Mobile navigation" : "Main navigation"}>
        {filtered
          .filter((s) => s.key === "dashboard")
          .map((s) => (
            <button
              key={s.key}
              className={"ss-nav-item " + (!activeSection ? "is-active" : "")}
              aria-current={!activeSection ? "page" : undefined}
              onClick={() => navigate(s.key)}
            >
              {s.icon}
              <span>Overview</span>
            </button>
          ))}
        {groups.map((group) => {
          const rows = filtered
            .filter((s) => group.keys.includes(s.key))
            .sort(
              (a, b) => group.keys.indexOf(a.key) - group.keys.indexOf(b.key),
            );
          return rows.length ? (
            <div className="ss-nav-group" key={group.label}>
              <p>{group.label}</p>
              {rows.map((s) => (
                <button
                  key={s.key}
                  className={
                    "ss-nav-item " +
                    (activeSection === s.key ? "is-active" : "")
                  }
                  aria-current={activeSection === s.key ? "page" : undefined}
                  onClick={() => navigate(s.key)}
                >
                  {s.icon}
                  <span>{s.label}</span>
                  {activeSection === s.key && (
                    <span className="ss-active-dot" />
                  )}
                </button>
              ))}
            </div>
          ) : null;
        })}
        {!filtered.length && (
          <p className="ss-nav-empty">No tools match “{search}”.</p>
        )}
      </nav>
    </>
  );
  const userCard = (
    <div className="ss-sidebar-user">
      <span className="ss-avatar">{initials}</span>
      <span>
        <strong>{user?.name || "Staff"}</strong>
        <small>{user?.role || "Staff"}</small>
      </span>
      <button className="ss-icon-btn" aria-label="Sign out" onClick={onLogout}>
        <FiLogOut />
      </button>
    </div>
  );

  return (
    <div className="ss-shell">
      <a href="#main-content" className="ss-skip">
        Skip to content
      </a>
      <aside className="ss-sidebar">
        <div className="ss-sidebar-brand">
          <Brand />
        </div>
        <button className="ss-venue-switch" onClick={onChangeSite}>
          <span className="ss-venue-icon">
            <FiMapPin />
          </span>
          <span>
            <small>YOUR VENUE</small>
            <strong>{siteLabel}</strong>
          </span>
          <FiChevronRight />
        </button>
        <div className="ss-sidebar-scroll">{renderNav()}</div>
        {userCard}
      </aside>
      <div className="ss-workspace">
        <header className="ss-topbar">
          <button
            ref={menuButton}
            className="ss-icon-btn ss-mobile-menu"
            onClick={() => setMenuOpen(true)}
            aria-label="Open navigation"
            aria-haspopup="dialog"
          >
            <FiMenu />
          </button>
          <div className="ss-breadcrumb">
            <span>Workspace</span>
            <FiChevronRight />
            <strong>{current}</strong>
          </div>
          <div className="ss-topbar-right">
            <span className="ss-topbar-date">{date}</span>
            <button
              className="ss-btn ss-btn-primary ss-topbar-action"
              onClick={() => navigate("checklists")}
            >
              Record a check <FiArrowRight />
            </button>
            <span className="ss-avatar ss-topbar-avatar" title={user?.name}>
              {initials}
            </span>
          </div>
        </header>
        <main id="main-content" className="ss-main" tabIndex="-1">
          {children}
        </main>
        <footer className="ss-workspace-footer">
          <span>SafeStack</span> A little more peace of mind.
        </footer>
      </div>
      <nav className="ss-bottom-nav" aria-label="Quick navigation">
        <button
          onClick={() => navigate("dashboard")}
          aria-current={!activeSection ? "page" : undefined}
        >
          <FiGrid />
          <span>Overview</span>
        </button>
        {["checklists", "temp"].map((key) => {
          const section = sections.find((s) => s.key === key);
          return (
            <button
              key={key}
              onClick={() => navigate(key)}
              disabled={openingLocked && !allowedBeforeOpening.includes(key)}
              aria-current={activeSection === key ? "page" : undefined}
            >
              {section.icon}
              <span>{key === "temp" ? "Temps" : "Checks"}</span>
            </button>
          );
        })}
        <button
          onClick={() => setMenuOpen(true)}
          aria-label="Open all tools"
          aria-haspopup="dialog"
        >
          <FiMenu />
          <span>All tools</span>
        </button>
      </nav>
      <dialog
        ref={dialog}
        className="ss-mobile-dialog"
        onCancel={() => setMenuOpen(false)}
        onClose={() => {
          setMenuOpen(false);
          menuButton.current?.focus();
        }}
        onClick={(e) => {
          if (e.target === dialog.current) setMenuOpen(false);
        }}
        aria-label="All SafeStack tools"
      >
        <div className="ss-mobile-dialog-inner">
          <header>
            <Brand />
            <button
              className="ss-icon-btn"
              aria-label="Close navigation"
              onClick={() => setMenuOpen(false)}
            >
              <FiX />
            </button>
          </header>
          <button
            className="ss-venue-switch"
            onClick={() => {
              setMenuOpen(false);
              onChangeSite();
            }}
          >
            <FiMapPin />
            <strong>{siteLabel}</strong>
            <FiChevronRight />
          </button>
          <div className="ss-mobile-dialog-scroll">{renderNav(true)}</div>
          {userCard}
        </div>
      </dialog>
    </div>
  );
}
