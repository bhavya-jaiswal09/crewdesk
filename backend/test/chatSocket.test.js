const assert = require("node:assert/strict")
const { once } = require("node:events")
const http = require("node:http")
const { test } = require("node:test")
const express = require("express")
const jwt = require("jsonwebtoken")
const { io: connect } = require("socket.io-client")
const { User } = require("../src/Models/User.schema")
const { initializeSocket } = require("../src/Sockets/chat.socket")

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
    const employee = { ...admin, _id: "507f1f77bcf86cd799439013", role: "employee" }
    const owner = { ...admin, _id: "507f1f77bcf86cd799439014", role: "owner" }
    const inactive = { ...employee, _id: "507f1f77bcf86cd799439015", isActive: false }
    const blocked = { ...employee, _id: "507f1f77bcf86cd799439016", organizationId: { ...organization, isActive: false } }
    const noOrganization = { ...employee, _id: "507f1f77bcf86cd799439017", organizationId: null }
    const users = [admin, employee, owner, inactive, blocked, noOrganization]
    const lookup = t.mock.method(User, "findById", id => ({
        select() { return this },
        async populate() {
            if (id === "database-error") throw new Error("private fixture database error")
            return users.find(user => user._id === id)
        }
    }))

    const app = express()
    app.get("/existing-http-route", (req, res) => res.json({ ok: true }))
    const server = http.createServer(app)
    const io = initializeSocket(server, frontendOrigin)
    const clients = []
    t.after(async () => {
        for (const client of clients) client.disconnect()
        await io.close()
    })
    server.listen(0, "127.0.0.1")
    await once(server, "listening")
    const url = "http://127.0.0.1:" + server.address().port
    const token = (user, expiresIn = 60) => jwt.sign({ _id: user._id }, secret, { expiresIn })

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

    const adminClient = client(token(admin))
    const primary = await accepted(adminClient)
    const anotherTab = await accepted(client(token(admin)))
    const employeeSocket = await accepted(client(token(employee), frontendOrigin, "polling"))
    assert.deepEqual(Object.keys(primary.data).sort(), ["expiresAt", "organizationId", "role", "userId"])
    assert.equal(primary.data.role, "admin")
    assert.equal(primary.data.organizationId, organization._id)
    assert.deepEqual([...io.sockets.adapter.rooms.get("user:" + admin._id)].sort(), [primary.id, anotherTab.id].sort())
    assert.deepEqual([...primary.rooms].sort(), [primary.id, "user:" + admin._id].sort())
    assert.equal(employeeSocket.data.role, "employee")
    assert.ok(employeeSocket.rooms.has("user:" + employee._id))

    const timers = t.mock.method(global, "setTimeout")
    const clearTimer = t.mock.method(global, "clearTimeout")
    const shortLivedClient = client(token(admin, 2))
    const shortLived = await accepted(shortLivedClient)
    const expiry = timers.mock.calls.find(call => call.arguments[0].name === "disconnectWhenExpired").result
    assert.ok(expiry)
    const expired = once(shortLived, "disconnect", { signal: AbortSignal.timeout(3000) })
    const [reason] = await expired
    assert.equal(reason, "server namespace disconnect")
    assert.equal(io.sockets.adapter.rooms.get("user:" + admin._id).has(shortLived.id), false)
    assert.ok(clearTimer.mock.calls.some(call => call.arguments[0] === expiry))

    const cleanupClient = client(token(admin))
    const cleanup = await accepted(cleanupClient)
    const pendingExpiry = timers.mock.calls.filter(call => call.arguments[0].name === "disconnectWhenExpired").at(-1).result
    const disconnected = once(cleanup, "disconnect", { signal: AbortSignal.timeout(2000) })
    cleanupClient.disconnect()
    await disconnected
    assert.ok(clearTimer.mock.calls.some(call => call.arguments[0] === pendingExpiry))
    assert.deepEqual([...io.sockets.adapter.rooms.get("user:" + admin._id)].sort(), [primary.id, anotherTab.id].sort())
})
