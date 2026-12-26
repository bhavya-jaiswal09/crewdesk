
const assert = require("node:assert/strict")
const { test } = require("node:test")
const bcrypt = require("bcrypt")
const { randomUUID } = require("node:crypto")
const { RevokedSession } = require("../src/Models/RevokedSession.schema")
const mongoose = require("mongoose")
const { User } = require("../src/Models/User.schema")
const { Task } = require("../src/Models/Task.schema")
const { Conversation } = require("../src/Models/Conversation.schema")
const { Team } = require("../src/Models/Team.schema")
const { isLoggedIn } = require("../src/Middlewares/isLoggedIn")
const { assertOrganizationActive } = require("../src/Middlewares/isOrgActive")
const { authorize } = require("../src/Middlewares/authorize")
const { AuthRouter } = require("../src/Routes/auth.routes")
const { AdminRouter } = require("../src/Routes/admin.routes")
const { OwnerRouter } = require("../src/Routes/owner.routes")
const { Organization } = require("../src/Models/Organization.schema")
const admin = require("../src/Controllers/admin.controller")
const owner = require("../src/Controllers/owner.controller")
const employee = require("../src/Controllers/employee.controller")
const jwt = require("jsonwebtoken")

const id = () => new mongoose.Types.ObjectId()
const orgA = { _id: id(), isActive: true }
const orgB = { _id: id(), isActive: true }
const activeTeam = { _id: id(), organizationId: orgA._id, isActive: true }
const otherTeam = { _id: id(), organizationId: orgB._id, isActive: true }
const secondTeam = { _id: id(), organizationId: orgA._id, isActive: true }
const employeeA = { _id: id(), organizationId: orgA, teamId: activeTeam._id, role: "employee", isActive: true }
const employeeB = { _id: id(), organizationId: orgB, teamId: otherTeam._id, role: "employee", isActive: true }
const adminA = { _id: id(), organizationId: orgA, role: "admin", isActive: true }
const platformOwner = { _id: id(), role: "owner", isActive: true }
const fixturePassword = "FixtureOnly!123"
const testSecret = "fixture-only-signing-key"

function response() {
    return {
        status(code) { this.statusCode = code; return this },
        json(body) { this.body = body; return this },
        cookie(name, token) { this.cookieName = name; this.token = token; return this },
        clearCookie(name) { this.clearedCookieName = name; return this }
    }
}

function matches(record, scope) {
    return Object.entries(scope).every(([key, value]) => {
        const actual = key === "organizationId" ? record[key]?._id ?? record[key] : record[key]
        return String(actual) === String(value)
    })
}

function status(code) {
    return { status: code }
}

function fixtureKey(t) {
    const original = process.env.JWT_SECRET
    process.env.JWT_SECRET = testSecret
    t.after(() => {
        if (original === undefined) delete process.env.JWT_SECRET
        else process.env.JWT_SECRET = original
    })
}

test("authentication blocks inactive users and missing or inactive organizations", async (t) => {
    fixtureKey(t)
    const login = AuthRouter.stack.find((layer) => layer.route?.path === "/login").route.stack[0].handle
    const profileHandler = AuthRouter.stack.find((layer) => layer.route?.path === "/me").route.stack
    const hash = await bcrypt.hash(fixturePassword, 4)
    t.mock.method(RevokedSession, "exists", async () => null)
    let user = platformOwner
    t.mock.method(User, "findOne", () => ({
        select(selection) {
            assert.equal(selection, "+password")
            return { ...user, password: hash, populate: async () => undefined }
        }
    }))
    t.mock.method(User, "findById", async () => ({ ...user, populate: async () => undefined }))
    const credentials = { email: "fixture@example.test", password: fixturePassword }
    const next = () => {}

    const activeResponse = response()
    await login({ body: credentials }, activeResponse)
    assert.equal(activeResponse.statusCode, 200)
    assert.equal(activeResponse.cookieName, "token")
    assert.equal(jwt.verify(activeResponse.token, testSecret)._id, String(platformOwner._id))
    const secondLogin = response()
    await login({ body: credentials }, secondLogin)
    assert.notEqual(jwt.decode(activeResponse.token).jti, jwt.decode(secondLogin.token).jti)
    const signedSession = profile => jwt.sign({ _id: profile._id }, testSecret, {
        jwtid: randomUUID(), expiresIn: 60
    })
    await assert.rejects(login({ body: { ...credentials, password: "WrongFixture!" } }, response()), status(400))
    await assert.rejects(isLoggedIn({ cookies: {} }, response(), next), status(400))

    for (const profile of [platformOwner, adminA, employeeA]) {
        user = { ...profile, isActive: false }
        await assert.rejects(login({ body: credentials }, response()), status(403))
        const token = signedSession(profile)
        await assert.rejects(isLoggedIn({ cookies: { token } }, response(), next), status(403))
    }

    for (const organizationId of [null, { ...orgA, isActive: false }]) {
        user = { ...employeeA, organizationId }
        await assert.rejects(login({ body: credentials }, response()), status(403))
        const req = { cookies: { token: signedSession(employeeA) } }
        await profileHandler[0].handle(req, response(), next)
        assert.throws(() => profileHandler[1].handle(req, response(), next), status(403))
        assert.throws(() => assertOrganizationActive(user), status(403))
    }
})

test("role gates deny unauthorized roles and allow the expected role", () => {
    const next = () => {}
    assert.throws(() => authorize("owner")({ user: adminA }, response(), next), status(403))
    assert.throws(() => authorize("owner")({ user: employeeA }, response(), next), status(403))
    assert.throws(() => authorize("admin")({ user: employeeA }, response(), next), status(403))
    assert.doesNotThrow(() => authorize("owner")({ user: platformOwner }, response(), next))
})

