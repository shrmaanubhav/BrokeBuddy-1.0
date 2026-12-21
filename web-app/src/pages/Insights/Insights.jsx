import React, { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";

import api from "../../lib/api";
import { TRANSACTIONS_CHANGED_EVENT } from "../Chat/pendingAction";
import TrendChart from "./TrendChart";
import { categoryLabel, currentMonth, dayLabel, formatINR, monthOptions, rangeLabel, spendingChange } from "./insights";
import "../Dashboard/Dashboard.css";
import "./Insights.css";

const Stat = ({ label, value, meta, tone }) => (
  <article className="dashboard-summary-card">
    <div className="dashboard-summary-card-header"><span>{label}</span></div>
    <div className="dashboard-summary-value">{value}</div>
    {meta && <div className={`dashboard-summary-meta insights-meta--${tone ?? "plain"}`}>{meta}</div>}
  </article>
);

export default function Insights() {
  const latest = useMemo(() => currentMonth(), []);
  const [month, setMonth] = useState(latest);
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    let live = true;
    const load = async () => {
      setIsLoading(true);
      try {
        const res = await api.get("/api/insights", { params: { month } });
        if (live) { setData(res.data); setError(null); }
      } catch (err) {
        if (live) setError(err.response?.data?.message || "Couldn't load insights.");
      } finally {
        if (live) setIsLoading(false);
      }
    };
    load();
    window.addEventListener(TRANSACTIONS_CHANGED_EVENT, load);
    return () => { live = false; window.removeEventListener(TRANSACTIONS_CHANGED_EVENT, load); };
  }, [month]);

  const s = data?.summary;
  const change = data ? spendingChange(data) : null;
  const topCategory = data?.categories?.[0]?.amount || 0;
  const hasSpending = (s?.spent ?? 0) > 0;

  return (
    <div className="dashboard-page">
      <main className="dashboard-main dashboard-container insights-page">
        <section className="dashboard-overview">
          <div className="dashboard-overview-intro">
            <p className="dashboard-kicker">Insights</p>
            <h1>Where your money went</h1>
            <p className="dashboard-overview-sub">
              {data ? `${rangeLabel(data.period)}${data.isCurrent ? " (so far)" : ""}` : " "}
            </p>
          </div>
          <div className="dashboard-overview-actions">
            <select className="insights-month" value={month} onChange={(e) => setMonth(e.target.value)} aria-label="Month">
              {monthOptions(latest).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          </div>
        </section>

        {error ? (
          <div className="dashboard-panel dashboard-empty-state"><h3>Couldn&apos;t load insights</h3><p>{error}</p></div>
        ) : !data ? (
          <p className="insights-muted">Loading…</p>
        ) : (
          <div className={isLoading ? "insights-loading" : undefined}>
            <section className="dashboard-summary-grid insights-stats">
              <Stat label="Spent" value={formatINR(s.spent)} meta={change.text} tone={change.tone} />
              <Stat label="Received" value={formatINR(s.received)} meta={`${s.receivedCount} transaction${s.receivedCount === 1 ? "" : "s"}`} />
              <Stat label="Net" value={formatINR(s.net, { sign: true })} meta={s.net > 0 ? "More in than out" : s.net < 0 ? "More out than in" : "Nothing left over"} />
              <Stat label="Per day" value={formatINR(s.averageSpentPerDay)} meta={`Average spent over ${s.days} day${s.days === 1 ? "" : "s"}`} />
            </section>

            <section className="insights-grid">
              <article className="dashboard-panel">
                <div className="panel-header"><h2>Last 6 months</h2></div>
                <TrendChart trend={data.trend} selected={data.month} />
              </article>

              <article className="dashboard-panel">
                <div className="panel-header"><h2>By category</h2></div>
                {hasSpending ? (
                  <ul className="insights-bars">
                    {data.categories.map((c) => (
                      <li key={c.category}>
                        <div className="insights-bar-head">
                          <span>{categoryLabel(c.category)}</span>
                          <span><b>{formatINR(c.amount)}</b> · {Math.round(c.share)}%</span>
                        </div>
                        <div className="insights-bar-track">
                          <div className="insights-bar-fill" style={{ width: `${(c.amount / topCategory) * 100}%` }} />
                        </div>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="insights-muted">No spending in this period.</p>
                )}
              </article>

              <article className="dashboard-panel">
                <div className="panel-header"><h2>Top payees</h2></div>
                {data.payees.list.length ? (
                  <ol className="insights-list">
                    {data.payees.list.map((p) => (
                      <li key={p.payee}>
                        <span className="insights-list-name">{p.payee}</span>
                        <span className="insights-list-meta">{p.transactions} payment{p.transactions === 1 ? "" : "s"} · {Math.round(p.share)}%</span>
                        <b>{formatINR(p.amount)}</b>
                      </li>
                    ))}
                    {data.payees.others.payees > 0 && (
                      <li className="insights-list-others">
                        <span className="insights-list-name">{data.payees.others.payees} others</span>
                        <span />
                        <b>{formatINR(data.payees.others.amount)}</b>
                      </li>
                    )}
                  </ol>
                ) : (
                  <p className="insights-muted">No payments in this period.</p>
                )}
              </article>

              <article className="dashboard-panel">
                <div className="panel-header"><h2>Largest spends</h2></div>
                {data.largest.length ? (
                  <ol className="insights-list">
                    {data.largest.map((t) => (
                      <li key={t.id}>
                        <span className="insights-list-name">{t.payee}</span>
                        <span className="insights-list-meta">{dayLabel(t.date)} · {categoryLabel(t.category)}</span>
                        <b>{formatINR(t.amount)}</b>
                      </li>
                    ))}
                  </ol>
                ) : (
                  <p className="insights-muted">No spending in this period.</p>
                )}
                <Link to="/chatbot" className="panel-link">Ask BUD about it →</Link>
              </article>
            </section>
          </div>
        )}
      </main>
    </div>
  );
}
