const mongoose = require("mongoose")

const ConversationReadStateSchema = new mongoose.Schema({
    organizationId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "organization",
        required: true,
        immutable: true
    },
    conversationId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "Conversation",
        required: true,
        immutable: true
    },
    userId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
        required: true,
        immutable: true
    },
    lastReadMessageId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "Message",
        required: true
    },
    lastReadMessageAt: {
        type: Date,
        required: true
    }
}, { timestamps: true })

ConversationReadStateSchema.index(
    { organizationId: 1, userId: 1, conversationId: 1 },
    { unique: true }
)

const ConversationReadState = mongoose.model("ConversationReadState", ConversationReadStateSchema)

module.exports = { ConversationReadState }