test("admin task reads resolve assignee names only within the organization", async (t) => {
    const users = [
        { ...employeeA, name: "Transferred", teamId: secondTeam._id, password: "private" },
        { ...employeeA, _id: id(), name: "Inactive", isActive: false },
        { ...employeeB, name: "Other organization" },
        { ...adminA, name: "Administrator" }
    ]
    const taskFor = (assignedTo, organizationId = orgA._id) => ({
        _id: id(), organizationId, teamId: activeTeam._id, status: "completed", assignedTo
    })
    const tasks = [
        ...users.map(user => taskFor(user._id)),
        taskFor(id()),
        taskFor(undefined),
        taskFor(employeeB._id, orgB._id)
    ]
    delete tasks[5].assignedTo
    t.mock.method(Task, "find", scope => ({ lean: async () => tasks.filter(task => matches(task, scope)) }))
    t.mock.method(Task, "findOne", scope => ({ lean: async () => tasks.find(task => matches(task, scope)) ?? null }))
    const findUsers = t.mock.method(User, "find", ({ _id, ...scope }) => {
        assert.deepEqual(scope, { organizationId: orgA._id, role: "employee" })
        return {
            select(fields) {
                assert.equal(fields, "_id name")
                return { lean: async () => users
                    .filter(user => _id.$in.includes(String(user._id)) && matches(user, scope))
                    .map(({ _id, name }) => ({ _id, name })) }
            }
        }
    })
    const expected = tasks.slice(0, -1).map((task, index) => ({
        ...task, assignedEmployeeName: ["Transferred", "Inactive"][index] ?? null
    }))
    const list = response()
    await admin.getAllTasks({ user: adminA }, list)
    assert.deepEqual(list.body.data, expected)
    assert.deepEqual(Object.keys(list.body), ["data"])
    assert.equal(findUsers.mock.callCount(), 1)

    for (const task of [...expected, tasks.at(-1)]) {
        const detail = response()
        await admin.getTaskById({ user: adminA, params: { taskId: String(task._id) } }, detail)
        assert.deepEqual(detail.body.data, task.organizationId === orgA._id ? task : null)
    }

    const first = { ...employeeA, name: "First assignee" }
    const second = { ...employeeA, _id: id(), name: "Second assignee" }
    users.splice(0, 1, first, second)
    t.mock.method(mongoose.connection, "transaction", async callback => callback({}))
    t.mock.method(User, "findOneAndUpdate", async scope => users.find(user => matches(user, scope)))
    t.mock.method(Team, "findOneAndUpdate", async () => activeTeam)
    t.mock.method(Task.prototype, "save", async function() {
        await this.validate()
        tasks.push(this.toObject())
        return this
    })
    const findTask = scope => tasks.find(task => matches(task, scope))
    t.mock.method(Task, "findOne", scope => ({
        session: async () => findTask(scope),
        lean: async () => findTask(scope) ?? null
    }))
    t.mock.method(Task, "findOneAndUpdate", async (scope, fields) => Object.assign(findTask(scope), fields))

    const body = { title: "New task", description: "Fixture work", status: "todo", priority: "medium" }
    const created = response()
    await admin.createTask({ user: adminA, params: { employeeId: String(first._id) }, body }, created)
    const taskId = String(created.body.data._id)
    async function assertListAssignee(assignee) {
        const freshList = response()
        await admin.getAllTasks({ user: adminA }, freshList)
        const task = freshList.body.data.find(task => String(task._id) === taskId)
        assert.equal(String(task.assignedTo), String(assignee._id))
        assert.equal(task.assignedEmployeeName, assignee.name)
    }
    await assertListAssignee(first)
    await assertListAssignee(first) // A fresh request after reload.
    await admin.updateTask({
        user: adminA, params: { taskId },
        body: { ...body, assignedTo: String(second._id), teamId: String(activeTeam._id) }
    }, response())
    await assertListAssignee(second)
})

test("admin task pagination uses the same tenant and filters for rows and totals", async (t) => {
    const task = {
        _id: id(), organizationId: orgA._id, teamId: activeTeam._id,
        assignedTo: employeeA._id, status: "completed", priority: "high", title: "Release [A]"
    }
    const tasks = [
        task,
        { ...task, _id: id(), title: "Zebra", description: "Release [a]" },
        { ...task, _id: id(), organizationId: orgB._id },
        { ...task, _id: id(), status: "todo" },
        { ...task, _id: id(), priority: "low" },
        { ...task, _id: id(), teamId: secondTeam._id },
        { ...task, _id: id(), assignedTo: employeeB._id },
        { ...task, _id: id(), title: "Release a" }
    ]
    const matchingTasks = ({ $or, ...scope }) => tasks.filter(row =>
        matches(row, scope) && (!$or || $or.some(condition =>
            Object.entries(condition).some(([field, pattern]) => pattern.test(row[field] ?? ""))
        ))
    )
    const count = t.mock.method(Task, "countDocuments", async scope => matchingTasks(scope).length)
    const sorts = []
    const find = t.mock.method(Task, "find", scope => {
        let rows = matchingTasks(scope)
        return {
            sort(order) {
                sorts.push(order)
                rows.sort((a, b) => {
                    for (const [key, direction] of Object.entries(order)) {
                        const order = String(a[key]).localeCompare(String(b[key]))
                        if (order) return order * direction
                    }
                    return 0
                })
                return this
            },
            skip(offset) { rows = rows.slice(offset); return this },
            limit(limit) { rows = rows.slice(0, limit); return this },
            async lean() { return rows }
        }
    })
    const findUsers = t.mock.method(User, "find", scope => ({
        select: () => ({ lean: async () => {
            assert.deepEqual(scope, {
                organizationId: orgA._id, role: "employee", _id: { $in: [String(employeeA._id)] }
            })
            return [{ _id: employeeA._id, name: "Transferred", teamId: secondTeam._id }]
        } })
    }))
    const list = async query => {
        const res = response()
        await admin.getAllTasks({ user: adminA, query }, res)
        assert.equal(res.statusCode, 200)
        return res.body
    }
    const filters = {
        status: "completed", priority: "high", teamId: String(activeTeam._id),
        assignedTo: String(employeeA._id), search: "  RELEASE [a]  ", organizationId: String(orgB._id)
    }
    const first = await list({ ...filters, limit: "1", sortBy: "title", sortOrder: "asc" })
    assert.deepEqual(first.data, [{ ...task, assignedEmployeeName: "Transferred" }])
    assert.deepEqual(first.pagination, {
        page: 1, limit: 1, totalItems: 2, totalPages: 2, hasNextPage: true, hasPreviousPage: false
    })
    assert.deepEqual(find.mock.calls[0].arguments, count.mock.calls[0].arguments)
    assert.equal((await list({ ...filters, page: "2", limit: "1", sortBy: "title", sortOrder: "asc" })).data[0].title, "Zebra")
    assert.equal((await list({ ...filters, page: "1", sortBy: "title" })).data[0].title, "Zebra")
    const defaults = await list({ ...filters, page: "1" })
    assert.equal(defaults.pagination.limit, 10)
    assert.deepEqual(defaults.data.map(row => row._id), [tasks[1]._id, task._id])
    assert.deepEqual(sorts.at(-1), { createdAt: -1, _id: -1 })
    assert.deepEqual((await list(filters)).data.map(row => row._id), [task._id, tasks[1]._id])
    assert.equal((await list({ ...filters, limit: "100" })).pagination.limit, 100)
    const lookups = findUsers.mock.callCount()
    assert.deepEqual(await list({ ...filters, page: "3", limit: "1" }), {
        data: [], pagination: {
            page: 3, limit: 1, totalItems: 2, totalPages: 2, hasNextPage: false, hasPreviousPage: true
        }
    })
    assert.deepEqual(await list({ ...filters, page: "1", search: "missing" }), {
        data: [], pagination: {
            page: 1, limit: 10, totalItems: 0, totalPages: 0, hasNextPage: false, hasPreviousPage: false
        }
    })
    assert.equal(findUsers.mock.callCount(), lookups)
})

test("admin task listing rejects malformed supported query parameters before querying", async (t) => {
    const find = t.mock.method(Task, "find")
    const count = t.mock.method(Task, "countDocuments")
    for (const query of [
        { page: "0" }, { page: "-1" }, { page: "1.5" }, { page: "1e2" },
        { page: "9007199254740992" }, { page: "9007199254740991", limit: "100" },
        { limit: "0" }, { limit: "101" }, { limit: "abc" }, { limit: "" },
        { page: ["1", "2"] }, { "limit[]": "10" }, { "search[$regex]": "x" },
        { search: "x".repeat(101) }, { status: { $ne: "completed" } },
        { status: "done" }, { priority: "urgent" }, { teamId: "bad" },
        { assignedTo: "" }, { sortBy: "organizationId" }, { sortOrder: "ascending" }
    ]) {
        await assert.rejects(admin.getAllTasks({ user: adminA, query }, response()), status(400))
    }
    assert.equal(find.mock.callCount(), 0)
    assert.equal(count.mock.callCount(), 0)
})

