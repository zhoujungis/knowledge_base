// Cloudflare Pages Functions catch-all for the API.
// Static assets are served by Pages; only /api/* reaches this function.
import worker from '../../worker/index.mjs';

export function onRequest(context) {
  return worker.fetch(context.request, context.env, context);
}
