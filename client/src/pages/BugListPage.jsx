import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { getBugs, getBugStats } from "../api/bugApi.js";
import { bugSeverities, bugStatuses } from "../bugStatuses.js";
import { SeverityBadge, StatusBadge } from "../components/StatusBadge.jsx";

const PAGE_LIMIT = 12;

function BugListSkeleton() {
  return (
    <div className="skeleton-list" aria-busy="true" aria-label="Loading bugs">
      {[0, 1, 2].map((i) => (
        <div key={i} className="skeleton-card">
          <div className="skeleton-line skeleton-line--title" />
          <div className="skeleton-line skeleton-line--text" />
          <div className="skeleton-row">
            <div className="skeleton-pill" />
            <div className="skeleton-pill" />
          </div>
        </div>
      ))}
    </div>
  );
}

export default function BugListPage() {
  const [items, setItems] = useState([]);
  const [countsByStatus, setCountsByStatus] = useState({});
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);

  const [searchInput, setSearchInput] = useState("");
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [severityFilter, setSeverityFilter] = useState("");

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    const timer = setTimeout(() => {
      setQuery(searchInput.trim());
      setPage(1);
    }, 250);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const loadBugs = useCallback(async (signal) => {
    setLoading(true);
    setError("");
    try {
      const response = await getBugs(
        {
          ...(query ? { q: query } : {}),
          ...(statusFilter ? { status: statusFilter } : {}),
          ...(severityFilter ? { severity: severityFilter } : {}),
          page,
          limit: PAGE_LIMIT,
          sort: "updatedAt",
        },
        { signal },
      );

      if (Array.isArray(response)) {
        setItems(response);
        setTotal(response.length);
        setTotalPages(1);
        const derived = {};
        for (const bug of response) {
          derived[bug.status] = (derived[bug.status] || 0) + 1;
        }
        setCountsByStatus(derived);
      } else {
        const list = Array.isArray(response?.items) ? response.items : [];
        setItems(list);
        setTotal(Number(response?.total ?? list.length));
        setTotalPages(Math.max(1, Number(response?.totalPages ?? 1)));
        setCountsByStatus(response?.countsByStatus || {});
      }
    } catch (requestError) {
      if (requestError?.name === "AbortError") return;
      setError(requestError.message);
    } finally {
      setLoading(false);
    }
  }, [query, statusFilter, severityFilter, page]);

  useEffect(() => {
    const controller = new AbortController();
    loadBugs(controller.signal);
    return () => controller.abort();
  }, [loadBugs]);

  useEffect(() => {
    let active = true;
    getBugStats?.()
      .then((stats) => {
        if (!active || !stats?.countsByStatus) return;
        setCountsByStatus((prev) =>
          Object.keys(prev).length ? prev : stats.countsByStatus,
        );
      })
      .catch(() => {
        // Optional enhancement; list endpoint already returns countsByStatus.
      });
    return () => {
      active = false;
    };
  }, []);

  const totalFromCounts = Object.values(countsByStatus).reduce(
    (sum, n) => sum + (Number(n) || 0),
    0,
  );
  const kpiTotal = totalFromCounts || total;
  const kpiCards = [
    { label: "Total bugs", value: kpiTotal, filter: "", tone: "neutral" },
    { label: "New", value: countsByStatus.New || 0, filter: "New", tone: "indigo" },
    { label: "Reproduced", value: countsByStatus.Reproduced || 0, filter: "Reproduced", tone: "danger" },
    { label: "Needs info", value: countsByStatus["Needs info"] || 0, filter: "Needs info", tone: "warning" },
    { label: "Verified fixed", value: countsByStatus["Verified fixed"] || 0, filter: "Verified fixed", tone: "success" },
  ];

  function clearFilters() {
    setSearchInput("");
    setQuery("");
    setStatusFilter("");
    setSeverityFilter("");
    setPage(1);
  }

  const hasFilters = Boolean(query || statusFilter || severityFilter);

  return (
    <section className="bug-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">ISSUE TRACKER</p>
          <h1>Bugs</h1>
        </div>
        <Link className="btn btn-primary" to="/bugs/new">
          Report a bug
        </Link>
      </div>

      <div className="kpi-strip" aria-label="Bug status summary">
        {kpiCards.map((card) => {
          const isActive = statusFilter === card.filter && card.filter !== "";
          return (
            <button
              key={card.label}
              type="button"
              className={`kpi-card kpi-card--${card.tone} ${isActive ? "kpi-card--active" : ""}`}
              onClick={() => {
                setStatusFilter(card.filter === statusFilter ? "" : card.filter);
                setPage(1);
              }}
            >
              <span className="kpi-label">{card.label}</span>
              <strong className="kpi-value">{card.value}</strong>
            </button>
          );
        })}
      </div>

      <div className="filter-bar" role="search">
        <div className="filter-search">
          <label htmlFor="bug-search" className="sr-only">
            Search bugs
          </label>
          <input
            id="bug-search"
            type="search"
            placeholder="Search by title or description…"
            value={searchInput}
            onChange={(event) => setSearchInput(event.target.value)}
          />
        </div>

        <label className="filter-select-wrap">
          <span className="sr-only">Filter by status</span>
          <select
            aria-label="Filter by status"
            value={statusFilter}
            onChange={(event) => {
              setStatusFilter(event.target.value);
              setPage(1);
            }}
          >
            <option value="">All statuses</option>
            {bugStatuses.map((status) => (
              <option key={status} value={status}>
                {status}
              </option>
            ))}
          </select>
        </label>

        <label className="filter-select-wrap">
          <span className="sr-only">Filter by severity</span>
          <select
            aria-label="Filter by severity"
            value={severityFilter}
            onChange={(event) => {
              setSeverityFilter(event.target.value);
              setPage(1);
            }}
          >
            <option value="">All severities</option>
            {bugSeverities.map((severity) => (
              <option key={severity} value={severity}>
                {severity.charAt(0).toUpperCase() + severity.slice(1)}
              </option>
            ))}
          </select>
        </label>

        {hasFilters && (
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={clearFilters}
          >
            Clear
          </button>
        )}
      </div>

      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}

      {loading ? (
        <BugListSkeleton />
      ) : items.length === 0 && !error ? (
        <div className="empty-state-card">
          <h2>{hasFilters ? "No matching bugs" : "No bugs reported yet"}</h2>
          <p className="muted-text">
            {hasFilters
              ? "Try adjusting your search or status filters."
              : "Report your first bug to draft structured Playwright steps and verify it automatically."}
          </p>
          {hasFilters ? (
            <button type="button" className="btn btn-secondary" onClick={clearFilters}>
              Reset filters
            </button>
          ) : (
            <Link className="btn btn-primary" to="/bugs/new">
              Report a bug
            </Link>
          )}
        </div>
      ) : (
        <ul className="bug-list">
          {items.map((bug) => {
            const runCount = Array.isArray(bug.runs)
              ? bug.runs.length
              : Number(bug.runCount || 0);
            const tags = Array.isArray(bug.tags) ? bug.tags : [];
            return (
              <li className="bug-card" key={bug._id}>
                <div className="bug-card-top">
                  <Link className="bug-card-title-link" to={`/bugs/${bug._id}`}>
                    <h2>{bug.title}</h2>
                  </Link>
                  <div className="bug-card-badges">
                    <SeverityBadge severity={bug.severity} />
                    <StatusBadge status={bug.status} />
                  </div>
                </div>
                <p className="bug-card-desc">{bug.description}</p>
                <div className="bug-card-meta">
                  <code className="path-chip">{bug.targetPath}</code>
                  <span className="meta-pill">
                    {runCount} {runCount === 1 ? "run" : "runs"}
                  </span>
                  {tags.map((tag) => (
                    <span key={tag} className="tag-pill">
                      {tag}
                    </span>
                  ))}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {totalPages > 1 && (
        <nav className="pagination" aria-label="Bug list pages">
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={page <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
          >
            Previous
          </button>
          <span className="pagination-info">
            Page {page} of {totalPages} ({total} total)
          </span>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={page >= totalPages}
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
          >
            Next
          </button>
        </nav>
      )}
    </section>
  );
}
