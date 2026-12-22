
const assert = require("node:assert/strict")
const { test } = require("node:test")
const bcrypt = require("bcrypt")
const mongoose = require("mongoose")
const { User } = require("../src/Models/User.schema")
const { Task } = require("../src/Models/Task.schema")
const { Team } = require("../src/Models/Team.schema")
const { isLoggedIn } = require("../src/Middlewares/isLoggedIn")
const { assertOrganizationActive } = require("../src/Middlewares/isOrgActive")
const { authorize } = require("../src/Middlewares/authorize")
const { AuthRouter } = require("../src/Routes/auth.routes")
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
    await assert.rejects(login({ body: { ...credentials, password: "WrongFixture!" } }, response()), status(400))
    await assert.rejects(isLoggedIn({ cookies: {} }, response(), next), status(400))

    for (const profile of [platformOwner, adminA, employeeA]) {
        user = { ...profile, isActive: false }
        await assert.rejects(login({ body: credentials }, response()), status(403))
        const token = jwt.sign({ _id: profile._id }, testSecret)
        await assert.rejects(isLoggedIn({ cookies: { token } }, response(), next), status(403))
    }

    for (const organizationId of [null, { ...orgA, isActive: false }]) {
        user = { ...employeeA, organizationId }
        await assert.rejects(login({ body: credentials }, response()), status(403))
        const req = { cookies: { token: jwt.sign({ _id: employeeA._id }, testSecret) } }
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
    const users = [employeeA, employeeB, adminA]
    const teams = [activeTeam, otherTeam, secondTeam]
    const fixtureTask = {
        _id: id(), organizationId: orgA._id, teamId: activeTeam._id, assignedTo: employeeA._id, status: "todo"
    }
    t.mock.method(mongoose.connection, "transaction", async (callback) => callback(tx))
    t.mock.method(User, "findOne", async (scope) => users.find((user) => matches(user, scope)))
    t.mock.method(User, "findOneAndUpdate", async (scope, updates, options) => {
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
    fixtureTask.status = "completed"
    await admin.updateEmployee(changeEmployee(employeeA._id, secondTeam._id), res)
    assert.equal(String(res.body.data.teamId), String(secondTeam._id))
    assert.equal(String(fixtureTask.teamId), String(activeTeam._id))

    const previousTeam = employeeA.teamId
    employeeA.teamId = secondTeam._id
    try {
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

test("employee creation, listing and update return only safe fields", async (t) => {
    const tx = {}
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
    t.mock.method(User.prototype, "save", async function ({ session }) {
        assert.equal(session, tx)
        return this
    })

    const res = response()
    const req = { user: adminA, params: { teamId: String(activeTeam._id) } }
    await admin.createEmployee({
        ...req,
        body: {
            name: "Fixture Employee", email: "employee@example.test",
            password: fixturePassword, organizationId: orgB._id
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
        user: adminA, params: { employeeId: String(employeeA._id) }, body: { isActive: false }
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
