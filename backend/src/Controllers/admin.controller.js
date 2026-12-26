const { withChatLock } = require("../Utils/chatLock")
const { getTeamJoinBoundary } = require("../Services/chat.service")
const mongoose = require("mongoose")
const { Team } = require("../Models/Team.schema")
const {AppError} = require("../Utils/AppError")
const validator = require("validator")
const bcrypt = require("bcrypt")
const {User} = require("../Models/User.schema")
const {Task} = require("../Models/Task.schema")
const { safeUser, createManagedUser } = require("../Utils/managedUser")
const { getPaginationParams, getPaginationMetadata } = require("../Utils/pagination")

const relationshipTransaction = {
    readConcern: { level: "snapshot" },
    writeConcern: { w: "majority" }
}

const addTeam = async(req,res) =>{
    const {name} = req.body ?? {}

    if(typeof name !== "string" || !name.trim() || name.trim().length > 50){
        throw new AppError(400, "Name is Invalid")
    }

    const createdTeam = await Team.create({
        name,
        adminId : req.user._id,
        organizationId : req.user.organizationId._id
    })

    res.status(200)
    .json({
        message : "Team created successfully",
        data : createdTeam
    })
}

const teamListParameters = new Set(["page", "limit", "search", "isActive", "sortBy", "sortOrder"])
const teamSortFields = new Set(["name", "createdAt", "updatedAt"])

const getAllTeams = async(req,res) =>{
    const query = req.query ?? {}
    for (const [key, value] of Object.entries(query)) {
        // Express's simple query parser leaves bracket notation in the key.
        const parameter = key.split("[")[0]
        if (teamListParameters.has(parameter) && (key !== parameter || typeof value !== "string")) {
            throw new AppError(400, parameter + " must be a single string")
        }
    }

    const scope = { organizationId: req.user.organizationId._id }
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

    const { paginated, page, limit, offset } = getPaginationParams(query)
    const { sortBy = "createdAt", sortOrder = "desc" } = query
    if (!teamSortFields.has(sortBy)) throw new AppError(400, "sortBy must be name, createdAt, or updatedAt")
    if (sortOrder !== "asc" && sortOrder !== "desc") {
        throw new AppError(400, "sortOrder must be asc or desc")
    }

    const teamsQuery = Team.find(scope)
    if (paginated || query.sortBy !== undefined || query.sortOrder !== undefined) {
        const direction = sortOrder === "asc" ? 1 : -1
        teamsQuery.sort({ [sortBy]: direction, _id: direction })
    }
    if (!paginated) return res.status(200).json({ data: await teamsQuery })

    const [teams, totalItems] = await Promise.all([
        teamsQuery.skip(offset).limit(limit),
        Team.countDocuments(scope)
    ])
    res.status(200).json({
        data: teams,
        pagination: getPaginationMetadata(page, limit, totalItems)
    })
}

const getTeamById = async(req,res)=>{
    const {id} = req.params

    if(!mongoose.Types.ObjectId.isValid(id)){
        throw new AppError(400,"Invalid Id")
    }

    const foundTeam = await Team.findOne({
        _id : id,
        organizationId : req.user.organizationId._id
    })

    if(!foundTeam){
        throw new AppError(404,"Team does not exists")
    }

    res.status(200)
    .json({
        data : foundTeam
    })
}

const deleteTeam = async(req,res)=>{
    const {id} = req.params

    if(!mongoose.Types.ObjectId.isValid(id)){
        throw new AppError(400,"Invalid Id")
    }

    return withChatLock(req.user.organizationId._id, async () => {
        const foundTeam = await Team.findOne({
            _id : id,
            organizationId : req.user.organizationId._id
        })

        if(!foundTeam){
            throw new AppError(404,"Team does not exists")
        }

        foundTeam.isActive = false
        await foundTeam.save()
        req.app?.locals?.io?.to("organization:" + req.user.organizationId._id).emit("chat:access-changed")

        res.status(200)
        .json({
            message : "Team deleted successfully",
            //data : foundTeam
        })
    })
}

