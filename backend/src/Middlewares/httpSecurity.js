const { AppError } = require("../Utils/AppError")

function checkRequestOrigin(req, res, next) {
    const origin = req.get("origin")
    if (["POST", "PUT", "PATCH", "DELETE"].includes(req.method) &&
        origin && origin !== req.app.locals.frontendOrigin) {
        return next(new AppError(403, "Request origin is not allowed"))
    }
    next()
}

function handleHttpError(error, req, res, next) {
    if (res.headersSent) return next(error)
    if (error instanceof AppError) return res.status(error.status).json({ message: error.message })
    if (error.code === 11000) return res.status(409).json({ message: "A record with those details already exists." })
    if (error.type === "entity.too.large") return res.status(413).json({ message: "Request body is too large" })
    if (error.type === "entity.parse.failed" || ["ValidationError", "CastError"].includes(error.name)) {
        return res.status(400).json({ message: "Invalid request data" })
    }
    res.status(500).json({ message: "Could not complete the request. Try again." })
}

module.exports = { checkRequestOrigin, handleHttpError }
