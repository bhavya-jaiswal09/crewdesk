const { Server } = require("socket.io")
const cookieParser = require("cookie-parser")
const { User } = require("../Models/User.schema")
const { AppError } = require("../Utils/AppError")
const { assertAccountActive, assertSessionActive, readSessionToken } = require("../Middlewares/isLoggedIn")
const { assertOrganizationActive } = require("../Middlewares/isOrgActive")

async function findChatUser(userId) {
    const user = await User.findById(userId)
        .select("_id role isActive organizationId teamId teamJoinedAt")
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

function initializeSocket(server, frontendOrigin) {
    const io = new Server(server, {
        cors: { origin: frontendOrigin || false, credentials: true },
         
        allowRequest: (request, callback) => {
            const origin = request.headers.origin
            callback(null, Boolean(frontendOrigin && origin === frontendOrigin))
        }
    })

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
    })

    return io
}

module.exports = { initializeSocket, authorizeSocket }