test("employee task pages search and count only the authenticated employee's organization tasks", async (t) => {
    const historical = {
        _id: id(), organizationId: orgA._id, assignedTo: employeeA._id, teamId: activeTeam._id,
        status: "completed", priority: "high", title: "Release [A]"
    }
    const tasks = [
        historical,
        { ...historical, _id: id(), title: "Checklist", description: "Release [A]" },
        { ...historical, assignedTo: id() },
        { ...historical, organizationId: orgB._id },
        { ...historical, status: "todo" },
        { ...historical, priority: "low" },
        { ...historical, title: "Release A" }
    ]
    const matching = ({ $or, ...scope }) => tasks.filter(task =>
        matches(task, scope) && (!$or || $or.some(condition =>
            Object.entries(condition).some(([field, regex]) => regex.test(task[field] ?? ""))
        ))
    )
    const find = t.mock.method(Task, "find", scope => {
        const options = {}
        return {
            sort(order) { options.sort = order; return this },
            skip(offset) { options.skip = offset; return this },
            limit(limit) { options.limit = limit; return this },
            then(resolve, reject) {
                let rows = matching(scope)
                if (options.sort) {
                    rows.sort((a, b) => {
                        for (const [field, direction] of Object.entries(options.sort)) {
                            const comparison = String(a[field]).localeCompare(String(b[field]))
                            if (comparison) return comparison * direction
                        }
                        return 0
                    })
                }
                if (options.limit) rows = rows.slice(options.skip, options.skip + options.limit)
                return Promise.resolve(rows).then(resolve, reject)
            }
        }
    })
    const count = t.mock.method(Task, "countDocuments", async scope => matching(scope).length)
    const list = async query => {
        const res = response()
        await employee.getAllTasks({ user: { ...employeeA, teamId: secondTeam._id }, query }, res)
        assert.equal(res.statusCode, 200)
        return res.body
    }
    const filters = {
        search: "  RELEASE [a]  ", status: "completed", priority: "high",
        assignedTo: String(employeeB._id), organizationId: String(orgB._id), teamId: String(secondTeam._id)
    }
    assert.deepEqual(await list(filters), { data: tasks.slice(0, 2) })
    assert.equal(count.mock.callCount(), 0)
    const first = await list({ ...filters, limit: "1" })
    assert.deepEqual(first.data, [tasks[1]])
    assert.deepEqual(first.pagination, {
        page: 1, limit: 1, totalItems: 2, totalPages: 2, hasNextPage: true, hasPreviousPage: false
    })
    assert.deepEqual(find.mock.calls[1].arguments, count.mock.calls[0].arguments)
    const ascending = await list({ ...filters, page: "1", sortBy: "title", sortOrder: "asc" })
    assert.equal(ascending.pagination.limit, 10)
    assert.deepEqual(ascending.data, [tasks[1], historical])
    const descending = await list({ ...filters, page: "2", limit: "1", sortBy: "title" })
    assert.deepEqual(descending.data, [tasks[1]])
    assert.deepEqual((await list({ ...filters, page: "3", limit: "1" })).data, [])
    assert.equal((await list({ page: "1", search: "missing" })).pagination.totalItems, 0)
})

test("employee task listing rejects invalid supported query parameters before querying", async (t) => {
    const find = t.mock.method(Task, "find")
    const count = t.mock.method(Task, "countDocuments")
    for (const query of [
        { page: "0" }, { limit: "101" }, { page: "9007199254740991" },
        { page: ["1", "2"] }, { "search[$regex]": "x" }, { search: "x".repeat(101) },
        { status: { $ne: "completed" } }, { status: "done" }, { priority: "urgent" },
        { sortBy: "organizationId" }, { sortOrder: "ascending" }
    ]) {
        await assert.rejects(employee.getAllTasks({ user: employeeA, query }, response()), status(400))
    }
    assert.equal(find.mock.callCount(), 0)
    assert.equal(count.mock.callCount(), 0)
})

test("employee task reads and status writes require the same employee and organization", async (t) => {
    const own = { _id: id(), organizationId: orgA._id, assignedTo: employeeA._id, status: "todo" }
    const tasks = [
        own,
        { ...own, _id: id(), assignedTo: id() },
        { ...own, _id: id(), organizationId: orgB._id },
        { ...own, _id: id(), assignedTo: undefined },
    ]
    t.mock.method(Task, "find", async (scope) => tasks.filter((record) => matches(record, scope)))
    t.mock.method(Task, "findOne", async (scope) => tasks.find((record) => matches(record, scope)))
    t.mock.method(Task, "findOneAndUpdate", async (scope, changes) => {
        const result = tasks.find((record) => matches(record, scope))
        if (result) Object.assign(result, changes)
        return result
    })
    const res = response()
    await employee.getAllTasks({ user: employeeA }, res)
    assert.deepEqual(res.body.data, [own])
    for (const task of tasks.slice(1)) {
        const req = { user: employeeA, params: { taskId: String(task._id) }, body: { status: "completed" } }
        await assert.rejects(employee.getTaskById(req, response()), status(404))
        await assert.rejects(employee.updateTaskEmployee(req, response()), status(404))
    }
    await employee.updateTaskEmployee({
        user: employeeA, params: { taskId: String(own._id) },
        body: { status: "completed", assignedTo: employeeB._id }
    }, res)
    assert.equal(res.body.data.status, "completed")
    assert.equal(res.body.data.assignedTo, employeeA._id)
})

