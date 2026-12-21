import { Router } from "express";
import verifyToken from "../middlewares/verifyToken.js";
import requireBusiness from "../middlewares/requireBusiness.js";
import { overview } from "../controllers/dashboard.controllers.js";

const router = Router();
router.get("/", verifyToken, requireBusiness(), overview);
export default router;
