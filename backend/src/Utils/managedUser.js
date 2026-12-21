const { AppError } = require("./AppError")
const { User } = require("../Models/User.schema")

function safeUser(user) {
    const { _id, name, email, role, organizationId, teamId, isActive, createdAt, updatedAt, __v } = user
    return { _id, name, email, role, organizationId, teamId, isActive, createdAt, updatedAt, __v }
}

async function createManagedUser(fields, session) {
    try {
        return await new User(fields).save({ session })
    } catch (error) {
        if (error.hasErrorLabel?.("TransientTransactionError")) throw error
        if (error.code === 11000) throw new AppError(409, "That email address is already in use.")
        if (error.name === "ValidationError") throw new AppError(400, "Invalid account information")
        throw new AppError(500, "Could not create the account")
    }
}

module.exports = { safeUser, createManagedUser }
