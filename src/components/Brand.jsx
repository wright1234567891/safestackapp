export default function Brand({ compact = false }) {
  return (
    <span className="ss-brand" aria-label="SafeStack">
      <span className="ss-brand-mark" aria-hidden="true">
        <i />
        <i />
        <i />
      </span>
      {!compact && (
        <span>
          Safe<span className="ss-brand-light">Stack</span>
          <small>FOOD SAFETY, SIMPLIFIED</small>
        </span>
      )}
    </span>
  );
}
