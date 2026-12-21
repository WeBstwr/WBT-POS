import { Router } from "express";
import verifyToken from "../middlewares/verifyToken.js";
import requireBusiness from "../middlewares/requireBusiness.js";
import requireModule from "../middlewares/requireModule.js";
import { kitchen } from "../controllers/orders.controllers.js";

const router = Router();
router.get("/", verifyToken, requireBusiness(), requireModule("kitchen"), kitchen);
export default router;
