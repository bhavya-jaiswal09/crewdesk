const mongoose = require("mongoose")
const {Task} = require("../Models/Task.schema")
const {AppError} = require("../Utils/AppError")
const {User} = require("../Models/User.schema")
const { getPaginationParams, getPaginationMetadata } = require("../Utils/pagination")

const taskListParameters = new Set(["page", "limit", "search", "status", "priority", "sortBy", "sortOrder"])
const taskSortFields = new Set(["createdAt", "updatedAt", "title"])

const getAllTasks = async(req,res)=>{
    const query = req.query ?? {}
    for (const [key, value] of Object.entries(query)) {
        // Express's simple query parser leaves bracket notation in the key.
        const parameter = key.split("[")[0]
        if (taskListParameters.has(parameter) && (key !== parameter || typeof value !== "string")) {
            throw new AppError(400, parameter + " must be a single string")
        }
    }

    const scope = {
        assignedTo : req.user._id,
        organizationId : req.user.organizationId._id
    }
    for (const field of ["status", "priority"]) {
        if (query[field] === undefined) continue
        const values = Task.schema.path(field).enumValues
        if (!values.includes(query[field])) {
            throw new AppError(400, field + " must be one of: " + values.join(", "))
        }
        scope[field] = query[field]
    }

    const search = query.search?.trim()
    if (search?.length > 100) throw new AppError(400, "search must be at most 100 characters")
    if (search) {
        const literal = new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i")
        scope.$or = [{ title: literal }, { description: literal }]
    }

    const { paginated, page, limit, offset } = getPaginationParams(query)
    const { sortBy = "createdAt", sortOrder = "desc" } = query
    if (!taskSortFields.has(sortBy)) throw new AppError(400, "sortBy must be createdAt, updatedAt, or title")
    if (sortOrder !== "asc" && sortOrder !== "desc") {
        throw new AppError(400, "sortOrder must be asc or desc")
    }

    const tasksQuery = Task.find(scope)
    if (paginated || query.sortBy !== undefined || query.sortOrder !== undefined) {
        const direction = sortOrder === "asc" ? 1 : -1
        tasksQuery.sort({ [sortBy]: direction, _id: direction })
    }
    if (!paginated) return res.status(200).json({ data: await tasksQuery })

    const [tasks, totalItems] = await Promise.all([
        tasksQuery.skip(offset).limit(limit),
        Task.countDocuments(scope)
    ])
    res.status(200).json({
        data: tasks,
        pagination: getPaginationMetadata(page, limit, totalItems)
    })
}

const getTaskById = async(req,res)=>{
    const {taskId} = req.params

    if(!mongoose.Types.ObjectId.isValid(taskId)){
        throw new AppError(400,"Invalid Task ID")
    }

    const data = await Task.findOne({
        _id : taskId,
        assignedTo : req.user._id,
        organizationId : req.user.organizationId._id
    })

    if(!data){
        throw new AppError(404,"Task not found")
    }

    res.status(200)
    .json({
        data
    })
}

const updateTaskEmployee = async(req,res)=>{
    const {status} = req.body
    const {taskId} = req.params

    if(!mongoose.Types.ObjectId.isValid(taskId)){
        throw new AppError(400,"Invalid Task Id")
    }

    if(!status || !["todo", "in-progress", "completed"].includes(status)){
        throw new AppError(400,"Invalid Status")
    }

    const organizationId = req.user.organizationId._id
    const scope = { _id: taskId, assignedTo: req.user._id, organizationId }
    const options = { runValidators: true, returnDocument: "after" }
    const data = status === "completed"
        ? await Task.findOneAndUpdate(scope, { status }, options)
        : await mongoose.connection.transaction(async (session) => {
            // Share the employee write with team transfers before allowing unfinished work.
            const employee = await User.findOneAndUpdate(
                { _id: req.user._id, organizationId, role: "employee", isActive: true },
                { $inc: { __v: 1 } },
                { session, timestamps: false }
            )
            if (!employee) throw new AppError(403, "Account unavailable")
            const task = await Task.findOne(scope).session(session)
            if (!task) throw new AppError(404, "Task not found")
            if (!task.teamId?.equals(employee.teamId)) {
                throw new AppError(409, "An administrator must reassign this task before it can be reopened")
            }
            return Task.findOneAndUpdate(scope, { status }, { ...options, session })
        })

    if (!data) throw new AppError(404, "Task not found")

    res.status(200)
    .json({
        message : "Task updated",
        data
    })

}

module.exports = {
    getAllTasks,
    getTaskById,
    updateTaskEmployee       
}
