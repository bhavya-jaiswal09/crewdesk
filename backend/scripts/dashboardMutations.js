const assert = require("node:assert/strict")

async function verifyDashboardMutations({ role, call, evaluate, navigate, until, password, connection }) {
    const main = "main"
    const dialog = "dialog[open]"
    function lookup(text, area) {
        return `[...document.querySelectorAll(${JSON.stringify(area + " button")})]
            .find(node => node.textContent.trim() === ${JSON.stringify(text)} || node.getAttribute('aria-label') === ${JSON.stringify(text)})`
    }
    async function click(text, area = main) {
        const target = lookup(text, area)
        await until(() => evaluate("!!(" + target + ")"), "Control unavailable: " + text)
        await evaluate("(" + target + ").click()")
    }
    async function fill(selector, value) {
        await until(() => evaluate("!!document.querySelector(" + JSON.stringify(selector) + ")"), "Input unavailable: " + selector)
        await evaluate(`const input = document.querySelector(${JSON.stringify(selector)});
            const prototype = input.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
            Object.getOwnPropertyDescriptor(prototype, "value").set.call(input, ${JSON.stringify(value)});
            input.dispatchEvent(new Event('input', { bubbles: true }));`)
    }
    async function choose(selector, label) {
        const option = `[...(document.querySelector(${JSON.stringify(selector)})?.options ?? [])].find(item =>
            item.textContent.trim() === ${JSON.stringify(label)} || item.value === ${JSON.stringify(label)})`
        await until(() => evaluate("!!(" + option + ")"), "Option unavailable: " + label)
        await evaluate(`const select = document.querySelector(${JSON.stringify(selector)});
            select.value = (${option}).value;
            select.dispatchEvent(new Event('change', { bubbles: true }));`)
    }
    async function submit() {
        await until(() => evaluate("!!document.querySelector('dialog[open] button[type=submit]:not(:disabled)')"),
            "Dialog form did not enable submission")
        await evaluate("document.querySelector('dialog[open] button[type=submit]').click()")
        await until(() => evaluate("!document.querySelector('dialog[open]')"), "Dialog did not close after submission")
    }
    async function shown(text, area = main) {
        await until(() => evaluate(`document.querySelector(${JSON.stringify(area)})?.textContent.includes(${JSON.stringify(text)})`),
            "Expected text was missing: " + text)
    }

    if (role === "owner") {
        await navigate("/owner/organizations")
        const opener = lookup("Create organization", main)
        await until(() => evaluate("!!(" + opener + ")"), "Organization creation button did not appear")
        await evaluate("(" + opener + ").focus()")
        assert.equal(await evaluate("(" + opener + ") === document.activeElement"), true)
        await call("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "Tab", code: "Tab", windowsVirtualKeyCode: 9 })
        await call("Input.dispatchKeyEvent", { type: "keyUp", key: "Tab", code: "Tab", windowsVirtualKeyCode: 9 })
        assert.equal(await evaluate("(" + opener + ") !== document.activeElement && " +
            "document.activeElement.matches(':focus-visible') && getComputedStyle(document.activeElement).outlineStyle !== 'none'"), true)
        await evaluate("(" + opener + ").focus()")
        await click("Create organization")
        await until(() => evaluate("!!document.querySelector('dialog[open]')"), "Organization dialog did not open")
        assert.equal(await evaluate("!!document.activeElement.closest('dialog[open]')"), true)
        await call("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 })
        await call("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 })
        await until(() => evaluate("!document.querySelector('dialog[open]')"), "Escape did not dismiss organization dialog")
        assert.equal(await evaluate("(" + opener + ") === document.activeElement"), true)

        await click("Create organization")
        await fill("#organization-name", "   ")
        await evaluate("document.querySelector('dialog form').requestSubmit()")
        await shown("Enter an organization name", dialog)
        await fill("#organization-name", "Phase10B Org")
        await submit()
        await shown("Phase10B Org")
        await click("Edit Phase10B Org")
        await fill("#organization-name", "Phase10B Updated Org")
        await submit()
        await navigate("/owner/organizations")
        await shown("Phase10B Updated Org")
        await navigate("/owner/administrators")
        await click("Add administrator")
        await choose("dialog select", "Phase10B Updated Org")
        await fill("#administrator-name", "Phase Admin")
        await fill("#administrator-email", "phase-admin@example.test")
        await fill("#administrator-password", "LongPassword9!" + password)
        await submit()
        await click("Deactivate Phase Admin")
        await submit()
        await click("Activate Phase Admin")
        await submit()
        await navigate("/owner/administrators")
        await until(() => evaluate("!!(" + lookup("Deactivate Phase Admin", main) + ")"), "Administrator was not active after refresh")
    }

    if (role === "admin") {
        let teamRequest
        function intercept(event) {
            const message = JSON.parse(event.data)
            if (message.method === "Fetch.requestPaused") teamRequest = message.params.requestId
        }
        connection.addEventListener("message", intercept)
        await call("Fetch.enable", { patterns: [{ urlPattern: "*/api/admin/teams?*" }] })
        try {
            await navigate("/admin/teams")
            await until(() => Boolean(teamRequest), "Teams request was not intercepted")
            await shown("Loading teams")
            await call("Fetch.failRequest", { requestId: teamRequest, errorReason: "Failed" })
            await shown("Could not load teams")
        } finally {
            connection.removeEventListener("message", intercept)
            await call("Fetch.disable")
        }
        await click("Retry")
        await shown("First team")
        await fill('input[placeholder="Team name"]', "Phase10B missing fixture")
        await shown("No teams match your filters")
        await click("Clear search")
        await shown("First team")
        await click("Create team")
        await fill("#team-name", "Phase10B Team")
        await submit()
        await click("Rename Phase10B Team")
        await fill("#team-name", "Phase10B Renamed")
        await submit()
        await click("Deactivate Phase10B Renamed")
        await submit()
        await click("Reactivate Phase10B Renamed")
        await submit()
        await navigate("/admin/teams")
        await until(() => evaluate("!!(" + lookup("Deactivate Phase10B Renamed", main) + ")"), "Team was not active after refresh")

        await navigate("/admin/employees")
        await click("Add employee")
        await fill("#employee-name", "Phase Employee")
        await fill("#employee-email", "phase-employee@example.test")
        await fill("#employee-password", "LongPassword9!" + password)
        await choose("#employee-team", "Phase10B Renamed")
        await submit()
        await click("Transfer Phase Employee")
        await choose("#employee-team", "First team")
        await submit()
        await navigate("/admin/employees")
        await shown("Phase Employee")
        await until(() => evaluate(`[...document.querySelectorAll('main tr')].some(row =>
            row.textContent.includes('Phase Employee') && row.textContent.includes('First team'))`), "Employee transfer did not survive refresh")

        await navigate("/admin/tasks")
        await click("Create task")
        await fill("#task-title", "Phase10B Task")
        await fill("#task-description", "Browser mutation fixture")
        await choose("#task-team", "First team")
        await choose("#task-employee", "Phase Employee (phase-employee@example.test)")
        await submit()
        await click("Edit Phase10B Task")
        await fill("#task-title", "Phase10B Revised Task")
        await evaluate("document.querySelector('dialog input[type=checkbox]').click()")
        await choose("#task-team", "First team")
        await choose("#task-employee", "Employee (employee@example.test)")
        await submit()
        await navigate("/admin/tasks")
        await until(() => evaluate(`[...document.querySelectorAll('main tr')].some(row =>
            row.textContent.includes('Phase10B Revised Task') && row.textContent.includes('Employee'))`), "Updated task was missing after refresh")
        await click("Delete Phase10B Revised Task")
        await submit()
        await until(() => evaluate("!(" + lookup("Delete Phase10B Revised Task", main) + ")"), "Deleted task remained visible")
    }

    if (role === "employee") {
        await navigate("/employee/tasks")
        await click("View Phase10B Assigned")
        await shown("Browser employee details", dialog)
        await call("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 })
        await call("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 })
        await until(() => evaluate("!document.querySelector('dialog[open]')"), "Employee details did not close")
        await click("Update status for Phase10B Assigned")
        await choose("#employee-task-status", "completed")
        await submit()
        await navigate("/employee/tasks")
        await until(() => evaluate(`[...document.querySelectorAll('main tr')].some(row =>
            row.textContent.includes('Phase10B Assigned') && row.textContent.includes('Completed'))`), "Task status did not survive refresh")
    }
}

module.exports = { verifyDashboardMutations }
