require("dotenv").config()
const express = require("express")
const mongoose = require("mongoose")
const app = express()


mongoose.connect(process.env.DB_URL)
.then(()=>{
    console.log("db connected successfully")

    const PORT = process.env.PORT || 8080
    app.listen(PORT,()=>{
        console.log("server is running on port", PORT)
    })
})
.catch((err)=>{
    console.log(err.message)
})