const assert = require("node:assert/strict")
const { once } = require("node:events")
const { randomUUID } = require("node:crypto")
const { Conversation } = require("../src/Models/Conversation.schema")
const { Message } = require("../src/Models/Message.schema")
const { User } = require("../src/Models/User.schema")
const { Organization } = require("../src/Models/Organization.schema")
const { Team } = require("../src/Models/Team.schema")

async function verifyPermissionOrder({ t, backend, request, socket, cookieFor, owner, sender, outsider,
    employee, team, destination, org, teamConversation }) {
    function signal(expected) {
        return new Promise((resolve, reject) => {
            const timer = setTimeout(() => {
                backend.off("message", receive)
                reject(new Error("Lock test did not reach " + expected))
            }, 4000)
            function receive(message) {
                if (message !== expected) return
                clearTimeout(timer)
                backend.off("message", receive)
                resolve()
            }
            backend.on("message", receive)
        })
    }
    const direct = await Conversation.create({ organizationId: org._id,
        type: "direct", participantAId: employee._id, participantBId: sender._id })
    // The unrelated organization's socket and HTTP session must survive every change.
    const other = socket(cookieFor(outsider))
    await once(other, "connect", { signal: AbortSignal.timeout(4000) })
    const unrelatedEvents = []
    other.on("chat:message", event => unrelatedEvents.push(event.clientMessageId))
    const cases = [
        ["logout", employee, direct, "/auth/logout", "POST", employee],
        ["employee deactivation", employee, direct, "/admin/employees/" + employee._id, "PATCH", sender, { isActive: false }],
        ["administrator deactivation", sender, direct, "/owner/admin/" + sender._id, "DELETE", owner],
        ["organization deactivation", employee, direct, "/owner/" + org._id, "PATCH", owner, { name: org.name, isActive: false }],
        ["employee transfer", employee, teamConversation, "/admin/employees/" + employee._id, "PATCH", sender, { teamId: String(destination._id) }],
        ["team deactivation", employee, teamConversation, "/admin/teams/" + team._id, "DELETE", sender]
    ]
    for (const [label, actor, conversation, route, method, manager, body] of cases) {
        for (const sendFirst of [true, false]) {
            const actorCookie = cookieFor(actor)
            const otherParticipant = actor === employee ? sender : employee
            const socketActor = socket(actorCookie)
            const witness = socket(cookieFor(otherParticipant))
            await Promise.all([socketActor, witness].map(client => once(client, "connect", { signal: AbortSignal.timeout(4000) })))
            const clientMessageId = randomUUID()
            const received = []
            witness.on("chat:message", event => received.push(event.clientMessageId))
            socketActor.on("chat:message", event => received.push(event.clientMessageId))
            const send = () => socketActor.timeout(4000).emitWithAck("chat:send", {
                conversationId: String(conversation._id), clientMessageId, content: label
            }).catch(() => ({ success: false }))
            const change = () => request(route, { method, cookie: manager === actor ? actorCookie : cookieFor(manager), body })
            const armed = signal("armed")
            backend.send({ command: "hold", organizationId: String(org._id) })
            await armed
            const held = signal("held")
            const first = sendFirst ? send() : change()
            await held
            const queued = signal("queued:2")
            const second = sendFirst ? change() : send()
            await queued
            const finished = signal("finished:2")
            backend.send({ command: "release" })
            const [sendResult, changeResult] = await (sendFirst ? Promise.all([first, second]) : Promise.all([second, first]))
            await finished
            assert.equal(changeResult.status, 200, label)
            assert.equal(sendResult.success, sendFirst, label)
            assert.equal(await Message.countDocuments({ clientMessageId }), Number(sendFirst), label)
            if (sendFirst) {
                // The server sends content before acknowledging the origin socket.
                assert.ok(received.includes(clientMessageId), label)
            } else {
                assert.deepEqual(received, [], label)
            }
            assert.ok(other.connected, label)
            assert.equal((await request("/auth/me", { cookie: cookieFor(outsider) })).status, 200)
            socketActor.disconnect()
            witness.disconnect()
            await Organization.updateOne({ _id: org._id }, { isActive: true })
            await User.updateOne({ _id: sender._id }, { isActive: true })
            await User.updateOne({ _id: employee._id }, { isActive: true, teamId: team._id, teamJoinedAt: new Date(0) })
            await Team.updateOne({ _id: team._id }, { isActive: true })
        }
        t.diagnostic(label + ": both organization-lock orders passed")
    }
    // Recover from the failed send at the end of the matrix using the real socket path.
    const final = socket(cookieFor(employee))
    await once(final, "connect", { signal: AbortSignal.timeout(4000) })
    for (const conversation of [direct, teamConversation]) {
        const reply = await final.timeout(4000).emitWithAck("chat:send", {
            conversationId: String(conversation._id), clientMessageId: randomUUID(), content: "After lock matrix"
        })
        assert.equal(reply.success, true)
    }
    const observer = socket(cookieFor(employee))
    const authorizedSender = socket(cookieFor(sender))
    await Promise.all([observer, authorizedSender].map(client => once(client, "connect", { signal: AbortSignal.timeout(4000) })))
    const afterTransfer = []
    observer.on("chat:message", message => afterTransfer.push(String(message.conversationId)))
    const transfer = await request("/admin/employees/" + employee._id, {
        method: "PATCH", cookie: cookieFor(sender), body: { teamId: String(destination._id) }
    })
    assert.equal(transfer.status, 200)
    const barrier = once(observer, "chat:message", { signal: AbortSignal.timeout(4000) })
    for (const conversation of [teamConversation, direct]) {
        const reply = await authorizedSender.timeout(4000).emitWithAck("chat:send", {
            conversationId: String(conversation._id), clientMessageId: randomUUID(), content: "After lock matrix"
        })
        assert.equal(reply.success, true)
    }
    await barrier
    assert.deepEqual(afterTransfer, [String(direct._id)])
    authorizedSender.disconnect()
    observer.disconnect()
    t.diagnostic("Transferred employee received the direct delivery barrier and no former-team payload")
    assert.deepEqual(unrelatedEvents, [])
    final.disconnect()
    other.disconnect()
    await Message.deleteMany({ organizationId: org._id, content: { $in: [...cases.map(([label]) => label), "After lock matrix"] } })
    await Conversation.deleteOne({ _id: direct._id })
}

module.exports = { verifyPermissionOrder }
