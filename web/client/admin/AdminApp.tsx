import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  ArrowUpRight,
  BarChart3,
  Check,
  Copy,
  Download,
  Eye,
  EyeOff,
  Inbox,
  ListChecks,
  Lock,
  LogOut,
  Mail,
  RefreshCw,
  Search,
  Trash2,
  User,
} from 'lucide-react';
import type { FeedbackTopic, WishlistItem, WishlistStatus } from '../lib/api';
import {
  AdminApiError,
  adminLogin,
  adminLogout,
  deleteAdminFeedback,
  deleteAdminWaitlist,
  deleteAdminWishlist,
  fetchAdminFeedback,
  fetchAdminOverview,
  fetchAdminSession,
  fetchAdminWaitlist,
  fetchAdminWishlist,
  fetchGa4Report,
  updateAdminWishlistStatus,
  type AdminOverviewPayload,
  type AdminRange,
  type AdminSessionStatus,
  type AnalyticsBreakdownRow,
  type FeedbackEntry,
  type Ga4ReportPayload,
  type WaitlistSubscriber,
} from './adminApi';

type AdminTab = 'overview' | 'ga4' | 'waitlist' | 'feedback' | 'roadmap';

const RANGES: readonly { id: AdminRange; label: string }[] = [
  { id: '7d', label: '7D' },
  { id: '30d', label: '30D' },
  { id: '90d', label: '90D' },
  { id: 'all', label: 'All' },
];

const LOCATION_LABELS: Record<string, string> = {
  hero_badge: 'Hero Store Badge',
  footer_badge: 'Footer Store Badge',
  topbar: 'Topbar Download',
  highlights: 'Highlights Store Link',
  footer_releases: 'GitHub Releases',
  footer_link: 'Footer Store Link',
};

const SECTION_LABELS: Record<string, string> = {
  top: 'Hero',
  modes: 'Four Modes',
  highlights: 'Highlights & Dashboard',
  shortcuts: 'Shortcuts',
  faq: 'Questions (FAQ)',
  footer: 'Final CTA',
};

const EVENT_LABELS: Record<string, string> = {
  page_view: 'Page view',
  download_click: 'Download click',
  outbound_click: 'Outbound link',
  nav_click: 'Navigation click',
  section_view: 'Section reached',
  interactive_notch_toggle: 'Notch preview toggle',
  interactive_notch_mode: 'Notch preview mode',
  interactive_notch_action: 'Notch preview action',
  mode_showcase_select: 'Mode tab selected',
  paste_slot_preview: 'Paste slot preview',
  faq_toggle: 'FAQ opened/closed',
  release_alert_submit: 'Release alert signup',
  feedback_drawer_toggle: 'Feedback drawer',
  feedback_submit: 'Feedback sent',
};

const ROADMAP_STATUSES: readonly WishlistStatus[] = [
  'exploring',
  'planned',
  'in-progress',
  'shipped',
];

function formatDateShort(isoDate: string): string {
  const parts = isoDate.split('-');
  if (parts.length !== 3) return isoDate;
  const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const m = Number(parts[1]) - 1;
  return `${monthNames[m] ?? parts[1]} ${Number(parts[2])}`;
}

function formatDateTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatRelative(iso: string): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / 1000));
  if (diffSec < 45) return 'just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return `${Math.floor(diffSec / 86400)}d ago`;
}

function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  const mins = Math.floor(s / 60);
  const rem = s % 60;
  return mins > 0 ? `${mins}m ${rem}s` : `${rem}s`;
}

interface BarListProps {
  rows: AnalyticsBreakdownRow[];
  labelMap?: Record<string, string>;
  accent?: 'terracotta' | 'alabaster' | 'sage';
  emptyText: string;
}

const BarList: React.FC<BarListProps> = ({
  rows,
  labelMap,
  accent = 'alabaster',
  emptyText,
}) => {
  if (rows.length === 0) {
    return <p className="adm-empty-inline">{emptyText}</p>;
  }
  const maxVal = Math.max(1, ...rows.map((r) => r.count));
  return (
    <ul className="adm-bar-list">
      {rows.map((row) => {
        const pct = Math.max(row.count > 0 ? 4 : 0, Math.round((row.count / maxVal) * 100));
        return (
          <li key={row.label} className="adm-bar-row">
            <div className="adm-bar-head">
              <span className="adm-bar-label">{labelMap?.[row.label] ?? row.label}</span>
              <span className="adm-bar-count">{row.count.toLocaleString()}</span>
            </div>
            <div className="adm-bar-track" aria-hidden="true">
              <div className={`adm-bar-fill tone-${accent}`} style={{ width: `${pct}%` }} />
            </div>
          </li>
        );
      })}
    </ul>
  );
};

