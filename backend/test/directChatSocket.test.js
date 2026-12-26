const assert = require("node:assert/strict")
const { once } = require("node:events")
const { randomUUID } = require("node:crypto")
const http = require("node:http")
const { setImmediate: nextTurn } = require("node:timers/promises")
const { test } = require("node:test")
const express = require("express")
const cookieParser = require("cookie-parser")
const jwt = require("jsonwebtoken")
const mongoose = require("mongoose")
const { io: connect } = require("socket.io-client")
const { Message } = require("../src/Models/Message.schema")
const { Conversation } = require("../src/Models/Conversation.schema")
const { ConversationReadState } = require("../src/Models/ConversationReadState.schema")
const { Organization } = require("../src/Models/Organization.schema")
const { RevokedSession } = require("../src/Models/RevokedSession.schema")
const { User } = require("../src/Models/User.schema")
const { AuthRouter } = require("../src/Routes/auth.routes")
const { ChatRouter } = require("../src/Routes/chat.routes")
const { initializeSocket } = require("../src/Sockets/chat.socket")
const { deleteEmployee } = require("../src/Controllers/admin.controller")
const { updateOrg } = require("../src/Controllers/owner.controller")

const id = () => new mongoose.Types.ObjectId()
const same = (a, b) => String(a) === String(b)

function matches(row, filter) {
    return Object.entries(filter).every(([key, value]) => {
        if (key === "$or") return value.some(part => matches(row, part))
        if (value.$in) return value.$in.some(item => same(row[key], item))
        if (value.$ne !== undefined) return !same(row[key], value.$ne)
        return same(row[key], value)
    })
}

