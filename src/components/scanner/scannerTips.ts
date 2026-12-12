// Why each field on the finEdge Scanner pages (EOD Score, Backtest) exists. Keyed by the label shown.
export const SCANNER_TIPS: Record<string, string> = {
  // sections
  "Strategy": "The basics of this backtest: its name, the period it runs over and the money it starts with.",
  "Stock Universe": "Decides which stocks the strategy is allowed to pick from, before any ranking happens.",
  "Capital": "How much money is invested and how many stocks it is split across.",
  "Portfolio Rules": "How stocks are ranked, how many are held, and when a held stock is dropped.",
  "Rebalancing": "How often the portfolio is re-ranked and reshuffled to follow the latest scores.",
  "Stop Loss": "Sells a stock automatically once it falls by the set percentage, to limit losses.",
  "Regime Filter": "Watches a market index. When the trend turns weak, the strategy cuts exposure instead of staying fully invested.",
  "Uncorrelated Asset": "While the regime filter says the market is weak, the freed-up money goes into an asset that doesn't move with stocks, such as gold.",
  "Brokerage & Taxes": "Adds realistic trading costs so the result is closer to what you would actually earn.",
  "Scoring": "The date the stocks are scored on.",
  "Scoring Formula": "The formula that gives every stock a score. Higher score = ranked higher = picked first.",
  // universe
  "Universe": "The index or list of stocks to choose from, e.g. Nifty 50 or Nifty 500.",
  "Index": "The index whose stocks are scored and ranked.",
  "Sector": "Limit the stocks to chosen sectors. Leave empty to include every sector.",
  "Price Filter": "Only buy stocks priced inside the Min–Max range. A stock you already hold is sold only by Exit Rank, not by this filter.",
  "Min Price": "Stocks priced below this are skipped.",
  "Max Price": "Stocks priced above this are skipped.",
  // strategy
  "Strategy Name": "A name to recognise this run by when you look at it later.",
  "Start Date": "First day of the backtest. The strategy buys its first portfolio on this date.",
  "End Date": "Last day of the backtest.",
  "Starting Capital": "Money the backtest starts with. Profit and loss are measured against this.",
  "Score Date": "Stocks are scored using data up to this date.",
  // capital / rules
  "No. of Stocks": "How many top-ranked stocks to buy. The capital is divided among them.",
  "No. of Stocks in Portfolio": "How many top-ranked stocks to hold at a time. The capital is divided among them.",
  "Exit Rank": "A held stock is sold only when its rank falls below this number. A higher value means fewer sells and less churn.",
  "Stock Rollover": "If a stock costs more than its share of capital, buy the next ranked stock instead (up to Exit Rank).",
  "Position Sizing": "How money is split between the chosen stocks. Equal Weight gives each one the same amount.",
  "Reuse Cash": "Re-invest the cash left over after exits instead of keeping it idle.",
  // rebalancing
  "Rebalance Frequency": "How often the portfolio is re-ranked: weekly, monthly, quarterly and so on.",
  "Rebalance Date": "Which day the rebalance happens relative to the scheduled day: same day or the next / previous trading day.",
  "Alternative Rebalance Day": "Used when the scheduled rebalance day is a market holiday: trade on the next or the previous trading day.",
  // stop loss
  "Stop Loss %": "A stock is sold once it falls this many percent from its buy price.",
  "Stop Loss Rebalance Timing": "When the money from a stopped-out stock is put back to work: right away or at the next rebalance.",
  // regime
  "Indicator": "The signal that tells whether the market trend is strong or weak (Supertrend, Moving Average, RSI or MACD).",
  "Timeframe": "The candle size the indicator is calculated on: daily, weekly or monthly.",
  "Filter Action": "What to do when the market turns weak: move half the portfolio or all of it to cash.",
  "Regime Index": "The market index the indicator is read from, e.g. Nifty 50.",
  "ATR Period": "Number of candles used to measure volatility for Supertrend.",
  "Multiplier": "How wide the Supertrend band is. A bigger value reacts slower and flips less often.",
  "Period": "Number of candles the indicator looks back over.",
  "Sell Below": "RSI level below which the market is treated as weak.",
  "Fast": "Length of the fast moving average in MACD.",
  "Slow": "Length of the slow moving average in MACD.",
  "Signal": "Length of the signal line in MACD.",
  // uncorrelated
  "Asset Type": "The asset bought while the market is weak.",
  "Allocation": "Share of the freed-up money that goes into this asset.",
  "Buy on the first day if the market starts weak": "If the market is already weak on day one, buy the asset right away instead of waiting for the next signal.",
  // charges
  "Brokerage per order": "Flat fee charged on every buy or sell order.",
  "Slippage": "The small price difference between the price you expect and the price you actually get, as a percentage.",
  // save-as-portfolio dialog
  "Portfolio": "The portfolio group this strategy is saved under. Pick one, or add a new one.",
  "Broker": "Where the orders for this portfolio will go. Virtual (Paper Trade) places no real orders.",
};