const updateTeam = async(req,res)=>{
    const {name, isActive} = req.body ?? {}
    const {id} = req.params

    if (!mongoose.isObjectIdOrHexString(id)) throw new AppError(400, "Invalid Id")
    if (name === undefined && isActive === undefined) throw new AppError(400, "Name or status is required")

    const changes = {}
    if (name !== undefined) {
        if (typeof name !== "string" || !name.trim() || name.trim().length > 50) {
            throw new AppError(400, "Invalid name")
        }
        changes.name = name.trim()
    }
    if (isActive !== undefined) {
        if (typeof isActive !== "boolean") throw new AppError(400, "Invalid team status")
        changes.isActive = isActive
    }

    return withChatLock(req.user.organizationId._id, async () => {
        const foundTeam = await Team.findOneAndUpdate(
            { _id: id, organizationId: req.user.organizationId._id },
            { $set: changes },
            { runValidators: true, returnDocument: "after" }
        )

        if(!foundTeam){
            throw new AppError(404,"team does not exists")
        }
        if (isActive !== undefined) {
            req.app?.locals?.io?.to("organization:" + req.user.organizationId._id).emit("chat:access-changed")
        }

        res.status(200)
        .json({
            message : "Team updated",
            data : foundTeam
        })
    })
}


async function lockOrganizationTeam(teamId, organizationId, session, requireActive = true) {
    if (!mongoose.isObjectIdOrHexString(teamId)) throw new AppError(400, "Invalid TeamId")
    const team = await Team.findOneAndUpdate(
        { _id: teamId, organizationId },
        { $inc: { __v: 1 } },
        { session, timestamps: false }
    )
    if (!team) throw new AppError(404, "Team not found")
    if (requireActive && team.isActive !== true) throw new AppError(409, "Team is inactive")
    return team
}

// Lock the employee document so team moves and task assignments cannot pass checks concurrently.
function lockEmployee(scope, session) {
    return User.findOneAndUpdate(scope, { $inc: { __v: 1 } }, { session, timestamps: false })
}

async function validateTaskAssignment(scope, teamId, session, { requireActive = true, keepHistory = false } = {}) {
    const employee = await lockEmployee(scope, session)
    if (!employee) throw new AppError(404, "Employee not found")
    if (requireActive && employee.isActive !== true) throw new AppError(409, "Employee is inactive")

    const team = await lockOrganizationTeam(teamId ?? employee.teamId, scope.organizationId, session, requireActive)
    if (!keepHistory && !team._id.equals(employee.teamId)) {
        throw new AppError(409, "Employee does not belong to the selected team")
    }
    return { employee, team }
}

const createEmployee = async (req, res) => {
    const { teamId } = req.params
    const organizationId = req.user.organizationId._id
    const { name, password, email } = req.body ?? {}

    if (typeof name !== "string" || name.trim().length < 2 || name.trim().length > 20) {
        throw new AppError(400, "Invalid name")
    }
    if (typeof email !== "string" || !validator.isEmail(email)) throw new AppError(400, "Invalid Email")
    if (typeof password !== "string" || !validator.isStrongPassword(password)) {
        throw new AppError(400, "Please enter a strong password")
    }

    const hashedPassword = await bcrypt.hash(password, 10)
    const createdEmployee = await withChatLock(organizationId, () =>
        mongoose.connection.transaction(async (session) => {
            const team = await lockOrganizationTeam(teamId, organizationId, session)
            const teamJoinedAt = await getTeamJoinBoundary(organizationId, team._id, session)
            return createManagedUser({
                password: hashedPassword,
                name,
                email,
                role: "employee",
                organizationId,
                teamId: team._id,
                teamJoinedAt
            }, session)
        }, relationshipTransaction)
    )

    res.status(201).json({
        message: "Employee (" + name + ") created successfully",
        data: safeUser(createdEmployee)
    })
}

const getAllEmployeesByTeamId = async(req,res)=>{
    const {teamId} = req.params

    if(!mongoose.Types.ObjectId.isValid(teamId)){
        throw new AppError(400,"Invalid Id")
    }

    const organizationId = req.user.organizationId._id
    const team = await Team.findOne({ _id: teamId, organizationId })
    if (!team) throw new AppError(404, "Team not found")
    const allEmployees = await User.find({ teamId, organizationId, role: "employee" })

    res.status(200)
    .json({
        data : allEmployees.map(safeUser)
    })
}

const employeeListParameters = new Set(["page", "limit", "search", "teamId", "isActive", "sortBy", "sortOrder"])
const employeeSortFields = new Set(["name", "createdAt", "updatedAt"])

