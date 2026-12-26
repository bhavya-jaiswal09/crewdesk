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
const { Team } = require("../src/Models/Team.schema")
const { Task } = require("../src/Models/Task.schema")
const { AuthRouter } = require("../src/Routes/auth.routes")
const { ChatRouter } = require("../src/Routes/chat.routes")
const { initializeSocket } = require("../src/Sockets/chat.socket")
const { deleteEmployee, updateEmployee, updateTeam } = require("../src/Controllers/admin.controller")
const { updateOrg } = require("../src/Controllers/owner.controller")

const id = () => new mongoose.Types.ObjectId()
const same = (a, b) => String(a) === String(b)

function matches(row, filter) {
    return Object.entries(filter).every(([key, value]) => {
        if (key === "$or") return value.some(part => matches(row, part))
        if (value.$in) return value.$in.some(item => same(row[key], item))
        if (value.$ne !== undefined) return !same(row[key], value.$ne)
        if (value.$type === "date") return row[key] instanceof Date
        if (value.$gt !== undefined) return row[key] > value.$gt
        if (value.$lt !== undefined) return row[key] < value.$lt
        return same(row[key], value)
    })
}

test("direct and team messages authorize, commit, deduplicate and deliver over real sockets with simulated storage", async t => {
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
        _id: id(), role, organizationId: org._id, teamId, name: role, isActive: true,
        teamJoinedAt: new Date(0)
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
    const destinationGroup = { ...teamConversation, _id: id(), teamId: otherTeam.teamId }
    const foreignGroup = { ...teamConversation, _id: id(), organizationId: otherOrg._id, teamId: id() }
    const teams = [teamConversation, destinationGroup, foreignGroup].map(group => ({
        _id: group.teamId, organizationId: group.organizationId, name: "Fixture", isActive: true
    }))
    const conversations = [adminPair, mixed, sameTeam, crossTeam, crossOrg, invalidPeer, teamConversation,
        destinationGroup, foreignGroup]
    const messages = []
    const readStates = []
    const revoked = new Set()
    for (const [model, rows] of [[Conversation, conversations], [Message, messages]]) {
        t.mock.method(model.Query.prototype, "exec", async function () {
            let results = rows.filter(row => matches(row, this.getFilter()))
            if (this.op === "countDocuments") return results.length
            const { sort, limit } = this.getOptions()
            if (sort) results.sort((a, b) => {
                for (const [field, direction] of Object.entries(sort)) {
                    if (a[field] < b[field]) return -direction
                    if (a[field] > b[field]) return direction
                }
                return 0
            })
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
        const candidates = users.filter(row => matches(row, scope))
        return {
            select() { return this },
            sort() { candidates.sort((a, b) => b.teamJoinedAt - a.teamJoinedAt); return this },
            async lean() { return candidates[0] ?? null },
            then(resolve, reject) {
                const user = candidates[0]
                return Promise.resolve(user && { ...user, async save() { user.isActive = this.isActive } })
                    .then(resolve, reject)
            }
        }
    })
    t.mock.method(User, "find", scope => ({
        select() { return this },
        async lean() { return users.filter(user => matches(user, scope)) }
    }))
    t.mock.method(Team, "findOne", scope => ({
        select() { return this },
        async lean() { return teams.find(row => matches(row, scope)) }
    }))
    t.mock.method(Team, "findOneAndUpdate", async (scope, fields) => {
        const row = teams.find(team => matches(team, scope))
        return fields.$set ? Object.assign(row, fields.$set) : row
    })
    t.mock.method(User, "findOneAndUpdate", async (scope, fields, { session }) => {
        const user = users.find(row => matches(row, scope))
        if (fields.$inc) return user
        session.employee = user
        session.employeeChanges = fields
        return { ...user, ...fields }
    })
    t.mock.method(Task, "exists", () => ({ session: async () => null }))
    t.mock.method(ConversationReadState, "findOne", scope => ({
        lean: async () => readStates.find(row => matches(row, scope)) ?? null
    }))
    t.mock.method(ConversationReadState, "findOneAndUpdate", () => ({ lean: async () => null }))
    t.mock.method(ConversationReadState, "init", async () => ConversationReadState)
    t.mock.method(ConversationReadState, "create", async state => {
        readStates.push(state)
        return state
    })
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
        if (session.message) {
            if (holdCommit) await holdCommit()
            messages.push(session.message)
            if (!session.conversation.lastMessageAt || session.conversation.lastMessageAt < session.activityAt) {
                session.conversation.lastMessageAt = session.activityAt
            }
        }
        if (session.employee) Object.assign(session.employee, session.employeeChanges)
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
    assert.deepEqual(Object.keys(saved.data).sort(), ["_id", "clientMessageId", "content", "conversationId", "createdAt", "senderId", "senderName"])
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
    async function racePermissionChange(change, check, tab = adminTab, conversation = mixed) {
        let release
        let entered
        const waiting = new Promise(resolve => { entered = resolve })
        const barrier = new Promise(resolve => { release = resolve })
        holdCommit = () => { entered(); return barrier }
        const count = messages.length
        const sending = send(tab, payload(conversation))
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
        const sent = await sending
        assert.equal(sent.success, true)
        await changing
        assert.equal(messages.length, count + 1)
        return sent.data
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

    organization.isActive = true
    const groupAdmin = await open(admin)
    const observerAdmin = await open(otherAdmin)
    const member = await open(employee)
    const memberSecondTab = await open(employee)
    const otherTeamTab = await open(otherTeam)
    const inactiveMember = makeFixtureUser("employee")
    const inactiveTab = await open(inactiveMember)
    const legacy = makeFixtureUser("employee")
    legacy.teamJoinedAt = undefined
    const legacyTab = await open(legacy)
    function makeFixtureUser(role) {
        const user = makeUser(role)
        users.push(user)
        return user
    }
    inactiveMember.isActive = false
    teammate.teamJoinedAt = new Date(Date.now() + 10000)
    const groupPayload = payload(teamConversation, "Team history")
    const groupDeliveries = [groupAdmin, observerAdmin, member, memberSecondTab].map(tab =>
        once(tab.socket, "chat:message", { signal: AbortSignal.timeout(2000) }))
    const [firstGroup, teamRetry] = await Promise.all([send(member, groupPayload), send(memberSecondTab, groupPayload)])
    await Promise.all(groupDeliveries)
    assert.equal(firstGroup.success, true)
    assert.equal(Date.parse(firstGroup.data.createdAt), teammate.teamJoinedAt.getTime() + 1)
    assert.deepEqual(teamRetry, firstGroup)
    for (const tab of [groupAdmin, observerAdmin, member, memberSecondTab]) {
        assert.equal(tab.received.filter(row => same(row.message._id, firstGroup.data._id)).length, 1)
    }
    for (const tab of [otherTeamTab, inactiveTab, legacyTab]) {
        assert.deepEqual(tab.received, [])
    }
    assert.equal((await send(member, payload(destinationGroup))).code, "CONVERSATION_NOT_FOUND")
    assert.equal((await send(legacyTab, payload(teamConversation))).code, "CONVERSATION_NOT_FOUND")
    assert.equal((await send(groupAdmin, payload(foreignGroup))).code, "CONVERSATION_NOT_FOUND")
    assert.equal((await send(inactiveTab, payload(teamConversation))).code, "FORBIDDEN")
    revoked.add(jwt.decode(memberSecondTab.cookie.slice(6)).jti)
    assert.equal((await send(memberSecondTab, payload(teamConversation))).code, "UNAUTHENTICATED")
    const teammateTab = await open(teammate)
    const teammateHistory = await fetch(url + "/api/chat/conversations/" + teamConversation._id + "/messages", {
        headers: { cookie: teammateTab.cookie }
    })
    assert.ok((await teammateHistory.json()).data.some(message => same(message._id, firstGroup.data._id)))

    // Simulate a clock behind the last logical timestamp, including a transfer at that exact boundary.
    destinationGroup.lastMessageAt = new Date(Date.now() + 30000)
    const beforeJoin = await racePermissionChange(
        () => updateEmployee({
            app, user: { organizationId: organization }, params: { employeeId: String(employee._id) },
            body: { teamId: String(destinationGroup.teamId) }
        }, response),
        () => assert.ok(same(employee.teamId, team)),
        groupAdmin, destinationGroup
    )
    assert.equal(employee.teamJoinedAt.toISOString(), beforeJoin.createdAt)
    assert.equal(member.received.some(row => same(row.message._id, beforeJoin._id)), false)
    assert.equal((await send(member, payload(teamConversation))).code, "CONVERSATION_NOT_FOUND")
    const formerHistory = await fetch(url + "/api/chat/conversations/" + teamConversation._id + "/messages", {
        headers: { cookie: member.cookie }
    })
    assert.equal(formerHistory.status, 404)
    const chat = path => fetch(url + "/api/chat" + path, { headers: { cookie: member.cookie } }).then(res => res.json())
    const destinationPath = "/conversations/" + destinationGroup._id
    const emptySummary = (await chat("/conversations")).data.find(row => same(row._id, destinationGroup._id))
    assert.equal(emptySummary.preview, null)
    assert.equal(emptySummary.lastMessageAt, null)
    assert.equal(emptySummary.unreadCount, 0)
    assert.deepEqual((await chat(destinationPath + "/messages")).data, [])
    const viewingAdmin = await fetch(url + "/api/chat" + destinationPath + "/messages", {
        headers: { cookie: groupAdmin.cookie }
    })
    assert.deepEqual((await viewingAdmin.json()).data.map(row => row._id), [beforeJoin._id])
    const receivedAfterJoin = once(member.socket, "chat:message", { signal: AbortSignal.timeout(2000) })
    const afterJoin = await send(groupAdmin, payload(destinationGroup))
    assert.equal(afterJoin.success, true)
    assert.equal(Date.parse(afterJoin.data.createdAt), Date.parse(beforeJoin.createdAt) + 1)
    assert.equal((await receivedAfterJoin)[0]._id, afterJoin.data._id)
    assert.equal(memberSecondTab.received.length, 1)
    assert.deepEqual((await chat(destinationPath + "/messages?limit=1")).data.map(row => row._id), [afterJoin.data._id])
    const summary = (await chat("/conversations")).data.find(row => same(row._id, destinationGroup._id))
    assert.equal(summary.preview._id, afterJoin.data._id)
    assert.equal(summary.lastMessageAt, afterJoin.data.createdAt)
    assert.equal(summary.unreadCount, 1)
    const unreadBeforeRead = (await chat("/unread-counts")).data.total
    const markRead = messageId => fetch(url + "/api/chat" + destinationPath + "/read-state", {
        method: "PUT", headers: { cookie: member.cookie, "content-type": "application/json" },
        body: JSON.stringify({ messageId })
    })
    assert.equal((await markRead(beforeJoin._id)).status, 404)
    const anotherLogin = await open(employee)
    const readChange = once(anotherLogin.socket, "chat:unread-changed", { signal: AbortSignal.timeout(2000) })
    let unrelatedReadChange = false
    groupAdmin.socket.once("chat:unread-changed", () => { unrelatedReadChange = true })
    assert.equal((await markRead(afterJoin.data._id)).status, 200)
    assert.deepEqual(await readChange, [])
    assert.equal((await chat("/conversations")).data.find(row => same(row._id, destinationGroup._id)).unreadCount, 0)
    assert.equal((await chat("/unread-counts")).data.total, unreadBeforeRead - 1)
    assert.equal(unrelatedReadChange, false)

    await racePermissionChange(
        () => updateTeam({
            app, user: { organizationId: organization }, params: { id: String(destinationGroup.teamId) },
            body: { isActive: false }
        }, response),
        () => assert.equal(teams[1].isActive, true),
        groupAdmin, destinationGroup
    )
    assert.equal((await send(groupAdmin, payload(destinationGroup))).code, "CONFLICT")
    assert.equal((await chat(destinationPath + "/messages")).data.length, 2)

    const formerTeamMessage = await racePermissionChange(
        () => logout({ app, cookies: { token: teammateTab.cookie.slice(6) } }, response),
        () => assert.equal(revoked.has(jwt.decode(teammateTab.cookie.slice(6)).jti), false),
        groupAdmin, teamConversation
    )
    assert.equal(member.received.some(row => same(row.message._id, formerTeamMessage._id)), false)
    const failedGroupCount = messages.length
    failWrite = true
    assert.equal((await send(groupAdmin, payload(teamConversation))).code, "SEND_FAILED")
    failWrite = false
    assert.equal(messages.length, failedGroupCount)
    assert.ok(groupAdmin.received.every(row => row.committed))

    const foreignPeer = makeUser("employee", otherOrg)
    users.push(foreignPeer)
    const rateConversation = direct(foreign, foreignPeer, otherOrg)
    conversations.push(rateConversation)
    const foreignSecondTab = await open(foreign)
    const retried = payload(rateConversation)
    const groupRetry = payload(foreignGroup)
    for (let index = 0; index < 20; index++) {
        assert.equal((await send(index % 2 ? foreignTab : foreignSecondTab, index % 2 ? retried : groupRetry)).success, true)
    }
    assert.equal((await send(foreignSecondTab, retried)).code, "RATE_LIMITED")
    assert.equal(messages.filter(row => same(row.conversationId, rateConversation._id)).length, 1)
    assert.equal(messages.filter(row => same(row.conversationId, foreignGroup._id)).length, 1)
})
