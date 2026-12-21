const { AppError } = require("../Utils/AppError")

function assertOrganizationActive(user) {
    if (user.role === "owner") return
    if (!user.organizationId?._id) throw new AppError(403, "Organization unavailable")
    if (user.organizationId.isActive !== true) throw new AppError(403, "Organization inactive")
}

function isOrganizationActive(req, res, next) {
    assertOrganizationActive(req.user)
    next()
}

module.exports = { isOrganizationActive, assertOrganizationActive }