const getAllEmployees = async(req,res)=>{
    const organizationId = req.user.organizationId._id
    const query = req.query ?? {}
    for (const [key, value] of Object.entries(query)) {
        // Express's simple query parser leaves bracket notation in the key.
        const parameter = key.split("[")[0]
        if (employeeListParameters.has(parameter) && (key !== parameter || typeof value !== "string")) {
            throw new AppError(400, parameter + " must be a single string")
        }
    }

    const scope = { organizationId, role: "employee" }
    if (query.teamId !== undefined) {
        if (!mongoose.isObjectIdOrHexString(query.teamId)) {
            throw new AppError(400, "teamId must be a valid ObjectId")
        }
        scope.teamId = query.teamId
    }
    if (query.isActive !== undefined) {
        if (query.isActive !== "true" && query.isActive !== "false") {
            throw new AppError(400, "isActive must be true or false")
        }
        scope.isActive = query.isActive === "true"
    }

    const search = query.search?.trim()
    if (search?.length > 100) throw new AppError(400, "search must be at most 100 characters")
    if (search) {
        const literal = new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i")
        scope.$or = [{ name: literal }, { email: literal }]
    }

    const { paginated, page, limit, offset } = getPaginationParams(query)
    const { sortBy = "createdAt", sortOrder = "desc" } = query
    if (!employeeSortFields.has(sortBy)) throw new AppError(400, "sortBy must be name, createdAt, or updatedAt")
    if (sortOrder !== "asc" && sortOrder !== "desc") {
        throw new AppError(400, "sortOrder must be asc or desc")
    }

    const direction = sortOrder === "asc" ? 1 : -1
    const employeesQuery = User.find(scope)
        .select("_id name email role organizationId teamId isActive createdAt updatedAt")
        .sort({ [sortBy]: direction, _id: direction })
    if (paginated) employeesQuery.skip(offset).limit(limit)

    const [employees, totalItems] = await Promise.all([
        employeesQuery.lean(),
        paginated ? User.countDocuments(scope) : undefined
    ])
    const teamIds = [...new Set(employees.map(employee => employee.teamId?.toString()).filter(Boolean))]
    const teams = teamIds.length
        ? await Team.find({ organizationId, _id: { $in: teamIds } }).select("_id name").lean()
        : []
    const teamNames = new Map(teams.map(team => [String(team._id), team.name]))

    const result = {
        data: employees.map(employee => ({
            ...employee,
            teamName: teamNames.get(employee.teamId?.toString()) ?? null
        }))
    }
    if (paginated) result.pagination = getPaginationMetadata(page, limit, totalItems)
    res.status(200).json(result)
}

const deleteEmployee = async(req,res)=>{
    const {employeeId} = req.params

    if(!mongoose.Types.ObjectId.isValid(employeeId)){
        throw new AppError(400, "Invalid Id")
    }

    return withChatLock(req.user.organizationId._id, async () => {
        const foundEmployee = await User.findOne({
            _id : employeeId,
            organizationId : req.user.organizationId._id,
            role : "employee"
        })

        if(!foundEmployee){
            throw new AppError(404,"User does not exists")
        }

        foundEmployee.isActive = false

        await foundEmployee.save()
        req.app?.locals?.io?.in("user:" + foundEmployee._id).disconnectSockets(true)

        res.status(200)
        .json({
            message : "User deleted"
        })
    })
}

