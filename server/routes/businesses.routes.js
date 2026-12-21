import { Router } from "express";
import verifyToken from "../middlewares/verifyToken.js";
import requireBusiness from "../middlewares/requireBusiness.js";
import { create, getCurrent, listMine, updateCurrent, updateSetup } from "../controllers/businesses.controllers.js";

const router = Router();
router.use(verifyToken);
router.get("/", listMine);
router.post("/", create);
router.get("/current", requireBusiness(), getCurrent);
router.patch("/current", requireBusiness("OWNER"), updateCurrent);
router.patch("/current/setup", requireBusiness("OWNER"), updateSetup);
export default router;