test("assignment and employee management validate target roles, active records and tenant membership", async (t) => {
    const tx = {}
    t.mock.method(Conversation, "findOne", () => ({
        select() { return this },
        session() { return this },
        async lean() { return null }
    }))
    const users = [employeeA, employeeB, adminA]
    const teams = [activeTeam, otherTeam, secondTeam]
    const fixtureTask = {
        _id: id(), organizationId: orgA._id, teamId: activeTeam._id, assignedTo: employeeA._id, status: "todo"
    }
    t.mock.method(mongoose.connection, "transaction", async (callback) => callback(tx))
    t.mock.method(User, "findOne", async (scope) => users.find((user) => matches(user, scope)))
    const updateEmployee = t.mock.method(User, "findOneAndUpdate", async (scope, updates, options) => {
        assert.equal(options.session, tx)
        const result = users.find((user) => matches(user, scope))
        return result && { ...result, ...(updates.$inc ? {} : updates) }
    })
    t.mock.method(Team, "findOneAndUpdate", async (scope, updates, options) => {
        assert.equal(options.session, tx)
        return teams.find((team) => matches(team, scope))
    })
    t.mock.method(Task, "findOne", (scope) => ({
        session(session) { assert.equal(session, tx); return matches(fixtureTask, scope) ? fixtureTask : null }
    }))
    t.mock.method(Task, "exists", (scope) => ({
        session(session) {
            assert.equal(session, tx)
            const { status, ...ownership } = scope
            assert.deepEqual(status, { $ne: "completed" })
            return matches(fixtureTask, ownership) && fixtureTask.status !== status.$ne ? fixtureTask : null
        }
    }))
    t.mock.method(Task.prototype, "save", async function({ session }) {
        assert.equal(session, tx)
        await this.validate()
        return this
    })
    t.mock.method(Task, "findOneAndUpdate", async (scope, fields, options) => {
        assert.equal(options.session, tx)
        return matches(fixtureTask, scope) ? { ...fixtureTask, ...fields } : null
    })
    const body = { title: "Task", description: "Fixture work", status: "todo", priority: "medium" }
    const taskRequest = (employeeId) => ({ user: adminA, params: { employeeId }, body })
    const changeEmployee = (employeeId, teamId) => ({ user: adminA, params: { employeeId }, body: { teamId } })
    const updateTask = (assignedTo, teamId) => ({ user: adminA, params: { taskId: fixtureTask._id }, body: { ...body, assignedTo, teamId } })

    await assert.rejects(admin.createTask(taskRequest(employeeB._id), response()), status(404))
    await assert.rejects(admin.createTask(taskRequest(adminA._id), response()), status(404))
    await assert.rejects(admin.updateEmployee(changeEmployee(adminA._id, activeTeam._id), response()), status(404))
    await assert.rejects(admin.deleteEmployee(changeEmployee(adminA._id, activeTeam._id), response()), status(404))
    await assert.rejects(admin.updateEmployee(changeEmployee(employeeA._id, otherTeam._id), response()), status(404))
    await assert.rejects(admin.updateEmployee(changeEmployee(employeeA._id, secondTeam._id), response()), status(409))
    await assert.rejects(admin.updateTask(updateTask(employeeB._id, otherTeam._id), response()), status(404))
    await assert.rejects(admin.updateTask(updateTask(employeeA._id, secondTeam._id), response()), status(409))
    try {
        activeTeam.isActive = false
        await assert.rejects(admin.createTask(taskRequest(employeeA._id), response()), status(409))
        activeTeam.isActive = true
        employeeA.isActive = false
        await assert.rejects(admin.createTask(taskRequest(employeeA._id), response()), status(409))
    } finally {
        activeTeam.isActive = true
        employeeA.isActive = true
    }

    const res = response()
    await admin.createTask(taskRequest(employeeA._id), res)
    assert.equal(String(res.body.data.assignedTo), String(employeeA._id))
    assert.equal(String(res.body.data.teamId), String(activeTeam._id))
    assert.equal(Task.schema.path("teamId").options.ref, "Team")
    await admin.updateTask(updateTask(employeeA._id, activeTeam._id), res)
    assert.equal(String(res.body.data.assignedTo), String(employeeA._id))

    fixtureTask.status = "in-progress"
    await assert.rejects(admin.updateEmployee(changeEmployee(employeeA._id, secondTeam._id), response()), status(409))
    assert.equal(updateEmployee.mock.calls.some(call => "teamJoinedAt" in call.arguments[1]), false)
    fixtureTask.status = "completed"
    const beforeTransfer = Date.now()
    await admin.updateEmployee(changeEmployee(employeeA._id, secondTeam._id), res)
    const changes = updateEmployee.mock.calls.at(-1).arguments[1]
    assert.equal(changes.teamId, secondTeam._id)
    assert.ok(changes.teamJoinedAt instanceof Date)
    assert.ok(changes.teamJoinedAt.getTime() >= beforeTransfer && changes.teamJoinedAt.getTime() <= Date.now())
    assert.equal(String(res.body.data.teamId), String(secondTeam._id))
    assert.equal(String(fixtureTask.teamId), String(activeTeam._id))

    const previousTeam = employeeA.teamId
    employeeA.teamId = secondTeam._id
    try {
        await admin.updateEmployee({
            ...changeEmployee(employeeA._id, secondTeam._id),
            body: { teamId: secondTeam._id, isActive: true, teamJoinedAt: "2000-01-01" }
        }, res)
        assert.deepEqual(updateEmployee.mock.calls.at(-1).arguments[1], { isActive: true })
        const historicalEdit = updateTask(employeeA._id, activeTeam._id)
        await assert.rejects(admin.updateTask(historicalEdit, response()), status(409))
        historicalEdit.body.status = "completed"
        await admin.updateTask(historicalEdit, res)
        assert.equal(String(res.body.data.teamId), String(activeTeam._id))
    } finally {
        employeeA.teamId = previousTeam
    }

    // An unfinished task belonging to a different assignee does not block this move.
    fixtureTask.status = "todo"
    fixtureTask.assignedTo = id()
    await admin.updateEmployee(changeEmployee(employeeA._id, secondTeam._id), res)
    assert.equal(String(res.body.data.teamId), String(secondTeam._id))
})

test("administrator responses allowlist user fields and reject the wrong target role", async (t) => {
    const rawUser = { ...adminA, organizationId: orgA._id, name: "Fixture Admin", password: "fixture-hash", save: async () => {} }
    const { Organization } = require("../src/Models/Organization.schema")
    t.mock.method(Organization, "findById", async () => orgA)
    t.mock.method(User, "find", async () => [rawUser])
    t.mock.method(User, "findOne", async (scope) => matches(rawUser, scope) ? rawUser : null)
    t.mock.method(User.prototype, "save", async function () { return this })
    const res = response()
    const listRequest = { user: platformOwner, params: { id: orgA._id } }
    const adminRequest = { user: platformOwner, params: { id: adminA._id } }

    assert.equal(User.schema.path("password").options.select, false)
    await owner.getAllAdmins(listRequest, res)
    assert.equal(res.body.data[0].name, rawUser.name)
    assert.equal(Object.hasOwn(res.body.data[0], "password"), false)
    for (const handler of [owner.getAdminById, owner.activateAdmin, owner.deactivateAdmin]) {
        await handler(adminRequest, res)
        assert.equal(Object.hasOwn(res.body.data, "password"), false)
        await assert.rejects(handler({ ...adminRequest, params: { id: employeeA._id } }, response()), status(404))
    }

    await owner.createAdmin({
        ...listRequest,
        body: { name: "Fixture Admin", email: "fixture-admin@example.test", password: fixturePassword }
    }, res)
    assert.equal(res.statusCode, 201)
    assert.equal(Object.hasOwn(res.body.data, "password"), false)
    const rejectedPassword = "fixture-private-value"
    await assert.rejects(owner.createAdmin({
        ...listRequest,
        body: { name: "Fixture Admin", email: "fixture-admin@example.test", password: rejectedPassword }
    }, response()), (error) => error.status === 400 && !error.message.includes(rejectedPassword))
})

test("platform administrator listing is registered before the organization ID route and requires an owner", async () => {
    const routes = OwnerRouter.stack.map(layer => layer.route).filter(route => route?.methods.get)
    const route = routes.find(route => route.path === "/admins")
    assert.ok(routes.indexOf(route) < routes.findIndex(route => route.path === "/:id"))
    const [authenticate, ownerOnly, handler] = route.stack.map(layer => layer.handle)
    assert.equal(authenticate, isLoggedIn)
    assert.equal(handler, owner.listAdministrators)
    const next = () => {}
    await assert.rejects(authenticate({ cookies: {} }, response(), next), status(400))
    for (const user of [adminA, employeeA]) {
        assert.throws(() => ownerOnly({ user, query: { role: "owner" } }, response(), next), status(403))
    }
    assert.doesNotThrow(() => ownerOnly({ user: platformOwner }, response(), next))
})

