import { useCallback, useEffect, useState } from "react";
import { GraftConfig, KiranaLedger } from "@graft/npm-kirana-ledger-service";

GraftConfig.host = import.meta.env.VITE_LEDGER_GRAFT_HOST || "ws://localhost:80/ws";

const DEFAULT_ITEMS = [
  "Tata Salt 1kg",
  "Amul Milk 500ml",
  "Parle-G 100g",
  "Fortune Oil 1L",
  "Toor Dal 1kg"
];

function getRunOutBadge(days) {
  if (days === null || days === undefined || days < 0) {
    return { label: "No recent sales", cls: "safe" };
  }
  if (days <= 2) {
    return { label: `${days}d left`, cls: "urgent" };
  }
  if (days <= 5) {
    return { label: `${days}d left`, cls: "warn" };
  }
  return { label: `${days}d left`, cls: "safe" };
}

export default function App() {
  const [threshold, setThreshold] = useState(10);
  const [lowStock, setLowStock] = useState({ count: 0, items: [] });
  const [dues, setDues] = useState({ customerCount: 0, totalPendingDue: 0, customers: [] });
  const [status, setStatus] = useState("Connecting...");
  const [loading, setLoading] = useState(false);

  const [mode, setMode] = useState("sale");
  const [item, setItem] = useState("Tata Salt 1kg");
  const [qty, setQty] = useState("1");
  const [customer, setCustomer] = useState("");
  const [amount, setAmount] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState(null);

  const refresh = useCallback(async (limit = threshold) => {
    setLoading(true);
    try {
      const [stockJson, duesJson] = await Promise.all([
        KiranaLedger.getLowStock(Number(limit)),
        KiranaLedger.getPendingDues()
      ]);
      setLowStock(JSON.parse(stockJson));
      setDues(JSON.parse(duesJson));
      setStatus("Connected via Graft");
    } catch (err) {
      setStatus(`Gateway error: ${err.message}`);
    } finally {
      setLoading(false);
    }
  }, [threshold]);

  useEffect(() => {
    refresh(threshold);
  }, [refresh, threshold]);

  async function handleSubmit(e) {
    e.preventDefault();
    setSubmitting(true);
    setFeedback(null);
    try {
      let raw;
      if (mode === "sale") {
        raw = await KiranaLedger.recordSale(item, Number(qty));
      } else if (mode === "udhaar") {
        raw = await KiranaLedger.recordUdhaar(customer, Number(amount), item, Number(qty));
      } else {
        raw = await KiranaLedger.addStock(item, Number(qty));
      }

      const res = JSON.parse(raw);
      if (!res.ok) {
        setFeedback({ ok: false, text: res.error || "Operation failed." });
      } else if (mode === "sale") {
        const forecastNote =
          res.runOutDays != null && res.runOutDays >= 0
            ? ` • Runs out in ${res.runOutDays}d (reorder ${res.suggestedReorderQty})`
            : "";
        setFeedback({
          ok: true,
          text: `Sale recorded: ${res.soldQty} × ${res.item}. Stock left: ${res.remainingStock}${forecastNote}`
        });
      } else if (mode === "udhaar") {
        setFeedback({
          ok: true,
          text: `Udhaar recorded: ₹${res.addedAmount} for ${res.customer} (Total due: ₹${res.totalDue})`
        });
        setCustomer("");
        setAmount("");
      } else {
        setFeedback({
          ok: true,
          text: `Stock added: +${res.addedQty} × ${res.item}. Total stock: ${res.stock}`
        });
      }
      await refresh(threshold);
    } catch (err) {
      setFeedback({ ok: false, text: err.message });
    } finally {
      setSubmitting(false);
    }
  }

  async function quickRestock(itemName) {
    setFeedback(null);
    try {
      const res = JSON.parse(await KiranaLedger.addStock(itemName, 10));
      setFeedback({
        ok: Boolean(res.ok),
        text: res.ok ? `Added +10 to ${res.item} (now ${res.stock})` : res.error
      });
      await refresh(threshold);
    } catch (err) {
      setFeedback({ ok: false, text: err.message });
    }
  }

  const urgentCount = lowStock.items.filter(
    (entry) => entry.runOutDays != null && entry.runOutDays >= 0 && entry.runOutDays <= 2
  ).length;
  const knownItems = Array.from(
    new Set([...DEFAULT_ITEMS, ...lowStock.items.map((entry) => entry.item)])
  );
  const connected = status.startsWith("Connected");

  return (
    <div className="page">
      <header className="topbar">
        <div className="brand">
          <h1>Kirana Copilot</h1>
          <p>Neighbourhood stock forecasts &amp; udhaar tracker — zero REST APIs, powered by Graftcode</p>
        </div>
        <div className="topbar-actions">
          <span className={`pill ${connected ? "ok" : "err"}`}>{status}</span>
          <button
            type="button"
            className="btn-secondary"
            onClick={() => refresh(threshold)}
            disabled={loading}
          >
            {loading ? "Refreshing..." : "Refresh"}
          </button>
        </div>
      </header>

      <section className="kpis">
        <div className="kpi">
          <div className="kpi-label">Low-Stock Alerts (&le; {threshold})</div>
          <div className="kpi-value">{lowStock.count}</div>
        </div>
        <div className="kpi">
          <div className="kpi-label">Critical (&le; 2 Days Left)</div>
          <div className="kpi-value">{urgentCount}</div>
        </div>
        <div className="kpi">
          <div className="kpi-label">Pending Udhaar ({dues.customerCount} customers)</div>
          <div className="kpi-value">₹{dues.totalPendingDue}</div>
        </div>
      </section>

      <main className="grid">
        <section className="card">
          <div className="card-head">
            <h2>Low-Stock Alerts &amp; Forecasts</h2>
            <label className="threshold-control">
              Threshold
              <input
                type="number"
                min="0"
                value={threshold}
                onChange={(e) => setThreshold(Math.max(0, Number(e.target.value) || 0))}
              />
            </label>
          </div>

          {lowStock.items.length === 0 ? (
            <p className="empty">No items at or below {threshold} units.</p>
          ) : (
            <table>
              <thead>
                <tr>
                  <th>Item</th>
                  <th>Stock</th>
                  <th>Avg/Day</th>
                  <th>Run-Out</th>
                  <th>Reorder</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {lowStock.items.map((row) => {
                  const badge = getRunOutBadge(row.runOutDays);
                  return (
                    <tr key={row.item}>
                      <td><strong>{row.item}</strong></td>
                      <td>{row.stock} {row.unit}</td>
                      <td>{row.avgDailySales ?? "—"}</td>
                      <td>
                        <span className={`badge ${badge.cls}`}>{badge.label}</span>
                      </td>
                      <td>{row.suggestedReorderQty ?? "—"}</td>
                      <td>
                        <button
                          type="button"
                          className="btn-secondary"
                          onClick={() => quickRestock(row.item)}
                        >
                          +10
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </section>

        <div className="stack">
          <section className="card">
            <div className="card-head">
              <h2>Quick Counter Entry</h2>
            </div>

            <div className="tabs">
              <button
                type="button"
                className={`tab ${mode === "sale" ? "active" : ""}`}
                onClick={() => setMode("sale")}
              >
                Record Sale
              </button>
              <button
                type="button"
                className={`tab ${mode === "udhaar" ? "active" : ""}`}
                onClick={() => setMode("udhaar")}
              >
                Record Udhaar
              </button>
              <button
                type="button"
                className={`tab ${mode === "stock" ? "active" : ""}`}
                onClick={() => setMode("stock")}
              >
                Add Stock
              </button>
            </div>

            <form className="form-grid" onSubmit={handleSubmit}>
              {mode === "udhaar" && (
                <div className="form-row">
                  <label>
                    Customer Name
                    <input
                      type="text"
                      required
                      placeholder="e.g. Meena Patel"
                      value={customer}
                      onChange={(e) => setCustomer(e.target.value)}
                    />
                  </label>
                  <label>
                    Credit Amount (₹)
                    <input
                      type="number"
                      min="1"
                      required
                      placeholder="e.g. 240"
                      value={amount}
                      onChange={(e) => setAmount(e.target.value)}
                    />
                  </label>
                </div>
              )}

              <div className="form-row">
                <label>
                  Item Name
                  <input
                    type="text"
                    list="kirana-items"
                    required
                    value={item}
                    onChange={(e) => setItem(e.target.value)}
                  />
                  <datalist id="kirana-items">
                    {knownItems.map((name) => (
                      <option key={name} value={name} />
                    ))}
                  </datalist>
                </label>

                <label>
                  Quantity
                  <input
                    type="number"
                    min="1"
                    required
                    value={qty}
                    onChange={(e) => setQty(e.target.value)}
                  />
                </label>
              </div>

              <button type="submit" className="btn-primary" disabled={submitting}>
                {submitting
                  ? "Saving..."
                  : mode === "sale"
                    ? "Record Sale"
                    : mode === "udhaar"
                      ? "Record Udhaar"
                      : "Add Stock"}
              </button>
            </form>

            {feedback && (
              <div className={`notice ${feedback.ok ? "ok" : "err"}`}>{feedback.text}</div>
            )}
          </section>

          <section className="card">
            <div className="card-head">
              <h2>Pending Dues (Udhaar)</h2>
              <strong>₹{dues.totalPendingDue}</strong>
            </div>

            {dues.customers.length === 0 ? (
              <p className="empty">No pending dues.</p>
            ) : (
              <div className="stack">
                {dues.customers.map((entry) => (
                  <div className="due-item" key={entry.customer}>
                    <div className="due-top">
                      <span>{entry.customer}</span>
                      <span className="due-amount">₹{entry.balance}</span>
                    </div>
                    <ul className="due-entries">
                      {entry.entries.slice(-3).map((tx, idx) => (
                        <li key={idx}>
                          {tx.item} × {tx.qty} — ₹{tx.amount}
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </main>
    </div>
  );
}