interface DailyChartProps {
  points: Array<{ date: string; primary: number; secondary: number }>;
  primaryLabel: string;
  secondaryLabel: string;
}

const DailyChart: React.FC<DailyChartProps> = ({ points, primaryLabel, secondaryLabel }) => {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const visible = points.slice(-30);
  const maxVal = Math.max(1, ...visible.map((p) => Math.max(p.primary, p.secondary)));
  const activePoint =
    hoveredIdx !== null && visible[hoveredIdx]
      ? visible[hoveredIdx]
      : visible[visible.length - 1] ?? null;

  return (
    <div className="adm-chart-wrap">
      <div className="adm-chart-meta">
        <div className="adm-chart-legend">
          <span className="adm-legend-item">
            <span className="adm-legend-swatch is-primary" />
            {primaryLabel}
          </span>
          <span className="adm-legend-item">
            <span className="adm-legend-swatch is-accent" />
            {secondaryLabel}
          </span>
        </div>
        {activePoint && (
          <div className="adm-chart-readout">
            <span>{formatDateShort(activePoint.date)}</span>
            <strong>{activePoint.primary.toLocaleString()}</strong>
            <span className="adm-accent-num">{activePoint.secondary.toLocaleString()}</span>
          </div>
        )}
      </div>

      <div
        className="adm-chart-bars"
        onMouseLeave={() => setHoveredIdx(null)}
        role="img"
        aria-label={`${primaryLabel} and ${secondaryLabel} daily chart`}
      >
        {visible.map((point, index) => {
          const pHeight = Math.max(point.primary > 0 ? 5 : 2, Math.round((point.primary / maxVal) * 100));
          const sHeight =
            point.secondary > 0
              ? Math.max(6, Math.round((point.secondary / maxVal) * 100))
              : 0;
          const isHovered = hoveredIdx === index;

          return (
            <div
              key={point.date}
              className={`adm-chart-col${isHovered ? ' is-hovered' : ''}`}
              onMouseEnter={() => setHoveredIdx(index)}
            >
              <div className="adm-chart-col-track">
                <div
                  className={`adm-chart-bar-primary${point.primary === 0 ? ' is-zero' : ''}`}
                  style={{ height: `${pHeight}%` }}
                />
                {sHeight > 0 && (
                  <div className="adm-chart-bar-secondary" style={{ height: `${sHeight}%` }} />
                )}
              </div>
            </div>
          );
        })}
      </div>

      {visible.length > 1 && (
        <div className="adm-chart-axis">
          <span>{formatDateShort(visible[0].date)}</span>
          <span>{formatDateShort(visible[Math.floor(visible.length / 2)].date)}</span>
          <span>{formatDateShort(visible[visible.length - 1].date)}</span>
        </div>
      )}
    </div>
  );
};

