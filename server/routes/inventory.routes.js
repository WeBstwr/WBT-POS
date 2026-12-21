import { Router } from "express";
import verifyToken from "../middlewares/verifyToken.js";
import requireBusiness from "../middlewares/requireBusiness.js";
import requireModule from "../middlewares/requireModule.js";
import { adjust, movements, recommendations, restock } from "../controllers/inventory.controllers.js";

const router = Router();
router.use(verifyToken, requireBusiness("OWNER", "MANAGER"), requireModule("inventory"));
router.get("/recommendations", recommendations);
router.post("/restock", restock);
router.post("/adjust", adjust);
router.get("/movements", movements);
export default router;
