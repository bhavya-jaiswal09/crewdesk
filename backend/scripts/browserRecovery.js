const assert = require("node:assert/strict")
const { randomUUID } = require("node:crypto")

async function verifyBrowserRecovery({ call, evaluate, until, connection, recovery }) {
    const thread = '[aria-label="Message thread"]'
    async function button(text, area = "main") {
        const find = `[...document.querySelectorAll(${JSON.stringify(area + " button")})]
            .find(node => node.textContent.trim() === ${JSON.stringify(text)})`
        await until(() => evaluate("!!(" + find + ")"), "Missing button: " + text)
        await evaluate("(" + find + ").click()")
    }
    const connected = () => evaluate(`[...document.querySelectorAll('main [role=status]')]
        .some(node => node.textContent.trim() === 'Connected')`)
    await evaluate(`document.querySelector('[aria-label="Back to conversations"]').click()`)
    await evaluate(`const search = document.querySelector("input[type=search]");
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(search, "");
        search.dispatchEvent(new Event("input", { bubbles: true }));`)
    await button("Teams")
    await until(() => evaluate(`[...document.querySelectorAll('main button')].some(node => node.textContent.includes('First team'))`),
        "Current team was missing")
    await evaluate(`[...document.querySelectorAll('main button')].find(node => node.textContent.includes('First team')).click()`)
    await until(() => evaluate(`document.querySelector(${JSON.stringify(thread)})?.textContent.includes('Before rollout')`),
        "Initial team history did not render")

    const content = "Phase10B " + randomUUID()
    for (const [cycle, count] of [[1, 35], [2, 105]]) {
        await recovery.control("interrupt", "interrupted")
        await until(async () => !await connected(), "Chrome did not observe the transport interruption")
        const expected = Array.from({ length: count }, (_, index) => content + " " + cycle + "." + index)
        await recovery.send(expected)

        const observed = []
        let pause
        const paused = new Promise(resolve => { pause = resolve })
        function intercept(event) {
            const message = JSON.parse(event.data)
            if (message.method === "Network.requestWillBeSent") {
                const url = new URL(message.params.request.url)
                if (url.pathname.includes("/api/chat/")) observed.push(url.pathname + "?" + [...url.searchParams.keys()].join(","))
            }
            if (message.method === "Fetch.requestPaused") pause(message.params)
        }
        connection.addEventListener("message", intercept)
        await call("Fetch.enable", { patterns: [{
            urlPattern: "*/api/chat/conversations/*/messages*"
        }] })
        try {
            await recovery.control("resume", "resumed")
            await until(connected, "Chrome did not reconnect")
            const observed = []
        let pausedId
            paused.then(value => { pausedId = value })
            await until(() => Boolean(pausedId), "Reconnect did not request the missing page in cycle " + cycle)
            assert.ok(new URL(pausedId.request.url).searchParams.has("after"), "Expected cursor-based history recovery")
            const live = content + " live " + cycle
            await recovery.send([live])
            expected.push(live)
            await call("Fetch.continueRequest", { requestId: pausedId.requestId })
            await call("Fetch.disable")
            const readThread = () => evaluate(`[...document.querySelectorAll('[aria-label="Messages"] p')]
                .map(node => node.textContent).filter(text => text.startsWith(${JSON.stringify(content)}))`)
            await until(async () => (await readThread()).includes(expected.at(-1)), "Recovered messages did not render")
            const actual = await readThread()
            assert.deepEqual(actual.filter(text => expected.includes(text)), expected)
        } catch (error) {
            const state = await evaluate(`document.querySelector('main').textContent.slice(0, 250)`)
            throw new Error(error.message + " | " + observed.join(" / ") + " | " + state)
        } finally {
            connection.removeEventListener("message", intercept)
            await call("Fetch.disable")
            await recovery.control("resume", "resumed")
        }
    }

    // Leave the team thread while its recovery request is paused.
    await recovery.control("interrupt", "interrupted")
    await until(async () => !await connected(), "Chrome did not disconnect before switching conversations")
    const switchMessage = content + " switch"
    await recovery.send([switchMessage])
    let pausedSwitch
    function interceptSwitch(event) {
        const message = JSON.parse(event.data)
        if (message.method === "Fetch.requestPaused") pausedSwitch = message.params.requestId
    }
    connection.addEventListener("message", interceptSwitch)
    await call("Fetch.enable", { patterns: [{
        urlPattern: "*/api/chat/conversations/" + recovery.conversationId + "/messages*"
    }] })
    try {
        await recovery.control("resume", "resumed")
        await until(() => Boolean(pausedSwitch), "Team recovery was not paused before switching")
        await evaluate(`document.querySelector('[aria-label="Back to conversations"]').click()`)
        await button("Direct")
        await until(() => evaluate(`[...document.querySelectorAll('main button')].some(node => node.textContent.includes('Recipient'))`),
            "Direct conversation missing during recovery")
        await evaluate(`[...document.querySelectorAll('main button')].find(node => node.textContent.includes('Recipient')).click()`)
        await until(() => evaluate(`document.querySelector('[aria-label="Message thread"] h2')?.textContent === 'Recipient'`),
            "The selected direct conversation did not render")
    } finally {
        connection.removeEventListener("message", interceptSwitch)
        await call("Fetch.disable")
    }
    assert.equal(await evaluate(`document.querySelector('[aria-label="Message thread"]').textContent.includes(${JSON.stringify(switchMessage)})`), false)
    await evaluate(`document.querySelector('[aria-label="Back to conversations"]').click()`)
    await button("Teams")
    await until(() => evaluate(`[...document.querySelectorAll('main button')].some(node => node.textContent.includes('First team'))`),
        "Team missing after switching to the direct conversation")
    await evaluate(`[...document.querySelectorAll('main button')].find(node => node.textContent.includes('First team')).click()`)
    await until(() => evaluate(`document.querySelector('[aria-label="Messages"]')?.textContent.includes(${JSON.stringify(switchMessage)})`),
        "Fresh team history did not include the missed message")
    const lost = "Phase10B lost acknowledgement " + randomUUID()
    await recovery.control("dropContent", "drop-set", lost)
    await evaluate("document.querySelector('textarea').focus()")
    await call("Input.insertText", { text: lost })
    await until(() => evaluate("!!document.querySelector('main form button[type=submit]:not(:disabled)')"), "Team composer did not enable")
    await evaluate("document.querySelector('main form button[type=submit]').click()")
    const originalId = await recovery.savedId(lost)
    await until(() => evaluate(`[...document.querySelectorAll('main button')].some(node => node.textContent === 'Retry')`),
        "Lost acknowledgement did not expose Retry")
    await recovery.control("dropContent", "drop-set")
    await button("Retry")
    await until(() => evaluate(`[...document.querySelectorAll('[aria-label="Messages"] p')]
        .filter(node => node.textContent === ${JSON.stringify(lost)}).length === 1 &&
        ![...document.querySelectorAll('main button')].some(node => node.textContent === 'Retry')`),
    "Retry did not clear the failed message")
    assert.equal(await recovery.savedId(lost), originalId)
    await recovery.control("interrupt", "interrupted")
    await until(async () => !await connected(), "Chrome did not disconnect before transfer")
    await recovery.transfer()
    await recovery.control("resume", "resumed")
    await until(connected, "Chrome did not reconnect after transfer")
    await until(() => evaluate(`!document.querySelector(${JSON.stringify(thread)})`), "Former team thread remained open after transfer")
    assert.equal(await evaluate(`document.querySelector('main').textContent.includes('Before rollout')`), false)
}

