const mongoose = require("mongoose")
const {AppError} = require("../Utils/AppError")
const {Organization} = require("../Models/Organization.schema")
const validator = require("validator")
const bcrypt = require("bcrypt")
const { User } = require("../Models/User.schema")
const { safeUser, createManagedUser } = require("../Utils/managedUser")
const { getPaginationParams, getPaginationMetadata } = require("../Utils/pagination")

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

const organizationListParameters = new Set(["page", "skip", "limit", "search", "isActive", "sortBy", "sortOrder"])
const organizationSortFields = new Set(["name", "createdAt", "updatedAt"])

function getLegacyOrganizationPagination(skip, limit) {
    if (skip !== undefined && (!/^[0-9]+$/.test(skip) || !Number.isSafeInteger(Number(skip)))) {
        throw new AppError(400, "skip must be a non-negative safe integer")
    }
    if (limit === undefined) {
        if (skip !== undefined) throw new AppError(400, "limit is required with skip")
        return { limit: undefined, offset: 0 }
    }

    const pageSize = Number(limit)
    if (!/^[0-9]+$/.test(limit) || !Number.isSafeInteger(pageSize) || pageSize < 1) {
        throw new AppError(400, "limit must be a positive safe integer")
    }
    // Legacy skip is a zero-based page index.
    const offset = Number(skip ?? 0) * pageSize
    if (!Number.isSafeInteger(offset)) throw new AppError(400, "skip and limit exceed the supported offset")
    return { limit: pageSize, offset }
}

const getAllOrgs = async(req,res)=>{
    const query = req.query ?? {}
    for (const [key, value] of Object.entries(query)) {
        // Express's simple query parser leaves bracket notation in the key.
        const parameter = key.split("[")[0]
        if (organizationListParameters.has(parameter) && (key !== parameter || typeof value !== "string")) {
            throw new AppError(400, parameter + " must be a single string")
        }
    }

    const scope = {}
    if (query.isActive !== undefined) {
        if (query.isActive !== "true" && query.isActive !== "false") {
            throw new AppError(400, "isActive must be true or false")
        }
        scope.isActive = query.isActive === "true"
    }

    const search = query.search?.trim()
    if (search?.length > 100) throw new AppError(400, "search must be at most 100 characters")
    if (search) {
        scope.name = new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i")
    }

    const paginated = query.page !== undefined
    if (paginated && query.skip !== undefined) throw new AppError(400, "page and skip cannot be combined")
    const { page, limit, offset } = paginated
        ? getPaginationParams(query)
        : getLegacyOrganizationPagination(query.skip, query.limit)

    const { sortBy = "createdAt", sortOrder = "desc" } = query
    if (!organizationSortFields.has(sortBy)) throw new AppError(400, "sortBy must be name, createdAt, or updatedAt")
    if (sortOrder !== "asc" && sortOrder !== "desc") {
        throw new AppError(400, "sortOrder must be asc or desc")
    }

    const organizationsQuery = Organization.find(scope)
    if (paginated || query.sortBy !== undefined || query.sortOrder !== undefined) {
        const direction = sortOrder === "asc" ? 1 : -1
        organizationsQuery.sort({ [sortBy]: direction, _id: direction })
    }
    if (limit !== undefined) organizationsQuery.skip(offset).limit(limit)
    if (!paginated) return res.status(200).json({ data: await organizationsQuery })

    const [data, totalItems] = await Promise.all([
        organizationsQuery,
        Organization.countDocuments(scope)
    ])
    res.status(200).json({
        data,
        pagination: getPaginationMetadata(page, limit, totalItems)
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
