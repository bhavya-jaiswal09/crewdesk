const mongoose = require("mongoose")
const {AppError} = require("../Utils/AppError")
const {Organization} = require("../Models/Organization.schema")
const validator = require("validator")
const bcrypt = require("bcrypt")
const { User } = require("../Models/User.schema")
const { safeUser, createManagedUser } = require("../Utils/managedUser")

const createOrg = async(req,res)=>{
    const {name, isActive} = req.body

    if(!name || !name.trim() || name.trim().length > 100){
        throw new AppError(400, "Invalid Name")
    }

    const createdOrg = await Organization.create({
        name,
        isActive,
        createdBy : req.user._id
    })

    res
    .status(201)
    .json({
        message : "Organization Created",
        data : createdOrg
    })
}

const getAllOrgs = async(req,res)=>{
    const {skip, limit} = req.query
    const data = await Organization.find().limit(limit).skip(skip*limit)

    res.status(200)
    .json({
        data
    })
}

const getOrgsById = async(req,res)=>{
    const {id} = req.params

    if(!mongoose.Types.ObjectId.isValid(id)){
        throw new AppError(400,"Invalid Id")
    }

    const data = await Organization.findById(id)

    if(!data){
        throw new AppError(404,"Organization not found")
    }

    res.status(200)
    .json({
        data
    })
}

const deleteOrg = async(req,res)=>{
    const {id} = req.params

    if(!id || !mongoose.Types.ObjectId.isValid(id)){
        throw new AppError(400,"Invalid Id")
    }

    const data = await Organization.findByIdAndUpdate(id,{isActive:false},{returnDocument:"after"})

    if(!data){
        throw new AppError(404, "Organization does not exist")
    }

    res.status(200)
    .json({
        message : "Organization Deleted",
        data
    })
}

const updateOrg = async(req,res)=>{
    const {id} = req.params

    if(!id || !mongoose.Types.ObjectId.isValid(id)){
        throw new AppError(400,"Invalid Id")
    }

    const {name, isActive} = req.body

    if(!name.trim() || !name.trim().length > 100){
        throw new AppError(400,"Invalid name")
    }

    const updateOrg = await Organization.findByIdAndUpdate(id,{name,isActive},{runValidators:true, returnDocument:"after"})

    if(!updateOrg){
        throw new AppError(404,"Organization does not exist")
    }

    res.status(200)
    .json({
        message:"Organization updated",
        data : updateOrg
    })
}



const createAdmin = async(req,res)=>{
    const {id} = req.params

    if(!id || !mongoose.Types.ObjectId.isValid(id)){
        throw new AppError(400,"Invalid Id") 
    }

    const {email,password,name} = req.body ?? {}

    if(typeof email !== "string" || !validator.isEmail(email)){
        throw new AppError(400, "Invalid email")
    }

    if(typeof password !== "string" || !validator.isStrongPassword(password)){
        throw new AppError(400, "Password does not meet strength requirements")
    }

    if(typeof name !== "string" || name.trim().length > 20 || name.trim().length < 2){
        throw new AppError(400,"Invalid name")
    }

    const foundOrg = await Organization.findById(id)

    if(!foundOrg){
        throw new AppError(404,"Organization does not exists")
    }

    const hashedPassword = await bcrypt.hash(password,10)

    const createdAdmin = await createManagedUser({
        name,
        password : hashedPassword,
        email,
        role : "admin",
        organizationId : id,
        isActive : foundOrg.isActive
    })

    res.status(201)
    .json({
        data : safeUser(createdAdmin),
        message : foundOrg.isActive ? `Admin created under org ${foundOrg.name}` : `Admin created under org ${foundOrg.name} which is currently INACTIVE`
    })

}

const getAllAdmins = async(req,res)=>{
    const {id} = req.params

    if(!id || !mongoose.Types.ObjectId.isValid(id)){
        throw new AppError(400,"Invalid Id")
    }

    const foundOrg = await Organization.findById(id)

    if(!foundOrg){
        throw new AppError(404,"Organization does not exist")
    }

    const foundAdmins = await User.find({
        organizationId : foundOrg._id,
        role : "admin"
    })

    res.status(200)
    .json({
        data : foundAdmins.map(safeUser),
        message : foundOrg.isActive ? `Organization ACTIVE` : `Organization INACTIVE`
    })
}

const getAdminById = async(req,res)=>{
    const {id} = req.params

    if(!id || !mongoose.Types.ObjectId.isValid(id)){
        throw new AppError(400,"Invalid Id")
    }

    const foundUser = await User.findOne({ _id: id, role: "admin" })

    if(!foundUser){
        throw new AppError(404, "User does not exists")
    }

    const foundOrg = await Organization.findById(foundUser.organizationId)

    if (!foundOrg) throw new AppError(404, "Organization does not exist")

    res.status(200)
    .json({
        data : safeUser(foundUser),
        message : foundOrg.isActive ? `Organization ACTIVE` : `Organization INACTIVE`
    })
}


const activateAdmin = async(req,res)=>{
    const {id} = req.params

    if(!id || !mongoose.Types.ObjectId.isValid(id)){
        throw new AppError(400,"Invalid Id")
    }

    const foundUser = await User.findOne({ _id: id, role: "admin" })

    if(!foundUser){
        throw new AppError(404,"User does not exists")
    }

    foundUser.isActive = true

    await foundUser.save()

    res.status(200)
    .json({
        message : `${foundUser.name} activated successfully`,
        data : safeUser(foundUser)
    })
}


const deactivateAdmin = async(req,res) =>{
    const {id} = req.params

    if(!id || !mongoose.Types.ObjectId.isValid(id)){
        throw new AppError(400, "Invalid Id")
    }

    const foundUser = await User.findOne({ _id: id, role: "admin" })

    if(!foundUser){
        throw new AppError(404, "User does not exists")
    }

    foundUser.isActive = false

    await foundUser.save()

    res.status(200)
    .json({
        message : `${foundUser.name} deactivated successfully`,
        data : safeUser(foundUser)
    })
}



module.exports = {
    createOrg, getAllOrgs, getOrgsById, deleteOrg, updateOrg, createAdmin, getAllAdmins, getAdminById, activateAdmin, deactivateAdmin
}
