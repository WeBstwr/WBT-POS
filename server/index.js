import express from "express";
import { config } from "dotenv";
import cookieParser from "cookie-parser";
import cors from "cors";
import authRouter from "./routes/auth.routes.js";
import businessesRouter from "./routes/businesses.routes.js";
import categoriesRouter from "./routes/categories.routes.js";
import productsRouter from "./routes/products.routes.js";
import inventoryRouter from "./routes/inventory.routes.js";
import suppliersRouter from "./routes/suppliers.routes.js";
import salesRouter from "./routes/sales.routes.js";
import staffRouter from "./routes/staff.routes.js";
import reportsRouter from "./routes/reports.routes.js";
import dashboardRouter from "./routes/dashboard.routes.js";
import tabsRouter from "./routes/tabs.routes.js";
import happyHoursRouter from "./routes/happyHours.routes.js";
import tablesRouter from "./routes/tables.routes.js";
import ordersRouter from "./routes/orders.routes.js";
import kitchenRouter from "./routes/kitchen.routes.js";
import roomsRouter from "./routes/rooms.routes.js";
import bookingsRouter from "./routes/bookings.routes.js";
import errorHandler from "./middlewares/errorHandler.js";

config();
if (!process.env.JWT_SECRET) {
  console.error("JWT_SECRET is missing. Copy .env.example to .env and fill it in.");
  process.exit(1);
}

const app = express();
const PORT = Number(process.env.PORT) || 8001;

app.use(
  cors({
    origin: (process.env.CLIENT_ORIGIN || "http://localhost:5173").split(","),
    methods: ["GET", "POST", "PATCH", "DELETE"],
    credentials: true,
  }),
);
app.use(express.json({ limit: "1mb" }));
app.use(cookieParser());

app.get("/", (req, res) => res.json({ success: true, message: "WBT POS API", data: null }));
app.use("/api/auth", authRouter);
app.use("/api/businesses", businessesRouter);
app.use("/api/categories", categoriesRouter);
app.use("/api/products", productsRouter);
app.use("/api/inventory", inventoryRouter);
app.use("/api/suppliers", suppliersRouter);
app.use("/api/sales", salesRouter);
app.use("/api/staff", staffRouter);
app.use("/api/reports", reportsRouter);
app.use("/api/dashboard", dashboardRouter);
app.use("/api/tabs", tabsRouter);
app.use("/api/happy-hours", happyHoursRouter);
app.use("/api/tables", tablesRouter);
app.use("/api/orders", ordersRouter);
app.use("/api/kitchen", kitchenRouter);
app.use("/api/rooms", roomsRouter);
app.use("/api/bookings", bookingsRouter);

app.use("/api", (req, res) => res.status(404).json({ success: false, message: `No route for ${req.method} ${req.originalUrl}` }));
app.use(errorHandler);

app.listen(PORT, () => console.log(`WBT POS API running on http://localhost:${PORT}`));
