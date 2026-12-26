const assert = require("node:assert/strict")
const { spawn } = require("node:child_process")
const { randomUUID } = require("node:crypto")
const fs = require("node:fs/promises")
const net = require("node:net")
const os = require("node:os")
const path = require("node:path")
const { once } = require("node:events")
const { setTimeout: delay } = require("node:timers/promises")
const test = require("node:test")
const bcrypt = require("bcrypt")
const jwt = require("jsonwebtoken")
const mongoose = require("mongoose")
const { io } = require("socket.io-client")
const { User } = require("../src/Models/User.schema")
const { Organization } = require("../src/Models/Organization.schema")
const { Task } = require("../src/Models/Task.schema")
const { Team } = require("../src/Models/Team.schema")
const { Conversation } = require("../src/Models/Conversation.schema")
const { Message } = require("../src/Models/Message.schema")
const { ConversationReadState } = require("../src/Models/ConversationReadState.schema")
const { RevokedSession } = require("../src/Models/RevokedSession.schema")
const { verifyPermissionOrder } = require("../scripts/permissionOrder")
const { browserSmoke } = require("../scripts/browserSmoke")
const { establishChatBoundaries } = require("../scripts/establishChatBoundaries")

async function freePort() {
    const server = net.createServer().listen(0, "127.0.0.1")
    await once(server, "listening")
    const { port } = server.address()
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()))
    return port
}

async function until(check, label) {
    let lastError
    for (let attempt = 0; attempt < 80; attempt++) {
        try {
            if (await check()) return
        } catch (error) {
            lastError = error
        }
        await delay(250)
    }
    assert.fail(label + (lastError ? " (" + lastError.name + ": " + lastError.message + ")" : ""))
}

async function stop(child) {
    if (!child?.pid || child.exitCode !== null || child.signalCode !== null) return
    const exited = once(child, "exit")
    child.kill()
    await exited
}

