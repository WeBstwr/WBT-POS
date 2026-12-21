import { Router } from "express";
import verifyToken from "../middlewares/verifyToken.js";
import requireBusiness from "../middlewares/requireBusiness.js";
import requireModule from "../middlewares/requireModule.js";
import { create, list, remove, update } from "../controllers/suppliers.controllers.js";

const router = Router();
router.use(verifyToken, requireBusiness("OWNER", "MANAGER"), requireModule("suppliers"));
router.get("/", list);
router.post("/", create);
router.patch("/:id", update);
router.delete("/:id", remove);
export default router;
