import { Router } from "express";
import verifyToken from "../middlewares/verifyToken.js";
import requireBusiness from "../middlewares/requireBusiness.js";
import { checkout, getOne, list, refund } from "../controllers/sales.controllers.js";

const router = Router();
router.use(verifyToken);
router.get("/", requireBusiness(), list);
router.get("/:id", requireBusiness(), getOne);
router.post("/", requireBusiness(), checkout);
router.post("/:id/refund", requireBusiness("OWNER", "MANAGER"), refund);
export default router;
