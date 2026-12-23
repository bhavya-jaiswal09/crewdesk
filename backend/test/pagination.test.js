const assert = require("node:assert/strict")
const { test } = require("node:test")
const { getPaginationParams, getPaginationMetadata } = require("../src/Utils/pagination")

test("pagination is opt-in and supplies defaults for omitted parameters", () => {
    assert.deepEqual(getPaginationParams({}), {
        paginated: false, page: 1, limit: 10, offset: 0
    })
    assert.deepEqual(getPaginationParams({ page: "2" }), {
        paginated: true, page: 2, limit: 10, offset: 10
    })
    assert.deepEqual(getPaginationParams({ limit: "100" }), {
        paginated: true, page: 1, limit: 100, offset: 0
    })
    assert.deepEqual(getPaginationParams({ page: "3", limit: "25" }), {
        paginated: true, page: 3, limit: 25, offset: 50
    })
})

test("pagination rejects invalid parameters and unsafe offsets", () => {
    for (const name of ["page", "limit"]) {
        for (const value of ["", "0", "-1", "1.5", "1e2", " 1", "9007199254740992", ["1"], {}]) {
            assert.throws(() => getPaginationParams({ [name]: value }), {
                status: 400,
                message: new RegExp("^" + name + " must be an integer")
            })
        }
    }
    assert.throws(() => getPaginationParams({ limit: "101" }), {
        status: 400, message: "limit must be an integer between 1 and 100"
    })
    assert.throws(() => getPaginationParams({ page: "9007199254740991", limit: "100" }), {
        status: 400, message: "page and limit exceed the supported offset"
    })
})

test("pagination metadata handles partial, empty, and out-of-range pages", () => {
    assert.deepEqual(getPaginationMetadata(2, 10, 21), {
        page: 2, limit: 10, totalItems: 21, totalPages: 3,
        hasNextPage: true, hasPreviousPage: true
    })
    assert.deepEqual(getPaginationMetadata(1, 10, 0), {
        page: 1, limit: 10, totalItems: 0, totalPages: 0,
        hasNextPage: false, hasPreviousPage: false
    })
    assert.deepEqual(getPaginationMetadata(4, 10, 21), {
        page: 4, limit: 10, totalItems: 21, totalPages: 3,
        hasNextPage: false, hasPreviousPage: true
    })
})
