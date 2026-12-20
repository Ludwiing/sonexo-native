# Remember a Sonexo desktop session

**Status** — Native 0.5.16 implements a proposed, optional extension of desktop v1. The website must deploy it separately. Users who approved a temporary session must approve again to remember this device. All music access remains read-only.

## Requests and replies

Use only `https://www.sonexo.app/api/desktop`. Keep the v1 OAuth authorization code flow with PKCE S256, state, ten-character case-sensitive pairing code, site sign-in, consent form CSRF protection and the exact loopback callback `http://127.0.0.1:<port>/sonexo`. Return JSON successes with HTTP 200 and `Cache-Control: private, no-store`. Never redirect API requests to a sign-in page.

1. **GET /config** — Advertise the boolean below only after renewal and device revocation work. Absent or false means temporary access. A client seeing any other protocol, client, scope or PKCE value will stop.

   ```json
   {"version":1,"client_id":"sonexo-native","scope":"orbit.read","pkce":"S256","refresh_token_rotation":true}
   ```

2. **GET /authorize** — Only when the capability is present and the user selects *Stay signed in on this device*, accept the seven v1 parameters plus `access_type=offline`. Keep strict validation of duplicate and unknown fields. Describe the longer permission in the page and record the user's explicit decision in the authorization record. Bind this decision to the code, account, device grant and client. Keep the existing form POST and redirect. Existing v1 clients continue to send the original seven fields.

3. **POST /token** — The first form remains `grant_type=authorization_code`, `client_id`, `redirect_uri`, `code`, `code_verifier`. For a remembered device, respond with exactly the following shape. Replace placeholders with distinct opaque values, each from 32 random bytes in unpadded base64url (43 characters). Renewable access lasts 120 to 900 seconds. The refresh lifetime and inactivity limit belong to the issuer. The server can expire or revoke a grant at any time.

   ```json
   {"token_type":"Bearer","scope":"orbit.read","expires_in":900,"access_token":"<new-access>","refresh_token":"<new-refresh>"}
   ```

   For temporary access, omit `refresh_token` completely and keep the v1 lifetime of up to 900 seconds. Never upgrade an existing temporary grant silently. If the user requested persistence but the server issued only an access token, the app displays the temporary countdown.

4. **POST /token** — For renewals, accept exactly these three fields in an `application/x-www-form-urlencoded` body.

   ```text
   grant_type=refresh_token&client_id=sonexo-native&refresh_token=<latest-refresh>
   ```

   Atomically consume the old value and issue a new pair with the same JSON shape, scope and account. Store only server-side digests of the credentials. Bind successive values to one device family. Reject reuse and revoke the affected family. Keep browser cookies out of the desktop protocol. The device grant must remain usable after an ordinary browser tab closes. Define a maximum lifetime, an inactivity limit and a way for the user to revoke the device from the site. Unlinking the identity or deleting the account must invalidate the grant.

5. **GET /orbit** — Keep the v1 access bearer and exact `{account, music}` response. Keep the account pseudonym stable across rotations. A refresh credential must never grant direct orbit access.
6. **POST /revoke** — Accept the current refresh credential as a Bearer header, with an empty body. Revoke the whole device family including active access. Return HTTP 204 even for a repeat. Preserve temporary v1 revocation with the access token.

Use HTTP 401 for an expired, invalid or revoked renewal grant. A 401 on an orbit read can trigger one refresh. A second failed read backs off. Return 429 with Retry-After for throttling and 5xx for temporary server failures. Avoid access logs containing codes, authorization headers or form bodies. A lost rotation response may require a new approval.

## Native behavior

- The system credential store holds only the latest renewal secret and its account binding, under a separate name from GitHub. The short access bearer stays in memory. The profile stores a random slot, account digest and a music comparison baseline. None of this link metadata enters the GitHub export.
- With permission, the same device checks on startup and every minute while online. The app skips overlapping reads, retries network failures with backoff and pauses for a locked credential store. It never reopens a browser on a timer. A different account cannot overwrite a linked profile. A copied profile cannot supply another computer's secret.
- Disconnect immediately stops reads, retains music and records a pending deletion before keychain work. A restart can finish that deletion. Offline sign-out deletes the local secret and warns that remote revocation could not be verified. Use the website's device list to revoke outstanding access.
- The independent GitHub connection can back up native galaxies, playlists and imported music. A new GitHub account linked after web import starts with automatic backup off. The user must choose a private repository and confirm sync. GitHub credentials and the user’s Google identity are separate from this API.

## Acceptance before rollout

Run `cargo test --locked` in `desktop/`. The loopback tests cover browser approval, temporary fallback, rotation and replay handling. The session tests use a simulated issuer and credential store for restart, delayed responses, account isolation and disconnect. For real deployment, test with a dedicated account on the target system. Verify a new approval, a restart, a read after minute 15, web-side revocation and independent GitHub backup. Confirm that older clients still receive the four-field temporary response.

See [RFC 9700, section 4.14](https://www.rfc-editor.org/rfc/rfc9700.html#section-4.14) and [RFC 8252, section 7.3](https://www.rfc-editor.org/rfc/rfc8252.html#section-7.3).
