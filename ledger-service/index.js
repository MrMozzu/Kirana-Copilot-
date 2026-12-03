const { GraftConfig, KiranaInsights } = require("@graft/pypi-kirana-insights");

GraftConfig.host = process.env.INSIGHTS_GRAFT_HOST || "ws://host.docker.internal:8080/ws";

// In-memory store pre-seeded with typical neighbourhood kirana shop data.
const inventory = [
  { item: "Tata Salt 1kg", stock: 4, unit: "pkt", dailySales: [3, 4, 3, 5, 4] },
  { item: "Amul Milk 500ml", stock: 6, unit: "pkt", dailySales: [8, 10, 9, 11, 10] },
  { item: "Parle-G 100g", stock: 5, unit: "pkt", dailySales: [6, 5, 7, 6, 6] },
  { item: "Fortune Oil 1L", stock: 14, unit: "bottle", dailySales: [2, 1, 2, 2, 1] },
  { item: "Toor Dal 1kg", stock: 18, unit: "kg", dailySales: [2, 3, 2, 2, 3] }
];

const udhaarLedger = [
  {
    customer: "Ramesh Sharma",
    balance: 420,
    entries: [
      { item: "Toor Dal 1kg", qty: 2, amount: 320, recordedAt: "2026-11-29T10:15:00.000Z" },
      { item: "Tata Salt 1kg", qty: 4, amount: 100, recordedAt: "2026-11-30T16:40:00.000Z" }
    ]
  },
  {
    customer: "Sunita Devi",
    balance: 185,
    entries: [
      { item: "Fortune Oil 1L", qty: 1, amount: 185, recordedAt: "2026-11-30T18:20:00.000Z" }
    ]
  }
];

function findByName(list, key, target) {
  const needle = target.toLowerCase();
  return list.find((entry) => entry[key].toLowerCase() === needle);
}

async function fetchForecast(record) {
  const payload = JSON.stringify({
    currentStock: record.stock,
    dailySales: record.dailySales
  });
  try {
    const [runOutRaw, reorderRaw] = await Promise.all([
      KiranaInsights.predictRunOutDays(record.item, payload),
      KiranaInsights.suggestReorderQty(record.item, payload)
    ]);
    const runOut = JSON.parse(runOutRaw);
    const reorder = JSON.parse(reorderRaw);
    return {
      avgDailySales: runOut.avgDailySales ?? null,
      runOutDays: runOut.runOutDays ?? null,
      suggestedReorderQty: reorder.suggestedReorderQty ?? null
    };
  } catch (err) {
    return {
      avgDailySales: null,
      runOutDays: null,
      suggestedReorderQty: null,
      forecastError: err.message
    };
  }
}

// Plain class with public static methods so Graftcode Gateway exposes them cleanly as Grafts and MCP tools.
// Use single-line comments only inside this file so the Gateway JS analyzer parses metadata cleanly.
class KiranaLedger {
  static addStock(item, qty) {
    const itemName = String(item || "").trim();
    const addedQty = Number(qty);
    if (!itemName || !Number.isFinite(addedQty) || addedQty <= 0) {
      return JSON.stringify({ ok: false, error: "Provide a valid item name and positive qty." });
    }

    let record = findByName(inventory, "item", itemName);
    if (!record) {
      record = { item: itemName, stock: 0, unit: "unit", dailySales: [] };
      inventory.push(record);
    }
    record.stock += addedQty;

    return JSON.stringify({
      ok: true,
      item: record.item,
      addedQty,
      stock: record.stock
    });
  }

  static async recordSale(item, qty) {
    const itemName = String(item || "").trim();
    const soldQty = Number(qty);
    if (!itemName || !Number.isFinite(soldQty) || soldQty <= 0) {
      return JSON.stringify({ ok: false, error: "Provide a valid item name and positive qty." });
    }

    const record = findByName(inventory, "item", itemName);
    if (!record) {
      return JSON.stringify({ ok: false, error: `Item '${itemName}' not found in stock.` });
    }
    if (record.stock < soldQty) {
      return JSON.stringify({
        ok: false,
        error: `Insufficient stock for '${record.item}'. Available: ${record.stock}.`
      });
    }

    record.stock -= soldQty;
    record.dailySales.push(soldQty);
    const forecast = await fetchForecast(record);

    return JSON.stringify({
      ok: true,
      item: record.item,
      soldQty,
      remainingStock: record.stock,
      ...forecast
    });
  }

  static recordUdhaar(customer, amount, item, qty) {
    const customerName = String(customer || "").trim();
    const dueAmount = Number(amount);
    const itemName = String(item || "").trim();
    const soldQty = Number(qty);

    if (!customerName || !Number.isFinite(dueAmount) || dueAmount <= 0) {
      return JSON.stringify({ ok: false, error: "Provide a valid customer name and positive amount." });
    }

    let entry = findByName(udhaarLedger, "customer", customerName);
    if (!entry) {
      entry = { customer: customerName, balance: 0, entries: [] };
      udhaarLedger.push(entry);
    }

    const validQty = Number.isFinite(soldQty) && soldQty > 0 ? soldQty : 0;
    let remainingStock = null;
    if (itemName && validQty > 0) {
      const stockRecord = findByName(inventory, "item", itemName);
      if (stockRecord) {
        const deducted = Math.min(stockRecord.stock, validQty);
        stockRecord.stock -= deducted;
        if (deducted > 0) {
          stockRecord.dailySales.push(deducted);
        }
        remainingStock = stockRecord.stock;
      }
    }

    entry.balance += dueAmount;
    entry.entries.push({
      item: itemName || "Misc",
      qty: validQty,
      amount: dueAmount,
      recordedAt: new Date().toISOString()
    });

    return JSON.stringify({
      ok: true,
      customer: entry.customer,
      addedAmount: dueAmount,
      totalDue: entry.balance,
      item: itemName || "Misc",
      qty: validQty,
      remainingStock
    });
  }

  static async getLowStock(threshold) {
    const hasThreshold = threshold !== undefined && threshold !== null && threshold !== "";
    const limit = hasThreshold ? Number(threshold) : 10;
    if (!Number.isFinite(limit) || limit < 0) {
      return JSON.stringify({ ok: false, error: "Threshold must be a non-negative number." });
    }

    const matching = inventory
      .filter((record) => record.stock <= limit)
      .sort((a, b) => a.stock - b.stock);

    const items = await Promise.all(
      matching.map(async (record) => ({
        item: record.item,
        stock: record.stock,
        unit: record.unit,
        dailySales: record.dailySales,
        ...(await fetchForecast(record))
      }))
    );

    return JSON.stringify({
      threshold: limit,
      count: items.length,
      items
    });
  }

  static getPendingDues() {
    const customers = udhaarLedger
      .filter((entry) => entry.balance > 0)
      .sort((a, b) => b.balance - a.balance)
      .map((entry) => ({
        customer: entry.customer,
        balance: entry.balance,
        entries: entry.entries
      }));

    const totalPendingDue = customers.reduce((sum, entry) => sum + entry.balance, 0);

    return JSON.stringify({
      customerCount: customers.length,
      totalPendingDue,
      customers
    });
  }
}

module.exports = { KiranaLedger };
