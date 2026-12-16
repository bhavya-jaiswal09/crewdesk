# Crewdesk frontend implementation guide and backend review

## Verdict

Good foundation for an MVP. The role-specific routers, reusable authorization middleware, bcrypt password hashing, HTTP-only cookie, and organization filters on many admin queries are good design choices. The team name index also correctly scopes uniqueness to an organization. Fix task assignment, response data exposure, account deactivation, and tenant validation before shipping with real accounts.

This guide reflects the current source. The existing [project context](backend/docs.md) describes the wider product plan. The frontend is currently empty. I checked JavaScript syntax and verified locally that a Task constructed with `assignedTo` drops that field. I did not run a live database or browser integration test.

## Build the frontend in this order

### 1. Start the backend and scaffold React

From `backend/`, use `npm ci` and `npm run dev`. The backend reads `DB_URL` and `JWT_SECRET` from its environment and listens on `PORT` or 8080 after MongoDB connects. Keep those secrets server-side. Use a development database. A first owner must already exist or be provisioned out of band. There is no signup endpoint and the existing helper is not invoked at startup.

From the empty `frontend/`, run `npm create vite@latest . -- --template react`, then `npm install` and `npm install react-router-dom`. Start it with `npm run dev`. React, Vite and React Router follow the project notes. Start with React Context for session state. Add Tailwind if you want to follow the styling choice in the notes.

In the generated Vite config, add a local proxy beside the existing plugins. Use relative `/api/...` URLs throughout the frontend.

~~~js
server: {
  proxy: {
    '/api': 'http://localhost:8080',
  },
},
~~~