test("real MongoDB, HTTP, Socket.IO and legacy rollout", {
    skip: !process.env.CREWDESK_TEST_MONGOD, timeout: 180000
}, async t => {
    const executable = process.env.CREWDESK_TEST_MONGOD
    assert.ok(path.isAbsolute(executable))
    await fs.access(executable)
    const temporaryRoot = await fs.realpath(os.tmpdir())
    const directory = await fs.mkdtemp(path.join(temporaryRoot, "crewdesk-v1-"))
    const database = "crewdesk_" + randomUUID().replace(/-/g, "")
    const replicaSet = database
    const secret = randomUUID()
    const password = randomUUID()
    const apiPort = await freePort()
    const protocol = process.env.CREWDESK_TEST_OPENSSL && process.env.CREWDESK_TEST_BROWSER ? "https" : "http"
    const frontendPort = protocol === "https" ? await freePort() : apiPort
    const origin = protocol + "://127.0.0.1:" + frontendPort
    const sockets = []
    let mongod, backend, bootstrap
    try {
        const port = await freePort()
        await fs.mkdir(path.join(directory, "db"))
        mongod = spawn(executable, ["--bind_ip", "127.0.0.1", "--port", String(port),
            "--dbpath", path.join(directory, "db"), "--replSet", replicaSet,
            "--setParameter", "ttlMonitorSleepSecs=1", "--logpath", path.join(directory, "mongo.log")
        ], { stdio: "ignore", windowsHide: true })
        await once(mongod, "spawn")
        const address = "127.0.0.1:" + port
        bootstrap = new mongoose.mongo.MongoClient("mongodb://" + address + "/?directConnection=true",
            { serverSelectionTimeoutMS: 5000 })
        const admin = bootstrap.db("admin")
        await until(async () => {
            const log = await fs.readFile(path.join(directory, "mongo.log"), "utf8")
            return log.includes('"msg":"mongod startup complete"') &&
                Number(await fs.readFile(path.join(directory, "db", "mongod.lock"), "utf8")) === mongod.pid
        }, "Temporary mongod process did not finish starting")
        const options = await admin.command({ getCmdLineOpts: 1 })
        assert.equal(options.parsed.storage.dbPath, path.join(directory, "db"))
        assert.equal(options.parsed.replication.replSet, replicaSet)
        await admin.command({ replSetInitiate: { _id: replicaSet, members: [{ _id: 0, host: address }] } })
        await until(async () => {
            const hello = await admin.command({ hello: 1 })
            return hello.isWritablePrimary && hello.setName === replicaSet
        }, "Temporary replica set did not become primary")
        const dbUrl = "mongodb://" + address + "/" + database + "?replicaSet=" + replicaSet + "&directConnection=true"
        await mongoose.connect(dbUrl)
        assert.equal(mongoose.connection.name, database)
        assert.equal((await mongoose.connection.db.admin().command({ hello: 1 })).setName, replicaSet)

        const hash = await bcrypt.hash(password, 4)
        const addUser = (name, role, organizationId, teamId, teamJoinedAt, isActive = true) =>
            User.create({ name, role, email: name.toLowerCase().replaceAll(" ", "-") + "@example.test", password: hash,
                organizationId, teamId, teamJoinedAt, isActive })
        const owner = await addUser("Owner", "owner")
        const [org, otherOrg] = await Organization.create([
            { name: "First org", createdBy: owner._id }, { name: "Second org", createdBy: owner._id }
        ])
        const sender = await addUser("Sender", "admin", org._id)
        const recipient = await addUser("Recipient", "admin", org._id)
        const outsider = await addUser("Outsider", "admin", otherOrg._id)
        const [team, inactiveTeam] = await Team.create([
            { name: "First team", organizationId: org._id, adminId: sender._id },
            { name: "Inactive team", organizationId: org._id, adminId: sender._id, isActive: false }
        ])
        const employee = await addUser("Employee", "employee", org._id, team._id, new Date(0))
        const legacy = await addUser("Legacy", "employee", org._id, team._id)
        const inactive = await addUser("Inactive", "employee", org._id, team._id, new Date(0), false)
        const base = "http://127.0.0.1:" + apiPort
        backend = spawn(process.execPath, ["--require", path.join(__dirname, "../scripts/testChatLock.js"),
            path.join(__dirname, "../src/app.js")], {
            cwd: directory, stdio: ["ignore", "ignore", "ignore", "ipc"], windowsHide: true,
            env: { ...process.env, DB_URL: dbUrl, JWT_SECRET: secret, PORT: String(apiPort),
                NODE_ENV: "production", FRONTEND_ORIGIN: origin, TRUST_PROXY: "" }
        })
        await once(backend, "spawn")

        async function request(route, { method = "GET", cookie, body, requestOrigin = origin } = {}) {
            const headers = { Origin: requestOrigin }
            if (cookie) headers.Cookie = cookie
            if (body !== undefined) headers["Content-Type"] = "application/json"
            return fetch(base + "/api" + route, { method, headers, body: JSON.stringify(body),
                signal: AbortSignal.timeout(5000) })
        }
        await until(async () => (await request("/auth/me")).status === 400, "Backend did not become ready")

        const indexPath = path.join(__dirname, "../../frontend/dist/index.html")
        const indexHtml = await fs.readFile(indexPath).catch(error => {
            if (error.code !== "ENOENT") throw error
            return null
        })
        await t.test("Express serves the React build and keeps API, socket and asset requests separate", {
            skip: indexHtml === null && "Build the frontend to test production static serving"
        }, async () => {
            for (const route of ["/", "/owner/administrators", "/admin/messages", "/employee/tasks"]) {
                const response = await fetch(base + route)
                assert.equal(response.status, 200, route)
                assert.match(response.headers.get("content-type"), /^text\/html/)
                assert.deepEqual(Buffer.from(await response.arrayBuffer()), indexHtml)
            }
            const asset = indexHtml.toString("utf8").match(/<script[^>]+src="(\/assets\/[^"]+\.js)"/)?.[1]
            assert.ok(asset, "The built HTML must reference its JavaScript bundle")
            const script = await fetch(base + asset)
            assert.equal(script.status, 200)
            assert.match(script.headers.get("content-type"), /javascript/)
            assert.deepEqual(Buffer.from(await script.arrayBuffer()),
                await fs.readFile(path.join(path.dirname(indexPath), asset.slice(1))))

            const api = await request("/auth/me")
            assert.equal(api.status, 400)
            assert.match(api.headers.get("content-type"), /^application\/json/)
            for (const route of ["/api/unknown", "/socket.io", "/assets/missing", "/missing.js", "/missing.js/"]) {
                const response = await fetch(base + route)
                assert.equal(response.status, 404, route)
                assert.doesNotMatch(await response.text(), /<div id="root">/, route)
            }
            const invalidHandshake = await fetch(base + "/socket.io/", { headers: { Origin: origin } })
            assert.equal(invalidHandshake.status, 400)
            assert.match(invalidHandshake.headers.get("content-type"), /^application\/json/)
        })
        async function login(user, status = 200, suppliedPassword = password) {
            const response = await request("/auth/login", { method: "POST", body: {
                email: user.email, password: suppliedPassword
            } })
            assert.equal(response.status, status)
            const header = response.headers.get("set-cookie")
            if (status !== 200) {
                assert.equal(header, null)
                return
            }
            assert.match(header, /; HttpOnly/)
            assert.match(header, /; Secure/)
            assert.match(header, /; SameSite=Strict/)
            assert.equal((await response.json()).token, undefined)
            return header.split(";")[0]
        }
        function socket(cookie) {
            const client = io(base, { transports: ["websocket"], reconnection: false, timeout: 3000,
                extraHeaders: { Cookie: cookie, Origin: origin } })
            sockets.push(client)
            return client
        }

        const ownerCookie = await login(owner)
        const senderCookie = await login(sender)
        const separateCookie = await login(sender)
        const recipientCookie = await login(recipient)
        const outsiderCookie = await login(outsider)
        const employeeCookie = await login(employee)
        const legacyCookie = await login(legacy)
        await login(inactive, 403)
        await login(sender, 400, "incorrect")
        for (const [cookie, role] of [[ownerCookie, "owner"], [senderCookie, "admin"], [employeeCookie, "employee"]]) {
            assert.equal((await (await request("/auth/me", { cookie })).json()).data.role, role)
        }
        for (const options of [{}, { expiresIn: -1, jwtid: randomUUID() }]) {
            const token = jwt.sign({ _id: sender._id }, secret, options)
            assert.equal((await request("/auth/me", { cookie: "token=" + token })).status, 401)
        }
        assert.equal((await request("/chat/contacts", { cookie: ownerCookie })).status, 403)
        assert.equal((await request("/auth/logout", {
            method: "POST", cookie: senderCookie, requestOrigin: "https://untrusted.example"
        })).status, 403)
        assert.equal((await request("/auth/login", { method: "POST", body: { email: "x".repeat(33000) } })).status, 413)
        await once(socket(ownerCookie), "connect_error", { signal: AbortSignal.timeout(5000) })

        const direct = cookie => request("/chat/conversations/direct", {
            method: "POST", cookie, body: { contactId: String(recipient._id) }
        })
        const attempts = await Promise.all(Array.from({ length: 6 }, () => direct(senderCookie)))
        const directIds = await Promise.all(attempts.map(async response => {
            assert.equal(response.status, 200)
            return (await response.json()).data._id
        }))
        assert.equal(new Set(directIds).size, 1)
        assert.equal(await Conversation.countDocuments({ type: "direct" }), 1)
        const conversationId = directIds[0]
        assert.equal((await direct(outsiderCookie)).status, 404)
        assert.equal((await request("/chat/conversations/" + conversationId + "/messages",
            { cookie: employeeCookie })).status, 404)

        const lists = await Promise.all(Array.from({ length: 6 }, () =>
            request("/chat/conversations/teams", { cookie: senderCookie })))
        assert.ok(lists.every(response => response.status === 200))
        assert.equal(await Conversation.countDocuments({ type: "team" }), 2)
        const teamConversation = await Conversation.findOne({ teamId: team._id })
        assert.ok(await Conversation.exists({ teamId: inactiveTeam._id }))
        const future = new Date(Date.now() + 60000)
        const historic = await Message.create({ organizationId: org._id, conversationId: teamConversation._id,
            senderId: sender._id, content: "Before rollout", clientMessageId: randomUUID(), createdAt: future })
        const teamHistory = "/chat/conversations/" + teamConversation._id + "/messages"
        const beforeRollout = await request(teamHistory, { cookie: legacyCookie })
        assert.ok(beforeRollout.status === 403 || beforeRollout.status === 404)
        assert.deepEqual(await establishChatBoundaries(), { eligible: 1, skipped: 0, updated: 0 })
        assert.equal((await User.findById(legacy._id)).teamJoinedAt, undefined)
        assert.deepEqual(await establishChatBoundaries({ apply: true }), { eligible: 1, skipped: 0, updated: 1 })
        assert.equal(+(await User.findById(legacy._id)).teamJoinedAt, +historic.createdAt)
        assert.equal(+(await User.findById(employee._id)).teamJoinedAt, 0)
        assert.deepEqual(await establishChatBoundaries({ apply: true }), { eligible: 0, skipped: 0, updated: 0 })
        const history = await request(teamHistory, { cookie: legacyCookie })
        assert.equal(history.status, 200)
        assert.deepEqual((await history.json()).data, [])
        t.diagnostic("Real HTTP auth and tenant checks, unique conversations, and rollout passed")

        const cookieFor = user => "token=" + jwt.sign({ _id: user._id }, secret, { expiresIn: 600, jwtid: randomUUID() })
        if (process.env.CREWDESK_TEST_BROWSER) {
            const browserTask = await Task.create({ title: "Phase10B Assigned", description: "Browser employee details",
                organizationId: org._id, createdBy: sender._id, assignedTo: employee._id, teamId: team._id })
            const batchSenders = []
            for (let index = 0; index < 9; index++) {
                const user = await addUser("Recovery " + index, "admin", org._id)
                const client = socket(cookieFor(user))
                await once(client, "connect", { signal: AbortSignal.timeout(5000) })
                batchSenders.push(client)
            }
            let sent = 0
            const browserDestination = await Team.create({ name: "Browser destination", organizationId: org._id, adminId: sender._id })
            const separateEmployeeCookie = cookieFor(employee)
            const recipientClient = socket(recipientCookie)
            await once(recipientClient, "connect", { signal: AbortSignal.timeout(5000) })
            const employeeDirect = { type: "direct", organizationId: org._id, $or: [
                { participantAId: employee._id, participantBId: recipient._id },
                { participantAId: recipient._id, participantBId: employee._id }
            ] }
            const recovery = {
                conversationId: String(teamConversation._id),
                async control(command, expected, content) {
                    const response = once(backend, "message", { signal: AbortSignal.timeout(5000) })
                    backend.send({ command, userId: String(employee._id), content })
                    assert.equal((await response)[0], expected)
                },
                async send(contents) {
                    for (const content of contents) {
                        const client = batchSenders[Math.floor(sent++ / 18)]
                        const result = await client.timeout(5000).emitWithAck("chat:send", {
                            conversationId: this.conversationId, content, clientMessageId: randomUUID()
                        })
                        assert.equal(result.success, true)
                    }
                },
                async savedId(content) {
                    const scope = { organizationId: org._id, conversationId: teamConversation._id, content }
                    let messages
                    await until(async () => (messages = await Message.find(scope)).length > 0, "Browser message was not persisted")
                    assert.equal(messages.length, 1)
                    return messages[0].clientMessageId
                },
                async socketCount() {
                    const response = once(backend, "message", { signal: AbortSignal.timeout(5000) })
                    backend.send({ command: "socketCount", userId: String(employee._id) })
                    return (await response)[0]
                },
                async unread() {
                    const response = await request("/chat/unread-counts", { cookie: separateEmployeeCookie })
                    assert.equal(response.status, 200)
                    return (await response.json()).data.total
                },
                async sendDirect(clientMessageId = randomUUID()) {
                    const chat = await Conversation.findOne(employeeDirect)
                    const result = await recipientClient.timeout(5000).emitWithAck("chat:send", {
                        conversationId: String(chat._id), content: "Phase10B tabs", clientMessageId
                    })
                    assert.equal(result.success, true)
                    return clientMessageId
                },
                async savedDirect() {
                    await until(() => Message.exists({ organizationId: org._id, senderId: employee._id,
                        content: "Phase10B own message" }), "Employee's direct browser message did not persist")
                },
                async checkSeparateSession() {
                    assert.equal((await request("/auth/me", { cookie: separateEmployeeCookie })).status, 200)
                },
                async transfer() {
                    const response = await request("/admin/employees/" + employee._id,
                        { method: "PATCH", cookie: senderCookie, body: { teamId: String(browserDestination._id) } })
                    assert.equal(response.status, 200)
                }
            }
            await browserSmoke({ directory, origin, frontendPort, api: base, password, until, stop, recovery, users: [
                [owner, 1440, "/owner/administrators"],
                [sender, 768, "/admin/messages"],
                [employee, 375, "/employee/messages"]
            ] })
            await Task.deleteOne({ _id: browserTask._id })
            for (const client of batchSenders) client.disconnect()
            recipientClient.disconnect()
            await Message.deleteMany({ organizationId: org._id, content: { $in: ["Phase10B tabs", "Phase10B own message"] } })
            await User.updateOne({ _id: employee._id }, { teamId: team._id, teamJoinedAt: new Date(0) })
            await Message.deleteMany({ organizationId: org._id, conversationId: teamConversation._id, content: /^Phase10B / })
            await ConversationReadState.deleteMany({ organizationId: org._id, conversationId: teamConversation._id, userId: employee._id })
            await Team.deleteOne({ _id: browserDestination._id })
            if (!process.env.CREWDESK_TEST_SKIP_RECOVERY) {
                t.diagnostic("Chrome recovered 35 and 105 messages with live overlap, switched threads during recovery, retried a lost acknowledgement, removed former team history, and synchronized unread state and logout across two tabs")
            }
            if (!process.env.CREWDESK_TEST_SKIP_MUTATIONS) {
                t.diagnostic("Chrome owner, administrator and employee dashboard mutations, validation, refresh, modal focus, loading, error, retry and empty-state checks passed")
            }
            if (protocol === "https") t.diagnostic("Chrome REST and WebSocket workflows passed through the local HTTPS proxy")
            assert.equal(await Message.countDocuments({ organizationId: org._id, senderId: employee._id,
                content: "Browser fixture message" }), 1)
            t.diagnostic("Chrome role login, sidebar navigation, refresh, read-only team chat, contact search, message send and logout passed")
        }

        const [sendSocket, secondTab, separateSession, receiveSocket, unrelated] =
            [senderCookie, senderCookie, separateCookie, recipientCookie, outsiderCookie].map(socket)
        await Promise.all([sendSocket, secondTab, separateSession, receiveSocket, unrelated]
            .map(client => once(client, "connect")))
        let unrelatedEvents = 0
        unrelated.on("chat:message", () => unrelatedEvents++)
        const delivered = once(receiveSocket, "chat:message")
        const deliveredToTab = once(secondTab, "chat:message")
        const payload = { conversationId, content: "Isolated message", clientMessageId: randomUUID() }
        const send = (client, data) => client.timeout(5000).emitWithAck("chat:send", data)
        const replies = await Promise.all([send(sendSocket, payload), send(secondTab, payload)])
        assert.ok(replies.every(reply => reply.success))
        assert.equal(await Message.countDocuments({ conversationId }), 1)
        const message = await Message.findOne({ conversationId })
        assert.equal(String((await delivered)[0]._id), String(message._id))
        assert.equal(String((await deliveredToTab)[0]._id), String(message._id))
        assert.ok((await Conversation.findById(conversationId)).lastMessageAt)
        assert.equal((await send(sendSocket, { ...payload, content: "Changed content" })).success, false)
        assert.equal(unrelatedEvents, 0)

        const conversationCollection = Conversation.collection.collectionName
        await mongoose.connection.db.command({ collMod: conversationCollection,
            validator: { lastMessageAt: { $exists: false } } })
        try {
            const failed = await send(sendSocket, { ...payload, clientMessageId: randomUUID() })
            assert.equal(failed.success, false)
            assert.equal(await Message.countDocuments({ conversationId }), 1)
            assert.equal(+(await Conversation.findById(conversationId)).lastMessageAt, +message.createdAt)
        } finally {
            await mongoose.connection.db.command({ collMod: conversationCollection, validator: {} })
        }
        const stateUpdates = await Promise.all(Array.from({ length: 5 }, () =>
            request("/chat/conversations/" + conversationId + "/read-state", {
                method: "PUT", cookie: recipientCookie, body: { messageId: String(message._id) }
            })))
        assert.ok(stateUpdates.every(response => response.status === 200))
        assert.equal(await ConversationReadState.countDocuments({ conversationId }), 1)
        for (const [model, count] of [[Conversation, 2], [Message, 1], [ConversationReadState, 1], [RevokedSession, 1]]) {
            const indexes = await model.collection.listIndexes().toArray()
            assert.equal(indexes.filter(index => index.unique).length, count)
        }
        const sessionIndexes = await RevokedSession.collection.listIndexes().toArray()
        assert.ok(sessionIndexes.some(index => index.key.expiresAt === 1 && index.expireAfterSeconds === 0))
        const expired = await RevokedSession.create({ sessionId: randomUUID(), expiresAt: new Date(0) })
        await until(async () => !await RevokedSession.exists({ _id: expired._id }), "TTL did not delete expired record")

        for (const [route, method, cookie, body] of [
            ["/owner", "POST", ownerCookie, { name: 123 }],
            ["/admin/teams", "POST", senderCookie, { name: 123 }],
            ["/admin/task/employee/" + employee._id, "POST", senderCookie, { title: 123 }],
            ["/admin/tasks/" + new mongoose.Types.ObjectId(), "PATCH", senderCookie, { title: 123 }]
        ]) {
            assert.equal((await request(route, { method, cookie, body })).status, 400, route)
        }
        const [destination, foreignTeam] = await Team.create([
            { name: "Destination", organizationId: org._id, adminId: sender._id },
            { name: "Foreign team", organizationId: otherOrg._id, adminId: outsider._id }
        ])
        const secondEmployee = await addUser("Second employee", "employee", org._id, team._id, new Date(0))
        const taskBody = { title: "Regression task", description: "Isolated task", status: "todo", priority: "high" }
        const createTask = await request("/admin/task/employee/" + employee._id, {
            method: "POST", cookie: senderCookie, body: taskBody
        })
        assert.equal(createTask.status, 201)
        const task = await Task.findOne({ title: taskBody.title, organizationId: org._id })
        const transfer = () => request("/admin/employees/" + employee._id, {
            method: "PATCH", cookie: senderCookie, body: { teamId: String(destination._id) }
        })
        assert.equal((await transfer()).status, 409)
        assert.equal(String((await User.findById(employee._id)).teamId), String(team._id))
        assert.equal((await request("/employee/tasks/" + task._id, { method: "PATCH", cookie: employeeCookie,
            body: { status: "completed" } })).status, 200)
        const employeeSocket = socket(employeeCookie)
        await once(employeeSocket, "connect")
        const teamDelivery = once(employeeSocket, "chat:message")
        const adminTeamDelivery = once(receiveSocket, "chat:message")
        const teamPayload = { conversationId: String(teamConversation._id), content: "Active team fixture",
            clientMessageId: randomUUID() }
        assert.equal((await send(sendSocket, teamPayload)).success, true)
        assert.equal((await teamDelivery)[0].content, teamPayload.content)
        assert.equal((await adminTeamDelivery)[0].content, teamPayload.content)
        assert.equal((await send(unrelated, teamPayload)).success, false)
        const inactiveConversation = await Conversation.findOne({ teamId: inactiveTeam._id })
        assert.equal((await send(sendSocket, { ...teamPayload, conversationId: String(inactiveConversation._id) })).success, false)
        const accessChanged = once(employeeSocket, "chat:access-changed")
        assert.equal((await transfer()).status, 200)
        await accessChanged
        assert.equal(String((await User.findById(employee._id)).teamId), String(destination._id))
        assert.equal(String((await Task.findById(task._id)).teamId), String(team._id))
        assert.equal((await request("/employee/tasks/" + task._id, { cookie: employeeCookie })).status, 200)
        const employeeTasks = await request("/employee/tasks?page=1&search=Regression&status=completed", {
            cookie: employeeCookie
        })
        assert.equal((await employeeTasks.json()).pagination.totalItems, 1)
        assert.equal((await request("/employee/tasks/" + task._id, { method: "PATCH", cookie: employeeCookie,
            body: { status: "todo" } })).status, 409)
        assert.equal((await request(teamHistory, { cookie: employeeCookie })).status, 404)
        assert.equal((await send(employeeSocket, teamPayload)).success, false)
        assert.equal((await request("/admin/teams/" + foreignTeam._id, { cookie: senderCookie })).status, 404)
        const foreignTask = await request("/admin/task/" + task._id, { cookie: outsiderCookie })
        assert.equal(foreignTask.status, 200)
        assert.equal((await foreignTask.json()).data, null)
        const reassign = await request("/admin/tasks/" + task._id, {
            method: "PATCH", cookie: senderCookie,
            body: { ...taskBody, status: "in-progress", teamId: String(team._id), assignedTo: String(secondEmployee._id) }
        })
        assert.equal(reassign.status, 200)
        assert.equal(String((await Task.findById(task._id)).assignedTo), String(secondEmployee._id))
        assert.equal((await request("/employee/tasks/" + task._id, { cookie: employeeCookie })).status, 404)
        assert.equal((await request("/admin/tasks/" + task._id, { method: "DELETE", cookie: outsiderCookie })).status, 404)
        assert.equal((await request("/admin/tasks/" + task._id, { method: "DELETE", cookie: senderCookie })).status, 200)
        assert.equal((await request("/admin/tasks/" + task._id, { method: "DELETE", cookie: senderCookie })).status, 404)
        for (const route of ["/analytics", "/owner?page=1&search=First", "/owner/admins?page=1",
            "/owner/" + org._id, "/owner/organization/" + org._id + "/admin?page=1"]) {
            assert.equal((await request(route, { cookie: ownerCookie })).status, 200, route)
        }
        assert.equal((await request("/owner", { cookie: employeeCookie })).status, 403)
        for (const route of ["/admin/teams?page=1&search=First", "/admin/employees?page=1&search=Employee",
            "/admin/tasks?page=1&status=completed"]) {
            assert.equal((await request(route, { cookie: senderCookie })).status, 200, route)
        }
        const employeeDisconnected = once(employeeSocket, "disconnect")
        assert.equal((await request("/admin/employees/" + employee._id, { method: "PATCH", cookie: senderCookie,
            body: { isActive: false } })).status, 200)
        await employeeDisconnected
        assert.equal((await request("/auth/me", { cookie: employeeCookie })).status, 403)
        t.diagnostic("Real task assignment, reassignment, transfer restrictions, historical tasks and account deactivation passed")
        const disconnections = Promise.all([sendSocket, secondTab].map(client => once(client, "disconnect")))
        assert.equal((await request("/auth/logout", { method: "POST", cookie: senderCookie })).status, 200)
        await disconnections
        assert.equal((await request("/auth/me", { cookie: senderCookie })).status, 401)
        assert.equal((await request("/auth/me", { cookie: separateCookie })).status, 200)
        assert.ok(separateSession.connected)
        const start = Date.now() + 1000
        const missed = await Message.insertMany(Array.from({ length: 125 }, (_, index) => ({
            organizationId: org._id, conversationId, senderId: sender._id, content: "Offline " + index,
            clientMessageId: randomUUID(), createdAt: new Date(start + index)
        })))
        let cursor = message.createdAt.toISOString() + "|" + message._id
        const recovered = []
        for (let page = 0; page < 5; page++) {
            const query = new URLSearchParams({ after: cursor, limit: "30" })
            const result = await request("/chat/conversations/" + conversationId + "/messages?" + query,
                { cookie: recipientCookie })
            assert.equal(result.status, 200)
            const { data, pagination } = await result.json()
            recovered.push(...data.map(record => record._id))
            if (!pagination.hasMore) break
            cursor = pagination.after
        }
        assert.deepEqual(recovered, missed.map(record => String(record._id)))
        const recipientUnread = await request("/chat/unread-counts", { cookie: recipientCookie })
        assert.ok((await recipientUnread.json()).data.total >= 125)
        const senderUnread = await request("/chat/unread-counts", { cookie: separateCookie })
        assert.equal((await senderUnread.json()).data.total, 0)

        const organizationDisconnections = Promise.all([separateSession, receiveSocket]
            .map(client => once(client, "disconnect", { signal: AbortSignal.timeout(5000) })))
        assert.equal((await request("/owner/" + org._id, { method: "PATCH", cookie: ownerCookie,
            body: { name: org.name, isActive: false } })).status, 200)
        await organizationDisconnections
        assert.equal((await request("/auth/me", { cookie: separateCookie })).status, 403)
        assert.ok(unrelated.connected)
        await login(sender, 403)
        t.diagnostic("Real cursor recovery across 125 missed messages, unread filtering and organization deactivation passed")
        // Use separately signed fixture sessions here so the login throttle remains part of the regular smoke test.
        const concurrencyEmployee = await addUser("Lock employee", "employee", org._id, team._id, new Date(0))
        await Organization.updateOne({ _id: org._id }, { isActive: true })
        await verifyPermissionOrder({ t, backend, request, socket, cookieFor, owner, sender, outsider,
            employee: concurrencyEmployee, team, destination, org, teamConversation })

        for (let attempt = 0; attempt < 20; attempt++) {
            const limited = await request("/auth/login", { method: "POST", body: {} })
            if (limited.status === 429) break
            assert.equal(limited.status, 400)
            assert.ok(attempt < 19, "Login attempt limit was not applied")
        }
        t.diagnostic("Real message transaction, forced rollback, read-state concurrency, TTL and multi-tab logout passed")
    } finally {
        for (const client of sockets) client.disconnect()
        await stop(backend)
        await mongoose.disconnect()
        await bootstrap?.close()
        await stop(mongod)
        const resolved = await fs.realpath(directory)
        assert.equal(path.dirname(resolved), temporaryRoot)
        assert.ok(path.basename(resolved).startsWith("crewdesk-v1-"))
        await fs.rm(resolved, { recursive: true, force: true, maxRetries: 5 })
    }
})
