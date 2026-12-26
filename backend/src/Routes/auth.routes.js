const express = require("express")
const { randomUUID } = require("node:crypto")
const bcrypt = require("bcrypt")
const jwt = require("jsonwebtoken")
const { AppError } = require("../Utils/AppError")
const { User } = require("../Models/User.schema")
const { RevokedSession } = require("../Models/RevokedSession.schema")
const { isLoggedIn, assertAccountActive, readSessionToken } = require("../Middlewares/isLoggedIn")
const { isOrganizationActive, assertOrganizationActive } = require("../Middlewares/isOrgActive")
const { withChatLock } = require("../Utils/chatLock")
const router = express.Router()
const loginAttempts = new Map()
const fallbackHash = bcrypt.hashSync(randomUUID(), 10)

function cookieOptions() {
    return { httpOnly: true, sameSite: "strict", secure: process.env.NODE_ENV === "production", path: "/" }
}

router.post("/login",async(req,res)=>{
    const ip = req.ip
    if (ip) {
        const attempts = loginAttempts.get(ip) ?? 0
        if (attempts >= 20) throw new AppError(429, "Too many sign-in attempts. Try again in a minute.")
        if (attempts === 0) setTimeout(() => loginAttempts.delete(ip), 60000).unref()
        loginAttempts.set(ip, attempts + 1)
    }

    const {email,password} = req.body ?? {}

    if(typeof email !== "string" || !email.trim() || typeof password !== "string" || !password){
        throw new AppError(400,"Email and password is required")
    }

    const foundUser = await User.findOne({email}).select("+password")

    const isPasswordCorrect = await bcrypt.compare(password, foundUser?.password ?? fallbackHash)
    if(!foundUser || !isPasswordCorrect){
        throw new AppError(400, "Invalid credentials")
    }

    assertAccountActive(foundUser)
    if (foundUser.role !== "owner") await foundUser.populate("organizationId")
    assertOrganizationActive(foundUser)

    const token = jwt.sign({_id : foundUser._id}, process.env.JWT_SECRET,{
        expiresIn : "1d",
        jwtid: randomUUID()
    })

    res
    .status(200)
    .cookie("token",token, {
        ...cookieOptions(),
        maxAge : 24*60*60*1000
    })
    .json({
        message : "user logged in"
    })
    
})

router.post("/logout", async (req,res)=>{
    let claims
    try {
        claims = readSessionToken(req.cookies?.token)
    } catch {
        // Expired, missing or legacy cookies have no usable session to revoke.
    }

    if (claims) {
        try {
            const user = await User.findById(claims._id).select("organizationId").lean()
            await withChatLock(user?.organizationId, async () => {
                try {
                    await RevokedSession.updateOne(
                        { sessionId: claims.jti },
                        { $setOnInsert: { expiresAt: new Date(claims.exp * 1000) } },
                        { upsert: true, runValidators: true }
                    )
                } catch (error) {
                    // A concurrent logout may have inserted this session first.
                    if (error.code !== 11000) throw error
                }
                req.app?.locals?.io?.in("session:" + claims.jti).disconnectSockets(true)
            })
        } catch {
            throw new AppError(503, "Could not log out. Try again.")
        }
    }

    res
    .status(200)
    .clearCookie("token", cookieOptions())
    .json({
        message : "user logged out"
    })
})

router.get("/me",isLoggedIn,isOrganizationActive, async(req,res)=>{

    const {_id, name,email, role, isActive} = req.user
    res.json({
        message : "ok",
        data : {_id,name,email,role,isActive}
    })
})


module.exports = {
    AuthRouter : router
}
