const assert = require("node:assert/strict")
const { test } = require("node:test")
const express = require("express")
const cookieParser = require("cookie-parser")
const jwt = require("jsonwebtoken")
const { randomUUID } = require("node:crypto")
const { RevokedSession } = require("../src/Models/RevokedSession.schema")
const { Types } = require("mongoose")
const { ChatRouter } = require("../src/Routes/chat.routes")
const { Conversation } = require("../src/Models/Conversation.schema")
const { ConversationReadState } = require("../src/Models/ConversationReadState.schema")
const { Message } = require("../src/Models/Message.schema")
const { Team } = require("../src/Models/Team.schema")
const { User } = require("../src/Models/User.schema")

const id = () => new Types.ObjectId()
const same = (a, b) => String(a) === String(b)
const compare = (a, b) => a instanceof Date ? a - b : String(a).localeCompare(String(b), "en")

function matches(row, filter) {
    return Object.entries(filter).every(([key, value]) => {
        if (key === "$or") return value.some(part => matches(row, part))
        if (value instanceof RegExp) return value.test(row[key])
        if (value.$in) return value.$in.some(item => same(item, row[key]))
        if (value.$ne !== undefined) return !same(value.$ne, row[key])
        if (value.$gt !== undefined) return compare(row[key], value.$gt) > 0
        if (value.$lt !== undefined) return compare(row[key], value.$lt) < 0
        return same(value, row[key])
    })
}

function mockCollection(t, model, rows) {
    t.mock.method(model.Query.prototype, "exec", async function () {
        let results = rows.filter(row => matches(row, this.getFilter()))
        const { sort, skip = 0, limit } = this.getOptions()
        if (this.op === "countDocuments") return results.length
        if (this.op === "findOneAndUpdate") {
            if (!results[0]) return null
            return { ...Object.assign(results[0], this.getUpdate().$set) }
        }
        if (sort) results.sort((a, b) => {
            for (const [key, direction] of Object.entries(sort)) {
                const order = compare(a[key], b[key])
                if (order) return order * direction
            }
            return 0
        })
        if (limit !== undefined) results = results.slice(skip, skip + limit)
        const projection = this.projection()
        results = results.map(row => projection
            ? Object.fromEntries(Object.keys(projection).map(key => [key, row[key]]))
            : { ...row })
        return this.op === "findOne" ? results[0] ?? null : results
    })
}

