/**
 * Cloudflare Worker entry point for multiplayer. Routes WebSocket upgrades on
 * /parties/race/<room code> to that room's Durable Object (MultiplayerServer) and
 * /parties/matchmaker/global to the quick-play Matchmaker; anything else is a 404.
 * Sockets from other websites, or for instance names our clients never use, are refused
 * here so they never create a Durable Object (see access.ts).
 */
import { routePartykitRequest } from "partyserver";
import { isAllowedOrigin, isKnownInstance } from "./access";

export { MultiplayerServer } from "./server";
export { Matchmaker } from "./matchmaker";

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    // PartyServer takes a socket's connection id from `?_pk=` when present, and the rooms key
    // players by that id — a client choosing its own id could impersonate another rider.
    // Our clients never send it, so refuse it outright and let PartyServer generate ids.
    if (new URL(request.url).searchParams.has("_pk")) {
      return new Response("Bad request", { status: 400 });
    }
    const routed = await routePartykitRequest(request, env, {
      onBeforeConnect: (req, lobby) => {
        if (!isAllowedOrigin(req.headers.get("origin"))) return new Response("Forbidden", { status: 403 });
        if (!isKnownInstance(lobby.className, lobby.name)) return new Response("Not found", { status: 404 });
      },
      // Plain HTTP to a room has no use: clients only ever open sockets
      onBeforeRequest: () => new Response("Not found", { status: 404 }),
    });
    return routed ?? new Response("Not found", { status: 404 });
  },
} satisfies ExportedHandler<Env>;