test("platform administrator listing filters, pages, and exposes only safe fields with organization context", async (t) => {
    const organizations = [
        { ...orgA, name: "North" },
        { ...orgB, name: "South", isActive: false }
    ]
    const first = {
        ...adminA, organizationId: orgA._id, name: "Sam [A]", email: "sam@example.test",
        createdAt: 1, updatedAt: 1, password: "private", token: "private"
    }
    const second = { ...first, _id: id(), organizationId: orgB._id, name: "Zoe", email: "zoe+sam@example.test" }
    const inactive = { ...first, _id: id(), organizationId: orgB._id, name: "Sam A", isActive: false }
    const users = [first, second, inactive, { ...first, role: "employee" }, { ...first, role: "owner" }]
    const calls = []
    t.mock.method(User.Query.prototype, "exec", async function () {
        const { $or, ...scope } = this.getFilter()
        let rows = users.filter(user => matches(user, scope) && (!$or || $or.some(condition =>
            Object.entries(condition).some(([field, pattern]) => pattern.test(user[field]))
        )))
        const { sort, skip, limit } = this.getOptions()
        calls.push({ operation: this.op, filter: this.getFilter(), sort })
        if (this.op === "countDocuments") return rows.length
        rows.sort((a, b) => {
            for (const [field, direction] of Object.entries(sort)) {
                const comparison = String(a[field]).localeCompare(String(b[field]))
                if (comparison) return comparison * direction
            }
            return 0
        })
        if (limit) rows = rows.slice(skip, skip + limit)
        const fields = Object.keys(this.projection())
        assert.deepEqual(fields, ["_id", "name", "email", "role", "organizationId", "isActive", "createdAt", "updatedAt"])
        return rows.map(row => Object.fromEntries(fields.map(field => [field, row[field]])))
    })
    const lookup = t.mock.method(Organization.Query.prototype, "exec", async function () {
        assert.deepEqual(Object.keys(this.projection()), ["_id", "name", "isActive"])
        return organizations.filter(organization => this.getFilter()._id.$in.includes(String(organization._id)))
    })
    const list = async query => {
        const res = response()
        await owner.listAdministrators({ user: platformOwner, query }, res)
        assert.equal(res.statusCode, 200)
        return res.body
    }

    const full = await list({ role: "employee" })
    assert.deepEqual(Object.keys(full), ["data"])
    assert.deepEqual(full.data.map(row => row._id), [inactive._id, second._id, first._id])
    assert.deepEqual(full.data.map(row => row.organizationIsActive), [false, false, true])
    assert.deepEqual(full.data.map(row => row.isActive), [false, true, true])
    assert.deepEqual(full.data.map(row => row.organizationName), ["South", "South", "North"])
    assert.equal(full.data[0].organizationId, orgB._id)
    assert.ok(full.data.every(row => !Object.hasOwn(row, "password") && !Object.hasOwn(row, "token")))
    assert.equal(lookup.mock.callCount(), 1)
    assert.equal(calls.length, 1)

    assert.deepEqual((await list({ search: "  SAM [a]  " })).data.map(row => row._id), [first._id])
    assert.deepEqual((await list({ organizationId: String(orgB._id), isActive: "false" })).data.map(row => row._id), [inactive._id])
    const page = await list({ limit: "1", search: "SAM", isActive: "true", sortBy: "name", sortOrder: "asc" })
    assert.deepEqual(page.data.map(row => row._id), [first._id])
    assert.deepEqual(page.pagination, {
        page: 1, limit: 1, totalItems: 2, totalPages: 2, hasNextPage: true, hasPreviousPage: false
    })
    const pageQueries = calls.slice(-2)
    assert.deepEqual(pageQueries[0].filter, pageQueries[1].filter)
    assert.deepEqual(pageQueries.find(call => call.operation === "find").sort, { name: 1, _id: 1 })
    const filtered = await list({ page: "1", organizationId: String(orgB._id), isActive: "true", search: "SAM" })
    assert.deepEqual(filtered.data.map(row => row._id), [second._id])
    assert.equal(filtered.pagination.limit, 10)
    assert.deepEqual((await list({ sortBy: "name", sortOrder: "desc", isActive: "true" })).data.map(row => row._id), [second._id, first._id])
    const lookups = lookup.mock.callCount()
    const beyond = await list({ page: "4", limit: "1" })
    assert.deepEqual(beyond.data, [])
    assert.equal(beyond.pagination.totalItems, 3)
    assert.equal(beyond.pagination.hasPreviousPage, true)
    const empty = await list({ page: "1", organizationId: String(id()) })
    assert.deepEqual(empty.data, [])
    assert.equal(empty.pagination.totalPages, 0)
    assert.equal(lookup.mock.callCount(), lookups)
})

test("platform administrator listing rejects invalid supported parameters before querying", async (t) => {
    const find = t.mock.method(User, "find")
    const count = t.mock.method(User, "countDocuments")
    for (const query of [
        { page: "0" }, { limit: "101" }, { page: "9007199254740991" },
        { organizationId: "invalid" }, { organizationId: [String(orgA._id), String(orgB._id)] },
        { "organizationId[$ne]": String(orgA._id) }, { organizationId: { $ne: String(orgA._id) } },
        { isActive: "1" }, { search: "x".repeat(101) }, { sortBy: "password" }, { sortOrder: "ascending" }
    ]) {
        await assert.rejects(owner.listAdministrators({ user: platformOwner, query }, response()), status(400))
    }
    assert.equal(find.mock.callCount(), 0)
    assert.equal(count.mock.callCount(), 0)
})

test("organization listing keeps the Platform Owner route guards", async () => {
    const route = OwnerRouter.stack.find(layer => layer.route?.path === "/" && layer.route.methods.get).route
    const [authenticate, ownerOnly, handler] = route.stack.map(layer => layer.handle)
    const next = () => {}
    assert.equal(authenticate, isLoggedIn)
    assert.equal(handler, owner.getAllOrgs)
    await assert.rejects(authenticate({ cookies: {} }, response(), next), status(400))
    for (const user of [adminA, employeeA]) {
        assert.throws(() => ownerOnly({ user, query: { role: "owner" } }, response(), next), status(403))
    }
    assert.doesNotThrow(() => ownerOnly({ user: platformOwner }, response(), next))
})

test("organization listing preserves legacy reads and adds filtered page-based pagination", async (t) => {
    const organizations = [
        { _id: id(), name: "North [A]", isActive: true, createdBy: platformOwner._id, createdAt: 1, updatedAt: 2, __v: 0 },
        { _id: id(), name: "North [A] Archive", isActive: false, createdAt: 1 },
        { _id: id(), name: "North A", isActive: false, createdAt: 1 },
        { _id: id(), name: "South", isActive: true, createdAt: 1 }
    ]
    const calls = []
    t.mock.method(Organization.Query.prototype, "exec", async function () {
        const { name, ...scope } = this.getFilter()
        let rows = organizations.filter(organization =>
            matches(organization, scope) && (!name || name.test(organization.name))
        )
        const { sort, skip, limit } = this.getOptions()
        calls.push({ operation: this.op, filter: this.getFilter(), sort, skip, limit })
        if (this.op === "countDocuments") return rows.length
        if (sort) {
            rows.sort((a, b) => {
                for (const [field, direction] of Object.entries(sort)) {
                    const comparison = String(a[field]).localeCompare(String(b[field]))
                    if (comparison) return comparison * direction
                }
                return 0
            })
        }
        return limit ? rows.slice(skip, skip + limit) : rows
    })
    const list = async query => {
        const res = response()
        await owner.getAllOrgs({ user: platformOwner, query }, res)
        assert.equal(res.statusCode, 200)
        return res.body
    }
    assert.deepEqual(await list(), { data: organizations })
    assert.deepEqual(await list({ limit: "2" }), { data: organizations.slice(0, 2) })
    assert.deepEqual(await list({ skip: "0", limit: "2" }), { data: organizations.slice(0, 2) })
    assert.deepEqual(await list({ skip: "1", limit: "2" }), { data: organizations.slice(2) })
    assert.deepEqual(await list({ skip: "0", limit: "101" }), { data: organizations })
    assert.ok(calls.every(call => call.operation === "find" && call.sort === undefined))
    assert.deepEqual((await list({ search: "   ", isActive: "true" })).data, [organizations[0], organizations[3]])
    assert.deepEqual(await list({ search: "  NORTH [a]  ", isActive: "false", skip: "0", limit: "2" }), { data: [organizations[1]] })
    assert.deepEqual((await list({ sortBy: "name", sortOrder: "asc", search: "[A]" })).data, organizations.slice(0, 2))

    const first = await list({ page: "1", limit: "1", search: "north [a]", role: "admin", organizationId: String(orgB._id) })
    assert.deepEqual(first.data, [organizations[1]])
    assert.deepEqual(first.pagination, {
        page: 1, limit: 1, totalItems: 2, totalPages: 2, hasNextPage: true, hasPreviousPage: false
    })
    const pageQueries = calls.slice(-2)
    assert.deepEqual(pageQueries[0].filter, pageQueries[1].filter)
    assert.deepEqual(pageQueries.find(call => call.operation === "find").sort, { createdAt: -1, _id: -1 })
    const second = await list({ page: "2", limit: "1", search: "[A]" })
    assert.deepEqual(second.data, [organizations[0]])
    assert.equal(second.pagination.hasNextPage, false)
    assert.equal((await list({ page: "1" })).pagination.limit, 10)
    const beyond = await list({ page: "3", limit: "1", search: "[A]" })
    assert.deepEqual(beyond.data, [])
    assert.equal(beyond.pagination.totalItems, 2)
    assert.equal(beyond.pagination.hasPreviousPage, true)
    const empty = await list({ page: "1", search: "missing" })
    assert.deepEqual(empty.data, [])
    assert.equal(empty.pagination.totalPages, 0)
})