test("chat REST guards, visibility, pagination and read state with simulated storage", async (t) => {
    const oldSecret = process.env.JWT_SECRET
    t.mock.method(RevokedSession, "exists", async () => null)
    process.env.JWT_SECRET = "isolated-chat-test-key"
    t.after(() => {
        if (oldSecret === undefined) delete process.env.JWT_SECRET
        else process.env.JWT_SECRET = oldSecret
    })

    const organization = { _id: id(), isActive: true }
    const otherOrganization = { _id: id(), isActive: true }
    const inactiveOrganization = { _id: id(), isActive: false }
    const joinedAt = new Date("2026-01-01T00:00:00.000Z")
    const later = new Date(joinedAt.getTime() + 1000)
    const home = { _id: id(), organizationId: organization._id, name: "Home", isActive: false }
    const former = { ...home, _id: id(), name: "Former", isActive: true }
    const newTeam = { ...home, _id: id(), name: "New Team", isActive: true }
    const foreignTeam = { ...home, _id: id(), organizationId: otherOrganization._id }
    const employee = {
        _id: id(), organizationId: organization._id, role: "employee", isActive: true,
        teamId: home._id, teamJoinedAt: joinedAt, name: "Employee"
    }
    const admin = { ...employee, _id: id(), role: "admin", name: "Alex [Admin]", password: "private" }
    const owner = { ...admin, _id: id(), role: "owner" }
    const inactive = { ...employee, _id: id(), isActive: false, name: "Inactive" }
    const foreign = { ...admin, _id: id(), organizationId: otherOrganization._id }
    const blocked = { ...admin, _id: id(), organizationId: inactiveOrganization._id }
    const legacy = { ...employee, _id: id(), teamJoinedAt: undefined, name: "Legacy" }
    const users = [employee, admin, owner, inactive, foreign, blocked, legacy]
    const group = { _id: id(), organizationId: organization._id, type: "team", teamId: home._id }
    const formerGroup = { ...group, _id: id(), teamId: former._id }
    const foreignGroup = { ...group, _id: id(), teamId: foreignTeam._id, organizationId: otherOrganization._id }
    const direct = {
        _id: id(), organizationId: organization._id, type: "direct",
        participantAId: employee._id, participantBId: inactive._id
    }
    const privateConversation = { ...direct, _id: id(), participantAId: admin._id }
    const conversations = [group, formerGroup, foreignGroup, direct, privateConversation]
    const message = (conversation, date, senderId = admin._id) => ({
        _id: id(), conversationId: conversation._id, organizationId: conversation.organizationId,
        senderId, content: "Fixture message", createdAt: date
    })
    const hidden = message(group, joinedAt)
    const visible = message(group, later)
    const own = message(group, later, employee._id)
    const visibleLast = message(group, later)
    const messages = [
        hidden, visible, own, visibleLast, message(formerGroup, later),
        message(privateConversation, later), message(direct, later, inactive._id),
        { ...message(group, later), organizationId: otherOrganization._id }
    ]
    const states = []
    mockCollection(t, User, users)
    mockCollection(t, Team, [home, former, newTeam, foreignTeam])
    mockCollection(t, Conversation, conversations)
    mockCollection(t, Message, messages)
    mockCollection(t, ConversationReadState, states)
    t.mock.method(User, "findById", async userId => {
        const user = users.find(row => same(row._id, userId))
        if (!user) return null
        return {
            ...user,
            async populate() {
                this.organizationId = [organization, otherOrganization, inactiveOrganization]
                    .find(org => same(org._id, user.organizationId))
            }
        }
    })
    for (const [model, rows, keys] of [
        [Conversation, conversations, ["organizationId", "type", "teamId", "participantAId", "participantBId"]],
        [ConversationReadState, states, ["organizationId", "conversationId", "userId"]]
    ]) {
        t.mock.method(model, "init", async () => model)
        t.mock.method(model, "create", async fields => {
            const document = new model(fields)
            await document.validate()
            const row = document.toObject()
            if (rows.some(existing => keys.every(key => same(existing[key], row[key])))) {
                throw Object.assign(new Error("duplicate fixture"), { code: 11000 })
            }
            rows.push(row)
            return row
        })
    }

    const app = express()
    app.use(cookieParser(), express.json())
    app.use("/api/chat", ChatRouter)
    app.use((error, req, res, next) => res.status(error.status ?? 500).json({ message: error.message }))
    const server = app.listen(0, "127.0.0.1")
    t.after(() => new Promise(resolve => server.close(resolve)))
    await new Promise(resolve => server.once("listening", resolve))
    const call = async (path, user, expected = 200, method = "GET", body) => {
        const response = await fetch("http://127.0.0.1:" + server.address().port + "/api/chat" + path, {
            method,
            headers: {
                ...(user && { cookie: "token=" + jwt.sign({ _id: user._id }, process.env.JWT_SECRET, {
                    jwtid: randomUUID(), expiresIn: 60
                }) }),
                ...(body && { "content-type": "application/json" })
            },
            body: body && JSON.stringify(body)
        })
        const data = await response.json()
        assert.equal(response.status, expected, JSON.stringify(data))
        return data
    }
    const history = conversation => "/conversations/" + conversation._id + "/messages"
    const read = "/conversations/" + group._id + "/read-state"

    await call("/contacts", null, 400)
    for (const user of [owner, inactive, blocked]) await call("/contacts", user, 403)
    const contacts = await call("/contacts?search=%5BadMin%5D&organizationId=" + otherOrganization._id, employee)
    assert.deepEqual(contacts.data, [{ _id: String(admin._id), name: admin.name, role: "admin", teamId: String(home._id) }])
    const allContacts = await call("/contacts", employee)
    assert.deepEqual(allContacts.data.map(row => row._id).sort(), [admin._id, legacy._id].map(String).sort())

    const directPath = "/conversations/direct"
    await call(directPath, employee, 400, "POST", { contactId: String(employee._id).toUpperCase() })
    for (const target of [foreign, inactive, owner]) {
        await call(directPath, employee, 404, "POST", { contactId: String(target._id) })
    }
    const [first, second] = await Promise.all([
        call(directPath, employee, 200, "POST", { contactId: String(admin._id) }),
        call(directPath, admin, 200, "POST", { contactId: String(employee._id) })
    ])
    assert.equal(first.data._id, second.data._id)
    assert.equal((await call(directPath, employee, 200, "POST", { contactId: String(admin._id) })).data._id, first.data._id)

    const teams = await call("/conversations/teams", employee)
    assert.deepEqual(teams.data.map(row => row._id), [String(group._id)])
    assert.equal(teams.data[0].readOnly, true)
    const [adminTeams, repeatedTeams] = await Promise.all([
        call("/conversations/teams", admin), call("/conversations/teams", admin)
    ])
    assert.equal(adminTeams.data.length, 3)
    assert.deepEqual(adminTeams.data, repeatedTeams.data)
    assert.equal(conversations.filter(row => same(row.teamId, newTeam._id)).length, 1)
    assert.deepEqual((await call("/conversations/teams", legacy)).data, [])
    for (const [conversation, user] of [[formerGroup, employee], [group, legacy], [privateConversation, employee], [foreignGroup, admin]]) {
        assert.deepEqual(await call(history(conversation), user, 404), { message: "Conversation not found" })
    }
    assert.equal((await call(history(group), admin)).data.length, 4)
    assert.equal((await call(history(direct), employee)).data.length, 1)

    const latest = await call(history(group) + "?limit=2", employee)
    assert.deepEqual(latest.data.map(row => row._id), [own._id, visibleLast._id].map(String))
    assert.equal(latest.data[1].senderName, admin.name)
    assert.equal(latest.conversation.teamJoinedAt, joinedAt.toISOString())
    assert.equal(latest.conversation.readOnly, true)
    assert.equal(latest.pagination.hasMore, true)
    const older = await call(history(group) + "?before=" + encodeURIComponent(latest.pagination.before), employee)
    assert.deepEqual(older.data.map(row => row._id), [String(visible._id)])
    const newer = await call(history(group) + "?after=" + encodeURIComponent(older.pagination.after), employee)
    assert.deepEqual(newer.data.map(row => row._id), latest.data.map(row => row._id))

    assert.equal((await call("/unread-counts", employee)).data.total, 3)
    const summaries = await call("/conversations", employee)
    assert.equal(summaries.data.find(row => row._id === String(direct._id)).readOnly, true)
    assert.equal(summaries.data.find(row => row._id === String(group._id)).unreadCount, 2)
    assert.ok(!summaries.data.some(row => row._id === String(formerGroup._id)))
    const recentPage = await call("/conversations?limit=1", employee)
    const remaining = await call("/conversations?before=" + encodeURIComponent(recentPage.pagination.nextCursor), employee)
    assert.deepEqual([...recentPage.data, ...remaining.data].map(row => row._id), summaries.data.map(row => row._id))

    await call(read, employee, 404, "PUT", { messageId: String(hidden._id) })
    await call(read, employee, 404, "PUT", { messageId: String(messages[4]._id) })
    await Promise.all([
        call(read, employee, 200, "PUT", { messageId: String(visibleLast._id), userId: String(admin._id) }),
        call(read, employee, 200, "PUT", { messageId: String(visible._id) })
    ])
    const result = await call(read, employee, 200, "PUT", { messageId: String(visible._id) })
    assert.equal(result.data.lastReadMessageId, String(visibleLast._id))
    assert.equal(states.length, 1)
    assert.equal(String(states[0].userId), String(employee._id))
    assert.equal((await call("/unread-counts", employee)).data.total, 1)

    const currentEmployee = users.find(row => row === employee)
    currentEmployee.teamJoinedAt = later
    const filtered = await call("/conversations", employee)
    const hiddenGroup = filtered.data.find(row => row._id === String(group._id))
    assert.equal(hiddenGroup.preview, null)
    assert.equal(hiddenGroup.lastMessageAt, null)
    assert.equal(hiddenGroup.unreadCount, 0)
    currentEmployee.teamId = former._id
    await call(history(group), employee, 404)
    assert.equal((await call(history(direct), employee)).data.length, 1)

    for (const path of [
        "/contacts?limit=101", "/contacts?page=0", "/contacts?search%5B%5D=x",
        "/contacts?search=x&search=y", "/conversations/bad/messages",
        history(group) + "?before=x", history(group) + "?before=x&after=y"
    ]) await call(path, employee, 400)
    await call(directPath, employee, 400, "POST", { contactId: ["bad"] })
})
