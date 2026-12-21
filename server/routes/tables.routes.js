import { Router } from "express";
import verifyToken from "../middlewares/verifyToken.js";
import requireBusiness from "../middlewares/requireBusiness.js";
import requireModule from "../middlewares/requireModule.js";
import { create, list, remove, update } from "../controllers/tables.controllers.js";

const router = Router();
const mgmt = [requireBusiness("OWNER", "MANAGER"), requireModule("tables")];
router.use(verifyToken);
router.get("/", requireBusiness(), requireModule("tables"), list);
router.post("/", mgmt, create);
router.patch("/:id", mgmt, update);
router.delete("/:id", mgmt, remove);
export default router;
