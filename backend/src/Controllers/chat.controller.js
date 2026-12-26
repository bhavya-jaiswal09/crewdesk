const mongoose = require("mongoose")
const { Message } = require("../Models/Message.schema")
const { Team } = require("../Models/Team.schema")
const { User } = require("../Models/User.schema")
const { AppError } = require("../Utils/AppError")
const { getPaginationParams } = require("../Utils/pagination")
const {
    advanceReadState, authorizedConversations, canAccessTeam, countUnreadMessages,
    findAuthorizedConversation, getOrCreateConversation, messagePositionFilter, visibleMessageScope
} = require("../Services/chat.service")

function validateQuery(query, fields) {
    for (const [key, value] of Object.entries(query)) {
        const field = key.split("[")[0]
        if (fields.includes(field) && (key !== field || typeof value !== "string")) {
            throw new AppError(400, field + " must be a single string")
        }
    }
}

function validateId(value, field) {
    if (typeof value !== "string" || !mongoose.isObjectIdOrHexString(value)) {
        throw new AppError(400, "Invalid " + field)
    }
}

function parseCursor(cursor) {
    if (cursor === undefined) return null
    if (cursor.length > 55) throw new AppError(400, "Invalid cursor")
    const [timestamp, id, extra] = cursor.split("|")
    const createdAt = new Date(timestamp)
    if (extra !== undefined || !Number.isFinite(createdAt.getTime()) ||
        createdAt.toISOString() !== timestamp || !mongoose.isObjectIdOrHexString(id)) {
        throw new AppError(400, "Invalid cursor")
    }
    return { createdAt, _id: id.toLowerCase() }
}

function formatCursor(createdAt, id) {
    return createdAt.toISOString() + "|" + id
}

async function getContacts(req, res) {
    const query = req.query ?? {}
    validateQuery(query, ["search", "page", "limit"])
    const { page, limit, offset } = getPaginationParams(query)
    const search = query.search?.trim()
    if (search?.length > 100) throw new AppError(400, "search must be at most 100 characters")

    const scope = {
        organizationId: req.user.organizationId._id,
        _id: { $ne: req.user._id },
        role: { $in: ["admin", "employee"] },
        isActive: true
    }
    if (search) scope.name = new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i")
    const contacts = await User.find(scope).select("_id name role teamId")
        .sort({ name: 1, _id: 1 }).skip(offset).limit(limit + 1).lean()
    res.json({ data: contacts.slice(0, limit), pagination: { page, limit, hasMore: contacts.length > limit } })
}

async function createDirectConversation(req, res) {
    const { contactId } = req.body ?? {}
    validateId(contactId, "contactId")
    const userId = String(req.user._id)
    if (contactId.toLowerCase() === userId) throw new AppError(400, "Choose another participant")

    const organizationId = req.user.organizationId._id
    const contact = await User.findOne({
        _id: contactId, organizationId, role: { $in: ["admin", "employee"] }, isActive: true
    }).select("_id name role isActive").lean()
    if (!contact) throw new AppError(404, "Contact not found")
    const [participantAId, participantBId] = [userId, String(contact._id)].sort()
    const conversation = await getOrCreateConversation({
        organizationId, type: "direct", participantAId, participantBId
    })
    res.json({ data: { _id: conversation._id, type: "direct", contact, readOnly: false } })
}

async function getTeamConversations(req, res) {
    const query = req.query ?? {}
    validateQuery(query, ["page", "limit"])
    const { page, limit, offset } = getPaginationParams(query)
    const organizationId = req.user.organizationId._id
    const scope = { organizationId }
    if (req.user.role === "employee") {
        if (!canAccessTeam(req.user, req.user.teamId)) {
            return res.json({ data: [], pagination: { page, limit, hasMore: false } })
        }
        scope._id = req.user.teamId
    }
    const teams = await Team.find(scope).select("_id name isActive")
        .sort({ name: 1, _id: 1 }).skip(offset).limit(limit + 1).lean()
    const data = []
    for (const team of teams.slice(0, limit)) {
        const conversation = await getOrCreateConversation({ organizationId, type: "team", teamId: team._id })
        data.push({ _id: conversation._id, type: "team", team, readOnly: team.isActive !== true })
    }
    res.json({ data, pagination: { page, limit, hasMore: teams.length > limit } })
}

function compareActivity(a, b) {
    const timeDifference = b.activityAt.getTime() - a.activityAt.getTime()
    return timeDifference || String(b.conversation._id).localeCompare(String(a.conversation._id))
}

