require("dotenv").config()
const express = require("express")
const mongoose = require("mongoose")
const { addUser } = require("./Utils/AddOwner")
const {AuthRouter} = require("./Routes/auth.routes")
const cors = require("cors")
const cookieParser = require("cookie-parser")
const { OwnerRouter } = require("./Routes/owner.routes")
const { AdminRouter } = require("./Routes/admin.routes")
const { EmployeeRouter } = require("./Routes/employee.routes")
const { AnalyticsRouter } = require("./Routes/analytics.routes")
const { ChatRouter } = require("./Routes/chat.routes")
const app = express()


app.use(cors({
    credential : true  // allowing browser to request cookies
}))
app.use(cookieParser())
app.use(express.json())
app.use("/api/auth", AuthRouter)
app.use("/api/owner",OwnerRouter)
app.use("/api/admin", AdminRouter)
app.use("/api/employee", EmployeeRouter)
app.use("/api/analytics", AnalyticsRouter)
app.use("/api/chat", ChatRouter)

mongoose.connect(process.env.DB_URL)
.then(()=>{
    console.log("db connected successfully")

   // addOwner("thisisownerpasswordtwo", "demoId", "demoId@crewdesk.com")


    const PORT = process.env.PORT || 8080
    app.listen(PORT,()=>{
        console.log("server is running on port", PORT)
    })
})
.catch((err)=>{
    console.log(err.message)
})


app.use((err,req, res, next) =>{
    res
    .status(err.status || 400) 
    .json({
        message : err.message
    })
})
