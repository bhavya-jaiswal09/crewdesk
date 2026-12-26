const pendingByOrganization = new Map()

async function withChatLock(organizationId, work) {
    if (!organizationId) return work()
    const key = String(organizationId).toLowerCase()
    const previous = pendingByOrganization.get(key)
    let release
    const current = new Promise(resolve => { release = resolve })
    pendingByOrganization.set(key, current)

    // Each operation waits for the one ahead of it in this organization.
    await previous
    try {
        return await work()
    } finally {
        release()
        if (pendingByOrganization.get(key) === current) pendingByOrganization.delete(key)
    }
}

module.exports = { withChatLock }
