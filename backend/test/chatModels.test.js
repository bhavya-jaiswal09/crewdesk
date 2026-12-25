const assert = require("node:assert/strict")
const { test } = require("node:test")
const { Types } = require("mongoose")
const { Conversation } = require("../src/Models/Conversation.schema")
const { Message } = require("../src/Models/Message.schema")
const { ConversationReadState } = require("../src/Models/ConversationReadState.schema")

const id = () => new Types.ObjectId()

test("direct conversations store distinct participants in canonical order", async () => {
    const first = id()
    const second = id()
    const conversation = new Conversation({
        organizationId: id(), type: "direct", participantAId: second, participantBId: first
    })
    await conversation.validate()
    assert.deepEqual(
        [conversation.participantAId, conversation.participantBId].map(String),
        [first, second].map(String).sort()
    )
    await new Conversation({ organizationId: id(), type: "team", teamId: id() }).validate()
})

test("conversations reject incomplete or mixed direct and team shapes", async () => {
    const participant = id()
    for (const fields of [
        { type: "direct", participantAId: participant },
        { type: "direct", participantAId: participant, participantBId: participant },
        { type: "direct", participantAId: participant, participantBId: id(), teamId: id() },
        { type: "team" },
        { type: "team", teamId: id(), participantAId: participant },
        { type: "team", teamId: id(), participantBId: participant },
        { type: "invalid" }
    ]) {
        await assert.rejects(new Conversation({ organizationId: id(), ...fields }).validate(), {
            name: "ValidationError"
        })
    }
})

test("messages trim text and reject missing, non-string, blank or overlong content", async () => {
    const fields = { organizationId: id(), conversationId: id(), senderId: id(), clientMessageId: "fixture" }
    const message = new Message({ ...fields, content: "  <hello>  " })
    await message.validate()
    assert.equal(message.content, "<hello>")
    await new Message({ ...fields, content: "x".repeat(2000) }).validate()
    for (const content of [undefined, "", "   ", 123, "x".repeat(2001)]) {
        await assert.rejects(new Message({ ...fields, content }).validate(), { name: "ValidationError" })
    }
    await assert.rejects(new Message({ ...fields, clientMessageId: "", content: "Hello" }).validate(), {
        name: "ValidationError"
    })
})

test("read state requires both parts of the last-read position", async () => {
    const fields = { organizationId: id(), conversationId: id(), userId: id() }
    const lastReadMessageId = id()
    const lastReadMessageAt = new Date()
    await new ConversationReadState({ ...fields, lastReadMessageId, lastReadMessageAt }).validate()
    for (const position of [{ lastReadMessageId }, { lastReadMessageAt }]) {
        await assert.rejects(new ConversationReadState({ ...fields, ...position }).validate(), {
            name: "ValidationError"
        })
    }
})

test("chat schemas declare duplicate prevention and chronological history indexes", () => {
    const uniqueConversations = Conversation.schema.indexes().filter(([, options]) => options.unique)
    assert.deepEqual(uniqueConversations.map(([keys, options]) => [keys, options.partialFilterExpression]), [
        [{ organizationId: 1, participantAId: 1, participantBId: 1 }, { type: "direct" }],
        [{ organizationId: 1, teamId: 1 }, { type: "team" }]
    ])
    assert.ok(Message.schema.indexes().some(([keys, options]) =>
        options.unique && Object.keys(keys).join() === "organizationId,conversationId,senderId,clientMessageId"
    ))
    assert.ok(Message.schema.indexes().some(([keys]) =>
        Object.keys(keys).join() === "organizationId,conversationId,createdAt,_id" &&
        keys.createdAt === -1 && keys._id === -1
    ))
    assert.ok(ConversationReadState.schema.indexes().some(([keys, options]) =>
        options.unique && Object.keys(keys).join() === "organizationId,userId,conversationId"
    ))
})
