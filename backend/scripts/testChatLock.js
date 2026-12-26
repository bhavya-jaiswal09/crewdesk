const chatLock = require("../src/Utils/chatLock")
const withChatLock = chatLock.withChatLock
let gate

process.on("message", ({ command, organizationId }) => {
    if (command === "hold") {
        gate = { organizationId, entries: 0 }
        process.send("armed")
    }
    if (command === "release") gate.release()
})

chatLock.withChatLock = async (organizationId, work) => {
    const current = gate?.organizationId === String(organizationId) ? gate : null
    const entry = current ? ++current.entries : 0
    if (entry) process.send("queued:" + entry)
    try {
        return await withChatLock(organizationId, async () => {
            if (entry === 1) {
                await new Promise(resolve => {
                    current.release = resolve
                    process.send("held")
                })
            }
            return work()
        })
    } finally {
        if (entry) process.send("finished:" + entry)
        if (entry === 2) gate = undefined
    }
}

const chatSocket = require("../src/Sockets/chat.socket")
const initializeSocket = chatSocket.initializeSocket
chatSocket.initializeSocket = (server, origin) => {
    const io = initializeSocket(server, origin)
    let droppedContent
    let duplicateMessage
    const pausedUsers = new Map()
    io.use((socket, next) => {
        const queue = pausedUsers.get(socket.data.userId)
        if (!queue) return next()
        queue.push(() => { if (socket.conn.readyState === "open") next() })
    })
    io.on("connection", socket => {
        const packet = socket.packet
        socket.packet = function (outgoing) {
            if (outgoing.data?.[0] === "chat:message" && outgoing.data[1].content === "Phase10B tabs") {
                duplicateMessage = outgoing.data[1]
            }
            if (droppedContent && JSON.stringify(outgoing.data)?.includes(droppedContent)) return
            return packet.call(this, outgoing)
        }
    })
    process.on("message", ({ command, userId, content }) => {
        const sockets = io.sockets.adapter.rooms.get("user:" + userId)
        if (command === "interrupt") {
            pausedUsers.set(userId, [])
            for (const id of sockets ?? []) io.sockets.sockets.get(id)?.conn.close()
            process.send("interrupted")
        }
        if (command === "resume") {
            const queue = pausedUsers.get(userId) ?? []
            pausedUsers.delete(userId)
            for (const resume of queue) resume()
            process.send("resumed")
        }
        if (command === "duplicate") {
            if (!duplicateMessage) return process.send("missing-duplicate-fixture")
            io.to("user:" + userId).emit("chat:message", duplicateMessage)
            process.send("duplicate-sent")
        }
        if (command === "socketCount") process.send(sockets?.size ?? 0)
        if (command === "dropContent") {
            droppedContent = content
            process.send("drop-set")
        }
    })
    return io
}
