/**
 * @file API price table for the € amount of a KI session (t102 Q.12 A)
 * @description Fixed list prices in US dollars per million tokens, as on
 * Anthropic's price list on 2026-12-18. Cache writes cost 1.25 × input for the
 * 5-minute cache and 2 × input for the 1-hour cache. Prices change only when
 * this file is updated; a session keeps the € amount it was written with.
 *
 * @functions
 *  → priceFor — the price row of a model id (null when unknown)
 *  → messageCostUsd — cost of one answer from its usage numbers
 *
 * @exports ModelPrice, MessageUsage, PRICE_TABLE_DATE, priceFor, messageCostUsd
 */

export const PRICE_TABLE_DATE = '2026-12-18';

export interface ModelPrice {
  /** $ per million input tokens. */
  input: number;
  /** $ per million output tokens. */
  output: number;
  /** $ per million cache-read tokens. */
  cacheRead: number;
  /** 📖 Haiku 5.5 only: prices for prompts above 100K tokens. */
  above100k?: { input: number; output: number; cacheRead: number };
}

/** 📖 Longest prefix wins, so "claude-opus-5-5" is not priced as "claude-opus-5". */
const PRICES: Array<[prefix: string, price: ModelPrice]> = [
  ['claude-fable-5-2', { input: 8, output: 40, cacheRead: 0.2 }],
  ['claude-mythos-5-2', { input: 8, output: 40, cacheRead: 0.2 }],
  ['claude-fable-5-1', { input: 10, output: 50, cacheRead: 0.25 }],
  ['claude-mythos-5-1', { input: 10, output: 50, cacheRead: 0.25 }],
  ['claude-fable-5', { input: 10, output: 50, cacheRead: 1 }],
  ['claude-mythos-5', { input: 10, output: 50, cacheRead: 1 }],
  ['claude-opus-5-5', { input: 4, output: 20, cacheRead: 0.2 }],
  ['claude-opus-5', { input: 5, output: 25, cacheRead: 0.5 }],
  ['claude-opus-4-8', { input: 5, output: 25, cacheRead: 0.5 }],
  ['claude-sonnet-5-5', { input: 2, output: 10, cacheRead: 0.1 }],
  ['claude-haiku-5-5', {
    input: 0.1, output: 0.5, cacheRead: 0.01,
    above100k: { input: 0.5, output: 2.5, cacheRead: 0.05 },
  }],
];

export function priceFor(model: string | undefined): ModelPrice | null {
  if (!model) return null;
  let best: ModelPrice | null = null;
  let bestLength = 0;
  for (const [prefix, price] of PRICES) {
    if ((model === prefix || model.startsWith(`${prefix}-`) || model.startsWith(`${prefix}[`))
      && prefix.length > bestLength) {
      best = price;
      bestLength = prefix.length;
    }
  }
  return best;
}

export interface MessageUsage {
  input: number;
  cacheWrite5m: number;
  cacheWrite1h: number;
  cacheRead: number;
  output: number;
}

/** Returns null when the model is not in the table. */
export function messageCostUsd(usage: MessageUsage, model: string | undefined): number | null {
  const base = priceFor(model);
  if (!base) return null;
  const prompt = usage.input + usage.cacheWrite5m + usage.cacheWrite1h + usage.cacheRead;
  const p = base.above100k && prompt > 100_000 ? base.above100k : base;
  return (
    usage.input * p.input
    + usage.cacheWrite5m * p.input * 1.25
    + usage.cacheWrite1h * p.input * 2
    + usage.cacheRead * p.cacheRead
    + usage.output * p.output
  ) / 1_000_000;
}