test("organization listing rejects invalid and ambiguous query parameters before querying", async (t) => {
    const find = t.mock.method(Organization, "find")
    const count = t.mock.method(Organization, "countDocuments")
    for (const query of [
        { page: "1", skip: "0", limit: "10" }, { page: "0" }, { page: "1", limit: "101" },
        { skip: "1" }, { skip: "-1", limit: "10" }, { skip: "1.5", limit: "10" },
        { skip: "9007199254740992", limit: "1" }, { skip: "9007199254740991", limit: "2" },
        { limit: "0" }, { limit: "1e2" }, { limit: "9007199254740992" },
        { page: ["1", "2"] }, { "skip[]": "0" }, { "search[$regex]": "x" },
        { search: "x".repeat(101) }, { isActive: "1" }, { isActive: { $ne: false } },
        { sortBy: "createdBy" }, { sortOrder: "ascending" }
    ]) {
        await assert.rejects(owner.getAllOrgs({ user: platformOwner, query }, response()), status(400))
    }
    assert.equal(find.mock.callCount(), 0)
    assert.equal(count.mock.callCount(), 0)
})

test("team renames only update the name and status changes require an explicit Boolean", async (t) => {
    const teams = [
        { ...activeTeam, name: "Active" },
        { ...secondTeam, name: "Inactive", isActive: false },
        { ...otherTeam, name: "Other organization", isActive: false }
    ]
    const update = t.mock.method(Team, "findOneAndUpdate", async (scope, { $set }, options) => {
        assert.deepEqual(options, { runValidators: true, returnDocument: "after" })
        const team = teams.find(item => matches(item, scope))
        return team ? Object.assign(team, $set) : null
    })
    const request = (team, body) => ({ user: adminA, params: { id: String(team._id) }, body })
    for (const team of teams.slice(0, 2)) {
        const res = response()
        const wasActive = team.isActive
        await admin.updateTeam(request(team, { name: " Renamed " }), res)
        assert.equal(res.statusCode, 200)
        assert.equal(res.body.data.isActive, wasActive)
        assert.deepEqual(update.mock.calls.at(-1).arguments[1], { $set: { name: "Renamed" } })
    }
    const reactivated = response()
    await admin.updateTeam(request(teams[1], { isActive: true }), reactivated)
    assert.equal(reactivated.body.data.isActive, true)
    assert.deepEqual(update.mock.calls.at(-1).arguments[1], { $set: { isActive: true } })
    await admin.updateTeam(request(teams[1], { isActive: false }), response())
    assert.equal(teams[1].isActive, false)
    await assert.rejects(admin.updateTeam(request(teams[2], { isActive: true }), response()), status(404))
    assert.equal(teams[2].isActive, false)
    const calls = update.mock.callCount()
    for (const isActive of ["true", 1, null, {}]) {
        await assert.rejects(admin.updateTeam(request(teams[0], { name: "Valid", isActive }), response()), status(400))
    }
    assert.equal(update.mock.callCount(), calls)
})

test("task deletion reports success only for a matching task in the admin organization", async (t) => {
    const own = { _id: id(), organizationId: orgA._id }
    const other = { _id: id(), organizationId: orgB._id }
    const tasks = [own, other]
    t.mock.method(Task, "findOneAndDelete", async scope => {
        assert.deepEqual(Object.keys(scope).sort(), ["_id", "organizationId"])
        assert.equal(scope.organizationId, orgA._id)
        const index = tasks.findIndex(task => matches(task, scope))
        return index === -1 ? null : tasks.splice(index, 1)[0]
    })
    const log = t.mock.method(console, "log", () => {})
    const request = taskId => ({ user: adminA, params: { taskId: String(taskId) } })
    const res = response()
    await admin.deleteTask(request(own._id), res)
    assert.equal(res.statusCode, 200)
    assert.deepEqual(res.body, { message: "Done" })
    for (const taskId of [own._id, id(), other._id]) {
        await assert.rejects(admin.deleteTask(request(taskId), response()), { status: 404, message: "Task not found" })
    }
    assert.deepEqual(tasks, [other])
    assert.equal(log.mock.callCount(), 0)
})

test("organization updates require a valid name and validate optional status", async (t) => {
    const update = t.mock.method(Organization, "findByIdAndUpdate", async (organizationId, changes, options) => {
        assert.equal(organizationId, String(orgA._id))
        assert.deepEqual(options, { runValidators: true, returnDocument: "after" })
        return { _id: orgA._id, ...changes }
    })
    const request = body => ({ user: platformOwner, params: { id: String(orgA._id) }, body })
    for (const body of [undefined, {}, { isActive: false }, { name: null }, { name: 42 },
        { name: {} }, { name: "" }, { name: "   " }, { name: "x".repeat(101) }]) {
        await assert.rejects(owner.updateOrg(request(body), response()), { status: 400, message: "Invalid name" })
    }
    for (const isActive of ["false", 0, null]) {
        await assert.rejects(owner.updateOrg(request({ name: "Valid", isActive }), response()), {
            status: 400, message: "Invalid organization status"
        })
    }
    assert.equal(update.mock.callCount(), 0)
    const res = response()
    await owner.updateOrg(request({ name: " Renamed " }), res)
    assert.equal(res.statusCode, 200)
    assert.deepEqual(update.mock.calls[0].arguments[1], { name: "Renamed" })
    await owner.updateOrg(request({ name: "Renamed", isActive: false }), res)
    assert.deepEqual(update.mock.calls[1].arguments[1], { name: "Renamed", isActive: false })
})

test("admin team listing keeps the existing access guards", () => {
    const route = AdminRouter.stack.find(layer => layer.route?.path === "/teams" && layer.route.methods.get).route
    const [authenticate, activeOrganization, adminOnly, handler] = route.stack.map(layer => layer.handle)
    assert.equal(authenticate, isLoggedIn)
    assert.equal(handler, admin.getAllTeams)
    const next = () => {}
    assert.throws(() => activeOrganization({ user: { ...adminA, organizationId: { ...orgA, isActive: false } } }, response(), next), status(403))
    assert.throws(() => adminOnly({ user: employeeA }, response(), next), status(403))
    assert.throws(() => adminOnly({ user: platformOwner }, response(), next), status(403))
})

