const mongoose = require("mongoose")
const {AppError} = require("../Utils/AppError")
const {Organization} = require("../Models/Organization.schema")

const createOrg = async(req,res)=>{
    const {name, isActive} = req.body

    if(!name.trim() || name.trim().length > 100){
        throw new AppError(400, "Invalid Name")
    }

    const createdOrg = await Organization.create({
        name,
        isActive,
        createdBy : req.user_id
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

module.exports = {
    createOrg, getAllOrgs, getOrgsById, deleteOrg, updateOrg
}
