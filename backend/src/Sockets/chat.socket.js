const { Server } = require("socket.io")
const cookieParser = require("cookie-parser")
const jwt = require("jsonwebtoken")
const { User } = require("../Models/User.schema")
const { assertAccountActive } = require("../Middlewares/isLoggedIn")
const { assertOrganizationActive } = require("../Middlewares/isOrgActive")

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
            const token = socket.request.cookies?.token
            if (!token) return next(new Error("Chat authentication failed"))

            const claims = jwt.verify(token, process.env.JWT_SECRET)
            if (!claims._id || !Number.isSafeInteger(claims.exp)) {
                return next(new Error("Chat authentication failed"))
            }
            const user = await User.findById(claims._id)
                .select("_id role isActive organizationId")
                .populate("organizationId", "_id isActive")
            if (!user || !["admin", "employee"].includes(user.role)) {
                return next(new Error("Chat authentication failed"))
            }
            assertAccountActive(user)
            assertOrganizationActive(user)

            const expiresAt = claims.exp * 1000
            if (expiresAt <= Date.now()) return next(new Error("Chat authentication failed"))
            socket.data = {
                userId: String(user._id),
                organizationId: String(user.organizationId._id),
                role: user.role,
                expiresAt
            }
            next()
        } catch {
            next(new Error("Chat authentication failed"))
        }
    })

    io.on("connection", (socket) => {
         
        if (socket.data.expiresAt <= Date.now()) return socket.disconnect(true)
        socket.join("user:" + socket.data.userId)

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

module.exports = { initializeSocket }
