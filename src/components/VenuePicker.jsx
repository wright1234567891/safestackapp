import {
  FiArrowRight,
  FiCoffee,
  FiLogOut,
  FiMapPin,
  FiTruck,
} from "react-icons/fi";
import Brand from "./Brand";

export default function VenuePicker({ sites, user, onSelect, onLogout }) {
  const last = localStorage.getItem("safestackLastVenue");
  const ordered = [...sites].sort((a, b) => {
    const rank = (site) =>
      ["micklegate", "newgate"].includes(site.id)
        ? ["micklegate", "newgate"].indexOf(site.id)
        : 2;
    return rank(a) - rank(b);
  });
  return (
    <main className="ss-venue-page">
      <header className="ss-venue-header">
        <Brand />
        <button className="ss-btn ss-btn-quiet" onClick={onLogout}>
          <FiLogOut /> Sign out
        </button>
      </header>
      <section className="ss-venue-content">
        <p className="ss-eyebrow">LET’S GET STARTED</p>
        <h1>Where are we working today?</h1>
        <p className="ss-muted">
          Hi {user?.name?.split(" ")[0] || "there"}. Choose a venue to open your
          workspace.
        </p>
        <div className="ss-venue-grid">
          {ordered.map((site) => {
            const Icon =
              site.id === "trailer"
                ? FiTruck
                : ["micklegate", "newgate"].includes(site.id)
                  ? FiCoffee
                  : FiMapPin;
            return (
              <button
                className="ss-venue-card"
                key={site.id}
                onClick={() => {
                  localStorage.setItem("safestackLastVenue", site.id);
                  onSelect(site.id);
                }}
              >
                <span className="ss-venue-card-top">
                  <span className="ss-icon">
                    <Icon />
                  </span>
                  {last === site.id && (
                    <span className="ss-badge">Last visited</span>
                  )}
                </span>
                <strong>{site.label}</strong>
                <span className="ss-muted">
                  {["micklegate", "newgate"].includes(site.id)
                    ? "York"
                    : "Your food safety workspace"}
                </span>
                <span className="ss-venue-card-bottom">
                  Open workspace <FiArrowRight />
                </span>
              </button>
            );
          })}
        </div>
        <p className="ss-venue-footnote">
          <FiMapPin /> Each venue has its own checks, records and stock.
        </p>
      </section>
      <footer className="ss-login-footer">
        SafeStack · Food safety, simplified.
      </footer>
    </main>
  );
}
