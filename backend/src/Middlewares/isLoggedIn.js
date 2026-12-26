const { AppError } = require("../Utils/AppError")
const jwt = require("jsonwebtoken")
const validator = require("validator")
const { User } = require("../Models/User.schema")
const { RevokedSession } = require("../Models/RevokedSession.schema")

function assertAccountActive(user) {
    if (user.isActive !== true) throw new AppError(403, "Account inactive")
}

function readSessionToken(token) {
    if(!token){
        throw new AppError(400, "Please log in")
    }

    if(typeof token !== "string" || !validator.isJWT(token)){
        throw new AppError(400, "please provide a valid token")
    }

    let claims
    try {
        claims = jwt.verify(token, process.env.JWT_SECRET)
    } catch {
        throw new AppError(401, "Please log in again")
    }
    if (!claims._id || typeof claims.jti !== "string" ||
        !validator.isUUID(claims.jti, 4) || !Number.isSafeInteger(claims.exp)) {
        throw new AppError(401, "Please log in again")
    }
    return claims
}

async function assertSessionActive(sessionId, expiresAt) {
    if (expiresAt <= Date.now() || await RevokedSession.exists({ sessionId }) || expiresAt <= Date.now()) {
        throw new AppError(401, "Please log in again")
    }
}

const isLoggedIn = async(req,res,next)=>{
    const claims = readSessionToken(req.cookies?.token)
    await assertSessionActive(claims.jti, claims.exp * 1000)

    const foundUser = await User.findById(claims._id)

    if(!foundUser){
        throw new AppError(404,"User not found")
    }

    assertAccountActive(foundUser)
    if (foundUser.role !== "owner") await foundUser.populate("organizationId")
    req.user = foundUser
    next()
}

module.exports = {
    isLoggedIn, assertAccountActive, readSessionToken, assertSessionActive
}
