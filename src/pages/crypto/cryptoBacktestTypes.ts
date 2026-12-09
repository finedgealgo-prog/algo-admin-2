// Shared types/constants for the Crypto → Strategy Backtest page and its settings list.
export const WEEKDAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"] as const;
export type Weekday = (typeof WEEKDAYS)[number];
export type Weekdays = Record<Weekday, boolean>;
export const WEEKDAY_SHORT: Record<Weekday, string> = {
  monday: "M", tuesday: "T", wednesday: "W", thursday: "Th", friday: "F", saturday: "Sa", sunday: "Su",
};

export type SettingsRow = {
  id: string;
  name: string;
  ticker: string;
  checked: boolean;
  multiplier: number;
  weekdays: Weekdays;
  slippage: number; // %
};