test("admin team listing preserves full reads and scopes filtered pages and totals", async (t) => {
    const teams = [
        { ...activeTeam, name: "Release [A]", createdAt: 1 },
        { ...secondTeam, name: "Release [A] archive", isActive: false, createdAt: 1 },
        { ...secondTeam, _id: id(), name: "Release A", isActive: false, createdAt: 1 },
        { ...otherTeam, name: "Release [A]", isActive: false, createdAt: 1 }
    ]
    const calls = []
    t.mock.method(Team.Query.prototype, "exec", async function () {
        const { name, ...scope } = this.getFilter()
        let rows = teams.filter(team => matches(team, scope) && (!name || name.test(team.name)))
        const { sort, skip, limit } = this.getOptions()
        calls.push({ operation: this.op, filter: this.getFilter(), sort })
        if (this.op === "countDocuments") return rows.length
        if (sort) {
            rows.sort((a, b) => {
                for (const [field, direction] of Object.entries(sort)) {
                    const comparison = String(a[field]).localeCompare(String(b[field]))
                    if (comparison) return comparison * direction
                }
                return 0
            })
        }
        if (limit) rows = rows.slice(skip, skip + limit)
        return rows
    })
    const list = async query => {
        const res = response()
        await admin.getAllTeams({ user: adminA, query }, res)
        assert.equal(res.statusCode, 200)
        return res.body
    }
    assert.deepEqual(await list(), { data: teams.slice(0, 3) })
    assert.deepEqual(calls, [{ operation: "find", filter: { organizationId: orgA._id }, sort: undefined }])
    assert.deepEqual((await list({ isActive: "true", search: "   " })).data, [teams[0]])
    assert.deepEqual((await list({ search: " RELEASE [a] ", isActive: "false", organizationId: String(orgB._id) })).data, [teams[1]])

    const first = await list({ search: "[a]", limit: "1", sortBy: "name", sortOrder: "asc" })
    assert.deepEqual(first.data, [teams[0]])
    assert.deepEqual(first.pagination, {
        page: 1, limit: 1, totalItems: 2, totalPages: 2, hasNextPage: true, hasPreviousPage: false
    })
    const pageQueries = calls.slice(-2)
    assert.deepEqual(pageQueries[0].filter, pageQueries[1].filter)
    assert.deepEqual(pageQueries.find(call => call.operation === "find").sort, { name: 1, _id: 1 })
    assert.deepEqual((await list({ page: "2", limit: "1", search: "[A]", sortBy: "name", sortOrder: "asc" })).data, [teams[1]])
    const defaults = await list({ page: "1", organizationId: String(orgB._id) })
    assert.equal(defaults.pagination.limit, 10)
    assert.equal(defaults.pagination.totalItems, 3)
    assert.deepEqual(defaults.data, teams.slice(0, 3).reverse())
    assert.deepEqual(calls.slice(-2).find(call => call.operation === "find").sort, { createdAt: -1, _id: -1 })
    const beyond = await list({ page: "4", limit: "1" })
    assert.deepEqual(beyond.data, [])
    assert.equal(beyond.pagination.totalItems, 3)
    assert.equal(beyond.pagination.hasPreviousPage, true)
    const empty = await list({ page: "1", search: "missing" })
    assert.deepEqual(empty.data, [])
    assert.equal(empty.pagination.totalPages, 0)
})

test("admin team listing rejects invalid supported parameters before querying", async (t) => {
    const find = t.mock.method(Team, "find")
    const count = t.mock.method(Team, "countDocuments")
    for (const query of [
        { page: "0" }, { limit: "101" }, { page: "9007199254740991" },
        { page: ["1", "2"] }, { "search[$regex]": "x" }, { search: "x".repeat(101) },
        { isActive: "1" }, { isActive: { $ne: false } }, { sortBy: "organizationId" },
        { sortOrder: "ascending" }
    ]) {
        await assert.rejects(admin.getAllTeams({ user: adminA, query }, response()), status(400))
    }
    assert.equal(find.mock.callCount(), 0)
    assert.equal(count.mock.callCount(), 0)
})

test("organization-wide employee listing uses the existing admin route guards", () => {
    const route = AdminRouter.stack.find(layer => layer.route?.path === "/employees").route
    const [authenticate, activeOrganization, adminOnly, handler] = route.stack.map(layer => layer.handle)
    assert.equal(route.methods.get, true)
    assert.equal(authenticate, isLoggedIn)
    assert.equal(handler, admin.getAllEmployees)
    const next = () => {}
    assert.throws(() => activeOrganization({ user: { ...adminA, organizationId: { ...orgA, isActive: false } } }, response(), next), status(403))
    for (const user of [employeeA, platformOwner]) {
        assert.throws(() => adminOnly({ user }, response(), next), status(403))
    }
    assert.doesNotThrow(() => adminOnly({ user: adminA }, response(), next))
    assert.ok(AdminRouter.stack.some(layer => layer.route?.path === "/teams/:teamId/employees" && layer.route.methods.get))
})

test("organization-wide employee listing combines scoped filtering, sorting, pagination and team names", async (t) => {
    const inactiveTeam = { ...activeTeam, _id: id(), name: "Archived", isActive: false }
    const former = {
        ...employeeA, teamId: inactiveTeam._id, isActive: false, name: "Sam [A]",
        email: "sam@example.test", password: "private", token: "private", createdAt: 1, updatedAt: 2
    }
    const second = { ...former, _id: id(), name: "Zoe", email: "zoe+sam@example.test" }
    const missingTeam = { ...former, _id: id(), name: "Sam A", email: "other@example.test", isActive: true, teamId: otherTeam._id }
    const employees = [former, second, missingTeam, { ...former, organizationId: orgB },
        { ...former, role: "admin" }, { ...former, role: "owner" }]
    const matching = ({ $or, ...scope }) => employees.filter(employee =>
        matches(employee, scope) && (!$or || $or.some(condition =>
            Object.entries(condition).some(([field, pattern]) => pattern.test(employee[field]))
        ))
    )
    const orders = []
    const find = t.mock.method(User, "find", scope => {
        let rows = matching(scope)
        return {
            select(fields) {
                assert.equal(fields, "_id name email role organizationId teamId isActive createdAt updatedAt")
                const keys = fields.split(" ")
                rows = rows.map(row => Object.fromEntries(keys.map(key => [key, row[key]])))
                return this
            },
            sort(order) {
                orders.push(order)
                rows.sort((a, b) => {
                    for (const [field, direction] of Object.entries(order)) {
                        const comparison = String(a[field]).localeCompare(String(b[field]))
                        if (comparison) return comparison * direction
                    }
                    return 0
                })
                return this
            },
            skip(offset) { rows = rows.slice(offset); return this },
            limit(limit) { rows = rows.slice(0, limit); return this },
            async lean() { return rows }
        }
    })
    const count = t.mock.method(User, "countDocuments", async scope => matching(scope).length)
    const findTeams = t.mock.method(Team, "find", ({ _id, ...scope }) => ({
        select(fields) {
            assert.equal(fields, "_id name")
            assert.deepEqual(scope, { organizationId: orgA._id })
            return { lean: async () => [inactiveTeam, otherTeam]
                .filter(team => _id.$in.includes(String(team._id)) && matches(team, scope))
                .map(({ _id, name }) => ({ _id, name })) }
        }
    }))
    const list = async query => {
        const res = response()
        await admin.getAllEmployees({ user: adminA, query }, res)
        assert.equal(res.statusCode, 200)
        return res.body
    }
    const full = await list({ organizationId: String(orgB._id), role: "admin" })
    assert.deepEqual(Object.keys(full), ["data"])
    assert.deepEqual(full.data.map(row => row._id), [missingTeam._id, second._id, former._id])
    assert.deepEqual(orders.at(-1), { createdAt: -1, _id: -1 })
    assert.deepEqual(full.data.map(row => row.teamName), [null, "Archived", "Archived"])
    assert.equal(full.data[2].teamId, inactiveTeam._id)
    for (const row of full.data) {
        assert.deepEqual(Object.keys(row), ["_id", "name", "email", "role", "organizationId",
            "teamId", "isActive", "createdAt", "updatedAt", "teamName"])
    }
    assert.equal(count.mock.callCount(), 0)
    assert.equal(findTeams.mock.callCount(), 1)
    assert.deepEqual((await list({ isActive: "true" })).data.map(row => row._id), [missingTeam._id])
    const filters = { teamId: String(inactiveTeam._id), isActive: "false", search: "  SAM  " }
    const page = await list({ ...filters, limit: "1", sortBy: "name", sortOrder: "asc", role: "admin", organizationId: String(orgB._id) })
    assert.equal(page.data[0]._id, former._id)
    assert.deepEqual(page.pagination, {
        page: 1, limit: 1, totalItems: 2, totalPages: 2, hasNextPage: true, hasPreviousPage: false
    })
    assert.deepEqual(find.mock.calls[2].arguments, count.mock.calls[0].arguments)
    assert.deepEqual(orders.at(-1), { name: 1, _id: 1 })
    const defaults = await list({ page: "1", search: "sam [a]" })
    assert.equal(defaults.pagination.limit, 10)
    assert.deepEqual(defaults.data.map(row => row._id), [former._id])
    assert.deepEqual((await list({ ...filters, sortBy: "name" })).data.map(row => row._id), [second._id, former._id])
    const lookups = findTeams.mock.callCount()
    const beyond = await list({ ...filters, page: "3", limit: "1" })
    assert.deepEqual(beyond.data, [])
    assert.equal(beyond.pagination.totalItems, 2)
    assert.equal(beyond.pagination.hasPreviousPage, true)
    const empty = await list({ page: "1", search: "missing" })
    assert.deepEqual(empty.data, [])
    assert.equal(empty.pagination.totalPages, 0)
    assert.equal(findTeams.mock.callCount(), lookups)
})