module.exports = { verifyBrowserRecovery }

async function verifyBrowserTabs({ call, evaluate, until, recovery }) {
    const badge = `nav a[href="/employee/messages"] [aria-label$="unread messages"]`
    const totals = () => evaluate(`[document, window.otherChatTab.document].map(doc =>
        Number(doc.querySelector(${JSON.stringify(badge)})?.getAttribute('aria-label').split(' ')[0] ?? 0))`)
    await evaluate(`window.otherChatTab = window.open('/employee/overview', 'crewdesk-second-tab'); true`)
    await until(() => evaluate(`window.otherChatTab?.location.pathname === '/employee/overview' &&
        !!window.otherChatTab?.document.querySelector('main')`), "Second tab did not load")
    await until(async () => await recovery.socketCount() === 2, "Expected two browser sessions sharing one cookie")
    const before = await recovery.unread()
    const incoming = await recovery.sendDirect()
    await until(async () => (await totals()).every(total => total === before + 1), "Both sidebar badges did not increment")
    assert.equal(await recovery.unread(), before + 1)
    await recovery.sendDirect(incoming)
    await recovery.control("duplicate", "duplicate-sent")
    assert.equal(await recovery.unread(), before + 1)
    assert.deepEqual(await totals(), [before + 1, before + 1])

    await call("Page.bringToFront")
    const find = `[...document.querySelectorAll('[aria-label="Conversation list"] button')]
        .find(node => node.textContent.includes('Recipient'))`
    await until(() => evaluate("!!(" + find + ")"), "Direct conversation with unread content was missing")
    await evaluate("(" + find + ").click()")
    await until(() => evaluate(`document.querySelector('[aria-label="Messages"]')?.textContent.includes('Phase10B tabs')`),
        "Unread direct message did not render")
    await evaluate(`const thread = document.querySelector('[aria-label="Messages"]'); thread.scrollTop = thread.scrollHeight`)
    await until(async () => (await totals()).every(total => total === before), "Reading in one tab did not update the other badge")
    assert.equal(await recovery.unread(), before)
    await evaluate(`document.querySelector('textarea').focus()`)
    await call("Input.insertText", { text: "Phase10B own message" })
    await until(() => evaluate("!!document.querySelector('main form button[type=submit]:not(:disabled)')"), "Direct composer did not enable")
    await evaluate("document.querySelector('main form button[type=submit]').click()")
    await recovery.savedDirect()
    assert.equal(await recovery.unread(), before)
    assert.deepEqual(await totals(), [before, before])
}

module.exports.verifyBrowserTabs = verifyBrowserTabs
