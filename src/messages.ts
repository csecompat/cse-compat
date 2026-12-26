// Kept out of index.ts: the Workers runtime refuses to start locally when the
// entry module exports anything that is not a handler.
export const DEMO_DAILY_MESSAGE =
  "The public demo has reached today's limit and resets at midnight UTC. " +
  'Self-host with your own (free-tier) key to keep testing: https://github.com/csecompat/cse-compat';

export const DEMO_RATE_MESSAGE =
  'Demo limit reached: the public demo key allows 10 requests per minute per visitor. ' +
  'For unlimited use, self-host with your own key: https://github.com/csecompat/cse-compat';

export const DEMO_CREDITS_MESSAGE =
  'The public demo has used up its search credits for now. Self-host with your own ' +
  '(free-tier) key to keep testing: https://github.com/csecompat/cse-compat';
