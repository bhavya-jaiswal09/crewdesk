const assert = require("node:assert/strict")
const { once } = require("node:events")
const http = require("node:http")
const mongoose = require("mongoose")
const { test } = require("node:test")
const express = require("express")
const jwt = require("jsonwebtoken")
const { randomUUID } = require("node:crypto")
const cookieParser = require("cookie-parser")
const { io: connect } = require("socket.io-client")
const { User } = require("../src/Models/User.schema")
const { initializeSocket, authorizeSocket } = require("../src/Sockets/chat.socket")
const { RevokedSession } = require("../src/Models/RevokedSession.schema")
const { AuthRouter } = require("../src/Routes/auth.routes")
const { Team } = require("../src/Models/Team.schema")
const { Conversation } = require("../src/Models/Conversation.schema")
const { Task } = require("../src/Models/Task.schema")
const { Organization } = require("../src/Models/Organization.schema")
const adminController = require("../src/Controllers/admin.controller")
const ownerController = require("../src/Controllers/owner.controller")

test("real Socket.IO connections use cookie identity, origin checks and expiry cleanup", async (t) => {
    const previousSecret = process.env.JWT_SECRET
    const secret = "isolated-socket-test-key"
    process.env.JWT_SECRET = secret
    t.after(() => {
        if (previousSecret === undefined) delete process.env.JWT_SECRET
        else process.env.JWT_SECRET = previousSecret
    })

    const frontendOrigin = "http://localhost:5173"
    const organization = { _id: "507f1f77bcf86cd799439011", isActive: true }
    const admin = { _id: "507f1f77bcf86cd799439012", role: "admin", isActive: true, organizationId: organization }
    const employee = { ...admin, _id: "507f1f77bcf86cd799439013", role: "employee", teamId: new mongoose.Types.ObjectId() }
    const owner = { ...admin, _id: "507f1f77bcf86cd799439014", role: "owner" }
    const inactive = { ...employee, _id: "507f1f77bcf86cd799439015", isActive: false }
    const blocked = { ...employee, _id: "507f1f77bcf86cd799439016", organizationId: { ...organization, isActive: false } }
    const noOrganization = { ...employee, _id: "507f1f77bcf86cd799439017", organizationId: null }
    const users = [admin, employee, owner, inactive, blocked, noOrganization]
    const revoked = new Map()
    let failRevocation = false
    t.mock.method(RevokedSession, "exists", async ({ sessionId }) => revoked.get(sessionId))
    t.mock.method(RevokedSession, "updateOne", async ({ sessionId }, update) => {
        if (failRevocation) throw new Error("fixture storage unavailable")
        revoked.set(sessionId, update.$setOnInsert.expiresAt)
    })
    const lookup = t.mock.method(User, "findById", id => ({
        select() { return this },
        async lean() {
            const user = users.find(user => user._id === id)
            return user && { organizationId: user.organizationId?._id }
        },
        async populate() {
            if (id === "database-error") throw new Error("private fixture database error")
            return users.find(user => user._id === id)
        }
    }))

    const app = express()
    app.use(cookieParser())
    app.use("/api/auth", AuthRouter)
    app.use((error, req, res, next) => res.status(error.status ?? 500).json({ message: error.message }))
    app.get("/existing-http-route", (req, res) => res.json({ ok: true }))
    const server = http.createServer(app)
    const io = initializeSocket(server, frontendOrigin)
    app.locals.io = io
    const clients = []
    t.after(async () => {
        for (const client of clients) client.disconnect()
        await io.close()
    })
    server.listen(0, "127.0.0.1")
    await once(server, "listening")
    const url = "http://127.0.0.1:" + server.address().port
    const token = (user, expiresIn = 60) => jwt.sign({ _id: user._id }, secret, { expiresIn, jwtid: randomUUID() })
    const request = (path, supplied, method = "GET") => fetch(url + "/api/auth/" + path, {
        method, headers: supplied ? { cookie: "token=" + supplied } : {}
    })

    function client(cookieToken, origin = frontendOrigin, transport = "websocket") {
        const socket = connect(url, {
            autoConnect: false, reconnection: false, forceNew: true, timeout: 1500,
            transports: [transport],
            extraHeaders: { ...(origin && { origin }), ...(cookieToken && { cookie: "token=" + cookieToken }) },
            auth: { userId: owner._id, role: "owner", organizationId: "untrusted" }
        })
        clients.push(socket)
        return socket
    }
    async function rejected(socket, expectedError) {
        const result = new Promise((resolve, reject) => {
            socket.once("connect_error", resolve)
            socket.once("connect", () => reject(new Error("Unexpected connection")))
        })
        socket.connect()
        assert.match((await result).message, expectedError)
    }
    async function accepted(socket) {
        const connected = once(io, "connection", { signal: AbortSignal.timeout(2000) })
        const result = new Promise((resolve, reject) => {
            socket.once("connect", resolve)
            socket.once("connect_error", reject)
        })
        socket.connect()
        const [serverSocket] = await Promise.all([connected.then(([connectedSocket]) => connectedSocket), result])
        return serverSocket
    }

    assert.deepEqual(await (await fetch(url + "/existing-http-route")).json(), { ok: true })
    for (const transport of ["websocket", "polling"]) {
        const calls = lookup.mock.callCount()
        await rejected(client(token(admin), "https://unapproved.example", transport), /error/i)
        await rejected(client(token(admin), null, transport), /error/i)
        assert.equal(lookup.mock.callCount(), calls)
    }
    for (const supplied of [undefined, "bad-token", jwt.sign({ _id: admin._id }, secret), token(admin, -1), token(owner), token(inactive),
        token(blocked), token(noOrganization), token({ _id: "unknown" }), token({ _id: "database-error" })]) {
        await rejected(client(supplied), /^Chat authentication failed$/)
    }

    const adminToken = token(admin)
    const legacyToken = jwt.sign({ _id: admin._id }, secret, { expiresIn: 60 })
    await rejected(client(legacyToken), /^Chat authentication failed$/)
    assert.equal((await request("me", legacyToken)).status, 401)
    for (const unusable of [undefined, "bad-token", legacyToken, token(admin, -1)]) {
        const logout = await request("logout", unusable, "POST")
        assert.equal(logout.status, 200)
        assert.match(logout.headers.get("set-cookie"), /^token=;/)
    }
    assert.equal(revoked.size, 0)

    const adminClient = client(adminToken)
    const primary = await accepted(adminClient)
    const anotherTab = await accepted(client(token(admin)))
    const employeeSocket = await accepted(client(token(employee), frontendOrigin, "polling"))
    assert.deepEqual(Object.keys(primary.data).sort(), ["expiresAt", "organizationId", "role", "sessionId", "userId"])
    assert.equal(primary.data.role, "admin")
    assert.equal(primary.data.organizationId, organization._id)
    assert.deepEqual([...io.sockets.adapter.rooms.get("user:" + admin._id)].sort(), [primary.id, anotherTab.id].sort())
    const adminClaims = jwt.decode(adminToken)
    assert.deepEqual([...primary.rooms].sort(), [
        primary.id, "user:" + admin._id, "session:" + adminClaims.jti, "organization:" + organization._id
    ].sort())
    assert.equal(employeeSocket.data.role, "employee")
    assert.ok(employeeSocket.rooms.has("user:" + employee._id))

    const timers = t.mock.method(global, "setTimeout")
    const clearTimer = t.mock.method(global, "clearTimeout")
    const shortLivedClient = client(token(admin, 2))
    const shortLived = await accepted(shortLivedClient)
    const expired = once(shortLived, "disconnect", { signal: AbortSignal.timeout(3000) })
    const [reason] = await expired
    assert.equal(reason, "server namespace disconnect")
    assert.equal(io.sockets.adapter.rooms.get("user:" + admin._id).has(shortLived.id), false)
    // An early timer callback can schedule the final expiry timer again.
    const expiry = timers.mock.calls.filter(call => call.arguments[0].name === "disconnectWhenExpired").at(-1).result
    assert.ok(clearTimer.mock.calls.some(call => call.arguments[0] === expiry))

    const cleanupClient = client(token(admin))
    const cleanup = await accepted(cleanupClient)
    const pendingExpiry = timers.mock.calls.filter(call => call.arguments[0].name === "disconnectWhenExpired").at(-1).result
    const disconnected = once(cleanup, "disconnect", { signal: AbortSignal.timeout(2000) })
    cleanupClient.disconnect()
    await disconnected
    assert.ok(clearTimer.mock.calls.some(call => call.arguments[0] === pendingExpiry))
    assert.deepEqual([...io.sockets.adapter.rooms.get("user:" + admin._id)].sort(), [primary.id, anotherTab.id].sort())

    const sameSession = await accepted(client(adminToken))
    assert.equal(await authorizeSocket(primary), admin)
    failRevocation = true
    const failedLogout = await request("logout", adminToken, "POST")
    assert.equal(failedLogout.status, 503)
    assert.equal(failedLogout.headers.get("set-cookie"), null)
    assert.ok(primary.connected && sameSession.connected)
    failRevocation = false
    const sessionDisconnected = [primary, sameSession].map(socket =>
        once(socket, "disconnect", { signal: AbortSignal.timeout(2000) }))
    const logout = await request("logout", adminToken, "POST")
    assert.equal(logout.status, 200)
    assert.match(logout.headers.get("set-cookie"), /^token=;/)
    await Promise.all(sessionDisconnected)
    assert.equal(revoked.get(adminClaims.jti).getTime(), adminClaims.exp * 1000)
    assert.ok(anotherTab.connected && employeeSocket.connected)
    assert.equal((await request("logout", adminToken, "POST")).status, 200)
    assert.equal(revoked.size, 1)
    assert.equal((await request("me", adminToken)).status, 401)
    await rejected(client(adminToken), /^Chat authentication failed$/)
    await assert.rejects(authorizeSocket(primary), { status: 401 })

    const response = { status() { return this }, json() { return this } }
    const destination = { _id: new mongoose.Types.ObjectId(), isActive: true, async save() {} }
    t.mock.method(Conversation, "findOne", () => ({
        select() { return this },
        session() { return this },
        async lean() { return null }
    }))
    t.mock.method(Team, "findOneAndUpdate", async () => destination)
    t.mock.method(Team, "findOne", async () => destination)
    t.mock.method(Task, "exists", () => ({ session: async () => null }))
    t.mock.method(User, "findOneAndUpdate", async (scope, changes) => ({ ...employee, ...changes }))
    let failTransfer = true
    t.mock.method(mongoose.connection, "transaction", async callback => {
        const result = await callback({})
        if (failTransfer) throw new Error("fixture abort before commit")
        Object.assign(employee, result.employee)
        return result
    })
    const transfer = {
        app, user: admin, params: { employeeId: employee._id }, body: { teamId: String(destination._id) }
    }
    const notify = t.mock.method(io, "to")
    await assert.rejects(adminController.updateEmployee(transfer, response), /fixture abort/)
    assert.equal(notify.mock.callCount(), 0)
    assert.ok(employeeSocket.connected)
    failTransfer = false
    const employeeTab = clients.find(socket => socket.id === employeeSocket.id)
    const transferred = once(employeeTab, "chat:access-changed", { signal: AbortSignal.timeout(2000) })
    await adminController.updateEmployee(transfer, response)
    assert.deepEqual(await transferred, [])
    assert.equal(String((await authorizeSocket(employeeSocket)).teamId), String(destination._id))

    const adminTab = clients.find(socket => socket.id === anotherTab.id)
    const teamNotices = [employeeTab, adminTab].map(socket =>
        once(socket, "chat:access-changed", { signal: AbortSignal.timeout(2000) }))
    await adminController.deleteTeam({ app, user: admin, params: { id: destination._id } }, response)
    await Promise.all(teamNotices)
    assert.ok(anotherTab.connected && employeeSocket.connected)

    let failSave = true
    t.mock.method(User, "findOne", async scope => {
        const user = users.find(item => item._id === scope._id)
        return { ...user, async save() {
            if (failSave) throw new Error("fixture update failed")
            user.isActive = this.isActive
        } }
    })
    const deactivateEmployee = { app, user: admin, params: { employeeId: employee._id } }
    await assert.rejects(adminController.deleteEmployee(deactivateEmployee, response), /fixture update failed/)
    assert.ok(employeeSocket.connected)
    failSave = false
    const employeeDisconnected = once(employeeSocket, "disconnect", { signal: AbortSignal.timeout(2000) })
    await adminController.deleteEmployee(deactivateEmployee, response)
    await employeeDisconnected
    await rejected(client(token(employee)), /^Chat authentication failed$/)
    await assert.rejects(authorizeSocket(employeeSocket), { status: 403 })

    const adminDisconnected = once(anotherTab, "disconnect", { signal: AbortSignal.timeout(2000) })
    await ownerController.deactivateAdmin({ app, params: { id: admin._id } }, response)
    await adminDisconnected
    await rejected(client(token(admin)), /^Chat authentication failed$/)

    admin.isActive = true
    const organizationSocket = await accepted(client(token(admin)))
    t.mock.method(Organization, "findByIdAndUpdate", async (id, changes) => Object.assign(organization, changes))
    const organizationDisconnected = once(organizationSocket, "disconnect", { signal: AbortSignal.timeout(2000) })
    await ownerController.updateOrg({
        app, params: { id: organization._id }, body: { name: "Fixture", isActive: false }
    }, response)
    await organizationDisconnected
    await rejected(client(token(admin)), /^Chat authentication failed$/)
})
