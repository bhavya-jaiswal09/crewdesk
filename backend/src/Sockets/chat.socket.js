const { Server } = require("socket.io")
const cookieParser = require("cookie-parser")
const mongoose = require("mongoose")
const validator = require("validator")
const { User } = require("../Models/User.schema")
const { AppError } = require("../Utils/AppError")
const { assertAccountActive, assertSessionActive, readSessionToken } = require("../Middlewares/isLoggedIn")
const { assertOrganizationActive } = require("../Middlewares/isOrgActive")
const { canAccessTeam, findConversationForSend, isDirectParticipant, saveMessage } = require("../Services/chat.service")
const { withChatLock } = require("../Utils/chatLock")

const sendErrorCodes = {
    400: "INVALID_MESSAGE", 401: "UNAUTHENTICATED", 403: "FORBIDDEN",
    404: "CONVERSATION_NOT_FOUND", 409: "CONFLICT", 429: "RATE_LIMITED"
}

async function findChatUser(userId) {
    const user = await User.findById(userId)
        .select("_id name role isActive organizationId teamId teamJoinedAt")
        .populate("organizationId", "_id isActive")
    if (!user || !["admin", "employee"].includes(user.role)) {
        throw new AppError(403, "Chat access unavailable")
    }
    assertAccountActive(user)
    assertOrganizationActive(user)
    return user
}

async function authorizeSocket(socket) {
    const { userId, organizationId, role, sessionId, expiresAt } = socket.data
    const user = await findChatUser(userId)
    if (String(user.organizationId._id) !== organizationId || user.role !== role) {
        throw new AppError(403, "Chat access unavailable")
    }
    await assertSessionActive(sessionId, expiresAt)
    return user
}

function validateMessage(payload) {
    const fields = ["conversationId", "content", "clientMessageId"]
    if (!payload || typeof payload !== "object" || Array.isArray(payload) ||
        Object.keys(payload).some(key => !fields.includes(key))) {
        throw new AppError(400, "Invalid message payload")
    }
    const { conversationId, content, clientMessageId } = payload
    if (typeof conversationId !== "string" || !mongoose.isObjectIdOrHexString(conversationId)) {
        throw new AppError(400, "Invalid conversation ID")
    }
    if (typeof content !== "string" || !content.trim() || content.trim().length > 2000) {
        throw new AppError(400, "Message must contain 1 to 2000 characters")
    }
    if (typeof clientMessageId !== "string" || !validator.isUUID(clientMessageId)) {
        throw new AppError(400, "Invalid client message ID")
    }
    return { conversationId, content: content.trim(), clientMessageId: clientMessageId.toLowerCase() }
}

async function deliverMessage(io, conversation, message) {
    const userIds = new Set()
    if (conversation.type === "direct") {
        userIds.add(String(conversation.participantAId))
        userIds.add(String(conversation.participantBId))
    } else {
        const sockets = io.sockets.adapter.rooms.get("organization:" + conversation.organizationId)
        for (const socketId of sockets ?? []) {
            const candidate = io.sockets.sockets.get(socketId)
            if (candidate) userIds.add(candidate.data.userId)
        }
    }

    for (const userId of userIds) {
        const sockets = io.sockets.adapter.rooms.get("user:" + userId)
        for (const socketId of sockets ?? []) {
            const recipient = io.sockets.sockets.get(socketId)
            if (!recipient?.connected) continue
            let user
            try {
                user = await authorizeSocket(recipient)
            } catch {
                
                continue
            }
            if (recipient.connected && recipient.data.expiresAt > Date.now() &&
                String(user.organizationId._id) === String(conversation.organizationId)) {
                const canReceive = conversation.type === "direct"
                    ? isDirectParticipant(conversation, user._id)
                    : canAccessTeam(user, conversation.teamId) &&
                        (user.role === "admin" || message.createdAt > user.teamJoinedAt)
                if (!canReceive) continue
                recipient.emit("chat:message", message)
            }
        }
    }
}

function initializeSocket(server, frontendOrigin) {
    const io = new Server(server, {
        maxHttpBufferSize: 16 * 1024,
        cors: { origin: frontendOrigin || false, credentials: true },
         
        allowRequest: (request, callback) => {
            const origin = request.headers.origin
            callback(null, Boolean(frontendOrigin && origin === frontendOrigin))
        }
    })
    const sendLimits = new Map()
    server.once("close", () => {
        for (const limit of sendLimits.values()) clearTimeout(limit.timer)
        sendLimits.clear()
    })

    function countSend(userId) {
        let limit = sendLimits.get(userId)
        if (!limit) {
            const timer = setTimeout(() => sendLimits.delete(userId), 10000)
            timer.unref()
            limit = { count: 0, timer }
            sendLimits.set(userId, limit)
        }
        if (limit.count >= 20) throw new AppError(429, "Too many messages. Try again shortly.")
        limit.count++
    }

    io.engine.use(cookieParser())
   
    io.use(async (socket, next) => {
        try {
            const claims = readSessionToken(socket.request.cookies?.token)
            const user = await findChatUser(claims._id)
            const expiresAt = claims.exp * 1000
            await assertSessionActive(claims.jti, expiresAt)
            socket.data = {
                userId: String(user._id),
                organizationId: String(user.organizationId._id),
                role: user.role,
                sessionId: claims.jti,
                expiresAt
            }
            next()
        } catch {
            next(new Error("Chat authentication failed"))
        }
    })

    io.on("connection", (socket) => {
         
        if (socket.data.expiresAt <= Date.now()) return socket.disconnect(true)
        socket.join([
            "user:" + socket.data.userId,
            "session:" + socket.data.sessionId,
            "organization:" + socket.data.organizationId
        ])

        let expirationTimer
        function disconnectWhenExpired() {
            const remaining = socket.data.expiresAt - Date.now()
            if (remaining <= 0) return socket.disconnect(true)
            expirationTimer = setTimeout(disconnectWhenExpired, Math.min(remaining, 2147483647))
        }
        socket.once("disconnect", () => clearTimeout(expirationTimer))
        disconnectWhenExpired()

        socket.on("chat:send", async (payload, acknowledge) => {
            if (typeof acknowledge !== "function") return
            try {
                const { conversationId, content, clientMessageId } = validateMessage(payload)
                countSend(socket.data.userId)
                await withChatLock(socket.data.organizationId, async () => {
                    const user = await authorizeSocket(socket)
                    if (!socket.connected) throw new AppError(401, "Chat connection closed")
                    const conversation = await findConversationForSend(user, conversationId)
                    if (socket.data.expiresAt <= Date.now()) throw new AppError(401, "Please log in again")
                    const { message, created } = await saveMessage(conversation, user._id, content, clientMessageId)
                    const data = {
                        _id: message._id, conversationId: message.conversationId, senderId: message.senderId,
                        senderName: user.name ?? null,
                        content: message.content, clientMessageId: message.clientMessageId, createdAt: message.createdAt
                    }
                    if (created) await deliverMessage(io, conversation, data)
                    if (socket.data.expiresAt <= Date.now()) throw new AppError(401, "Please log in again")
                    acknowledge({ success: true, data })
                })
            } catch (error) {
                const code = error instanceof AppError && sendErrorCodes[error.status]
                acknowledge({
                    success: false, code: code || "SEND_FAILED",
                    message: code ? error.message : "Could not send message. Try again."
                })
            }
        })
    })

    return io
}

module.exports = { initializeSocket, authorizeSocket }