export const AdminApp: React.FC = () => {
  const [session, setSession] = useState<AdminSessionStatus | null>(null);
  const [bootError, setBootError] = useState<string | null>(null);

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loginBusy, setLoginBusy] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<AdminTab>('overview');
  const [range, setRange] = useState<AdminRange>('30d');
  const [refreshing, setRefreshing] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const [overview, setOverview] = useState<AdminOverviewPayload | null>(null);
  const [ga4, setGa4] = useState<Ga4ReportPayload | null>(null);
  const [waitlist, setWaitlist] = useState<WaitlistSubscriber[]>([]);
  const [feedback, setFeedback] = useState<FeedbackEntry[]>([]);
  const [wishlist, setWishlist] = useState<WishlistItem[]>([]);

  const [waitlistQuery, setWaitlistQuery] = useState('');
  const [feedbackTopicFilter, setFeedbackTopicFilter] = useState<FeedbackTopic | 'all'>('all');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const loadSession = useCallback(async () => {
    try {
      const next = await fetchAdminSession();
      setSession(next);
      setBootError(null);
    } catch (err) {
      setBootError(err instanceof Error ? err.message : 'Unable to reach admin server.');
    }
  }, []);

  const loadAllData = useCallback(
    async (selectedRange: AdminRange) => {
      setRefreshing(true);
      setActionError(null);
      try {
        const [ov, ga, wl, fb, rm] = await Promise.all([
          fetchAdminOverview(selectedRange),
          fetchGa4Report(selectedRange),
          fetchAdminWaitlist(),
          fetchAdminFeedback(),
          fetchAdminWishlist(),
        ]);
        setOverview(ov);
        setGa4(ga);
        setWaitlist(wl.subscribers);
        setFeedback(fb.entries);
        setWishlist(rm.items);
      } catch (err) {
        if (err instanceof AdminApiError && err.status === 401) {
          setSession((prev) => (prev ? { ...prev, authenticated: false } : prev));
        } else {
          setActionError(err instanceof Error ? err.message : 'Failed to load admin metrics.');
        }
      } finally {
        setRefreshing(false);
      }
    },
    [],
  );

  useEffect(() => {
    void loadSession();
  }, [loadSession]);

  useEffect(() => {
    if (session?.authenticated) {
      void loadAllData(range);
    }
  }, [session?.authenticated, range, loadAllData]);

  const handleLoginSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setLoginError(null);
    setLoginBusy(true);
    try {
      const res = await adminLogin(username, password);
      setUsername('');
      setPassword('');
      setSession((prev) => ({
        configured: true,
        authenticated: true,
        username: res.username,
        ga4Configured: res.ga4Configured,
        storage: prev?.storage ?? 'postgres',
      }));
    } catch (err) {
      setLoginError(err instanceof Error ? err.message : 'Sign-in failed.');
    } finally {
      setLoginBusy(false);
    }
  };

  const handleLogout = async () => {
    await adminLogout().catch(() => {});
    setOverview(null);
    setGa4(null);
    setSession((prev) => (prev ? { ...prev, authenticated: false } : prev));
  };

  const handleCopy = (key: string, text: string) => {
    void navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedId(key);
    window.setTimeout(() => {
      setCopiedId((curr) => (curr === key ? null : curr));
    }, 1400);
  };

  const handleDeleteSubscriber = async (id: number) => {
    setActionError(null);
    try {
      await deleteAdminWaitlist(id);
      setWaitlist((prev) => prev.filter((item) => item.id !== id));
      setOverview((prev) =>
        prev
          ? {
              ...prev,
              summary: {
                ...prev.summary,
                waitlistCount: Math.max(0, prev.summary.waitlistCount - 1),
              },
            }
          : prev,
      );
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Could not remove subscriber.');
    }
  };

  const handleDeleteFeedback = async (id: number) => {
    setActionError(null);
    try {
      await deleteAdminFeedback(id);
      setFeedback((prev) => prev.filter((item) => item.id !== id));
      setOverview((prev) =>
        prev
          ? {
              ...prev,
              summary: {
                ...prev.summary,
                feedbackCount: Math.max(0, prev.summary.feedbackCount - 1),
              },
            }
          : prev,
      );
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Could not delete feedback.');
    }
  };

  const handleStatusChange = async (id: number, status: WishlistStatus) => {
    setActionError(null);
    try {
      const { item } = await updateAdminWishlistStatus(id, status);
      setWishlist((prev) => prev.map((entry) => (entry.id === id ? item : entry)));
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Could not update roadmap status.');
    }
  };

  const handleDeleteWishlist = async (id: number) => {
    setActionError(null);
    try {
      await deleteAdminWishlist(id);
      setWishlist((prev) => prev.filter((item) => item.id !== id));
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Could not delete roadmap item.');
    }
  };

  const filteredWaitlist = useMemo(() => {
    const q = waitlistQuery.trim().toLowerCase();
    if (!q) return waitlist;
    return waitlist.filter((s) => s.email.toLowerCase().includes(q));
  }, [waitlist, waitlistQuery]);

  const filteredFeedback = useMemo(() => {
    if (feedbackTopicFilter === 'all') return feedback;
    return feedback.filter((entry) => entry.topic === feedbackTopicFilter);
  }, [feedback, feedbackTopicFilter]);

  // Initial loading state
  if (!session && !bootError) {
    return (
      <div className="adm-auth-shell">
        <div className="adm-auth-card">
          <p className="adm-muted">Connecting to Nook Admin…</p>
        </div>
      </div>
    );
  }

  // Unauthenticated / Login screen
  if (!session?.authenticated) {
    return (
      <div className="adm-auth-shell">
        <div className="adm-auth-card">
          <div className="adm-auth-brand">
            <img
              src="/media/nook-mascot.png"
              alt="Nook Notch"
              width={32}
              height={32}
              draggable={false}
              className="adm-brand-logo"
            />
            <div>
              <h1 className="adm-auth-title">Nook Notch Admin</h1>
              <p className="adm-auth-sub">Analytics, release alerts, and feedback console.</p>
            </div>
          </div>

          {bootError && <div className="adm-alert is-error">{bootError}</div>}

          {session && !session.configured ? (
            <div className="adm-alert is-warn">
              <strong>Admin credentials not configured yet.</strong>
              <p>
                Add both <code>ADMIN_USERNAME</code> (at least 2 characters) and{' '}
                <code>ADMIN_PASSWORD</code> (at least 6 characters) to your GitHub repository
                secrets and re-run <code>Web CI &amp; Deploy</code> to enable sign-in.
              </p>
            </div>
          ) : (
            <form className="adm-auth-form" onSubmit={(e) => void handleLoginSubmit(e)}>
              <div className="adm-field-group">
                <label htmlFor="adm-username" className="adm-field-label">
                  Username
                </label>
                <div className="adm-pass-wrap">
                  <User size={15} className="adm-pass-icon" aria-hidden="true" />
                  <input
                    id="adm-username"
                    type="text"
                    className="adm-input"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="Enter admin username"
                    autoComplete="username"
                    autoFocus
                    required
                  />
                </div>
              </div>

              <div className="adm-field-group">
                <label htmlFor="adm-password" className="adm-field-label">
                  Password
                </label>
                <div className="adm-pass-wrap">
                  <Lock size={15} className="adm-pass-icon" aria-hidden="true" />
                  <input
                    id="adm-password"
                    type={showPassword ? 'text' : 'password'}
                    className="adm-input"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter admin password"
                    autoComplete="current-password"
                    required
                  />
                  <button
                    type="button"
                    className="adm-icon-ghost"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                  >
                    {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                  </button>
                </div>
              </div>

              {loginError && <div className="adm-alert is-error">{loginError}</div>}

              <button type="submit" className="adm-btn-primary" disabled={loginBusy}>
                {loginBusy ? 'Signing in…' : 'Sign in'}
              </button>
            </form>
          )}

          <a href="/" className="adm-back-link">
            Return to nooknotch.site
          </a>
        </div>
      </div>
    );
  }

  const pgChartPoints = (overview?.dailySeries ?? []).map((p) => ({
    date: p.date,
    primary: p.pageViews,
    secondary: p.downloadClicks,
  }));

  const gaChartPoints = (ga4?.dailySeries ?? []).map((p) => ({
    date: p.date,
    primary: p.pageViews,
    secondary: p.activeUsers,
  }));

  return (
    <div className="adm-shell">
      <header className="adm-topbar">
        <div className="adm-topbar-inner">
          <div className="adm-brand-row">
            <img
              src="/media/nook-mascot.png"
              alt="Nook Notch"
              width={24}
              height={24}
              draggable={false}
              className="adm-brand-logo"
            />
            <span className="adm-brand-name">Nook Admin</span>
            <span className="adm-storage-pill">
              {overview?.storage ?? session.storage}
            </span>
          </div>

          <nav className="adm-nav" aria-label="Admin sections">
            <button
              type="button"
              className={`adm-nav-btn${activeTab === 'overview' ? ' is-active' : ''}`}
              onClick={() => setActiveTab('overview')}
            >
              <Activity size={14} />
              <span>Overview</span>
            </button>
            <button
              type="button"
              className={`adm-nav-btn${activeTab === 'ga4' ? ' is-active' : ''}`}
              onClick={() => setActiveTab('ga4')}
            >
              <BarChart3 size={14} />
              <span>GA4</span>
            </button>
            <button
              type="button"
              className={`adm-nav-btn${activeTab === 'waitlist' ? ' is-active' : ''}`}
              onClick={() => setActiveTab('waitlist')}
            >
              <Mail size={14} />
              <span>Alerts</span>
              <span className="adm-nav-count">{waitlist.length}</span>
            </button>
            <button
              type="button"
              className={`adm-nav-btn${activeTab === 'feedback' ? ' is-active' : ''}`}
              onClick={() => setActiveTab('feedback')}
            >
              <Inbox size={14} />
              <span>Feedback</span>
              <span className="adm-nav-count">{feedback.length}</span>
            </button>
            <button
              type="button"
              className={`adm-nav-btn${activeTab === 'roadmap' ? ' is-active' : ''}`}
              onClick={() => setActiveTab('roadmap')}
            >
              <ListChecks size={14} />
              <span>Roadmap</span>
            </button>
          </nav>

          <div className="adm-topbar-right">
            <div className="adm-range-group" role="group" aria-label="Date range">
              {RANGES.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  className={`adm-range-btn${range === r.id ? ' is-active' : ''}`}
                  onClick={() => setRange(r.id)}
                >
                  {r.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              className="adm-icon-btn"
              onClick={() => void loadAllData(range)}
              disabled={refreshing}
              title="Refresh data"
              aria-label="Refresh data"
            >
              <RefreshCw size={14} className={refreshing ? 'is-spin' : ''} />
            </button>

            <a href="/" target="_blank" rel="noopener noreferrer" className="adm-icon-btn" title="Open nooknotch.site">
              <ArrowUpRight size={14} />
            </a>

            <button
              type="button"
              className="adm-icon-btn"
              onClick={() => void handleLogout()}
              title="Sign out"
              aria-label="Sign out"
            >
              <LogOut size={14} />
            </button>
          </div>
        </div>
      </header>

      <main className="adm-main">
        {actionError && <div className="adm-alert is-error">{actionError}</div>}

        {/* TAB 1: PostgreSQL First-Party Analytics Overview */}
        {activeTab === 'overview' && (
          <div className="adm-stack">
            <section className="adm-kpi-grid" aria-label="Key metrics">
              <article className="adm-kpi-card">
                <span className="adm-kpi-label">Page views</span>
                <strong className="adm-kpi-value">
                  {(overview?.summary.pageViews ?? 0).toLocaleString()}
                </strong>
                <span className="adm-kpi-sub">
                  {(overview?.summary.viewsLast24h ?? 0).toLocaleString()} in last 24h
                </span>
              </article>

              <article className="adm-kpi-card">
                <span className="adm-kpi-label">Unique visitors</span>
                <strong className="adm-kpi-value">
                  {(overview?.summary.uniqueVisitors ?? 0).toLocaleString()}
                </strong>
                <span className="adm-kpi-sub">
                  {(overview?.summary.totalEvents ?? 0).toLocaleString()} tracked events
                </span>
              </article>

              <article className="adm-kpi-card">
                <span className="adm-kpi-label">Download clicks</span>
                <strong className="adm-kpi-value is-accent">
                  {(overview?.summary.downloadClicks ?? 0).toLocaleString()}
                </strong>
                <span className="adm-kpi-sub">
                  {(overview?.summary.conversionRate ?? 0).toFixed(1)}% click-through rate
                </span>
              </article>

              <article className="adm-kpi-card">
                <span className="adm-kpi-label">Alerts &amp; feedback</span>
                <strong className="adm-kpi-value">
                  {(overview?.summary.waitlistCount ?? 0).toLocaleString()}
                </strong>
                <span className="adm-kpi-sub">
                  {(overview?.summary.feedbackCount ?? 0).toLocaleString()} feedback messages
                </span>
              </article>
            </section>

            <section className="adm-panel">
              <div className="adm-panel-head">
                <div>
                  <h2 className="adm-panel-title">Daily traffic &amp; downloads</h2>
                  <p className="adm-panel-sub">
                    First-party PostgreSQL tracking (counts visits even with ad-blockers).
                  </p>
                </div>
              </div>
              <DailyChart
                points={pgChartPoints}
                primaryLabel="Page views"
                secondaryLabel="Download clicks"
              />
            </section>

            <div className="adm-grid-2">
              <section className="adm-panel">
                <div className="adm-panel-head">
                  <h2 className="adm-panel-title">Download clicks by button</h2>
                </div>
                <BarList
                  rows={overview?.downloadByLocation ?? []}
                  labelMap={LOCATION_LABELS}
                  accent="terracotta"
                  emptyText="No download button clicks recorded in this range yet."
                />
              </section>

              <section className="adm-panel">
                <div className="adm-panel-head">
                  <h2 className="adm-panel-title">Page scroll funnel</h2>
                </div>
                <BarList
                  rows={overview?.sectionFunnel ?? []}
                  labelMap={SECTION_LABELS}
                  accent="sage"
                  emptyText="Section scroll data appears as visitors scroll the page."
                />
              </section>
            </div>

            <div className="adm-grid-3">
              <section className="adm-panel">
                <div className="adm-panel-head">
                  <h2 className="adm-panel-title">Top events</h2>
                </div>
                <BarList
                  rows={overview?.topEvents ?? []}
                  labelMap={EVENT_LABELS}
                  emptyText="No events recorded yet."
                />
              </section>

              <section className="adm-panel">
                <div className="adm-panel-head">
                  <h2 className="adm-panel-title">Referrers</h2>
                </div>
                <BarList
                  rows={overview?.topReferrers ?? []}
                  emptyText="No referrers recorded yet."
                />
              </section>

              <section className="adm-panel">
                <div className="adm-panel-head">
                  <h2 className="adm-panel-title">OS &amp; devices</h2>
                </div>
                <BarList
                  rows={overview?.operatingSystems ?? []}
                  accent="sage"
                  emptyText="No OS breakdown yet."
                />
                {(overview?.devices.length ?? 0) > 0 && (
                  <div className="adm-inline-pills">
                    {overview?.devices.map((d) => (
                      <span key={d.label} className="adm-chip">
                        {d.label}: <strong>{d.count}</strong>
                      </span>
                    ))}
                  </div>
                )}
              </section>
            </div>

            <section className="adm-panel">
              <div className="adm-panel-head">
                <h2 className="adm-panel-title">Recent live events</h2>
                <span className="adm-panel-sub">Latest 30 actions in PostgreSQL</span>
              </div>
              {(overview?.recentEvents.length ?? 0) === 0 ? (
                <p className="adm-empty-inline">
                  Visit nooknotch.site in another tab to see live events stream in here.
                </p>
              ) : (
                <div className="adm-table-wrap">
                  <table className="adm-table">
                    <thead>
                      <tr>
                        <th>Event</th>
                        <th>Details</th>
                        <th>Device</th>
                        <th>Referrer</th>
                        <th>When</th>
                      </tr>
                    </thead>
                    <tbody>
                      {overview?.recentEvents.map((ev) => {
                        const detailText = Object.entries(ev.meta)
                          .map(([k, v]) => `${k}: ${String(v)}`)
                          .join(', ');
                        return (
                          <tr key={ev.id}>
                            <td>
                              <span
                                className={`adm-event-tag${
                                  ev.eventName === 'download_click' ? ' is-accent' : ''
                                }`}
                              >
                                {EVENT_LABELS[ev.eventName] ?? ev.eventName}
                              </span>
                            </td>
                            <td className="adm-mono-cell">{detailText || ev.path}</td>
                            <td>
                              {ev.osName} / {ev.browserName} ({ev.deviceType})
                            </td>
                            <td className="adm-muted-cell">{ev.referrerHost || 'Direct'}</td>
                            <td className="adm-muted-cell" title={formatDateTime(ev.createdAt)}>
                              {formatRelative(ev.createdAt)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </div>
        )}

        {/* TAB 2: Google Analytics 4 Live Data API */}
        {activeTab === 'ga4' && (
          <div className="adm-stack">
            {!ga4?.configured ? (
              <section className="adm-panel adm-setup-panel">
                <h2 className="adm-panel-title">Connect Google Analytics 4 Data API</h2>
                <p className="adm-panel-sub">
                  GA4 measurement tag <code>G-28HFKKCZS6</code> is already live on nooknotch.site.
                  To also display live Google Analytics reports inside this panel, add two GitHub
                  Secrets and redeploy:
                </p>
                <ol className="adm-setup-steps">
                  <li>
                    In Google Cloud Console, enable <strong>Google Analytics Data API</strong>,
                    create a Service Account, and download its JSON key.
                  </li>
                  <li>
                    In GA4 (<strong>Admin -&gt; Property access management</strong>), add that
                    service account email with the <strong>Viewer</strong> role.
                  </li>
                  <li>
                    In GitHub Repo <strong>Settings -&gt; Secrets -&gt; Actions</strong>, add:
                    <div className="adm-code-list">
                      <code>GA4_PROPERTY_ID</code> (numeric Property ID from GA4 Admin -&gt; Property details)
                      <br />
                      <code>GA4_SERVICE_ACCOUNT_JSON</code> (paste raw or base64 JSON key)
                    </div>
                  </li>
                </ol>
                <a
                  href="https://analytics.google.com/"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="adm-btn-secondary"
                >
                  Open Google Analytics ↗
                </a>
              </section>
            ) : ga4.error ? (
              <section className="adm-panel">
                <div className="adm-alert is-error">
                  <strong>GA4 Data API Error:</strong> {ga4.error}
                </div>
                <p className="adm-panel-sub">
                  Verify that the Service Account email has <strong>Viewer</strong> access on GA4
                  Property <code>{ga4.propertyId}</code> and that the Google Analytics Data API is
                  enabled in Google Cloud.
                </p>
              </section>
            ) : (
              <>
                <section className="adm-kpi-grid">
                  <article className="adm-kpi-card">
                    <span className="adm-kpi-label">Active right now</span>
                    <strong className="adm-kpi-value is-sage">
                      {(ga4.realtimeActiveUsers ?? 0).toLocaleString()}
                    </strong>
                    <span className="adm-kpi-sub">GA4 Realtime (last 30m)</span>
                  </article>
                  <article className="adm-kpi-card">
                    <span className="adm-kpi-label">Active users</span>
                    <strong className="adm-kpi-value">
                      {(ga4.summary?.activeUsers ?? 0).toLocaleString()}
                    </strong>
                    <span className="adm-kpi-sub">
                      {(ga4.summary?.sessions ?? 0).toLocaleString()} sessions
                    </span>
                  </article>
                  <article className="adm-kpi-card">
                    <span className="adm-kpi-label">Screen &amp; page views</span>
                    <strong className="adm-kpi-value">
                      {(ga4.summary?.pageViews ?? 0).toLocaleString()}
                    </strong>
                    <span className="adm-kpi-sub">
                      {(ga4.summary?.eventCount ?? 0).toLocaleString()} total GA4 events
                    </span>
                  </article>
                  <article className="adm-kpi-card">
                    <span className="adm-kpi-label">Engagement rate</span>
                    <strong className="adm-kpi-value is-accent">
                      {(ga4.summary?.engagementRate ?? 0).toFixed(1)}%
                    </strong>
                    <span className="adm-kpi-sub">
                      Avg session {formatDuration(ga4.summary?.avgSessionDurationSec ?? 0)}
                    </span>
                  </article>
                </section>

                <section className="adm-panel">
                  <div className="adm-panel-head">
                    <div>
                      <h2 className="adm-panel-title">GA4 daily views &amp; active users</h2>
                      <p className="adm-panel-sub">Property {ga4.propertyId}</p>
                    </div>
                  </div>
                  <DailyChart
                    points={gaChartPoints}
                    primaryLabel="Page views"
                    secondaryLabel="Active users"
                  />
                </section>

                <div className="adm-grid-3">
                  <section className="adm-panel">
                    <div className="adm-panel-head">
                      <h2 className="adm-panel-title">Top GA4 events</h2>
                    </div>
                    <BarList
                      rows={(ga4.topEvents ?? []).map((r) => ({ label: r.label, count: r.value }))}
                      labelMap={EVENT_LABELS}
                      accent="terracotta"
                      emptyText="No GA4 events yet."
                    />
                  </section>

                  <section className="adm-panel">
                    <div className="adm-panel-head">
                      <h2 className="adm-panel-title">Top countries</h2>
                    </div>
                    <BarList
                      rows={(ga4.topCountries ?? []).map((r) => ({ label: r.label, count: r.value }))}
                      accent="sage"
                      emptyText="No country data yet."
                    />
                  </section>

                  <section className="adm-panel">
                    <div className="adm-panel-head">
                      <h2 className="adm-panel-title">Traffic sources</h2>
                    </div>
                    <BarList
                      rows={(ga4.topSources ?? []).map((r) => ({ label: r.label, count: r.value }))}
                      emptyText="No traffic sources yet."
                    />
                  </section>
                </div>
              </>
            )}
          </div>
        )}

        {/* TAB 3: Release Alerts (Waitlist Subscribers) */}
        {activeTab === 'waitlist' && (
          <section className="adm-panel">
            <div className="adm-panel-head adm-head-actions">
              <div>
                <h2 className="adm-panel-title">Release alert subscribers ({waitlist.length})</h2>
                <p className="adm-panel-sub">Emails collected from the release notes signup bar.</p>
              </div>
              <div className="adm-toolbar-right">
                <div className="adm-search-wrap">
                  <Search size={14} className="adm-search-icon" aria-hidden="true" />
                  <input
                    type="search"
                    className="adm-search-input"
                    placeholder="Filter emails…"
                    value={waitlistQuery}
                    onChange={(e) => setWaitlistQuery(e.target.value)}
                  />
                </div>
                <a href="/api/admin/waitlist.csv" className="adm-btn-secondary">
                  <Download size={14} />
                  <span>Export CSV</span>
                </a>
              </div>
            </div>

            {filteredWaitlist.length === 0 ? (
              <p className="adm-empty-inline">No matching subscribers yet.</p>
            ) : (
              <div className="adm-table-wrap">
                <table className="adm-table">
                  <thead>
                    <tr>
                      <th>Email</th>
                      <th>Subscribed</th>
                      <th className="adm-th-actions">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredWaitlist.map((sub) => (
                      <tr key={sub.id}>
                        <td className="adm-mono-cell">{sub.email}</td>
                        <td className="adm-muted-cell">{formatDateTime(sub.createdAt)}</td>
                        <td className="adm-td-actions">
                          <button
                            type="button"
                            className="adm-icon-ghost"
                            onClick={() => handleCopy(`wl-${sub.id}`, sub.email)}
                            title="Copy email"
                            aria-label={`Copy ${sub.email}`}
                          >
                            {copiedId === `wl-${sub.id}` ? <Check size={14} /> : <Copy size={14} />}
                          </button>
                          <button
                            type="button"
                            className="adm-icon-ghost is-danger"
                            onClick={() => void handleDeleteSubscriber(sub.id)}
                            title="Remove subscriber"
                            aria-label={`Remove ${sub.email}`}
                          >
                            <Trash2 size={14} />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        )}

        {/* TAB 4: User Feedback Inbox */}
        {activeTab === 'feedback' && (
          <section className="adm-panel">
            <div className="adm-panel-head adm-head-actions">
              <div>
                <h2 className="adm-panel-title">Feedback inbox ({feedback.length})</h2>
                <p className="adm-panel-sub">Direct bug reports, praise, and product notes.</p>
              </div>
              <div className="adm-filter-pills">
                {(['all', 'bug', 'general', 'praise', 'enterprise'] as const).map((topic) => (
                  <button
                    key={topic}
                    type="button"
                    className={`adm-pill-btn${feedbackTopicFilter === topic ? ' is-active' : ''}`}
                    onClick={() => setFeedbackTopicFilter(topic)}
                  >
                    {topic === 'enterprise' ? 'Team' : topic.charAt(0).toUpperCase() + topic.slice(1)}
                  </button>
                ))}
              </div>
            </div>

            {filteredFeedback.length === 0 ? (
              <p className="adm-empty-inline">No feedback messages in this filter yet.</p>
            ) : (
              <div className="adm-card-list">
                {filteredFeedback.map((entry) => (
                  <article key={entry.id} className="adm-msg-card">
                    <div className="adm-msg-head">
                      <div className="adm-msg-meta">
                        <span className={`adm-topic-tag is-${entry.topic}`}>
                          {entry.topic === 'enterprise' ? 'Team' : entry.topic}
                        </span>
                        <strong>{entry.name || 'Anonymous'}</strong>
                        {entry.email && (
                          <button
                            type="button"
                            className="adm-copy-email"
                            onClick={() => handleCopy(`fb-${entry.id}`, entry.email || '')}
                            title="Copy sender email"
                          >
                            {entry.email}
                            {copiedId === `fb-${entry.id}` ? <Check size={12} /> : <Copy size={12} />}
                          </button>
                        )}
                      </div>
                      <div className="adm-msg-right">
                        <span className="adm-muted-cell">{formatDateTime(entry.createdAt)}</span>
                        <button
                          type="button"
                          className="adm-icon-ghost is-danger"
                          onClick={() => void handleDeleteFeedback(entry.id)}
                          title="Delete message"
                          aria-label="Delete feedback message"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </div>
                    <p className="adm-msg-body">{entry.message}</p>
                  </article>
                ))}
              </div>
            )}
          </section>
        )}

        {/* TAB 5: Roadmap / Wishlist */}
        {activeTab === 'roadmap' && (
          <section className="adm-panel">
            <div className="adm-panel-head">
              <div>
                <h2 className="adm-panel-title">Roadmap items ({wishlist.length})</h2>
                <p className="adm-panel-sub">Update item status or prune community entries.</p>
              </div>
            </div>

            {wishlist.length === 0 ? (
              <p className="adm-empty-inline">No roadmap items found.</p>
            ) : (
              <div className="adm-table-wrap">
                <table className="adm-table">
                  <thead>
                    <tr>
                      <th>Votes</th>
                      <th>Feature</th>
                      <th>Category</th>
                      <th>Status</th>
                      <th className="adm-th-actions">Remove</th>
                    </tr>
                  </thead>
                  <tbody>
                    {wishlist.map((item) => (
                      <tr key={item.id}>
                        <td className="adm-mono-cell">
                          <strong>{item.votes}</strong>
                        </td>
                        <td>
                          <div className="adm-rm-title">{item.title}</div>
                          <div className="adm-rm-sub">by {item.authorName}</div>
                        </td>
                        <td className="adm-muted-cell">{item.category}</td>
                        <td>
                          <select
                            className="adm-select"
                            value={item.status}
                            aria-label={`Status for ${item.title}`}
                            onChange={(e) =>
                              void handleStatusChange(item.id, e.target.value as WishlistStatus)
                            }
                          >
                            {ROADMAP_STATUSES.map((st) => (
                              <option key={st} value={st}>
                                {st}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="adm-td-actions">
                          <button
                            type="button"
                            className="adm-icon-ghost is-danger"
                            onClick={() => void handleDeleteWishlist(item.id)}
                            title="Delete item"
                            aria-label={`Delete ${item.title}`}
                          >
                            <Trash2 size={14} />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        )}
      </main>
    </div>
  );
};
