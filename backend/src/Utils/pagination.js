const { AppError } = require("./AppError")

function parsePositiveInteger(value, name, fallback, max = Number.MAX_SAFE_INTEGER) {
    if (value === undefined) return fallback
    const number = typeof value === "string" && /^[0-9]+$/.test(value) ? Number(value) : NaN
    if (!Number.isSafeInteger(number) || number < 1 || number > max) {
        throw new AppError(400, name + " must be an integer between 1 and " + max)
    }
    return number
}

function getPaginationParams(query) {
    const paginated = query.page !== undefined || query.limit !== undefined
    const page = parsePositiveInteger(query.page, "page", 1)
    const limit = parsePositiveInteger(query.limit, "limit", 10, 100)
    const offset = (page - 1) * limit
    if (!Number.isSafeInteger(offset)) throw new AppError(400, "page and limit exceed the supported offset")

    return { paginated, page, limit, offset }
}

function getPaginationMetadata(page, limit, totalItems) {
    const totalPages = Math.ceil(totalItems / limit)
    return {
        page,
        limit,
        totalItems,
        totalPages,
        hasNextPage: page < totalPages,
        hasPreviousPage: page > 1
    }
}

module.exports = { getPaginationParams, getPaginationMetadata }
