const mongoose = require("mongoose")
const {Task} = require("../Models/Task.schema")
const {AppError} = require("../Utils/AppError")
const {User} = require("../Models/User.schema")

const getAllTasks = async(req,res)=>{
    const allTasks = await Task.find({
        assignedTo : req.user._id,
        organizationId : req.user.organizationId._id
    })

    res.status(200)
    .json({
        data : allTasks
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