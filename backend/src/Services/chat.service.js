const mongoose = require("mongoose")
const { Conversation } = require("../Models/Conversation.schema")
const { ConversationReadState } = require("../Models/ConversationReadState.schema")
const { Message } = require("../Models/Message.schema")
const { Team } = require("../Models/Team.schema")
const { User } = require("../Models/User.schema")
const { AppError } = require("../Utils/AppError")

function employeeTeamScope(user) {
    if (user.role !== "employee" || !user.teamId ||
        !(user.teamJoinedAt instanceof Date) || !Number.isFinite(user.teamJoinedAt.getTime())) {
        return null
    }
    return { teamId: user.teamId, joinedAt: user.teamJoinedAt }
}

function isDirectParticipant(conversation, userId) {
    return [conversation.participantAId, conversation.participantBId]
        .some(participant => String(participant) === String(userId))
}

function canAccessTeam(user, teamId) {
    if (!teamId) return false
    if (user.role === "admin") return true
    const membership = employeeTeamScope(user)
    return membership !== null && String(membership.teamId) === String(teamId)
}

async function conversationDetails(conversation, user) {
    const organizationId = user.organizationId._id
    if (conversation.type === "direct" && isDirectParticipant(conversation, user._id)) {
        const contactId = String(conversation.participantAId) === String(user._id)
            ? conversation.participantBId : conversation.participantAId
        const contact = await User.findOne({
            _id: contactId, organizationId, role: { $in: ["admin", "employee"] }
        }).select("_id name role isActive").lean()
        if (contact) return { contact, readOnly: contact.isActive !== true }
    }
    if (conversation.type === "team" && canAccessTeam(user, conversation.teamId)) {
        const team = await Team.findOne({ _id: conversation.teamId, organizationId })
            .select("_id name isActive").lean()
        if (team) return { team, readOnly: team.isActive !== true }
    }
    return null
}

async function findAuthorizedConversation(user, id) {
    const conversation = await Conversation.findOne({ _id: id, organizationId: user.organizationId._id }).lean()
    const details = conversation && await conversationDetails(conversation, user)
    if (!details) throw new AppError(404, "Conversation not found")
    return { ...conversation, ...details }
}

async function findConversationForSend(user, id) {
    const conversation = await Conversation.findOne({
        _id: id, organizationId: user.organizationId._id
    }).lean()
    const details = conversation && await conversationDetails(conversation, user)
    if (!details) throw new AppError(404, "Conversation not found")
    if (details.readOnly) throw new AppError(409, "Conversation is read-only")
    return conversation
}

async function getTeamJoinBoundary(organizationId, teamId, session) {
    const conversation = await Conversation.findOne({ organizationId, type: "team", teamId })
        .select("_id").session(session).lean()
    if (!conversation) return new Date()
    const latest = await Message.findOne({ organizationId, conversationId: conversation._id })
        .sort({ createdAt: -1, _id: -1 }).select("createdAt").session(session).lean()
    return new Date(Math.max(Date.now(), latest?.createdAt.getTime() ?? 0))
}

async function saveMessage(conversation, senderId, content, clientMessageId) {
    const scope = {
        organizationId: conversation.organizationId,
        conversationId: conversation._id,
        senderId,
        clientMessageId
    }
    function useExisting(message) {
        if (message.content !== content) throw new AppError(409, "Message ID already used with different content")
        return { message, created: false }
    }

    const existing = await Message.findOne(scope).lean()
    if (existing) return useExisting(existing)

    await Message.init()
    let previousTime = conversation.lastMessageAt?.getTime() ?? 0
    if (conversation.type === "team") {
        const latestJoin = await User.findOne({
            organizationId: conversation.organizationId, role: "employee",
            teamId: conversation.teamId, teamJoinedAt: { $type: "date" }
        }).sort({ teamJoinedAt: -1 }).select("teamJoinedAt").lean()
        previousTime = Math.max(previousTime, latestJoin?.teamJoinedAt.getTime() ?? 0)
    }
    // Keep messages after both the previous activity and any current team join boundary.
    const createdAt = new Date(Math.max(Date.now(), previousTime + 1))
    try {
        const message = await mongoose.connection.transaction(async session => {
            const saved = await new Message({ ...scope, content, createdAt }).save({ session })
            const activity = await Conversation.updateOne(
                { _id: conversation._id, organizationId: conversation.organizationId, type: conversation.type },
                { $max: { lastMessageAt: saved.createdAt } },
                { session }
            )
            if (activity.matchedCount !== 1) throw new AppError(404, "Conversation not found")
            return saved
        }, {
            readConcern: { level: "snapshot" },
            writeConcern: { w: "majority" }
        })
        return { message, created: true }
    } catch (error) {
        if (error.code !== 11000) throw error
        const existing = await Message.findOne(scope).lean()
        if (!existing) throw error
        return useExisting(existing)
    }
}

