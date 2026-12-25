const express = require("express")
const { isLoggedIn, authorize, isOrganizationActive } = require("../Middlewares")
const {
    getContacts, createDirectConversation, getTeamConversations, getRecentConversations,
    getMessages, updateReadState, getUnreadCounts
} = require("../Controllers/chat.controller")

const router = express.Router()

router.use(isLoggedIn, authorize("admin", "employee"), isOrganizationActive)
router.get("/contacts", getContacts)
router.post("/conversations/direct", createDirectConversation)
router.get("/conversations/teams", getTeamConversations)
router.get("/conversations", getRecentConversations)
router.get("/conversations/:id/messages", getMessages)
router.put("/conversations/:id/read-state", updateReadState)
router.get("/unread-counts", getUnreadCounts)

module.exports = { ChatRouter: router }
