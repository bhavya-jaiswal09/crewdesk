const mongoose = require("mongoose")
const { User } = require("../src/Models/User.schema")
const { Team } = require("../src/Models/Team.schema")
const { Conversation } = require("../src/Models/Conversation.schema")
const { Message } = require("../src/Models/Message.schema")

async function establishChatBoundaries({ apply = false, now = new Date() } = {}) {
    const missingBoundary = {
        $expr: { $or: [
            { $ne: [{ $type: "$teamJoinedAt" }, "date"] },
            { $lt: ["$teamJoinedAt", new Date(-8640000000000000)] },
            { $gt: ["$teamJoinedAt", new Date(8640000000000000)] }
        ] }
    }
    const result = { eligible: 0, skipped: 0, updated: 0 }
    for await (const employee of User.find({ role: "employee", ...missingBoundary }).lean().cursor()) {
        const { _id, teamId, organizationId } = employee
        if (!teamId || !organizationId || !await Team.exists({ _id: teamId, organizationId })) {
            result.skipped++
            continue
        }
        const conversation = await Conversation.findOne({ type: "team", teamId, organizationId }).lean()
        const latest = conversation && await Message.findOne({ organizationId, conversationId: conversation._id })
            .sort({ createdAt: -1, _id: -1 }).select("createdAt").lean()
        const teamJoinedAt = new Date(Math.max(now.getTime(), latest?.createdAt.getTime() ?? 0))
        result.eligible++
        if (apply) {
            const update = await User.updateOne(
                { _id, role: "employee", teamId, organizationId, ...missingBoundary },
                { $set: { teamJoinedAt } },
                { timestamps: false }
            )
            result.updated += update.modifiedCount
        }
    }
    return result
}

async function main() {
    const [database, replicaSet, ...flags] = process.argv.slice(2)
    const apply = flags.includes("--apply")
    if (!database || !replicaSet || !process.env.CHAT_ROLLOUT_DB_URL ||
        flags.some(flag => !["--apply", "--confirm-paused"].includes(flag)) ||
        (apply && !flags.includes("--confirm-paused"))) {
        throw new Error("Supply CHAT_ROLLOUT_DB_URL, database and replica-set names. Apply requires --apply --confirm-paused.")
    }
    try {
        await mongoose.connect(process.env.CHAT_ROLLOUT_DB_URL, { autoIndex: false, autoCreate: false })
        const hello = await mongoose.connection.db.admin().command({ hello: 1 })
        if (mongoose.connection.name !== database || hello.setName !== replicaSet) {
            throw new Error("Database name or replica-set name did not match. No records updated.")
        }
        console.log(apply ? "Applied" : "Dry run", await establishChatBoundaries({ apply }))
    } finally {
        await mongoose.disconnect()
    }
}

if (require.main === module) {
    main().catch(() => {
        console.error("Rollout failed. Check the connection, database and replica-set names, and apply flags.")
        process.exitCode = 1
    })
}

module.exports = { establishChatBoundaries }
