# ADR-0129 — HTTPS at home comes from Tailscale Serve

**Status:** Accepted · **Date:** 2026-12-17 · **Issue:** #349 · changes how [ADR-0006](0006-deployment-topology.md)'s Caddy is reached

## Context

The first real setup of the home server could not be opened in a browser. Compose never gave Caddy
`APP_ORIGIN`, so it served `localhost` only. With the name it failed too: for a `*.ts.net` name
Caddy asks the machine's `tailscaled` for a certificate over a Unix socket, which a container
doesn't have, and Windows doesn't have at all. CI missed both, as it tested `https://localhost`.

## Decision

1. **Tailscale Serve on the host ends HTTPS** and forwards to Caddy. Tailscale gets and renews the
   certificate. One command, once: `tailscale serve --bg http://127.0.0.1:8480`.
2. **Caddy speaks plain HTTP, published on `127.0.0.1` only.** The address is fixed in
   `docker-compose.yml`, so no setting can expose it. `BIND_ADDR` is gone; `CADDY_PORT` changes the port.
3. **Caddy stays**, for the body cap (ADR-0126) and compression.
4. **Caddy trusts `X-Forwarded-*` from private addresses** and passes the app one address: the
   device's. Sign-in rate limits then count per device instead of once for everybody.
5. **The stack test uses a made-up `ts.net` name** and checks the address the rate limit stored.

Rejected: **`tailscale cert` files mounted into Caddy** (they expire after 90 days, so a failed renewal
job takes the app down); **Tailscale in a container** (a second tailnet machine and an auth key to keep).

## Consequences

- Serve keeps its setting across restarts. **Never use `tailscale funnel`:** it would publish the app
  on the internet.
- Docker no longer needs Tailscale's address to exist before Caddy can start.
- Between Serve and Caddy the traffic is plain HTTP, inside the one machine. Records are ciphertext
  there anyway, but a program on the server could read a session cookie. It could already read `.env`.
- A program on the server can fake its address to the rate limit. The same reasoning applies.
- The machine's name is public in certificate logs. Choose a plain one before turning HTTPS on.
