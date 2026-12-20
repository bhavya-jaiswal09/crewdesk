# CrewDesk project context

## Project overview

CrewDesk is a multi-tenant team and task management application. One CrewDesk installation serves multiple organizations. Each organization is a tenant, so its teams, employees, and tasks must stay within its access boundary. A platform owner manages organizations, organization admins manage staff and work, and employees see and update their assigned tasks.

The Express and MongoDB backend is in place, including organization management, account provisioning, team management, task routes, and basic owner analytics. The employee task workflow still has an assignment persistence gap. The `frontend/` directory is empty. The planned client is React, with separate dashboards for owners, admins, and employees.

## How the product works

1. A platform owner is provisioned outside the HTTP API and signs in.
2. The owner creates an organization and provisions one or more admins for it. The owner can manage organization and admin activation and view platform analytics.
3. An admin signs in, creates a team in their organization, and provisions employee accounts under that team. Admins can list teams and employees, move employees, and change activation status.
4. An admin creates a task for an employee. The intended flow is for that employee to see it in their task list and update its status, with the progress visible to the admin. Assignment currently needs the fixes below before that round trip can work reliably.

| Role | Intended access |
| --- | --- |
| `owner` | Global platform access for organization management, admin provisioning, and analytics. |
| `admin` | Access within one organization for teams, employees, and task management. |
| `employee` | Access to their own assigned tasks, with status as the only editable task field. Team information and chat are planned. |

Teams store the creating admin in `adminId`. Current admin queries generally use the organization as their scope. The original product notes proposed limiting admins to teams they manage. That policy still needs a decision before the UI assumes either visibility model.

## Architecture and data

The backend uses Node.js with CommonJS, Express 5, MongoDB through Mongoose, bcrypt for password hashing, and JWT for sessions. `backend/src/app.js` configures middleware, mounts routers, connects to MongoDB, and starts the HTTP server. Under `backend/src/`, `Routes/` defines endpoints and access checks, `Controllers/` handles requests and database operations, `Models/` defines schemas, `Middlewares/` loads the user and checks access, and `Utils/` contains the application error class and account provisioning helper.

| Model | Current data and relationships |
| --- | --- |
| `User` | Name, globally unique email, password hash, role, optional organization and team IDs, and active state. All three roles use this collection. Provisioning associates admins with an organization and employees with both an organization and a team. |
| `Organization` | Globally unique name, creating owner in `createdBy`, and active state. |
| `Team` | Name, `organizationId`, `adminId`, and active state. The combination of organization and name is unique. |
| `Task` | Title, description, status, priority, `organizationId`, `teamId`, `createdBy`, and optional `dueDate`. The schema currently omits the intended employee assignee field. |

All four models have timestamps. Task statuses are `todo`, `in-progress`, and `completed`. Priorities are `low`, `medium`, and `high`. The task API currently ignores `dueDate`. Organization, admin, team, and employee delete operations deactivate records. Task deletion removes the record. Team PATCH also reactivates the team.

## Current API

All paths below are relative to `/api`. Send JSON for request bodies. Responses generally have `data`, `message`, or both. Record IDs use `_id`. Some detail and update handlers return `200` with `data: null` for a missing record.

