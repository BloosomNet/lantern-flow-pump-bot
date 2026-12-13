// Lantern-flow momentum bot for the Pump.fun 6h paper replay (paper money only).
import { runBot } from './vendor/makefun-bot.ts';
import { makeStrategy } from './strategy.ts';

console.error('lantern-flow: selective momentum bot starting');
await runBot(makeStrategy());
