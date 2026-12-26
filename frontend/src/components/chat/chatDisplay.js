export function conversationName(conversation) {
  return conversation.team?.name ?? conversation.contact?.name ?? 'Conversation'
}

export function initials(name) {
  return name.trim().split(/\s+/).slice(0, 2).map((word) => word.charAt(0)).join('').toUpperCase()
}

export function mergeMessages(...groups) {
  return [...new Map(groups.flat().map((message) => [message._id, message])).values()]
    .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt) || a._id.localeCompare(b._id))
}
