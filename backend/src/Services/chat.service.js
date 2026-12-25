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
    return conversation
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
    getOrCreateConversation,
    isDirectParticipant,
    messagePositionFilter,
    visibleMessageScope
}
