const mongoose = require("mongoose")

const RevokedSessionSchema = new mongoose.Schema({
    sessionId: {
        type: String,
        required: true,
        unique: true
    },
    expiresAt: {
        type: Date,
        required: true
    }
})

RevokedSessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 })

const RevokedSession = mongoose.model("RevokedSession", RevokedSessionSchema)

module.exports = { RevokedSession }