| Access | Method and path | Purpose |
| --- | --- | --- |
| Auth | `POST /auth/login`, `POST /auth/logout`, `GET /auth/me` | Start, clear, and read the session. |
| Owner | `GET /owner`, `POST /owner` | List and create organizations. For listing, send `skip=0&limit=20` or another explicit page and size. `skip` is a zero-based page index. |
| Owner | `GET /owner/:id`, `PATCH /owner/:id`, `DELETE /owner/:id` | View, update, or deactivate an organization. |
| Owner | `GET /owner/organization/:id/admin`, `POST /owner/organization/:id/admin` | List or provision admins for the organization. |
| Owner | `GET /owner/admin/:id`, `PATCH /owner/admin/:id`, `DELETE /owner/admin/:id` | View, activate, or deactivate an admin. |
| Owner | `GET /analytics` | Count total organizations, active organizations, and admins across the platform. The admin count includes inactive admins. With no organizations, the response omits the organization counts. |
| Owner | `GET /analytics/get-all-orgs-data` | Return up to four newest organizations, with `_id`, `name`, `isActive`, `adminCount`, and `createdAt`. |
| Admin | `GET /admin/teams`, `POST /admin/teams` | List and create teams. |
| Admin | `GET /admin/teams/:id`, `PATCH /admin/teams/:id`, `DELETE /admin/teams/:id` | View, rename and reactivate, or deactivate a team. |
| Admin | `GET /admin/teams/:teamId/employees`, `POST /admin/teams/:teamId/employees` | List or provision employees for a team. |
| Admin | `PATCH /admin/employees/:employeeId`, `DELETE /admin/employees/:employeeId` | Change team or active state, or deactivate an employee. |
| Admin | `GET /admin/tasks`, `POST /admin/task/employee/:employeeId` | List organization tasks or create a task intended for an employee. |
| Admin | `GET /admin/task/:taskId`, `PATCH /admin/tasks/:taskId`, `DELETE /admin/tasks/:taskId` | View, update, or permanently delete a task. |
| Employee | `GET /employee/tasks`, `GET /employee/tasks/:taskId`, `PATCH /employee/tasks/:taskId` | Intended assigned-task list, detail, and status update. |

The login endpoint sets a one-day HTTP-only `token` cookie with `SameSite=Strict`. After login or refresh, call `GET /api/auth/me` for `name`, `email`, `role`, and `isActive`. The backend loads the current user from the database and checks the role on protected routes. Admin and employee routes also check organization activation. The frontend should use the role for navigation and the backend must enforce access to individual records.

## Gaps that affect the next build

| Area | Current gap |
| --- | --- |
| Employee task workflow | Task create and update pass `assignedTo`, but the schema drops it. The `teamId` reference points to `User` instead of `Team`, and the employee list reads `req.user_id` while middleware sets `req.user`. Employee task reads and updates need both assignee and tenant scope. |
| Account responses | Several admin and employee account routes return raw User documents containing password hashes. Admin creation can echo a rejected password in a validation message. Fix these responses before using real accounts. |
| Activation | Users marked inactive can still authenticate and use protected routes when the other checks pass. The organization guard assumes the organization exists. |
| Tenant and resource validation | Admin queries often scope the target record to the current organization, but some writes accept team and assignee IDs without confirming membership. Some user mutation handlers also need to check the target role. |
| Browser integration | The CORS setup uses `credential` instead of `credentials`, and the cookie's `Secure` setting is commented out. The frontend guide describes a local same-origin proxy for development. |
| Product work | React dashboards, the Kanban board, due-date handling, employee team information, and real-time team chat are still open. The current analytics endpoints are owner-only. |

## Local handoff

1. From `backend/`, install dependencies with `npm ci` and run `npm run dev`. Use `npm run prod` to start Node without the development watcher.
2. Provide `DB_URL` and `JWT_SECRET` in the server environment. `PORT` is optional and defaults to `8080`. The server begins listening after MongoDB connects.
3. Use an existing development owner account or provision one through a controlled setup. `src/Utils/AddOwner.js` exports an `addUser` helper, and startup does not invoke it. There is no public signup endpoint.
4. For the first integration pass, verify owner login, organization and admin provisioning, team and employee provisioning, then task assignment and status updates after the task fixes. Include a second organization to verify the tenant boundary.

This report reflects the repository as reviewed on December 18, 2026. JavaScript syntax was checked for this report. Live MongoDB and browser flows were not exercised. The npm test script is a placeholder.

See the [frontend implementation guide](CREWDESK_FRONTEND_GUIDE.md) for request bodies and UI integration steps, and the [original product notes](backend/docs.md) for the broader product plan. The original notes use WorkSphere as a placeholder name and include proposed route names. Use the current API table above for integration.
