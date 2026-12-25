const STATUS_SLUGS = {
  New: "new",
  Reproduced: "reproduced",
  "Not reproduced": "not-reproduced",
  "Needs info": "needs-info",
  "Verified fixed": "verified-fixed",
};

const OUTCOME_LABELS = {
  reproduced: "Reproduced",
  not_reproduced: "Not reproduced",
  needs_info: "Needs info",
  verified_fixed: "Verified fixed",
  error: "Error",
};

const OUTCOME_SLUGS = {
  reproduced: "reproduced",
  not_reproduced: "not-reproduced",
  needs_info: "needs-info",
  verified_fixed: "verified-fixed",
  error: "error",
};

export function StatusBadge({ status, className = "" }) {
  const safeStatus = status || "New";
  const slug = STATUS_SLUGS[safeStatus] || "new";
  return (
    <span className={`badge badge-status badge-status--${slug} ${className}`.trim()}>
      <span className="badge-dot" aria-hidden="true" />
      {safeStatus}
    </span>
  );
}

export function SeverityBadge({ severity, className = "" }) {
  const safeSeverity = (severity || "medium").toLowerCase();
  const label = safeSeverity.charAt(0).toUpperCase() + safeSeverity.slice(1);
  return (
    <span className={`badge badge-severity badge-severity--${safeSeverity} ${className}`.trim()}>
      {label}
    </span>
  );
}

export function OutcomeBadge({ outcome, className = "" }) {
  const key = (outcome || "needs_info").toLowerCase();
  const slug = OUTCOME_SLUGS[key] || "needs-info";
  const label = OUTCOME_LABELS[key] || outcome || "Unknown";
  return (
    <span className={`badge badge-status badge-status--${slug} ${className}`.trim()}>
      <span className="badge-dot" aria-hidden="true" />
      {label}
    </span>
  );
}
