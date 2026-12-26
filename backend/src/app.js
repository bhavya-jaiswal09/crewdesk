require("dotenv").config()
const http = require("node:http")
const path = require("node:path")
const express = require("express")
const mongoose = require("mongoose")
const {AuthRouter} = require("./Routes/auth.routes")
const cors = require("cors")
const cookieParser = require("cookie-parser")
const { OwnerRouter } = require("./Routes/owner.routes")
const { AdminRouter } = require("./Routes/admin.routes")
const { EmployeeRouter } = require("./Routes/employee.routes")
const { AnalyticsRouter } = require("./Routes/analytics.routes")
const { ChatRouter } = require("./Routes/chat.routes")
const { initializeSocket } = require("./Sockets/chat.socket")
const { RevokedSession } = require("./Models/RevokedSession.schema")
const { Conversation } = require("./Models/Conversation.schema")
const { Message } = require("./Models/Message.schema")
const { ConversationReadState } = require("./Models/ConversationReadState.schema")
const { checkRequestOrigin, handleHttpError } = require("./Middlewares/httpSecurity")
const app = express()
const server = http.createServer(app)

const defaultOrigin = process.env.NODE_ENV === "production" ? "" : "http://localhost:5173"
const configuredOrigin = process.env.FRONTEND_ORIGIN?.trim() || defaultOrigin
const frontendOrigin = configuredOrigin === "*" ? "" : configuredOrigin
app.locals.frontendOrigin = frontendOrigin
if (process.env.TRUST_PROXY) app.set("trust proxy", process.env.TRUST_PROXY)

app.use(cors({
    origin: frontendOrigin || false,
    credentials: true
}))
app.use(cookieParser())
app.use(checkRequestOrigin)
app.use(express.json({ limit: "32kb" }))
app.use("/api/auth", AuthRouter)
app.use("/api/owner",OwnerRouter)
app.use("/api/admin", AdminRouter)
app.use("/api/employee", EmployeeRouter)
app.use("/api/analytics", AnalyticsRouter)
app.use("/api/chat", ChatRouter)

if (process.env.NODE_ENV === "production") {
    const frontendDist = path.resolve(__dirname, "../../frontend/dist")

    // Keep unmatched API and Socket.IO requests out of the React fallback.
    app.use(["/api", "/socket.io"], (_req, res) => res.sendStatus(404))
    app.use(express.static(frontendDist))
    app.get("/{*splat}", (req, res, next) => {
        const segments = req.params.splat ?? []
        if (segments[0] === "assets" || path.posix.extname(segments.join("/"))) return next()
        res.sendFile(path.join(frontendDist, "index.html"))
    })
}

mongoose.connect(process.env.DB_URL)
.then(async ()=>{
    // Wait for the chat and session indexes even when autoIndex is disabled.
    for (const model of [RevokedSession, Conversation, Message, ConversationReadState]) {
        await model.init()
        await model.createIndexes()
    }
    console.log("db connected successfully")

    const PORT = process.env.PORT || 8080
    app.locals.io = initializeSocket(server, frontendOrigin)
    server.listen(PORT, "0.0.0.0", ()=>{
        console.log("server is running on port", PORT)
    })
})
.catch(async ()=>{
    console.error("Could not start CrewDesk. Check database connectivity and required indexes.")
    process.exitCode = 1
    await mongoose.disconnect()
})


app.use(handleHttpError)