async function getRecentConversations(req, res) {
    const query = req.query ?? {}
    validateQuery(query, ["before", "limit"])
    const before = parseCursor(query.before)
    const { limit } = getPaginationParams({ limit: query.limit })
    const results = []
    for await (const entry of authorizedConversations(req.user)) {
        const message = await Message.findOne(visibleMessageScope(entry.conversation, req.user))
            .select("_id senderId content createdAt").sort({ createdAt: -1, _id: -1 }).lean()
       
        const activityAt = message?.createdAt ?? new Date(0)
        if (before && compareActivity(
            { ...entry, activityAt }, { conversation: { _id: before._id }, activityAt: before.createdAt }
        ) <= 0) continue
        results.push({ ...entry, activityAt, message })
        results.sort(compareActivity)
        if (results.length > limit + 1) results.pop()
    }

    const data = []
    for (const { conversation, details, message } of results.slice(0, limit)) {
        data.push({
            _id: conversation._id, type: conversation.type, ...details,
            lastMessageAt: message?.createdAt ?? null,
            preview: message ? { ...message, content: message.content.slice(0, 160) } : null,
            unreadCount: await countUnreadMessages(conversation, req.user)
        })
    }
    const hasMore = results.length > limit
    const last = results[limit - 1]
    res.json({
        data,
        pagination: { limit, hasMore, nextCursor: hasMore ? formatCursor(last.activityAt, last.conversation._id) : null }
    })
}

async function getMessages(req, res) {
    validateId(req.params.id, "conversation ID")
    const query = req.query ?? {}
    validateQuery(query, ["before", "after", "limit"])
    if (query.before !== undefined && query.after !== undefined) {
        throw new AppError(400, "Use either before or after")
    }
    const after = query.after !== undefined
    const cursor = parseCursor(query.after ?? query.before)
    const { limit } = getPaginationParams({ limit: query.limit ?? "30" })
    const conversation = await findAuthorizedConversation(req.user, req.params.id)
    const scope = visibleMessageScope(conversation, req.user)
    if (cursor) Object.assign(scope, messagePositionFilter(cursor, after ? "$gt" : "$lt"))

    const direction = after ? 1 : -1
    const messages = await Message.find(scope).select("_id senderId content clientMessageId createdAt")
        .sort({ createdAt: direction, _id: direction }).limit(limit + 1).lean()
    const data = messages.slice(0, limit)
    if (!after) data.reverse()
    const first = data[0]
    const last = data.at(-1)
    const senderIds = [...new Set(data.map(message => String(message.senderId)))]
    const senders = senderIds.length
        ? await User.find({ organizationId: scope.organizationId, _id: { $in: senderIds } }).select("_id name").lean()
        : []
    const names = new Map(senders.map(sender => [String(sender._id), sender.name]))
    res.json({
        data: data.map(message => ({ ...message, senderName: names.get(String(message.senderId)) ?? null })),
        conversation: {
            _id: conversation._id, type: conversation.type, contact: conversation.contact,
            team: conversation.team, readOnly: conversation.readOnly,
            teamJoinedAt: conversation.type === "team" && req.user.role === "employee"
                ? req.user.teamJoinedAt : undefined
        },
        pagination: {
            limit, hasMore: messages.length > limit,
            before: first ? formatCursor(first.createdAt, first._id) : null,
            after: last ? formatCursor(last.createdAt, last._id) : null
        }
    })
}

async function updateReadState(req, res) {
    validateId(req.params.id, "conversation ID")
    const { messageId } = req.body ?? {}
    validateId(messageId, "messageId")
    const conversation = await findAuthorizedConversation(req.user, req.params.id)
    const message = await Message.findOne({ ...visibleMessageScope(conversation, req.user), _id: messageId })
        .select("_id createdAt").lean()
    if (!message) throw new AppError(404, "Message not found")
    const state = await advanceReadState(conversation, req.user, message)
    req.app?.locals?.io?.to("user:" + req.user._id).emit("chat:unread-changed")
    res.json({ data: { lastReadMessageAt: state.lastReadMessageAt, lastReadMessageId: state.lastReadMessageId } })
}

async function getUnreadCounts(req, res) {
    let total = 0
    for await (const { conversation } of authorizedConversations(req.user)) {
        total += await countUnreadMessages(conversation, req.user)
    }
    res.json({ data: { total } })
}

module.exports = {
    getContacts, createDirectConversation, getTeamConversations, getRecentConversations,
    getMessages, updateReadState, getUnreadCounts
}
