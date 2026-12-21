import { Router } from "express";
import verifyToken from "../middlewares/verifyToken.js";
import requireBusiness from "../middlewares/requireBusiness.js";
import requireModule from "../middlewares/requireModule.js";
import { summary } from "../controllers/reports.controllers.js";

const router = Router();
router.get("/summary", verifyToken, requireBusiness("OWNER", "MANAGER"), requireModule("reports"), summary);
export default router;