function visibleMessageScope(conversation, user) {
    const scope = { organizationId: user.organizationId._id, conversationId: conversation._id }
    if (conversation.type === "team" && user.role === "employee") {
        if (!canAccessTeam(user, conversation.teamId)) throw new AppError(404, "Conversation not found")
        scope.createdAt = { $gt: user.teamJoinedAt }
    }
    return scope
}

function messagePositionFilter(position, operator) {
    return {
        $or: [
            { createdAt: { [operator]: position.createdAt } },
            { createdAt: position.createdAt, _id: { [operator]: position._id } }
        ]
    }
}

function readStateScope(conversation, user) {
    return { organizationId: user.organizationId._id, conversationId: conversation._id, userId: user._id }
}

async function countUnreadMessages(conversation, user) {
    const state = await ConversationReadState.findOne(readStateScope(conversation, user)).lean()
    const scope = { ...visibleMessageScope(conversation, user), senderId: { $ne: user._id } }
    if (state) Object.assign(scope, messagePositionFilter({
        createdAt: state.lastReadMessageAt, _id: state.lastReadMessageId
    }, "$gt"))
    return Message.countDocuments(scope)
}

async function advanceReadState(conversation, user, message) {
    const scope = readStateScope(conversation, user)
    const position = { lastReadMessageId: message._id, lastReadMessageAt: message.createdAt }
    const olderState = {
        ...scope,
        $or: [
            { lastReadMessageAt: { $lt: message.createdAt } },
            { lastReadMessageAt: message.createdAt, lastReadMessageId: { $lt: message._id } }
        ]
    }
    const update = () => ConversationReadState.findOneAndUpdate(
        olderState, { $set: position }, { returnDocument: "after", runValidators: true }
    ).lean()
    const advanced = await update()
    if (advanced) return advanced
    const current = await ConversationReadState.findOne(scope).lean()
   
    if (current) {
        return await update() ?? current
    }
    await ConversationReadState.init()
    try {
        return await ConversationReadState.create({ ...scope, ...position })
    } catch (error) {
        if (error.code !== 11000) throw error
        return await update() ?? await ConversationReadState.findOne(scope).lean()
    }
}

async function getOrCreateConversation(scope) {
    const existing = await Conversation.findOne(scope).lean()
    if (existing) return existing
    await Conversation.init()
    try {
        return await Conversation.create(scope)
    } catch (error) {
        if (error.code !== 11000) throw error
        const existing = await Conversation.findOne(scope).lean()
        if (!existing) throw error
        return existing
    }
}

async function* authorizedConversations(user) {
    const organizationId = user.organizationId._id
    const alternatives = [
        { type: "direct", participantAId: user._id },
        { type: "direct", participantBId: user._id }
    ]
    const membership = employeeTeamScope(user)
    if (user.role === "admin") alternatives.push({ type: "team" })
    else if (membership) alternatives.push({ type: "team", teamId: membership.teamId })

    let afterId
    while (true) {
        const scope = { organizationId, $or: alternatives }
        if (afterId) scope._id = { $gt: afterId }
        const batch = await Conversation.find(scope).sort({ _id: 1 }).limit(50).lean()
        for (const conversation of batch) {
            const details = await conversationDetails(conversation, user)
            if (details) yield { conversation, details }
        }
        if (batch.length < 50) return
        afterId = batch.at(-1)._id
    }
}

module.exports = {
    advanceReadState,
    authorizedConversations,
    canAccessTeam,
    countUnreadMessages,
    findAuthorizedConversation,
    findConversationForSend,
    getOrCreateConversation,
    getTeamJoinBoundary,
    isDirectParticipant,
    messagePositionFilter,
    saveMessage,
    visibleMessageScope
}
