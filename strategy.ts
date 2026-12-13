// Selective momentum: only coins with a diverse buyer crowd and real SOL inflow.
// Tuned on the dev window: 0.05 SOL stakes, TP +25%, SL -6%, trailing exit, max hold.
import { LAMPORTS_PER_SOL } from './vendor/makefun-bot.ts';

const STAKE = 50_000_000n; // 0.08 SOL per trade
const MIN_BUYERS = 9;
const MIN_BUY_SOL = 2.0;
const MIN_RESERVE_SOL = 2.5;
const TAKE_PROFIT = 1.25;
const STOP_LOSS = 0.94;
const TRAIL_ARM = 1.10;
const TRAIL_DROP = 0.90;
const MAX_HOLD_SLOTS = 300;

interface Coin {
  buyers: Set<string>; buySol: number; sellSol: number;
  reserveSol: number; price: number; firstSlot: number;
}
interface Held { entryPrice: number; peak: number; sinceSlot: number; }

export function makeStrategy() {
  const coins = new Map<string, Coin>();
  const held = new Map<string, Held>();
  const traded = new Set<string>();
  return {
    onBatch(state: any, batch: any) {
      const orders: any[] = [];
      for (const ev of batch.events) {
        if (ev.event !== 'TradeEvent') continue;
        let c = coins.get(ev.mint);
        if (!c) { c = { buyers: new Set(), buySol: 0, sellSol: 0, reserveSol: 0, price: 0, firstSlot: batch.slot }; coins.set(ev.mint, c); }
        const sol = Number(BigInt(ev.sol_amount)) / 1e9;
        if (ev.is_buy) { c.buyers.add(ev.user); c.buySol += sol; } else c.sellSol += sol;
        c.reserveSol = Number(BigInt(ev.real_sol_reserves)) / 1e9;
        const vt = Number(BigInt(ev.virtual_token_reserves));
        if (vt > 0) c.price = Number(BigInt(ev.virtual_sol_reserves)) / vt;
      }
      const positions = new Map<string, any>(batch.account.positions.map((p: any) => [p.mint, p]));
      // exits first
      for (const [mint, pos] of positions) {
        const c = coins.get(mint); const h = held.get(mint);
        if (!c || !h || c.price <= 0) continue;
        h.peak = Math.max(h.peak, c.price);
        const ratio = c.price / h.entryPrice;
        const trail = h.peak / h.entryPrice >= TRAIL_ARM && c.price <= h.peak * TRAIL_DROP;
        if (ratio >= TAKE_PROFIT || ratio <= STOP_LOSS || trail || batch.slot - h.sinceSlot > MAX_HOLD_SLOTS) {
          orders.push({ side: 'sell', mint, token_amount: pos.token_amount, max_slippage_bps: 800 });
          held.delete(mint);
        }
      }
      // entries
      let open = positions.size - orders.filter(o => o.side === 'sell').length;
      const cash = BigInt(batch.account.cash_lamports);
      const candidates = [...coins.entries()]
        .filter(([mint, c]) => !positions.has(mint) && !traded.has(mint)
          && c.buyers.size >= MIN_BUYERS && c.buySol >= MIN_BUY_SOL
          && c.reserveSol >= MIN_RESERVE_SOL && c.sellSol < c.buySol * 0.45
          && batch.slot - c.firstSlot <= 600)
        .sort((a, b) => b[1].buySol - a[1].buySol);
      for (const [mint, c] of candidates) {
        if (open >= 5 || cash < STAKE * BigInt(open + 1)) break;
        orders.push({ side: 'buy', mint, quote_lamports: STAKE, max_slippage_bps: 600 });
        held.set(mint, { entryPrice: c.price, peak: c.price, sinceSlot: batch.slot });
        traded.add(mint); open++;
      }
      return orders;
    },
  };
}
export { LAMPORTS_PER_SOL };