const updateEmployee = async (req, res) => {
    const { employeeId } = req.params
    if (!mongoose.isObjectIdOrHexString(employeeId)) throw new AppError(400, "Invalid Id")

    const { teamId, isActive } = req.body ?? {}
    if (isActive !== undefined && typeof isActive !== "boolean") throw new AppError(400, "Invalid account status")

    const organizationId = req.user.organizationId._id
    return withChatLock(organizationId, async () => {
        const scope = { _id: employeeId, organizationId, role: "employee" }
        if (teamId === undefined) {
            const employee = isActive === undefined
                ? await User.findOne(scope)
                : await User.findOneAndUpdate(scope, { isActive }, { runValidators: true, returnDocument: "after" })
            if (!employee) throw new AppError(404, "Employee not found")
            if (isActive === false) req.app?.locals?.io?.in("user:" + employee._id).disconnectSockets(true)
            return res.status(200).json({ message: "User Updated", data: safeUser(employee) })
        }

        const { employee, moving } = await mongoose.connection.transaction(async (session) => {
            const current = await lockEmployee(scope, session)
            if (!current) throw new AppError(404, "Employee not found")

            const moving = !current.teamId?.equals(teamId)
            const team = await lockOrganizationTeam(teamId, organizationId, session, moving)
            if (moving) {
                const unfinishedTask = await Task.exists({
                    organizationId, assignedTo: current._id, status: { $ne: "completed" }
                }).session(session)
                if (unfinishedTask) throw new AppError(409, "Complete or reassign unfinished tasks before changing teams")
            }

            const changes = {}
            if (moving) {
                changes.teamId = team._id
                changes.teamJoinedAt = await getTeamJoinBoundary(organizationId, team._id, session)
            }
            if (isActive !== undefined) changes.isActive = isActive
            if (!moving && isActive === undefined) return { employee: current, moving }
            const employee = await User.findOneAndUpdate(scope, changes, { runValidators: true, returnDocument: "after", session })
            return { employee, moving }
        }, relationshipTransaction)

        if (isActive === false) {
            req.app?.locals?.io?.in("user:" + employee._id).disconnectSockets(true)
        } else if (moving) {
            req.app?.locals?.io?.to("user:" + employee._id).emit("chat:access-changed")
        }
        res.status(200).json({ message: "User Updated", data: safeUser(employee) })
    })
}

// admin APIs for Task

const createTask = async(req,res)=>{
    const {employeeId} = req.params

    if(!mongoose.Types.ObjectId.isValid(employeeId)){
        throw new AppError(400, "Invalid Id")
    }

    const organizationId = req.user.organizationId._id

    const {title, description, status, priority} = req.body ?? {}

    if(typeof title !== "string" || !title.trim() || title.trim().length > 100){
        throw new AppError(400, "Invalid title")
    }

    if(typeof description !== "string" || !description.trim() || description.trim().length > 300){
        throw new AppError(400, "Invalid description")
    }

    if(typeof status !== "string" || !status.trim() || !["todo", "in-progress", "completed"].includes(status.trim())){
        throw new AppError(400, "Invalid status")
    }

    if(typeof priority !== "string" || !priority.trim() || !["low", "medium", "high"].includes(priority.trim()))
    {
        throw new AppError(400, "Invalid priority")
    }

    const createdTask = await mongoose.connection.transaction(async (session) => {
        const { employee, team } = await validateTaskAssignment(
            { _id: employeeId, organizationId, role: "employee" }, undefined, session
        )
        return new Task({
            title,
            description,
            status,
            priority,
            organizationId,
            teamId : team._id,
            assignedTo : employee._id,
            createdBy : req.user._id
        }).save({ session })
    }, relationshipTransaction)

    res.status(201)
    .json({
        message : "Task created",
        data : createdTask
    })
}


async function addAssignedEmployeeNames(tasks, organizationId) {
    const employeeIds = [...new Set(tasks.map(task => task.assignedTo?.toString()).filter(Boolean))]
    const employees = employeeIds.length ? await User.find({
        _id: { $in: employeeIds },
        organizationId,
        role: "employee"
    }).select("_id name").lean() : []
    const namesById = new Map(employees.map(employee => [String(employee._id), employee.name]))

    return tasks.map(task => ({
        ...task,
        assignedEmployeeName: namesById.get(task.assignedTo?.toString()) ?? null
    }))
}

const taskListParameters = new Set([
    "page", "limit", "search", "status", "priority", "teamId", "assignedTo", "sortBy", "sortOrder"
])
const taskSortFields = new Set(["createdAt", "updatedAt", "title"])

