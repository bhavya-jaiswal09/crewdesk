# CrewDesk V1 deployment checklist

Use [the backend environment template](../backend/.env.example) for local setup. The frontend build requires no environment variables. For Vite development or preview, optionally set `CREWDESK_API_TARGET` to change the proxy target from `http://localhost:8080`. The browser still uses same-origin URLs. Keep database URIs and JWT secrets in the backend environment.

- Run one backend process. Chat permission locks and rate limits are in memory. Route account, organization, team and membership changes through that process.
- Use a transaction-capable MongoDB replica set. Set `DB_URL` to the intended database and give the backend account permission to create required indexes.
- Set `NODE_ENV=production`, `PORT`, a high-entropy `JWT_SECRET` and `FRONTEND_ORIGIN` to the exact HTTPS frontend origin. Configure `TRUST_PROXY` only with trusted proxy addresses or subnets. Keep the backend listener private when this is enabled. At the trusted edge, discard client-supplied forwarding headers and set them from the connection. Verify that Express uses the real client IP for rate limiting. [Express trust proxy guide](https://expressjs.com/en/guide/behind-proxies/)
- Serve the browser app and its API under the same HTTPS origin. Route `/api` to Express and `/socket.io/` to Socket.IO with WebSocket upgrade support. Forward Origin and cookies. Reserve the SPA fallback for frontend routes.
- Verify the authentication cookie carries Secure, HttpOnly and SameSite=Strict over HTTPS. Keep secrets outside Git and browser build variables.
- Verify the revoked-session unique sessionId and expiresAt TTL indexes. Verify the partial unique direct-pair and team conversation indexes, the message idempotency and history indexes, and the unique organization/conversation/user read-state index. TTL expiration runs asynchronously.
- Take a tested database backup before rollout. If deployment fails, keep chat unavailable while restoring a compatible application version. Restore data from backup only after reviewing new writes and recovery requirements.
- Run the automated checks and complete the applicable browser and production-like smoke tests before release.

## Render Free Web Service

- Use a single Node web service in Singapore, with branch `main` and the repository root as the root directory. Select Node 22 LTS using Render's `NODE_VERSION` setting.
- Build command

  ```sh
  npm ci --prefix backend && npm ci --include=dev --prefix frontend && npm run build --prefix frontend
  ```

- Start command

  ```sh
  npm run prod --prefix backend
  ```

- Set `NODE_ENV=production`, `FRONTEND_ORIGIN` to the exact public HTTPS origin, and `DB_URL` and `JWT_SECRET` as server-side secrets. Use Render's assigned `PORT`. Express serves `frontend/dist`, `/api` and `/socket.io/` from the same listener. Leave the Health Check Path blank to use Render's default TCP probe. [Render web services](https://render.com/docs/web-services) · [Render health checks](https://render.com/docs/health-checks)
- If Atlas restricts incoming IPs, add the service's Render outbound IP ranges to the Atlas access list. Verify database connectivity, index permissions, session cookies, WebSocket upgrades, and client IP handling through the live proxy before public access. [Render outbound IPs](https://render.com/docs/outbound-ip-addresses)
- **Public chat remains blocked by overlapping deployments.** Render can start the replacement before terminating the old instance, even when the service is configured for a single instance. Established sockets can still reach the old process while new requests go to the replacement. Chat locks and Socket.IO rooms are process-local. Turn off On Commit auto-deploy. Manual deploys still overlap. Before opening public chat, verify a stop-before-start release procedure or another way to prevent chat sends and permission changes across the overlap. [Render deploy lifecycle](https://render.com/docs/deploys#zero-downtime-deploys) · [Render WebSocket shutdown](https://render.com/docs/websocket#handling-instance-shutdown)

## Legacy employee membership boundaries

1. Take a backup. Pause chat writes and team membership changes, including external writers. Stopping the application during rollout is the simplest way to enforce the pause.
2. Supply the database URI via `CHAT_ROLLOUT_DB_URL` and verify the database and replica-set names independently. Run from `backend` with `node scripts/establishChatBoundaries.js <database> <replica-set>`. Dry run is the default.
3. Review eligible and skipped counts. Employees with missing or invalid team relationships stay without a boundary and cannot access team history. Resolve those records through the normal management workflow.
4. While writes are paused, repeat with `--apply --confirm-paused`. The script preserves valid dates and chooses the later of rollout time and the latest persisted message in the current team. History after this boundary is eligible for display.
5. Repeat the dry run to confirm the expected remaining counts. Resume the application only after checking access with a test account.

## Isolated regression test

Install or extract a supported MongoDB server binary, such as mongod from the MongoDB 8.0 Windows ZIP. In PowerShell from `backend`:

```powershell
$env:CREWDESK_TEST_MONGOD = 'C:\path\to\mongod.exe'
npm test
```

The test starts its own loopback-only replica set and verifies its process and database identities before seeding. It stops its own processes and cleans up its temporary directory. It skips when the executable variable is unset. Keep the configured application database out of this workflow. [MongoDB Windows ZIP instructions](https://www.mongodb.com/docs/v8.0/tutorial/install-mongodb-on-windows-zip/)

To include the optional browser smoke test, build the frontend first with `npm.cmd run build` from `frontend`. Then run the backend tests with these additional PowerShell variables:

```powershell
$env:CREWDESK_TEST_BROWSER = 'C:\Program Files\Google\Chrome\Application\chrome.exe'
$env:CREWDESK_TEST_SCREENSHOTS = Join-Path $env:TEMP ('crewdesk-screenshots-' + [guid]::NewGuid())
npm.cmd test
```

The browser test uses the production Express routes, the isolated replica set and fixture accounts. It covers direct dashboard URLs, refresh, three viewport widths, dashboard mutations, chat recovery and cross-tab state. Set `CREWDESK_TEST_OPENSSL` to an absolute OpenSSL executable path to use Vite preview as a temporary HTTPS and WebSocket proxy to Express. Chrome trusts only the temporary certificate public key for this run. The deployment proxy, certificate, client-IP forwarding and target MongoDB still require verification on the selected host.

Leave `CREWDESK_TEST_SKIP_MUTATIONS` and `CREWDESK_TEST_SKIP_RECOVERY` unset for release checks. In the current test harness, the first flag bypasses dashboard mutations and the browser recovery and multi-tab scenarios. The second flag bypasses the final multi-tab logout assertions. The flags are intended for focused test runs.