Change the port if needed. The proxy gives the browser a same-origin API during development and works with the current cookie without a backend edit. For production, serving the UI and proxying the API under one HTTPS origin keeps the same URL scheme. For a separate browser origin, backend CORS and cookie policy need review. [Express CORS middleware](https://expressjs.com/en/resources/middleware/cors/)

### 2. Build session handling and role routing

Put the shared HTTP helper in `src/api/client.js`, session state in `src/auth/`, and pages in `src/features/{owner,admin,employee}/`.

~~~js
export async function request(path, { method = 'GET', body } = {}) {
  const response = await fetch('/api' + path, {
    method,
    credentials: 'include',
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const payload = await response.json().catch(() => null)
  if (!response.ok) {
    const error = new Error(payload?.message ?? 'Request failed')
    error.status = response.status
    throw error
  }
  return payload
}
~~~

1. Build `/login` with email and password. POST login, then fetch `/me` using the same client. The browser manages the token cookie. Keep the returned profile in memory.
2. On refresh, restore the profile with `/me` before rendering protected routes. Show a loading state first, a login screen for session errors, and a retry state for network errors. Login success alone does not indicate which dashboard to open.
3. Route `owner` to `/owner/organizations`, `admin` to `/admin/teams`, and `employee` to `/employee/tasks`. Use route guards for navigation and rely on the server for authorization. Show an inactive-account state when `me.data.isActive` is false. If a protected route reports an inactive organization, explain why the dashboard is unavailable and allow logout.
4. POST logout, clear session and role-specific data after success, then navigate to login. Current session errors can be 400 or 404. Handle those in the session request specifically. Other 400s can represent form validation.

### 3. Build the owner workspace

1. Build an organization list at `/owner/organizations`. Use explicit query values such as `skip=0&limit=20`; sending both avoids relying on missing pagination defaults. The `skip` parameter is a zero-based page index. The response has no total or stable sort, so use simple Previous/Next or defer numbered pagination.
2. Add create, detail and edit views. Use `_id` in links. Display an Active/Inactive badge and label the delete action **Deactivate**. For reactivation, PATCH with the existing name and `isActive: true`.
3. On the organization detail, list admins and provide a create-admin form. Use the returned admin ID for detail or activation. Refresh the list after each mutation. For real accounts, wait for the password response fixes in the review.

### 4. Build the admin workspace

1. At `/admin/teams`, show all teams with status badges. Provide create, detail and deactivate actions. Team PATCH currently sets the team active every time. Avoid silently reactivating a team through a rename form.
2. At `/admin/teams/:teamId`, list employees and add create, move and deactivate actions. The API has no standalone employee detail route. Populate the team dropdown from active teams and send the selected `_id`. Treat an update with `data: null` as a missing record. Refresh the team view after a move or status change. Use test data until backend protection is fixed.
3. At `/admin/tasks`, start with a list, task detail, and an assignment form. Load teams first and employees for the selected team second. Editing currently requires every listed task field. Use a status dropdown and a priority dropdown. Add a Kanban view after the task round trip works. Defer any write whose assignee must persist until the schema is fixed.

### 5. Build the employee workspace

Build `/employee/tasks` and `/employee/tasks/:taskId` against the documented contract. Use mock data for this screen until both assignment and the employee list query are fixed. Show title, description, status and priority. Send only `{ "status": "in-progress" }` or another valid status on update. Verify that the updated task returns after a refresh and remains visible to the assigning admin. Chat, deadlines, and employee team info have no usable API flow in this version.

### 6. Verify the flows before polishing

- Exercise login, browser refresh and logout using one account per role. Check that role-specific navigation, expired sessions and inactive states behave correctly.
- In a development database, create an organization, create its admin, add a team, and create an employee. Verify the list and detail after refresh.
- After the task fixes, create a task as admin, verify it appears for the intended employee, change its status as the employee, and confirm it as admin.
- Add automated coverage for tenant isolation, role restrictions, password-free responses, deactivation during an existing session, and missing records. The current npm test script is a placeholder.
- Give each screen a loading, empty, error and success state. Disable submit while saving and refetch affected data after successful mutations.

## Current API contract

All paths below are prefixed with `/api`. Requests with bodies use JSON. Common responses are `{ data }`, `{ message, data }` or `{ message }`. The central error handler sends `{ message }`. MongoDB IDs are in `_id`. Treat response messages as display text at most. In particular, use fixed frontend text for admin password validation until the server stops echoing input.

### Auth

| Method and path | Body | Result |
| --- | --- | --- |
| `POST /auth/login` | `email, password` | 200, sets one-day HTTP-only `token` cookie |
| `GET /auth/me` | None | 200, `data: { name, email, role, isActive }` |
| `POST /auth/logout` | None | 200, clears the cookie |

### Owner

| Method and path | Body or query | Result |
| --- | --- | --- |
| `GET /owner` | Query `skip=0&limit=20` | Organization array |
| `POST /owner` | `name`, optional `isActive` | 201, created organization |
| `GET /owner/:id` | Organization ID | Organization |
| `PATCH /owner/:id` | `name`, optional `isActive` | Updated organization |
| `DELETE /owner/:id` | Organization ID | Deactivates organization, returns it |
| `GET /owner/organization/:id/admin` | Organization ID | Admin array |
| `POST /owner/organization/:id/admin` | `name, email, password` | 201, created admin |
| `GET /owner/admin/:id` | Admin ID | Admin detail |
| `PATCH /owner/admin/:id` | Admin ID, no body | Activates admin |
| `DELETE /owner/admin/:id` | Admin ID, no body | Deactivates admin |

### Admin

| Method and path | Body | Result |
| --- | --- | --- |
| `GET /admin/teams` | None | Team array including inactive teams |
| `POST /admin/teams` | `name` | 200, created team |
| `GET /admin/teams/:id` | None | Team detail |
| `PATCH /admin/teams/:id` | `name` | Renames and activates team |
| `DELETE /admin/teams/:id` | None | Marks team inactive |
| `GET /admin/teams/:teamId/employees` | None | User array by team |
| `POST /admin/teams/:teamId/employees` | `name, email, password` | 201, created employee |
| `PATCH /admin/employees/:employeeId` | `teamId` and/or `isActive` | Updated user or `data: null` |
| `DELETE /admin/employees/:employeeId` | None | Marks employee inactive |
| `GET /admin/tasks` | None | Organization task array |
| `POST /admin/task/employee/:employeeId` | `title, description, status, priority` | 201, created task with current assignee bug |
| `GET /admin/task/:taskId` | None | Task or `data: null` |
| `PATCH /admin/tasks/:taskId` | `title, description, status, priority, teamId, assignedTo` | Updated task or `data: null` |
| `DELETE /admin/tasks/:taskId` | None | Permanent delete, returns 200 even if missing |

### Employee

| Method and path | Body | Result |
| --- | --- | --- |
| `GET /employee/tasks` | None | Intended assigned-task array, current list is unreliable |
| `GET /employee/tasks/:taskId` | None | Assigned task or 404 |
| `PATCH /employee/tasks/:taskId` | `status` | Updated assigned task or 404 |

Organization names must be nonblank and up to 100 characters. Team names must be nonblank and up to 50. Person names must be 2–20 characters after trimming. Account creation validates email and strong passwords. Task title and description are required with limits of 100 and 300 characters. Send exact enum values for status (`todo`, `in-progress`, `completed`) and priority (`low`, `medium`, `high`). The task schema has a `dueDate` field, but current task create/update handlers ignore it.

## Backend review and fix order

| Priority | Finding | Recommended fix |
| --- | --- | --- |
| Before real data | [User schema](backend/src/Models/User.schema.js#L14) and the owner/admin controllers return raw User documents on account creation and several read/update routes, exposing bcrypt hashes. [Admin creation](backend/src/Controllers/owner.controller.js#L119) also echoes the submitted password on validation failure. | Return an allowlisted public user shape from all user endpoints, including create and mutation responses. Exclude password from normal queries and explicitly select it only for credential verification. Use generic validation messages with no raw password. |
| Before real data | [Authenticated middleware](backend/src/Middlewares/isLoggedIn.js) never checks the user's `isActive` flag. Deactivated users can continue using routes if other checks pass. [Organization middleware](backend/src/Middlewares/isOrgActive.js) assumes the populated organization exists. | Enforce account status on each authenticated request and deny missing/inactive organizations for non-owners. Decide how admins created while an organization is inactive should be activated after the organization reopens. |
| Before real data | [Employee update](backend/src/Controllers/admin.controller.js#L212) accepts unchecked team references. Employee update/delete and task create do not consistently constrain the target to role `employee`. [Task update](backend/src/Controllers/admin.controller.js#L345) checks ID format without confirming team or assignee membership. [Owner admin handlers](backend/src/Controllers/owner.controller.js#L177) look up users by ID without requiring role `admin`. | Scope target lookups by resource type and tenant. Require the destination team to belong to the organization and the assignee to be an eligible employee on that team. Derive the task's team from the checked assignee where possible. Confirm whether admins should manage every team in the org or only their own. |
| Before employee task integration | [Task schema](backend/src/Models/Task.schema.js#L37) lacks `assignedTo` and points `teamId` at the User model. [Employee list](backend/src/Controllers/employee.controller.js#L6) reads `req.user_id` even though middleware sets `req.user`. | Add a User reference for `assignedTo`, correct the team reference, and query with verified `req.user._id` plus organization scope. Audit old tasks and reassign from trustworthy records or ask admins to reassign them. Review missing assignees before enforcing a required field on legacy data. |
| Before a separate-origin UI | [CORS setup](backend/src/app.js#L14) uses `credential` instead of `credentials` and supplies no explicit allowed origin. | Use the same-origin proxy or configure an explicit trusted origin and `credentials: true`. For HTTPS deployment, enable Secure cookies and review SameSite and CSRF protections for the chosen deployment. [Express CORS middleware](https://expressjs.com/en/resources/middleware/cors/) |
| Next | Validation and errors vary. Several handlers call `.trim()` on unchecked values. [Organization update](backend/src/Controllers/owner.controller.js#L85) has a broken controller length comparison, although its schema still validates length. The [error handler](backend/src/app.js#L40) exposes raw errors and defaults unexpected failures to 400. Login distinguishes missing user from bad password. | Validate body, path and query types at the route boundary. Use consistent 401/403/404/409 responses, generic 500 messages and server-side logging. Return the same invalid-credentials response for incorrect logins and add login throttling. [OWASP Authentication Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html) |
| Next | Update and delete behavior is inconsistent. Team PATCH always reactivates. Admin task detail and some updates return 200 plus null. Missing task delete returns 200. Team deactivation does not prevent new employee creation under it. | Define activation and deletion rules per resource and across dependent records. Return 404 for missing detail/update targets. Decide whether repeat deletes return success or 404 and document the contract. Normalize singular/plural task paths when coordinating the API change. |
| Next | Organization pagination has no defaults, bounds or explicit sort. Other list queries are unbounded. Startup only logs MongoDB failures. | Validate bounded pagination, use a stable sort, and add tenant/assignee indexes based on the list queries. Validate configuration on startup and exit with a failure status if the server cannot start. Replace the commented bootstrap example with a documented owner setup outside the request path. |

The missing assignee follows Mongoose's default schema behavior. Unknown fields are omitted from persisted documents. [Mongoose schema guide](https://mongoosejs.com/docs/guide.html#strict)