const getAllTasks = async(req,res) =>{
    const organizationId = req.user.organizationId._id
    const query = req.query ?? {}
    for (const [key, value] of Object.entries(query)) {
        // Express's simple query parser leaves bracket notation in the key.
        const parameter = key.split("[")[0]
        if (taskListParameters.has(parameter) && (key !== parameter || typeof value !== "string")) {
            throw new AppError(400, parameter + " must be a single string")
        }
    }

    const scope = { organizationId }
    for (const field of ["status", "priority"]) {
        if (query[field] === undefined) continue
        const values = Task.schema.path(field).enumValues
        if (!values.includes(query[field])) {
            throw new AppError(400, field + " must be one of: " + values.join(", "))
        }
        scope[field] = query[field]
    }
    for (const field of ["teamId", "assignedTo"]) {
        if (query[field] === undefined) continue
        if (!mongoose.isObjectIdOrHexString(query[field])) {
            throw new AppError(400, field + " must be a valid ObjectId")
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
    if (!paginated) {
        const tasks = await tasksQuery.lean()
        return res.status(200).json({ data: await addAssignedEmployeeNames(tasks, organizationId) })
    }

    const [tasks, totalItems] = await Promise.all([
        tasksQuery.skip(offset).limit(limit).lean(),
        Task.countDocuments(scope)
    ])
    res.status(200).json({
        data: await addAssignedEmployeeNames(tasks, organizationId),
        pagination: getPaginationMetadata(page, limit, totalItems)
    })
}

const getTaskById = async(req,res)=>{
    const { taskId } = req.params

    if(!mongoose.Types.ObjectId.isValid(taskId))
    {
        throw new AppError(400, "Invalid ID")
    }

    const organizationId = req.user.organizationId._id
    const foundTask = await Task.findOne({
        _id : taskId,
        organizationId
    }).lean()
    const [task = null] = await addAssignedEmployeeNames(foundTask ? [foundTask] : [], organizationId)


    res
    .status(200)
    .json({
        data : task
    })
}

const deleteTask = async(req,res)=>{
    const { taskId } = req.params

    if(!mongoose.Types.ObjectId.isValid(taskId))
    {
        throw new AppError(400, "Invalid ID")
    }

    const data = await Task.findOneAndDelete({
        _id : taskId,
        organizationId : req.user.organizationId._id
    })

    if (!data) throw new AppError(404, "Task not found")

    res
    .status(200)
    .json({
        message : "Done"
    })

}

const updateTask = async(req,res)=>{
     const { taskId } = req.params

    if(!mongoose.Types.ObjectId.isValid(taskId))
    {
        throw new AppError(400, "Invalid ID")
    }

    const{title, description, status, priority, teamId, assignedTo} = req.body ?? {}

    if(typeof title !== "string" || !title.trim() || title.trim().length > 100)
    {
        throw new AppError(400, "Invalid title")
    }


    if(typeof description !== "string" || !description.trim() || description.trim().length > 300)
    {
        throw new AppError(400, "Invalid description")
    }


    if(typeof status !== "string" || !status.trim() || !["todo", "in-progress", "completed"].includes(status.trim()))
    {
        throw new AppError(400, "Invalid status")
    }


    if(typeof priority !== "string" || !priority.trim() || !["low", "medium", "high"].includes(priority.trim()))
    {
        throw new AppError(400, "Invalid priority")
    }


    if(!teamId || !mongoose.Types.ObjectId.isValid(teamId))
    {
        throw new AppError(400, "Invalid TeamId")
    }


    if(!assignedTo || !mongoose.Types.ObjectId.isValid(assignedTo))
    {
        throw new AppError(400, "Invalid EmployeeId")
    }


    const organizationId = req.user.organizationId._id
    const scope = { _id: taskId, organizationId }
    const updatedTask = await mongoose.connection.transaction(async (session) => {
        const existingTask = await Task.findOne(scope).session(session)
        if (!existingTask) throw new AppError(404, "Task not found")

        const changingAssignment = !existingTask.assignedTo?.equals(assignedTo) || !existingTask.teamId?.equals(teamId)
        const keepHistory = !changingAssignment && existingTask.status === "completed" && status.trim() === "completed"
        const { employee, team } = await validateTaskAssignment(
            { _id: assignedTo, organizationId, role: "employee" }, teamId, session,
            { requireActive: changingAssignment, keepHistory }
        )
        return Task.findOneAndUpdate(scope, {
            title,
            description,
            status,
            priority,
            teamId: team._id,
            assignedTo: employee._id
        }, {
            runValidators : true,
            returnDocument : "after",
            session
        })
    }, relationshipTransaction)

    res
    .status(200)
    .json({
        message : "Task updated",
        data : updatedTask
    })
}
   


module.exports = {
    addTeam,
    getAllTeams,
    getTeamById,
    deleteTeam,
    updateTeam,
    createEmployee,
    getAllEmployeesByTeamId,
    getAllEmployees,
    deleteEmployee,
    updateEmployee,
    createTask,
    getAllTasks,
    getTaskById,
    deleteTask,
    updateTask
    
}
