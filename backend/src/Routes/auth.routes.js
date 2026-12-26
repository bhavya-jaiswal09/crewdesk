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

router.post("/login",async(req,res)=>{
    const {email,password} = req.body ?? {}

    if(typeof email !== "string" || !email.trim() || typeof password !== "string" || !password){
        throw new AppError(400,"Email and password is required")
    }

    const foundUser = await User.findOne({email}).select("+password")

    if(!foundUser){
        throw new AppError(404, "User does not exist")
    }

    const isPasswordCorrect = await bcrypt.compare(password, foundUser.password)
    if(!isPasswordCorrect){
        throw new AppError(400, "Invalid Credential")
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
        maxAge : 24*60*60*1000,
        httpOnly : true,
        sameSite : "strict",
        //secure : true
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
    .clearCookie("token")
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
