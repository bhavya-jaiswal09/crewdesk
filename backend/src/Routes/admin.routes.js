const express = require("express")
const { isLoggedIn, isOrganizationActive, authorize } = require("../Middlewares/index")
const { addTeam, getAllTeams, deleteTeam, updateTeam, getTeamById } = require("../Controllers/admin.controller")
const router = express.Router()


router.post(
    "/teams",
    isLoggedIn,
    isOrganizationActive,
    authorize("admin"),
    addTeam
)

router.get(
    "/teams",
    isLoggedIn,
    isOrganizationActive,
    authorize("admin"),
    getAllTeams
)

router.get(
    "/teams/:id",
    isLoggedIn,
    isOrganizationActive,
    authorize("admin"),
    getTeamById
)

router.delete(
    "/teams/:id",
    isLoggedIn,
    isOrganizationActive,
    authorize("admin"),
    deleteTeam
)

router.patch(
    "/teams/:id",
    isLoggedIn,
    isOrganizationActive,
    authorize("admin"),
    updateTeam
)

module.exports = {
    AdminRouter : router
}