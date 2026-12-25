const mongoose = require("mongoose")

const MessageSchema = new mongoose.Schema({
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
    senderId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
        required: true,
        immutable: true
    },
    content: {
        type: String,
        cast: false,
        trim: true,
        required: true,
        maxLength: 2000
    },
    clientMessageId: {
        type: String,
        cast: false,
        trim: true,
        required: true,
        maxLength: 100,
        immutable: true
    }
}, { timestamps: true })

MessageSchema.index({ organizationId: 1, conversationId: 1, createdAt: -1, _id: -1 })
MessageSchema.index(
    { organizationId: 1, conversationId: 1, senderId: 1, clientMessageId: 1 },
    { unique: true }
)

const Message = mongoose.model("Message", MessageSchema)

module.exports = { Message }
