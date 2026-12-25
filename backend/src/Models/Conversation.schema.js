const mongoose = require("mongoose")

const ConversationSchema = new mongoose.Schema({
    organizationId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "organization",
        required: true,
        immutable: true
    },
    type: {
        type: String,
        enum: ["direct", "team"],
        required: true,
        immutable: true
    },
    participantAId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
        immutable: true
    },
    participantBId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
        immutable: true
    },
    teamId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "Team",
        immutable: true
    },
    lastMessageAt: Date
}, { timestamps: true })

ConversationSchema.pre("validate", function () {
    if (this.type === "direct") {
        if (this.teamId != null) this.invalidate("teamId", "Direct conversations cannot have a team")
        if (!this.participantAId) this.invalidate("participantAId", "First participant is required")
        if (!this.participantBId) this.invalidate("participantBId", "Second participant is required")
        if (!this.participantAId || !this.participantBId) return

        const first = String(this.participantAId)
        const second = String(this.participantBId)
        if (first === second) {
            this.invalidate("participantBId", "Direct participants must be distinct")
        } else if (first > second) {
            const participant = this.participantAId
            this.participantAId = this.participantBId
            this.participantBId = participant
        }
    } else if (this.type === "team") {
        if (!this.teamId) this.invalidate("teamId", "Team is required")
        if (this.participantAId != null) this.invalidate("participantAId", "Team conversations cannot have direct participants")
        if (this.participantBId != null) this.invalidate("participantBId", "Team conversations cannot have direct participants")
    }
})

ConversationSchema.index(
    { organizationId: 1, participantAId: 1, participantBId: 1 },
    { unique: true, partialFilterExpression: { type: "direct" } }
)
ConversationSchema.index(
    { organizationId: 1, teamId: 1 },
    { unique: true, partialFilterExpression: { type: "team" } }
)

const Conversation = mongoose.model("Conversation", ConversationSchema)

module.exports = { Conversation }