test("organization-wide employee listing rejects invalid supported parameters before querying", async (t) => {
    const find = t.mock.method(User, "find")
    const count = t.mock.method(User, "countDocuments")
    for (const query of [
        { page: "0" }, { limit: "101" }, { page: "9007199254740991" },
        { page: ["1", "2"] }, { "teamId[]": "x" }, { "search[$regex]": "x" },
        { search: "x".repeat(101) }, { teamId: "invalid" }, { isActive: "1" },
        { isActive: { $ne: false } }, { sortBy: "password" }, { sortOrder: "ascending" }
    ]) {
        await assert.rejects(admin.getAllEmployees({ user: adminA, query }, response()), status(400))
    }
    assert.equal(find.mock.callCount(), 0)
    assert.equal(count.mock.callCount(), 0)
})

test("employee creation, listing and update return only safe fields", async (t) => {
    const tx = {}
    t.mock.method(Conversation, "findOne", () => ({
        select() { return this },
        session() { return this },
        async lean() { return null }
    }))
    const stored = { ...employeeA, organizationId: orgA._id, name: "Fixture Employee", password: "fixture-hash" }
    const transaction = t.mock.method(mongoose.connection, "transaction", async (callback) => callback(tx))
    t.mock.method(Team, "findOne", async (scope) => matches(activeTeam, scope) ? activeTeam : null)
    t.mock.method(Team, "findOneAndUpdate", async (scope, changes, options) => {
        assert.equal(options.session, tx)
        return matches(activeTeam, scope) ? activeTeam : null
    })
    t.mock.method(User, "find", async (scope) => [stored, { ...stored, role: "admin" }].filter((user) => matches(user, scope)))
    t.mock.method(User, "findOneAndUpdate", async (scope, changes, options) => {
        assert.equal(options.session, undefined)
        assert.deepEqual(scope, { _id: String(employeeA._id), organizationId: orgA._id, role: "employee" })
        assert.deepEqual(changes, { isActive: false })
        return matches(stored, scope) ? { ...stored, ...(changes.$inc ? {} : changes) } : null
    })
    const beforeCreation = Date.now()
    t.mock.method(User.prototype, "save", async function ({ session }) {
        assert.equal(session, tx)
        assert.ok(this.teamJoinedAt instanceof Date)
        assert.ok(this.teamJoinedAt.getTime() >= beforeCreation && this.teamJoinedAt.getTime() <= Date.now())
        return this
    })

    const res = response()
    const req = { user: adminA, params: { teamId: String(activeTeam._id) } }
    await admin.createEmployee({
        ...req,
        body: {
            name: "Fixture Employee", email: "employee@example.test",
            password: fixturePassword, organizationId: orgB._id, teamJoinedAt: "2000-01-01"
        }
    }, res)
    assert.equal(res.statusCode, 201)
    assert.equal(String(res.body.data.organizationId), String(orgA._id))
    assert.equal(Object.hasOwn(res.body.data, "password"), false)

    await admin.getAllEmployeesByTeamId(req, res)
    assert.equal(res.body.data.length, 1)
    assert.equal(Object.hasOwn(res.body.data[0], "password"), false)
    const transactionCount = transaction.mock.callCount()
    await admin.updateEmployee({
        user: adminA, params: { employeeId: String(employeeA._id) },
        body: { isActive: false, teamJoinedAt: "2000-01-01" }
    }, res)
    assert.equal(transaction.mock.callCount(), transactionCount)
    assert.equal(res.body.data.isActive, false)
    assert.equal(Object.hasOwn(res.body.data, "password"), false)
})

test("employees can read historical completed tasks but cannot reopen them after transferring", async (t) => {
    const tx = {}
    const task = {
        _id: id(), teamId: activeTeam._id, assignedTo: employeeA._id,
        organizationId: orgA._id, status: "completed"
    }
    let currentTeam = secondTeam._id
    t.mock.method(mongoose.connection, "transaction", async (callback) => callback(tx))
    t.mock.method(User, "findOneAndUpdate", async (scope, changes, options) => {
        assert.equal(options.session, tx)
        assert.deepEqual(changes, { $inc: { __v: 1 } })
        assert.deepEqual(scope, { _id: employeeA._id, organizationId: orgA._id, role: "employee", isActive: true })
        return { ...employeeA, teamId: currentTeam }
    })
    t.mock.method(Task, "findOne", (scope) => {
        const found = matches(task, scope) ? task : null
        return { then(resolve) { resolve(found) }, session(session) { assert.equal(session, tx); return found } }
    })
    const update = t.mock.method(Task, "findOneAndUpdate", async (scope, fields, options) => {
        assert.equal(options.session, tx)
        return matches(task, scope) ? { ...task, ...fields } : null
    })
    const req = { user: employeeA, params: { taskId: String(task._id) }, body: { status: "todo" } }
    const res = response()
    await employee.getTaskById(req, res)
    assert.equal(res.body.data.teamId, activeTeam._id)
    await assert.rejects(employee.updateTaskEmployee(req, response()), status(409))
    assert.equal(update.mock.callCount(), 0)
    currentTeam = activeTeam._id
    await employee.updateTaskEmployee(req, res)
    assert.equal(res.body.data.status, "todo")
})
