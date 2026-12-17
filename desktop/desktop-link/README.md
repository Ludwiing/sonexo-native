# Linking Sonexo Native to a web profile

**Proposed integration. Activation requires approval and deployment by the Sonexo operator.**
Shipping the desktop app or publishing this crate does not enable the service.
This Rust library supplies the HTTP handlers and renders consent as plain HTML without JavaScript.
The operator supplies HTTPS, routing and access to Sonexo's private session and profile store.

Google sign-in stays on the website. The system browser uses the Sonexo session to
approve **read-only** music access. The desktop receives a temporary Sonexo grant.
If the user enables automatic sync, the desktop checks for changes once per minute
for up to 15 minutes. No local edits are sent to the website.
It never needs a Google credential, a browser cookie or a shared client secret.

## Host adapter

Mount the routes below only at `https://www.sonexo.app/api/desktop`. Verify the TLS authority
at ingress. Forward the full path and query with one `Host: www.sonexo.app` header to
[`Broker::handle`](src/lib.rs) as an `http::Request<Vec<u8>>`. Return the status, headers
and body unchanged, including the consent page's security policy and the 303 redirect.
Apply request rate limits and cap the query and body at 4,096 bytes each before buffering.
Exclude these routes from caches, analytics and logs of URLs, headers or bodies.

Implement [`Profiles`](src/lib.rs) against the same private store as the web app.

* `session(headers)` authenticates the Sonexo browser session on both consent requests.
  Check expiry and resolve the owning account. Set `google_linked` for a Google account
  or a verified Google link. Use a stable desktop-specific pseudonym for `account`
  (32 bytes encoded as unpadded base64url) and a server-only, noncredential identifier
  for `binding` (1–256 bytes) tied to that exact session. The entire session must match
  at approval. Never trust an account ID supplied by the desktop.
* `profile(session)` revalidates that binding and Google link at code exchange and on
  **every read**. Return `None` after logout, expiry, revocation, deletion or unlinking.
  Return a fresh profile containing `orbit`, `preferences.saved` and `preferences.playlists`
  on success. [The projection](src/projection.rs) selects music fields for transmission.
  Never send the raw profile, session records or provider data to the client.

### Optional return from Google sign-in

Without this integration, visitors who need to sign in see instructions to open
Sonexo in another tab and reload. To return them directly to consent instead,
connect the official site's existing sign-in flow as follows.

1. Implement `Profiles::sign_in_binding(headers) -> Option<[u8; 32]>`. Return an
   unpredictable noncredential identifier for the current anonymous browser.
   Use the host's validated pre-login session. Never trust an ID supplied by the
   desktop or an arbitrary browser header. The default returns `None`.
2. With a binding, `GET /authorize` validates the desktop request and renders
   a form that posts only a single-use CSRF handle. Route `POST /api/desktop/sign-in`
   to the site's handler. Call `broker.take_sign_in(&request, profiles)` there
   instead of `handle`. It checks the exact host, origin, route, form, browser
   binding and 120-second expiry. Reject `None` with 403 and no redirect.
3. On success, store the returned relative `/api/desktop/authorize?…` path only
   on the server, bound to this browser and its one-time Google login transaction.
   Discard it on failure, timeout or cancellation. Keep the site's own Google
   callback, state and nonce checks. Do not send the desktop path to Google.
   Serve a same-origin login page from this POST because form navigation is
   restricted to the site. Use `Cache-Control: private, no-store`.
4. After successful website sign-in, consume the saved path once and return
   the browser there with a 303. Never use a user-supplied return URL. The broker
   rechecks the authenticated session and shows a fresh consent form. Only
   explicit approval creates a desktop authorization code. The desktop waits
   180 seconds total for the browser, including login and approval.

Both forms set `Referrer-Policy: strict-origin` so the POST can send an Origin
without exposing the path or query. Other broker responses use `no-referrer`.

## Protocol v1

