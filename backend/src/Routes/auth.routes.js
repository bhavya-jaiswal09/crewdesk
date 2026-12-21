const express = require("express")
const bcrypt = require("bcrypt")
const jwt = require("jsonwebtoken")
const { AppError } = require("../Utils/AppError")
const { User } = require("../Models/User.schema")
const { isLoggedIn, assertAccountActive } = require("../Middlewares/isLoggedIn")
const { isOrganizationActive, assertOrganizationActive } = require("../Middlewares/isOrgActive")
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
        expiresIn : "1d"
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

router.post("/logout", (req,res)=>{
    res
    .status(200)
    .clearCookie("token")
    .json({
        message : "user logged out"
    })
})

router.get("/me",isLoggedIn,isOrganizationActive, async(req,res)=>{

    const {name,email, role, isActive} = req.user
    res.json({
        message : "ok",
        data : {name,email,role,isActive}
    })
})


module.exports = {
    AuthRouter : router
}