const { AppError } = require("../Utils/AppError")
const jwt = require("jsonwebtoken")
const validator = require("validator")
const { User } = require("../Models/User.schema")

function assertAccountActive(user) {
    if (user.isActive !== true) throw new AppError(403, "Account inactive")
}

const isLoggedIn = async(req,res,next)=>{
    const {token} = req.cookies

    if(!token){
        throw new AppError(400, "Please log in")
    }

    if(!validator.isJWT(token)){
        throw new AppError(400, "please provide a valid token")
    }

    const originalObject = jwt.verify(token, process.env.JWT_SECRET)

    const foundUser = await User.findById(originalObject._id)

    if(!foundUser){
        throw new AppError(404,"User not found")
    }

    assertAccountActive(foundUser)
    if (foundUser.role !== "owner") await foundUser.populate("organizationId")
    req.user = foundUser
    next()
}

module.exports = {
    isLoggedIn, assertAccountActive
}