import json
import math

__all__ = ["KiranaInsights"]


def _parse_sales_metrics(sales_history_json):
    """Parse stock and daily sales JSON into (current_stock, avg_daily_sales, window_days)."""
    raw = json.loads(sales_history_json)
    if isinstance(raw, list):
        current_stock = 0.0
        sales = raw
    elif isinstance(raw, dict):
        current_stock = float(raw.get("currentStock", raw.get("stock", 0)) or 0)
        sales = raw.get("dailySales", raw.get("sales", []))
    else:
        raise ValueError("salesHistoryJson must be a JSON object or array.")

    window = [float(x) for x in sales if isinstance(x, (int, float)) and x >= 0][-7:]
    avg_daily_sales = round(sum(window) / len(window), 2) if window else 0.0
    return current_stock, avg_daily_sales, len(window)


class KiranaInsights:
    """Plain static forecasting service exposed via Graftcode Gateway."""

    @staticmethod
    def predictRunOutDays(item: str, salesHistoryJson: str) -> str:
        """Predict days until stock runs out using a 7-day simple moving average."""
        try:
            current_stock, avg_daily_sales, window_days = _parse_sales_metrics(salesHistoryJson)
        except Exception as exc:
            return json.dumps({"ok": False, "item": item, "error": str(exc)})

        run_out_days = round(current_stock / avg_daily_sales, 1) if avg_daily_sales > 0 else -1
        return json.dumps(
            {
                "ok": True,
                "item": item,
                "currentStock": current_stock,
                "avgDailySales": avg_daily_sales,
                "windowDays": window_days,
                "runOutDays": run_out_days,
            }
        )

    @staticmethod
    def suggestReorderQty(item: str, salesHistoryJson: str) -> str:
        """Suggest reorder quantity for a 7-day stock buffer using simple moving average."""
        try:
            current_stock, avg_daily_sales, window_days = _parse_sales_metrics(salesHistoryJson)
        except Exception as exc:
            return json.dumps({"ok": False, "item": item, "error": str(exc)})

        target_days = 7
        target_stock = math.ceil(avg_daily_sales * target_days)
        suggested_qty = max(0, target_stock - math.floor(current_stock))
        return json.dumps(
            {
                "ok": True,
                "item": item,
                "currentStock": current_stock,
                "avgDailySales": avg_daily_sales,
                "windowDays": window_days,
                "targetDays": target_days,
                "suggestedReorderQty": suggested_qty,
            }
        )
