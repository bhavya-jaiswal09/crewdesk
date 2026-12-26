const assert = require("node:assert/strict")
const { execFile, spawn } = require("node:child_process")
const { once } = require("node:events")
const fs = require("node:fs/promises")
const path = require("node:path")
const { createHash, X509Certificate } = require("node:crypto")
const { get } = require("node:https")
const { promisify } = require("node:util")
const { verifyDashboardMutations } = require("./dashboardMutations")
const { verifyBrowserRecovery, verifyBrowserTabs } = require("./browserRecovery")

async function browserSmoke({ directory, origin, frontendPort, api, users, password, until, stop, recovery }) {
    const executable = process.env.CREWDESK_TEST_BROWSER
    assert.ok(path.isAbsolute(executable))
    const frontendRoot = path.resolve(__dirname, "../../frontend")
    const previewArgs = [path.join(frontendRoot, "node_modules/vite/bin/vite.js"),
        "preview", "--host", "127.0.0.1", "--strictPort", "--port", String(frontendPort)]
    const chromeTls = []
    let certificate, preview
    if (origin.startsWith("https:")) {
        const keyPath = path.join(directory, "fixture-key.pem")
        const certPath = path.join(directory, "fixture-cert.pem")
        await promisify(execFile)(process.env.CREWDESK_TEST_OPENSSL, [
            "req", "-new", "-newkey", "rsa:2048", "-x509", "-nodes", "-days", "1",
            "-subj", "/CN=127.0.0.1", "-addext", "subjectAltName=IP:127.0.0.1",
            "-keyout", keyPath, "-out", certPath
        ], { windowsHide: true })
        certificate = await fs.readFile(certPath, "utf8")
        const publicKey = new X509Certificate(certificate).publicKey.export({ type: "spki", format: "der" })
        chromeTls.push("--ignore-certificate-errors-spki-list=" + createHash("sha256").update(publicKey).digest("base64"))
        const config = path.join(directory, "preview.cjs")
        await fs.writeFile(config, "module.exports = " + JSON.stringify({ preview: {
            https: { key: await fs.readFile(keyPath, "utf8"), cert: certificate },
            // Use Vite only as the local TLS proxy. Express serves every route and asset.
            proxy: { "/": { target: api, ws: true } }
        } }))
        previewArgs.push("--config", config)
        preview = spawn(process.execPath, previewArgs, {
            cwd: frontendRoot, stdio: "ignore", windowsHide: true
        })
    }
    let browser, connection
    try {
        await until(async () => certificate ? new Promise((resolve, reject) => {
            get(origin, { ca: certificate }, response => {
                response.resume()
                resolve(response.statusCode === 200)
            }).on("error", reject)
        }) : (await fetch(origin)).ok, "Express did not serve the frontend. Build it before running the browser test.")
        const profile = path.join(directory, "browser")
        browser = spawn(executable, ["--headless=new", "--disable-gpu", "--disable-extensions",
            "--no-first-run", ...chromeTls, "--user-data-dir=" + profile, "--remote-debugging-port=0", "about:blank"],
        { stdio: "ignore", windowsHide: true })
        await once(browser, "spawn")
        let debuggerPort
        await until(async () => {
            const text = await fs.readFile(path.join(profile, "DevToolsActivePort"), "utf8")
            debuggerPort = Number(text.split("\n")[0])
            return debuggerPort > 0
        }, "Chrome did not open DevTools")
        const pages = await (await fetch("http://127.0.0.1:" + debuggerPort + "/json/list")).json()
        connection = new WebSocket(pages.find(page => page.type === "page").webSocketDebuggerUrl)
        await new Promise((resolve, reject) => {
            connection.addEventListener("open", resolve, { once: true })
            connection.addEventListener("error", reject, { once: true })
        })
        let id = 0
        const pending = new Map()
        const errors = []
        const activeSockets = new Set()
        connection.addEventListener("message", event => {
            const message = JSON.parse(event.data)
            if (message.method === "Runtime.exceptionThrown") errors.push("Browser JavaScript exception")
            if (message.method === "Network.webSocketCreated") activeSockets.add(message.params.requestId)
            if (message.method === "Network.webSocketClosed") activeSockets.delete(message.params.requestId)
            if (!pending.has(message.id)) return
            const { resolve, reject, timer } = pending.get(message.id)
            clearTimeout(timer)
            pending.delete(message.id)
            if (message.error) reject(new Error("DevTools command failed: " + message.error.message))
            else resolve(message.result)
        })
        function call(method, params = {}) {
            return new Promise((resolve, reject) => {
                const commandId = ++id
                const timer = setTimeout(() => {
                    pending.delete(commandId)
                    reject(new Error("DevTools timed out: " + method))
                }, 5000)
                pending.set(commandId, { resolve, reject, timer })
                connection.send(JSON.stringify({ id: commandId, method, params }))
            })
        }
        async function evaluate(expression) {
            const response = await call("Runtime.evaluate", { expression: "{" + expression + "}", returnByValue: true, userGesture: true })
            assert.equal(response.exceptionDetails, undefined)
            return response.result.value
        }
        async function navigate(route) {
            activeSockets.clear()
            await call("Page.navigate", { url: origin + route })
            await until(() => evaluate("location.origin === " + JSON.stringify(origin) +
                " && document.readyState === 'complete'" + (route === "/login" ? "" :
                    " && location.pathname === " + JSON.stringify(route))), "Browser navigation failed: " + route)
        }
        const screenshots = process.env.CREWDESK_TEST_SCREENSHOTS
        if (screenshots) await fs.mkdir(screenshots, { recursive: true })
        await call("Page.enable")
        await call("Runtime.enable")
        await call("Network.enable")
        for (const [user, width, destination] of users) {
            await call("Emulation.setDeviceMetricsOverride", { width, height: 900, deviceScaleFactor: 1, mobile: false })
            await navigate("/login")
            await until(() => evaluate("!!document.querySelector('#email')"), "Login form did not load")
            await evaluate(`document.querySelector('#email').value = ${JSON.stringify(user.email)};
                document.querySelector('#password').value = ${JSON.stringify(password)};
                document.querySelector('form').requestSubmit();`)
            const overview = "/" + user.role + "/overview"
            await until(() => evaluate("location.pathname === " + JSON.stringify(overview)),
                "Login redirection failed for " + user.role)
            const heading = user.role === "owner" ? "Administrators" : "Messages"
            const dashboardLoaded = "document.querySelector('main h1')?.textContent.trim() === " + JSON.stringify(heading)
            await navigate(destination)
            await until(() => evaluate(dashboardLoaded), "Direct dashboard URL did not render for " + user.role)
            await call("Page.reload")
            await until(() => evaluate("performance.getEntriesByType('navigation')[0]?.type === 'reload' && " +
                "location.pathname === " + JSON.stringify(destination) + " && " + dashboardLoaded),
                "Dashboard refresh did not restore the session for " + user.role)
            await navigate(overview)
            assert.equal(await evaluate("document.cookie.includes('token=')"), false)
            if (user.role === "owner") assert.equal(activeSockets.size, 0)
            else await until(() => activeSockets.size === 1, "Expected one browser chat connection")
            if (recovery && !process.env.CREWDESK_TEST_SKIP_MUTATIONS) {
                await verifyDashboardMutations({ role: user.role, call, evaluate, navigate, until, password, connection })
                await navigate(overview)
                await until(() => evaluate("location.pathname === " + JSON.stringify(overview)), "Dashboard did not return")
                if (user.role !== "owner") await until(() => activeSockets.size === 1, "Dashboard chat did not reconnect")
            }
            const beforeNavigation = [...activeSockets]
            await evaluate(`document.querySelector('[aria-label="Open navigation"]')?.click()`)
            const navLink = "nav a[href=" + JSON.stringify(destination) + "]"
            await until(() => evaluate("!!document.querySelector(" + JSON.stringify(navLink) + ")"),
                "Sidebar link was missing")
            await evaluate("document.querySelector(" + JSON.stringify(navLink) + ").click()")
            await until(() => evaluate("location.pathname === " + JSON.stringify(destination)), "Sidebar navigation failed")
            await until(() => evaluate("!!document.querySelector('main')"), "Protected page did not render")
            assert.equal(await evaluate("location.pathname"), destination)
            assert.equal(await evaluate("document.documentElement.scrollWidth <= innerWidth"), true)
            if (user.role !== "owner") {
                await until(() => evaluate("[...document.querySelectorAll('main [role=status]')].some(node => node.textContent.trim() === 'Connected')"), "Messages did not connect")
            }
            if (user.role !== "owner") {
                assert.deepEqual([...activeSockets], beforeNavigation)
                if (user.role === "admin") {
                    await evaluate(`[...document.querySelectorAll('main button')].find(node => node.textContent.trim() === 'Teams').click()`)
                    await until(() => evaluate(`[...document.querySelectorAll('main button')].some(node => node.textContent.includes('Inactive team'))`),
                        "Inactive team did not appear")
                    await evaluate(`[...document.querySelectorAll('main button')].find(node => node.textContent.includes('Inactive team')).click()`)
                    await until(() => evaluate(`document.querySelector('textarea')?.disabled === true`),
                        "Inactive team composer was not read-only")
                } else {
                    await evaluate(`document.querySelector('input[type=search]').focus()`)
                    await call("Input.insertText", { text: "Recipient" })
                    await until(() => evaluate(`[...document.querySelectorAll('main button')].some(node => node.textContent.includes('Recipient'))`),
                        "Contact search did not find Recipient")
                    await evaluate(`[...document.querySelectorAll('main button')].find(node => node.textContent.includes('Recipient')).click()`)
                    await until(() => evaluate(`!!document.querySelector('textarea:not(:disabled)')`), "Chat composer was unavailable")
                    await evaluate(`document.querySelector('textarea').focus()`)
                    await call("Input.insertText", { text: "Browser fixture message" })
                    await until(() => evaluate(`!!document.querySelector('main form button[type=submit]:not(:disabled)')`), "Message was not ready to send")
                    await evaluate(`document.querySelector('main form button[type=submit]').click()`)
                    await until(() => evaluate(`[...document.querySelectorAll('main p')].filter(node => node.textContent === 'Browser fixture message').length === 1 &&
                        ![...document.querySelectorAll('main [role=status]')].some(node => node.textContent.includes('Sending'))`),
                        "Browser message was not acknowledged exactly once")
                    if (recovery && !process.env.CREWDESK_TEST_SKIP_MUTATIONS) {
                        await verifyBrowserRecovery({ call, evaluate, until, connection, recovery })
                        await verifyBrowserTabs({ call, evaluate, until, recovery })
                    }
                }
            }
            if (screenshots) {
                const { data } = await call("Page.captureScreenshot")
                await fs.writeFile(path.join(screenshots, user.role + "-" + width + ".png"), Buffer.from(data, "base64"))
            }
            if (user.role !== "employee" || !recovery || process.env.CREWDESK_TEST_SKIP_RECOVERY) {
                await navigate("/login")
                await until(() => evaluate("location.pathname === " + JSON.stringify(overview)),
                    "Browser did not restore session")
            }
            await evaluate(`document.querySelector('[aria-label="Open navigation"]')?.click()`)
            await until(() => evaluate(`[...document.querySelectorAll('aside button')].some(node => node.textContent.trim() === 'Sign out')`),
                "Sign out button was missing")
            await evaluate(`[...document.querySelectorAll('aside button')].find(node => node.textContent.trim() === 'Sign out').click()`)
            await until(() => evaluate("!!document.querySelector('#email')"), "Guest login did not return")
            if (user.role === "employee" && recovery && !process.env.CREWDESK_TEST_SKIP_RECOVERY) {
                try {
                    await until(() => evaluate(`!!window.otherChatTab?.document.querySelector('#email')`),
                        "Second tab did not clear its session")
                } catch (error) {
                    const other = await evaluate(`window.otherChatTab ? {
                        path: window.otherChatTab.location.pathname,
                        view: window.otherChatTab.document.body?.innerText.slice(0, 180)
                    } : null`)
                    throw new Error(error.message + " | " + JSON.stringify(other) +
                        " | remaining employee sockets: " + await recovery.socketCount())
                }
                assert.equal(await recovery.socketCount(), 0)
                await recovery.checkSeparateSession()
                await evaluate("window.otherChatTab.close()")
            }
        }
        assert.deepEqual(errors, [])
    } finally {
        connection?.close()
        await stop(browser)
        await stop(preview)
    }
}

module.exports = { browserSmoke }
