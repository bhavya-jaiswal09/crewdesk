const assert = require("node:assert/strict")
const test = require("node:test")
const { AppError } = require("../src/Utils/AppError")
const { checkRequestOrigin, handleHttpError } = require("../src/Middlewares/httpSecurity")

test("state-changing browser requests require the configured origin when Origin is present", () => {
    const frontendOrigin = "https://crewdesk.example"
    function check(method, origin) {
        let result
        checkRequestOrigin({ method, get: () => origin, app: { locals: { frontendOrigin } } },
            {}, error => { result = error })
        return result
    }
    assert.equal(check("POST", frontendOrigin), undefined)
    assert.equal(check("POST", undefined), undefined)
    assert.equal(check("GET", "https://other.example"), undefined)
    assert.equal(check("DELETE", "https://other.example").status, 403)
    assert.equal(check("PUT", "null").status, 403)
})

test("HTTP errors preserve controlled messages and hide internal details", () => {
    function response(error) {
        const output = {}
        handleHttpError(error, {}, {
            status(code) { output.status = code; return this },
            json(body) { output.body = body }
        })
        return output
    }
    assert.deepEqual(response(new AppError(404, "Task unavailable")),
        { status: 404, body: { message: "Task unavailable" } })
    for (const [error, status] of [[{ code: 11000 }, 409], [{ type: "entity.too.large" }, 413],
        [{ type: "entity.parse.failed" }, 400], [{ name: "ValidationError" }, 400], [{}, 500]]) {
        const output = response({ ...error, message: "private database info" })
        assert.equal(output.status, status)
        assert.doesNotMatch(output.body.message, /private database info/)
    }
})