Paths are relative to the base above. Only `GET /authorize` accepts a query.
Consent and token POSTs use `application/x-www-form-urlencoded`. The native
[client](../src/web_link.rs) expects JSON for successful reads and token exchange
and does not follow redirects. Only the browser follows the consent redirect.

| Request | Input and response |
| --- | --- |
| `GET /config` | Return `{"version":1,"client_id":"sonexo-native","scope":"orbit.read","pkce":"S256"}` to enable linking. |
| `GET /authorize` | Browser sends `client_id=sonexo-native`, `scope=orbit.read`, `response_type=code`, `redirect_uri`, `state`, `code_challenge_method=S256` and `code_challenge`. Return a consent form valid for 120 seconds, the optional sign-in form, or sign-in and linking instructions (401 or 403). |
| `POST /authorize` | Require `Origin: https://www.sonexo.app`, the session, single-use `csrf` and `decision=allow` or `deny`. Redirect with 303 to the exact callback with `state` and either `code` or `error=access_denied`. |
| `POST /token` | Send `grant_type=authorization_code`, the same `client_id` and `redirect_uri`, the single-use `code` (60 seconds) and `code_verifier`. Return `{"access_token":"…","token_type":"Bearer","expires_in":900,"scope":"orbit.read"}`. No refresh token. |
| `GET /orbit` | Send `Authorization: Bearer <access_token>`. Return the snapshot below. An invalid or expired token returns 401. |
| `POST /revoke` | Same bearer header, empty body. Remove the grant and return 204. |

The only callback is `http://127.0.0.1:<port>/sonexo` on a dynamically chosen port from
1024 to 65535. Desktop checks the callback host and state and waits up to 180 seconds.
State, PKCE challenge, CSRF handle, code and token each encode 32 bytes as unpadded
base64url. The challenge encodes SHA-256 of the ASCII verifier. Reusing a redeemed
code invalidates its grant. After 15 minutes, another read requires fresh consent.

### Music snapshot

```json
{
  "account": "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
  "music": {
    "version": 1,
    "orbit": [{"track": ["1122775993", "The Scientist"], "plays": 24, "searches": 3, "liked": true}],
    "saved": [["1440838039", "Let It Happen"]],
    "albums": [["1122775993", ""]],
    "playlists": [{"title": "Road trip", "tracks": [["1122775993", "The Scientist"]]}]
  }
}
```

Tracks use `[albumId, title]` or `[albumId, title, artist, album, year, artworkPath, storeId, genres]`.
Album bookmarks can use an empty title. Limit `music` to 1 MiB, 256 playlists and
5,000 entries including playlist tracks. [Desktop](../src/sync_model.rs) previews the
merge, preserves local additions and takes the larger play and search counts.
Revoking access does not remove music the user has already imported.

## Tests, rollout and rollback

Run from this directory with Rust 1.89 or later and the [desktop build dependencies](../README.md).
The round trip uses a fixture session, in-memory HTTP handlers and a real loopback
socket. It needs neither a Google account nor a live Sonexo service.

```sh
cargo test --locked
cargo test --locked --manifest-path ../Cargo.toml --bin sonexo-native web_link::roundtrip::
```

1. Share one `Broker` per process and serialize calls. The reference stores at most
   4,096 pending sign-ins, consent forms, codes and grants combined. Restarting clears them.
   Before scaling to multiple workers or serverless instances, implement shared
   storage with expiry, hashed lookup keys, atomic single-use transitions and
   replay revocation. Independent brokers cannot complete each other's flows.
2. Test the host adapter with dedicated accounts, including denial, session changes,
   logout, Google unlinking, expired grants and repeat imports. Verify redaction at
   the proxy and application. Expose `/config` last, after all other routes work.
3. To roll back, return 404 or 410 from `/config`, block authorization, exchange and
   reads, and clear all desktop forms, codes and tokens across workers. Keep web
   sessions, web libraries and existing local imports intact.