test("direct messages authorize, commit, deduplicate and deliver over real sockets with simulated storage", async t => {
    const previousSecret = process.env.JWT_SECRET
    const secret = "isolated-direct-message-fixture"
    process.env.JWT_SECRET = secret
    t.after(() => {
        if (previousSecret === undefined) delete process.env.JWT_SECRET
        else process.env.JWT_SECRET = previousSecret
    })
    const organization = { _id: id(), isActive: true }
    const otherOrg = { _id: id(), isActive: true }
    const team = id()
    const makeUser = (role, org = organization, teamId = team) => ({
        _id: id(), role, organizationId: org._id, teamId, name: role, isActive: true
    })
    const admin = makeUser("admin")
    const otherAdmin = makeUser("admin")
    const employee = makeUser("employee")
    const teammate = makeUser("employee")
    const otherTeam = makeUser("employee", organization, id())
    const foreign = makeUser("admin", otherOrg)
    const users = [admin, otherAdmin, employee, teammate, otherTeam, foreign]
    const direct = (a, b, org = organization) => ({
        _id: id(), organizationId: org._id, type: "direct", participantAId: a._id, participantBId: b._id
    })
    const adminPair = direct(admin, otherAdmin)
    const mixed = direct(admin, employee)
    const previousActivity = new Date(Date.now() + 5000)
    mixed.lastMessageAt = previousActivity
    const sameTeam = direct(employee, teammate)
    const crossTeam = direct(employee, otherTeam)
    const crossOrg = direct(admin, foreign, otherOrg)
    const invalidPeer = direct(admin, foreign)
    const teamConversation = { _id: id(), organizationId: organization._id, type: "team", teamId: team }
    const conversations = [adminPair, mixed, sameTeam, crossTeam, crossOrg, invalidPeer, teamConversation]
    const messages = []
    const revoked = new Set()
    for (const [model, rows] of [[Conversation, conversations], [Message, messages]]) {
        t.mock.method(model.Query.prototype, "exec", async function () {
            let results = rows.filter(row => matches(row, this.getFilter()))
            if (this.op === "countDocuments") return results.length
            const { sort, limit } = this.getOptions()
            if (sort) results.sort((a, b) => sort.createdAt * (a.createdAt - b.createdAt))
            if (limit) results = results.slice(0, limit)
            return this.op === "findOne" ? results[0] ?? null : results
        })
    }
    t.mock.method(User, "findById", userId => {
        const user = users.find(row => same(row._id, userId))
        const org = [organization, otherOrg].find(row => same(row._id, user?.organizationId))
        return {
            select() { return this },
            async lean() { return user },
            async populate() { return user && { ...user, organizationId: org } },
            then(resolve, reject) {
                return Promise.resolve(user && { ...user, async populate() { this.organizationId = org } })
                    .then(resolve, reject)
            }
        }
    })
    t.mock.method(User, "findOne", scope => {
        const user = users.find(row => matches(row, scope))
        return {
            select() { return this },
            async lean() { return user ?? null },
            then(resolve, reject) {
                return Promise.resolve(user && { ...user, async save() { user.isActive = this.isActive } })
                    .then(resolve, reject)
            }
        }
    })
    t.mock.method(require("../src/Models/Team.schema").Team, "findOne", () => ({
        select() { return this },
        async lean() { return { _id: team, name: "Fixture", isActive: true } }
    }))
    t.mock.method(ConversationReadState, "findOne", () => ({ lean: async () => null }))
    t.mock.method(RevokedSession, "exists", async ({ sessionId }) => revoked.has(sessionId))
    t.mock.method(RevokedSession, "updateOne", async ({ sessionId }) => { revoked.add(sessionId) })
    t.mock.method(Organization, "findByIdAndUpdate", async (_, changes) => Object.assign(organization, changes))
    t.mock.method(Message, "init", async () => Message)
    let failWrite = false
    let holdCommit
    t.mock.method(Message.prototype, "save", async function ({ session }) {
        await this.validate()
        if (failWrite) throw new Error("private database fixture")
        session.message = this.toObject()
        return this
    })
    t.mock.method(Conversation, "updateOne", async (scope, update, { session }) => {
        session.conversation = conversations.find(row => matches(row, scope))
        session.activityAt = update.$max.lastMessageAt
        return { matchedCount: session.conversation ? 1 : 0 }
    })
    t.mock.method(mongoose.connection, "transaction", async work => {
        const session = {}
        const result = await work(session)
        if (holdCommit) await holdCommit()
        messages.push(session.message)
        if (!session.conversation.lastMessageAt || session.conversation.lastMessageAt < session.activityAt) {
            session.conversation.lastMessageAt = session.activityAt
        }
        return result
    })

    const app = express()
    app.use(cookieParser(), express.json())
    app.use("/api/chat", ChatRouter)
    app.use("/api/auth", AuthRouter)
    app.use((error, req, res, next) => res.status(error.status ?? 500).json({ message: error.message }))
    const server = http.createServer(app)
    const origin = "http://localhost:5173"
    const io = initializeSocket(server, origin)
    app.locals.io = io
    const clients = []
    t.after(async () => {
        for (const client of clients) client.disconnect()
        await io.close()
    })
    server.listen(0, "127.0.0.1")
    await once(server, "listening")
    const url = "http://127.0.0.1:" + server.address().port
    const token = user => jwt.sign({ _id: user._id }, secret, { jwtid: randomUUID(), expiresIn: 60 })
    async function open(user) {
        const cookie = "token=" + token(user)
        const socket = connect(url, {
            autoConnect: false, reconnection: false, forceNew: true, transports: ["websocket"],
            extraHeaders: { origin, cookie }, timeout: 1500
        })
        clients.push(socket)
        const received = []
        socket.on("chat:message", message => received.push({ message, committed: messages.some(row => same(row._id, message._id)) }))
        const ready = new Promise((resolve, reject) => {
            socket.once("connect", resolve)
            socket.once("connect_error", reject)
        })
        socket.connect()
        await ready
        return { socket, cookie, received }
    }
    const send = (tab, payload) => tab.socket.timeout(2000).emitWithAck("chat:send", payload)
    const payload = (conversation, content = "  Fixture  ") => ({
        conversationId: String(conversation._id), content, clientMessageId: randomUUID()
    })
    const adminTab = await open(admin)
    const adminSecondTab = await open(admin)
    const employeeTab = await open(employee)
    const employeeSecondTab = await open(employee)
    const otherAdminTab = await open(otherAdmin)
    const foreignTab = await open(foreign)

    const first = payload(mixed)
    const deliveries = [adminTab, adminSecondTab, employeeTab, employeeSecondTab].map(tab =>
        once(tab.socket, "chat:message", { signal: AbortSignal.timeout(2000) }))
    const [saved, retry] = await Promise.all([send(adminTab, first), send(adminSecondTab, first)])
    await Promise.all(deliveries)
    assert.equal(saved.success, true)
    assert.deepEqual(retry, saved)
    assert.equal(saved.data.content, "Fixture")
    assert.ok(new Date(saved.data.createdAt) > previousActivity)
    assert.equal(mixed.lastMessageAt.toISOString(), saved.data.createdAt)
    assert.equal(saved.data.senderId, String(admin._id))
    assert.deepEqual(Object.keys(saved.data).sort(), ["_id", "clientMessageId", "content", "conversationId", "createdAt", "senderId"])
    assert.equal(messages.length, 1)
    for (const tab of [adminTab, adminSecondTab, employeeTab, employeeSecondTab]) {
        assert.deepEqual(tab.received, [{ message: saved.data, committed: true }])
    }
    assert.deepEqual(foreignTab.received, [])
    assert.equal((await send(adminTab, { ...first, content: "Different" })).code, "CONFLICT")

    const blockedSession = jwt.decode(employeeSecondTab.cookie.slice(6)).jti
    revoked.add(blockedSession)
    assert.equal((await send(employeeSecondTab, payload(mixed))).code, "UNAUTHENTICATED")
    const expiredSocket = io.sockets.sockets.get(otherAdminTab.socket.id)
    expiredSocket.data.expiresAt = Date.now() - 1
    assert.equal((await send(otherAdminTab, payload(adminPair))).code, "UNAUTHENTICATED")
    expiredSocket.data.expiresAt = Date.now() + 60000
    for (const [tab, conversation] of [[adminTab, adminPair], [employeeTab, mixed], [employeeTab, sameTeam], [employeeTab, crossTeam]]) {
        assert.equal((await send(tab, payload(conversation))).success, true)
    }
    assert.equal(employeeSecondTab.received.length, 1)
    const offline = await open(otherTeam)
    const history = await fetch(url + "/api/chat/conversations/" + crossTeam._id + "/messages", {
        headers: { cookie: offline.cookie }
    })
    assert.equal((await history.json()).data[0].content, "Fixture")
    const unread = await fetch(url + "/api/chat/unread-counts", { headers: { cookie: offline.cookie } })
    assert.deepEqual(await unread.json(), { data: { total: 1 } })

    for (const conversation of [crossOrg, invalidPeer, direct(employee, foreign)]) {
        assert.equal((await send(adminTab, payload(conversation))).code, "CONVERSATION_NOT_FOUND")
    }
    assert.equal((await send(employeeTab, payload(adminPair))).code, "CONVERSATION_NOT_FOUND")
    assert.equal((await send(adminTab, payload(teamConversation))).code, "CONFLICT")
    otherAdmin.isActive = false
    assert.equal((await send(adminTab, payload(adminPair))).code, "CONFLICT")
    otherAdmin.isActive = true
    for (const invalid of [null, [], { ...first, senderId: "spoof" }, { ...first, conversationId: "bad" },
        { ...first, clientMessageId: "bad" }, { ...first, content: "   " }, { ...first, content: "x".repeat(2001) }]) {
        assert.equal((await send(adminTab, invalid)).code, "INVALID_MESSAGE")
    }
    const beforeFailure = messages.length
    adminTab.socket.emit("chat:send", payload(mixed))
    failWrite = true
    assert.deepEqual(await send(adminTab, payload(mixed)), {
        success: false, code: "SEND_FAILED", message: "Could not send message. Try again."
    })
    failWrite = false
    assert.equal(messages.length, beforeFailure)
    assert.ok(adminTab.received.every(row => row.committed))

    const response = { status() { return this }, json() { return this }, clearCookie() { return this } }
    const logout = AuthRouter.stack.find(layer => layer.route?.path === "/logout").route.stack[0].handle
    async function racePermissionChange(change, check, tab = adminTab) {
        let release
        let entered
        const waiting = new Promise(resolve => { entered = resolve })
        const barrier = new Promise(resolve => { release = resolve })
        holdCommit = () => { entered(); return barrier }
        const count = messages.length
        const sending = send(tab, payload(mixed))
        await Promise.race([waiting, sending.then(() => { throw new Error("Send finished before the fixture held its commit") })])
        const changing = change()
        try {
            await nextTurn()
            assert.equal(messages.length, count)
            check()
        } finally {
            holdCommit = undefined
            release()
        }
        assert.equal((await sending).success, true)
        await changing
        assert.equal(messages.length, count + 1)
    }
    await racePermissionChange(
        () => logout({ app, cookies: { token: adminSecondTab.cookie.slice(6) } }, response),
        () => assert.equal(revoked.size, 1)
    )
    await racePermissionChange(
        () => deleteEmployee({ app, user: { organizationId: organization }, params: { employeeId: employee._id } }, response),
        () => assert.equal(employee.isActive, true)
    )
    assert.equal((await send(adminTab, payload(mixed))).code, "CONFLICT")
    employee.isActive = true
    await racePermissionChange(
        () => updateOrg({ app, params: { id: organization._id }, body: { name: "Fixture", isActive: false } }, response),
        () => assert.equal(organization.isActive, true)
    )
    assert.equal(organization.isActive, false)
    assert.ok(foreignTab.socket.connected)

    const foreignPeer = makeUser("employee", otherOrg)
    users.push(foreignPeer)
    const rateConversation = direct(foreign, foreignPeer, otherOrg)
    conversations.push(rateConversation)
    const foreignSecondTab = await open(foreign)
    const retried = payload(rateConversation)
    for (let index = 0; index < 20; index++) {
        assert.equal((await send(index % 2 ? foreignTab : foreignSecondTab, retried)).success, true)
    }
    assert.equal((await send(foreignSecondTab, retried)).code, "RATE_LIMITED")
    assert.equal(messages.filter(row => same(row.conversationId, rateConversation._id)).length, 1)
})
